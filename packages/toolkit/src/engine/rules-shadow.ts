import type { CssConfig } from './types'
import type { UtilityRule } from './rules'
import { splitTopLevel } from './arbitrary'
import { applyOpacity, resolveColorValue, splitColor, utilityColor } from './color'
import { isNumber } from './format'
import { setAll } from './lengths'
import { BOX_SHADOW_LAYERS, hasParts, SHADOW_NONE } from './shadow-layers'
import { table } from './table'

/**
 * `inset-shadow-*` and `inset-ring-*`: the two inner layers of the
 * box-shadow stack that Tailwind v4 added.
 *
 * Both spell their class with the `inset-` prefix the positioning utilities
 * also use, so `inset-shadow-sm` parses as the `inset` utility with
 * `shadow-sm` as its value. These rules only claim values beginning
 * `shadow`/`ring`, which is what keeps `inset-0` and `inset-x-4` untouched.
 */

/**
 * Geometry only — the colour is appended separately so that a later
 * `inset-shadow-<color>` can override it through the variable.
 */
const INSET_SHADOW_GEOMETRY: Record<string, string> = table({
  '2xs': 'inset 0 1px',
  'xs': 'inset 0 1px 1px',
  'sm': 'inset 0 2px 4px',
})

/** The tint the named scale uses when no colour utility overrides it. */
const INSET_SHADOW_TINT = 'rgb(0 0 0 / 0.05)'

/** A length-ish token: `0`, `2px`, `-1rem`, `calc(…)`, `var(…)`. */
function looksLikeLength(token: string): boolean {
  return /^-?[\d.]+[a-z%]*$/i.test(token) || token.startsWith('calc(') || token.startsWith('var(')
}

/**
 * Wrap an arbitrary shadow's colour in the override variable, matching
 * Tailwind: `inset-shadow-[2px_2px_4px_black]` becomes
 * `inset 2px 2px 4px var(--tw-inset-shadow-color, black)`, and a value with
 * no colour of its own gets `currentcolor` as the fallback.
 */
function arbitraryInsetShadow(value: string, variable: string): string {
  const tokens = splitTopLevel(value.trim(), ' ')
  const last = tokens[tokens.length - 1]
  if (tokens.length > 1 && !looksLikeLength(last))
    return `inset ${tokens.slice(0, -1).join(' ')} var(${variable}, ${last})`
  return `inset ${value} var(${variable}, currentcolor)`
}

function insetShadowLayer(shadow: string): Record<string, string> {
  return {
    '--tc-inset-shadow': shadow,
    'box-shadow': BOX_SHADOW_LAYERS,
  }
}

export const insetShadowRule: UtilityRule = (parsed, config: CssConfig) => {
  // Arbitrary form parses as its own utility: inset-shadow-[2px_2px_4px]
  if (parsed.utility === 'inset-shadow' && parsed.arbitrary && parsed.value) {
    // A lone colour in brackets is a colour, not a shadow definition.
    if (!hasParts(parsed.value)) {
      const color = utilityColor(parsed, config)
      if (color !== undefined)
        return { '--tc-inset-shadow-color': color }
    }
    return parsed.modified ? undefined : insetShadowLayer(arbitraryInsetShadow(parsed.value, '--tc-inset-shadow-color'))
  }

  if (parsed.utility !== 'inset' || !parsed.value?.startsWith('shadow-') || parsed.arbitrary)
    return undefined

  const token = parsed.value.slice('shadow-'.length)
  if (token === 'none')
    return insetShadowLayer(`inset ${SHADOW_NONE}`)

  const parts = splitColor(token)
  const geometry = parts && INSET_SHADOW_GEOMETRY[parts.name]
  if (geometry) {
    const tint = parts.opacity === undefined ? INSET_SHADOW_TINT : applyOpacity('#000', parts.opacity)
    return insetShadowLayer(`${geometry} var(--tc-inset-shadow-color, ${tint})`)
  }

  // Anything else has to be a colour, or it is not a utility at all. The
  // scale is only 2xs/xs/sm — `inset-shadow-md` is not a Tailwind class and
  // must generate nothing rather than fall through to a bogus shadow.
  return setAll(['--tc-inset-shadow-color'], resolveColorValue(token, config))
}

/**
 * An inset ring is a uniform inner outline drawn as a spread-only shadow.
 *
 * The default width is 1px, matching both Tailwind v4 and this engine's own
 * `ring`. The two were briefly out of step — `ring` carried the v3 3px
 * default until it was narrowed to match.
 */
function insetRingLayer(width: string): Record<string, string> {
  return {
    '--tc-inset-ring-shadow': `inset 0 0 0 ${width} var(--tc-inset-ring-color, currentcolor)`,
    'box-shadow': BOX_SHADOW_LAYERS,
  }
}

export const insetRingRule: UtilityRule = (parsed, config: CssConfig) => {
  // Arbitrary form parses as its own utility: inset-ring-[3px]
  if (parsed.utility === 'inset-ring' && parsed.arbitrary && parsed.value) {
    const color = utilityColor(parsed, config)
    if (color !== undefined)
      return { '--tc-inset-ring-color': color }
    return parsed.modified ? undefined : insetRingLayer(parsed.value)
  }

  if (parsed.utility !== 'inset' || !parsed.value || parsed.arbitrary)
    return undefined
  // Bare `inset-ring` is the 1px default.
  if (parsed.value === 'ring')
    return insetRingLayer('1px')
  if (!parsed.value.startsWith('ring-'))
    return undefined

  // Any bare number is a pixel width, not just the 0/1/2/4/8 scale —
  // `inset-ring-3` is a valid Tailwind class.
  const token = parsed.value.slice('ring-'.length)
  return isNumber(token) ? insetRingLayer(`${token}px`) : setAll(['--tc-inset-ring-color'], resolveColorValue(token, config))
}

export const shadowRules: UtilityRule[] = [
  insetShadowRule,
  insetRingRule,
]
