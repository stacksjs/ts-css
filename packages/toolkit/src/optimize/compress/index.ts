/**
 * Run all compressors over the AST in place.
 *
 * Identifier ↔ Hash conversions happen only when the surrounding
 * declaration's property is known to accept a color (so `font-family: red`
 * isn't treated as a color, and `color: red` is). The list+item args
 * from the walker callback let us swap nodes in place without rebuilding
 * the parent list.
 */

import type { CssNode, List, ListItem } from '../../parse'
import { generate, Tokenizer, TokenType, walk } from '../../parse'
import { colorNameToHex, compressRgbToHex, hexToShortName, shortenHex } from './color'
import { compressNumber, isLengthUnit, roundNumberString } from './number'

export interface CompressOptions {
  /** Round numeric values to this many decimal places. `null` = no rounding. */
  floatPrecision?: number | null
}

const COLOR_PROPERTIES: ReadonlySet<string> = new Set([
  'color',
  'background',
  'background-color',
  'background-image',
  'border',
  'border-color',
  'border-top',
  'border-top-color',
  'border-right',
  'border-right-color',
  'border-bottom',
  'border-bottom-color',
  'border-left',
  'border-left-color',
  'border-block',
  'border-block-color',
  'border-block-start-color',
  'border-block-end-color',
  'border-inline',
  'border-inline-color',
  'border-inline-start-color',
  'border-inline-end-color',
  'outline',
  'outline-color',
  'caret-color',
  'fill',
  'stroke',
  'flood-color',
  'lighting-color',
  'stop-color',
  'column-rule',
  'column-rule-color',
  'text-decoration',
  'text-decoration-color',
  'text-emphasis',
  'text-emphasis-color',
  'text-shadow',
  'box-shadow',
  'accent-color',
  'scrollbar-color',
])

/**
 * Whether the walk is inside a `unicode-range` descriptor.
 *
 * `<urange>` is its own token in the spec, but the tokenizer splits it like
 * any other value: `U+0000-00FF` arrives as `Identifier("U")` then
 * `Number("+0000")` then `Dimension("-00", "FF")`, and `U+00A0` as a
 * Dimension with unit `A0`. Those fragments are not numbers, so no number
 * rule applies to them. Dropping the `+` gave `U0000-00FF`, which is not a
 * `<urange>` at all, so the browser threw away the whole declaration and
 * every Google Fonts `@font-face` loaded its full character set. Other rules
 * would have broken it differently -- `U+0-0` would lose a digit to the
 * negative-zero rule -- so the descriptor is left exactly as written.
 */
function inUnicodeRange(declaration: { property: string } | null | undefined): boolean {
  return declaration?.property.toLowerCase() === 'unicode-range'
}

/**
 * Functions that calculate, where a unitless `0` is a number and no length,
 * and functions that pass text on to somewhere that might.
 */
const KEEPS_UNITS: ReadonlySet<string> = new Set([
  'calc', '-webkit-calc', '-moz-calc', 'calc-size', 'min', 'max', 'clamp', 'round', 'mod', 'rem', 'progress',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'pow', 'sqrt', 'hypot', 'log', 'exp', 'abs', 'sign',
  'var', 'env', 'attr', 'if', 'style',
])

/** Functions where a name is a name, even in a color. */
const KEEPS_NAMES: ReadonlySet<string> = new Set(['env', 'attr', 'if', 'style', 'url'])

/**
 * Declarations where `0` and `0px` are not the same: `flex: 0` sets how much
 * an item grows, and `initial-value: 0` may not be of the type it is for.
 */
const KEEPS_ZERO_UNITS: ReadonlySet<string> = new Set(['flex', '-webkit-flex', '-ms-flex', 'initial-value'])

export function compressTree(ast: CssNode, options: CompressOptions = {}): void {
  const fp = options.floatPrecision ?? null
  /** How many functions around the current node do math. */
  let math = 0
  const shorten = (value: string, keepPlus: boolean): string => compressNumber(fp === null ? value : roundNumberString(value, fp), keepPlus)

  walk(ast, {
    enter(node, item, list) {
      const property = this.declaration?.property.toLowerCase()
      const inColor = property !== undefined && COLOR_PROPERTIES.has(property)
      switch (node.type) {
        case 'Number':
        case 'Percentage':
        case 'Dimension': {
          if (inUnicodeRange(this.declaration))
            return
          node.value = shorten(node.value, math > 0 || isAttached(item))
          // `@supports (height: 0dvh)` asks about the unit.
          if (node.type === 'Dimension' && node.value === '0' && math === 0 && property !== undefined && !KEEPS_ZERO_UNITS.has(property) && isLengthUnit(node.unit))
            node.unit = ''
          return
        }
        case 'Ratio':
          node.left.value = shorten(node.left.value, false)
          node.right.value = shorten(node.right.value, false)
          return
        case 'Hash': {
          // Anywhere else it may be an id, as in `@scope (#aabbcc)`.
          if (property === undefined)
            return
          const hex = shortenHex(`#${node.name}`)
          node.name = hex.slice(1)
          const name = inColor && item && list ? hexToShortName(hex) : null
          if (name)
            list!.replace(item!, list!.createItem({ type: 'Identifier', name, loc: node.loc }))
          return
        }
        case 'Identifier': {
          if (!item || !list || !inColor || (this.function?.type === 'Function' && KEEPS_NAMES.has(this.function.name.toLowerCase())))
            return
          const hex = colorNameToHex(node.name)
          if (hex)
            list.replace(item, list.createItem({ type: 'Hash', name: hex.slice(1), loc: node.loc }))
          return
        }
        case 'Raw':
          node.value = compressRaw(node.value)
          return
        case 'Function':
          if (keepsUnits(node.name))
            math++
          return
        case 'PseudoClassSelector':
          // `2n+1` is no number to shorten.
          if (node.children && !(node.children.head?.data.type === 'SelectorList'))
            return walk.skip
      }
    },
    leave(node, item, list) {
      if (node.type === 'Parentheses')
        compactComparisons(node.children)
      if (node.type !== 'Function')
        return
      if (keepsUnits(node.name))
        math--
      const name = node.name.toLowerCase()
      if ((name !== 'rgb' && name !== 'rgba') || !item || !list || !this.declaration)
        return
      const hex = compressRgbToHex(generate(node))
      if (!hex.startsWith('#'))
        return
      const short = COLOR_PROPERTIES.has(this.declaration.property.toLowerCase()) ? hexToShortName(hex) : null
      list.replace(item, list.createItem(short
        ? { type: 'Identifier', name: short, loc: node.loc }
        : { type: 'Hash', name: hex.slice(1), loc: node.loc }))
    },
  })
}

function keepsUnits(name: string): boolean {
  return name.startsWith('--') || KEEPS_UNITS.has(name.toLowerCase())
}

/** Whether a number directly follows something, as in `U+26`. */
function isAttached(item: ListItem<CssNode> | null): boolean {
  const before = item?.prev?.data
  return before !== undefined && before.type !== 'WhiteSpace' && !(before.type === 'Operator' && (before.value === ',' || before.value === '/'))
}

/** `(width >= 1px)` → `(width>=1px)`. */
function compactComparisons(list: List<CssNode>): void {
  const compares = (item: ListItem<CssNode> | null): boolean => item?.data.type === 'Operator' && '<>='.includes(item.data.value)
  list.forEach((node, item) => {
    if (node.type === 'WhiteSpace' && (compares(item.prev) || compares(item.next)))
      list.remove(item)
  })
}

/**
 * Text that was not parsed, such as the value of a custom property, without
 * its comments and with one space for many.
 */
function compressRaw(text: string): string {
  const { types, starts, ends, count } = new Tokenizer(text)
  let out = ''
  let gap: '' | ' ' | '/**/' = ''
  for (let i = 0; i < count; i++) {
    const type = types[i]! as TokenType
    if (type === TokenType.EOF)
      break
    if (type === TokenType.WhiteSpace) {
      gap = ' '
      continue
    }
    if (type === TokenType.Comment) {
      // Nothing but a comment may be what separates two names.
      gap ||= '/**/'
      continue
    }
    if (out && !out.endsWith('\n'))
      out += gap
    gap = ''
    out += text.slice(starts[i]!, ends[i]!)
    // Without the line break, a string that nothing closes would go on, and
    // a backslash would escape what follows.
    if (type === TokenType.BadString || (type === TokenType.Delim && out.endsWith('\\')))
      out += '\n'
  }
  return out
}
