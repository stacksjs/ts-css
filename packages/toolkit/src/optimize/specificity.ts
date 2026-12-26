/**
 * Compute CSS selector specificity per https://www.w3.org/TR/selectors-4/#specificity-rules.
 *
 * Returns an `[a, b, c]` tuple where:
 *   a = id selectors
 *   b = class / attribute / pseudo-class selectors
 *   c = type / pseudo-element selectors
 *
 * Accepts either:
 *   - a css-tree-style `Selector` / `SelectorList` AST node (csso shape), OR
 *   - a `Selector[][]` returned by `cssWhat.parse(string)` — so callers
 *     can pipe `cssWhat.parse(...)` straight into `syntax.specificity(...)`.
 */

import type { CssNode } from '../parse'
import { generate } from '../parse'
import type { Selector as WhatSelector } from '../what'
import { parse as parseSelector } from '../what'

export type Specificity = [number, number, number]

export function specificity(input: CssNode | WhatSelector[][] | WhatSelector[] | string): Specificity {
  const result: Specificity = [0, 0, 0]

  if (typeof input === 'string') {
    const ast = parseSelector(input)
    visitWhat(ast, result)
    return result
  }

  if (Array.isArray(input)) {
    if (input.length === 0)
      return result
    // distinguish Selector[][] from Selector[]
    if (Array.isArray(input[0]))
      visitWhat(input as WhatSelector[][], result)
    else
      visitWhatGroup(input as WhatSelector[], result)
    return result
  }

  visit(input, result)
  return result
}

// ---- css-tree shape ----

function visit(node: CssNode, result: Specificity): void {
  switch (node.type) {
    case 'IdSelector':
      result[0]++
      return
    case 'ClassSelector':
    case 'AttributeSelector':
      result[1]++
      return
    case 'TypeSelector':
      if (!node.name.endsWith('*'))
        result[2]++
      return
    case 'PseudoClassSelector': {
      const name = node.name.toLowerCase()
      if (name === 'is' || name === 'matches' || name === '-moz-any' || name === '-webkit-any' || name === 'not' || name === 'has') {
        if (node.children) {
          const selectors: CssNode[] = []
          for (const inner of node.children as Iterable<CssNode>) {
            if (inner.type === 'SelectorList' && 'children' in inner && inner.children) {
              for (const s of inner.children as Iterable<CssNode>)
                selectors.push(s)
            }
            else if (inner.type === 'Selector') {
              selectors.push(inner)
            }
          }
          let max: Specificity = [0, 0, 0]
          for (const sel of selectors) {
            const s = specificity(sel)
            if (compareSpec(s, max) > 0)
              max = s
          }
          result[0] += max[0]
          result[1] += max[1]
          result[2] += max[2]
        }
        return
      }
      if (name === 'where')
        return
      // CSS 2 wrote these pseudo-elements with one colon.
      if (name === 'before' || name === 'after' || name === 'first-line' || name === 'first-letter') {
        result[2]++
        return
      }
      result[1]++
      if (node.children)
        addArgument(name, generate({ type: 'Value', children: node.children, loc: null }), result)
      return
    }
    case 'PseudoElementSelector':
      result[2]++
      if (node.children)
        addArgument(node.name.toLowerCase(), generate({ type: 'Value', children: node.children, loc: null }), result)
      return
    case 'Selector':
    case 'SelectorList':
    case 'AtrulePrelude':
      if ('children' in node && node.children) {
        for (const child of node.children as Iterable<CssNode>)
          visit(child, result)
      }
      return
    case 'NestingSelector':
      return
  }
}

// ---- css-what shape (Selector[][] or Selector[]) ----
//
// css-what's `Selector` is one of:
//   { type: 'tag' | 'universal' | 'attribute' | 'pseudo' | 'pseudo-element'
//       | 'descendant' | 'child' | 'parent' | 'sibling' | 'adjacent' | 'column-combinator',
//     … }
//
// For specificity, *only* attribute/pseudo/tag matter — combinators are
// ignored. `:is`/`:not`/`:has`/`:matches` take the max of their args.

function visitWhat(groups: WhatSelector[][], result: Specificity): void {
  // Each top-level group is one comma-separated selector. css-tree-style
  // specificity is computed per-selector; for SelectorList (`a, b`) we
  // sum across all groups (matches csso behaviour).
  for (const g of groups)
    visitWhatGroup(g, result)
}

function visitWhatGroup(tokens: WhatSelector[], result: Specificity): void {
  for (const t of tokens) {
    switch (t.type) {
      case 'tag':
        if (t.name !== '*')
          result[2]++
        break
      case 'attribute':
        // `#bar` is an attribute selector too, which only its `quirks` tells
        // from `[id="bar"]`.
        if (t.name === 'id' && t.action === 'equals' && t.ignoreCase === 'quirks')
          result[0]++
        else
          result[1]++
        break
      case 'pseudo': {
        const name = t.name.toLowerCase()
        if (name === 'is' || name === 'matches' || name === 'not' || name === 'has' || name === '-moz-any' || name === '-webkit-any') {
          // data is Selector[][] when parsed by css-what's selector-list pseudos
          if (Array.isArray(t.data)) {
            let max: Specificity = [0, 0, 0]
            for (const inner of t.data as WhatSelector[][]) {
              const s: Specificity = [0, 0, 0]
              visitWhatGroup(inner, s)
              if (compareSpec(s, max) > 0)
                max = s
            }
            result[0] += max[0]
            result[1] += max[1]
            result[2] += max[2]
          }
          break
        }
        if (name === 'where')
          break
        result[1]++
        if (typeof t.data === 'string')
          addArgument(name, t.data, result)
        break
      }
      case 'pseudo-element':
        result[2]++
        if (t.data !== null)
          addArgument(t.name, t.data, result)
        break
      // combinators don't contribute to specificity
    }
  }
}

/**
 * Some pseudos count what is in their parentheses too: the most specific
 * selector after the `of` in `:nth-child(2n of .a, #b)`, or all there is in
 * `:host(.a)` and `::slotted(.a)`.
 */
function addArgument(name: string, text: string, result: Specificity): void {
  const selector = name === 'nth-child' || name === 'nth-last-child'
    ? /\sof\s+([^]+)$/i.exec(text)?.[1]
    : name === 'host' || name === 'host-context' || name === 'slotted' ? text : undefined
  if (!selector)
    return
  let max: Specificity = [0, 0, 0]
  for (const group of parseSelector(selector)) {
    const s: Specificity = [0, 0, 0]
    visitWhatGroup(group, s)
    if (compareSpec(s, max) > 0)
      max = s
  }
  max.forEach((count, i) => result[i]! += count)
}

function compareSpec(a: Specificity, b: Specificity): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i])
      return a[i]! - b[i]!
  }
  return 0
}

export function specificityToString(s: Specificity): string {
  return s.join(',')
}
