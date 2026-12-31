import { describe, expect, test } from 'bun:test'
import { parseOpacity } from '../src/engine/color'
import { VariantResolver } from '../src/engine/variants'

describe('ts-css CSS breakout & cache bounds hardening', () => {
  test('parseOpacity blocks CSS rule breakout payloads while keeping valid values', () => {
    expect(parseOpacity('(--my-opacity)')).toBe('var(--my-opacity)')
    expect(parseOpacity('[calc(50% + 10%)]')).toBe('calc(50% + 10%)')
    expect(parseOpacity('(--x}body{display:none)')).toBeUndefined()
    expect(parseOpacity('(--x;color:red)')).toBeUndefined()
    expect(parseOpacity('[calc(1)}body{display:none}a(1)]')).toBeUndefined()
    expect(parseOpacity('[var(--a;color:red)]')).toBeUndefined()
  })

  test('containerQuery validates container names and forbids braces in arbitrary lengths', () => {
    const resolver = new VariantResolver({}, new Map(), new Map([['md', '28rem']]))
    expect(resolver.resolve(['@md/card'])?.atRules).toEqual(['@container card (width >= 28rem)'])
    expect(resolver.resolve(['@[300px]'])?.atRules).toEqual(['@container (width >= 300px)'])
    expect(resolver.resolve(['@md/bad{body:red}'])).toBeUndefined()
    expect(resolver.resolve(['@md/not'])).toBeUndefined()
    expect(resolver.resolve(['@[300px}body{color:red]'])).toBeUndefined()
  })

  test('VariantResolver bounds chains cache size', () => {
    const resolver = new VariantResolver({}, new Map(), new Map())
    for (let i = 0; i < 10_200; i++) {
      resolver.resolve([`min-[${i}px]`])
    }
    const chains = (resolver as unknown as { chains: Map<string, unknown> }).chains
    expect(chains.size).toBeLessThanOrEqual(10_000)
  })
})
