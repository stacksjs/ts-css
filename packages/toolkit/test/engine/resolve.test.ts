/**
 * Resolving utilities for a renderer that is not a browser.
 *
 * stx's native compiler carried its own copy of the utility table, and the
 * two drifted. Measured against each other, native dropped the line-height a
 * `text-*` utility sets, resolved `leading-*` and `tracking-*` against a fixed
 * 16px rather than the font size, carried Tailwind v3 colours where the web has
 * v4, and dropped `hover:`, `active:` and `focus:` without a word. These are
 * what a native renderer needs to ask the engine instead (stacksjs/ts-css#38).
 */
import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'
import { colorToCSS, colorToHex, isInSrgbGamut, resolveAspectRatio, resolveColor, resolveLength, resolveLineHeight, resolveUtility } from '../../src/engine/resolve'

const gen = () => new CSSGenerator(defaultConfig)

describe('resolveUtility', () => {
  /** Structured, so a renderer never parses a selector back apart. */
  it('should give the variants as written, outermost first', () => {
    const [rule] = resolveUtility('dark:active:bg-red-500', gen())
    expect(rule?.variants).toEqual(['dark', 'active'])
    expect(rule?.properties).toEqual({ 'background-color': 'oklch(63.7% 0.237 25.331)' })
  })

  /** The line-height native was dropping is right there in the answer. */
  it('should carry every declaration a utility sets', () => {
    const [rule] = resolveUtility('text-sm', gen())
    expect(rule?.properties).toEqual({ 'font-size': '0.875rem', 'line-height': '1.25rem' })
  })

  it('should carry the media query of a responsive variant', () => {
    const [rule] = resolveUtility('md:p-4', gen())
    expect(rule?.variants).toEqual(['md'])
    expect(rule?.mediaQuery).toBe('@media (min-width: 768px)')
  })

  it('should carry the child selector of a utility aimed at children', () => {
    const [rule] = resolveUtility('space-x-2', gen())
    expect(rule?.childSelector).toBeDefined()
  })

  /** Left in the value, `!important` would make `1rem` unreadable as a length. */
  it('should report importance as a flag, not in the value', () => {
    const [rule] = resolveUtility('!p-4', gen())
    expect(rule?.important).toBe(true)
    expect(rule?.properties).toEqual({ padding: '1rem' })
  })

  /** The same answer the browser gets: no rule, for the renderer to report. */
  it('should resolve a class the engine rejects to nothing', () => {
    expect(resolveUtility('bogus-thing', gen())).toEqual([])
  })

  /**
   * A variant a renderer has no equivalent for still comes back, by name, so
   * it can be reported -- dropping it is what native was doing.
   */
  /**
   * Known, but sets nothing: answered with an entry with no properties, so a
   * renderer does not report `group` as a typo the way it would `bogus-thing`.
   */
  it('should tell a marker class from an unknown one', () => {
    for (const marker of ['group', 'peer', 'group/item', 'peer/draft']) {
      const resolved = resolveUtility(marker, gen())
      expect(resolved).toHaveLength(1)
      expect(resolved[0]?.properties).toEqual({})
    }
    expect(resolveUtility('md:group', gen())[0]?.variants).toEqual(['md'])
    expect(resolveUtility('groupy', gen())).toEqual([])
  })

  it('should return a group variant for the renderer to judge', () => {
    const [rule] = resolveUtility('group-hover/section:opacity-100', gen())
    expect(rule?.variants).toEqual(['group-hover/section'])
  })
})

describe('resolveLength', () => {
  it('should resolve rem against the root font size', () => {
    expect(resolveLength('1.25rem')).toBe(20)
    expect(resolveLength('1rem', { rootFontSize: 18 })).toBe(18)
  })

  /** `tracking-wide` at 14pt; native used a fixed 16 and got 0.4. */
  it('should resolve em against the element font size', () => {
    expect(resolveLength('0.025em', { fontSize: 14 })).toBeCloseTo(0.35)
  })

  it('should take px as points and a bare zero as zero', () => {
    expect(resolveLength('12px')).toBe(12)
    expect(resolveLength('0')).toBe(0)
  })

  it('should not reduce what it cannot resolve', () => {
    expect(resolveLength('calc(1rem + 2px)')).toBeUndefined()
    expect(resolveLength('50%')).toBeUndefined()
    expect(resolveLength('var(--gap)')).toBeUndefined()
    expect(resolveLength('3')).toBeUndefined()
  })
})

describe('resolveLineHeight', () => {
  /** `text-sm leading-tight`: native multiplied by a fixed 16 and got 20. */
  it('should multiply a unitless value by the font size', () => {
    expect(resolveLineHeight('1.25', 14)).toBeCloseTo(17.5)
  })

  it('should resolve a length as a length', () => {
    expect(resolveLineHeight('1.25rem', 14)).toBe(20)
    expect(resolveLineHeight('24px', 14)).toBe(24)
  })
})

describe('resolveColor', () => {
  /**
   * Tailwind publishes an sRGB hex fallback for each v4 colour, which makes an
   * independent check of the whole oklch conversion.
   */
  it('should match Tailwind\'s published sRGB fallbacks', () => {
    expect(colorToHex(resolveColor('oklch(63.7% 0.237 25.331)', { space: 'srgb' })!)).toBe('#fb2c36')
    expect(colorToHex(resolveColor('oklch(62.3% 0.214 259.815)', { space: 'srgb' })!)).toBe('#2b7fff')
    expect(colorToHex(resolveColor('oklch(92.9% 0.013 255.508)', { space: 'srgb' })!)).toBe('#e2e8f0')
  })

  /** The v4 palette was built in P3: two in five colours fall outside sRGB. */
  it('should default an oklch colour to Display P3', () => {
    const color = resolveColor('oklch(63.7% 0.237 25.331)')!
    expect(color.space).toBe('display-p3')
    for (const channel of [color.r, color.g, color.b]) {
      expect(channel).toBeGreaterThanOrEqual(0)
      expect(channel).toBeLessThanOrEqual(1)
    }
  })

  it('should keep every default palette colour inside P3', () => {
    let checked = 0
    for (const shades of Object.values(defaultConfig.theme.colors)) {
      if (typeof shades !== 'object')
        continue
      for (const value of Object.values(shades)) {
        const color = resolveColor(String(value))
        if (!color)
          continue
        checked++
        expect(Math.min(color.r, color.g, color.b)).toBeGreaterThanOrEqual(0)
        expect(Math.max(color.r, color.g, color.b)).toBeLessThanOrEqual(1)
      }
    }
    expect(checked).toBeGreaterThan(200)
  })

  it('should map white to white in either space', () => {
    for (const space of ['srgb', 'display-p3'] as const) {
      const white = resolveColor('oklch(100% 0 0)', { space })!
      expect(white.r).toBeCloseTo(1)
      expect(white.g).toBeCloseTo(1)
      expect(white.b).toBeCloseTo(1)
    }
  })

  it('should read alpha as a fraction or a percentage', () => {
    expect(resolveColor('oklch(50% 0.1 120 / 50%)')!.alpha).toBe(0.5)
    expect(resolveColor('oklch(50% 0.1 120 / 0.25)')!.alpha).toBe(0.25)
  })

  it('should leave hex in sRGB, short and long forms alike', () => {
    expect(resolveColor('#fff')).toEqual({ space: 'srgb', r: 1, g: 1, b: 1, alpha: 1 })
    expect(colorToHex(resolveColor('#eeeeee')!)).toBe('#eeeeee')
    expect(colorToHex(resolveColor('#00000080')!)).toBe('#00000080')
  })

  it('should not resolve what is not a literal colour', () => {
    expect(resolveColor('currentColor')).toBeUndefined()
    expect(resolveColor('var(--brand)')).toBeUndefined()
    expect(resolveColor('red')).toBeUndefined()
  })
})

/**
 * A role colour reaches the engine as `var(--stx-fg, <light value>)`; its dark
 * value lives with whoever set the variable. So the caller hands over the
 * variables for the scheme it is drawing, and the engine adds its own.
 */
describe('resolveColor with variables', () => {
  const light = { '--stx-fg': '#171717' }
  const dark = { '--stx-fg': '#f5f5f5' }

  it('should read a variable from the map for the scheme', () => {
    expect(colorToHex(resolveColor('var(--stx-fg, #171717)', { variables: dark })!)).toBe('#f5f5f5')
    expect(colorToHex(resolveColor('var(--stx-fg, #171717)', { variables: light })!)).toBe('#171717')
  })

  /** What the browser paints when nothing set the variable. */
  it('should fall back to the fallback when the map does not set it', () => {
    expect(colorToHex(resolveColor('var(--stx-fg, #171717)')!)).toBe('#171717')
    expect(colorToHex(resolveColor('var(--color-slate-900, oklch(20.8% 0.042 265.755))', { space: 'srgb' })!)).toBe('#0f172b')
  })

  it('should follow a variable that names another', () => {
    const variables = { '--a': 'var(--b)', '--b': '#123456' }
    expect(colorToHex(resolveColor('var(--a)', { variables })!)).toBe('#123456')
  })

  it('should give up on a cycle rather than loop', () => {
    expect(resolveColor('var(--a)', { variables: { '--a': 'var(--a)' } })).toBeUndefined()
  })

  it('should leave an unset variable with no fallback unresolved', () => {
    expect(resolveColor('var(--nothing)')).toBeUndefined()
  })

  /** How the engine writes opacity on a variable colour: `bg-surface/50`. */
  it('should scale alpha through the color-mix opacity form', () => {
    const color = resolveColor('color-mix(in srgb, var(--stx-fg, #171717) 50%, transparent)', { variables: dark })!
    expect(colorToHex(color)).toBe('#f5f5f580')
  })

  it('should not pretend to resolve any other color-mix', () => {
    expect(resolveColor('color-mix(in srgb, #fff 50%, #000)')).toBeUndefined()
  })

  it('should resolve the engine\'s own mode tokens per mode', () => {
    const gen = new CSSGenerator({
      ...defaultConfig,
      theme: {
        ...defaultConfig.theme,
        modes: { dark: 'html.dark' },
        extend: { colors: { panel: { light: '#ffffff', dark: '#18181b' } } },
      },
    } as typeof defaultConfig)
    expect(gen.variables()).toEqual({ '--color-panel': '#ffffff' })
    expect(gen.variables('dark')).toEqual({ '--color-panel': '#18181b' })

    const [rule] = resolveUtility('bg-panel', gen)
    const value = rule!.properties['background-color']!
    expect(colorToHex(resolveColor(value, { variables: gen.variables('dark') })!)).toBe('#18181b')
    expect(colorToHex(resolveColor(value, { variables: gen.variables() })!)).toBe('#ffffff')
  })
})

/**
 * `rgb()` and `rgba()` (stacksjs/ts-css#46). The engine writes black and white
 * with opacity this way, so a renderer that could not read it could not
 * resolve two of the engine's own most common colours.
 */
describe('resolveColor with rgb()', () => {
  const gen = () => new CSSGenerator(defaultConfig)
  const viaEngine = (className: string) => {
    const value = String(Object.values(resolveUtility(className, gen())[0]!.properties)[0])
    return colorToHex(resolveColor(value)!)
  }

  it('should read the engine\'s own black and white with opacity', () => {
    expect(viaEngine('text-black/50')).toBe('#00000080')
    expect(viaEngine('bg-white/10')).toBe('#ffffff1a')
  })

  it('should read an arbitrary rgb() value', () => {
    expect(viaEngine('bg-[rgb(1_2_3)]')).toBe('#010203')
    expect(viaEngine('bg-[rgba(1,2,3,0.5)]')).toBe('#01020380')
  })

  it('should read the legacy comma syntax', () => {
    expect(colorToHex(resolveColor('rgb(1, 2, 3)')!)).toBe('#010203')
    expect(resolveColor('rgba(10, 20, 30, 0.25)')!.alpha).toBe(0.25)
  })

  it('should read the modern space syntax with an optional alpha', () => {
    expect(colorToHex(resolveColor('rgb(1 2 3)')!)).toBe('#010203')
    expect(resolveColor('rgb(1 2 3 / 50%)')!.alpha).toBe(0.5)
  })

  it('should read percentage channels', () => {
    expect(colorToHex(resolveColor('rgb(100% 0% 0%)')!)).toBe('#ff0000')
  })

  /** rgb() is already sRGB, like hex: no conversion, whatever space was asked for. */
  it('should leave rgb() in sRGB', () => {
    expect(resolveColor('rgb(1 2 3)', { space: 'display-p3' })!.space).toBe('srgb')
  })

  it('should read rgb() through the color-mix opacity form', () => {
    expect(colorToHex(resolveColor('color-mix(in srgb, rgb(0 0 0) 50%, transparent)')!)).toBe('#00000080')
  })

  /** Reported rather than guessed: a renderer must not draw a colour it misread. */
  it('should not resolve a malformed rgb()', () => {
    for (const value of ['rgb(1_2_3)', 'rgb(1, 2)', 'rgb(a b c)', 'rgb(1 2 3 /)', 'rgb()'])
      expect(resolveColor(value)).toBeUndefined()
  })
})

/**
 * Display P3 output (stacksjs/ts-css#47). A host that draws P3 needs the P3
 * value written out, and needs to know which colours sRGB already holds, so it
 * ships P3 only where the hex would clamp.
 */
describe('colorToCSS and isInSrgbGamut', () => {
  const palette = () => {
    const colors = defaultConfig.theme.colors as Record<string, unknown>
    return Object.values(colors).flatMap(shades => typeof shades === 'object' && shades !== null ? Object.values(shades as Record<string, string>) : [])
  }

  it('should write a P3 colour as color(display-p3), to four places', () => {
    expect(colorToCSS(resolveColor('oklch(62.3% 0.214 259.815)')!)).toBe('color(display-p3 0.2664 0.4912 0.9886)')
    expect(colorToCSS(resolveColor('oklch(0% 0 0)')!)).toBe('color(display-p3 0 0 0)')
  })

  it('should write the alpha after a slash only when not opaque', () => {
    expect(colorToCSS(resolveColor('color-mix(in oklab, oklch(62.3% 0.214 259.815) 50%, transparent)')!)).toBe('color(display-p3 0.2664 0.4912 0.9886 / 0.5)')
  })

  it('should write an sRGB colour as hex', () => {
    expect(colorToCSS(resolveColor('#ff000080')!)).toBe('#ff000080')
    expect(colorToCSS(resolveColor('oklch(62.3% 0.214 259.815)', { space: 'srgb' })!)).toBe('#2b7fff')
  })

  it('should tell a colour sRGB clamps from one it holds', () => {
    // blue-500 leaves sRGB; red-500 and slate-500 do not.
    expect(isInSrgbGamut(resolveColor('oklch(62.3% 0.214 259.815)')!)).toBe(false)
    expect(isInSrgbGamut(resolveColor('oklch(63.7% 0.237 25.331)')!)).toBe(true)
    expect(isInSrgbGamut(resolveColor('oklch(55.4% 0.046 257.417)')!)).toBe(true)
    expect(isInSrgbGamut(resolveColor('#ff0000')!)).toBe(true)
  })

  /** Pale tints past the edge by less than half an 8-bit step draw exactly as hex. */
  it('should count a colour within rounding of sRGB as in it', () => {
    // orange-50: its brightest channel lands at 1.0009, which rounds to ff.
    expect(isInSrgbGamut(resolveColor('oklch(98% 0.016 73.684)')!)).toBe(true)
  })

  it('should find 82 of the default palette outside sRGB', () => {
    const outside = palette().map(value => resolveColor(value)).filter(color => color !== undefined && !isInSrgbGamut(color))
    expect(outside.length).toBe(82)
  })
})

describe('resolveAspectRatio', () => {
  it('should resolve CSS ratios and positive numbers', () => {
    expect(resolveAspectRatio('1 / 1')).toBe(1)
    expect(resolveAspectRatio('16 / 9')).toBeCloseTo(16 / 9)
    expect(resolveAspectRatio('4/3')).toBeCloseTo(4 / 3)
    expect(resolveAspectRatio('1.5')).toBe(1.5)
    expect(resolveAspectRatio(' .5 / 2 ')).toBe(0.25)
  })

  it('should reject non-numeric, zero, negative, and dynamic aspect ratios', () => {
    for (const value of ['auto', '0', '0 / 1', '16 / 0', '-4 / 3', '4 / -3', 'var(--ratio)', 'calc(16 / 9)', '16 / 9 / 1', ''])
      expect(resolveAspectRatio(value)).toBeUndefined()
  })
})

/**
 * Browser-vs-native HUD style parity (stacksjs/ts-css#38).
 *
 * Verifies layout, image semantics (`object-*`, `aspect-*`), typography,
 * clipping (`overflow-*`, `truncate`, `line-clamp-*`), colours, and
 * interaction states agree between the emitted CSS stylesheet and
 * `resolveUtility`, remain deterministic across repeated runs, and reject
 * unsupported or malformed inputs truthfully.
 */
describe('HUD browser-to-native style parity', () => {
  const hudFixtureClasses = [
    // Layout & positioning
    'flex', 'inline-flex', 'flex-row', 'flex-col', 'flex-wrap', 'flex-1', 'shrink-0', 'grow',
    'items-start', 'items-center', 'items-end', 'justify-between', 'justify-center', 'self-end',
    'relative', 'absolute', 'inset-0', 'inset-x-0', 'top-2', 'right-2', 'bottom-2', 'left-2', 'z-10',
    'w-full', 'h-full', 'size-10', 'min-w-0', 'max-w-xs', 'p-2', 'px-3', 'py-1.5', 'gap-2', 'gap-x-3',
    // Image semantics
    'object-cover', 'object-contain', 'object-fill', 'object-none', 'object-scale-down',
    'aspect-square', 'aspect-video', 'aspect-[4/3]',
    // Typography
    'text-xs', 'text-sm', 'text-base', 'text-sm/5', 'text-sm/[1.4]',
    'leading-tight', 'tracking-wide', 'font-medium', 'font-semibold', 'font-bold',
    'italic', 'uppercase', 'underline', 'line-through', 'text-center', 'text-start', 'whitespace-nowrap',
    // Clipping, borders & surfaces
    'overflow-hidden', 'overflow-visible', 'overflow-scroll', 'overflow-clip',
    'truncate', 'line-clamp-1', 'line-clamp-2', 'line-clamp-none',
    'rounded-sm', 'rounded-md', 'rounded-full', 'border', 'border-2', 'border-t', 'border-amber-500/60',
    'bg-amber-950/90', 'bg-stone-900', 'text-amber-100', 'bg-black/50', 'bg-transparent', 'opacity-40',
    // Interaction states & appearance
    'hover:bg-amber-800', 'active:opacity-70', 'focus:border-amber-400', 'disabled:opacity-40',
    'dark:bg-stone-950', 'dark:text-amber-50', 'dark:disabled:opacity-30',
    'aria-selected:bg-amber-700', 'aria-pressed:border-amber-300',
  ]

  it('should match every HUD utility declaration between browser CSS and resolveUtility', () => {
    for (const className of hudFixtureClasses) {
      const first = resolveUtility(className, gen())
      const second = resolveUtility(className, gen())
      expect(first.length).toBeGreaterThan(0)
      expect(second).toEqual(first)

      const browserGen = gen()
      browserGen.generate(className)
      const css = browserGen.toCSS(false)
      for (const rule of first) {
        for (const [property, value] of Object.entries(rule.properties))
          expect(css).toContain(`${property}: ${value}`)
      }
    }
  })

  it('should resolve HUD image aspect ratios and typography metrics consistently', () => {
    const g = gen()
    const [square] = resolveUtility('aspect-square', g)
    const [video] = resolveUtility('aspect-video', g)
    const [fourThree] = resolveUtility('aspect-[4/3]', g)
    expect(resolveAspectRatio(square!.properties['aspect-ratio']!)).toBe(1)
    expect(resolveAspectRatio(video!.properties['aspect-ratio']!)).toBeCloseTo(16 / 9)
    expect(resolveAspectRatio(fourThree!.properties['aspect-ratio']!)).toBeCloseTo(4 / 3)

    const [fitCover] = resolveUtility('object-cover', g)
    const [fitNone] = resolveUtility('object-none', g)
    const [fitScaleDown] = resolveUtility('object-scale-down', g)
    expect(fitCover!.properties['object-fit']).toBe('cover')
    expect(fitNone!.properties['object-fit']).toBe('none')
    expect(fitScaleDown!.properties['object-fit']).toBe('scale-down')

    const [clip] = resolveUtility('overflow-clip', g)
    const [clamp] = resolveUtility('line-clamp-2', g)
    expect(clip!.properties.overflow).toBe('clip')
    expect(clamp!.properties['-webkit-line-clamp']).toBe('2')
    expect(clamp!.properties.overflow).toBe('hidden')

    const [disabled] = resolveUtility('dark:disabled:opacity-30', g)
    expect(disabled!.variants).toEqual(['dark', 'disabled'])
    expect(disabled!.properties.opacity).toBe('0.3')
  })

  it('should reject invalid, empty, and unknown utilities and variants truthfully', () => {
    const g = gen()
    for (const invalid of ['', '   ', ':', 'hover:', 'dark:', 'unknown-variant:p-4', 'active:not-a-utility', 'dark:rounded-missing'])
      expect(resolveUtility(invalid, g)).toEqual([])
  })
})
