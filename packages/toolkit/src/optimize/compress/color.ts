/**
 * Color shorthand compressor.
 *  - `#aabbcc` → `#abc` when each pair is a doubled hex digit
 *  - `rgb(255, 0, 0)` → `red`
 *  - names and hex digits, whichever is shorter
 *
 * Lookup tables here are conservative — only the substitutions that
 * unambiguously shorten the bytes.
 */

const NAMED_TO_HEX: ReadonlyMap<string, string> = new Map([
  ['black', '#000'],
  ['fuchsia', '#f0f'],
  ['magenta', '#f0f'],
  ['white', '#fff'],
  ['yellow', '#ff0'],
])

const HEX_TO_SHORT_NAME: ReadonlyMap<string, string> = new Map([
  ['#000080', 'navy'],
  ['#008000', 'green'],
  ['#008080', 'teal'],
  ['#4b0082', 'indigo'],
  ['#800000', 'maroon'],
  ['#800080', 'purple'],
  ['#808000', 'olive'],
  ['#808080', 'gray'],
  ['#a0522d', 'sienna'],
  ['#a52a2a', 'brown'],
  ['#c0c0c0', 'silver'],
  ['#cd853f', 'peru'],
  ['#d2b48c', 'tan'],
  ['#da70d6', 'orchid'],
  ['#dda0dd', 'plum'],
  ['#ee82ee', 'violet'],
  ['#f00', 'red'],
  ['#f0e68c', 'khaki'],
  ['#f0ffff', 'azure'],
  ['#f5deb3', 'wheat'],
  ['#f5f5dc', 'beige'],
  ['#fa8072', 'salmon'],
  ['#faf0e6', 'linen'],
  ['#ff6347', 'tomato'],
  ['#ff7f50', 'coral'],
  ['#ffa500', 'orange'],
  ['#ffc0cb', 'pink'],
  ['#ffd700', 'gold'],
  ['#ffe4c4', 'bisque'],
  ['#fffafa', 'snow'],
  ['#fffff0', 'ivory'],
])

export function shortenHex(hex: string): string {
  if (!/^#(?:[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex))
    return hex
  let digits = hex.slice(1)
  if (digits.length > 4 && isDoubled(digits))
    digits = digits.replace(/(.)./g, '$1')
  // Opaque is what a color is without an alpha.
  if (digits.length === 4 && /f$/i.test(digits))
    digits = digits.slice(0, 3)
  else if (digits.length === 8 && /ff$/i.test(digits))
    digits = digits.slice(0, 6)
  return `#${digits}`
}

function isDoubled(digits: string): boolean {
  for (let i = 0; i < digits.length; i += 2) {
    if (digits[i]!.toLowerCase() !== digits[i + 1]!.toLowerCase())
      return false
  }
  return true
}

export function colorNameToHex(name: string): string | null {
  return NAMED_TO_HEX.get(name.toLowerCase()) ?? null
}

export function hexToShortName(hex: string): string | null {
  return HEX_TO_SHORT_NAME.get(hex.toLowerCase()) ?? null
}

function rgbToHex(channels: number[]): string {
  return shortenHex(`#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`)
}

const CHANNEL = String.raw`\s*([+-]?\d*\.?\d+%?)\s*`
const RGB_RE = new RegExp(`^rgba?\\((?:${CHANNEL},${CHANNEL},${CHANNEL}(?:,${CHANNEL})?|${CHANNEL}\\s${CHANNEL}\\s${CHANNEL}(?:/${CHANNEL})?)\\)$`, 'i')

/** Six (or three) hex digits for an opaque `rgb()` with plain channels. */
export function compressRgbToHex(value: string): string {
  const m = RGB_RE.exec(value.trim())
  if (!m)
    return value
  const [red, green, blue, alpha] = m[1] === undefined ? m.slice(5) : m.slice(1, 5)
  const channels = [red!, green!, blue!]
  // With commas, numbers and percentages do not mix.
  if (m[1] !== undefined && new Set(channels.map(channel => channel.endsWith('%'))).size > 1)
    return value
  // alpha != 1 — keep as rgba
  if (alpha !== undefined && Number.parseFloat(alpha) < (alpha.endsWith('%') ? 100 : 1))
    return value
  return rgbToHex(channels.map(parseChannel))
}

function parseChannel(s: string): number {
  const number = Number.parseFloat(s)
  return Math.max(0, Math.min(255, Math.round(s.endsWith('%') ? number * 255 / 100 : number)))
}
