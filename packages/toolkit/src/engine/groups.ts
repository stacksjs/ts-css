/**
 * Utilities written together: `flex[col jc-center ai-center]`,
 * `text[white 2rem 700]`, `md:p[4 hover:8]`, and `bg:black` for `bg-black`.
 */
import type { BracketSyntaxConfig } from './types'
import { splitTopLevel } from './arbitrary'
import { table } from './table'
import { isVariantName } from './variants'

/**
 * Default aliases for bracket syntax
 * Maps shorthand to full utility part
*/
const DEFAULT_ALIASES: Record<string, string> = table({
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
})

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
const GROUPS: Record<string, {
  // How to expand each part within brackets
  expand: (part: string, aliases: Record<string, string>) => string | null
  // Optional: handle multi-value patterns like w[min 200px]
  multiValue?: (parts: string[], aliases: Record<string, string>) => string[] | null
}> = table({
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
})

/** Stable for the life of a config, which is asked for every class. */
const aliasCache = new WeakMap<BracketSyntaxConfig, Record<string, string>>()

function resolveAliases(config?: BracketSyntaxConfig): Record<string, string> {
  if (!config?.aliases)
    return DEFAULT_ALIASES
  let aliases = aliasCache.get(config)
  if (!aliases) {
    aliases = table({ ...DEFAULT_ALIASES, ...config.aliases })
    aliasCache.set(config, aliases)
  }
  return aliases
}

interface Decorated {
  /** `hover:md:` */
  variants: string
  important: boolean
  negative: boolean
  name: string
}

/** Take the variants, `!` and `-` off `text`. */
function undecorate(text: string): Decorated {
  const segments = splitTopLevel(text, ':')
  let count = 0
  while (count < segments.length - 1 && isVariantName(segments[count]!.replace(/^!/, '')))
    count++
  const variants = segments.slice(0, count).map(variant => `${variant}:`).join('')
  let name = segments.slice(count).join(':')
  const important = variants.startsWith('!') || name.startsWith('!') || name.endsWith('!')
  name = name.replace(/^!/, '').replace(/!$/, '')
  const negative = name.startsWith('-')
  return { variants: variants.replace(/^!/, ''), important, negative, name: negative ? name.slice(1) : name }
}

function withValue(name: string, value: string): string {
  return needsArbitraryBrackets(value) ? `${name}-[${value}]` : `${name}-${value}`
}

/**
 * Expand grouped syntax into individual class names. Anything else is
 * returned as it is.
 * e.g., flex[col jc-center ai-center] -> ['flex-col', 'justify-center', 'items-center']
 * e.g., text[white 2rem 700] -> ['text-white', 'text-[2rem]', 'font-bold']
 * e.g., h[min 100vh] -> ['min-h-[100vh]']
 * e.g., hover:flex[col] -> ['hover:flex-col']
 * e.g., flex[md:col lg:row] -> ['md:flex-col', 'lg:flex-row']
 * e.g., -m[4] or m[-4] -> ['-m-4']
 */
export function expandBracketSyntax(className: string, config?: BracketSyntaxConfig): string[] {
  const outer = undecorate(className)
  const { name } = outer

  const colon = config?.colonSyntax === true ? /^([a-z][a-z0-9-]*):([^[\]:]+)$/i.exec(name) : null
  // `w-[100px]` is one utility with a value: groups have no dash there.
  const group = /^([a-z](?:[a-z0-9-]*[a-z0-9])?)\[([^\]]*)\]$/i.exec(name)
  if (colon === null && group === null)
    return [className]

  const decorate = (utility: string, inner?: Decorated): string => {
    const important = outer.important || inner?.important === true
    // Two signs cancel out: `-m[-4]` is `m-4`.
    const negative = outer.negative !== (inner?.negative === true)
    return `${outer.variants}${inner?.variants ?? ''}${important ? '!' : ''}${negative ? '-' : ''}${utility}`
  }

  if (colon !== null) {
    const value = undecorate(colon[2]!)
    return [decorate(withValue(colon[1]!, value.name), value)]
  }

  const prefix = group![1]!
  const parts = group![2]!.split(/\s+/).filter(Boolean)
  const aliases = resolveAliases(config)
  const known = GROUPS[prefix.toLowerCase()]
  const together = known?.multiValue?.(parts, aliases)
  if (together)
    return together.map(utility => decorate(utility))

  const expanded: string[] = []
  for (const part of parts) {
    const inner = undecorate(part)
    // `card[a b]` is `card-a card-b`.
    const utility = known ? known.expand(inner.name, aliases) : withValue(prefix, inner.name)
    if (utility !== null)
      expanded.push(decorate(utility, inner))
  }
  return expanded
}
