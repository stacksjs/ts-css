/**
 * Number / dimension compressors.
 *
 *  - `0.5px`  → `.5px`
 *  - `0px` / `0em` (etc.) → `0`, where a length may go without its unit
 *  - trailing zeros removed: `2.5000` → `2.5`
 *  - an exponent stays as it is
 */

// Length units only — angle/time/frequency/resolution units are NOT here:
// `0deg`, `0s`, `0Hz`, `0dpi` are NOT equivalent to `0` in CSS, and stripping
// the unit there breaks the value type. Modern viewport variants (`svh`,
// `lvh`, `dvh`, `svw`, `lvw`, `dvw`, `svi`, `svb`, …) and container-query
// units (`cqw`, `cqh`, `cqi`, `cqb`, `cqmin`, `cqmax`) are length units too.
const ZERO_UNITS = new Set([
  // absolute / classic
  'px', 'pt', 'pc', 'in', 'cm', 'mm', 'q',
  // font-relative
  'em', 'rem', 'ex', 'ch', 'cap', 'ic', 'lh', 'rlh',
  // viewport-relative
  'vw', 'vh', 'vi', 'vb', 'vmin', 'vmax',
  // small/large/dynamic viewport
  'svw', 'svh', 'svi', 'svb', 'svmin', 'svmax',
  'lvw', 'lvh', 'lvi', 'lvb', 'lvmin', 'lvmax',
  'dvw', 'dvh', 'dvi', 'dvb', 'dvmin', 'dvmax',
  // container-query units
  'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax',
])

const NUMBER = /^([+-]?)(\d*)(?:\.(\d*))?(e.*)?$/i

/**
 * The shortest way to write `value`. A leading `+` goes too, unless
 * `keepPlus` says it is what separates the number from the one before.
 */
export function compressNumber(value: string, keepPlus: boolean = false): string {
  const match = NUMBER.exec(value)
  if (!match)
    return value
  const [, sign, whole = '', fraction = '', exponent = ''] = match
  const integer = whole.replace(/^0+/, '')
  const decimals = fraction.replace(/0+$/, '')
  const plus = keepPlus && sign === '+' ? '+' : ''
  if (integer === '' && decimals === '')
    return `${plus}0`
  return `${sign === '-' ? '-' : plus}${integer}${decimals && `.${decimals}`}${exponent}`
}

export function isLengthUnit(unit: string): boolean {
  return ZERO_UNITS.has(unit.toLowerCase())
}

/**
 * Round a numeric string to `precision` decimal places. Returns the input
 * unchanged when it's not a finite number — calling sites should still
 * follow up with `compressNumber` to strip leading zeros etc.
 */
export function roundNumberString(value: string, precision: number): string {
  const n = Number.parseFloat(value)
  if (!Number.isFinite(n))
    return value
  // A number with few enough decimals is already as round as asked for.
  const decimals = /\.(\d+)/.exec(value)?.[1]?.length ?? 0
  const exponent = Number(/e([+-]?\d+)$/i.exec(value)?.[1] ?? 0)
  const p = Math.min(100, Math.max(0, precision))
  if (decimals - exponent <= p)
    return value
  return `${value.startsWith('+') ? '+' : ''}${n.toFixed(p)}`
}
