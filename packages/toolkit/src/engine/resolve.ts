import type { CSSGenerator } from './generator'
import { parseClass } from './parser'

/**
 * Resolving utilities for a renderer that is not a browser.
 *
 * A native renderer cannot read a stylesheet, so it has historically carried
 * its own copy of the utility table -- stx's native compiler re-parses class
 * names against a hardcoded palette. Two implementations of the same semantics
 * drift: measured against each other, native dropped the line-height a
 * `text-*` utility sets, resolved `leading-*` and `tracking-*` against a fixed
 * 16px instead of the font size, carried Tailwind v3 colours where the web has
 * v4, and silently dropped `hover:`, `active:` and `focus:`.
 *
 * This lets such a renderer ask the engine instead, so there is one source of
 * semantics. It answers in CSS terms -- declarations, and the variants that
 * condition them -- and leaves mapping a CSS property onto a native one to the
 * renderer, which is the only part that is genuinely platform-specific. It
 * also resolves the two kinds of value a native renderer cannot interpret on
 * its own: lengths relative to a font size, and oklch colours.
 */

export interface ResolvedUtility {
  /**
   * The variants conditioning this rule, as written and outermost first:
   * `dark:active:bg-red-500` is `['dark', 'active']`. Given structured so a
   * renderer never has to parse them back out of a selector, and given AS
   * WRITTEN so a variant it has no equivalent for can be reported by name
   * rather than dropped.
   */
  variants: string[]
  /**
   * The declarations, as the stylesheet carries them less `!important`,
   * which is reported in `important` instead -- left in the value, it would
   * make `1rem !important` unreadable as a length.
   */
  properties: Record<string, string>
  /** The at-rules around the rule, for a responsive or feature variant, in one string. */
  mediaQuery?: string
  /** The same at-rules one by one, outermost first. All of them have to hold. */
  atRules?: string[]
  /** A descendant the rule targets rather than the element: `space-x-*`. */
  childSelector?: string
  /** Whether the class was written with `!`. */
  important: boolean
}

/**
 * Classes that exist to be referred to and emit nothing themselves: `group`
 * and `peer`, named or not, which a `group-*` or `peer-*` variant elsewhere
 * points at.
 */
const MARKER_CLASS = /^(?:group|peer)(?:\/[\w-]+)?$/

/**
 * Resolve one class into the rules it generates.
 *
 * An empty result means the engine does not know the class -- a typo, or a
 * utility it rejects. A renderer should report that rather than guess, which
 * is the same answer the browser gets: no rule.
 *
 * A class the engine knows but that sets nothing -- `group`, `peer/draft` --
 * resolves to a single entry with no properties instead, so it is not mistaken
 * for an unknown one and reported as a typo.
 */
export function resolveUtility(className: string, generator: CSSGenerator): ResolvedUtility[] {
  const rules = generator.rulesFor(className)
  const parsed = parseClass(className)
  if (rules.length === 0) {
    if (MARKER_CLASS.test(parsed.base))
      return [{ variants: [...parsed.variants], properties: {}, important: parsed.important }]
    return []
  }
  return rules.map(rule => ({
    variants: [...parsed.variants],
    properties: withoutImportant(rule.properties),
    ...(rule.mediaQuery ? { mediaQuery: rule.mediaQuery, atRules: rule.atRules } : {}),
    ...(rule.childSelector ? { childSelector: rule.childSelector } : {}),
    important: parsed.important,
  }))
}

function withoutImportant(properties: Record<string, string>): Record<string, string> {
  const plain: Record<string, string> = {}
  for (const [property, value] of Object.entries(properties))
    plain[property] = value.replace(/\s*!important\s*$/i, '')
  return plain
}

export interface LengthContext {
  /** The element's own font size, in points. `em` resolves against this. */
  fontSize?: number
  /** The root font size, in points. `rem` resolves against this. Defaults to 16. */
  rootFontSize?: number
}

const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em)?$/

/**
 * A CSS length in points, or undefined when it is not a plain length.
 *
 * `em` resolves against the element's own font size, which is what
 * `tracking-wide` (`0.025em`) means. Native had been resolving it against a
 * fixed 16, so any text that was not 16 points got the wrong spacing.
 *
 * Anything this cannot reduce to a number -- `calc()`, a percentage, a
 * variable -- is undefined, for the renderer to report.
 */
export function resolveLength(value: string, context: LengthContext = {}): number | undefined {
  const match = LENGTH.exec(value.trim())
  if (match === null)
    return undefined
  const amount = Number.parseFloat(match[1]!)
  const root = context.rootFontSize ?? 16
  switch (match[2]) {
    case 'rem':
      return amount * root
    case 'em':
      return amount * (context.fontSize ?? root)
    case 'px':
      return amount
    default:
      // A bare number is a length only when it is zero.
      return amount === 0 ? 0 : undefined
  }
}

/**
 * A `line-height` in points.
 *
 * Unlike other properties, a unitless line-height is a multiplier of the font
 * size: `leading-tight` is `1.25`, so `text-sm leading-tight` is 17.5 points.
 * Native had been multiplying by a fixed 16 and getting 20.
 */
export function resolveLineHeight(value: string, fontSize: number, rootFontSize = 16): number | undefined {
  const trimmed = value.trim()
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed))
    return Number.parseFloat(trimmed) * fontSize
  return resolveLength(trimmed, { fontSize, rootFontSize })
}

const ASPECT_RATIO = /^(\d+\.?\d*|\.\d+)(?:\s*\/\s*(\d+\.?\d*|\.\d+))?$/

/**
 * A CSS `aspect-ratio` as a positive width/height ratio, or undefined when it
 * is not a finite positive ratio (`auto`, zero, negative, `var()`, `calc()`).
 *
 * Covers `aspect-square` (`1 / 1`), `aspect-video` (`16 / 9`), and arbitrary
 * ratios (`4/3`, `1.5`) so native image and viewport frames match the web.
 */
export function resolveAspectRatio(value: string): number | undefined {
  const match = ASPECT_RATIO.exec(value.trim())
  if (match === null)
    return undefined
  const width = Number.parseFloat(match[1]!)
  const height = match[2] === undefined ? 1 : Number.parseFloat(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return undefined
  return width / height
}

export interface ResolvedColor {
  space: 'srgb' | 'display-p3'
  /** Channels from 0 to 1, already gamma-encoded for the space. */
  r: number
  g: number
  b: number
  alpha: number
}

type Vector = [number, number, number]

function multiply(m: readonly Vector[], v: Vector): Vector {
  return [
    m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2],
    m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2],
    m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2],
  ]
}

// CSS Color 4's conversions: OKLab to linear-light LMS, LMS to XYZ (D65), and
// XYZ to each target space. Both spaces share the sRGB transfer function.
const OKLAB_TO_LMS: readonly Vector[] = [
  [1, 0.3963377773761749, 0.2158037573099136],
  [1, -0.1055613458156586, -0.0638541728258133],
  [1, -0.0894841775298119, -1.2914855480194092],
]
const LMS_TO_XYZ: readonly Vector[] = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.1122868032803170, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
]
const XYZ_TO_LINEAR_SRGB: readonly Vector[] = [
  [12831 / 3959, -329 / 214, -1974 / 3959],
  [-851781 / 878810, 1648619 / 878810, 36519 / 878810],
  [705 / 12673, -2585 / 12673, 705 / 667],
]
const XYZ_TO_LINEAR_P3: readonly Vector[] = [
  [446124 / 178915, -333277 / 357830, -72051 / 178915],
  [-14852 / 17905, 63121 / 35810, 423 / 17905],
  [11844 / 330415, -50337 / 660830, 316169 / 330415],
]

// Linear Display P3 to XYZ (D65), for asking whether a P3 colour fits sRGB.
const LINEAR_P3_TO_XYZ: readonly Vector[] = [
  [608311 / 1250200, 189793 / 714400, 198249 / 1000160],
  [35783 / 156275, 247089 / 357200, 198249 / 2500400],
  [0, 32229 / 714400, 5220557 / 5000800],
]

function encode(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel))
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055
}

function parseAlpha(value: string | undefined): number {
  if (value === undefined)
    return 1
  return value.endsWith('%') ? Number.parseFloat(value) / 100 : Number.parseFloat(value)
}

/** `rgb(…)` / `rgba(…)`, either syntax; the arguments are read by `parseRgb`. */
const RGB = /^rgba?\((.*)\)$/i
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)%?$/

/** A channel or an alpha, `0-1`: a number against `scale`, or a percentage. */
function fraction(value: string, scale: number): number | undefined {
  if (!NUMBER.test(value))
    return undefined
  const amount = Number.parseFloat(value)
  return Math.min(1, Math.max(0, value.endsWith('%') ? amount / 100 : amount / scale))
}

/**
 * The arguments of `rgb()`/`rgba()` in either syntax: legacy commas
 * (`1, 2, 3, 0.5`) or the modern space-separated form with an optional
 * `/ alpha` (`1 2 3 / 50%`). Undefined unless there are exactly three numeric
 * channels -- so `rgb(1_2_3)`, whose underscores were never turned into
 * spaces, is reported rather than guessed at.
 */
function parseRgb(args: string): ResolvedColor | undefined {
  let channels: string[]
  let alpha: string | undefined
  if (args.includes(',')) {
    const parts = args.split(',').map(part => part.trim())
    if (parts.length !== 3 && parts.length !== 4)
      return undefined
    channels = parts.slice(0, 3)
    alpha = parts[3]
  }
  else {
    const [color = '', after] = args.split('/')
    channels = color.trim().split(/\s+/)
    alpha = after?.trim()
    if (channels.length !== 3 || alpha === '')
      return undefined
  }
  const [r, g, b] = channels.map(channel => fraction(channel, 255))
  const a = alpha === undefined ? 1 : fraction(alpha, 1)
  if (r === undefined || g === undefined || b === undefined || a === undefined)
    return undefined
  return { space: 'srgb', r, g, b, alpha: a }
}

const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?))?\s*\)$/i
const HEX = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i

export interface ColorOptions {
  /**
   * The space to put an oklch colour in. Display P3 by default, because the
   * palette was built in P3: 95 of the default 242 lie outside sRGB and none
   * outside P3, and a browser on a P3 display renders them unclamped.
   * Converting to sRGB would clamp two in five of them, reintroducing the
   * very mismatch with the browser this exists to remove. Pass `'srgb'` for a
   * renderer with no wide-gamut colour type.
   */
  space?: 'srgb' | 'display-p3'
  /**
   * Custom properties to resolve `var()` against, for ONE scheme: the light
   * values, or the dark ones. A role colour reaches the engine as
   * `var(--stx-fg, <light value>)` and its dark value lives with whoever set
   * the variable, so the caller supplies the map for the scheme it is drawing
   * -- merging in `generator.variables(mode)` for the engine's own tokens.
   * A variable not in the map falls back to the fallback written in the
   * `var()`, as the browser does when nothing set it.
   */
  variables?: Record<string, string>
}

/** How deep `var()` may nest before it is treated as a cycle. */
const MAX_VARIABLE_DEPTH = 8

/** Split `a, b(c, d), e` on its top-level commas. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const character = text[i]
    if (character === '(')
      depth++
    else if (character === ')')
      depth--
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(from, i))
      from = i + 1
    }
  }
  parts.push(text.slice(from))
  return parts.map(part => part.trim())
}

function resolveColorAt(value: string, options: ColorOptions, depth: number): ResolvedColor | undefined {
  const trimmed = value.trim()
  const space = options.space ?? 'display-p3'

  // var(--name) or var(--name, fallback): the scheme's own value first, then
  // the fallback, which is what the browser paints when nothing set it.
  if (/^var\(/i.test(trimmed) && trimmed.endsWith(')')) {
    if (depth >= MAX_VARIABLE_DEPTH)
      return undefined
    const [name, ...fallback] = splitTopLevel(trimmed.slice(4, -1))
    const set = name ? options.variables?.[name] : undefined
    if (set !== undefined) {
      const resolved = resolveColorAt(set, options, depth + 1)
      if (resolved !== undefined)
        return resolved
    }
    return fallback.length > 0 ? resolveColorAt(fallback.join(', '), options, depth + 1) : undefined
  }

  // color-mix(in <space>, <colour> N%, transparent): how the engine writes
  // opacity on a colour that is a variable (`bg-surface/50`), since the
  // variable's channels are not known when the sheet is built. Mixing with
  // transparent keeps the colour and scales its alpha. Any other color-mix is
  // not this form, and is left for the renderer to report.
  const mix = /^color-mix\(\s*in\s+[\w-]+\s*,(.*)\)$/i.exec(trimmed)
  if (mix !== null) {
    const [first, second] = splitTopLevel(mix[1]!)
    if (first === undefined || second?.toLowerCase() !== 'transparent')
      return undefined
    const weighted = /^(.*\S)\s+([\d.]+)%$/.exec(first)
    if (weighted === null)
      return undefined
    const color = resolveColorAt(weighted[1]!, options, depth + 1)
    if (color === undefined)
      return undefined
    return { ...color, alpha: color.alpha * Number.parseFloat(weighted[2]!) / 100 }
  }

  const hex = HEX.exec(trimmed)
  if (hex !== null) {
    let digits = hex[1]!
    if (digits.length <= 4)
      digits = [...digits].map(d => d + d).join('')
    const channel = (at: number) => Number.parseInt(digits.slice(at, at + 2), 16) / 255
    return { space: 'srgb', r: channel(0), g: channel(2), b: channel(4), alpha: digits.length === 8 ? channel(6) : 1 }
  }

  // rgb() is sRGB already, as hex is. The engine writes black and white with
  // opacity this way (`text-black/50` is `rgb(0 0 0 / 0.5)`), so without it a
  // renderer could not read two of its most common colours (#46).
  const rgb = RGB.exec(trimmed)
  if (rgb !== null)
    return parseRgb(rgb[1]!)

  const oklch = OKLCH.exec(trimmed)
  if (oklch !== null) {
    const lightness = Number.parseFloat(oklch[1]!) / (oklch[2] === '%' ? 100 : 1)
    const chroma = Number.parseFloat(oklch[3]!)
    const hue = Number.parseFloat(oklch[4]!) * Math.PI / 180
    const lab: Vector = [lightness, chroma * Math.cos(hue), chroma * Math.sin(hue)]
    const lms = multiply(OKLAB_TO_LMS, lab).map(c => c ** 3) as Vector
    const xyz = multiply(LMS_TO_XYZ, lms)
    const linear = multiply(space === 'srgb' ? XYZ_TO_LINEAR_SRGB : XYZ_TO_LINEAR_P3, xyz)
    return { space, r: encode(linear[0]), g: encode(linear[1]), b: encode(linear[2]), alpha: parseAlpha(oklch[5]) }
  }

  return undefined
}

/**
 * A colour as channels a native renderer can hand to its colour type.
 *
 * Hex stays sRGB; an oklch colour -- every palette colour in Tailwind v4 --
 * goes into `options.space`. `var()` resolves against `options.variables` and
 * then its own fallback, and the `color-mix(..., transparent)` form the engine
 * uses for opacity on a variable colour comes back with its alpha scaled.
 *
 * Undefined for anything else (`currentColor`, a named colour, an unset
 * variable with no fallback), which the renderer resolves or reports.
 */
export function resolveColor(value: string, options: ColorOptions = {}): ResolvedColor | undefined {
  return resolveColorAt(value, options, 0)
}

/** `#rrggbb`, or `#rrggbbaa` when not opaque. Meaningful for an sRGB colour. */
export function colorToHex(color: ResolvedColor): string {
  const byte = (channel: number) => Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, '0')
  const rgb = `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`
  return color.alpha < 1 ? `${rgb}${byte(color.alpha)}` : rgb
}

/** The sRGB transfer function, both ways, extended past 0-1 with its sign. */
function decode(channel: number): number {
  const magnitude = Math.abs(channel)
  return Math.sign(channel) * (magnitude <= 0.04045 ? magnitude / 12.92 : ((magnitude + 0.055) / 1.055) ** 2.4)
}
function encodeUnclamped(channel: number): number {
  const magnitude = Math.abs(channel)
  return Math.sign(channel) * (magnitude <= 0.0031308 ? 12.92 * magnitude : 1.055 * magnitude ** (1 / 2.4) - 0.055)
}

/**
 * Whether sRGB holds the colour, so its hex draws it as the browser does.
 *
 * An sRGB colour always does. A Display P3 one does when each sRGB channel
 * lands within rounding of the 8-bit range: then `colorToHex` of the same
 * value resolved with `space: 'srgb'` is the colour, not a clamp of it. A
 * renderer that can draw P3 needs the P3 value only for the colours that fail
 * this: 82 of the default palette's 242. (95 leave sRGB at all, but 13 pale
 * tints by less than half a step, which their hex already draws.) See #47.
 */
export function isInSrgbGamut(color: ResolvedColor): boolean {
  if (color.space === 'srgb')
    return true
  const linear = multiply(XYZ_TO_LINEAR_SRGB, multiply(LINEAR_P3_TO_XYZ, [decode(color.r), decode(color.g), decode(color.b)]))
  const slack = 0.5 / 255
  return linear.every(channel => encodeUnclamped(channel) >= -slack && encodeUnclamped(channel) <= 1 + slack)
}

/**
 * The colour as a CSS value a native renderer reads: `#rrggbb[aa]` for sRGB,
 * `color(display-p3 r g b[ / a])` for Display P3 (#47). Channels go to four
 * places, finer than an 8-bit step.
 */
export function colorToCSS(color: ResolvedColor): string {
  if (color.space === 'srgb')
    return colorToHex(color)
  const number = (channel: number) => String(Number(Math.min(1, Math.max(0, channel)).toFixed(4)))
  const channels = `${number(color.r)} ${number(color.g)} ${number(color.b)}`
  return color.alpha < 1 ? `color(display-p3 ${channels} / ${number(color.alpha)})` : `color(display-p3 ${channels})`
}
