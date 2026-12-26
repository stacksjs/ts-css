import type { CssConfig } from '../../src/engine/types'
import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'

function css(config: Partial<CssConfig>, ...classes: string[]): string {
  const generator = new CSSGenerator({ ...defaultConfig, ...config })
  generator.generateBatch(classes)
  return generator.toCSS(false, true)
}

describe('resolving a config', () => {
  it('leaves the config it is given as it was', () => {
    const config: CssConfig = {
      ...defaultConfig,
      theme: { ...defaultConfig.theme, extend: { spacing: { 18: '4.5rem' } } },
      presets: [{ name: 'p', rules: [[/^stack$/, () => ({ display: 'grid' })]], shortcuts: { btn: 'p-4' } }],
    }
    const before = JSON.stringify(config)
    new CSSGenerator(config).generate('p-18')
    expect(JSON.stringify(config)).toBe(before)
    expect(config.rules).toHaveLength(0)
    expect(Object.keys(config.shortcuts)).not.toContain('btn')
  })

  it('puts the config over its presets, and later presets over earlier ones', () => {
    const presets = [
      { name: 'a', theme: { spacing: { 4: '1px', 5: '1px' } } as any, rules: [[/^same$/, () => ({ order: '1' })]] as any },
      { name: 'b', theme: { spacing: { 5: '2px' } } as any, rules: [[/^same$/, () => ({ order: '2' })]] as any },
    ]
    expect(css({ presets }, 'p-4')).toBe('.p-4{padding:1px}')
    expect(css({ presets }, 'p-5')).toBe('.p-5{padding:2px}')
    expect(css({ presets, theme: { ...defaultConfig.theme, spacing: { ...defaultConfig.theme.spacing, 4: '9px' } } }, 'p-4')).toBe('.p-4{padding:9px}')
    expect(css({ presets }, 'same')).toBe('.same{order:2}')
    expect(css({ presets, rules: [[/^same$/, () => ({ order: '3' })]] }, 'same')).toBe('.same{order:3}')
  })

  it('switches a variant off by dropping its classes', () => {
    const variants = { ...defaultConfig.variants, hover: false, responsive: false, group: false }
    expect(css({ variants }, 'hover:p-4', 'md:p-4', 'group-focus:p-4')).toBe('')
    expect(css({ variants: {} as any }, 'hover:p-4')).toContain(':hover')
  })

  it('takes a blocklist entry literally apart from its *', () => {
    expect(css({ blocklist: ['w-[1.5px]', 'bg-*-500'] }, 'w-[1.5px]', 'bg-red-500', 'w-[1x5px]')).toBe('.w-\\[1x5px\\]{width:1x5px}')
  })
})

describe('shortcuts', () => {
  it('expands a nested one every time it is named', () => {
    const shortcuts = { a: 'b hover:b', b: 'p-4' }
    expect(css({ shortcuts }, 'a')).toBe('.a{padding:1rem}.a:hover{padding:1rem}')
  })

  it('ends one that names itself', () => {
    expect(css({ shortcuts: { a: 'b p-1', b: 'a m-1' } }, 'a')).toBe('.a{margin:0.25rem;padding:0.25rem}')
  })

  it('keeps what is important', () => {
    expect(css({ shortcuts: { a: '!p-4 p-2' } }, 'a')).toBe('.a{padding:1rem !important}')
  })

  it('has none named like something every object has', () => {
    expect(css({ shortcuts: { a: 'p-4' } }, 'constructor', 'hover:toString')).toBe('')
  })
})

describe('rules of the config', () => {
  it('come before built-in ones', () => {
    expect(css({ rules: [[/^flex$/, () => ({ display: 'grid' })]] }, 'flex')).toBe('.flex{display:grid}')
  })

  it('match behind variants, whichever class comes first', () => {
    const rules: CssConfig['rules'] = [[/^gutter-(\d+)$/, match => ({ gap: `${match[1]}px` })]]
    expect(css({ rules }, 'md:gutter-3', '!gutter-3', 'gutter-3'))
      .toBe('.\\!gutter-3{gap:3px !important}.gutter-3{gap:3px}@media (min-width: 768px){.md\\:gutter-3{gap:3px}}')
  })
})

describe('the order of rules', () => {
  const order = (...classes: string[]): string[] =>
    [...css({}, ...classes).matchAll(/(?:^|[{}])\.((?:\\.|[\w-])+)/g)].map(match => match[1]!.replaceAll('\\', ''))

  it.each([
    [['shrink-0', 'flex-1'], ['flex-1', 'shrink-0']],
    [['w-4', 'size-6'], ['size-6', 'w-4']],
    [['duration-300', 'transition'], ['transition', 'duration-300']],
    [['disabled:p-1', 'active:p-1', 'hover:p-1', 'p-1'], ['p-1', 'hover:p-1', 'active:p-1', 'disabled:p-1']],
    [['lg:p-1', 'md:p-1', 'p-1'], ['p-1', 'md:p-1', 'lg:p-1']],
    [['max-sm:p-1', 'max-lg:p-1'], ['max-lg:p-1', 'max-sm:p-1']],
    [['print:p-1', '@md:p-1', 'max-md:p-1', 'md:p-1'], ['md:p-1', 'max-md:p-1', '@md:p-1', 'print:p-1']],
  ])('%j', (classes, expected) => {
    expect(order(...classes)).toEqual(expected)
  })
})
