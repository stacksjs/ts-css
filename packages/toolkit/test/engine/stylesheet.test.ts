/**
 * Authored stylesheets: `@apply` and `theme()`.
 *
 * The engine only scanned markup for class names, so hand-written component
 * CSS had nowhere to live but a `preflights` string or a framework `<style>`
 * block, neither of which it reads. An `@apply` in one shipped to the browser
 * as an unknown at-rule and was dropped without a word.
 *
 * Expansion is driven from the real generator rather than a second
 * implementation, so a utility becomes exactly the declarations it would have
 * emitted on its own.
 */
import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'
import { containsApply, expandApply, processStylesheet } from '../../src/engine/stylesheet'
import { resolveThemeCalls } from '../../src/engine/theme-function'

const gen = () => new CSSGenerator(defaultConfig)

describe('Authored stylesheets', () => {
  describe('@apply', () => {
    it('should expand a utility where it was written', () => {
      const { css } = expandApply('.btn {\n  @apply inline-flex rounded-lg;\n}', gen())
      expect(css).toContain('display: inline-flex;')
      expect(css).toContain('border-radius: 0.5rem;')
      expect(css).not.toContain('@apply')
    })

    /** A one-line block is ordinary authored CSS and must not be skipped. */
    it('should expand inside a single-line block', () => {
      const { css } = expandApply('.btn:focus { @apply underline; }', gen())
      expect(css).toContain('text-decoration-line: underline;')
      expect(css).not.toContain('@apply')
    })

    it('should keep the declarations aligned with the block', () => {
      const { css } = expandApply('.btn {\n  @apply inline-flex items-center;\n}', gen())
      expect(css).toContain('  display: inline-flex;\n  align-items: center;')
    })

    /**
     * A variant carries a selector of its own, so it cannot sit in the
     * author's block -- `.btn` would get the hover declarations unconditionally.
     */
    it('should give a variant its own rule on the host selector', () => {
      const { css } = expandApply('.btn {\n  @apply hover:underline;\n}', gen())
      expect(css).toBe('.btn {\n  &:hover {\n    text-decoration-line: underline;\n  }\n}')
    })

    it('should wrap a responsive utility in its media query', () => {
      const { css } = expandApply('.card {\n  @apply md:p-4;\n}', gen())
      expect(css).toBe('.card {\n  @media (min-width: 768px) {\n    padding: 1rem;\n  }\n}')
    })

    it('should report a utility it cannot generate', () => {
      const { css, unknown } = expandApply('.oops { @apply not-a-utility; }', gen())
      expect(unknown).toEqual(['not-a-utility'])
      expect(css).not.toContain('@apply')
    })

    it('should expand plain declarations inside a nested block', () => {
      const { css, unknown } = expandApply('.card {\n  .title { @apply font-bold; }\n}', gen())
      expect(css).toContain('font-weight: 700;')
      expect(unknown).toEqual([])
    })

    it('should nest a variant under a nested block', () => {
      const { css, unknown } = expandApply('.card {\n  .title { @apply hover:underline; }\n}', gen())
      expect(css).toContain('.title { &:hover {')
      expect(unknown).toEqual([])
    })

    it('should leave a sheet with no @apply untouched', () => {
      const input = '.btn {\n  color: red;\n}'
      expect(expandApply(input, gen()).css).toBe(input)
    })
  })

  describe('theme()', () => {
    it('should resolve a colour', () => {
      const { css } = resolveThemeCalls('a { color: theme(\'colors.slate.200\'); }', defaultConfig.theme)
      expect(css).toContain('oklch(92.9% 0.013 255.508)')
    })

    it('should accept an unquoted path', () => {
      const { css } = resolveThemeCalls('a { gap: theme(spacing.2); }', defaultConfig.theme)
      expect(css).toContain('gap: 0.5rem;')
    })

    /** fontSize is a [size, { lineHeight }] pair; the size is what is meant. */
    it('should resolve a font size to its size', () => {
      const { css } = resolveThemeCalls('a { font-size: theme(fontSize.lg); }', defaultConfig.theme)
      expect(css).toMatch(/font-size: [\d.]+rem;/)
    })

    it('should report a path that resolves to nothing, leaving it as written', () => {
      const { css, unknown } = resolveThemeCalls('a { color: theme(colors.nope.500); }', defaultConfig.theme)
      expect(unknown).toEqual(['colors.nope.500'])
      expect(css).toContain('theme(colors.nope.500)')
    })
  })

  describe('processStylesheet', () => {
    it('should run both passes and report both kinds of miss', () => {
      const result = processStylesheet(
        '.btn {\n  @apply rounded-lg nope;\n  gap: theme(spacing.2);\n  color: theme(colors.nope.1);\n}',
        gen(),
        defaultConfig.theme,
      )
      expect(result.css).toContain('border-radius: 0.5rem;')
      expect(result.css).toContain('gap: 0.5rem;')
      expect(result.unknownUtilities).toEqual(['nope'])
      expect(result.unknownThemePaths).toEqual(['colors.nope.1'])
    })
  })

  describe('containsApply', () => {
    it('should spot an @apply that would ship verbatim', () => {
      expect(containsApply('.a { @apply underline; }')).toBe(true)
      expect(containsApply('.a { color: red; }')).toBe(false)
    })
  })
})

describe('stylesheets as people write them', () => {
  const process = (css: string) => processStylesheet(css, new CSSGenerator(defaultConfig))

  it('orders what is applied and nests what has a condition', () => {
    expect(process('.a, .b {\n  @apply px-2 p-4 hover:underline md:hover:p-2;\n}').css).toBe([
      '.a, .b {', '  padding: 1rem;', '  padding-left: 0.5rem;', '  padding-right: 0.5rem;', '',
      '  &:hover {', '    text-decoration-line: underline;', '  }', '',
      '  @media (min-width: 768px) {', '    &:hover {', '      padding: 0.5rem;', '    }', '  }', '}',
    ].join('\n'))
  })

  it.each([
    ['a{@apply flex !important}', 'a{display: flex !important;}'],
    ['a{@apply dark:flex}', 'a{.dark & {\n  display: flex;\n}}'],
    ['a{@apply space-x-0}', '& > :not([hidden]) ~ :not([hidden]) {'],
    ['@media print{a{@apply flex}}', '@media print{a{display: flex;}}'],
    ['a{@media print{@apply flex}}', 'a{@media print{display: flex;}}'],
    ['a{@apply content-[";"] flex}', 'content: ";";'],
    ['a{@apply animate-spin}', '@keyframes spin {'],
    ['a{@apply w-[theme(spacing.4)]}', 'a{width: 1rem;}'],
    ['a{@apply /* x */ flex}', 'a{display: flex;}'],
  ])('%s', (source, expected) => {
    const result = process(source)
    expect(result.css).toContain(expected)
    expect(result.unknownUtilities).toEqual([])
  })

  it('leaves comments and strings alone', () => {
    const source = 'a::after{content:"@apply flex; theme(spacing.4)"}/* @apply flex; */'
    expect(process(source).css).toBe(source)
    expect(containsApply(source)).toBe(false)
  })

  it('reports what cannot work', () => {
    expect(process('@apply flex;').misplacedApplies).toEqual(['@apply flex;'])
    expect(process('a::before{@apply flex hover:flex md:flex}').unknownUtilities).toEqual(['hover:flex'])
  })

  it('keeps imports apart, since they only work at the top', () => {
    const result = process('@charset "utf-8";\n@import "a.css";\na{color:red}')
    expect(result.head).toBe('@charset "utf-8";\n@import "a.css";\n')
    expect(result.css.trim()).toBe('a{color:red}')
  })

  it.each([
    ['theme(spacing.2.5)', '0.625rem'],
    ['theme(spacing[2.5])', '0.625rem'],
    ['theme("spacing.1/2", 1px)', '1px'],
    ['theme(spacing.nope, theme(spacing.4))', '1rem'],
    ['calc(theme(spacing.4) * -1)', 'calc(1rem * -1)'],
    ['theme("colors.red.500 / 50%")', 'oklch(63.7% 0.237 25.331 / 0.5)'],
    ['theme(fontFamily.mono)', defaultConfig.theme.fontFamily.mono!.join(', ')],
    ['theme(constructor.name)', 'theme(constructor.name)'],
  ])('%s', (call, expected) => {
    expect(process(`a{b:${call}}`).css).toBe(`a{b:${expected}}`)
  })
})
