import type { ParsedClass } from './types'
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

/**
 * Drop the module-level parse caches. Exposed for long-lived hosts that want
 * to reclaim the memory between builds; correctness never depends on it.
 */
export function clearParseCaches(): void {
  parseCache.clear()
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
    if (pieces.length === 2 && pieces[1] !== '') {
      text = pieces[0]!
      modifier = pieces[1]
    }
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
