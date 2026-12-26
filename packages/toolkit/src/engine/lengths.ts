import type { CssConfig, ParsedClass } from './types'
import { defaultConfig } from './config'
import { fractionToPercent, isNumber, negate, spacingStep } from './format'
import { own, table } from './table'

/** The lengths utilities are measured in. */

type Token = Pick<ParsedClass, 'value' | 'arbitrary'>
type SpacingConfig = { theme: Pick<CssConfig['theme'], 'spacing'> }

/**
 * A length: on the theme's spacing scale, written in brackets, or a multiple
 * of the scale's quarter-rem step (`p-4.5`). Any other word means nothing.
 */
export function spacingLength(parsed: Token, config: SpacingConfig, token: string = parsed.value ?? ''): string | undefined {
  return own(config.theme.spacing, token) ?? (parsed.arbitrary ? token || undefined : spacingStep(token))
}

/** `spacingLength` for a utility that can also go below zero. */
export function signedSpacing(parsed: Token, config: SpacingConfig, token: string = parsed.value ?? ''): string | undefined {
  if (parsed.arbitrary || !token.startsWith('-'))
    return spacingLength(parsed, config, token)
  const positive = spacingLength(parsed, config, token.slice(1))
  return positive === undefined ? undefined : negate(positive)
}

/** `spacingLength`, also accepting fractions (`1/2`) and the words in `names`. */
export function sizeLength(parsed: Token, config: SpacingConfig, names: Record<string, string>, token: string = parsed.value ?? ''): string | undefined {
  const fraction = /^(\d+)\/(\d+)$/.exec(token)
  if (fraction !== null)
    return fractionToPercent(Number(fraction[1]), Number(fraction[2]))
  return own(config.theme.spacing, token) ?? names[token] ?? (parsed.arbitrary ? token || undefined : spacingStep(token))
}

/** Pixels for a bare number (`border-3`), or whatever is in brackets. */
export function pixels(parsed: Token, token: string = parsed.value ?? ''): string | undefined {
  if (isNumber(token))
    return parsed.arbitrary && token !== '0' ? token : `${token}px`
  return parsed.arbitrary ? token || undefined : undefined
}

/** `pixels` for a utility that can also go below zero. */
export function signedPixels(parsed: Token, token: string = parsed.value ?? ''): string | undefined {
  if (parsed.arbitrary || !token.startsWith('-'))
    return pixels(parsed, token)
  const positive = pixels(parsed, token.slice(1))
  return positive === undefined ? undefined : negate(positive)
}

/** A length for use in math, where a plain `0` is a number. */
export function mathLength(length: string): string {
  return length === '0' ? '0px' : length
}

const CONTENT_SIZES = {
  full: '100%',
  auto: 'auto',
  min: 'min-content',
  max: 'max-content',
  fit: 'fit-content',
}

/** Each works in both directions: a square may be as wide as the screen is high. */
const VIEWPORT_SIZES = {
  svw: '100svw',
  lvw: '100lvw',
  dvw: '100dvw',
  svh: '100svh',
  lvh: '100lvh',
  dvh: '100dvh',
}

export const SQUARE_SIZES: Record<string, string> = table({ ...CONTENT_SIZES, ...VIEWPORT_SIZES })
export const WIDTH_SIZES: Record<string, string> = table({ ...SQUARE_SIZES, screen: '100vw' })
export const HEIGHT_SIZES: Record<string, string> = table({ ...SQUARE_SIZES, screen: '100vh', lh: '1lh' })

/** Set every one of `properties` to `value`, or nothing when there is no value. */
export function setAll(properties: readonly string[], value: string | undefined): Record<string, string> | undefined {
  if (value === undefined)
    return undefined
  const result: Record<string, string> = {}
  for (const property of properties)
    result[property] = value
  return result
}

/** `3xs` to `7xl`: the widths of the theme's containers. */
export function containerWidth(name: string, config: CssConfig): string | undefined {
  const containers = config.theme.containers ?? defaultConfig.theme.containers
  return own(containers, name)
}
