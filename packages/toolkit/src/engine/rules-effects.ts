import type { UtilityRule } from './rules'
import { applyOpacity, resolveColorValue, splitColor, utilityColor } from './color'
import { pixels, setAll, signedPixels } from './lengths'
import { opacityValue } from './rules-advanced'
import { BOX_SHADOW_LAYERS, hasParts, recolorShadow, SHADOW_NONE } from './shadow-layers'
import { own, table } from './table'

const BACKGROUND_ORIGIN_VALUES: Record<string, string> = table({
  'bg-origin-border': 'border-box',
  'bg-origin-padding': 'padding-box',
  'bg-origin-content': 'content-box',
})

const BACKGROUND_POSITION_POSITIONS: Record<string, string> = table({
  'bg-bottom': 'bottom',
  'bg-center': 'center',
  'bg-left': 'left',
  'bg-left-bottom': 'left bottom',
  'bg-left-top': 'left top',
  'bg-right': 'right',
  'bg-right-bottom': 'right bottom',
  'bg-right-top': 'right top',
  'bg-top': 'top',
})

const BACKGROUND_REPEAT_REPEATS: Record<string, string> = table({
  'bg-repeat': 'repeat',
  'bg-no-repeat': 'no-repeat',
  'bg-repeat-x': 'repeat-x',
  'bg-repeat-y': 'repeat-y',
  'bg-repeat-round': 'round',
  'bg-repeat-space': 'space',
})

const BACKGROUND_SIZE_SIZES: Record<string, string> = table({
  'bg-auto': 'auto',
  'bg-cover': 'cover',
  'bg-contain': 'contain',
})


// =============================================================================
// Backgrounds, Borders, Effects utilities
// =============================================================================

// Background utilities
const BACKGROUND_ATTACHMENT_VALUES: Record<string, string> = table({
  fixed: 'fixed',
  local: 'local',
  scroll: 'scroll',
})

export const backgroundAttachmentRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'bg' && parsed.value) {
    return BACKGROUND_ATTACHMENT_VALUES[parsed.value] ? { 'background-attachment': BACKGROUND_ATTACHMENT_VALUES[parsed.value] } : undefined
  }
  return undefined
}

const BACKGROUND_CLIP_VALUES: Record<string, string> = table({
  border: 'border-box',
  padding: 'padding-box',
  content: 'content-box',
  text: 'text',
})

export const backgroundClipRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'bg' && parsed.value && parsed.value.startsWith('clip-')) {
    const val = parsed.value.replace('clip-', '')
    return BACKGROUND_CLIP_VALUES[val] ? { 'background-clip': BACKGROUND_CLIP_VALUES[val] } : undefined
  }
  return undefined
}

// Direction keyword per Tailwind's compass suffix.
const GRADIENT_DIRECTIONS: Record<string, string> = table({
  t: 'to top',
  tr: 'to top right',
  r: 'to right',
  br: 'to bottom right',
  b: 'to bottom',
  bl: 'to bottom left',
  l: 'to left',
  tl: 'to top left',
})

/**
 * Gradient colour-space interpolation, and the conic start angle.
 *
 * `bg-linear-to-r/oklch` interpolates in OKLCH instead of sRGB, which is what
 * stops a blue-to-yellow gradient passing through muddy grey. The modifier is
 * either a colour space (`/oklch`, `/srgb`) or a hue-interpolation keyword
 * (`/shorter`, `/longer`, `/increasing`, `/decreasing`), and a hue keyword
 * implies OKLCH.
 *
 * This rule claims only what the existing gradient handling does not: a
 * class carrying a `/modifier`, plus `bg-conic-<angle>`. Everything without a
 * modifier keeps flowing through the static map and backgroundImageRule
 * untouched.
 *
 * ONE DELIBERATE DIVERGENCE from Tailwind. Tailwind interpolates in oklab by
 * DEFAULT, emitting the plain prelude and then overriding it inside an
 * `@supports (background-image: linear-gradient(in lab, red, red))` block so
 * older browsers still get a gradient. A rule here returns a flat property
 * map and cannot express a nested at-rule, so an unguarded `in oklab` would
 * break those browsers outright. Interpolation therefore stays opt-in: no
 * modifier means sRGB, exactly as before.
 */
const GRADIENT_COLOR_SPACES = new Set([
  'srgb',
  'srgb-linear',
  'oklab',
  'oklch',
  'lab',
  'lch',
  'hsl',
  'hwb',
  'xyz',
  'xyz-d50',
  'xyz-d65',
  'display-p3',
  'a98-rgb',
  'prophoto-rgb',
  'rec2020',
])

const GRADIENT_HUE_KEYWORDS = new Set(['shorter', 'longer', 'increasing', 'decreasing'])

function gradientInterpolation(modifier: string): string | undefined {
  if (GRADIENT_COLOR_SPACES.has(modifier))
    return `in ${modifier}`
  // A hue keyword only means something in a polar space, so it implies OKLCH.
  if (GRADIENT_HUE_KEYWORDS.has(modifier))
    return `in oklch ${modifier} hue`
  return undefined
}

export const gradientInterpolationRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'bg' || !parsed.value || parsed.arbitrary || parsed.typeHint)
    return undefined
  if (parsed.value.includes('('))
    return undefined

  const slashIdx = parsed.value.lastIndexOf('/')
  const token = slashIdx === -1 ? parsed.value : parsed.value.slice(0, slashIdx)
  const modifier = slashIdx === -1 ? undefined : parsed.value.slice(slashIdx + 1)

  let interpolation: string | undefined
  if (modifier !== undefined) {
    interpolation = gradientInterpolation(modifier)
    // An unrecognised modifier is not a utility. Returning undefined here
    // rather than ignoring the modifier keeps `bg-linear-to-r/bogus` from
    // silently compiling to a plain sRGB gradient.
    if (interpolation === undefined)
      return undefined
  }

  const negative = token.charCodeAt(0) === 45 // '-'
  const body = negative ? token.slice(1) : token

  let fn: string
  let position = ''

  if (body === 'conic') {
    fn = 'conic-gradient'
  }
  else if (body === 'radial') {
    fn = 'radial-gradient'
  }
  else if (body.startsWith('conic-')) {
    const angle = body.slice(6)
    if (!/^\d+(?:\.\d+)?$/.test(angle))
      return undefined
    fn = 'conic-gradient'
    position = `from ${negative ? '-' : ''}${angle}deg`
  }
  else if (body.startsWith('linear-') || body.startsWith('gradient-')) {
    const rest = body.slice(body.indexOf('-') + 1)
    fn = 'linear-gradient'
    if (rest.startsWith('to-')) {
      const direction = GRADIENT_DIRECTIONS[rest.slice(3)]
      if (direction === undefined)
        return undefined
      position = direction
    }
    else if (/^\d+(?:\.\d+)?$/.test(rest)) {
      position = `${negative ? '-' : ''}${rest}deg`
    }
    else {
      return undefined
    }
  }
  else {
    return undefined
  }

  // Nothing new to say without either an angle or an interpolation: leave it
  // to the existing handling.
  if (!position && interpolation === undefined)
    return undefined

  const prelude = [position, interpolation].filter(Boolean).join(' ')
  return {
    'background-image': prelude
      ? `${fn}(${prelude}, var(--tc-gradient-stops))`
      : `${fn}(var(--tc-gradient-stops))`,
  }
}

/**
 * Linear gradients. `bg-linear-*` is Tailwind v4's name for `bg-gradient-*`;
 * both spellings are accepted so v3 markup keeps working.
 *
 * Three shapes reach here with different parses:
 *   bg-linear-to-r        utility `bg`,        value `linear-to-r`
 *   -bg-linear-45         utility `bg`,        value `-linear-45`
 *   bg-linear-[0.25turn]  utility `bg-linear`, value `0.25turn` (arbitrary)
 */
export const backgroundImageRule: UtilityRule = (parsed) => {
  if (!parsed.value)
    return undefined

  let angle: string | undefined
  if (parsed.utility === 'bg-linear' || parsed.utility === 'bg-gradient') {
    angle = parsed.value
  }
  else if (parsed.utility === 'bg') {
    // `bg-[image:linear-gradient(…)]` and `bg-[url(…)]` are complete image
    // values, not the `bg-linear-<angle>` shorthand. Without this guard the
    // shorthand regex chewed `linear-gradient(red,blue)` down to
    // `gradient(red,blue)` and re-wrapped it as
    // `linear-gradient(gradient(red,blue), var(--tc-gradient-stops))`.
    if (parsed.typeHint || parsed.value.includes('('))
      return undefined

    // A leading `-` belongs to the angle, not to the family name.
    const negative = parsed.value.startsWith('-')
    const token = negative ? parsed.value.slice(1) : parsed.value
    const match = token.match(/^(?:gradient|linear)-(.+)$/)
    if (!match)
      return undefined
    angle = negative ? `-${match[1]}` : match[1]
  }
  else {
    return undefined
  }

  // Compass form: bg-linear-to-r
  if (angle.startsWith('to-')) {
    const direction = GRADIENT_DIRECTIONS[angle.slice(3)]
    return direction
      ? { 'background-image': `linear-gradient(${direction}, var(--tc-gradient-stops))` }
      : undefined
  }

  // Angle form (v4 only). A bare number is degrees; anything else must be an
  // arbitrary value carrying its own unit.
  if (parsed.arbitrary)
    return { 'background-image': `linear-gradient(${angle}, var(--tc-gradient-stops))` }
  if (/^-?\d+(?:\.\d+)?$/.test(angle))
    return { 'background-image': `linear-gradient(${angle}deg, var(--tc-gradient-stops))` }

  return undefined
}

export const backgroundOriginRule: UtilityRule = (parsed) => {
  return BACKGROUND_ORIGIN_VALUES[parsed.base] ? { 'background-origin': BACKGROUND_ORIGIN_VALUES[parsed.base] } : undefined
}

export const backgroundPositionRule: UtilityRule = (parsed) => {
  // `bg-position-[…]`, the v4 spelling of an arbitrary position.
  if (parsed.utility === 'bg-position')
    return parsed.arbitrary && parsed.value ? { 'background-position': parsed.value } : undefined
  return BACKGROUND_POSITION_POSITIONS[parsed.base] ? { 'background-position': BACKGROUND_POSITION_POSITIONS[parsed.base] } : undefined
}

export const backgroundRepeatRule: UtilityRule = (parsed) => {
  return BACKGROUND_REPEAT_REPEATS[parsed.base] ? { 'background-repeat': BACKGROUND_REPEAT_REPEATS[parsed.base] } : undefined
}

export const backgroundSizeRule: UtilityRule = (parsed) => {
  // `bg-size-[…]`, the v4 spelling of an arbitrary size.
  if (parsed.utility === 'bg-size')
    return parsed.arbitrary && parsed.value ? { 'background-size': parsed.value } : undefined
  return BACKGROUND_SIZE_SIZES[parsed.base] ? { 'background-size': BACKGROUND_SIZE_SIZES[parsed.base] } : undefined
}

// Border utilities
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
    return BORDER_STYLE_STYLES[parsed.value] ? { 'border-style': BORDER_STYLE_STYLES[parsed.value] } : undefined
  }
  return undefined
}

const OUTLINE_STYLES: Record<string, string> = table({
  none: 'none',
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
})

/** `outline`, `outline-3`, `outline-dashed`, `outline-red-500/50`, `-outline-offset-2`. */
export const outlineRule: UtilityRule = (parsed, config) => {
  if (parsed.utility === 'outline-offset')
    return setAll(['outline-offset'], signedPixels(parsed))
  if (parsed.utility !== 'outline')
    return undefined
  if (!parsed.value)
    return { 'outline-width': '1px' }

  if (!parsed.arbitrary) {
    if (OUTLINE_STYLES[parsed.value])
      return { 'outline-style': OUTLINE_STYLES[parsed.value] }
    // Tailwind v4: outline-hidden hides the outline but preserves it in
    // forced-colors mode via a transparent outline.
    if (parsed.value === 'hidden')
      return { 'outline': '2px solid transparent', 'outline-offset': '2px' } as Record<string, string>
  }
  const color = utilityColor(parsed, config)
  if (color !== undefined)
    return { 'outline-color': color }
  return parsed.modified ? undefined : setAll(['outline-width'], pixels(parsed))
}

/** A shadow, along with a copy that takes its color from `shadow-<color>`. */
function shadowLayer(shadow: string): Record<string, string> {
  if (shadow === 'none')
    return { '--tc-shadow': SHADOW_NONE, 'box-shadow': BOX_SHADOW_LAYERS }
  return {
    '--tc-shadow': shadow,
    '--tc-shadow-colored': recolorShadow(shadow, () => 'var(--tc-shadow-color)'),
    'box-shadow': BOX_SHADOW_LAYERS,
  }
}

/** `shadow-lg`, `shadow-lg/50`, `shadow-[0_1px_2px_#000]`, `shadow-red-500/50`. */
export const boxShadowRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'shadow')
    return undefined
  const value = parsed.value ?? 'DEFAULT'

  // Several parts make a whole shadow, which has colors of its own.
  if (parsed.arbitrary && hasParts(value))
    return parsed.modified ? undefined : shadowLayer(value)
  const shadow = parsed.arbitrary && value === 'none' ? value : own(config.theme.boxShadow, value)
  if (shadow)
    return shadowLayer(shadow)

  const parts = splitColor(value, parsed.modifierArbitrary)
  if (parts === undefined)
    return undefined
  if (parts.opacity !== undefined && !parsed.arbitrary) {
    const sized = own(config.theme.boxShadow, parts.name)
    if (sized) {
      const { opacity } = parts
      return sized === 'none' ? undefined : shadowLayer(recolorShadow(sized, () => applyOpacity('#000', opacity)))
    }
  }

  const color = resolveColorValue(parts.name, config) ?? (parsed.arbitrary ? parts.name : undefined)
  if (color === undefined)
    return undefined
  return {
    '--tc-shadow-color': parts.opacity === undefined ? color : applyOpacity(color, parts.opacity),
    '--tc-shadow': 'var(--tc-shadow-colored)',
  } as Record<string, string>
}

const TEXT_SHADOW_OFFSETS: Record<string, string> = table({
  '2xs': '0 1px 0',
  'xs': '0 1px 1px',
  'sm': '0 1px 2px',
  'DEFAULT': '0 1px 3px',
  'md': '0 4px 6px',
  'lg': '0 10px 15px',
  'xl': '0 20px 25px',
})

/** `text-shadow-sm`, `text-shadow-lg/20`, `text-shadow-[0_1px_black]`, `text-shadow-red-500`. */
export const textShadowRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'text-shadow')
    return undefined
  const value = parsed.value ?? 'DEFAULT'
  if (value === 'none')
    return { 'text-shadow': 'none' }
  if (parsed.arbitrary && hasParts(value))
    return parsed.modified ? undefined : { 'text-shadow': value }

  if (!parsed.arbitrary) {
    const parts = splitColor(value)
    const offsets = parts && TEXT_SHADOW_OFFSETS[parts.name]
    if (offsets) {
      // Through a variable, so that a color can replace it without the offsets.
      const color = parts.opacity === undefined ? 'rgba(0, 0, 0, 0.05)' : applyOpacity('#000', parts.opacity)
      return { 'text-shadow': `${offsets} var(--tc-text-shadow-color, ${color})` }
    }
  }
  return setAll(['--tc-text-shadow-color'], utilityColor(parsed, config))
}

export const opacityRule: UtilityRule = parsed =>
  parsed.utility === 'opacity' ? setAll(['opacity'], opacityValue(parsed)) : undefined

export const mixBlendModeRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'mix-blend') {
    const modes = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']
    return parsed.value && modes.includes(parsed.value) ? { 'mix-blend-mode': parsed.value } : undefined
  }
}

export const backgroundBlendModeRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'bg-blend') {
    const modes = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']
    return parsed.value && modes.includes(parsed.value) ? { 'background-blend-mode': parsed.value } : undefined
  }
}

// Mask utilities
const MASK_CLIPS: Record<string, string> = table({
  'border': 'border-box',
  'padding': 'padding-box',
  'content': 'content-box',
  'text': 'text',
  'fill': 'fill-box',
  'stroke': 'stroke-box',
  'view': 'view-box',
  'no-clip': 'no-clip',
})

const MASK_ORIGINS: Record<string, string> = table({
  border: 'border-box',
  padding: 'padding-box',
  content: 'content-box',
  fill: 'fill-box',
  stroke: 'stroke-box',
  view: 'view-box',
})

const MASK_POSITIONS: Record<string, string> = table({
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

const MASK_REPEATS: Record<string, string> = table({
  'repeat': 'repeat',
  'no-repeat': 'no-repeat',
  'repeat-x': 'repeat-x',
  'repeat-y': 'repeat-y',
  'round': 'round',
  'space': 'space',
})

const MASK_SIZES: Record<string, string> = table({
  auto: 'auto',
  cover: 'cover',
  contain: 'contain',
})

export const maskRule: UtilityRule = (parsed) => {
  // mask-clip
  if (parsed.utility === 'mask-clip' && parsed.value) {
    if (MASK_CLIPS[parsed.value])
      return { 'mask-clip': MASK_CLIPS[parsed.value] } as Record<string, string>
    return parsed.arbitrary ? { 'mask-clip': parsed.value } as Record<string, string> : undefined
  }

  // mask-composite
  if (parsed.utility === 'mask-composite' && parsed.value) {
    const composites = ['add', 'subtract', 'intersect', 'exclude']
    return composites.includes(parsed.value) ? { 'mask-composite': parsed.value } as Record<string, string> : undefined
  }

  // mask-image
  if (parsed.utility === 'mask-image' && parsed.value) {
    if (parsed.value === 'none') {
      return { 'mask-image': 'none' } as Record<string, string>
    }
    // Arbitrary values only: url(...) and gradients pass through; wrapping a
    // bare word produced mask-image: url(foo) — a bogus relative request.
    if (parsed.arbitrary) {
      const value = parsed.value.startsWith('url(') || parsed.value.includes('gradient(')
        ? parsed.value
        : `url(${parsed.value})`
      return { 'mask-image': value } as Record<string, string>
    }
    return undefined
  }

  // mask-mode
  if (parsed.utility === 'mask-mode' && parsed.value) {
    const modes = ['alpha', 'luminance', 'match-source']
    return modes.includes(parsed.value) ? { 'mask-mode': parsed.value } as Record<string, string> : undefined
  }

  // mask-origin
  if (parsed.utility === 'mask-origin' && parsed.value) {
    if (MASK_ORIGINS[parsed.value])
      return { 'mask-origin': MASK_ORIGINS[parsed.value] } as Record<string, string>
    return parsed.arbitrary ? { 'mask-origin': parsed.value } as Record<string, string> : undefined
  }

  // mask-position
  if (parsed.utility === 'mask-position' && parsed.value) {
    if (MASK_POSITIONS[parsed.value])
      return { 'mask-position': MASK_POSITIONS[parsed.value] } as Record<string, string>
    return parsed.arbitrary ? { 'mask-position': parsed.value } as Record<string, string> : undefined
  }

  // mask-repeat
  if (parsed.utility === 'mask-repeat' && parsed.value) {
    if (MASK_REPEATS[parsed.value])
      return { 'mask-repeat': MASK_REPEATS[parsed.value] } as Record<string, string>
    return parsed.arbitrary ? { 'mask-repeat': parsed.value } as Record<string, string> : undefined
  }

  // mask-size
  if (parsed.utility === 'mask-size' && parsed.value) {
    if (MASK_SIZES[parsed.value])
      return { 'mask-size': MASK_SIZES[parsed.value] } as Record<string, string>
    return parsed.arbitrary ? { 'mask-size': parsed.value } as Record<string, string> : undefined
  }

  // mask-type
  if (parsed.utility === 'mask-type' && parsed.value) {
    const types = ['alpha', 'luminance']
    return types.includes(parsed.value) ? { 'mask-type': parsed.value } as Record<string, string> : undefined
  }
}

export const effectsRules: UtilityRule[] = [
  backgroundAttachmentRule,
  backgroundClipRule,
  gradientInterpolationRule,
  backgroundImageRule,
  backgroundOriginRule,
  backgroundPositionRule,
  backgroundRepeatRule,
  backgroundSizeRule,
  borderStyleRule,
  outlineRule,
  boxShadowRule,
  textShadowRule,
  opacityRule,
  mixBlendModeRule,
  backgroundBlendModeRule,
  maskRule,
]
