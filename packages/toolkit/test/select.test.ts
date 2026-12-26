import type { Adapter, Options } from '../src/select'
import { describe, expect, it } from 'bun:test'
import { is, selectAll, selectOne } from '../src/select'

interface El { type: 'el', name: string, attrs: Record<string, string>, children: El[], parent: El | null }

function el(name: string, attrs: Record<string, string> = {}, ...children: El[]): El {
  const e: El = { type: 'el', name, attrs, children, parent: null }
  for (const c of children) c.parent = e
  return e
}

const adapter: Adapter<El, El> = {
  isTag: (n: any): n is El => n && n.type === 'el',
  existsOne: (test, elems) => elems.some(e => adapter.isTag(e) && (test(e) || adapter.existsOne(test, e.children))),
  getAttributeValue: (e, n) => e.attrs[n],
  getChildren: (e: any) => e.children ?? [],
  getName: e => e.name,
  getParent: (e: any) => e.parent ?? null,
  getSiblings: (e: any) => e.parent ? e.parent.children : [e],
  getText: () => '',
  hasAttrib: (e, n) => n in e.attrs,
  removeSubsets: n => n,
  findAll: (test, elems) => {
    const out: El[] = []
    for (const e of elems) {
      if (adapter.isTag(e)) {
        if (test(e)) out.push(e)
        out.push(...adapter.findAll!(test, e.children))
      }
    }
    return out
  },
  findOne: (test, elems) => {
    for (const e of elems) {
      if (adapter.isTag(e)) {
        if (test(e)) return e
        const r = adapter.findOne!(test, e.children)
        if (r) return r
      }
    }
    return null
  },
}

const opts: Options<El, El> = { adapter, xmlMode: true }

const tree = el('div', { class: 'root' },
  el('p', { id: 'a' }, el('span', { class: 'foo bar' })),
  el('p', { id: 'b' },
    el('span', { class: 'foo' }),
    el('span', { class: 'bar' }),
  ),
)

describe('selectAll', () => {
  it('matches by tag name', () => {
    expect(selectAll('span', tree, opts).length).toBe(3)
  })
  it('matches by class', () => {
    expect(selectAll('.foo', tree, opts).length).toBe(2)
  })
  it('matches by id', () => {
    expect(selectAll('#a', tree, opts).length).toBe(1)
  })
  it('matches child combinator', () => {
    expect(selectAll('p > span.foo', tree, opts).length).toBe(2)
  })
  it('matches descendant combinator', () => {
    expect(selectAll('p#a span', tree, opts).length).toBe(1)
  })
  it('matches attribute ~=', () => {
    expect(selectAll('[class~="bar"]', tree, opts).length).toBe(2)
  })
  it('matches :not()', () => {
    expect(selectAll('p:not(#a)', tree, opts).length).toBe(1)
  })
  it('matches :has()', () => {
    // querySelector-style: passing a single root excludes the root itself
    // (matches css-select). Wrap in `[tree]` to opt into root-as-candidate.
    expect(selectAll('div:has(span.bar)', [tree], opts).length).toBe(1)
  })
  it('matches :nth-child', () => {
    expect(selectAll('p:nth-child(1)', tree, opts).length).toBe(1)
  })
  it('matches :first-child', () => {
    expect(selectAll('span:first-child', tree, opts).length).toBe(2)
  })
  it('matches adjacent sibling', () => {
    expect(selectAll('p + p', tree, opts).length).toBe(1)
  })
  it('matches general sibling', () => {
    expect(selectAll('p ~ p', tree, opts).length).toBe(1)
  })
})

describe('selectOne / is', () => {
  it('selectOne returns the first match', () => {
    expect(selectOne('.bar', tree, opts)).not.toBeNull()
  })
  it('is() tests a node directly', () => {
    const span = tree.children[0]!.children[0]!
    expect(is(span, '.foo', opts)).toBe(true)
    expect(is(span, '.missing', opts)).toBe(false)
  })
})

describe('compile cache', () => {
  it('reuses compiled selectors with default options', async () => {
    const { compile, clearSelectorCache } = await import('../src/select')
    clearSelectorCache(adapter as any)
    const a = compile('p > span.foo', opts)
    const b = compile('p > span.foo', opts)
    expect(a).toBe(b)
  })

  it('skips the cache when cacheResults is false', async () => {
    const { compile } = await import('../src/select')
    const noCache: typeof opts = { ...opts, cacheResults: false }
    const a = compile('p > span', noCache)
    const b = compile('p > span', noCache)
    expect(a).not.toBe(b)
  })

  it('keys cache by xmlMode flag', async () => {
    const { compile } = await import('../src/select')
    const a = compile('p', opts)
    const b = compile('p', { ...opts, xmlMode: false })
    expect(a).not.toBe(b)
  })
})

/**
 * The argument to `:has()` is a RELATIVE selector (Selectors 4): it is
 * measured from the element being tested. It used to be compiled on its own,
 * so `> span` meant "a span whose parent is anything" and `section span` could
 * match through a section outside the subject; and only descendants were
 * searched, so `+` and `~` could never match. Expected results agree with
 * css-select and the spec. Reported in stacksjs/ts-css#44.
 */
describe(':has() relative selectors', () => {
  // <section id="outer"><div id="inner"><span/></div></section><input id="c">
  const doc = () => el('body', {},
    el('section', { id: 'outer' }, el('div', { id: 'inner' }, el('span'))),
    el('input', { id: 'c' }),
  )
  const ids = (selector: string, root = doc()): string[] =>
    selectAll(selector, root, opts).map(node => node.attrs.id).filter(Boolean) as string[]

  it('should anchor > to the subject', () => {
    expect(ids(':has(> span)')).toEqual(['inner'])
    expect(ids('section:has(> span)')).toEqual([])
  })

  /** `#inner` is inside the section, so no section lies between it and the span. */
  it('should not match through an ancestor outside the subject', () => {
    expect(ids('#inner:has(section span)')).toEqual([])
  })

  it('should keep the implied descendant combinator', () => {
    expect(ids('section:has(span)')).toEqual(['outer'])
    expect(ids('section:has(div span)')).toEqual(['outer'])
  })

  it('should look at following siblings for + and ~', () => {
    expect(ids('section:has(+ input)')).toEqual(['outer'])
    expect(ids('section:has(~ input)')).toEqual(['outer'])
  })

  it('should hold + to the very next sibling', () => {
    const root = el('body', {}, el('section', { id: 's' }), el('p'), el('input'))
    expect(ids('section:has(+ input)', root)).toEqual([])
    expect(ids('section:has(~ input)', root)).toEqual(['s'])
  })

  it('should reach under a following sibling', () => {
    const root = el('body', {}, el('section', { id: 's' }), el('div', {}, el('span')))
    expect(ids('section:has(+ div span)', root)).toEqual(['s'])
    expect(ids('section:has(+ div > em)', root)).toEqual([])
  })

  it('should never look at a preceding sibling', () => {
    const root = el('body', {}, el('input'), el('section', { id: 's' }))
    expect(ids('section:has(~ input)', root)).toEqual([])
  })

  /** Each `:has()` keeps its own anchor, including when nested in another. */
  it('should anchor a nested :has() to its own subject', () => {
    expect(ids('section:has(div:has(> span))')).toEqual(['outer'])
    expect(ids('section:has(> div:has(> div))')).toEqual([])
  })

  it('should match when any argument matches', () => {
    expect(ids('section:has(> p, > div)')).toEqual(['outer'])
  })
})

/** Trees from an HTML parser have text and comments between the elements. */
describe('selectors on a parsed document', () => {
  type Node = { type: 'el', name: string, attrs: Record<string, string>, children: Node[], parent: Node | null } | { type: 'text' | 'comment', value: string, parent: Node | null }
  const text = (value: string): Node => ({ type: 'text', value, parent: null })
  const comment = (): Node => ({ type: 'comment', value: '', parent: null })
  const node = (name: string, attrs: Record<string, string> = {}, ...children: Node[]): Node => {
    const parent: Node = { type: 'el', name, attrs, children, parent: null }
    for (const child of children)
      child.parent = parent
    return parent
  }
  const textOf = (n: any): string => n.type === 'el' ? n.children.map(textOf).join('') : n.value
  const documentAdapter: Adapter<any, any> = {
    ...(adapter as Adapter<any, any>),
    getAttributeValue: (e, name) => e.attrs[name],
    getText: textOf,
    isHovered: e => e.attrs.id === 'p1',
  }
  const body = node('body', {}, text('\n'), node('p', { id: 'p1', class: 'A' }, text('Hello')), text('\n'), node('p', { id: 'p2' }, comment()), text('\n'), node('p', { id: 'p3' }, node('b', { id: 'b1' })), node('svg', { id: 's' }, node('linearGradient', { id: 'lg', viewBox: '1' })), node('form', { id: 'f' }, node('input', { id: 'i1', type: 'checkbox', checked: '' }), node('input', { id: 'i2', type: 'TEXT', disabled: '' }), node('input', { id: 'i3', required: '' }), node('a', { id: 'a1', href: '#' })))
  const root = node('html', {}, body)
  const ids = (selector: string, options: Partial<Options<any, any>> = {}, from: Node = root): string =>
    selectAll(selector, from, { adapter: documentAdapter, ...options }).map(e => e.attrs.id ?? e.name).join(' ')

  const cases: Record<string, string> = {
    'p , b': 'p1 p2 p3 b1',
    'p:not(b , #p1 )': 'p2 p3',
    'p + p': 'p2 p3',
    'P': 'p1 p2 p3',
    '*|p': 'p1 p2 p3',
    'p:empty': 'p2',
    'p:contains("Hello")': 'p1',
    'p:icontains(hello)': 'p1',
    ':checked': 'i1',
    ':disabled': 'i2',
    'input:enabled': 'i1 i3',
    ':required': 'i3',
    'input:optional': 'i1 i2',
    ':link': 'a1',
    ':hover': 'p1',
    'p::before': '',
    'p:before': '',
    'p:focus': '',
    'p:nth-child(2 of p)': 'p2',
    'p:nth-child(ODD)': 'p1 p3',
    '[type=text]': 'i2',
    'input[type!=text]': 'i1 i3',
    '.a': '',
  }
  for (const [selector, expected] of Object.entries(cases))
    it(selector, () => expect(ids(selector)).toBe(expected))

  it('starts a relative selector where the search does', () => {
    expect(ids('> p', {}, body)).toBe('p1 p2 p3')
    expect(ids('> b', {}, body)).toBe('')
    expect(ids(':scope > p', {}, body)).toBe('p1 p2 p3')
  })

  it('keeps the case of names in XML', () => {
    expect(ids('linearGradient[viewBox]', { xmlMode: true })).toBe('lg')
    expect(ids('.a', { quirksMode: true })).toBe('p1')
  })

  it('does not remember pseudo-classes of another call', () => {
    expect(ids('p:nope', { pseudos: { nope: () => true } })).toBe('p1 p2 p3')
    expect(ids('p:nope', { pseudos: { nope: () => false } })).toBe('')
    expect(ids('p:nope')).toBe('')
    expect(ids('p:checked', { pseudos: { checked: '#p3' } })).toBe('p3')
  })
})
