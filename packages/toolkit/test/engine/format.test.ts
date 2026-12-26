import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { formatNumber, fractionToPercent, negate } from '../../src/engine/format'
import { CSSGenerator } from '../../src/engine/generator'

function css(className: string): string {
  const gen = new CSSGenerator(defaultConfig)
  gen.generate(className)
  return gen.toCSS(false)
}

describe('fractionToPercent', () => {
  it('caps precision at six decimals', () => {
    expect(fractionToPercent(1, 3)).toBe('33.333333%')
    expect(fractionToPercent(2, 3)).toBe('66.666667%')
    expect(fractionToPercent(1, 6)).toBe('16.666667%')
    expect(fractionToPercent(5, 6)).toBe('83.333333%')
  })

  it('keeps exact ratios free of trailing zeros', () => {
    expect(fractionToPercent(1, 2)).toBe('50%')
    expect(fractionToPercent(3, 4)).toBe('75%')
    expect(fractionToPercent(4, 5)).toBe('80%')
  })

  it('rejects denominators that would produce Infinity or NaN', () => {
    expect(fractionToPercent(1, 0)).toBeUndefined()
    expect(fractionToPercent(1, Number.NaN)).toBeUndefined()
  })
})

describe('formatNumber', () => {
  it('leaves integers alone', () => {
    expect(formatNumber(50)).toBe('50')
    expect(formatNumber(0)).toBe('0')
  })

  it('trims float noise', () => {
    expect(formatNumber(33.33333333333333)).toBe('33.333333')
    expect(formatNumber(1.5)).toBe('1.5')
  })
})

describe('generated fractions', () => {
  // The generator's fast-path size table and the rule fallback used to be two
  // independent sources of truth; the fast path carried raw float output like
  // '33.33333333333333%'.
  it('emits the same precision on the fast path and the rule path', () => {
    // w-1/3 hits the precomputed size table, w-1/12 falls through to the rule.
    expect(css('w-1/3')).toContain('width: 33.333333%;')
    expect(css('w-4/12')).toContain('width: 33.333333%;')
    expect(css('h-2/3')).toContain('height: 66.666667%;')
    expect(css('basis-1/3')).toContain('flex-basis: 33.333333%;')
    expect(css('inset-1/3')).toContain('top: 33.333333%;')
    expect(css('translate-x-1/3')).toContain('--tc-translate-x: 33.333333%;')
  })

  it('keeps whole percentages clean', () => {
    expect(css('w-1/2')).toContain('width: 50%;')
    expect(css('w-3/6')).toContain('width: 50%;')
  })
})

describe('cascade ranking', () => {
  function rank(...classNames: string[]): string {
    const gen = new CSSGenerator(defaultConfig)
    for (const className of classNames) gen.generate(className)
    return gen.toCSS(false)
  }

  // Shorthands must emit before their axis/side counterparts, whatever order
  // the author wrote them in, or `m-0 mx-auto` silently loses the auto margins.
  it('emits shorthands before axis utilities', () => {
    const out = rank('mx-auto', 'm-0')
    expect(out.indexOf('.m-0')).toBeLessThan(out.indexOf('.mx-auto'))
  })

  it('emits axis utilities before side utilities', () => {
    const out = rank('mt-4', 'mx-auto')
    expect(out.indexOf('.mx-auto')).toBeLessThan(out.indexOf('.mt-4'))
  })

  it('ranks important utilities by their class, not the marker', () => {
    const out = rank('!mx-auto', '!m-0')
    expect(out.indexOf('.\\!m-0')).toBeLessThan(out.indexOf('.\\!mx-auto'))
  })

  it('ranks through escaped variant prefixes', () => {
    const out = rank('md:hover:mx-auto', 'md:hover:m-0')
    expect(out.indexOf('m-0')).toBeLessThan(out.indexOf('mx-auto'))
  })

  it('ranks corner radii below side radii', () => {
    const out = rank('rounded-tl-lg', 'rounded-t-lg', 'rounded-lg')
    expect(out.indexOf('.rounded-lg')).toBeLessThan(out.indexOf('.rounded-t-lg'))
    expect(out.indexOf('.rounded-t-lg')).toBeLessThan(out.indexOf('.rounded-tl-lg'))
  })
})

describe('negative values', () => {
  it('turns the sign of numbers and multiplies anything else', () => {
    expect(negate('1rem')).toBe('-1rem')
    expect(negate('0')).toBe('0')
    expect(negate('-5px')).toBe('5px')
    expect(negate('+5px')).toBe('-5px')
    expect(negate('calc(100% - 1rem)')).toBe('calc(calc(100% - 1rem) * -1)')
    expect(negate('var(--x)')).toBe('calc(var(--x) * -1)')
  })

  // `-calc(...)` and `-var(...)` are invalid, so the browser drops them.
  it.each([
    ['-mt-[calc(1rem+2px)]', 'margin-top: calc(calc(1rem + 2px) * -1);'],
    ['-mx-[var(--gutter)]', 'margin-left: calc(var(--gutter) * -1);'],
    ['-top-[min(1rem,2vw)]', 'top: calc(min(1rem, 2vw) * -1);'],
    ['-translate-x-[calc(50%+1px)]', '--tc-translate-x: calc(calc(50% + 1px) * -1);'],
    ['-rotate-[var(--angle)]', '--tc-rotate: calc(var(--angle) * -1);'],
    ['-indent-[var(--x)]', 'text-indent: calc(var(--x) * -1);'],
    ['hover:-mt-[var(--x)]', 'margin-top: calc(var(--x) * -1);'],
  ])('%s multiplies what a function returns', (className, declaration) => {
    expect(css(className)).toContain(declaration)
  })

  it('negates a function from the theme', () => {
    const gen = new CSSGenerator({
      ...defaultConfig,
      theme: { ...defaultConfig.theme, spacing: { ...defaultConfig.theme.spacing, safe: 'env(safe-area-inset-top)' } },
    })
    for (const className of ['-mt-safe', '-top-safe', '-translate-y-safe', '-indent-safe', '-space-y-safe'])
      gen.generate(className)
    const sheet = gen.toCSS(false)
    expect(sheet.match(/calc\(env\(safe-area-inset-top\) \* -1\)/g)).toHaveLength(6)
    expect(sheet).not.toContain('-env(')
  })

  it('still has no negative padding', () => {
    for (const className of ['-p-4', '-p-[10px]', '-px-[var(--x)]'])
      expect(css(className)).toBe('')
  })
})
