import type { CssConfig, ParsedClass } from './types'
import { isSelfContained } from './arbitrary'
import { colorModifierSlashIndex } from './color-modifier'
import { table } from './table'

/** What an opacity modifier asks for: a fraction, or an expression only the browser can work out. */
export type Opacity = number | string

const COLOR_KEYWORDS: Record<string, string> = table({
  current: 'currentColor',
  transparent: 'transparent',
  inherit: 'inherit',
})

const HEX_COLOR = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i
const COLOR_FUNCTION = /^(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|color-mix|light-dark)\(/i

/** `#abc`, `rgb(...)`, `color-mix(...)` and the like. */
export function isColorLiteral(text: string): boolean {
  return HEX_COLOR.test(text) || COLOR_FUNCTION.test(text)
}

/**
 * Read an opacity modifier. `50` is a percentage; `[0.5]`, or `0.5` once the
 * brackets are gone, is a fraction. Undefined when it is out of range or not a
 * number, in which case the class means nothing.
 */
export function parseOpacity(text: string, arbitrary = false): Opacity | undefined {
  if (text.startsWith('[') && text.endsWith(']'))
    return parseOpacity(text.slice(1, -1), true)
  if (/^\(--[\w-]+\)$/.test(text))
    return `var${text}`
  if (arbitrary && /^(?:var|calc)\(.+\)$/.test(text) && isSelfContained(text) && !/[{};]/.test(text))
    return text

  const match = /^(\d+(?:\.\d+)?|\.\d+)(%?)$/.exec(text)
  if (match === null || (match[2] === '%' && !arbitrary))
    return undefined
  const number = Number(match[1])
  if (arbitrary && match[2] === '')
    return number <= 1 ? number : undefined
  return number <= 100 ? Number((number / 100).toFixed(6)) : undefined
}

export interface ColorParts {
  name: string
  opacity?: Opacity
}

/** Separate a color from its opacity modifier; undefined when the modifier is invalid. */
export function splitColor(value: string, modifierArbitrary = false): ColorParts | undefined {
  const slash = colorModifierSlashIndex(value)
  if (slash === -1)
    return { name: value }
  const opacity = parseOpacity(value.slice(slash + 1), modifierArbitrary)
  return opacity === undefined ? undefined : { name: value.slice(0, slash), opacity }
}

/** Red, green and blue of `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`. */
function hexChannels(color: string): [number, number, number] | undefined {
  if (!HEX_COLOR.test(color))
    return undefined
  const digits = color.length < 6 ? color.replace(/[\da-f]/gi, '$&$&') : color
  return [1, 3, 5].map(at => Number.parseInt(digits.slice(at, at + 2), 16)) as [number, number, number]
}

/**
 * Give a color an opacity. The channels are kept where they can take an alpha;
 * any other color, such as a variable, is mixed with transparency.
 */
export function applyOpacity(color: string, opacity: Opacity): string {
  if (color === 'inherit' || color === 'transparent')
    return color
  if (typeof opacity === 'string')
    return `color-mix(in srgb, ${color} ${opacity}, transparent)`

  // The modifier replaces the alpha a color has.
  const hex = hexChannels(color)
  if (hex)
    return `rgb(${hex.join(' ')} / ${opacity})`
  // Commas are the older notation, which has no slash.
  const channels = /^(rgb|hsl|hwb|oklch|oklab|lch|lab)\(\s*([^(),/]+?)\s*(?:\/[^(),/]+)?\)$/i.exec(color)
  if (channels)
    return `${channels[1]}(${channels[2].replace(/\s+/g, ' ')} / ${opacity})`
  return `color-mix(in srgb, ${color} ${Number((opacity * 100).toFixed(2))}%, transparent)`
}

/**
 * A theme colour as a utility writes it: the value itself, or, for a palette
 * in `colorVariables`, a variable named after the colour that falls back to it.
 */
export function themeColorValue(key: string, value: string, palette: string, variables: readonly string[] | undefined): string {
  return variables?.includes(palette) ? `var(--color-${key}, ${value})` : value
}

type Palette = Record<string, string | Record<string, string>>

/**
 * Every theme color by the name a utility gives it (`blue-500`), built once
 * per palette. A `DEFAULT` shade goes by the bare name of its color.
 */
function flattenColors(colors: Palette, variables: readonly string[] | undefined): Map<string, string> {
  const flat = new Map<string, string>()
  for (const [palette, value] of Object.entries(colors)) {
    if (typeof value === 'string') {
      flat.set(palette, themeColorValue(palette, value, palette, variables))
      continue
    }
    for (const [shade, color] of Object.entries(value ?? {})) {
      if (typeof color !== 'string')
        continue
      const name = shade === 'DEFAULT' ? palette : `${palette}-${shade}`
      flat.set(name, themeColorValue(name, color, palette, variables))
    }
  }
  return flat
}

const flatColors = new WeakMap<object, { variables: readonly string[] | undefined, colors: Map<string, string> }>()

type ColorConfig = Pick<CssConfig, 'colorVariables'> & { theme: { colors: CssConfig['theme']['colors'] } }

/** A theme color by the name a utility gives it. */
export function themeColor(config: ColorConfig, name: string): string | undefined {
  let entry = flatColors.get(config.theme.colors)
  if (entry === undefined || entry.variables !== config.colorVariables) {
    entry = { variables: config.colorVariables, colors: flattenColors(config.theme.colors as Palette, config.colorVariables) }
    flatColors.set(config.theme.colors, entry)
  }
  return entry.colors.get(name)
}

/**
 * Any color a utility accepts: a theme color, a keyword or a literal, with an
 * optional opacity modifier (`/50`, `/[0.04]`, `/(--x)`).
 */
export function resolveColorValue(value: string, config: ColorConfig, modifierArbitrary = false): string | undefined {
  const parts = splitColor(value, modifierArbitrary)
  if (parts === undefined)
    return undefined
  const { name, opacity } = parts
  const color = themeColor(config, name) ?? COLOR_KEYWORDS[name] ?? (isColorLiteral(name) || name.startsWith('var(') ? name : undefined)
  return color === undefined || opacity === undefined ? color : applyOpacity(color, opacity)
}

/** Words that are sizes; any other word can only be a color. */
const SIZE_KEYWORDS: ReadonlySet<string> = new Set([
  'auto', 'thin', 'medium', 'thick', 'from-font', 'xx-small', 'x-small', 'small', 'large', 'x-large', 'xx-large',
  'xxx-large', 'smaller', 'larger', 'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'none', 'normal', 'hidden',
])

const MEASURE_HINTS: ReadonlySet<string> = new Set(['length', 'percentage', 'number', 'line-width', 'size', 'absolute-size', 'relative-size'])

/**
 * What an arbitrary value is, for utilities that take a color as well as a
 * size. Nothing is known of a variable unless there is a hint.
 */
export function valueKind(parsed: Pick<ParsedClass, 'typeHint'>, text: string): 'color' | 'measure' | 'unknown' {
  if (parsed.typeHint) {
    if (parsed.typeHint === 'color')
      return 'color'
    return MEASURE_HINTS.has(parsed.typeHint) ? 'measure' : 'unknown'
  }
  if (isColorLiteral(text))
    return 'color'
  if (/^(?:[+-]?\.?\d|(?:calc|min|max|clamp)\()/i.test(text) || SIZE_KEYWORDS.has(text.toLowerCase()))
    return 'measure'
  return /^[a-z]+$/i.test(text) ? 'color' : 'unknown'
}

/** The color a utility's value names, in brackets or not. */
export function utilityColor(parsed: ParsedClass, config: ColorConfig, value: string | undefined = parsed.value): string | undefined {
  if (value === undefined || (parsed.typeHint && parsed.typeHint !== 'color'))
    return undefined
  const resolved = resolveColorValue(value, config, parsed.modifierArbitrary)
  if (resolved !== undefined || !parsed.arbitrary)
    return resolved
  // A name only CSS knows (`accent-[rebeccapurple]`), or whatever a hint says is a color.
  const parts = splitColor(value, parsed.modifierArbitrary)
  if (parts === undefined || valueKind(parsed, parts.name) !== 'color')
    return undefined
  return parts.opacity === undefined ? parts.name : applyOpacity(parts.name, parts.opacity)
}
