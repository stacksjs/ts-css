/**
 * Selector parser — string → list-of-lists of selector segments.
 *
 * Returns one inner list per top-level (comma-separated) selector, with
 * traversal segments (descendant/child/sibling/adjacent/column) interleaved
 * between simple selector segments. Mirrors `css-what` v6.
 */

import { isTraversal } from './traversal'
import type { ParseOptions, Selector, TraversalNode } from './types'

// Sticky regexes: `y` lets us match from a specific index without slicing.
// Using `lastIndex` directly keeps the parser allocation-light per name.
const RE_NAME_STICKY = /(?:\\(?:[\dA-Fa-f]{1,6}(?:\r\n|[ \t\n\r\f])?|[^\n\r\f])|[\w\-\u00B0-\uFFFF])+/y
const RE_ESCAPE = /\\(?:([\dA-Fa-f]{1,6})(?:\r\n|[ \t\n\r\f])?|([^]))/g

function unescape(name: string): string {
  return name.replace(RE_ESCAPE, (_m, hex: string | undefined, char: string) => {
    if (hex === undefined)
      return char
    const code = Number.parseInt(hex, 16)
    return code === 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF) ? '\uFFFD' : String.fromCodePoint(code)
  })
}

function unescapeIfNeeded(name: string): string {
  // Vast majority of CSS selector identifiers have no `\\` escapes — skip
  // the regex replace pipeline and return the string directly.
  return name.indexOf('\\') < 0 ? name : unescape(name)
}

// Action-string lookup as a plain function (no per-parse Map).
function actionFromChar(ch: number): string | null {
  switch (ch) {
    case 126 /* ~ */: return 'element'
    case 94 /* ^ */: return 'start'
    case 36 /* $ */: return 'end'
    case 42 /* * */: return 'any'
    case 33 /* ! */: return 'not'
    case 124 /* | */: return 'hyphen'
    default: return null
  }
}

function isWsCode(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 12
}

export function parse(selector: string, options: ParseOptions = {}): Selector[][] {
  const subselects: Selector[][] = []
  const endIndex = parseSelectorImpl(subselects, selector, options, 0)
  if (endIndex < selector.length)
    throw new Error(`Unmatched selector: ${selector.slice(endIndex)}`)
  return subselects
}

function readName(selector: string, from: number): { value: string, end: number } {
  RE_NAME_STICKY.lastIndex = from
  const m = RE_NAME_STICKY.exec(selector)
  if (!m)
    throw new Error(`Expected name, found ${selector.slice(from)}`)
  return { value: unescapeIfNeeded(m[0]), end: from + m[0].length }
}

function stripWS(selector: string, from: number): number {
  while (from < selector.length && isWsCode(selector.charCodeAt(from)))
    from++
  return from
}

// Pseudo-classes whose argument is itself a selector list.
const SELECTOR_PSEUDOS = new Set(['is', 'not', 'where', 'has', 'matches', '-moz-any', '-webkit-any'])

// Nested selector lists (`:not(:is(…))`) are parsed with an explicit stack,
// not recursion, so a deeply nested selector cannot overflow the call stack
// (the css-what 8.0.0 advisory GHSA-2xp8-p559-r942 applies to this port).
/** Pseudo-elements that CSS 2 wrote with one colon. */
const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter'])

// Pseudo-classes whose argument is text, with or without quotes.
const TEXT_PSEUDOS = new Set(['contains', 'icontains'])

interface OpenPseudo { subselects: Selector[][], tokens: Selector[], name: string }

function parseSelectorImpl(subselects: Selector[][], selector: string, options: ParseOptions, startIndex: number): number {
  let tokens: Selector[] = []
  const open: OpenPseudo[] = []
  // Whether a `,` came last, after which there has to be a selector.
  let expectsMore = false
  let i = stripWS(selector, startIndex)
  const len = selector.length
  const xmlMode = options.xmlMode === true
  const lowerCaseAttrs = options.lowerCaseAttributeNames ?? !xmlMode
  const lowerCaseTagsFlag = options.lowerCaseTags ?? !xmlMode

  while (i < len) {
    const code = selector.charCodeAt(i)

    // whitespace → descendant combinator (or just trim if at start)
    if (isWsCode(code)) {
      let trimmed = i + 1
      while (trimmed < len && isWsCode(selector.charCodeAt(trimmed)))
        trimmed++
      if (tokens.length === 0 && open.length === 0)
        return trimmed
      i = trimmed
      addTraversal(tokens, 'descendant')
      continue
    }

    // explicit combinators
    const combinator = combinatorAt(selector, i)
    if (combinator !== null) {
      i = stripWS(selector, i + (combinator === 'column-combinator' ? 2 : 1))
      addTraversal(tokens, combinator)
      continue
    }

    if (code === 44 /* , */) {
      finish(subselects, tokens)
      tokens = []
      expectsMore = true
      i = stripWS(selector, i + 1)
      continue
    }

    // comment /* ... */
    if (code === 47 /* / */ && selector.charCodeAt(i + 1) === 42 /* * */) {
      const end = selector.indexOf('*/', i + 2)
      if (end < 0)
        throw new Error('Unmatched comment')
      i = stripWS(selector, end + 2)
      continue
    }

    if (code === 35 /* # */) {
      const r = readName(selector, i + 1)
      i = r.end
      tokens.push({
        type: 'attribute',
        name: 'id',
        action: 'equals',
        value: r.value,
        namespace: null,
        ignoreCase: 'quirks',
      })
      continue
    }

    if (code === 46 /* . */) {
      const r = readName(selector, i + 1)
      i = r.end
      tokens.push({
        type: 'attribute',
        name: 'class',
        action: 'element',
        value: r.value,
        namespace: null,
        ignoreCase: 'quirks',
      })
      continue
    }

    if (code === 91 /* [ */) {
      i = parseAttribute(selector, i, tokens, lowerCaseAttrs)
      continue
    }

    if (code === 58 /* : */) {
      if (selector.charCodeAt(i + 1) !== 58 /* : */) {
        const r = readName(selector, i + 1)
        const name = r.value.toLowerCase()
        if (selector.charCodeAt(r.end) === 40 /* ( */ && SELECTOR_PSEUDOS.has(name)) {
          open.push({ subselects, tokens, name })
          subselects = []
          tokens = []
          i = stripWS(selector, r.end + 1)
          continue
        }
      }
      i = parsePseudo(selector, i, tokens)
      continue
    }

    if (code === 41 /* ) */ && open.length > 0) {
      if (tokens.length > 0) {
        finish(subselects, tokens)
      }
      const data = subselects
      const parent = open.pop()!
      subselects = parent.subselects
      tokens = parent.tokens
      tokens.push({ type: 'pseudo', name: parent.name, data })
      i++
      continue
    }

    // tag or universal selector, with or without a namespace
    const { name, namespace, end } = readQualifiedName(selector, i, true)
    i = end
    tokens.push(name === null
      ? { type: 'universal', namespace }
      : { type: 'tag', name: lowerCaseTagsFlag ? name.toLowerCase() : name, namespace })
  }
  if (open.length > 0)
    throw new Error('Unterminated parenthesis')
  if (tokens.length > 0 || expectsMore)
    finish(subselects, tokens)
  return i
}

/** Whitespace at the end of a selector is no descendant combinator. */
function finish(subselects: Selector[][], tokens: Selector[]): void {
  if (tokens.length > 0 && tokens[tokens.length - 1]!.type === 'descendant')
    tokens.pop()
  if (tokens.length === 0)
    throw new Error('Empty sub-selector')
  subselects.push(tokens)
}

function combinatorAt(selector: string, i: number): TraversalNode['type'] | null {
  switch (selector.charCodeAt(i)) {
    case 62 /* > */: return 'child'
    case 60 /* < */: return 'parent'
    case 126 /* ~ */: return 'sibling'
    case 43 /* + */: return 'adjacent'
    case 124 /* | */: return selector.charCodeAt(i + 1) === 124 ? 'column-combinator' : null
    default: return null
  }
}

/**
 * `a`, `svg|a`, `*|a` or `|a`; the name is `null` where `star` allows a `*`
 * in its place.
 */
function readQualifiedName(selector: string, from: number, star: boolean): { name: string | null, namespace: string | null, end: number } {
  const read = (at: number, starAllowed: boolean): { value: string | null, end: number } =>
    starAllowed && selector.charCodeAt(at) === 42 /* * */ ? { value: null, end: at + 1 } : readName(selector, at)
  // Not the `||` between columns, nor the `|=` of an attribute.
  const isBar = (at: number): boolean => selector.charCodeAt(at) === 124 /* | */ && selector.charCodeAt(at + 1) !== 124 && selector.charCodeAt(at + 1) !== 61

  let namespace: string | null = null
  let end = from
  if (!isBar(from)) {
    const first = read(from, star || isBar(from + 1))
    if (!isBar(first.end))
      return { name: first.value, namespace: null, end: first.end }
    namespace = first.value ?? '*'
    end = first.end
  }
  else {
    namespace = ''
  }
  const second = read(end + 1, star)
  return { name: second.value, namespace, end: second.end }
}

// eslint-disable-next-line pickier/no-unused-vars
function parseAttribute(selector: string, idx: number, tokens: Selector[], lowerCaseAttrs: boolean): number {
  let i = stripWS(selector, idx + 1)
  const qualified = readQualifiedName(selector, i, false)
  const attribute = qualified.name!
  i = qualified.end
  i = stripWS(selector, i)
  let action: 'exists' | 'equals' | 'element' | 'start' | 'end' | 'any' | 'not' | 'hyphen' = 'exists'
  let value = ''
  let ignoreCase: boolean | null = null
  const opCode = selector.charCodeAt(i)
  if (opCode === 61 /* = */) {
    action = 'equals'
    i++
  }
  else if (opCode === 33 /* ! */ && selector.charCodeAt(i + 1) === 61) {
    action = 'not'
    i += 2
  }
  else {
    const a = actionFromChar(opCode)
    if (a !== null && selector.charCodeAt(i + 1) === 61) {
      action = a as any
      i += 2
    }
  }
  if (action !== 'exists') {
    i = stripWS(selector, i)
    const q = selector.charCodeAt(i)
    if (q === 34 /* " */ || q === 39 /* ' */) {
      const end = findEndOfString(selector, i + 1, q)
      value = unescapeIfNeeded(selector.slice(i + 1, end))
      i = end + 1
    }
    else {
      const r = readName(selector, i)
      value = r.value
      i = r.end
    }
    i = stripWS(selector, i)
    const flag = selector.charCodeAt(i)
    if (flag === 105 /* i */ || flag === 73 /* I */) {
      ignoreCase = true
      i++
    }
    else if (flag === 115 /* s */ || flag === 83 /* S */) {
      ignoreCase = false
      i++
    }
  }
  if (selector.charCodeAt(i) !== 93 /* ] */)
    throw new Error('Expected ]')
  i++
  tokens.push({
    type: 'attribute',
    name: lowerCaseAttrs ? attribute.toLowerCase() : attribute,
    action,
    value,
    namespace: qualified.namespace,
    ignoreCase,
  })
  return i
}

function parsePseudo(selector: string, idx: number, tokens: Selector[]): number {
  if (selector.charCodeAt(idx + 1) === 58 /* : */) {
    let i = idx + 2
    const r = readName(selector, i)
    i = r.end
    const name = r.value.toLowerCase()
    let data: string | null = null
    if (selector.charCodeAt(i) === 40 /* ( */) {
      const end = findClose(selector, i)
      data = selector.slice(i + 1, end).trim()
      i = end + 1
    }
    tokens.push({ type: 'pseudo-element', name, data })
    return i
  }
  let i = idx + 1
  const r = readName(selector, i)
  i = r.end
  const name = r.value.toLowerCase()
  if (selector.charCodeAt(i) === 40 /* ( */) {
    const end = findClose(selector, i)
    let data = selector.slice(i + 1, end).trim()
    i = end + 1
    if (TEXT_PSEUDOS.has(name))
      data = unescapeIfNeeded(/^(["']).*\1$/s.test(data) ? data.slice(1, -1) : data)
    tokens.push({ type: 'pseudo', name, data })
  }
  else if (LEGACY_PSEUDO_ELEMENTS.has(name)) {
    tokens.push({ type: 'pseudo-element', name, data: null })
  }
  else {
    tokens.push({ type: 'pseudo', name, data: null })
  }
  return i
}

function addTraversal(tokens: Selector[], type: TraversalNode['type']): void {
  const last = tokens[tokens.length - 1]
  if (last?.type === 'descendant')
    tokens.pop()
  else if (last && isTraversal(last) && type !== 'descendant')
    throw new Error('Did not expect successive traversals.')
  else if (last && isTraversal(last))
    return
  tokens.push({ type })
}

function findEndOfString(selector: string, start: number, qCode: number): number {
  let i = start
  const len = selector.length
  while (i < len) {
    const c = selector.charCodeAt(i)
    if (c === 92 /* \ */) {
      i += 2
      continue
    }
    if (c === qCode)
      return i
    i++
  }
  throw new Error('Unterminated string')
}

// eslint-disable-next-line pickier/no-unused-vars
function findClose(selector: string, openParen: number): number {
  let depth = 1
  let i = openParen + 1
  const len = selector.length
  while (i < len) {
    const c = selector.charCodeAt(i)
    if (c === 92 /* \ */) { i += 2; continue }
    if (c === 34 /* " */ || c === 39 /* ' */) {
      i = findEndOfString(selector, i + 1, c) + 1
      continue
    }
    if (c === 40 /* ( */) depth++
    else if (c === 41 /* ) */) {
      depth--
      if (depth === 0) return i
    }
    i++
  }
  throw new Error('Unterminated parenthesis')
}
