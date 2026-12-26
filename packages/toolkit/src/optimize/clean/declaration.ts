/**
 * Within a block, drop declarations that another one of the same property
 * always replaces. A value that only some browsers know replaces nothing:
 * the one before it is what the others use, as in
 * `height: 100vh; height: 100dvh`.
 */

import type { CssNode, Declaration, List, ListItem } from '../../parse'
import { generate, walk } from '../../parse'

export function dedupeDeclarations(ast: CssNode): void {
  walk(ast, (node) => {
    if ((node.type !== 'Block' && node.type !== 'DeclarationList') || node.children.head === node.children.tail)
      return
    dedupe(node.children)
  })
}

function dedupe(list: List<CssNode>): void {
  const seen = new Map<string, { item: ListItem<CssNode>, declaration: Declaration }[]>()
  list.forEach((node, item) => {
    if (node.type !== 'Declaration')
      return
    const key = node.property.startsWith('--') ? node.property : node.property.toLowerCase()
    const earlier = seen.get(key)
    if (!earlier) {
      seen.set(key, [{ item, declaration: node }])
      return
    }
    if (!node.important && earlier.some(({ declaration }) => declaration.important && isUniversal(declaration))) {
      list.remove(item)
      return
    }
    const universal = isUniversal(node)
    const value = generate(node.value)
    const kept = earlier.filter((other) => {
      const replaced = (node.important || !other.declaration.important) && (universal || generate(other.declaration.value) === value)
      if (replaced)
        list.remove(other.item)
      return !replaced
    })
    seen.set(key, [...kept, { item, declaration: node }])
  })
}

/** Units every browser has. */
const UNITS: ReadonlySet<string> = new Set(['', 'px', 'em', 'rem', 'ex', 'pt', 'pc', 'in', 'cm', 'mm', 's', 'ms', 'deg'])

/** Values every browser has, for whatever property takes them. */
const KEYWORDS: ReadonlySet<string> = new Set([
  'none', 'auto', 'inherit', 'normal', 'hidden', 'visible', 'collapse', 'scroll',
  'block', 'inline', 'inline-block', 'absolute', 'relative', 'fixed', 'static',
  'left', 'right', 'center', 'top', 'bottom', 'middle', 'baseline', 'both', 'justify',
  'solid', 'dashed', 'dotted', 'double', 'bold', 'italic', 'underline', 'uppercase', 'lowercase', 'capitalize',
  'nowrap', 'pre', 'pointer', 'default', 'transparent',
  'aqua', 'black', 'blue', 'fuchsia', 'gray', 'green', 'lime', 'maroon', 'navy', 'olive', 'orange', 'purple',
  'red', 'silver', 'teal', 'white', 'yellow',
])

function isUniversal(declaration: Declaration): boolean {
  // Any text is a custom property's value.
  if (declaration.property.startsWith('--'))
    return true
  const { value } = declaration
  if (value.type !== 'Value' || value.children.isEmpty)
    return false
  return !value.children.some((node) => {
    switch (node.type) {
      case 'WhiteSpace':
      case 'Number':
      case 'Percentage':
        return false
      case 'Hash':
        return node.name.length !== 3 && node.name.length !== 6
      case 'Dimension':
        return !UNITS.has(node.unit.toLowerCase())
      case 'Identifier':
        return !KEYWORDS.has(node.name.toLowerCase())
      default:
        return true
    }
  })
}
