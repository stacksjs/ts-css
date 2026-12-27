import type { CssConfig, ParsedClass } from './types'
import type { UtilityRule } from './rules'
import { resolveColorValue, valueKind } from './color'
import { sizeLength } from './lengths'
import { table } from './table'

/**
 * Tailwind v4 mask utilities.
 *
 * v4 moved most of the mask surface onto the bare `mask-` prefix —
 * `mask-add` rather than `mask-composite-add`, `mask-center` rather than
 * `mask-position-center`, `mask-cover` rather than `mask-size-cover` — which
 * all parse as the `mask` utility with the rest as the value. The longhand
 * spellings live in `maskRule` in rules-effects.ts and keep working; this
 * file adds the v4 names beside them.
 */

const MASK_COMPOSITE: Record<string, string> = table({
  add: 'add',
  subtract: 'subtract',
  intersect: 'intersect',
  exclude: 'exclude',
})

const MASK_MODE: Record<string, string> = table({
  alpha: 'alpha',
  luminance: 'luminance',
  // The CSS keyword is `match-source`; the utility is just `mask-match`.
  match: 'match-source',
})

const MASK_SIZE: Record<string, string> = table({
  auto: 'auto',
  cover: 'cover',
  contain: 'contain',
})

/**
 * Corner positions emit in `<x> <y>` order, which is what Tailwind does:
 * `mask-top-left` is `mask-position: left top`, not `top left`. Both are
 * valid CSS, but matching the reference keeps diffs against it clean.
 */
const MASK_POSITION: Record<string, string> = table({
  'center': 'center',
  'top': 'top',
  'right': 'right',
  'bottom': 'bottom',
  'left': 'left',
  'top-left': 'left top',
  'top-right': 'right top',
  'bottom-left': 'left bottom',
  'bottom-right': 'right bottom',
})

const MASK_REPEAT: Record<string, string> = table({
  'repeat': 'repeat',
  'no-repeat': 'no-repeat',
})

export const maskPresetRule: UtilityRule = (parsed): Record<string, string> | undefined => {
  if (parsed.utility !== 'mask' || !parsed.value)
    return undefined

  const value = parsed.value

  // Arbitrary image: mask-[url(/m.png)], mask-[linear-gradient(…)]. A bare
  // word is NOT wrapped in url() — that would turn a typo into a bogus
  // relative request, the same reasoning as the longhand mask-image rule.
  if (parsed.arbitrary)
    return { 'mask-image': value }

  if (value === 'none')
    return { 'mask-image': 'none' }

  if (MASK_COMPOSITE[value] !== undefined)
    return { 'mask-composite': MASK_COMPOSITE[value] }

  if (MASK_MODE[value] !== undefined)
    return { 'mask-mode': MASK_MODE[value] }

  if (MASK_SIZE[value] !== undefined)
    return { 'mask-size': MASK_SIZE[value] }

  if (MASK_POSITION[value] !== undefined)
    return { 'mask-position': MASK_POSITION[value] }

  if (MASK_REPEAT[value] !== undefined)
    return { 'mask-repeat': MASK_REPEAT[value] }

  if (value === 'no-clip')
    return { 'mask-clip': 'no-clip' }

  return undefined
}

/**
 * `mask-repeat-x` / `mask-repeat-y` parse as the `mask-repeat` utility with a
 * bare axis as the value, which the longhand rule's keyword table does not
 * cover — so both emitted nothing. `mask-repeat-space` and
 * `mask-repeat-round` happen to work there already because `space` and
 * `round` are the literal CSS keywords.
 */
export const maskRepeatAxisRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'mask-repeat' || parsed.arbitrary)
    return undefined
  if (parsed.value === 'x')
    return { 'mask-repeat': 'repeat-x' }
  if (parsed.value === 'y')
    return { 'mask-repeat': 'repeat-y' }
  return undefined
}

// =============================================================================
// Gradient masks
// =============================================================================

/**
 * The three gradient layers compose into one `mask-image`, and the identity
 * mask is an opaque white gradient — a layer nobody set must not hide
 * anything.
 *
 * Tailwind registers each of these with `@property` so an unset layer falls
 * back to its initial value. This engine emits no `@property`, so the
 * default travels in a `var()` fallback instead. That is the same trick the
 * filter utilities already use (`var(--tc-blur, )`), and it produces the
 * same cascade behaviour; the difference is that these custom properties are
 * not animatable or type-checked the way a registered property would be.
 */
const MASK_IDENTITY = 'linear-gradient(#fff, #fff)'

function maskVar(name: string, fallback: string): string {
  return `var(--tc-mask-${name}, ${fallback})`
}

/**
 * Every gradient mask utility has to re-declare the composed `mask-image`,
 * because any one of them may be the only mask utility on the element.
 */
function maskComposeBase(): Record<string, string> {
  return {
    'mask-image': `${maskVar('linear', MASK_IDENTITY)}, ${maskVar('radial', MASK_IDENTITY)}, ${maskVar('conic', MASK_IDENTITY)}`,
    'mask-composite': 'intersect',
  }
}

/** The four edge layers, in Tailwind's order. */
const MASK_EDGE_LAYERS = [
  maskVar('left', MASK_IDENTITY),
  maskVar('right', MASK_IDENTITY),
  maskVar('bottom', MASK_IDENTITY),
  maskVar('top', MASK_IDENTITY),
].join(', ')

/** `t` | `r` | `b` | `l` plus the two axis shorthands. */
const MASK_EDGE_SIDES: Record<string, string[]> = table({
  t: ['top'],
  r: ['right'],
  b: ['bottom'],
  l: ['left'],
  x: ['right', 'left'],
  y: ['top', 'bottom'],
})

function edgeGradient(side: string): string {
  const from = `${maskVar(`${side}-from-color`, 'black')} ${maskVar(`${side}-from-position`, '0%')}`
  const to = `${maskVar(`${side}-to-color`, 'transparent')} ${maskVar(`${side}-to-position`, '100%')}`
  return `linear-gradient(to ${side}, ${from}, ${to})`
}

const MASK_LINEAR_STOPS = [
  maskVar('linear-position', '0deg'),
  `${maskVar('linear-from-color', 'black')} ${maskVar('linear-from-position', '0%')}`,
  `${maskVar('linear-to-color', 'transparent')} ${maskVar('linear-to-position', '100%')}`,
].join(', ')

interface MaskGradient {
  negative: boolean
  /** `linear`, `radial`, `conic`, or the sides: `t`, `x`. */
  name: string
  kind?: string
  token: string
}

/**
 * The parts of a gradient mask, which are the same however the value is
 * written: `mask-t-from-50%` has it in the value of `mask`, `mask-t-from-[3px]`
 * is the utility `mask-t-from`.
 */
function maskGradient(parsed: ParsedClass): MaskGradient | undefined {
  if (!parsed.value)
    return undefined
  if (parsed.arbitrary) {
    const match = /^mask-([a-z]+)(?:-(from|to|at))?$/.exec(parsed.utility)
    return match ? { negative: false, name: match[1]!, kind: match[2], token: parsed.value } : undefined
  }
  const match = parsed.utility === 'mask' ? /^(-)?([a-z]+)-(?:(from|to|at)-)?(.+)$/.exec(parsed.value) : null
  return match ? { negative: match[1] !== undefined, name: match[2]!, kind: match[3], token: match[4]! } : undefined
}

/**
 * A `from-`/`to-` stop is either a position or a colour, and which one it is
 * has to be decided from the token: `mask-t-from-50%` and `mask-b-from-20`
 * are positions, `mask-r-from-black` is a colour.
 *
 * Positions are recognised first so that a bare number stays a length rather
 * than being offered to the colour table.
 */
function maskStop(gradient: MaskGradient, parsed: ParsedClass, config: CssConfig): { name: string, value: string } | undefined {
  const { kind, token } = gradient
  // A sign is meaningless on a stop.
  if (gradient.negative || (kind !== 'from' && kind !== 'to'))
    return undefined
  if (parsed.arbitrary)
    return { name: `${kind}-${valueKind(parsed, token) === 'color' ? 'color' : 'position'}`, value: token }
  if (/^\d+(?:\.\d+)?%$/.test(token))
    return { name: `${kind}-position`, value: token }
  if (/^\d+(?:\.\d+)?$/.test(token)) {
    const spacing = sizeLength({ value: token, arbitrary: false }, config, {})
    return spacing === undefined ? undefined : { name: `${kind}-position`, value: spacing }
  }
  const color = resolveColorValue(token, config, false)
  return color === undefined ? undefined : { name: `${kind}-color`, value: color }
}

/**
 * The angle of a linear or conic mask. The calc() keeps the raw number, which
 * is what lets `-mask-linear-45` negate it.
 */
function maskAngle(gradient: MaskGradient, parsed: ParsedClass): string | undefined {
  if (gradient.kind !== undefined)
    return undefined
  if (parsed.arbitrary)
    return gradient.token
  return /^\d+(?:\.\d+)?$/.test(gradient.token) ? `calc(1deg * ${gradient.negative ? '-' : ''}${gradient.token})` : undefined
}

/**
 * Linear gradient masks: an angle (`mask-linear-45`, `-mask-linear-45`) or a
 * stop (`mask-linear-from-20%`, `mask-linear-to-black`).
 */
export const maskLinearRule: UtilityRule = (parsed, config) => {
  const gradient = maskGradient(parsed)
  if (gradient?.name !== 'linear')
    return undefined

  const angle = maskAngle(gradient, parsed)
  if (angle !== undefined) {
    return {
      ...maskComposeBase(),
      '--tc-mask-linear': `linear-gradient(${maskVar('linear-stops', maskVar('linear-position', '0deg'))})`,
      '--tc-mask-linear-position': angle,
    }
  }

  const stop = maskStop(gradient, parsed, config)
  return stop && {
    ...maskComposeBase(),
    '--tc-mask-linear-stops': MASK_LINEAR_STOPS,
    '--tc-mask-linear': 'linear-gradient(var(--tc-mask-linear-stops))',
    [`--tc-mask-linear-${stop.name}`]: stop.value,
  }
}

/**
 * Edge masks: `mask-t-from-50%`, `mask-r-to-black`, and the axis shorthands
 * `mask-x-*` (right and left) and `mask-y-*` (top and bottom).
 */
export const maskEdgeRule: UtilityRule = (parsed, config) => {
  const gradient = maskGradient(parsed)
  const sides = gradient && MASK_EDGE_SIDES[gradient.name]
  const stop = sides && maskStop(gradient, parsed, config)
  if (!stop)
    return undefined

  const properties: Record<string, string> = {
    ...maskComposeBase(),
    '--tc-mask-linear': MASK_EDGE_LAYERS,
  }
  for (const side of sides) {
    properties[`--tc-mask-${side}`] = edgeGradient(side)
    properties[`--tc-mask-${side}-${stop.name}`] = stop.value
  }
  return properties
}

/**
 * Radial masks need three shape variables on top of the colour stops, and
 * each has its own initial value: an ellipse, sized to the farthest corner,
 * centred.
 */
const MASK_RADIAL_STOPS = [
  `${maskVar('radial-shape', 'ellipse')} ${maskVar('radial-size', 'farthest-corner')} at ${maskVar('radial-position', 'center')}`,
  `${maskVar('radial-from-color', 'black')} ${maskVar('radial-from-position', '0%')}`,
  `${maskVar('radial-to-color', 'transparent')} ${maskVar('radial-to-position', '100%')}`,
].join(', ')

const MASK_RADIAL_SIZES = new Set([
  'closest-side',
  'closest-corner',
  'farthest-side',
  'farthest-corner',
])

/**
 * Radial positions keep the token's own word order — `mask-radial-at-top-left`
 * is `top left`. Note this is the opposite of `mask-position`, where
 * `mask-top-left` is `left top`; both match Tailwind.
 */
const MASK_RADIAL_POSITIONS: Record<string, string> = table({
  'center': 'center',
  'top': 'top',
  'right': 'right',
  'bottom': 'bottom',
  'left': 'left',
  'top-left': 'top left',
  'top-right': 'top right',
  'bottom-left': 'bottom left',
  'bottom-right': 'bottom right',
})

const MASK_CONIC_STOPS = [
  `from ${maskVar('conic-position', '0deg')}`,
  `${maskVar('conic-from-color', 'black')} ${maskVar('conic-from-position', '0%')}`,
  `${maskVar('conic-to-color', 'transparent')} ${maskVar('conic-to-position', '100%')}`,
].join(', ')

/**
 * Radial gradient masks: stops (`mask-radial-from-50%`), the shape
 * (`mask-circle`, `mask-ellipse`), the size (`mask-radial-closest-side`,
 * `mask-radial-[50%_50%]`) and the centre (`mask-radial-at-top-left`).
 *
 * The shape, size and position utilities deliberately emit ONLY their
 * variable, with no composed `mask-image` — they are modifiers on a radial
 * mask rather than masks in their own right, and that is what Tailwind does.
 */
export const maskRadialRule: UtilityRule = (parsed, config): Record<string, string> | undefined => {
  // Arbitrary size: mask-radial-[50%_50%]
  if (parsed.utility === 'mask-radial' && parsed.arbitrary && parsed.value) {
    return {
      ...maskComposeBase(),
      '--tc-mask-radial': `radial-gradient(${maskVar('radial-stops', maskVar('radial-size', 'farthest-corner'))})`,
      '--tc-mask-radial-size': parsed.value,
    }
  }

  if (parsed.utility === 'mask' && !parsed.arbitrary && (parsed.value === 'circle' || parsed.value === 'ellipse'))
    return { '--tc-mask-radial-shape': parsed.value }

  const gradient = maskGradient(parsed)
  if (gradient?.name !== 'radial' || gradient.negative)
    return undefined

  if (gradient.kind === 'at') {
    const position = parsed.arbitrary ? gradient.token : MASK_RADIAL_POSITIONS[gradient.token]
    return position === undefined ? undefined : { '--tc-mask-radial-position': position }
  }

  if (gradient.kind === undefined)
    return MASK_RADIAL_SIZES.has(gradient.token) ? { '--tc-mask-radial-size': gradient.token } : undefined

  const stop = maskStop(gradient, parsed, config)
  return stop && {
    ...maskComposeBase(),
    '--tc-mask-radial-stops': MASK_RADIAL_STOPS,
    '--tc-mask-radial': 'radial-gradient(var(--tc-mask-radial-stops))',
    [`--tc-mask-radial-${stop.name}`]: stop.value,
  }
}

/**
 * Conic gradient masks: a start angle (`mask-conic-180`, `-mask-conic-90`) or
 * a stop (`mask-conic-from-50%`, `mask-conic-to-black`).
 */
export const maskConicRule: UtilityRule = (parsed, config) => {
  const gradient = maskGradient(parsed)
  if (gradient?.name !== 'conic')
    return undefined

  const angle = maskAngle(gradient, parsed)
  if (angle !== undefined) {
    return {
      ...maskComposeBase(),
      '--tc-mask-conic': `conic-gradient(${maskVar('conic-stops', maskVar('conic-position', '0deg'))})`,
      '--tc-mask-conic-position': angle,
    }
  }

  const stop = maskStop(gradient, parsed, config)
  return stop && {
    ...maskComposeBase(),
    '--tc-mask-conic-stops': MASK_CONIC_STOPS,
    '--tc-mask-conic': 'conic-gradient(var(--tc-mask-conic-stops))',
    [`--tc-mask-conic-${stop.name}`]: stop.value,
  }
}

export const maskRules: UtilityRule[] = [
  // Gradient masks before the preset table: they all match the bare `mask`
  // utility, and only these know the compound value shapes.
  maskLinearRule,
  maskEdgeRule,
  maskRadialRule,
  maskConicRule,
  maskPresetRule,
  maskRepeatAxisRule,
]
