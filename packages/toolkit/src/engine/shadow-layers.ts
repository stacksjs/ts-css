import { splitTopLevel } from './arbitrary'

/**
 * The shared `box-shadow` layer stack.
 *
 * Every shadow-ish utility — `shadow-*`, `ring-*`, `inset-shadow-*`,
 * `inset-ring-*` — writes one custom property and then re-declares the whole
 * stack, because any one of them may be the only such utility on the element.
 * That only composes if all of them agree on the layer list, which is why it
 * lives here instead of being spelled out at each site. It used to be
 * repeated verbatim in fourteen places across four files.
 *
 * The order is Tailwind's and it is visual, not arbitrary: inner shadows
 * paint on top of the outer ones, so the inset layers come first.
 *
 * Every layer carries a transparent fallback. No preflight defines these
 * variables, and a `var()` with no fallback that resolves to nothing
 * invalidates the ENTIRE box-shadow at computed-value time — so a lone
 * `shadow-md` would lose its shadow completely rather than just skipping the
 * ring layers.
 */

/** A shadow that paints nothing. Tailwind's `0 0 #0000`. */
export const SHADOW_NONE = '0 0 #0000'

const LAYERS = [
  'inset-shadow',
  'inset-ring-shadow',
  'ring-offset-shadow',
  'ring-shadow',
  'shadow',
]

export const BOX_SHADOW_LAYERS: string = LAYERS
  .map(layer => `var(--tc-${layer}, ${SHADOW_NONE})`)
  .join(', ')

/** Whether `text` has several parts, as a shadow does and `rgb(1 2 3)` does not. */
export function hasParts(text: string): boolean {
  return splitTopLevel(text.trim(), ' ').length > 1
}

const COLOR = /^(?:#|(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color|color-mix|light-dark)\()/i
/** What a shadow has besides a color: `inset`, and lengths. */
const GEOMETRY = /^(?:inset$|[-+.\d]|(?:calc|min|max|clamp|round)\()/i

/**
 * `shadow` with each of its colors passed through `recolor`. A name or a
 * variable is a color when nothing else in the shadow is.
 */
export function recolorShadow(shadow: string, recolor: (color: string) => string): string {
  return splitTopLevel(shadow, ',').map((layer) => {
    const parts = splitTopLevel(layer.trim(), ' ')
    if (parts.length < 2)
      return layer
    const literal = parts.findIndex(part => COLOR.test(part))
    const color = literal === -1 ? parts.findLastIndex(part => part !== '' && !GEOMETRY.test(part)) : literal
    if (color === -1)
      parts.push(recolor('currentcolor'))
    else
      parts[color] = recolor(parts[color]!)
    return /^\s*/.exec(layer)![0] + parts.join(' ')
  }).join(',')
}
