/**
 * Selector AST → string. Inverse of `parse`.
 */

import type { Selector } from './types'

const COMBINATORS: Record<string, string> = {
  child: ' > ',
  parent: ' < ',
  sibling: ' ~ ',
  adjacent: ' + ',
  descendant: ' ',
  'column-combinator': ' || ',
}

interface Frame { groups: Selector[][], group: number, index: number }

// Nested selector lists (`:is(…)`) are walked with an explicit stack, not
// recursion, so a deeply nested AST cannot overflow the call stack (the
// css-what 8.0.0 advisory GHSA-9j36-46c5-8qff applies to this port).
export function stringify(selector: Selector[][]): string {
  let out = ''
  const stack: Frame[] = [{ groups: selector, group: 0, index: 0 }]
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!
    if (frame.group === frame.groups.length) {
      stack.pop()
      if (stack.length > 0)
        out += ')'
      continue
    }
    const tokens = frame.groups[frame.group]!
    if (frame.index === tokens.length) {
      frame.index = 0
      if (++frame.group < frame.groups.length)
        out += ', '
      continue
    }
    const token = tokens[frame.index++]!
    if (token.type === 'pseudo' && Array.isArray(token.data)) {
      out += `:${escapeIdent(token.name)}(`
      stack.push({ groups: token.data as Selector[][], group: 0, index: 0 })
      continue
    }
    out += stringifyOne(token)
  }
  return out
}

function stringifyOne(token: Selector): string {
  switch (token.type) {
    case 'tag': return `${nsPrefix(token.namespace)}${escapeIdent(token.name)}`
    case 'universal': return `${nsPrefix(token.namespace)}*`
    case 'attribute': {
      if (token.name === 'id' && token.action === 'equals' && token.ignoreCase === 'quirks' && !token.namespace)
        return `#${escapeIdent(token.value)}`
      if (token.name === 'class' && token.action === 'element' && token.ignoreCase === 'quirks' && !token.namespace)
        return `.${escapeIdent(token.value)}`
      let out = `[${nsPrefix(token.namespace)}${escapeIdent(token.name)}`
      if (token.action !== 'exists') {
        const op = ACTION_OP[token.action] ?? '='
        out += op
        out += `"${escapeString(token.value)}"`
        if (token.ignoreCase === true)
          out += ' i'
        else if (token.ignoreCase === false)
          out += ' s'
      }
      out += ']'
      return out
    }
    case 'pseudo':
      // A selector-list argument is handled by the stack in `stringify`.
      if (token.data === null)
        return `:${escapeIdent(token.name)}`
      // The parser took these out of their quotes.
      return token.name === 'contains' || token.name === 'icontains'
        ? `:${token.name}("${escapeString(token.data as string)}")`
        : `:${escapeIdent(token.name)}(${token.data})`
    case 'pseudo-element':
      return token.data === null ? `::${escapeIdent(token.name)}` : `::${escapeIdent(token.name)}(${token.data})`
    case 'descendant':
    case 'child':
    case 'parent':
    case 'sibling':
    case 'adjacent':
    case 'column-combinator':
      return COMBINATORS[token.type] ?? ' '
  }
  return ''
}

// eslint-disable-next-line pickier/no-unused-vars
const ACTION_OP: Record<string, string> = {
  equals: '=',
  element: '~=',
  start: '^=',
  end: '$=',
  any: '*=',
  not: '!=',
  hyphen: '|=',
}

function nsPrefix(ns: string | null): string {
  if (ns === null)
    return ''
  if (ns === '')
    return '|'
  return ns === '*' ? '*|' : `${escapeIdent(ns)}|`
}

function hexEscape(code: number): string {
  return `\\${code === 0 ? 'fffd' : code.toString(16)} `
}

function isControl(code: number): boolean {
  return code <= 0x1F || code === 0x7F
}

// Valid CSS identifier chars: ASCII letters, digits, `-`, `_`, and U+00B0
// upward (the range the parser reads as name characters). Anything else is
// backslash-escaped; control characters, a leading digit, a digit after a
// leading `-`, and a lone `-` take a hex escape, since a backslash alone
// would not read back as the same identifier (GHSA-4x64-245j-54h4).
function escapeIdent(name: string): string {
  let out = ''
  let last = 0
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    const isDigit = c >= 0x30 && c <= 0x39
    let escaped: string | undefined
    if (isControl(c) || (isDigit && (i === 0 || (i === 1 && name.charCodeAt(0) === 0x2D))) || (i === 0 && c === 0x2D && name.length === 1))
      escaped = hexEscape(c)
    else if (!(isDigit || (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || c === 0x5F || c === 0x2D || c >= 0xB0))
      escaped = `\\${name[i]}`
    if (escaped !== undefined) {
      out += name.slice(last, i) + escaped
      last = i + 1
    }
  }
  return last === 0 ? name : out + name.slice(last)
}

// Contents of a double-quoted string: `\` and `"` take a backslash, control
// characters a hex escape (a raw newline would end the string).
function escapeString(value: string): string {
  let out = ''
  let last = 0
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    const escaped = isControl(c) ? hexEscape(c) : (c === 0x5C || c === 0x22) ? `\\${value[i]}` : undefined
    if (escaped !== undefined) {
      out += value.slice(last, i) + escaped
      last = i + 1
    }
  }
  return last === 0 ? value : out + value.slice(last)
}
