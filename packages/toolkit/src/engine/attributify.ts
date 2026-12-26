/** Utilities written as attributes: `<div tc-p="4 md:8" tc-hover:bg="blue-600" tc-flex>`. */
import type { AttributifyConfig } from './types'
import { isVariantName } from './variants'

const HTML_ATTRIBUTES = [
  'class', 'className', 'style', 'id', 'name', 'type', 'value', 'href', 'src', 'alt', 'title', 'role', 'for',
  'action', 'method', 'target', 'rel', 'placeholder', 'disabled', 'checked', 'selected', 'readonly', 'required',
  'maxlength', 'minlength', 'pattern', 'autocomplete', 'autofocus', 'tabindex', 'contenteditable', 'draggable',
  'spellcheck', 'lang', 'dir', 'hidden', 'slot', 'part', 'is', 'key', 'ref',
]

/** The end of a tag's name, then each attribute: its name, and its value in one of three forms. */
const TAG = /<[a-z][^\s>]*/gi
const ATTRIBUTE = /[\s/]*([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/y

/**
 * Extract classes from attributify syntax
 * e.g., <div tc-flex tc-items-center tc-bg="blue-500" tc-p="4">
 * Returns classes like: flex, items-center, bg-blue-500, p-4
 *
 * Also supports variants, in the name or before a value:
 * e.g., <div tc-hover:bg="blue-600" tc-p="4 md:8">
 * Returns classes like: hover:bg-blue-600, p-4, md:p-8
 */
export function extractAttributifyClasses(content: string, config?: AttributifyConfig): Set<string> {
  const classes = new Set<string>()
  if (!config?.enabled)
    return classes

  const prefix = config.prefix ?? 'tc-'
  const ignored = config.ignoreAttributes ?? HTML_ATTRIBUTES
  TAG.lastIndex = 0
  for (let tag = TAG.exec(content); tag !== null; tag = TAG.exec(content)) {
    ATTRIBUTE.lastIndex = TAG.lastIndex
    for (let attribute = ATTRIBUTE.exec(content); attribute !== null; attribute = ATTRIBUTE.exec(content)) {
      TAG.lastIndex = ATTRIBUTE.lastIndex
      if (attribute[1]!.startsWith(prefix))
        add(classes, attribute[1]!.slice(prefix.length), attribute[2] ?? attribute[3] ?? attribute[4], ignored)
    }
  }
  return classes
}

function add(classes: Set<string>, name: string, value: string | undefined, ignored: string[]): void {
  const split = name.lastIndexOf(':') + 1
  const variants = name.slice(0, split)
  const utility = name.slice(split)
  if (!/^[a-z]/i.test(utility) || isIgnored(utility, ignored))
    return
  // Without a prefix, `v-bind:p` and `xlink:href` are attributes too.
  if (!variants.split(':').slice(0, -1).every(isVariantName))
    return
  if (value === undefined) {
    classes.add(name)
    return
  }
  for (const word of value.split(/\s+/)) {
    // `p="md:8"` is `md:p-8`.
    const colon = word.indexOf(':')
    const inner = colon !== -1 && isVariantName(word.slice(0, colon)) ? word.slice(0, colon + 1) : ''
    const [, important, sign, text] = /^(!?)(-?)(.*)$/s.exec(word.slice(inner.length))!
    if (text !== '')
      classes.add(`${variants}${inner}${important}${sign}${utility}-${text}`)
  }
}

function isIgnored(name: string, ignored: string[]): boolean {
  return /^(?:on|data-|aria-)/.test(name)
    || ignored.some(pattern => pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern)
}
