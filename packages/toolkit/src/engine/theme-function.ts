import type { CssConfig, Theme } from './types'
import { Tokenizer, TokenType } from '../parse'
import { applyOpacity, parseOpacity, themeColor } from './color'

/** The keys of `spacing[2.5]` or `colors.red.500`, not yet knowing which dots belong to one. */
function pathSegments(path: string): string[] {
  return path.replace(/\[\s*(["']?)([^\]]*?)\1\s*\]/g, '.$2').split('.').map(segment => segment.trim())
}

function valueText(value: unknown): string | undefined {
  if (typeof value === 'string')
    return value
  if (typeof value === 'number')
    return String(value)
  if (Array.isArray(value)) {
    // A font stack is a list; a font size is its size and what goes with it.
    return value.every(item => typeof item === 'string') ? value.join(', ') : valueText(value[0])
  }
  if (typeof value === 'object' && value !== null && Object.hasOwn(value, 'DEFAULT'))
    return valueText((value as { DEFAULT: unknown }).DEFAULT)
  return undefined
}

/** Follow `segments` down from `value`. A key such as `2.5` spans two of them. */
function follow(value: unknown, segments: string[]): string | undefined {
  if (segments.length === 0)
    return valueText(value)
  if (typeof value !== 'object' || value === null)
    return undefined
  for (let count = 1; count <= segments.length; count++) {
    const key = segments.slice(0, count).join('.')
    const found = Object.hasOwn(value, key) ? follow((value as Record<string, unknown>)[key], segments.slice(count)) : undefined
    if (found !== undefined)
      return found
  }
  return undefined
}

/** The theme value at `path`: `spacing.4`, `colors.red.500 / 50%`. */
export function lookupTheme(theme: Theme, path: string, colorVariables?: CssConfig['colorVariables']): string | undefined {
  const [name, opacityText] = path.split(/\s*\/\s*/, 2)
  const segments = pathSegments(name)
  const color = segments[0] === 'colors' ? themeColor({ theme, colorVariables }, segments.slice(1).join('-')) : undefined
  const value = color ?? follow(theme, segments)
  if (value === undefined || opacityText === undefined)
    return value ?? follow(theme, pathSegments(path))
  const opacity = parseOpacity(opacityText, true)
  // `spacing.1/2` is a key rather than a color.
  return color === undefined || opacity === undefined ? follow(theme, pathSegments(path)) : applyOpacity(color, opacity)
}

/**
 * Replace the `theme()` calls in `css`. One for something that is not in the
 * theme becomes its fallback, `theme(spacing.18, 4.5rem)`; without one it
 * stays as it is and is listed in `unknown`.
 */
export function resolveThemeCalls(css: string, theme: Theme, colorVariables?: CssConfig['colorVariables']): { css: string, unknown: string[] } {
  const unknown: string[] = []
  // Most of what comes through here has none, and reading it all to find out is slow.
  if (!/theme\(/i.test(css))
    return { css, unknown }

  const { tokens } = new Tokenizer(css)
  let resolved = ''
  let copied = 0
  for (let i = 0; i < tokens.length; i++) {
    const { type, start, end } = tokens[i]
    if (type !== TokenType.Function || css.slice(start, end).toLowerCase() !== 'theme(')
      continue
    let depth = 1
    let comma = -1
    let close = i + 1
    for (; close < tokens.length; close++) {
      const inner = tokens[close].type
      if (inner === TokenType.Function || inner === TokenType.LeftParenthesis)
        depth++
      else if (inner === TokenType.RightParenthesis && --depth === 0)
        break
      else if (inner === TokenType.Comma && depth === 1 && comma === -1)
        comma = tokens[close].start
    }
    if (close === tokens.length)
      break
    const inner = tokens[close]
    i = close

    const path = css.slice(end, comma === -1 ? inner.start : comma).trim().replace(/^(["'])(.*)\1$/s, '$2').trim()
    let value = lookupTheme(theme, path, colorVariables)
    if (value === undefined && comma !== -1) {
      const fallback = resolveThemeCalls(css.slice(comma + 1, inner.start).trim(), theme, colorVariables)
      unknown.push(...fallback.unknown)
      value = fallback.css
    }
    if (value === undefined) {
      unknown.push(path)
      continue
    }
    resolved += css.slice(copied, start) + value
    copied = inner.end
  }
  return { css: resolved + css.slice(copied), unknown }
}
