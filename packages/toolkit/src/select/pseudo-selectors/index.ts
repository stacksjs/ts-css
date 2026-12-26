/**
 * Pseudo-selector dispatcher. Three families:
 *  - filters: take a string or selector list, modify selection (`:nth-child`, `:not`, `:is`, `:where`, `:has`)
 *  - pseudos: simple boolean predicates (`:empty`, `:root`, `:checked`, etc.)
 *  - aliases: rewrite to attribute / sub-selectors
 */

import type { Selector } from '../../what'
import type { CompiledQuery, Options } from '../types'
import { parse as parseSelectorString } from '../../what'
import type { SelectorAnchor } from './selectors'
import { compileGeneric, parseAndCompile } from './selectors'

interface PseudoToken {
  type: 'pseudo' | 'pseudo-element'
  name: string
  data: string | Selector[][] | null
}

/** Pseudo-classes that are short for a selector, as HTML defines them. */
const ALIASES: Readonly<Record<string, string>> = {
  'any-link': ':is(a, area, link)[href]',
  link: ':any-link:not(:visited)',
  disabled: ':is(:is(button, input, select, textarea, optgroup, option)[disabled], optgroup[disabled] > option, fieldset[disabled]:not(fieldset[disabled] legend:first-of-type *))',
  enabled: ':is(button, input, select, textarea, optgroup, option, fieldset):not(:disabled)',
  checked: ':is(:is(input[type=radio], input[type=checkbox])[checked], :selected)',
  required: ':is(input, select, textarea)[required]',
  optional: ':is(input, select, textarea):not([required])',
  selected: 'option:is([selected], select:not([multiple]):not(:has(> option[selected])) > :first-of-type)',
  checkbox: '[type=checkbox]',
  file: '[type=file]',
  password: '[type=password]',
  radio: '[type=radio]',
  reset: '[type=reset]',
  image: '[type=image]',
  submit: '[type=submit]',
  parent: ':not(:empty)',
  header: ':is(h1, h2, h3, h4, h5, h6)',
  button: ':is(button, input[type=button])',
  input: ':is(input, textarea, select, button)',
  text: 'input:is(:not([type!=\'\']), [type=text])',
}

/** Pseudo-classes only the adapter can know about. */
const STATES: Readonly<Record<string, 'isHovered' | 'isVisited' | 'isActive'>> = {
  hover: 'isHovered',
  visited: 'isVisited',
  active: 'isActive',
}

const SELECTOR_LIST_PSEUDOS: ReadonlySet<string> = new Set([
  'is', 'where', 'matches', '-moz-any', '-webkit-any',
])

const NTH_PSEUDOS: ReadonlySet<string> = new Set([
  'nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type',
])

export function compilePseudo<Node, ElementNode extends Node>(
  token: PseudoToken,
  options: Options<Node, ElementNode>,
  next: CompiledQuery<ElementNode>,
): CompiledQuery<ElementNode> {
  const adapter = options.adapter
  const name = token.name
  const data = token.data

  // Like a browser: a selector for a part of an element matches no element.
  if (token.type === 'pseudo-element')
    return _ => { void _; return false }

  // -------- what the caller defines, and names for other selectors --------
  const own = options.pseudos && Object.hasOwn(options.pseudos, name) ? options.pseudos[name] : undefined
  if (typeof own === 'function')
    return e => own(e, typeof data === 'string' ? data : undefined) && next(e)
  const alias = own ?? (data === null && Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined)
  if (alias !== undefined) {
    const matches = compileGeneric(parseSelectorString(alias), options)
    return e => matches(e) && next(e)
  }
  const state = Object.hasOwn(STATES, name) ? adapter[STATES[name]!]?.bind(adapter) : undefined
  if (state)
    return e => state(e) && next(e)

  // -------- text --------
  if ((name === 'contains' || name === 'icontains') && typeof data === 'string') {
    if (name === 'contains')
      return e => next(e) && adapter.getText(e).includes(data)
    const text = data.toLowerCase()
    return e => next(e) && adapter.getText(e).toLowerCase().includes(text)
  }

  // -------- combinatorial pseudos: take selector lists --------
  if (SELECTOR_LIST_PSEUDOS.has(name)) {
    if (!Array.isArray(data))
      return next
    const tests = (data as Selector[][]).map(seg => parseAndCompile(seg, options))
    // For a single sub-selector, skip the array iteration cost.
    if (tests.length === 1) {
      const t0 = tests[0]!
      return e => t0(e) && next(e)
    }
    return (e) => {
      for (const t of tests) {
        if (t(e))
          return next(e)
      }
      return false
    }
  }
  if (name === 'not') {
    if (!Array.isArray(data))
      return next
    const tests = (data as Selector[][]).map(seg => parseAndCompile(seg, options))
    if (tests.length === 1) {
      const t0 = tests[0]!
      return e => !t0(e) && next(e)
    }
    return (e) => {
      for (const t of tests) {
        if (t(e))
          return false
      }
      return next(e)
    }
  }
  if (name === 'has') {
    if (!Array.isArray(data))
      return next
    // Each argument is a relative selector measured from the element being
    // tested, so it compiles against an anchor set per candidate below.
    const anchor: SelectorAnchor<ElementNode> = { current: null }
    const segments = data as Selector[][]
    const tests = segments.map(seg => parseAndCompile(seg, options, anchor))
    // Collapse the sub-test list into a single predicate so the inner
    // descendant loop only invokes one function per node.
    const subjectTest: CompiledQuery<ElementNode> = tests.length === 1
      ? tests[0]!
      : ((node: any) => {
          for (const t of tests) {
            if (t(node))
              return true
          }
          return false
        }) as any
    // `:has(+ input)` and `:has(~ input)` look AFTER the subject, not inside
    // it, so the search has to reach its following siblings and what is under
    // them. Searching only descendants meant those never matched at all.
    const reachesSiblings = segments.some(seg => seg[0]?.type === 'adjacent' || seg[0]?.type === 'sibling')
    return (e) => {
      const stack: any[] = adapter.getChildren(e).slice()
      if (reachesSiblings) {
        const siblings: any[] = adapter.getSiblings(e) as any
        const at = siblings.indexOf(e)
        for (let i = at + 1; i < siblings.length; i++)
          stack.push(siblings[i])
      }
      // Saved and restored, so a `:has()` evaluated from inside another
      // match on a different subject cannot leave this one pointing at it.
      const previous = anchor.current
      anchor.current = e
      try {
        // Iterative DFS using `pop` (O(1)) instead of `shift` (O(n)). The
        // iteration order is reversed but `:has()` doesn't care about order
        // — it stops at the first candidate that satisfies the test.
        while (stack.length > 0) {
          const cur = stack.pop()
          if (!adapter.isTag(cur))
            continue
          if (subjectTest(cur as any))
            return next(e)
          const kids = adapter.getChildren(cur as any)
          for (let i = 0; i < kids.length; i++)
            stack.push(kids[i])
        }
        return false
      }
      finally {
        anchor.current = previous
      }
    }
  }

  // -------- nth-* pseudos --------
  if (NTH_PSEUDOS.has(name)) {
    const fn = compileNth(typeof data === 'string' ? data : '', name, options)
    return e => fn(e) && next(e)
  }

  // -------- structural pseudos --------
  // Each variant scans `getSiblings(e)` once without allocating the
  // filtered intermediate array `[].filter()` would (the previous shape
  // produced one allocation per element-test, which the matcher hits
  // 250+ times per selector even for tiny trees).
  if (name === 'first-child') {
    return (e) => {
      const sibs = adapter.getSiblings(e)
      for (const s of sibs) {
        if (!adapter.isTag(s))
          continue
        return s === e && next(e)
      }
      return false
    }
  }
  if (name === 'last-child') {
    return (e) => {
      const sibs = adapter.getSiblings(e)
      for (let i = sibs.length - 1; i >= 0; i--) {
        const s = sibs[i]!
        if (!adapter.isTag(s))
          continue
        return s === e && next(e)
      }
      return false
    }
  }
  if (name === 'first-of-type') {
    return (e) => {
      const tag = adapter.getName(e)
      const sibs = adapter.getSiblings(e)
      for (const s of sibs) {
        if (!adapter.isTag(s) || adapter.getName(s as any) !== tag)
          continue
        return s === e && next(e)
      }
      return false
    }
  }
  if (name === 'last-of-type') {
    return (e) => {
      const tag = adapter.getName(e)
      const sibs = adapter.getSiblings(e)
      for (let i = sibs.length - 1; i >= 0; i--) {
        const s = sibs[i]!
        if (!adapter.isTag(s) || adapter.getName(s as any) !== tag)
          continue
        return s === e && next(e)
      }
      return false
    }
  }
  if (name === 'only-child') {
    return (e) => {
      const sibs = adapter.getSiblings(e)
      let count = 0
      let found = false
      for (const s of sibs) {
        if (!adapter.isTag(s))
          continue
        count++
        if (count > 1)
          return false
        if (s === e)
          found = true
      }
      return count === 1 && found && next(e)
    }
  }
  if (name === 'only-of-type') {
    return (e) => {
      const tag = adapter.getName(e)
      const sibs = adapter.getSiblings(e)
      let count = 0
      let found = false
      for (const s of sibs) {
        if (!adapter.isTag(s) || adapter.getName(s as any) !== tag)
          continue
        count++
        if (count > 1)
          return false
        if (s === e)
          found = true
      }
      return count === 1 && found && next(e)
    }
  }

  // -------- simple pseudos --------
  if (name === 'empty') {
    // A comment is nothing.
    return e => !adapter.getChildren(e).some(child => adapter.isTag(child) || adapter.getText(child) !== '') && next(e)
  }
  if (name === 'root') {
    return (e) => {
      const p = adapter.getParent(e)
      return (p == null || !adapter.isTag(p as any)) && next(e)
    }
  }
  if (name === 'scope') {
    if (options.context && Array.isArray(options.context)) {
      // Materialize a Set once at compile time — `Array.includes` is O(n)
      // per element check and `:scope` runs against every candidate.
      const ctx = new Set<any>(options.context as any[])
      return e => ctx.has(e) && next(e)
    }
    if (options.context) {
      const ctx = options.context as any
      return e => (e as any) === ctx && next(e)
    }
    return (e) => {
      const p = adapter.getParent(e)
      return (p == null || !adapter.isTag(p as any)) && next(e)
    }
  }
  // Unknown, or something only a browser knows, such as `:focus`.
  return _ => { void _; return false }
}


function parseAnPlusB(s: string): { a: number, b: number } | null {
  const text = s.trim().toLowerCase()
  if (text === 'odd')
    return { a: 2, b: 1 }
  if (text === 'even')
    return { a: 2, b: 0 }
  const m = /^([+-]?\d*)n(?:\s*([+-])\s*(\d+))?$/.exec(text)
  if (m) {
    const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1])
    return { a, b: m[3] ? Number(m[2] + m[3]) : 0 }
  }
  return /^[+-]?\d+$/.test(text) ? { a: 0, b: Number(text) } : null
}

function compileNth<Node, ElementNode extends Node>(
  arg: string,
  kind: string,
  options: Options<Node, ElementNode>,
): (e: ElementNode) => boolean {
  // `2n + 1 of .a` counts only what matches `.a`.
  const [, position, of] = /^(.*?)(?:\sof\s+([^]*))?$/i.exec(arg)!
  const filter = of === undefined ? null : compileGeneric(parseSelectorString(of), options)
  const ab = parseAnPlusB(position!)
  if (!ab)
    return () => false
  const { a, b } = ab
  const adapter = options.adapter
  const ofType = kind === 'nth-of-type' || kind === 'nth-last-of-type'
  const reverse = kind === 'nth-last-child' || kind === 'nth-last-of-type'
  return (e) => {
    // Compute idx in one pass over siblings — no `filter()` allocs and no
    // `reverse()` mutation. For `nth-last-*` we count total matching
    // siblings then take `total - rawIdx + 1`.
    const sibs = adapter.getSiblings(e)
    const tag = ofType ? adapter.getName(e) : ''
    let raw = 0 // 1-based index of `e` among matching siblings
    let total = 0
    for (const s of sibs) {
      if (!adapter.isTag(s))
        continue
      if (ofType && adapter.getName(s as any) !== tag)
        continue
      if (filter && !filter(s))
        continue
      total++
      if (s === e)
        raw = total
    }
    if (raw === 0)
      return false
    const idx = reverse ? total - raw + 1 : raw
    if (a === 0)
      return idx === b
    return ((idx - b) / a) >= 0 && ((idx - b) % a) === 0
  }
}

export { compileGeneric }
