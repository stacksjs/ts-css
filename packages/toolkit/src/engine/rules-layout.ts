import type { UtilityRule } from './rules'
import { utilityColor } from './color'
import { negate, isCount } from './format'
import { pixels, setAll, sizeLength, spacingLength } from './lengths'
import { own, table } from './table'

const COLUMN_FILL_VALUES: Record<string, string> = table({
  'column-fill-auto': 'auto',
  'column-fill-balance': 'balance',
  'column-fill-balance-all': 'balance-all',
})

const COLUMN_SPAN_VALUES: Record<string, string> = table({
  'column-span-all': 'all',
  'column-span-none': 'none',
})

const BOX_DECORATION_VALUES: Record<string, string> = table({
  'box-decoration-clone': 'clone',
  'box-decoration-slice': 'slice',
})

const BOX_SIZING_VALUES: Record<string, string> = table({
  'box-border': 'border-box',
  'box-content': 'content-box',
})

const FLOAT_FLOATS: Record<string, string> = table({
  'float-start': 'inline-start',
  'float-end': 'inline-end',
  'float-right': 'right',
  'float-left': 'left',
  'float-none': 'none',
})

const CLEAR_CLEARS: Record<string, string> = table({
  'clear-start': 'inline-start',
  'clear-end': 'inline-end',
  'clear-left': 'left',
  'clear-right': 'right',
  'clear-both': 'both',
  'clear-none': 'none',
})

const ISOLATION_VALUES: Record<string, string> = table({
  'isolate': 'isolate',
  'isolation-auto': 'auto',
})

const OBJECT_FIT_FITS: Record<string, string> = table({
  'object-contain': 'contain',
  'object-cover': 'cover',
  'object-fill': 'fill',
  'object-none': 'none',
  'object-scale-down': 'scale-down',
})

const OBJECT_POSITION_POSITIONS: Record<string, string> = table({
  'bottom': 'bottom',
  'center': 'center',
  'left': 'left',
  'right': 'right',
  'top': 'top',
  // Tailwind v4 names corners the other way around.
  'left-bottom': 'left bottom',
  'left-top': 'left top',
  'right-bottom': 'right bottom',
  'right-top': 'right top',
  'bottom-left': 'bottom left',
  'top-left': 'top left',
  'bottom-right': 'bottom right',
  'top-right': 'top right',
})

const OVERSCROLL_BEHAVIORS: Record<string, string> = table({
  'overscroll-auto': 'auto',
  'overscroll-contain': 'contain',
  'overscroll-none': 'none',
  'overscroll-x-auto': 'auto',
  'overscroll-x-contain': 'contain',
  'overscroll-x-none': 'none',
  'overscroll-y-auto': 'auto',
  'overscroll-y-contain': 'contain',
  'overscroll-y-none': 'none',
})

const VISIBILITY_VALUES: Record<string, string> = table({
  visible: 'visible',
  invisible: 'hidden',
  collapse: 'collapse',
})


// Layout utilities

const ASPECT_RATIO_RATIOS: Record<string, string> = table({
  auto: 'auto',
  square: '1 / 1',
  video: '16 / 9',
})

export const aspectRatioRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'aspect' && parsed.value) {
    if (ASPECT_RATIO_RATIOS[parsed.value])
      return { 'aspect-ratio': ASPECT_RATIO_RATIOS[parsed.value] }
    if (parsed.arbitrary)
      return { 'aspect-ratio': parsed.value }
    // Bare ratios and numbers: aspect-16/9 -> 16 / 9, aspect-2 -> 2.
    // Unknown words previously emitted aspect-ratio: foo.
    const ratioMatch = parsed.value.match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/)
    if (ratioMatch)
      return { 'aspect-ratio': `${ratioMatch[1]} / ${ratioMatch[2]}` }
    if (/^\d+(?:\.\d+)?$/.test(parsed.value))
      return { 'aspect-ratio': parsed.value }
    return undefined
  }
}

// Named column widths (like Tailwind)
const COLUMNS_COLUMN_WIDTHS: Record<string, string> = table({
  '3xs': '16rem',
  '2xs': '18rem',
  'xs': '20rem',
  'sm': '24rem',
  'md': '28rem',
  'lg': '32rem',
  'xl': '36rem',
  '2xl': '42rem',
  '3xl': '48rem',
  '4xl': '56rem',
  '5xl': '64rem',
  '6xl': '72rem',
  '7xl': '80rem',
})

/** `columns-3`, `columns-xs`, `columns-[10rem]`. */
export const columnsRule: UtilityRule = (parsed, config) => {
  const { value } = parsed
  if (parsed.utility !== 'columns' || !value)
    return undefined
  if (value === 'auto' || isCount(value))
    return { columns: value }
  return setAll(['columns'], COLUMNS_COLUMN_WIDTHS[value] ?? own(config.theme.spacing, value) ?? (parsed.arbitrary ? value : undefined))
}

// Column fill
export const columnFillRule: UtilityRule = (parsed) => {
  return COLUMN_FILL_VALUES[parsed.base] ? { 'column-fill': COLUMN_FILL_VALUES[parsed.base] } : undefined
}

export const columnGapRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'column-gap' ? setAll(['column-gap'], spacingLength(parsed, config)) : undefined

// Style
const COLUMN_RULE_STYLES: Record<string, string> = table({
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
  hidden: 'hidden',
  none: 'none',
})

/** `column-rule-2`, `column-rule-dashed`, `column-rule-red-500/50`. */
export const columnRuleRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'column-rule' || !parsed.value)
    return undefined
  if (!parsed.arbitrary && COLUMN_RULE_STYLES[parsed.value])
    return { 'column-rule-style': COLUMN_RULE_STYLES[parsed.value] }
  const color = utilityColor(parsed, config)
  if (color !== undefined)
    return { 'column-rule-color': color }
  return parsed.modified ? undefined : setAll(['column-rule-width'], pixels(parsed))
}

// Column span
export const columnSpanRule: UtilityRule = (parsed) => {
  return COLUMN_SPAN_VALUES[parsed.base] ? { 'column-span': COLUMN_SPAN_VALUES[parsed.base] } : undefined
}

const BREAK_BREAKS: Record<string, Record<string, string>> = table({
  'break-before-auto': { 'break-before': 'auto' },
  'break-before-avoid': { 'break-before': 'avoid' },
  'break-before-avoid-page': { 'break-before': 'avoid-page' },
  'break-before-page': { 'break-before': 'page' },
  'break-after-auto': { 'break-after': 'auto' },
  'break-after-avoid': { 'break-after': 'avoid' },
  'break-after-avoid-page': { 'break-after': 'avoid-page' },
  'break-after-page': { 'break-after': 'page' },
  'break-inside-auto': { 'break-inside': 'auto' },
  'break-inside-avoid': { 'break-inside': 'avoid' },
  'break-inside-avoid-page': { 'break-inside': 'avoid-page' },
  'break-inside-avoid-column': { 'break-inside': 'avoid-column' },
})

export const breakRule: UtilityRule = (parsed) => {
  return BREAK_BREAKS[parsed.base]
}

export const boxDecorationRule: UtilityRule = (parsed) => {
  return BOX_DECORATION_VALUES[parsed.base] ? { 'box-decoration-break': BOX_DECORATION_VALUES[parsed.base] } : undefined
}

export const boxSizingRule: UtilityRule = (parsed) => {
  return BOX_SIZING_VALUES[parsed.base] ? { 'box-sizing': BOX_SIZING_VALUES[parsed.base] } : undefined
}

export const floatRule: UtilityRule = (parsed) => {
  return FLOAT_FLOATS[parsed.base] ? { float: FLOAT_FLOATS[parsed.base] } : undefined
}

export const clearRule: UtilityRule = (parsed) => {
  return CLEAR_CLEARS[parsed.base] ? { clear: CLEAR_CLEARS[parsed.base] } : undefined
}

export const isolationRule: UtilityRule = (parsed) => {
  return ISOLATION_VALUES[parsed.base] ? { isolation: ISOLATION_VALUES[parsed.base] } : undefined
}

/**
 * CSS containment (`contain-*`).
 *
 * `size`, `inline-size`, `layout`, `paint` and `style` are independently
 * combinable, so each writes its own custom property and they share one
 * `contain` declaration — `contain-layout contain-paint` has to end up as
 * `contain: layout paint`, not as one utility overwriting the other. The empty
 * `var(--x, )` fallback means a keyword nobody set contributes nothing.
 *
 * `none`, `content` and `strict` are whole values in their own right and
 * simply replace the property.
 */
const CONTAIN_KEYWORDS = ['size', 'inline-size', 'layout', 'paint', 'style']
const CONTAIN_COMPOSED = CONTAIN_KEYWORDS.map(keyword => `var(--tc-contain-${keyword}, )`).join(' ')
const CONTAIN_STANDALONE = ['none', 'content', 'strict']

export const containRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'contain' || !parsed.value)
    return undefined

  if (parsed.arbitrary)
    return { contain: parsed.value }

  if (CONTAIN_STANDALONE.includes(parsed.value))
    return { contain: parsed.value }

  if (CONTAIN_KEYWORDS.includes(parsed.value)) {
    return {
      [`--tc-contain-${parsed.value}`]: parsed.value,
      contain: CONTAIN_COMPOSED,
    }
  }

  return undefined
}

export const objectFitRule: UtilityRule = (parsed) => {
  return OBJECT_FIT_FITS[parsed.base] ? { 'object-fit': OBJECT_FIT_FITS[parsed.base] } : undefined
}

export const objectPositionRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'object' || !parsed.value)
    return undefined
  return setAll(['object-position'], parsed.arbitrary ? parsed.value : OBJECT_POSITION_POSITIONS[parsed.value])
}

export const overflowRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'overflow') {
    const values = ['auto', 'hidden', 'clip', 'visible', 'scroll']
    if (parsed.value && values.includes(parsed.value)) {
      return { overflow: parsed.value }
    }
  }
  if (parsed.utility === 'overflow-x' || parsed.utility === 'overflow-y') {
    const values = ['auto', 'hidden', 'clip', 'visible', 'scroll']
    if (parsed.value && values.includes(parsed.value)) {
      return { [parsed.utility]: parsed.value }
    }
  }
}

export const overscrollRule: UtilityRule = (parsed) => {
  const prop = parsed.base.startsWith('overscroll-x')
    ? 'overscroll-behavior-x'
    : parsed.base.startsWith('overscroll-y')
      ? 'overscroll-behavior-y'
      : 'overscroll-behavior'
  return OVERSCROLL_BEHAVIORS[parsed.base] ? { [prop]: OVERSCROLL_BEHAVIORS[parsed.base] } : undefined
}

export const positionRule: UtilityRule = (parsed) => {
  const positions = ['static', 'fixed', 'absolute', 'relative', 'sticky']
  if (positions.includes(parsed.utility)) {
    return { position: parsed.utility }
  }
}

const INSET_DIRECTIONS: Record<string, string[]> = table({
  'inset': ['top', 'right', 'bottom', 'left'],
  'inset-x': ['left', 'right'],
  'inset-y': ['top', 'bottom'],
  'top': ['top'],
  'right': ['right'],
  'bottom': ['bottom'],
  'left': ['left'],
  // The logical ones follow the direction of the text.
  'start': ['inset-inline-start'],
  'end': ['inset-inline-end'],
  'inset-s': ['inset-inline-start'],
  'inset-e': ['inset-inline-end'],
  'inset-bs': ['inset-block-start'],
  'inset-be': ['inset-block-end'],
})

const INSET_NAMES: Record<string, string> = table({
  full: '100%',
  auto: 'auto',
})

/** `top-0`, `-inset-x-1/2`, `start-auto`, `inset-bs-4`. */
export const insetRule: UtilityRule = (parsed, config) => {
  const properties = INSET_DIRECTIONS[parsed.utility]
  const { value } = parsed
  if (!properties || !value)
    return undefined
  if (parsed.arbitrary || !value.startsWith('-'))
    return setAll(properties, sizeLength(parsed, config, INSET_NAMES))
  const positive = sizeLength(parsed, config, INSET_NAMES, value.slice(1))
  return positive === undefined || positive === 'auto' ? undefined : setAll(properties, negate(positive))
}

export const visibilityRule: UtilityRule = (parsed) => {
  return VISIBILITY_VALUES[parsed.utility] ? { visibility: VISIBILITY_VALUES[parsed.utility] } : undefined
}

export const zIndexRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'z' && parsed.value) {
    // Integers (any, including negatives), auto, or arbitrary values only.
    // An unknown word is not a z-index; passing it through emitted
    // `z-index: foo` for semantic class names like `z-modal`.
    if (parsed.arbitrary || parsed.value === 'auto' || /^-?\d+$/.test(parsed.value))
      return { 'z-index': parsed.value }
    return undefined
  }
}

export const layoutRules: UtilityRule[] = [
  aspectRatioRule,
  columnsRule,
  columnFillRule,
  columnGapRule,
  columnRuleRule,
  columnSpanRule,
  breakRule,
  boxDecorationRule,
  boxSizingRule,
  floatRule,
  clearRule,
  containRule,
  isolationRule,
  objectFitRule,
  objectPositionRule,
  overflowRule,
  overscrollRule,
  positionRule,
  insetRule,
  visibilityRule,
  zIndexRule,
]
