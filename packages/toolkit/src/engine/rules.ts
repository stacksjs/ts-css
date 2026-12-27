import type { CssConfig, ParsedClass, UtilityRuleResult } from './types'
import { colorModifierSlashIndex } from './color-modifier'
import { advancedRules, arbitraryPropertyRule } from './rules-advanced'
import { effectsRules } from './rules-effects'
import { maskRules } from './rules-mask'
import { shadowRules } from './rules-shadow'
import { formsRules } from './rules-forms'
import { gridRules } from './rules-grid'
import { iconRule } from './rules-icons'
import { interactivityRules } from './rules-interactivity'
import { layoutRules } from './rules-layout'
import { transformsRules } from './rules-transforms'
import { lineHeightValue, typographyRules } from './rules-typography'
import { unwrapArbitrary } from './arbitrary'
import { fractionToPercent, isNumber } from './format'
import { applyOpacity, isColorLiteral, resolveColorValue, splitColor, utilityColor, valueKind } from './color'
import { containerWidth, HEIGHT_SIZES, pixels, setAll, signedSpacing, sizeLength, spacingLength, SQUARE_SIZES, WIDTH_SIZES } from './lengths'

import { own, table } from './table'

export { applyOpacity, resolveColorValue, themeColorValue } from './color'

const FLEX_DIRECTION_DIRECTIONS: Record<string, string> = table({
  'flex-row': 'row',
  'flex-row-reverse': 'row-reverse',
  'flex-col': 'column',
  'flex-col-reverse': 'column-reverse',
})

const FLEX_WRAP_WRAPS: Record<string, string> = table({
  'flex-wrap': 'wrap',
  'flex-wrap-reverse': 'wrap-reverse',
  'flex-nowrap': 'nowrap',
})

export type UtilityRule = (_parsed: ParsedClass, _config: CssConfig) => Record<string, string> | UtilityRuleResult | undefined

/**
 * Built-in utility rules
 * Each rule checks if it matches the parsed class and returns CSS properties
*/

// Display utilities
export const displayRule: UtilityRule = (parsed) => {
  // Single-token displays: .block, .flex, .grid, .hidden, .contents, etc.
  const singleToken = ['block', 'inline-block', 'inline', 'flex', 'inline-flex', 'grid', 'inline-grid', 'hidden', 'none', 'contents', 'flow-root', 'list-item']
  if (singleToken.includes(parsed.utility) && !parsed.value) {
    return { display: parsed.utility === 'hidden' ? 'none' : parsed.utility }
  }

  // Table family (Tailwind parity): .table, .table-cell, .table-row,
  // .table-row-group, .table-column, .table-column-group, .table-header-group,
  // .table-footer-group, .table-caption — all map to display: table-*.
  // Skip `auto`/`fixed` which are handled by tableLayoutRule (table-layout css
  // property) and `inline` which is handled below as `inline-table`.
  if (parsed.utility === 'table') {
    if (!parsed.value) return { display: 'table' }
    const tableDisplays = new Set(['cell', 'row', 'row-group', 'column', 'column-group', 'header-group', 'footer-group', 'caption'])
    if (tableDisplays.has(parsed.value)) return { display: `table-${parsed.value}` }
  }

  // Two-token displays the parser splits at the first `-` boundary:
  //   `inline-table` → utility=`inline`,  value=`table`
  //   `flow-root`    → utility=`flow`,    value=`root`
  //   `list-item`    → utility=`list`,    value=`item`
  if (parsed.utility === 'inline' && parsed.value === 'table') return { display: 'inline-table' }
  if (parsed.utility === 'flow' && parsed.value === 'root') return { display: 'flow-root' }
  if (parsed.utility === 'list' && parsed.value === 'item') return { display: 'list-item' }
}

// Scrollbar utilities
const SCROLLBAR_WIDTHS: Record<string, string> = table({
  auto: 'auto',
  thin: 'thin',
  none: 'none',
})

export const scrollbarRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'scrollbar' && parsed.value) {
    const width = SCROLLBAR_WIDTHS[parsed.value]
    if (width) {
      return { 'scrollbar-width': width }
    }
  }
}

// Content property for pseudo-elements: content-none, content-empty, content-['hello']
export const contentPropertyRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'content') {
    if (parsed.value === 'none') return { content: 'none' }
    if (parsed.value === 'empty') return { content: '""' }
    if (parsed.arbitrary && parsed.value) return { content: parsed.value }
  }
}

/** `@container`, `@container/card`, `@container-size/card`, `@container-normal`. */
export const containerRule: UtilityRule = (parsed) => {
  const match = /^@container(-normal|-size)?(?:\/(.+))?$/.exec(parsed.base)
  if (!match)
    return undefined
  const type = match[1] === undefined ? 'inline-size' : match[1].slice(1)
  return match[2] === undefined
    ? { 'container-type': type }
    : { 'container-type': type, 'container-name': match[2] } as Record<string, string>
}

// Flexbox utilities
export const flexDirectionRule: UtilityRule = (parsed) => {
  return parsed.value === undefined && FLEX_DIRECTION_DIRECTIONS[parsed.utility] ? { 'flex-direction': FLEX_DIRECTION_DIRECTIONS[parsed.utility] } : undefined
}

export const flexWrapRule: UtilityRule = (parsed) => {
  return parsed.value === undefined && FLEX_WRAP_WRAPS[parsed.utility] ? { 'flex-wrap': FLEX_WRAP_WRAPS[parsed.utility] } : undefined
}

// Handle named flex values
const FLEX_VALUES: Record<string, string> = table({
  'flex-1': '1 1 0%',
  'flex-auto': '1 1 auto',
  'flex-initial': '0 1 auto',
  'flex-none': 'none',
})

/** `flex-1`, `flex-2`, `flex-1/2`, `flex-[2_2_0%]`. */
export const flexRule: UtilityRule = (parsed) => {
  const named = FLEX_VALUES[parsed.utility]
  if (named)
    return { flex: named }
  if (parsed.utility !== 'flex' || !parsed.value)
    return undefined
  if (parsed.arbitrary || /^\d+$/.test(parsed.value))
    return { flex: parsed.value }
  const fraction = /^(\d+)\/(\d+)$/.exec(parsed.value)
  return fraction ? setAll(['flex'], fractionToPercent(Number(fraction[1]), Number(fraction[2]))) : undefined
}

const FLEX_FACTORS: Record<string, string> = table({
  'grow': 'flex-grow',
  'shrink': 'flex-shrink',
  'flex-grow': 'flex-grow',
  'flex-shrink': 'flex-shrink',
})

/** `grow`, `shrink-0`, `flex-grow-2`, `grow-[1.5]`. */
export const flexFactorRule: UtilityRule = (parsed) => {
  const property = FLEX_FACTORS[parsed.utility]
  const factor = parsed.value ?? '1'
  return property && (parsed.arbitrary || isNumber(factor)) ? { [property]: factor } : undefined
}

// `safe` falls back to start alignment rather than letting centred content
// overflow both edges of its container and become unreachable.
const JUSTIFY_CONTENT_VALUES: Record<string, string> = table({
  'start': 'flex-start',
  'end': 'flex-end',
  'center': 'center',
  'between': 'space-between',
  'around': 'space-around',
  'evenly': 'space-evenly',
  'normal': 'normal',
  'stretch': 'stretch',
  'baseline': 'baseline',
  'center-safe': 'safe center',
  'end-safe': 'safe flex-end',
})

export const justifyContentRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'justify' && parsed.value) {
    // Handle named values
    if (JUSTIFY_CONTENT_VALUES[parsed.value]) {
      return { 'justify-content': JUSTIFY_CONTENT_VALUES[parsed.value] }
    }
    // Handle arbitrary values
    if (parsed.arbitrary) {
      return { 'justify-content': parsed.value }
    }
  }
  return undefined
}

const ALIGN_ITEMS_VALUES: Record<string, string> = table({
  'start': 'flex-start',
  'end': 'flex-end',
  'center': 'center',
  'baseline': 'baseline',
  'baseline-last': 'last baseline',
  'stretch': 'stretch',
  'center-safe': 'safe center',
  'end-safe': 'safe flex-end',
})

export const alignItemsRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'items' && parsed.value) {
    // Handle named values
    if (ALIGN_ITEMS_VALUES[parsed.value]) {
      return { 'align-items': ALIGN_ITEMS_VALUES[parsed.value] }
    }
    // Handle arbitrary values
    if (parsed.arbitrary) {
      return { 'align-items': parsed.value }
    }
  }
  return undefined
}

const JUSTIFY_ITEMS_VALUES: Record<string, string> = table({
  'start': 'start',
  'end': 'end',
  'center': 'center',
  'stretch': 'stretch',
  'normal': 'normal',
  'center-safe': 'safe center',
  'end-safe': 'safe end',
})

/** `justify-items-center`, which parses as the value `items-center` of `justify`. */
export const justifyItemsRule: UtilityRule = (parsed) => {
  if (!parsed.value)
    return undefined
  if (parsed.utility === 'justify-items')
    return parsed.arbitrary ? { 'justify-items': parsed.value } : undefined
  if (parsed.utility !== 'justify' || !parsed.value.startsWith('items-'))
    return undefined
  const value = JUSTIFY_ITEMS_VALUES[parsed.value.slice('items-'.length)]
  return value ? { 'justify-items': value } : undefined
}

const ALIGN_CONTENT_VALUES: Record<string, string> = table({
  'normal': 'normal',
  'start': 'flex-start',
  'end': 'flex-end',
  'center': 'center',
  'between': 'space-between',
  'around': 'space-around',
  'evenly': 'space-evenly',
  'baseline': 'baseline',
  'stretch': 'stretch',
  'center-safe': 'safe center',
  'end-safe': 'safe flex-end',
})

export const alignContentRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'content' && parsed.value) {
    return ALIGN_CONTENT_VALUES[parsed.value] ? { 'align-content': ALIGN_CONTENT_VALUES[parsed.value] } : undefined
  }
  return undefined
}

/** Which properties a utility sets. The logical ones follow the direction of the text. */
const SPACING_PREFIXES: Record<string, string[]> = table({
  p: ['padding'],
  px: ['padding-left', 'padding-right'],
  py: ['padding-top', 'padding-bottom'],
  pt: ['padding-top'],
  pr: ['padding-right'],
  pb: ['padding-bottom'],
  pl: ['padding-left'],
  ps: ['padding-inline-start'],
  pe: ['padding-inline-end'],
  pbs: ['padding-block-start'],
  pbe: ['padding-block-end'],
  m: ['margin'],
  mx: ['margin-left', 'margin-right'],
  my: ['margin-top', 'margin-bottom'],
  mt: ['margin-top'],
  mr: ['margin-right'],
  mb: ['margin-bottom'],
  ml: ['margin-left'],
  ms: ['margin-inline-start'],
  me: ['margin-inline-end'],
  mbs: ['margin-block-start'],
  mbe: ['margin-block-end'],
})

/** `p-4`, `-mt-2`, `mx-auto`, `ps-[3px]`. Only margins can be negative or auto. */
export const spacingRule: UtilityRule = (parsed, config) => {
  const properties = SPACING_PREFIXES[parsed.utility]
  if (!properties || !parsed.value)
    return undefined
  if (parsed.utility.startsWith('m'))
    return setAll(properties, parsed.value === 'auto' ? 'auto' : signedSpacing(parsed, config))
  // Only a sign in front of brackets still shows here: `-p-[var(--x)]`.
  return parsed.base.startsWith('-') ? undefined : setAll(properties, spacingLength(parsed, config))
}

const SIZE_PROPERTIES: Record<string, { properties: string[], names: Record<string, string> }> = table({
  w: { properties: ['width'], names: WIDTH_SIZES },
  h: { properties: ['height'], names: HEIGHT_SIZES },
  size: { properties: ['width', 'height'], names: SQUARE_SIZES },
  inline: { properties: ['inline-size'], names: WIDTH_SIZES },
  block: { properties: ['block-size'], names: HEIGHT_SIZES },
})

/** `w-1/2`, `h-screen`, `size-4`, `inline-dvw`. */
export const sizingRule: UtilityRule = (parsed, config) => {
  const target = SIZE_PROPERTIES[parsed.utility]
  if (!target || !parsed.value)
    return undefined
  const size = sizeLength(parsed, config, target.names)
  // Containers have a width and no height.
  return setAll(target.properties, size ?? (target.names === WIDTH_SIZES ? containerWidth(parsed.value, config) : undefined))
}

// Color utilities (background, text, border)

// Pre-computed color property map (avoid object creation)
const COLOR_PROPS: Record<string, string> = table({
  bg: 'background-color',
  text: 'color',
  border: 'border-color',
})

/**
 * Where a typed arbitrary value lands, per colour utility.
 *
 * `bg-[…]`, `text-[…]` and `border-[…]` all default to a colour, so a value
 * that announces itself as something else — `bg-[position:right_1rem_center]`,
 * `border-[length:3px]` — used to fall through the colour resolver and be
 * emitted as `background-color: right 1rem center` / `border-color: 3px`:
 * declarations the browser drops, silently costing the author the utility they
 * asked for. The parser already separates the hint from the value; this is the
 * table that says what each hint means.
 */
const TYPE_HINT_PROPS: Record<string, Record<string, string>> = table({
  bg: {
    color: 'background-color',
    image: 'background-image',
    url: 'background-image',
    position: 'background-position',
    // Tailwind reads a percentage on `bg-[…]` as a position, not a size.
    percentage: 'background-position',
    length: 'background-size',
    size: 'background-size',
    'bg-size': 'background-size',
  },
  text: {
    color: 'color',
    length: 'font-size',
    'absolute-size': 'font-size',
    'relative-size': 'font-size',
    'family-name': 'font-family',
  },
  border: {
    color: 'border-color',
    length: 'border-width',
    'line-width': 'border-width',
  },
})

/** Type hints that make `text-[…]` a font-size rather than something else. */
const FONT_SIZE_TYPE_HINTS = new Set(['length', 'absolute-size', 'relative-size', 'percentage', 'number'])

/** CSS functions that produce an <image>, so `bg-[…]` means background-image. */
const IMAGE_VALUE_RE = /^(?:url|(?:repeating-)?(?:linear|radial|conic)-gradient|image-set|-webkit-image-set|cross-fade|element|paint)\(/i

/** `center`, `left_10px_top` or `50%`: where a background goes, not its color. */
const POSITION_VALUE_RE = /^(?:(?:center|top|right|bottom|left|[+-]?[\d.]+(?:%|[a-z]+)?|calc\([^,]*\))(?:\s+|$))+$/i

export const colorRule: UtilityRule = (parsed, config) => {
  const prop = COLOR_PROPS[parsed.utility]
  const value = parsed.value
  if (!prop || !value)
    return undefined

  if (parsed.arbitrary && !(parsed.modified && parsed.typeHint === 'color')) {
    // Only a color can have an opacity, so a modifier rules out the rest.
    const other = arbitraryProperty(parsed, value)
    if (other !== undefined)
      return other !== '' && !parsed.modified ? { [other]: value } : undefined
  }

  const parts = splitColor(value, parsed.modifierArbitrary)
  if (parts === undefined)
    return undefined
  const color = resolveColorValue(parts.name, config) ?? (parsed.arbitrary ? parts.name : undefined)
  return color === undefined ? undefined : { [prop]: parts.opacity === undefined ? color : applyOpacity(color, parts.opacity) }
}

/**
 * The property an arbitrary `bg-[...]`, `text-[...]` or `border-[...]` sets
 * when it is not a plain color: '' when there is none, undefined for a color.
 */
function arbitraryProperty(parsed: ParsedClass, value: string): string | undefined {
  // A typed value names its own property (see TYPE_HINT_PROPS). One with a
  // hint this utility cannot express, or nobody knows, means nothing:
  // `bg-[bogus:1px]` would be `background-color: bogus:1px`. The `(` before
  // the colon in `url(https://...)` tells it apart.
  if (parsed.typeHint)
    return TYPE_HINT_PROPS[parsed.utility]![parsed.typeHint] ?? ''
  // So does a `#` that is not a color.
  if (/^[a-z][a-z-]*:/i.test(value) || (value.startsWith('#') && !isColorLiteral(splitColor(value)?.name ?? '')))
    return ''
  if (parsed.utility === 'bg') {
    if (IMAGE_VALUE_RE.test(value))
      return 'background-image'
    if (POSITION_VALUE_RE.test(parsed.modified ? splitColor(value, parsed.modifierArbitrary)?.name ?? '' : value))
      return 'background-position'
  }
  if (parsed.utility === 'border' && valueKind(parsed, value) === 'measure')
    return 'border-width'
  return undefined
}

// Placeholder color utilities (placeholder-{color})
export const placeholderColorRule: UtilityRule = (parsed, config) => {
  const color = parsed.utility === 'placeholder' ? utilityColor(parsed, config) : undefined
  return color === undefined ? undefined : { properties: { color }, pseudoElement: '::placeholder' }
}

/** `text-xl`, `text-xl/7`, `text-[13px]`, `text-[13px]/[20px]`. */
export const fontSizeRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'text' || !parsed.value)
    return undefined

  let size = parsed.value
  let lineHeight: string | undefined
  const slash = colorModifierSlashIndex(size)
  if (slash !== -1) {
    const token = size.slice(slash + 1)
    size = size.slice(0, slash)
    const unwrapped = parsed.arbitrary ? undefined : unwrapArbitrary(token)
    lineHeight = parsed.modifierArbitrary ? token : unwrapped ?? lineHeightValue(token, config)
    if (lineHeight === undefined)
      return undefined
  }

  if (parsed.arbitrary) {
    // A type hint is only ours when it names a size; colorRule has the rest.
    const isSize = parsed.typeHint
      ? FONT_SIZE_TYPE_HINTS.has(parsed.typeHint)
      : !size.startsWith('var(--') && valueKind(parsed, size) !== 'color'
    if (!isSize)
      return undefined
    return lineHeight === undefined ? { 'font-size': size } : { 'font-size': size, 'line-height': lineHeight }
  }

  const fontSize = own(config.theme.fontSize, size)
  if (fontSize === undefined)
    return undefined
  const properties: Record<string, string> = { 'font-size': fontSize[0] }
  const height = lineHeight ?? fontSize[1]?.lineHeight
  if (height !== undefined)
    properties['line-height'] = height
  return properties
}

/** What a weight can be when it is a word, CSS-wide keywords included. */
const FONT_WEIGHT_KEYWORDS: ReadonlySet<string> = new Set(['normal', 'bold', 'bolder', 'lighter', 'inherit', 'initial', 'unset', 'revert', 'revert-layer'])

/**
 * Whether an arbitrary `font-[...]` names a typeface. A name starts with a
 * letter or a quote; a function (`var()`, `calc()`) is taken for a weight.
 */
function isFontFamily(value: string): boolean {
  return /^(?:["']|[a-z_-])/i.test(value) && !/^[\w-]+\(/.test(value) && !/^-?[\d.]/.test(value) && !FONT_WEIGHT_KEYWORDS.has(value.toLowerCase())
}

const FONT_WEIGHT_WEIGHTS: Record<string, string> = table({
  thin: '100',
  extralight: '200',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900',
})

export const fontWeightRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'font' && parsed.value) {
    // Handle arbitrary values. Type hints disambiguate the CSS property:
    //   font-[family-name:Inter_Tight] → font-family
    //   font-[string:"Press Start"]    → font-family (same vibe)
    //   font-[number:800]              → font-weight
    // Without one, the value says which it is:
    //   font-[600], font-[var(--w)]    → font-weight
    //   font-[Arial], font-['Inter']   → font-family
    if (parsed.arbitrary) {
      const hint = parsed.typeHint
      // Neither has a unit.
      if (!hint && /^[-+]?[\d.]+[a-z%]+$/i.test(parsed.value))
        return undefined
      const isFamily = hint ? hint === 'family-name' || hint === 'string' : isFontFamily(parsed.value)
      return { [isFamily ? 'font-family' : 'font-weight']: parsed.value }
    }
    return FONT_WEIGHT_WEIGHTS[parsed.value] ? { 'font-weight': FONT_WEIGHT_WEIGHTS[parsed.value] } : undefined
  }
  return undefined
}

const TEXT_ALIGN_ALIGNS: Record<string, string> = table({
  left: 'left',
  center: 'center',
  right: 'right',
  justify: 'justify',
})

export const textAlignRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'text' && parsed.value) {
    return TEXT_ALIGN_ALIGNS[parsed.value] ? { 'text-align': TEXT_ALIGN_ALIGNS[parsed.value] } : undefined
  }
}

const BORDER_SIDES: Record<string, string[]> = table({
  'border-t': ['border-top'],
  'border-r': ['border-right'],
  'border-b': ['border-bottom'],
  'border-l': ['border-left'],
  'border-x': ['border-left', 'border-right'],
  'border-y': ['border-top', 'border-bottom'],
  'border-s': ['border-inline-start'],
  'border-e': ['border-inline-end'],
  'border-bs': ['border-block-start'],
  'border-be': ['border-block-end'],
})

/** `border`, `border-3`, `border-t` and `border-x`, whose side the parser leaves in the value. */
export const borderWidthRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'border')
    return undefined
  if (!parsed.value)
    return { 'border-width': '1px' }
  if (parsed.arbitrary)
    return undefined
  const sides = BORDER_SIDES[`border-${parsed.value}`]
  return sides ? setAll(sides.map(side => `${side}-width`), '1px') : setAll(['border-width'], pixels(parsed))
}



/** `border-t-2`, `border-x-red-500/50`, `border-s-[3px]`, `border-e-[red]`. */
export const borderSideWidthRule: UtilityRule = (parsed, config) => {
  const sides = BORDER_SIDES[parsed.utility]
  if (!sides)
    return undefined
  if (!parsed.value)
    return setAll(sides.map(side => `${side}-width`), '1px')
  const isColor = parsed.arbitrary
    ? parsed.modified || valueKind(parsed, parsed.value) === 'color'
    : pixels(parsed) === undefined
  return isColor
    ? setAll(sides.map(side => `${side}-color`), utilityColor(parsed, config))
    : setAll(sides.map(side => `${side}-width`), pixels(parsed))
}

// Bare side/corner forms (`rounded-t`, `rounded-ss`) parse as utility
// `rounded` + value `t`, so the side handlers below never see them. Map the
// side key to its properties here so they take the DEFAULT radius.
const RADIUS_SIDE_PROPS: Record<string, string[]> = table({
  t: ['border-top-left-radius', 'border-top-right-radius'],
  r: ['border-top-right-radius', 'border-bottom-right-radius'],
  b: ['border-bottom-left-radius', 'border-bottom-right-radius'],
  l: ['border-top-left-radius', 'border-bottom-left-radius'],
  tl: ['border-top-left-radius'],
  tr: ['border-top-right-radius'],
  bl: ['border-bottom-left-radius'],
  br: ['border-bottom-right-radius'],
  s: ['border-start-start-radius', 'border-end-start-radius'],
  e: ['border-start-end-radius', 'border-end-end-radius'],
  ss: ['border-start-start-radius'],
  se: ['border-start-end-radius'],
  es: ['border-end-start-radius'],
  ee: ['border-end-end-radius'],
})

/** `rounded-lg`, `rounded-t`, `rounded-ss-[6px]`. Without a size it is the theme's DEFAULT. */
export const borderRadiusRule: UtilityRule = (parsed, config) => {
  const { utility, value } = parsed
  if (utility !== 'rounded' && !utility.startsWith('rounded-'))
    return undefined
  const radii = config.theme.borderRadius
  // `rounded-t` parses as the value `t` of `rounded`.
  const bareSide = utility === 'rounded' && value !== undefined && !parsed.arbitrary ? RADIUS_SIDE_PROPS[value] : undefined
  if (bareSide)
    return setAll(bareSide, radii.DEFAULT)
  const properties = utility === 'rounded' ? ['border-radius'] : RADIUS_SIDE_PROPS[utility.slice('rounded-'.length)]
  if (!properties)
    return undefined
  const name = value ?? 'DEFAULT'
  // One corner takes its two radii next to each other, all four take them around a slash.
  const radius = parsed.arbitrary && properties[0] !== 'border-radius' ? value!.replace(/\s*\/\s*/, ' ') : value
  return setAll(properties, parsed.arbitrary ? radius : own(radii, name))
}

// Export all rules (order matters - more specific rules first)
/** Utilities whose values can be negative: `-mt-[3px]`, but not `-w-[3px]`. */
const SIGNED: ReadonlySet<string> = new Set([
  'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me', 'mbs', 'mbe', 'inset', 'inset-x',
  'inset-y', 'inset-s', 'inset-e', 'inset-bs', 'inset-be', 'top', 'right', 'bottom', 'left',
  'start', 'end', 'scroll-m', 'scroll-mx', 'scroll-my', 'scroll-mt', 'scroll-mr', 'scroll-mb',
  'scroll-ml', 'scroll-ms', 'scroll-me', 'scroll-mbs', 'scroll-mbe', 'space-x', 'space-y',
  'translate', 'translate-x', 'translate-y', 'translate-z', 'rotate', 'rotate-x', 'rotate-y',
  'rotate-z', 'skew', 'skew-x', 'skew-y', 'scale', 'scale-x', 'scale-y', 'scale-z', 'hue-rotate',
  'z', 'order', 'backdrop-hue-rotate', 'col', 'col-start', 'col-end', 'row', 'row-start',
  'row-end', 'outline-offset', 'tracking', 'indent', 'bg-linear', 'bg-conic', 'mask-linear',
  'mask-conic', 'underline-offset', 'delay', 'animate-delay', 'word-spacing',
  'stroke-dashoffset', 'align',
])

/** Whether a class has a sign its utility cannot have, or nothing for it to apply to, as in `-flex`. */
export function isWronglySigned(parsed: ParsedClass): boolean {
  if (!parsed.base.startsWith('-') || (parsed.value !== undefined && SIGNED.has(parsed.utility)))
    return false
  // The angle in `-bg-linear-45` is part of the value of `bg`.
  return !/^-(?:bg|mask)-(?:linear|conic)-\d/.test(parsed.base)
}

export const builtInRules: UtilityRule[] = [
  // CRITICAL: Most common utilities first for O(1) lookup performance
  // Rule order matters! More specific rules must come before more general ones.

  // Arbitrary properties — `[color:red]`, `hover:[mask-type:luminance]` — are
  // the escape hatch for anything the utility vocabulary cannot reach, so the
  // property name is LITERAL and must not be reinterpreted. This has to be
  // first: four shorthand property names collide with a utility family, and
  // whichever rule owns that family claimed them instead, emitting the wrong
  // longhand —
  //   [outline:2px_solid_red] -> outline-width   [border:1px_solid_red] -> border-color
  //   [font:bold_12px_serif]  -> font-weight     [mask:none]            -> mask-image
  // The gate inside the rule is narrow (an arbitrary parse whose base starts
  // with `[`), so running it first cannot shadow an arbitrary VALUE such as
  // `w-[100px]`, whose base does not.
  arbitraryPropertyRule,

  // Iconify-style `i-{collection}-{name}` icons. Must be first because the
  // pattern is unambiguous and skipping the rest of the chain on match keeps
  // pages with lots of icons fast. Returns undefined when @iconify-json/<X>
  // isn't installed, so the lookup is silently no-op for unknown collections.
  iconRule,

  // Spacing and sizing rules (w, h, p, m are extremely common)
  spacingRule,
  sizingRule,

  // ALL rules that use utility names that might conflict MUST be ordered correctly!
  // More specific rules must come before more general ones.

  // Flexbox/Grid alignment rules (content-* for align-content)
  // MUST come before typography contentRule which generates CSS content property
  alignContentRule,  // handles content-center, content-start, etc. -> align-content

  // Typography rules (text-*)
  fontSizeRule,      // handles text-{size} (text-xl, text-sm, etc.)
  textAlignRule,     // handles text-{align} (text-center, text-left, etc.)
  ...typographyRules, // handles text-ellipsis, text-wrap, text-transform, contentRule, etc.
  fontWeightRule,

  // Inset shadow/ring layers. MUST come before the positioning `inset`
  // rule below so `inset-shadow-sm` is not read as an inset offset.
  ...shadowRules,

  // Mask utilities (v4 names: mask-add, mask-center, mask-cover, …)
  // MUST come before effectsRules, whose maskRule owns the longhand
  // spellings (mask-composite-*, mask-position-*, mask-size-*).
  ...maskRules,

  // Effects rules that use 'bg' utility (bg-gradient-*, bg-fixed, bg-clip-*, etc.)
  ...effectsRules,

  // Placeholder color rule (placeholder-{color} -> ::placeholder { color })
  placeholderColorRule,

  // Color rule (bg, text, border are very common)
  // IMPORTANT: This must come AFTER all specific text-*, bg-*, border-* rules
  // because it will match ANY text-*, bg-*, border-* class
  colorRule,

  // Advanced rules (container, ring, space, divide, gradients, etc.)
  ...advancedRules,

  // Layout rules (specific positioning and display)
  ...layoutRules,

  // Other Flexbox rules
  flexDirectionRule,
  flexWrapRule,
  flexRule,
  flexFactorRule,
  justifyContentRule,
  alignItemsRule,
  justifyItemsRule,

  // Grid rules
  ...gridRules,

  // Transform and transition rules
  ...transformsRules,

  // Effects and filters
  ...effectsRules,

  // Interactivity, SVG, and accessibility
  ...interactivityRules,

  // Forms utilities
  ...formsRules,

  // Border rules (specific side rules first)
  borderSideWidthRule,
  borderWidthRule,
  borderRadiusRule,

  // Container query utilities (@container, @container-normal, @container/name)
  containerRule,

  // Scrollbar utilities
  scrollbarRule,

  // Content property (CSS content for pseudo-elements)
  contentPropertyRule,

  // Display rule last (most general - matches many utility names)
  displayRule,
]
