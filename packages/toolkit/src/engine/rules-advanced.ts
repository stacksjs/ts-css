import type { UtilityRule } from './rules'
import type { ParsedClass, UtilityRuleResult } from './types'
import { utilityColor, valueKind } from './color'
import { defaultConfig } from './config'
import { GRADIENT_STOPS, GRADIENT_VIA_POSITION } from './composed'
import { formatNumber, isNumber } from './format'
import { containerWidth, mathLength, pixels, setAll, signedSpacing, sizeLength, SQUARE_SIZES } from './lengths'
import { BOX_SHADOW_LAYERS } from './shadow-layers'
import { own, table } from './table'

/** The widths that go with the names, as limits for either direction. */
const LIMIT_SIZES: Record<string, string> = table({
  ...SQUARE_SIZES,
  'none': 'none',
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
  'screen': '100vw',
})

// Advanced utilities

/** An opacity utility's value: a percentage of 0 to 100, or whatever is in brackets. */
export function opacityValue(parsed: ParsedClass): string | undefined {
  const value = parsed.value
  if (!value || parsed.arbitrary)
    return value || undefined
  return isNumber(value) && Number(value) <= 100 ? formatNumber(Number(value) / 100) : undefined
}

interface Limit { property: string, horizontal: boolean, lower: boolean }

const LIMITS: Record<string, Limit> = table({
  'min-w': { property: 'min-width', horizontal: true, lower: true },
  'max-w': { property: 'max-width', horizontal: true, lower: false },
  'min-h': { property: 'min-height', horizontal: false, lower: true },
  'max-h': { property: 'max-height', horizontal: false, lower: false },
  'min-inline': { property: 'min-inline-size', horizontal: true, lower: true },
  'max-inline': { property: 'max-inline-size', horizontal: true, lower: false },
  'min-block': { property: 'min-block-size', horizontal: false, lower: true },
  'max-block': { property: 'max-block-size', horizontal: false, lower: false },
})

/** `min-w-0`, `max-w-md`, `max-w-screen-lg`, `min-h-dvh`. */
export const minMaxSizingRule: UtilityRule = (parsed, config) => {
  const limit = LIMITS[parsed.utility]
  const value = parsed.value
  if (!limit || !value)
    return undefined
  if (!parsed.arbitrary) {
    // Only a minimum can be `auto`, and only a maximum can be absent.
    if (value === (limit.lower ? 'none' : 'auto'))
      return undefined
    if (limit.horizontal && !limit.lower) {
      if (value === 'prose')
        return { [limit.property]: '65ch' }
      if (value.startsWith('screen-')) {
        const name = value.slice('screen-'.length)
        return setAll([limit.property], own(config.theme.screens, name))
      }
    }
    if (!limit.horizontal && value === 'screen')
      return { [limit.property]: '100vh' }
    if (!limit.horizontal && value === 'lh')
      return { [limit.property]: '1lh' }
  }
  return setAll([limit.property], sizeLength(parsed, config, LIMIT_SIZES))
}

/** `ring-2`, `ring-red-500/50`, `ring-inset`, `ring-offset-4`, `ring-opacity-50`. */
export const ringRule: UtilityRule = (parsed, config) => {
  if (parsed.utility === 'ring') {
    if (parsed.value === 'inset' && !parsed.arbitrary)
      return { '--tc-ring-inset': 'inset' }

    const color = utilityColor(parsed, config)
    if (color !== undefined)
      return { '--tc-ring-color': color }

    const width = parsed.value ? pixels(parsed) : '1px'
    if (width === undefined || parsed.modified)
      return undefined
    // Fallbacks are required: no preflight defines the ring variables, and a
    // var() without fallback that resolves to nothing invalidates the whole
    // box-shadow at computed-value time.
    return {
      '--tc-ring-offset-shadow': 'var(--tc-ring-inset,) 0 0 0 var(--tc-ring-offset-width, 0px) var(--tc-ring-offset-color, #fff)',
      '--tc-ring-shadow': `var(--tc-ring-inset,) 0 0 0 calc(${mathLength(width)} + var(--tc-ring-offset-width, 0px)) var(--tc-ring-color, currentcolor)`,
      'box-shadow': BOX_SHADOW_LAYERS,
    } as Record<string, string>
  }

  if (parsed.utility === 'ring-offset' && parsed.value) {
    const color = utilityColor(parsed, config)
    if (color !== undefined)
      return { '--tc-ring-offset-color': color }
    return parsed.modified ? undefined : setAll(['--tc-ring-offset-width'], pixels(parsed))
  }

  return parsed.utility === 'ring-opacity' ? setAll(['--tc-ring-opacity'], opacityValue(parsed)) : undefined
}

export const borderOpacityRule: UtilityRule = parsed =>
  parsed.utility === 'border-opacity' ? setAll(['--tc-border-opacity'], opacityValue(parsed)) : undefined

/** `space-*` and `divide-*` style every child but the first. */
const BETWEEN_CHILDREN = '> :not([hidden]) ~ :not([hidden])'

interface Axis { utility: string, before: string, after: string }

/** Put `length` before every child, or after it once `*-reverse` sets the variable. */
function betweenChildren({ utility, before, after }: Axis, length: string): UtilityRuleResult {
  const reverse = `--tc-${utility}-reverse`
  const size = mathLength(length)
  const start = `calc(${size} * calc(1 - var(${reverse})))`
  const end = `calc(${size} * var(${reverse}))`
  const properties: Record<string, string> = utility.endsWith('x')
    ? { [reverse]: '0', [after]: end, [before]: start }
    : { [reverse]: '0', [before]: start, [after]: end }
  return { properties, childSelector: BETWEEN_CHILDREN }
}

const SPACE_AXES: Record<string, Axis> = table({
  'space-x': { utility: 'space-x', before: 'margin-left', after: 'margin-right' },
  'space-y': { utility: 'space-y', before: 'margin-top', after: 'margin-bottom' },
})

export const spaceRule: UtilityRule = (parsed, config) => {
  const axis = SPACE_AXES[parsed.utility]
  if (!axis || !parsed.value)
    return undefined
  if (parsed.value === 'reverse' && !parsed.arbitrary)
    return { properties: { [`--tc-${axis.utility}-reverse`]: '1' }, childSelector: BETWEEN_CHILDREN }
  const length = signedSpacing(parsed, config)
  return length === undefined ? undefined : betweenChildren(axis, length)
}

// Border style utilities
const BORDER_STYLE_STYLES: Record<string, string> = table({
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
  hidden: 'hidden',
  none: 'none',
})

export const borderStyleRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'border' && parsed.value) {
    if (BORDER_STYLE_STYLES[parsed.value]) {
      return { 'border-style': BORDER_STYLE_STYLES[parsed.value] }
    }
  }
}

// Divide utilities (borders between children)
const DIVIDE_STYLES: Record<string, string> = table({
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
  none: 'none',
})

const DIVIDE_AXES: Record<string, Axis> = table({
  'divide-x': { utility: 'divide-x', before: 'border-left-width', after: 'border-right-width' },
  'divide-y': { utility: 'divide-y', before: 'border-top-width', after: 'border-bottom-width' },
})

/** `divide-x`, `divide-y-2`, `divide-dashed`, `divide-red-500/50`. */
export const divideRule: UtilityRule = (parsed, config) => {
  if (parsed.utility === 'divide') {
    const style = parsed.value && !parsed.arbitrary ? DIVIDE_STYLES[parsed.value] : undefined
    if (style)
      return { properties: { 'border-style': style }, childSelector: BETWEEN_CHILDREN }
    const color = utilityColor(parsed, config)
    return color === undefined ? undefined : { properties: { 'border-color': color }, childSelector: BETWEEN_CHILDREN }
  }

  const axis = DIVIDE_AXES[parsed.utility]
  if (!axis)
    return undefined
  if (parsed.value === 'reverse' && !parsed.arbitrary)
    return { properties: { [`--tc-${axis.utility}-reverse`]: '1' }, childSelector: BETWEEN_CHILDREN }
  const width = parsed.value ? pixels(parsed) : '1px'
  return width === undefined ? undefined : betweenChildren(axis, width)
}

/** `from-red-500/50`, `via-[#fff]`, `to-90%`, `via-none`. */
export const gradientStopsRule: UtilityRule = (parsed, config) => {
  const { utility, value } = parsed
  if (!value || (utility !== 'from' && utility !== 'via' && utility !== 'to'))
    return undefined
  if (utility === 'via' && value === 'none' && !parsed.arbitrary)
    return setAll(['--tc-gradient-via'], 'initial')

  const position = parsed.arbitrary
    ? !parsed.modified && valueKind(parsed, value) === 'measure'
    : /^\d+(?:\.\d+)?%$/.test(value)
  if (position)
    return { [`--tc-gradient-${utility}-position`]: value }

  // A variable without a hint is taken for a color, the likelier of the two.
  const color = utilityColor(parsed, config)
  if (color === undefined)
    return undefined
  return {
    [`--tc-gradient-${utility}`]: utility === 'via' ? `${color} ${GRADIENT_VIA_POSITION},` : color,
    '--tc-gradient-stops': GRADIENT_STOPS,
  }
}

// Flex order
const FLEX_ORDER_ORDERS: Record<string, string> = table({
  first: '-9999',
  last: '9999',
  none: '0',
})

export const flexOrderRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'order' && parsed.value) {
    if (FLEX_ORDER_ORDERS[parsed.value])
      return { order: FLEX_ORDER_ORDERS[parsed.value] }
    // Integers (any, including negatives) or arbitrary values only —
    // `order` takes an integer, so unknown words must not pass through.
    if (parsed.arbitrary || /^-?\d+$/.test(parsed.value))
      return { order: parsed.value }
    return undefined
  }
}

const FLEX_BASIS_BASES: Record<string, string> = table({
  auto: 'auto',
  full: '100%',
  content: 'content',
  min: 'min-content',
  max: 'max-content',
  fit: 'fit-content',
})

export const flexBasisRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'basis' || !parsed.value)
    return undefined
  return setAll(['flex-basis'], sizeLength(parsed, config, FLEX_BASIS_BASES) ?? containerWidth(parsed.value, config))
}

const JUSTIFY_SELF_VALUES: Record<string, string> = table({
  'auto': 'auto',
  'start': 'start',
  'end': 'end',
  'center': 'center',
  'stretch': 'stretch',
  'center-safe': 'safe center',
  'end-safe': 'safe end',
})

export const justifySelfRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'justify-self' || !parsed.value)
    return undefined
  return setAll(['justify-self'], parsed.arbitrary ? parsed.value : JUSTIFY_SELF_VALUES[parsed.value])
}

const ALIGN_SELF_VALUES: Record<string, string> = table({
  'auto': 'auto',
  'start': 'flex-start',
  'end': 'flex-end',
  'center': 'center',
  'stretch': 'stretch',
  'baseline': 'baseline',
  'baseline-last': 'last baseline',
  'center-safe': 'safe center',
  'end-safe': 'safe flex-end',
})

export const alignSelfRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'self' || !parsed.value)
    return undefined
  return setAll(['align-self'], parsed.arbitrary ? parsed.value : ALIGN_SELF_VALUES[parsed.value])
}

const DEFAULT_SCREENS: Record<string, string> = table(defaultConfig.theme.screens)

/** What `container-<name>` means besides the theme's screens. */
const CONTAINER_WIDTHS: Record<string, string> = table({
  'full': '100%',
  'prose': '65ch',
  '3xl': '1920px',
})

/** `container`, `container-lg`, `container-[800px]`: a centered column. */
export const containerRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'container')
    return undefined
  const name = parsed.value ?? 'xl'
  const width = parsed.arbitrary ? name : own(config.theme.screens, name) ?? DEFAULT_SCREENS[name] ?? CONTAINER_WIDTHS[name]
  if (!width)
    return undefined
  return {
    'width': '100%',
    'margin-left': 'auto',
    'margin-right': 'auto',
    'max-width': width,
  }
}

// Arbitrary properties
export const arbitraryPropertyRule: UtilityRule = (parsed) => {
  // Only handle true arbitrary properties: [color:red], [mask-type:alpha]
  // NOT arbitrary values like w-[100px]
  if (parsed.arbitrary && parsed.utility && parsed.value && parsed.base.startsWith('[')) {
    // Arbitrary properties start with [ and have the pattern [prop:value]
    return { [parsed.utility]: parsed.value }
  }
}

export const advancedRules: UtilityRule[] = [
  minMaxSizingRule,
  ringRule,
  borderOpacityRule,
  borderStyleRule,
  spaceRule,
  divideRule,
  gradientStopsRule,
  flexOrderRule,
  flexBasisRule,
  justifySelfRule,
  alignSelfRule,
  containerRule,
  arbitraryPropertyRule,
]
