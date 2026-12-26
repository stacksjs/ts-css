import type { AttributifyConfig, BracketSyntaxConfig, ParsedClass } from './types'
import { bracketed, decodeArbitrary, splitTopLevel, unwrapArbitrary } from './arbitrary'
import { negate } from './format'

/**
 * Module-level caches are shared by every generator in the process and live
 * for its whole lifetime, so they need a ceiling. A watching build re-scans on
 * every keystroke and arbitrary values (`w-[137px]`, `w-[138px]`, …) mint a
 * fresh key each time — unbounded, these grew without limit for as long as the
 * dev server ran.
 *
 * Eviction is oldest-first: Map iterates in insertion order, so the first key
 * is the least recently added. Entries are pure functions of their key, so
 * dropping one only costs a re-parse.
 */
const MAX_CACHE_ENTRIES = 10_000

function cacheSet<K, V>(cache: Map<K, V>, key: K, value: V): V {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined)
      cache.delete(oldest)
  }
  cache.set(key, value)
  return value
}

// Cache for parsed classes to avoid re-parsing
const parseCache = new Map<string, ParsedClass>()

// Cache for expanded bracket syntax
const bracketExpansionCache = new Map<string, string[]>()

/**
 * Drop the module-level parse caches. Exposed for long-lived hosts that want
 * to reclaim the memory between builds; correctness never depends on it.
 */
export function clearParseCaches(): void {
  parseCache.clear()
  bracketExpansionCache.clear()
}

/**
 * Options for class extraction
*/
export interface ExtractClassesOptions {
  attributify?: AttributifyConfig
  bracketSyntax?: BracketSyntaxConfig
  codeStrings?: CodeStringsConfig
}

/**
 * Extraction from string literals in code, not just from class attributes.
 *
 * Utility classes routinely live in code rather than in markup: a helper that
 * returns a class string, a lookup table of icons keyed by status, a signal
 * holding the current variant. Attribute-scoped extraction cannot see any of
 * it, so those classes silently never generate and the element renders
 * unstyled — with no error, because nothing went wrong as far as the build is
 * concerned.
 *
 * The failure is quiet enough that projects tend to work around it instead of
 * reporting it: pre-generating a whole icon stylesheet, restating class names
 * in a dummy attribute, or moving state into `data-` attributes and styling
 * those instead. All of that goes away if the scanner reads the strings.
 *
 * Only *compound* tokens are taken from code — see `isCodeStringCandidate`.
 */
export interface CodeStringsConfig {
  /**
   * Extract utility classes from string literals in scanned files.
   * Defaults to true.
   */
  enabled?: boolean
}

/**
 * Default aliases for bracket syntax
 * Maps shorthand to full utility part
*/
const defaultBracketAliases: Record<string, string> = {
  // Flexbox direction
  'col': 'col',
  'row': 'row',
  // Justify/align abbreviations
  'jc': 'justify',
  'ji': 'justify-items',
  'js': 'justify-self',
  'ai': 'items',
  'ac': 'content',
  'as': 'self',
  // Wrap
  'wrap': 'wrap',
  'nowrap': 'nowrap',
  // Common values
  'c': 'center',
  's': 'start',
  'e': 'end',
  'sb': 'between',
  'sa': 'around',
  'se': 'evenly',
  'st': 'stretch',
  // Font weights
  'thin': 'thin',
  'extralight': 'extralight',
  'light': 'light',
  'normal': 'normal',
  'medium': 'medium',
  'semibold': 'semibold',
  'bold': 'bold',
  'extrabold': 'extrabold',
  'black': 'black',
  // Position
  't': 'top',
  'r': 'right',
  'b': 'bottom',
  'l': 'left',
}

/**
 * Pre-compiled regex patterns for performance (avoid regex compilation on each call)
*/
const SPECIAL_CHARS_REGEX = /[%#()]/
// Groups are non-capturing: the callers only ever test, so capturing made the
// engine build a match array per call for nothing.
const CSS_UNITS_REGEX = /^\d+(?:\.\d+)?(?:px|rem|em|vh|vw|dvh|dvw|svh|svw|lvh|lvw|ch|ex|lh|cap|ic|rlh|vi|vb|vmin|vmax|cqw|cqh|cqi|cqb|cqmin|cqmax|cm|mm|in|pt|pc|Q)$/
/**
 * Check if value needs arbitrary bracket syntax
*/
function needsArbitraryBrackets(value: string): boolean {
  return SPECIAL_CHARS_REGEX.test(value) || CSS_UNITS_REGEX.test(value)
}

/**
 * Handle min/max prefix patterns for sizing utilities
 * w[min 200px] -> min-w-[200px], h[max screen] -> max-h-screen
*/
function handleMinMaxPattern(prefix: string, parts: string[]): string[] | null {
  if (parts.length !== 2) return null
  const [modifier, value] = parts
  if (modifier !== 'min' && modifier !== 'max') return null

  const result = needsArbitraryBrackets(value)
    ? `${modifier}-${prefix}-[${value}]`
    : `${modifier}-${prefix}-${value}`
  return [result]
}

/**
 * Mapping of bracket utility prefixes to their expansion patterns
 * This defines how utilities like flex[col jc-center] expand to real classes
*/
const bracketUtilityMappings: Record<string, {
  // How to expand each part within brackets
  expand: (part: string, aliases: Record<string, string>) => string | null
  // Optional: handle multi-value patterns like w[min 200px]
  multiValue?: (parts: string[], aliases: Record<string, string>) => string[] | null
}> = {
  'flex': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      // flex[col] -> flex-col, flex[row] -> flex-row
      if (['col', 'row', 'col-reverse', 'row-reverse', 'wrap', 'nowrap', 'wrap-reverse'].includes(aliased)) {
        return `flex-${aliased}`
      }
      // flex[jc-center] -> justify-center, flex[ai-center] -> items-center
      const match = part.match(/^(jc|ji|js|ai|ac|as)-(.+)$/)
      if (match) {
        const prefix = aliases[match[1]] || match[1]
        const value = aliases[match[2]] || match[2]
        return `${prefix}-${value}`
      }
      // flex[1] -> flex-1, flex[grow] -> flex-grow
      if (/^\d+$/.test(aliased) || ['grow', 'shrink', 'auto', 'initial', 'none'].includes(aliased)) {
        return `flex-${aliased}`
      }
      return null
    },
  },
  'grid': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      // grid[cols-3] -> grid-cols-3
      if (aliased.startsWith('cols-') || aliased.startsWith('rows-')) {
        return `grid-${aliased}`
      }
      // grid[flow-row] -> grid-flow-row
      if (aliased.startsWith('flow-')) {
        return `grid-${aliased}`
      }
      // grid[gap-4] -> gap-4
      if (aliased.startsWith('gap-')) {
        return aliased
      }
      return null
    },
  },
  'text': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      // text[2rem] or text[16px] -> text-[2rem] or text-[16px] (arbitrary size)
      if (needsArbitraryBrackets(aliased)) {
        return `text-[${aliased}]`
      }
      // text[700] -> font-bold (weight), text[500] -> font-medium
      if (/^\d{3}$/.test(aliased)) {
        const weightMap: Record<string, string> = {
          '100': 'font-thin',
          '200': 'font-extralight',
          '300': 'font-light',
          '400': 'font-normal',
          '500': 'font-medium',
          '600': 'font-semibold',
          '700': 'font-bold',
          '800': 'font-extrabold',
          '900': 'font-black',
        }
        return weightMap[aliased] || `font-[${aliased}]`
      }
      // text[arial] -> font-[arial] (font family)
      if (/^[a-z-]+$/i.test(aliased) && !['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'].includes(aliased)) {
        // Check if it's a color name. Single-token colors map directly;
        // multi-shade families take their 500 shade — bare `text-red` has
        // no value in the palette and silently generated nothing.
        const singleColors = ['white', 'black', 'inherit', 'current', 'transparent']
        if (singleColors.includes(aliased.toLowerCase())) {
          return `text-${aliased}`
        }
        const colorFamilies = ['red', 'blue', 'green', 'yellow', 'purple', 'pink', 'gray', 'slate', 'zinc', 'neutral', 'stone', 'orange', 'amber', 'lime', 'emerald', 'teal', 'cyan', 'sky', 'indigo', 'violet', 'fuchsia', 'rose']
        if (colorFamilies.includes(aliased.toLowerCase())) {
          return `text-${aliased}-500`
        }
        // Otherwise treat as font family
        return `font-[${aliased}]`
      }
      // text[sm], text[lg], etc -> text-sm, text-lg
      return `text-${aliased}`
    },
  },
  'font': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      // font[bold] -> font-bold, font[sans] -> font-sans
      const weights = ['thin', 'extralight', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black']
      const families = ['sans', 'serif', 'mono']
      if (weights.includes(aliased) || families.includes(aliased)) {
        return `font-${aliased}`
      }
      // font[700] -> font-bold
      if (/^\d{3}$/.test(aliased)) {
        const weightMap: Record<string, string> = {
          '100': 'font-thin',
          '200': 'font-extralight',
          '300': 'font-light',
          '400': 'font-normal',
          '500': 'font-medium',
          '600': 'font-semibold',
          '700': 'font-bold',
          '800': 'font-extrabold',
          '900': 'font-black',
        }
        return weightMap[aliased] || `font-[${aliased}]`
      }
      // font[arial] -> font-[arial]
      return `font-[${aliased}]`
    },
  },
  'bg': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      return `bg-${aliased}`
    },
  },
  'w': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      if (needsArbitraryBrackets(aliased)) {
        return `w-[${aliased}]`
      }
      return `w-${aliased}`
    },
    multiValue: (parts) => handleMinMaxPattern('w', parts),
  },
  'h': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      if (needsArbitraryBrackets(aliased)) {
        return `h-[${aliased}]`
      }
      return `h-${aliased}`
    },
    multiValue: (parts) => handleMinMaxPattern('h', parts),
  },
  'p': {
    expand: (part) => `p-${part}`,
  },
  'px': {
    expand: (part) => `px-${part}`,
  },
  'py': {
    expand: (part) => `py-${part}`,
  },
  'pt': {
    expand: (part) => `pt-${part}`,
  },
  'pr': {
    expand: (part) => `pr-${part}`,
  },
  'pb': {
    expand: (part) => `pb-${part}`,
  },
  'pl': {
    expand: (part) => `pl-${part}`,
  },
  'm': {
    expand: (part) => `m-${part}`,
  },
  'mx': {
    expand: (part) => `mx-${part}`,
  },
  'my': {
    expand: (part) => `my-${part}`,
  },
  'mt': {
    expand: (part) => `mt-${part}`,
  },
  'mr': {
    expand: (part) => `mr-${part}`,
  },
  'mb': {
    expand: (part) => `mb-${part}`,
  },
  'ml': {
    expand: (part) => `ml-${part}`,
  },
  'scroll': {
    expand: (part) => {
      // scroll[y auto] -> overflow-y-auto
      if (['x', 'y'].includes(part)) {
        return null // Will be combined with next value
      }
      if (['auto', 'hidden', 'scroll', 'visible'].includes(part)) {
        return `overflow-${part}`
      }
      return null
    },
    multiValue: (parts) => {
      if (parts.length === 2) {
        const [axis, value] = parts
        if (['x', 'y'].includes(axis) && ['auto', 'hidden', 'scroll', 'visible'].includes(value)) {
          return [`overflow-${axis}-${value}`]
        }
      }
      return null
    },
  },
  'overflow': {
    expand: (part) => `overflow-${part}`,
    multiValue: (parts) => {
      if (parts.length === 2) {
        const [axis, value] = parts
        if (['x', 'y'].includes(axis)) {
          return [`overflow-${axis}-${value}`]
        }
      }
      return null
    },
  },
  'border': {
    expand: (part) => `border-${part}`,
  },
  'rounded': {
    expand: (part) => `rounded-${part}`,
  },
  'shadow': {
    expand: (part) => `shadow-${part}`,
  },
  'gap': {
    expand: (part) => {
      // gap[x-4] -> gap-x-4
      if (part.startsWith('x-') || part.startsWith('y-')) {
        return `gap-${part}`
      }
      return `gap-${part}`
    },
  },
  'space': {
    expand: (part) => `space-${part}`,
  },
  // New utilities
  'opacity': {
    expand: (part) => `opacity-${part}`,
  },
  'z': {
    expand: (part) => `z-${part}`,
  },
  'inset': {
    expand: (part, aliases) => {
      const aliased = aliases[part] || part
      // inset[x-0] -> inset-x-0, inset[y-auto] -> inset-y-auto
      if (aliased.startsWith('x-') || aliased.startsWith('y-')) {
        return `inset-${aliased}`
      }
      if (needsArbitraryBrackets(aliased)) {
        return `inset-[${aliased}]`
      }
      return `inset-${aliased}`
    },
  },
  'top': {
    expand: (part) => needsArbitraryBrackets(part) ? `top-[${part}]` : `top-${part}`,
  },
  'right': {
    expand: (part) => needsArbitraryBrackets(part) ? `right-[${part}]` : `right-${part}`,
  },
  'bottom': {
    expand: (part) => needsArbitraryBrackets(part) ? `bottom-[${part}]` : `bottom-${part}`,
  },
  'left': {
    expand: (part) => needsArbitraryBrackets(part) ? `left-[${part}]` : `left-${part}`,
  },
  'duration': {
    expand: (part) => `duration-${part}`,
  },
  'delay': {
    expand: (part) => `delay-${part}`,
  },
  'ease': {
    expand: (part) => `ease-${part}`,
  },
  'transition': {
    expand: (part) => {
      // transition[all] -> transition-all
      if (['all', 'none', 'colors', 'opacity', 'shadow', 'transform'].includes(part)) {
        return `transition-${part}`
      }
      // transition[300] -> duration-300
      if (/^\d+$/.test(part)) {
        return `duration-${part}`
      }
      // transition[ease-in-out] -> ease-in-out
      if (['linear', 'in', 'out', 'in-out', 'ease-linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(part)) {
        return part.startsWith('ease-') ? part : `ease-${part}`
      }
      return `transition-${part}`
    },
  },
  'translate': {
    expand: (part) => {
      // translate[x-4] -> translate-x-4
      if (part.startsWith('x-') || part.startsWith('y-') || part.startsWith('z-')) {
        return `translate-${part}`
      }
      // translate[4] -> translate-4 (Tailwind v4 syntax)
      return `translate-${part}`
    },
  },
  'rotate': {
    expand: (part) => {
      if (part.startsWith('x-') || part.startsWith('y-') || part.startsWith('z-')) {
        return `rotate-${part}`
      }
      return `rotate-${part}`
    },
  },
  'scale': {
    expand: (part) => {
      if (part.startsWith('x-') || part.startsWith('y-') || part.startsWith('z-')) {
        return `scale-${part}`
      }
      return `scale-${part}`
    },
  },
  'skew': {
    expand: (part) => {
      if (part.startsWith('x-') || part.startsWith('y-')) {
        return `skew-${part}`
      }
      return `skew-${part}`
    },
  },
  'origin': {
    expand: (part) => `origin-${part}`,
  },
  'cursor': {
    expand: (part) => `cursor-${part}`,
  },
  'select': {
    expand: (part) => `select-${part}`,
  },
  'resize': {
    expand: (part) => `resize-${part}`,
  },
  'appearance': {
    expand: (part) => `appearance-${part}`,
  },
  'pointer': {
    expand: (part) => `pointer-events-${part}`,
  },
  'outline': {
    expand: (part) => `outline-${part}`,
  },
  'ring': {
    expand: (part) => `ring-${part}`,
  },
  'blur': {
    expand: (part) => `blur-${part}`,
  },
  'brightness': {
    expand: (part) => `brightness-${part}`,
  },
  'contrast': {
    expand: (part) => `contrast-${part}`,
  },
  'grayscale': {
    expand: (part) => `grayscale-${part}`,
  },
  'saturate': {
    expand: (part) => `saturate-${part}`,
  },
  'sepia': {
    expand: (part) => `sepia-${part}`,
  },
  'backdrop': {
    expand: (part) => `backdrop-${part}`,
  },
  'aspect': {
    expand: (part) => `aspect-${part}`,
  },
  'columns': {
    expand: (part) => `columns-${part}`,
  },
  'break': {
    expand: (part) => `break-${part}`,
  },
  'object': {
    expand: (part) => `object-${part}`,
  },
  'overscroll': {
    expand: (part) => `overscroll-${part}`,
  },
  'place': {
    expand: (part) => `place-${part}`,
  },
  'items': {
    expand: (part) => `items-${part}`,
  },
  'justify': {
    expand: (part) => `justify-${part}`,
  },
  'content': {
    expand: (part) => `content-${part}`,
  },
  'self': {
    expand: (part) => `self-${part}`,
  },
  'order': {
    expand: (part) => `order-${part}`,
  },
  'col': {
    expand: (part) => `col-${part}`,
  },
  'row': {
    expand: (part) => `row-${part}`,
  },
  'tracking': {
    expand: (part) => `tracking-${part}`,
  },
  'leading': {
    expand: (part) => `leading-${part}`,
  },
  'list': {
    expand: (part) => `list-${part}`,
  },
  'decoration': {
    expand: (part) => `decoration-${part}`,
  },
  'underline': {
    expand: (part) => `underline-${part}`,
  },
  'accent': {
    expand: (part) => `accent-${part}`,
  },
  'caret': {
    expand: (part) => `caret-${part}`,
  },
  'scroll-m': {
    expand: (part) => `scroll-m-${part}`,
  },
  'scroll-p': {
    expand: (part) => `scroll-p-${part}`,
  },
  'snap': {
    expand: (part) => `snap-${part}`,
  },
  'touch': {
    expand: (part) => `touch-${part}`,
  },
  'will': {
    expand: (part) => `will-change-${part}`,
  },
  'fill': {
    expand: (part) => `fill-${part}`,
  },
  'stroke': {
    expand: (part) => `stroke-${part}`,
  },
  'sr': {
    expand: (part) => `sr-${part}`,
  },
  // Filter utilities
  'invert': {
    expand: (part) => `invert-${part}`,
  },
  'hue-rotate': {
    expand: (part) => needsArbitraryBrackets(part) ? `hue-rotate-[${part}]` : `hue-rotate-${part}`,
  },
  'drop-shadow': {
    expand: (part) => `drop-shadow-${part}`,
  },
  'backdrop-invert': {
    expand: (part) => `backdrop-invert-${part}`,
  },
  'backdrop-hue-rotate': {
    expand: (part) => needsArbitraryBrackets(part) ? `backdrop-hue-rotate-[${part}]` : `backdrop-hue-rotate-${part}`,
  },
  // Animation utilities
  'animate': {
    expand: (part) => `animate-${part}`,
  },
  // Accessibility utilities
  'forced-colors': {
    expand: (part) => `forced-colors-${part}`,
  },
}

/**
 * Common variant prefixes for responsive and state variants
 * Using Set for O(1) lookup instead of O(n) array search
*/
const variantPrefixes = new Set([
  // Responsive
  'sm', 'md', 'lg', 'xl', '2xl',
  // State
  'hover', 'focus', 'active', 'visited', 'disabled', 'enabled',
  'focus-within', 'focus-visible',
  // Group/peer
  'group-hover', 'group-focus', 'peer-hover', 'peer-focus',
  // Child/descendant
  '*', '**',
  // Dark mode
  'dark',
  // First/last/odd/even
  'first', 'last', 'odd', 'even', 'only',
  'first-of-type', 'last-of-type', 'only-of-type',
  // Form states
  'checked', 'indeterminate', 'default', 'required', 'valid', 'invalid',
  'in-range', 'out-of-range', 'placeholder-shown', 'autofill', 'read-only',
  'user-valid', 'user-invalid', 'inert',
  // Content
  'empty', 'before', 'after',
  // Selection
  'selection', 'marker', 'file',
  // Pseudo-elements
  'first-letter', 'first-line', 'backdrop', 'details-content',
  // Print
  'print',
  // Motion
  'motion-safe', 'motion-reduce',
  // Input device / display media features
  'pointer-none', 'pointer-coarse', 'pointer-fine',
  'any-pointer-none', 'any-pointer-coarse', 'any-pointer-fine',
  'inverted-colors', 'noscript',
  // Entry animations
  'starting',
  // Contrast
  'contrast-more', 'contrast-less',
  // RTL/LTR
  'rtl', 'ltr',
  // Portrait/Landscape
  'portrait', 'landscape',
  // Container queries
  '@sm', '@md', '@lg', '@xl', '@2xl',
])

/**
 * Per-config memos for bracket expansion.
 *
 * The alias table and the cache-key fingerprint used to be rebuilt on every
 * single call — a spread of the ~30 default aliases plus a JSON.stringify of
 * the user's, for each class encountered. Both are pure functions of the
 * config object, which is stable for the life of a build, so they are computed
 * once per object. WeakMap so a discarded config is still collectable.
 */
const aliasCache = new WeakMap<BracketSyntaxConfig, Record<string, string>>()
const fingerprintCache = new WeakMap<BracketSyntaxConfig, string>()

function resolveAliases(config?: BracketSyntaxConfig): Record<string, string> {
  if (!config)
    return defaultBracketAliases
  let aliases = aliasCache.get(config)
  if (!aliases) {
    aliases = config.aliases ? { ...defaultBracketAliases, ...config.aliases } : defaultBracketAliases
    aliasCache.set(config, aliases)
  }
  return aliases
}

function configFingerprint(config?: BracketSyntaxConfig): string {
  if (!config?.aliases)
    return ''
  let fingerprint = fingerprintCache.get(config)
  if (fingerprint === undefined) {
    fingerprint = JSON.stringify(config.aliases)
    fingerprintCache.set(config, fingerprint)
  }
  return fingerprint
}

/**
 * Split a class on its top-level colons, leaving colons inside `[...]` alone.
 *
 * A variant separator and the colon inside an arbitrary property or value look
 * identical, so a plain `split(':')` would tear `[color:red]` in half. Both the
 * arbitrary-property branch and the general variant/utility split need this.
 */
export function splitTopLevelColons(className: string): string[] {
  return splitTopLevel(className, ':')
}

/**
 * Expand bracket/grouped syntax into individual class names
 * e.g., flex[col jc-center ai-center] -> ['flex-col', 'justify-center', 'items-center']
 * e.g., text[white 2rem 700] -> ['text-white', 'text-[2rem]', 'font-bold']
 * e.g., h[min 100vh] -> ['min-h-[100vh]']
 * e.g., hover:flex[col] -> ['hover:flex-col']
 * e.g., flex[md:col lg:row] -> ['md:flex-col', 'lg:flex-row']
 * e.g., -m[4] or m[-4] -> ['-m-4']
*/
export function expandBracketSyntax(className: string, config?: BracketSyntaxConfig): string[] {
  // Check cache first
  const cacheKey = `${className}:${config?.colonSyntax}:${configFingerprint(config)}`
  const cached = bracketExpansionCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const aliases = resolveAliases(config)

  // Handle colon syntax: bg:black -> bg-black, w:100% -> w-[100%]
  // Only if colonSyntax is explicitly enabled
  // But NOT if it looks like a variant (hover:bg, sm:flex, etc.)
  if (config?.colonSyntax === true) {
    const colonMatch = className.match(/^([a-z][a-z0-9-]*):([^[\]:]+)$/i)
    if (colonMatch) {
      const [, prefix, value] = colonMatch
      // Skip if prefix is a variant
      if (!variantPrefixes.has(prefix)) {
        // If value contains special characters, use arbitrary syntax
        if (needsArbitraryBrackets(value)) {
          const result = [`${prefix}-[${value}]`]
          cacheSet(bracketExpansionCache, cacheKey, result)
          return result
        }
        // Negative values move the sign to the canonical prefix position:
        // m:-2 -> -m-2 (previously produced the double-dash token m--2).
        const result = value.startsWith('-')
          ? [`-${prefix}-${value.slice(1)}`]
          : [`${prefix}-${value}`]
        cacheSet(bracketExpansionCache, cacheKey, result)
        return result
      }
    }
  }

  // Handle variant prefix: hover:flex[col] -> expand with hover: prefix
  let variantPrefix = ''
  let workingClassName = className

  // Check for negative prefix: -m[4] -> negative class
  let isNegative = false
  if (workingClassName.startsWith('-')) {
    isNegative = true
    workingClassName = workingClassName.slice(1)
  }

  // Extract variant prefix if present (e.g., hover:flex[col] or dark:hover:bg[black])
  const variantMatch = workingClassName.match(/^((?:[a-z@][a-z0-9-]*:)+)(.+)$/i)
  if (variantMatch) {
    const potentialVariants = variantMatch[1].slice(0, -1).split(':')
    // Verify all are valid variants
    const allVariants = potentialVariants.every(v => variantPrefixes.has(v))
    if (allVariants) {
      variantPrefix = variantMatch[1]
      workingClassName = variantMatch[2]
    }
  }

  // Handle bracket syntax: flex[col jc-center]
  // But NOT arbitrary values like w-[100px] (note the dash before bracket)
  const bracketMatch = workingClassName.match(/^([a-z][a-z0-9-]*)\[([^\]]*)\]$/i)
  if (!bracketMatch || workingClassName.includes('-[')) {
    // No bracket syntax or it's an arbitrary value, return as-is
    const result = [className]
    cacheSet(bracketExpansionCache, cacheKey, result)
    return result
  }

  const [, prefix, content] = bracketMatch
  const parts = content.split(/\s+/).filter(Boolean)

  // Handle empty brackets
  if (parts.length === 0) {
    cacheSet(bracketExpansionCache, cacheKey, [])
    return []
  }

  const mapping = bracketUtilityMappings[prefix.toLowerCase()]

  // Try multi-value handler first if available
  if (mapping?.multiValue) {
    const multiResult = mapping.multiValue(parts, aliases)
    if (multiResult) {
      const results = multiResult.map(cls => {
        const neg = isNegative ? '-' : ''
        return `${variantPrefix}${neg}${cls}`
      })
      cacheSet(bracketExpansionCache, cacheKey, results)
      return results
    }
  }

  if (!mapping) {
    // Unknown prefix, try generic expansion: prefix[a b c] -> prefix-a prefix-b prefix-c
    const results: string[] = []
    for (const part of parts) {
      // Check for variant inside brackets: flex[md:col lg:row]
      const innerVariantMatch = part.match(/^([a-z@][a-z0-9-]*):(.+)$/i)
      let innerVariant = ''
      let partValue = part

      if (innerVariantMatch && variantPrefixes.has(innerVariantMatch[1])) {
        innerVariant = `${innerVariantMatch[1]}:`
        partValue = innerVariantMatch[2]
      }

      // Handle negative values inside brackets: m[-4]
      let partNegative = ''
      if (partValue.startsWith('-')) {
        partNegative = '-'
        partValue = partValue.slice(1)
      }

      // Handle important modifier: p[4!] -> !p-4
      let important = ''
      if (partValue.endsWith('!')) {
        important = '!'
        partValue = partValue.slice(0, -1)
      }

      const neg = isNegative ? '-' : ''
      if (needsArbitraryBrackets(partValue)) {
        results.push(`${variantPrefix}${innerVariant}${important}${neg}${partNegative}${prefix}-[${partValue}]`)
      }
else {
        results.push(`${variantPrefix}${innerVariant}${important}${neg}${partNegative}${prefix}-${partValue}`)
      }
    }
    cacheSet(bracketExpansionCache, cacheKey, results)
    return results
  }

  const results: string[] = []

  // Normal expansion for each part
  for (const part of parts) {
    // Check for variant inside brackets: flex[md:col lg:row]
    const innerVariantMatch = part.match(/^([a-z@][a-z0-9-]*):(.+)$/i)
    let innerVariant = ''
    let partValue = part

    if (innerVariantMatch && variantPrefixes.has(innerVariantMatch[1])) {
      innerVariant = `${innerVariantMatch[1]}:`
      partValue = innerVariantMatch[2]
    }

    // Handle negative values inside brackets: m[-4]
    let partNegative = ''
    if (partValue.startsWith('-')) {
      partNegative = '-'
      partValue = partValue.slice(1)
    }

    // Handle important modifier: p[4!] -> !p-4
    let important = ''
    if (partValue.endsWith('!')) {
      important = '!'
      partValue = partValue.slice(0, -1)
    }

    const expanded = mapping.expand(partValue, aliases)
    if (expanded) {
      const neg = isNegative ? '-' : ''
      results.push(`${variantPrefix}${innerVariant}${important}${neg}${partNegative}${expanded}`)
    }
  }

  cacheSet(bracketExpansionCache, cacheKey, results)
  return results
}

/**
 * Extract classes from attributify syntax
 * e.g., <div tc-flex tc-items-center tc-bg="blue-500" tc-p="4">
 * Returns classes like: flex, items-center, bg-blue-500, p-4
 *
 * Also supports variant attributes:
 * e.g., <div tc-hover:bg="blue-600" tc-dark:text="white">
 * Returns classes like: hover:bg-blue-600, dark:text-white
*/
export function extractAttributifyClasses(content: string, config?: AttributifyConfig): Set<string> {
  const classes = new Set<string>()

  if (!config?.enabled) {
    return classes
  }

  const prefix = config.prefix ?? 'tc-'
  const defaultIgnoreList = [
    'class',
    'className',
    'style',
    'id',
    'name',
    'type',
    'value',
    'href',
    'src',
    'alt',
    'title',
    'role',
    'for',
    'action',
    'method',
    'target',
    'rel',
    'placeholder',
    'disabled',
    'checked',
    'selected',
    'readonly',
    'required',
    'maxlength',
    'minlength',
    'pattern',
    'autocomplete',
    'autofocus',
    'tabindex',
    'contenteditable',
    'draggable',
    'spellcheck',
    'lang',
    'dir',
    'hidden',
    'slot',
    'part',
    'is',
    'key',
    'ref',
  ]
  const ignoreList = config.ignoreAttributes || defaultIgnoreList

  const shouldIgnore = (attr: string): boolean => {
    // Remove any variant prefix for ignore check
    const baseAttr = attr.includes(':') ? attr.split(':').pop()! : attr

    // Check ignore list
    for (const pattern of ignoreList) {
      if (pattern.endsWith('*')) {
        if (baseAttr.startsWith(pattern.slice(0, -1))) return true
      }
else if (baseAttr === pattern) {
        return true
      }
    }
    // Also ignore attributes starting with on (event handlers)
    if (baseAttr.startsWith('on')) return true
    // Ignore data-* and aria-*
    if (baseAttr.startsWith('data-') || baseAttr.startsWith('aria-')) return true
    return false
  }

  // Extract all attributes from all tags
  // Match each tag separately
  const tagPattern = /<([a-z][a-z0-9-]*)\s([^>]*)>/gi
  let tagMatch

  // eslint-disable-next-line no-cond-assign
  while ((tagMatch = tagPattern.exec(content)) !== null) {
    const attributesStr = tagMatch[2]

    // Parse attributes from this tag
    // Match both value attributes and boolean attributes
    // Updated pattern to support colons in attribute names for variants: tc-hover:bg="blue-500"
    // Use greedy match for attribute name to capture full dark:hover:bg style names
    const attrPattern = /([a-z][a-z0-9-:]*)(?:=["']([^"']*)["'])?(?=\s|$|\/?>)/gi
    let attrMatch

    // eslint-disable-next-line no-cond-assign
    while ((attrMatch = attrPattern.exec(attributesStr)) !== null) {
      let attrName = attrMatch[1]
      const attrValue = attrMatch[2]

      // Handle prefix
      if (prefix) {
        if (!attrName.startsWith(prefix)) continue
        attrName = attrName.slice(prefix.length)
      }

      // Skip ignored attributes
      if (shouldIgnore(attrName)) continue

      // Check for variant prefix in attribute name: hover:bg, dark:text, etc.
      let variantPrefix = ''
      let utilityName = attrName

      // Extract variant(s) if present
      const variantMatch = attrName.match(/^((?:[a-z@][a-z0-9-]*:)+)([a-z][a-z0-9-]*)$/i)
      if (variantMatch) {
        const potentialVariants = variantMatch[1].slice(0, -1).split(':')
        // Verify all are valid variants
        const allVariants = potentialVariants.every(v => variantPrefixes.has(v))
        if (allVariants) {
          variantPrefix = variantMatch[1]
          utilityName = variantMatch[2]
        }
      }

      if (attrValue !== undefined) {
        // Value attribute: bg="blue-500" -> bg-blue-500
        // Or with variant: hover:bg="blue-600" -> hover:bg-blue-600
        const values = attrValue.split(/\s+/).filter(Boolean)
        for (const v of values) {
          const className = `${variantPrefix}${utilityName}-${v}`
          // Strip all variant prefixes for validation (e.g., dark:hover:bg-gray-800 -> bg-gray-800)
          if (isValidUtilityName(className.replace(/^(?:[a-z@][a-z0-9-]*:)+/gi, ''))) {
            classes.add(className)
          }
        }
      }
else {
        // Boolean attribute: flex -> flex
        // Or with variant: hover:underline -> hover:underline
        const className = `${variantPrefix}${utilityName}`
        if (isValidUtilityName(utilityName)) {
          classes.add(className)
        }
      }
    }
  }

  return classes
}

/**
 * Check if a string looks like a valid utility name (for attributify)
 * More permissive than isValidClassName since we need to match potential utilities
*/
function isValidUtilityName(name: string): boolean {
  if (!name || name.length === 0) return false
  // Must start with letter, can contain letters, numbers, dashes, slashes (for fractions)
  // Can have arbitrary values in brackets
  return /^[a-z][a-z0-9-/]*(?:-\[[^\]]+\])?$/i.test(name)
}

/**
 * Parses a utility class string into its components
 * Examples: "p-4" -> {raw: "p-4", variants: [], utility: "p", value: "4", important: false, arbitrary: false}
 *          "hover:bg-blue-500" -> {raw: "hover:bg-blue-500", variants: ["hover"], utility: "bg", value: "blue-500", important: false, arbitrary: false}
 *          "!p-4" -> {raw: "!p-4", variants: [], utility: "p", value: "4", important: true, arbitrary: false}
 *          "w-[100px]" -> {raw: "w-[100px]", variants: [], utility: "w", value: "100px", important: false, arbitrary: true}
*/
export function parseClass(className: string): ParsedClass {
  // Check cache first
  const cached = parseCache.get(className)
  if (cached) {
    return cached
  }

  return cacheSet(parseCache, className, parseClassImpl(className))
}

/** Utilities whose value can take a modifier: `bg-[#fff]/50`, `text-[14px]/[1.5]`. */
const MODIFIED_UTILITIES: ReadonlySet<string> = new Set([
  'bg', 'text', 'border', 'ring', 'placeholder', 'divide', 'accent', 'caret',
  'fill', 'stroke', 'outline', 'decoration', 'shadow', 'ring-offset',
  'from', 'via', 'to', 'border-t', 'border-r', 'border-b', 'border-l',
  'border-x', 'border-y', 'border-s', 'border-e', 'border-bs', 'border-be',
  'inset-shadow', 'inset-ring', 'text-shadow', 'drop-shadow', 'column-rule',
  'text-emphasis-color', 'scrollbar-thumb', 'scrollbar-track',
])

/** Utilities that are a single word even though they contain a dash. */
const WHOLE_NAMES: ReadonlySet<string> = new Set([
  'inline-block', 'inline-flex', 'inline-grid', 'flex-row', 'flex-row-reverse',
  'flex-col', 'flex-col-reverse', 'flex-wrap', 'flex-wrap-reverse',
  'flex-nowrap', 'flex-1', 'flex-auto', 'flex-initial', 'flex-none',
  'flex-grow', 'flex-shrink', 'divide-x', 'divide-y', 'drop-shadow',
])

/**
 * Utilities whose own name contains a dash. Any other name ends at the first
 * one: without `font-stretch` here, `font-stretch-expanded` would be the
 * value `stretch-expanded` of `font`.
 */
const DASHED_NAMES: ReadonlySet<string> = new Set([
  'animate-delay', 'animate-duration', 'animate-ease', 'animate-iteration', 'auto-cols',
  'auto-rows', 'backdrop-blur', 'backdrop-brightness', 'backdrop-contrast',
  'backdrop-grayscale', 'backdrop-hue-rotate', 'backdrop-invert',
  'backdrop-opacity', 'backdrop-saturate', 'backdrop-sepia', 'bg-blend',
  'border-b', 'border-be', 'border-bs', 'border-e', 'border-l',
  'border-opacity', 'border-r', 'border-s', 'border-spacing',
  'border-spacing-x', 'border-spacing-y', 'border-t', 'border-x', 'border-y',
  'col-end', 'col-span', 'col-start', 'column-gap', 'column-rule', 'divide-x',
  'divide-y', 'drop-shadow', 'flex-grow', 'flex-shrink', 'font-features',
  'font-stretch',
  'form-checkbox', 'form-input', 'form-multiselect', 'form-radio',
  'form-select', 'form-textarea', 'gap-x', 'gap-y', 'grid-cols', 'grid-flow',
  'grid-rows', 'hue-rotate', 'inset-be', 'inset-bs', 'inset-e', 'inset-s',
  'inset-x', 'inset-y', 'justify-self', 'line-clamp', 'list-image',
  'mask-clip', 'mask-composite', 'mask-image', 'mask-mode', 'mask-origin',
  'mask-position', 'mask-repeat', 'mask-size', 'mask-type', 'max-block',
  'max-h', 'max-inline', 'max-w', 'min-block', 'min-h', 'min-inline', 'min-w',
  'mix-blend', 'outline-offset', 'overflow-x', 'overflow-y',
  'perspective-origin', 'ring-offset', 'ring-opacity', 'rotate-x', 'rotate-y',
  'rotate-z', 'rounded-b', 'rounded-bl', 'rounded-br', 'rounded-e',
  'rounded-ee', 'rounded-es', 'rounded-l', 'rounded-r', 'rounded-s',
  'rounded-se', 'rounded-ss', 'rounded-t', 'rounded-tl', 'rounded-tr',
  'row-end', 'row-span', 'row-start', 'scale-x', 'scale-y', 'scale-z',
  'scroll-m', 'scroll-mb', 'scroll-mbe', 'scroll-mbs', 'scroll-me',
  'scroll-ml', 'scroll-mr', 'scroll-ms', 'scroll-mt', 'scroll-mx',
  'scroll-my', 'scroll-p', 'scroll-pb', 'scroll-pbe', 'scroll-pbs',
  'scroll-pe', 'scroll-pl', 'scroll-pr', 'scroll-ps', 'scroll-pt',
  'scroll-px', 'scroll-py', 'scrollbar-thumb', 'scrollbar-track', 'skew-x',
  'skew-y', 'space-x', 'space-y', 'stroke-dasharray', 'stroke-dashoffset',
  'text-emphasis', 'text-emphasis-color', 'text-shadow', 'translate-x',
  'translate-y', 'translate-z', 'underline-offset', 'word-spacing',
])

/** Utilities that take the name of a property, which a variable can look like. */
const NAME_UTILITIES: ReadonlySet<string> = new Set(['transition', 'will-change', 'animate'])

/** `color:`, `length:` and the like: which kind of value a bracketed one is. */
const TYPE_HINT = /^(color|length|size|bg-size|url|number|percentage|position|line-width|absolute-size|relative-size|image|angle|time|flex|string|family-name):(.*)$/is

/** `[mask-type:luminance]`, `[--My_Var2:1px]` */
const ARBITRARY_PROPERTY = /^\[(--[\w-]+|[a-z-]+):(.+)\]$/s

/** Everything in a class name after its variants and important marker. */
type UtilityParts = Pick<ParsedClass, 'utility' | 'value' | 'arbitrary' | 'modified' | 'modifierArbitrary' | 'typeHint'>

/**
 * Split a class into variants, utility and value. The variants are peeled off
 * outside brackets, since those in `[&:hover]:` or `[color:red]` have colons
 * of their own, so every kind of variant works with every kind of utility.
 */
function parseClassImpl(className: string): ParsedClass {
  const variants = splitTopLevel(className, ':')
  let token = variants.pop()!
  let important = false

  // `!p-4` and `hover:!p-4`, or Tailwind v4's `p-4!`; `!hover:p-4` as well.
  const first = variants.length > 0 ? variants[0]! : ''
  if (first.length > 1 && first.startsWith('!')) {
    important = true
    variants[0] = first.slice(1)
  }
  if (token.startsWith('!')) {
    important = true
    token = token.slice(1)
  }
  if (token.length > 1 && token.endsWith('!')) {
    important = true
    token = token.slice(0, -1)
  }

  return { raw: className, base: token, variants, important, ...parseUtility(token) }
}

function parseUtility(token: string): UtilityParts {
  const property = token.startsWith('[') ? ARBITRARY_PROPERTY.exec(token) : null
  if (property && bracketed(token) !== undefined)
    return { utility: property[1]!, value: decodeArbitrary(property[2]!), arbitrary: true }

  const arbitrary = parseArbitraryValue(token)
  if (arbitrary)
    return arbitrary
  if (WHOLE_NAMES.has(token))
    return { utility: token, value: undefined, arbitrary: false }

  const negative = token.startsWith('-')
  const positive = negative ? token.slice(1) : token
  const split = splitUtilityName(positive)
  if (split === undefined)
    return { utility: positive, value: undefined, arbitrary: false }
  return {
    utility: positive.slice(0, split),
    value: `${negative ? '-' : ''}${positive.slice(split + 1)}`,
    arbitrary: false,
  }
}

/**
 * `w-[10px]`, `-top-[3px]`, `text-[color:red]`, `bg-[#fff]/50` and
 * `bg-[#fff]/[0.5]`, and the same with a variable: `w-(--x)`.
 */
function parseArbitraryValue(token: string): UtilityParts | undefined {
  const match = /^(-?)([a-z][a-z-]*?)-(?=[[(])/.exec(token)
  if (match === null)
    return undefined
  const utility = match[2]!
  let text = token.slice(match[0].length)

  let modifier: string | undefined
  if (MODIFIED_UTILITIES.has(utility)) {
    const pieces = splitTopLevel(text, '/')
    if (pieces.length === 2 && pieces[1] !== '')
      [text, modifier] = pieces as [string, string]
  }

  let value = unwrapArbitrary(text, NAME_UTILITIES.has(utility))
  if (value === undefined)
    return undefined
  let typeHint: string | undefined
  const hinted = TYPE_HINT.exec(value)
  if (hinted) {
    typeHint = hinted[1]!.toLowerCase()
    value = hinted[2]!
  }

  if (match[1] === '-') {
    // Only a number or a function has an opposite.
    if (!/^[+-]?[\d.]|^[\w-]+\(/.test(value))
      return undefined
    value = negate(value)
  }
  if (modifier === undefined)
    return { utility, value, arbitrary: true, typeHint }

  // Rules that care about the modifier (a line height or an opacity) split it
  // off again at the last slash outside brackets.
  const fraction = unwrapArbitrary(modifier)
  return { utility, value: `${value}/${fraction ?? modifier}`, arbitrary: true, modified: true, modifierArbitrary: fraction !== undefined, typeHint }
}

/** Where the dash after a utility's name is, or undefined when it has no value. */
function splitUtilityName(token: string): number | undefined {
  let split: number | undefined
  for (let i = 0; i < token.length - 1; i++) {
    const code = token.charCodeAt(i)
    if (code === 45) { // '-'
      if (i === 0 || token.charCodeAt(i - 1) === 45)
        break
      if (split === undefined || DASHED_NAMES.has(token.slice(0, i)))
        split = i
    }
    else if (code < 97 || code > 122) { // not a-z
      break
    }
  }
  return split
}

/**
 * Does this segment name an arbitrary property — `[color:red]`?
*/
function isArbitraryPropertySegment(segment: string): boolean {
  return /^\[[a-z-]+:[^\]]+\]$/i.test(segment)
}

/**
 * Does this segment name a variant?
 *
 * Variants are not all word-shaped, and a word-shaped-only pattern quietly
 * rejected whole families: `@sm` and `@min-[400px]` are container queries,
 * `*` and `**` the child and descendant combinators, and `[&>p]` an arbitrary
 * selector. The generator builds all of them; none could be reached from
 * scanned markup.
*/
function isVariantSegment(segment: string): boolean {
  if (!segment)
    return false

  // The child (`*`) and descendant (`**`) combinators.
  if (segment === '*' || segment === '**')
    return true

  // An arbitrary selector variant: `[&>p]`, `[&_li]`.
  if (segment.startsWith('[') && segment.endsWith(']'))
    return segment.length > 2

  // A word, optionally `@`-prefixed for a container query, optionally carrying
  // an arbitrary argument and a `/name` container or group label: `hover`,
  // `group-hover`, `data-[state=open]`, `nth-[3n+1]`, `supports-[display:grid]`,
  // `@sm`, `@max-md`, `@min-[400px]`, `@sm/sidebar`, `group/item`.
  //
  // A breakpoint may start with a digit (`2xl`, `3xl`). Requiring a letter
  // first dropped every `2xl:` class at the scanner, so the widest default
  // breakpoint generated nothing from markup while `xl:` beside it worked.
  return /^(?:@[a-z0-9]|[a-z]|\d+[a-z])[a-z0-9.-]*(?:\[[^\]]+\])?(?:\/[\w-]+)?$/i.test(segment)
}

/**
 * Does this segment name a utility — the last, non-variant part of a class?
*/
function isUtilitySegment(segment: string, bracketConfig?: BracketSyntaxConfig): boolean {
  // `hover:![color:red]` puts the bang here rather than on the whole class.
  let base = segment
  if (base.startsWith('!'))
    base = base.slice(1)
  if (base.endsWith('!'))
    base = base.slice(0, -1)
  if (!base)
    return false

  // Arbitrary properties like [color:red], [mask-type:luminance]
  if (isArbitraryPropertySegment(base))
    return true

  // Bracket syntax: flex[col jc-center ai-center]
  if (bracketConfig?.enabled && /^[a-z]+\[[^\]]+\]$/i.test(base))
    return true

  // Standard utility classes with optional:
  // - - prefix (negative values)
  // - @ prefix: `@container` and `@container/sidebar` are utilities, not
  //   variants — they establish the container that `@sm:` then queries, so
  //   rejecting them here left the queries with nothing to resolve against.
  //   It also admits `@scope/pkg` from an import string as a candidate; the
  //   generator is what declines those, and the test asserts the emitted
  //   sheet rather than the candidate set for exactly that reason.
  // - Arbitrary values in brackets like -[100px] or -[#ff0000]
  // - Decimal values like py-2.5, gap-0.5
  // - Opacity modifiers like bg-white/55, ring-black/[0.06]
  //
  // The modifier was missing, which made this reject every `.../<n>` class the
  // generator happily builds. It only ever bit the paths that filter through
  // here — the unquoted-attribute fallback and code strings — so the same class
  // extracted fine from `class="bg-white/55"` and vanished from
  // `const cls = 'bg-white/55'`.
  return /^[-@]?[a-z][a-z0-9.-]*(?:-\[[^\]]+\])?(?:\/(?:[\w.]+|[\w-]+|\[[^\]]+\]))?$/i.test(base)
}

/**
 * Validates if a string is a valid Tailwind utility class name
 * Supports arbitrary values like z-[1], w-[100px], bg-[#ff0000]
 * Supports arbitrary properties like [color:red], under a variant too
 * Supports variants like hover:, focus:, sm:, md:, @sm:, *:, [&>p]:
 * Supports important modifier !
 * Supports negative values like -m-4
 * Supports bracket syntax like flex[col jc-center] when enabled
 * Supports colon syntax like bg:black when enabled
 *
 * Variants are peeled with the same bracket-aware split `parseClass` uses, so
 * the scanner and the generator agree on where a class name's variants end.
 * They did not: the `:` inside `[animation:none]` was read here as a variant
 * separator, so `motion-reduce:[animation:none]` never survived extraction and
 * the generator fix for #36 was unreachable from a real build (ts-css#37). It
 * failed the way #36 did — no error, no warning, no rule.
*/
function isValidClassName(name: string, bracketConfig?: BracketSyntaxConfig): boolean {
  // Quick check for obviously invalid names
  if (!name || name.length === 0) return false

  // Colon syntax: bg:black, w:100%
  if (bracketConfig?.colonSyntax && /^[a-z]+:[^[\]:]+$/i.test(name)) return true

  // Important may sit on the whole class (`!hover:p-2`, `hover:p-2!`) as well
  // as on the utility alone, and `parseClass` strips it here too.
  let bare = name
  if (bare.startsWith('!'))
    bare = bare.slice(1)
  if (bare.endsWith('!'))
    bare = bare.slice(0, -1)
  if (!bare)
    return false

  const segments = splitTopLevelColons(bare)
  for (let i = 0; i < segments.length - 1; i++) {
    if (!isVariantSegment(segments[i]))
      return false
  }

  return isUtilitySegment(segments[segments.length - 1], bracketConfig)
}

/**
 * Split class string preserving bracket groups
 * e.g., "flex[col jc-center] bg:black p-4" -> ["flex[col jc-center]", "bg:black", "p-4"]
*/
function splitClassString(classStr: string): string[] {
  const classes: string[] = []
  let current = ''
  let bracketDepth = 0

  for (const char of classStr) {
    if (char === '[') {
      bracketDepth++
      current += char
    }
else if (char === ']') {
      bracketDepth--
      current += char
    }
else if (/\s/.test(char) && bracketDepth === 0) {
      if (current) {
        classes.push(current)
        current = ''
      }
    }
else {
      current += char
    }
  }

  if (current) {
    classes.push(current)
  }

  return classes
}

/**
 * Extracts all utility classes from content
 * Matches class patterns in HTML/JSX attributes and template strings
 * Supports bracket syntax (e.g., flex[col jc-center]) and attributify mode
*/
export function extractClasses(content: string, options?: ExtractClassesOptions): Set<string> {
  const classes = new Set<string>()

  // Match class="..." and className="..." and className={...}
  const patterns = [
    // eslint-disable-next-line quotes
    /class(?:Name)?=["']([^"']+)["']/g,
    /class(?:Name)?=\{["']([^"']+)["']\}/g,
    /class(?:Name)?=\{`([^`]+)`\}/g,
  ]

  for (const pattern of patterns) {
    let match
    // eslint-disable-next-line no-cond-assign
    while ((match = pattern.exec(content)) !== null) {
      const classStr = match[1]
      // Extract all quoted strings from the class string (handles template literals with expressions)
      const quotedStrings = classStr.match(/["']([^"']+)["']/g)
      if (quotedStrings) {
        for (const quoted of quotedStrings) {
          const cleaned = quoted.replace(/["']/g, '')
          const classNames = splitClassString(cleaned)
          for (const className of classNames) {
            addClassWithExpansion(classes, className, options)
          }
        }
      }

      // Also extract classes not in quotes (for simple cases)
      const cleanedStr = classStr
        .replace(/["'`]/g, ' ')
        .replace(/\$\{[^}]+\}/g, ' ')

      const classNames = splitClassString(cleanedStr)
        .filter(name => isValidClassName(name, options?.bracketSyntax))

      for (const className of classNames) {
        addClassWithExpansion(classes, className, options)
      }
    }
  }

  // Expression-valued class attributes: className={clsx('a', cond && 'b')},
  // className={['a', 'b']}, Astro's class:list={[...]}, Vue's :class="[...]",
  // stx's x-class="cond ? 'a' : 'b'". None of these start with a quote right
  // after `={`, so the patterns above miss them entirely and their classes
  // silently never generate. Only quoted string literals inside the expression
  // are extracted — bare identifiers there are code (clsx, cond, &&), not
  // class names.
  //
  // `x-class` is the same shape as `:class` and needs the same treatment: an
  // stx template that picks its active-state colour in an `x-class` ternary
  // gets no rule for it, so the element renders with the layout applied and
  // the colour missing — white text on nothing.
  const expressionPatterns = [
    /class(?:Name|:list)?=\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g,
    /:class="([^"]*)"/g,
    /:class='([^']*)'/g,
    /\bx-class="([^"]*)"/g,
    /\bx-class='([^']*)'/g,
  ]
  for (const pattern of expressionPatterns) {
    let match
    // eslint-disable-next-line no-cond-assign
    while ((match = pattern.exec(content)) !== null) {
      const quotedStrings = match[1].match(/["'`]([^"'`]*)["'`]/g)
      if (quotedStrings) {
        for (const quoted of quotedStrings) {
          const cleaned = quoted.replace(/["'`]/g, '').replace(/\$\{[^}]+\}/g, ' ')
          for (const className of splitClassString(cleaned)) {
            addClassWithExpansion(classes, className, options)
          }
        }
      }
    }
  }

  // String literals in code. See CodeStringsConfig for why this is not
  // optional in practice.
  if (options?.codeStrings?.enabled !== false) {
    for (const token of extractCodeStringCandidates(content, options?.bracketSyntax)) {
      addClassWithExpansion(classes, token, options)
    }
  }

  // Extract attributify classes if enabled
  if (options?.attributify?.enabled) {
    const attributifyClasses = extractAttributifyClasses(content, options.attributify)
    for (const cls of attributifyClasses) {
      classes.add(cls)
    }
  }

  return classes
}

/**
 * Is this token worth taking from a *code* string?
 *
 * Attributes may say `class="flex"`, and a bare word there is unambiguous: the
 * author is naming a class. A bare word inside a code string is not — `'block'`
 * is far more likely to be a variable's value, an enum member or a word in a
 * sentence than a request for `display: block`. Accepting those would emit CSS
 * nobody asked for, and the offenders are exactly the short English words that
 * appear most often in code: block, table, grid, fixed, static, hidden.
 *
 * So a code-string token has to be *compound* — it must carry a variant
 * separator, an arbitrary-value bracket, an opacity slash or a namespace dash.
 * That is a property no prose word has and every real utility beyond the
 * single-word display helpers does: `bg-blue-500`, `hover:bg-white/55`,
 * `text-[13px]`, `i-hugeicons-search-01`, `dark:ring-white/10`.
 *
 * The rule is deliberately syntactic rather than a list of known namespaces:
 * a project's own custom rules and icon collections have namespaces this file
 * cannot know, and they should work without registering anything here.
 */
function isCodeStringCandidate(token: string, bracketConfig?: BracketSyntaxConfig): boolean {
  if (!/[-:/[]/.test(token))
    return false
  // A leading or trailing dash is punctuation or a range in prose ("well-"),
  // never a utility.
  if (token.startsWith('-') && !/^-[a-z]/i.test(token))
    return false
  return isValidClassName(token, bracketConfig)
}

/**
 * Collect candidate class names from every string literal in `content`.
 *
 * Quote handling follows JavaScript rather than being generic, because getting
 * it wrong is how a scanner silently loses classes. `'` and `"` literals stop
 * at end of line — that is what keeps an apostrophe in a comment ("don't") from
 * opening a span that swallows the rest of the file. Backticks may span lines,
 * and their `${…}` holes are code, so they are blanked out rather than read.
 */
function extractCodeStringCandidates(content: string, bracketConfig?: BracketSyntaxConfig): Set<string> {
  const tokens = new Set<string>()
  const length = content.length
  let i = 0
  // Quotes arrive in source order. Remember the nearest markup boundaries
  // instead of searching the entire preceding bundle again for each literal.
  // Include boundaries inside skipped strings/comments, just as lastIndexOf did.
  const markupBoundaries = /[<>]/g
  let nextMarkupBoundary = markupBoundaries.exec(content)
  let tagStart = -1
  let tagEnd = -1
  // The last significant character outside strings and comments, for telling
  // a regex literal's `/` from division.
  let lastSig = ''

  while (i < length) {
    const quote = content[i]

    // Comments and regex literals are skipped whole. Read as code they are
    // what desynchronises the quote tracking: a backtick in a doc comment
    // ("returns `null`") opened a multi-line "template" that swallowed code up
    // to the next backtick, a quote inside /[&<>"']/ opened a "string", and
    // from then on every literal's quotes were read inside out. In a page
    // that inlines a bundled library before its own script, that silently
    // dropped every class named in the page's code.
    if (quote === '/' && content[i + 1] === '/') {
      const end = content.indexOf('\n', i)
      i = end === -1 ? length : end
      continue
    }
    if (quote === '/' && content[i + 1] === '*') {
      const end = content.indexOf('*/', i + 2)
      i = end === -1 ? length : end + 2
      continue
    }
    if (quote === '/' && (!/[\w$)\]]/.test(lastSig) || followsRegexKeyword(content, i))) {
      const end = regexLiteralEnd(content, i)
      if (end !== -1) {
        i = end
        lastSig = ')'
        continue
      }
    }
    if (quote !== '"' && quote !== '\'' && quote !== '`') {
      if (!/\s/.test(quote))
        lastSig = quote
      i++
      continue
    }
    lastSig = ')'

    while (nextMarkupBoundary && nextMarkupBoundary.index < i) {
      if (nextMarkupBoundary[0] === '<')
        tagStart = nextMarkupBoundary.index
      else
        tagEnd = nextMarkupBoundary.index
      nextMarkupBoundary = markupBoundaries.exec(content)
    }
    const markupAttribute = isMarkupAttributeString(content, i, tagStart, tagEnd)
    const multiline = quote === '`'
    let j = i + 1
    let literal = ''
    let closed = false

    while (j < length) {
      const char = content[j]

      if (char === '\\') {
        // Escaped character: keep the payload, skip the backslash. A class name
        // never contains one, so this only matters for not ending the span.
        literal += content[j + 1] ?? ''
        j += 2
        continue
      }
      if (char === quote) {
        closed = true
        j++
        break
      }
      if (!multiline && char === '\n') {
        // Unterminated single-line literal: almost certainly an apostrophe in
        // prose. Resume scanning from just after it rather than from the end,
        // so a real literal later on the same line is still seen.
        break
      }
      if (multiline && char === '$' && content[j + 1] === '{') {
        // Find the end of the interpolation, tracking nesting so an object
        // literal or a nested template inside it does not end the hole early.
        let depth = 1
        j += 2
        const holeStart = j
        while (j < length && depth > 0) {
          if (content[j] === '{') depth++
          else if (content[j] === '}') depth--
          j++
        }
        // The hole is code rather than part of this literal, but code holds
        // literals of its own: `${{ success: 'text-green-500' }[type]}` is how
        // a toast or badge helper usually keys its classes.
        for (const token of extractCodeStringCandidates(content.slice(holeStart, j - 1), bracketConfig))
          tokens.add(token)
        literal += ' '
        continue
      }

      literal += char
      j++
    }

    if (closed) {
      // Attribute extraction above owns every quoted value inside a markup
      // tag. Treating unrelated values such as CSRF tokens, URLs, or v-html
      // payloads as code strings creates phantom utility classes and can make
      // a classless fragment emit an entire preflight stylesheet.
      if (markupAttribute) {
        // The one thing a prop value is allowed to name is an icon. A
        // component takes its glyph as an attribute (`<EmptyState icon="i-...">`),
        // and a rule that exists nowhere else on the page was never generated:
        // the icon rendered as an empty box. An icon token cannot be a CSRF
        // token, URL or v-html payload, and the generator only emits it when the
        // icon exists, so reading it creates no phantom rule.
        for (const token of literal.match(ICON_TOKEN) ?? [])
          tokens.add(token)
        i = j
        continue
      }
      for (const token of splitClassString(literal)) {
        if (isCodeStringCandidate(token, bracketConfig))
          tokens.add(token)
      }
      i = j
    }
    else {
      i++
    }
  }

  return tokens
}

/**
 * Keywords after which `/` starts a regex literal rather than dividing.
 */
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await', 'instanceof'])

/**
 * Whether the word just before the `/` at `slash` is one of `REGEX_KEYWORDS`.
 *
 * A word before `/` is usually an operand (`total / 2`), which is why the
 * scanner reads it as division. A keyword is the exception: in
 * `return /"/.test(s)` the `/` opens a regex, and reading it as division lets
 * the quote inside open a "string" (stacksjs/stacks#2974). A property access
 * such as `obj.return / 2` is still an operand.
 */
function followsRegexKeyword(content: string, slash: number): boolean {
  let end = slash
  while (end > 0 && /\s/.test(content[end - 1]!)) end--
  let start = end
  while (start > 0 && /[\w$]/.test(content[start - 1]!)) start--
  if (start === end || !REGEX_KEYWORDS.has(content.slice(start, end)))
    return false
  let before = start
  while (before > 0 && /\s/.test(content[before - 1]!)) before--
  return content[before - 1] !== '.'
}

/**
 * Index just past the regex literal whose `/` is at `start`, or -1 when no
 * literal closes on the same line (then it was division after all).
 */
function regexLiteralEnd(content: string, start: number): number {
  let inClass = false
  for (let j = start + 1; j < content.length; j++) {
    const char = content[j]
    if (char === '\n')
      return -1
    if (char === '\\') {
      j++
      continue
    }
    if (char === '[')
      inClass = true
    else if (char === ']')
      inClass = false
    else if (char === '/' && !inClass) {
      let end = j + 1
      while (end < content.length && /[a-z]/i.test(content[end]!)) end++
      return end
    }
  }
  return -1
}

/**
 * `i-<collection>-<name>`, however it is spelled inside a markup attribute:
 * bare (`icon="i-lucide-x"`) or quoted inside a binding (`:icon="'i-lucide-x'"`).
 */
const ICON_TOKEN = /(?<![\w-])i-[a-z0-9]+(?:-[a-z0-9]+)+(?![\w-])/gi

function isMarkupAttributeString(content: string, quoteIndex: number, tagStart: number, tagEnd: number): boolean {
  if (tagStart <= tagEnd)
    return false

  const firstTagChar = content[tagStart + 1]
  if (!firstTagChar || !/[A-Za-z!/]/.test(firstTagChar))
    return false

  let cursor = quoteIndex - 1
  while (cursor > tagStart && /\s/.test(content[cursor]))
    cursor--

  if (content[cursor] === '=')
    return true

  // JSX template literals use className={`...`}; the backtick is wrapped by
  // a single expression brace immediately after the assignment.
  if (content[cursor] === '{') {
    cursor--
    while (cursor > tagStart && /\s/.test(content[cursor]))
      cursor--
    return content[cursor] === '='
  }

  return false
}

/**
 * Helper to add a class with potential bracket syntax expansion
*/
function addClassWithExpansion(classes: Set<string>, className: string, options?: ExtractClassesOptions): void {
  if (options?.bracketSyntax?.enabled) {
    // Check if this is bracket or colon syntax
    const hasBracket = /^[a-z]+\[[^\]]+\]$/i.test(className)
    const hasColon = options.bracketSyntax.colonSyntax && /^[a-z]+:[^[\]]+$/i.test(className)

    if (hasBracket || hasColon) {
      const expanded = expandBracketSyntax(className, options.bracketSyntax)
      for (const cls of expanded) {
        classes.add(cls)
      }
      return
    }
  }
  classes.add(className)
}
