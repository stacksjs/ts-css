import type { UtilityRule } from './rules'
import { TRANSFORM_2D, TRANSFORM_3D } from './composed'
import { formatNumber, isNumber, negate } from './format'
import { setAll, sizeLength } from './lengths'
import { splitTopLevel } from './arbitrary'
import { table } from './table'

// The utilities whose variable holds the whole function; see TRANSFORM_2D.
const TRANSFORM_3D_FNS: Record<string, string> = table({
  'translate-z': 'translateZ',
  'rotate-x': 'rotateX',
  'rotate-y': 'rotateY',
  'rotate-z': 'rotateZ',
  'scale-z': 'scaleZ',
})

/** Set one part of the element's transform, leaving the others in place. */
function transformPart(utility: string, value: string): Record<string, string> {
  const fn = TRANSFORM_3D_FNS[utility]
  return { [`--tc-${utility}`]: fn ? `${fn}(${value})` : value, 'transform': TRANSFORM_2D }
}

const BACKFACE_VISIBILITY_VALUES: Record<string, string> = table({
  'backface-visible': 'visible',
  'backface-hidden': 'hidden',
})

const TRANSFORM_STYLE_VALUES: Record<string, string> = table({
  'transform-flat': 'flat',
  'transform-3d': 'preserve-3d',
})

const TRANSITION_PROPERTY_PROPERTIES: Record<string, string> = table({
  'transition-none': 'none',
  'transition-all': 'all',
  'transition': 'color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, filter, backdrop-filter',
  'transition-colors': 'color, background-color, border-color, text-decoration-color, fill, stroke',
  'transition-opacity': 'opacity',
  'transition-shadow': 'box-shadow',
  'transition-transform': 'transform',
})

const TRANSITION_TIMING_TIMINGS: Record<string, string> = table({
  'ease-linear': 'linear',
  'ease-in': 'cubic-bezier(0.4, 0, 1, 1)',
  'ease-out': 'cubic-bezier(0, 0, 0.2, 1)',
  'ease-in-out': 'cubic-bezier(0.4, 0, 0.2, 1)',
  // Opt back out of an inherited easing.
  'ease-initial': 'initial',
})

const TRANSITION_BEHAVIOR_VALUES: Record<string, string> = table({
  // Tailwind's spellings, plus the longhand ones this engine already had.
  'transition-normal': 'normal',
  'transition-discrete': 'allow-discrete',
  'transition-behavior-normal': 'normal',
  'transition-behavior-allow-discrete': 'allow-discrete',
})

const ANIMATION_ANIMATIONS: Record<string, string> = table({
  none: 'none',
  spin: 'spin 1s linear infinite',
  ping: 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite',
  pulse: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
  bounce: 'bounce 1s infinite',
})

const ANIMATION_PLAY_STATE_VALUES: Record<string, string> = table({
  'animate-running': 'running',
  'animate-paused': 'paused',
})

const ANIMATION_DIRECTION_VALUES: Record<string, string> = table({
  'animate-normal': 'normal',
  'animate-reverse': 'reverse',
  'animate-alternate': 'alternate',
  'animate-alternate-reverse': 'alternate-reverse',
})

const ANIMATION_FILL_MODE_VALUES: Record<string, string> = table({
  'animate-fill-none': 'none',
  'animate-fill-forwards': 'forwards',
  'animate-fill-backwards': 'backwards',
  'animate-fill-both': 'both',
})

const ANIMATION_TIMING_VALUES: Record<string, string> = table({
  'animate-ease-linear': 'linear',
  'animate-ease-in': 'cubic-bezier(0.4, 0, 1, 1)',
  'animate-ease-out': 'cubic-bezier(0, 0, 0.2, 1)',
  'animate-ease-in-out': 'cubic-bezier(0.4, 0, 0.2, 1)',
})


// Transform, Transition, Animation utilities

const TRANSFORM_VALUES: Record<string, string> = table({
  'transform': TRANSFORM_2D,
  'transform-cpu': TRANSFORM_2D,
  'transform-gpu': TRANSFORM_3D,
  'transform-none': 'none',
})

export const transformRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'transform' && parsed.arbitrary && parsed.value)
    return { transform: parsed.value }
  const value = TRANSFORM_VALUES[parsed.base]
  return value ? { transform: value } : undefined
}

// A bare scale token is a percentage number (scale-150 -> 1.5). Unknown
// words previously coerced through Number() and emitted transform: scale(NaN).
function scaleToken(parsed: { value?: string, arbitrary: boolean }): string | undefined {
  if (!parsed.value)
    return '1'
  if (parsed.arbitrary)
    return parsed.value
  if (/^-?\d+(?:\.\d+)?$/.test(parsed.value))
    return formatNumber(Number(parsed.value) / 100)
  return undefined
}

/** Split `1.5,2` or `1.5 2` into its two axes; one value counts for both. */
function splitAxes(value: string): [string, string] {
  const [x, y] = (splitTopLevel(value, ',').length > 1 ? splitTopLevel(value, ',') : splitTopLevel(value.trim(), ' ')).map(part => part.trim())
  return [x, y ?? x]
}

// A bare angle token is a number (deg implied) or a number with an explicit
// CSS angle unit. Unknown words previously emitted rotate(foodeg).
function angleToken(parsed: { value?: string, arbitrary: boolean }): string | undefined {
  const value = parsed.value!
  if (parsed.arbitrary)
    return value
  if (/^-?\d+(?:\.\d+)?$/.test(value))
    return `${value}deg`
  if (/^-?\d+(?:\.\d+)?(?:deg|rad|grad|turn)$/.test(value))
    return value
  return undefined
}

export const scaleRule: UtilityRule = (parsed) => {
  const { utility } = parsed
  if (utility !== 'scale' && utility !== 'scale-x' && utility !== 'scale-y' && utility !== 'scale-z')
    return undefined
  const value = scaleToken(parsed)
  if (value === undefined)
    return undefined
  if (utility !== 'scale')
    return transformPart(utility, value)
  const [x, y] = splitAxes(value)
  return { '--tc-scale-x': x, '--tc-scale-y': y, 'transform': TRANSFORM_2D } as Record<string, string>
}

export const rotateRule: UtilityRule = (parsed) => {
  const { utility } = parsed
  if (!parsed.value || (utility !== 'rotate' && utility !== 'rotate-x' && utility !== 'rotate-y' && utility !== 'rotate-z'))
    return undefined
  const value = angleToken(parsed)
  return value !== undefined ? transformPart(utility, value) : undefined
}

const TRANSLATE_NAMES: Record<string, string> = table({
  full: '100%',
  half: '50%',
})

/** `translate-x-4`, `-translate-y-1/2`, `translate-[10px,20px]`, `translate-z-2`. */
export const translateRule: UtilityRule = (parsed, config) => {
  const { utility, value } = parsed
  if (!value || !/^translate(?:-[xyz])?$/.test(utility))
    return undefined
  const distance = (token: string): string | undefined => {
    if (parsed.arbitrary || !token.startsWith('-'))
      return sizeLength(parsed, config, TRANSLATE_NAMES, token)
    const positive = sizeLength(parsed, config, TRANSLATE_NAMES, token.slice(1))
    return positive === undefined ? undefined : negate(positive)
  }

  if (utility === 'translate') {
    const [x, y] = (parsed.arbitrary ? splitAxes(value) : [value, value]).map(distance)
    return x === undefined || y === undefined ? undefined : { '--tc-translate-x': x, '--tc-translate-y': y, 'transform': TRANSFORM_2D }
  }
  const length = distance(value)
  // Depth has no size that a percentage could be of.
  if (length === undefined || (utility === 'translate-z' && length.endsWith('%')))
    return undefined
  return transformPart(utility, length)
}

export const skewRule: UtilityRule = (parsed) => {
  const { utility } = parsed
  if (!parsed.value || !/^skew(?:-[xy])?$/.test(utility))
    return undefined
  if (utility === 'skew') {
    const [x, y] = (parsed.arbitrary ? splitAxes(parsed.value) : [parsed.value, parsed.value]).map(value => angleToken({ value, arbitrary: parsed.arbitrary }))
    return x === undefined || y === undefined ? undefined : { '--tc-skew-x': x, '--tc-skew-y': y, 'transform': TRANSFORM_2D }
  }
  const value = angleToken(parsed)
  return value !== undefined ? transformPart(utility, value) : undefined
}

// Handle predefined values
const TRANSFORM_ORIGIN_ORIGINS: Record<string, string> = table({
  'center': 'center',
  'top': 'top',
  'top-right': 'top right',
  'right': 'right',
  'bottom-right': 'bottom right',
  'bottom': 'bottom',
  'bottom-left': 'bottom left',
  'left': 'left',
  'top-left': 'top left',
})

export const transformOriginRule: UtilityRule = (parsed) => {
  if ((parsed.utility !== 'origin' && parsed.utility !== 'perspective-origin') || !parsed.value)
    return undefined
  const property = parsed.utility === 'origin' ? 'transform-origin' : 'perspective-origin'
  return setAll([property], parsed.arbitrary ? parsed.value : TRANSFORM_ORIGIN_ORIGINS[parsed.value])
}

// Tailwind v4's named perspective scale.
const PERSPECTIVE_VALUES: Record<string, string> = table({
  dramatic: '100px',
  near: '300px',
  normal: '500px',
  midrange: '800px',
  distant: '1200px',
})

export const perspectiveRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'perspective' && parsed.value) {
    // If value is 'none', use as-is
    if (parsed.value === 'none') {
      return { perspective: 'none' }
    }
    // If arbitrary or already has unit, use as-is
    if (parsed.arbitrary || /^\d+(?:\.\d+)?(?:px|rem|em)$/.test(parsed.value)) {
      return { perspective: parsed.value }
    }
    const named = PERSPECTIVE_VALUES[parsed.value]
    if (named)
      return { perspective: named }
    // Bare numbers get px; unknown words previously emitted foopx
    if (/^\d+(?:\.\d+)?$/.test(parsed.value))
      return { perspective: `${parsed.value}px` }
    return undefined
  }
  return undefined
}

export const backfaceVisibilityRule: UtilityRule = (parsed) => {
  return BACKFACE_VISIBILITY_VALUES[parsed.base] ? { 'backface-visibility': BACKFACE_VISIBILITY_VALUES[parsed.base] } : undefined
}

export const transformStyleRule: UtilityRule = (parsed) => {
  return TRANSFORM_STYLE_VALUES[parsed.base] ? { 'transform-style': TRANSFORM_STYLE_VALUES[parsed.base] } : undefined
}

export const transitionPropertyRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'transition' && parsed.arbitrary)
    return setAll(['transition-property'], parsed.value)
  return setAll(['transition-property'], TRANSITION_PROPERTY_PROPERTIES[parsed.base])
}

const TIME_PROPERTIES: Record<string, string> = table({
  'duration': 'transition-duration',
  'delay': 'transition-delay',
  'animate-duration': 'animation-duration',
  'animate-delay': 'animation-delay',
})

/** `duration-300`, `delay-[2s]`, `animate-delay-150`, `duration-initial`. */
export const timeRule: UtilityRule = (parsed) => {
  const property = TIME_PROPERTIES[parsed.utility]
  const { value } = parsed
  if (!property || !value)
    return undefined
  if (parsed.arbitrary || value === 'initial')
    return { [property]: value }
  if (!isNumber(value))
    return undefined
  return { [property]: value === '0' && property.startsWith('transition') ? '0s' : `${value}ms` }
}

export const transitionTimingRule: UtilityRule = parsed =>
  setAll(['transition-timing-function'], parsed.utility === 'ease' && parsed.arbitrary ? parsed.value : TRANSITION_TIMING_TIMINGS[parsed.base])

export const transitionBehaviorRule: UtilityRule = (parsed) => {
  return TRANSITION_BEHAVIOR_VALUES[parsed.base] ? { 'transition-behavior': TRANSITION_BEHAVIOR_VALUES[parsed.base] } : undefined
}

export const animationRule: UtilityRule = parsed =>
  parsed.utility === 'animate' && parsed.value
    ? setAll(['animation'], parsed.arbitrary ? parsed.value : ANIMATION_ANIMATIONS[parsed.value])
    : undefined

// Animation play state
export const animationPlayStateRule: UtilityRule = (parsed) => {
  return ANIMATION_PLAY_STATE_VALUES[parsed.base] ? { 'animation-play-state': ANIMATION_PLAY_STATE_VALUES[parsed.base] } : undefined
}

// Animation direction
export const animationDirectionRule: UtilityRule = (parsed) => {
  return ANIMATION_DIRECTION_VALUES[parsed.base] ? { 'animation-direction': ANIMATION_DIRECTION_VALUES[parsed.base] } : undefined
}

// Animation fill mode
export const animationFillModeRule: UtilityRule = (parsed) => {
  return ANIMATION_FILL_MODE_VALUES[parsed.base] ? { 'animation-fill-mode': ANIMATION_FILL_MODE_VALUES[parsed.base] } : undefined
}

// Animation iteration count
export const animationIterationRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'animate-iteration' && parsed.value) {
    // A count is a number (fractions allowed per spec), infinite, or arbitrary.
    if (parsed.value === 'infinite' || parsed.arbitrary || /^\d+(?:\.\d+)?$/.test(parsed.value))
      return { 'animation-iteration-count': parsed.value }
    return undefined
  }
}

export const animationTimingRule: UtilityRule = parsed =>
  setAll(['animation-timing-function'], parsed.utility === 'animate-ease' && parsed.arbitrary ? parsed.value : ANIMATION_TIMING_VALUES[parsed.base])

export const transformsRules: UtilityRule[] = [
  transformRule,
  scaleRule,
  rotateRule,
  translateRule,
  skewRule,
  transformOriginRule,
  perspectiveRule,
  backfaceVisibilityRule,
  transformStyleRule,
  transitionPropertyRule,
  transitionBehaviorRule,
  timeRule,
  transitionTimingRule,
  animationRule,
  animationPlayStateRule,
  animationDirectionRule,
  animationFillModeRule,
  animationIterationRule,
  animationTimingRule,
]
