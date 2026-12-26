import { describe, expect, it } from 'bun:test'
import { isTraversal, parse, stringify } from '../src/what'

describe('what.parse', () => {
  it('parses a tag selector', () => {
    expect(parse('div')).toEqual([[{ type: 'tag', name: 'div', namespace: null }]])
  })
  it('parses a class selector as attribute selector', () => {
    const ast = parse('.foo')
    expect(ast[0]![0]).toMatchObject({ type: 'attribute', name: 'class', action: 'element', value: 'foo' })
  })
  it('parses combinators', () => {
    const ast = parse('a > b + c ~ d')
    const types = ast[0]!.map(x => x.type)
    expect(types).toEqual(['tag', 'child', 'tag', 'adjacent', 'tag', 'sibling', 'tag'])
  })
  it('parses descendant combinator', () => {
    const ast = parse('a b')
    const types = ast[0]!.map(x => x.type)
    expect(types).toEqual(['tag', 'descendant', 'tag'])
  })
  it('parses :not(...) with sub-selectors', () => {
    const ast = parse(':not(.x, .y)')
    expect(ast[0]![0]).toMatchObject({ type: 'pseudo', name: 'not' })
    expect(Array.isArray((ast[0]![0] as any).data)).toBe(true)
  })
  it('parses pseudo-elements', () => {
    expect(parse('::before')[0]![0]).toMatchObject({ type: 'pseudo-element', name: 'before' })
  })
})

describe('what.stringify', () => {
  it('round-trips simple selectors', () => {
    const cases = ['div', '.a', '#x', 'a > b', '[type="button"]', ':hover', '::before']
    for (const c of cases) {
      const re = stringify(parse(c))
      // Round-trip should produce something that re-parses to the same shape
      expect(parse(re)).toEqual(parse(c))
    }
  })
})

describe('what.isTraversal', () => {
  it('detects combinator types', () => {
    expect(isTraversal({ type: 'descendant' } as any)).toBe(true)
    expect(isTraversal({ type: 'tag', name: 'a', namespace: null })).toBe(false)
  })
})

// The css-what 8.0.0 advisories (GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff,
// GHSA-4x64-245j-54h4) apply to this port too: recursive parse/stringify
// overflowed the stack, and stringify dropped escapes a name or value needs.
describe('what: hostile selectors', () => {
  const nested = (n: number, open = ':not('): string => open.repeat(n) + 'a' + ')'.repeat(n)

  it('parses selectors nested far deeper than the call stack', () => {
    let ast = parse(nested(100_000))
    let depth = 0
    while (ast[0]![0]!.type === 'pseudo') {
      ast = (ast[0]![0] as any).data
      depth++
    }
    expect(depth).toBe(100_000)
    expect(ast).toEqual([[{ type: 'tag', name: 'a', namespace: null }]])
  })

  it('stringifies a deeply nested AST without overflowing', () => {
    expect(stringify(parse(nested(100_000, ':is(')))).toBe(nested(100_000, ':is('))
  })

  it('still rejects an unclosed nested selector', () => {
    expect(() => parse(':not(:is(a)')).toThrow('Unterminated parenthesis')
  })

  it('keeps nested whitespace and commas', () => {
    expect(stringify(parse(':not( a > b , .c )'))).toBe(':not(a > b, .c)')
    expect(stringify(parse('a:has(> img, + p) b'))).toBe('a:has( > img,  + p) b')
  })

  it('re-escapes names that would not read back as the same identifier', () => {
    for (const input of ['.\\31 23', '#\\-1a', '.\\-', '.a\\{\\} body', ':not(.a\\}b)', ':a\\{b', '::a\\}b', '[a\\]b]'])
      expect(parse(stringify(parse(input)))).toEqual(parse(input))
    expect(stringify(parse('.\\31 23'))).toBe('.\\31 23')
    expect(stringify(parse('.a\\{\\} body'))).toBe('.a\\{\\} body')
  })

  it('escapes backslashes, quotes and control characters in attribute values', () => {
    for (const input of ['[a="\\\\"]', '[a="x\\a y"]', '[a="q\\"q"]', '[a="}body{color:red}"]'])
      expect(parse(stringify(parse(input)))).toEqual(parse(input))
    expect(stringify(parse('[a="x\\a y"]'))).toBe('[a="x\\a y"]')
  })
})

describe('what: names', () => {
  it('keeps namespaces', () => {
    for (const selector of ['[*|x]', '[svg|x="1"]', '|a', '*|*', 'svg|*', '*|a', '[id="a"]', '#a', '.a', ':contains("a b")'])
      expect(stringify(parse(selector))).toBe(selector)
    expect(parse('|a')).toEqual([[{ type: 'tag', name: 'a', namespace: '' }]])
  })

  it('decodes escapes as CSS does', () => {
    const name = (selector: string): string => (parse(selector)[0]![0] as any).name
    expect(name('\\9 a')).toBe('\ta')
    expect(name('a\\0 b')).toBe('a\uFFFDb')
    expect(name('\\ffffff')).toBe('\uFFFD')
  })

  it('reads one colon in front of an old pseudo-element', () => {
    expect(parse('a:before')).toEqual(parse('a::before'))
  })

  it('rejects what is no selector', () => {
    for (const selector of ['a,', ',a', 'a > > b', 'a > + b'])
      expect(() => parse(selector)).toThrow()
  })
})
