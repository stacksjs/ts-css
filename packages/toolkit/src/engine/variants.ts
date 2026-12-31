import type { CssConfig } from './types'
import { bracketed, isSelfContained, splitTopLevel } from './arbitrary'
import { formatNumber } from './format'
import { table } from './table'

/**
 * What each variant adds to a rule: a selector, or an at-rule around it.
 *
 * A variant that means nothing, or that the config switches off, makes the
 * whole class mean nothing. A rule without its condition would always apply,
 * which is the opposite of what was asked for.
 */

/** Pseudo-classes and pseudo-elements that go straight after the element. */
const VARIANT_SELECTORS: Record<string, string> = table({
  'hover': ':hover',
  'focus': ':focus',
  'active': ':active',
  'disabled': ':disabled',
  'visited': ':visited',
  'checked': ':checked',
  'focus-within': ':focus-within',
  'focus-visible': ':focus-visible',
  // Positional
  'first': ':first-child',
  'last': ':last-child',
  'odd': ':nth-child(odd)',
  'even': ':nth-child(even)',
  'first-of-type': ':first-of-type',
  'last-of-type': ':last-of-type',
  'only': ':only-child',
  'only-of-type': ':only-of-type',
  // Pseudo-elements
  'before': '::before',
  'after': '::after',
  'marker': '::marker',
  'placeholder': '::placeholder',
  'selection': '::selection',
  'file': '::file-selector-button',
  'first-letter': '::first-letter',
  'first-line': '::first-line',
  'backdrop': '::backdrop',
  'details-content': '::details-content',
  // Form state
  'required': ':required',
  'valid': ':valid',
  'invalid': ':invalid',
  'read-only': ':read-only',
  'autofill': ':autofill',
  // These two only match once the user has interacted, unlike :valid and
  // :invalid, which match an untouched empty required field.
  'user-valid': ':user-valid',
  'user-invalid': ':user-invalid',
  'in-range': ':in-range',
  'out-of-range': ':out-of-range',
  'placeholder-shown': ':placeholder-shown',
  'enabled': ':enabled',
  'indeterminate': ':indeterminate',
  'default': ':default',
  'optional': ':optional',
  // All three ways an element can be open: the attribute on <details> and
  // <dialog>, a shown popover, and an expanded <select>.
  'open': ':is([open], :popover-open, :open)',
  'closed': ':not(:is([open], :popover-open, :open))',
  'empty': ':empty',
  'target': ':target',
  // The attribute makes everything beneath the element inert as well.
  'inert': ':is([inert], [inert] *)',
})

/**
 * `pointer-*` describes the primary input device and `any-pointer-*` whether
 * any available device matches: a laptop with a touchscreen is `pointer-fine`
 * but also `any-pointer-coarse`.
 */
const FIXED_MEDIA: Record<string, string> = table({
  'pointer-none': '(pointer: none)',
  'pointer-coarse': '(pointer: coarse)',
  'pointer-fine': '(pointer: fine)',
  'any-pointer-none': '(any-pointer: none)',
  'any-pointer-coarse': '(any-pointer: coarse)',
  'any-pointer-fine': '(any-pointer: fine)',
  'inverted-colors': '(inverted-colors: inverted)',
  'noscript': '(scripting: none)',
  'print': 'print',
  'motion-safe': '(prefers-reduced-motion: no-preference)',
  'motion-reduce': '(prefers-reduced-motion: reduce)',
  'contrast-more': '(prefers-contrast: more)',
  'contrast-less': '(prefers-contrast: less)',
  'landscape': '(orientation: landscape)',
  'portrait': '(orientation: portrait)',
  'forced-colors': '(forced-colors: active)',
})

const OTHER_VARIANTS: ReadonlySet<string> = new Set([
  'sm', 'md', 'lg', 'xl', '2xl', 'dark', 'light', 'rtl', 'ltr', 'starting', '*', '**', 'group', 'peer',
])

/** `group-hover`, `data-[state=open]`, `max-md`. None of these start the name of a utility. */
const VARIANT_FAMILY = /^(?:@|\[|(?:group|peer|has|not|in|aria|data|supports|nth|max|min)-)/

/**
 * Whether `name` is one of the built-in variants, for telling `hover:p` from
 * `bg:black` where both mean something.
 */
export function isVariantName(name: string): boolean {
  return name in VARIANT_SELECTORS || name in FIXED_MEDIA || OTHER_VARIANTS.has(name) || VARIANT_FAMILY.test(name)
}

/** Longest first: `nth-last-of-type-2` is not `nth-last-` with `of-type-2`. */
const NTH_FUNCTIONS: [string, string][] = [
  ['nth-last-of-type-', 'nth-last-of-type'],
  ['nth-of-type-', 'nth-of-type'],
  ['nth-last-', 'nth-last-child'],
  ['nth-', 'nth-child'],
]

/** In front of a condition that is excluded, for browsers without `not (...)`. */
const NOT_ALL = 'not all and '

const MEDIA_LENGTH = /^(?:(?:\d+\.?\d*|\.\d+)(?:px|r?em|ch|ex|vw|vh|vmin|vmax|[sld]vw|cm|mm|in|pt|pc)|(?:calc|var|min|max|clamp)\(.+\))$/i

/** Where the element goes in a selector. It cannot be part of a class name. */
const HOST = '\0'

/** A pseudo-element nothing but the listed selectors can follow. */
const AFTER_PSEUDO_ELEMENT: Record<string, RegExp> = table({
  '::before': /^::marker$/,
  '::after': /^::marker$/,
  '::placeholder': /^$/,
  '::marker': /^$/,
  '::backdrop': /^$/,
  '::selection': /^$/,
  '::first-letter': /^$/,
  '::first-line': /^$/,
  '::file-selector-button': /^:(?:hover|focus|active|focus-visible|focus-within)$/,
})

/** What the utility styles: `base`, or the pseudo-element `pseudo` of it. */
interface Target {
  base: string
  pseudo: string
}

/** Everything a list of variants adds, for any element they are put on. */
export interface VariantChain {
  /** The at-rules around the rule, outermost first. */
  atRules: string[]
  /**
   * The complete selector for `host`. `pseudoElement` and `child` are what the
   * utility itself styles: the placeholder, or the children `space-x-4` puts
   * its margin on. Undefined when no element can match.
   */
  selector: (host: string, pseudoElement?: string, child?: string) => string | undefined
}

/** `config.variants` with `name` switched off. One it does not list is on. */
function isEnabled(config: CssConfig, name: string): boolean {
  return config.variants?.[name as keyof CssConfig['variants']] !== false
}

/** Bound cache growth in long-lived dev/SSR processes. */
const MAX_VARIANT_CACHE_ENTRIES = 10_000

/** Valid CSS `<custom-ident>` for `@container <name>`, excluding reserved keywords. */
const CONTAINER_NAME_RE = /^[a-zA-Z_-][\w-]*$/
const RESERVED_CONTAINER_NAMES = new Set(['none', 'and', 'not', 'or'])

/** Resolves variants against one config. */
export class VariantResolver {
  private readonly chains = new Map<string, VariantChain | null>()

  constructor(
    private readonly config: CssConfig,
    private readonly screens: Map<string, string>,
    private readonly containers: Map<string, string>,
  ) {}

  /** The chain for `variants`, outermost first, or undefined when one of them means nothing. */
  resolve(variants: string[]): VariantChain | undefined {
    const key = variants.length === 1 ? variants[0] : variants.join(':')
    let chain = this.chains.get(key)
    if (chain === undefined) {
      const builder = new ChainBuilder(this.config, this.screens, this.containers)
      chain = variants.every(variant => builder.apply(variant)) ? builder.finish() : null
      if (this.chains.size >= MAX_VARIANT_CACHE_ENTRIES) {
        const first = this.chains.keys().next().value
        if (first !== undefined)
          this.chains.delete(first)
      }
      this.chains.set(key, chain)
    }
    return chain ?? undefined
  }
}

class ChainBuilder {
  /**
   * What the utility styles. An arbitrary variant such as `[&_a,&_p]` makes it
   * several things, and what follows applies to each.
   */
  private targets: Target[] = [{ base: HOST, pseudo: '' }]
  /** Further conditions on the host. */
  private conditions = ''
  // What the rule asks about outside the element. The theme is outermost, on
  // the root; an ancestor condition sits inside it; a peer is the element's
  // sibling, so it goes next to the element.
  private theme = ''
  private ancestor = ''
  private sibling = ''
  private readonly media: string[] = []
  private readonly supports: string[] = []
  private readonly containerQueries: string[] = []
  private readonly otherAtRules: string[] = []
  private startingStyle = false

  constructor(
    private readonly config: CssConfig,
    private readonly screens: Map<string, string>,
    private readonly containers: Map<string, string>,
  ) {}

  /** Whether `variant` means something. */
  apply(variant: string): boolean {
    const inner = bracketed(variant)
    if (inner !== undefined)
      return this.applyArbitrary(spaced(inner))
    if (variant.startsWith('@'))
      return push(this.containerQueries, containerQuery(this.containers, variant.slice(1), false))

    const breakpoint = breakpointCondition(this.screens, variant)
    if (breakpoint !== undefined)
      return isEnabled(this.config, 'responsive') && push(this.media, breakpoint)

    // Before the families: `in-range` is not `in-*`.
    const suffix = VARIANT_SELECTORS[variant]
    if (suffix !== undefined)
      return isEnabled(this.config, variant) && this.append(suffix)

    const family = /^(not|nth|in|group|peer|has|aria|data|supports)([-/])(.*)$/s.exec(variant)
    if (family)
      return this.applyFamily(variant, family[1], family[2] === '/', family[3])

    if (!isEnabled(this.config, variant))
      return false
    switch (variant) {
      // `:is()` keeps the class's own specificity, so `*:p-2` does not outrank
      // a `p-4` set directly on the child.
      case '*':
        return this.wrap(' > *')
      case '**':
        return this.wrap(' *')
      // The element that declares the direction has to match too, which a
      // plain descendant selector would not do.
      case 'rtl':
      case 'ltr':
        return this.append(`:is([dir="${variant}"], [dir="${variant}"] *)`)
      case 'dark':
      case 'light':
        if (this.config.darkMode === 'media')
          return push(this.media, `(prefers-color-scheme: ${variant})`)
        this.theme = `.${variant} `
        return true
      case 'starting':
        this.startingStyle = true
        return true
      default:
        return push(this.media, FIXED_MEDIA[variant])
    }
  }

  finish(): VariantChain {
    const prefix = this.theme + this.ancestor + this.sibling
    const { conditions } = this
    const targets = this.targets.map(({ base, pseudo }) => ({ parts: base.split(HOST), pseudo }))
    return {
      atRules: this.atRules(),
      selector(host, pseudoElement = '', child) {
        const selectors: string[] = []
        for (const { parts, pseudo } of targets) {
          // `space-x-4` styles children, which a pseudo-element does not have.
          if (pseudo !== '' && (child !== undefined || (pseudoElement !== '' && !canFollow(pseudo, pseudoElement))))
            return undefined
          selectors.push(`${prefix}${parts.join(host + conditions)}${pseudo}${pseudoElement}${child === undefined ? '' : ` ${child}`}`)
        }
        return selectors.join(', ')
      },
    }
  }

  private atRules(): string[] {
    // A media type has to come before the features it is combined with, and
    // only one of them fits into a query.
    const types: string[] = []
    const features: string[] = []
    const separate: string[] = []
    for (const condition of this.media) {
      if (!canCombine(condition))
        separate.push(condition)
      else if (condition.startsWith('('))
        features.push(condition)
      else
        (types.length === 0 ? types : separate).push(condition)
    }
    const combined = [...types, ...features].join(' and ')
    return [
      ...[combined, ...separate].filter(Boolean).map(condition => `@media ${condition}`),
      ...this.supports.map(condition => `@supports ${condition}`),
      ...this.containerQueries,
      ...this.otherAtRules,
      ...(this.startingStyle ? ['@starting-style'] : []),
    ]
  }

  private applyFamily(variant: string, family: string, named: boolean, rest: string): boolean {
    if (named && family !== 'group' && family !== 'peer')
      return false
    if (family !== 'nth' && !isEnabled(this.config, family))
      return false
    switch (family) {
      case 'not':
        return this.applyNegation(rest)
      case 'nth':
        return this.append(nthSelector(variant))
      case 'has':
        return this.append(hasCondition(rest))
      case 'aria':
      case 'data':
        return this.append(attributeCondition(family, rest))
      case 'supports':
        return push(this.supports, supportsCondition(rest))
      // `:where()` adds no specificity, so `in-focus:underline` does not
      // outrank a plain `underline` the way a descendant selector would.
      case 'in': {
        const condition = elementCondition(rest, '*')
        return condition !== undefined && this.applyAncestor(`:where(${condition})`)
      }
      default:
        return this.applyMarker(family, rest, named)
    }
  }

  /**
   * Put a condition after everything so far. Where that is a pseudo-element
   * the condition cannot follow, it is about the element instead:
   * `before:hover:underline` is `:hover::before`.
   */
  private append(suffix: string | undefined): boolean {
    if (suffix === undefined)
      return false
    const targets: Target[] = []
    for (const { base, pseudo } of this.targets) {
      if (pseudo !== '' && canFollow(pseudo, suffix))
        targets.push({ base, pseudo: pseudo + suffix })
      else if (!suffix.startsWith('::'))
        targets.push({ base: base + suffix, pseudo })
      else if (pseudo === '')
        targets.push({ base, pseudo: suffix })
      else
        return false
    }
    this.targets = targets
    return true
  }

  private wrap(children: string): boolean {
    // A pseudo-element has no children.
    if (this.targets.some(target => target.pseudo !== ''))
      return false
    this.targets = this.targets.map(({ base }) => ({ base: `:is(${base}${children})`, pseudo: '' }))
    return true
  }

  /**
   * Require `ancestor` around the host. The first one goes in front; which of
   * several is inside the other is unknown, so the rest are conditions.
   */
  private applyAncestor(ancestor: string): boolean {
    if (this.ancestor === '')
      this.ancestor = `${ancestor} `
    else
      this.conditions += `:is(${ancestor} *)`
    return true
  }

  /** `[&_p]`, `[@media(hover)]` or `[@supports(display:grid)]`. */
  private applyArbitrary(inner: string): boolean {
    // A brace would start the block early.
    if (/[{};]/.test(inner) || !isSelfContained(inner))
      return false
    if (inner.startsWith('@')) {
      const [, name, prelude] = /^@([\w-]*)\s*(.*)$/s.exec(inner)!
      if (name === 'media')
        return push(this.media, prelude.trim())
      return name !== '' && push(this.otherAtRules, `@${name} ${prelude}`.trim())
    }

    const targets: Target[] = []
    for (const part of splitTopLevel(inner, ',')) {
      const pattern = part.trim()
      // It would style something that has nothing to do with the class.
      if (!pattern.includes('&'))
        return false
      const own = splitPseudoElement(pattern)
      for (const { base, pseudo } of this.targets) {
        const next = { base: own.base.replaceAll('&', base), pseudo: pseudo + own.pseudo }
        // Of a pseudo-element, nothing can be the parent or the sibling.
        if (pseudo !== '' && (/[\s>+~]/.test(own.base.slice(own.base.lastIndexOf('&'))) || (own.pseudo !== '' && !canFollow(pseudo, own.pseudo))))
          return false
        targets.push(next)
      }
    }
    this.targets = targets
    return true
  }

  /** `group-hover`, `group-hover/name`, `group/name`, and the same for peers. */
  private applyMarker(marker: string, rest: string, named: boolean): boolean {
    const [token, name] = named ? ['', rest] : splitName(rest)
    const condition = named ? '' : elementCondition(token, '')
    if (condition === undefined || (named && name === ''))
      return false
    const element = `.${marker}${name ? `\\/${escapeClass(name)}` : ''}${condition}`
    if (marker === 'group')
      return this.applyAncestor(element)
    if (this.sibling === '')
      this.sibling = `${element} ~ `
    else
      this.conditions += `:is(${element} ~ *)`
    return true
  }

  private applyNegation(token: string): boolean {
    const inner = bracketed(token)
    if (inner?.startsWith('@'))
      return this.applyArbitraryNegation(spaced(inner))
    if (token.startsWith('@'))
      return push(this.containerQueries, containerQuery(this.containers, token.slice(1), true))

    if (token === 'dark' || token === 'light') {
      return this.config.darkMode === 'media'
        ? push(this.media, `not (prefers-color-scheme: ${token})`)
        : this.append(`:not(.${token} *)`)
    }
    const selector = negatableSelector(token)
    if (selector !== undefined)
      return this.append(`:not(${selector})`)
    if (token.startsWith('supports-')) {
      const condition = supportsCondition(token.slice(9))
      return condition !== undefined && push(this.supports, `not ${condition}`)
    }
    const condition = breakpointCondition(this.screens, token) ?? FIXED_MEDIA[token]
    if (condition === undefined)
      return false
    return push(this.media, condition.startsWith(NOT_ALL) ? condition.slice(NOT_ALL.length) : `not ${condition}`)
  }

  /** `not-[@media(hover:hover)]` and `not-[@supports(display:grid)]`. */
  private applyArbitraryNegation(inner: string): boolean {
    const match = /[{};]/.test(inner) || !isSelfContained(inner) ? null : /^@(media|supports)(.+)$/s.exec(inner)
    const condition = match?.[2].trim()
    // The opposite of a list, or of what is negated already, is not one word away.
    if (!match || !condition || !canCombine(condition))
      return false
    const several = condition.startsWith('(') && condition.includes(' and ')
    return push(match[1] === 'media' ? this.media : this.supports, several ? `not (${condition})` : `not ${condition}`)
  }
}

function push(list: string[], item: string | undefined): boolean {
  if (!item)
    return false
  list.push(item)
  return true
}

/** Whether `suffix` can come after the pseudo-element `pseudo`. */
function canFollow(pseudo: string, suffix: string): boolean {
  const known = AFTER_PSEUDO_ELEMENT[pseudo]
  // Others, such as `::-webkit-scrollbar-thumb`, take pseudo-classes.
  return known === undefined ? suffix.startsWith(':') : known.test(suffix)
}

/** `&_p::before` as the element and its pseudo-element. */
function splitPseudoElement(pattern: string): Target {
  let depth = 0
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '\\')
      i++
    else if (c === '(' || c === '[')
      depth++
    else if (c === ')' || c === ']')
      depth--
    else if (depth === 0 && c === ':' && pattern[i + 1] === ':' && !/[\s>+~&]/.test(pattern.slice(i)))
      return { base: pattern.slice(0, i), pseudo: pattern.slice(i) }
  }
  return { base: pattern, pseudo: '' }
}

/**
 * Whether other conditions can follow with `and`. In a list they would only
 * belong to its last query, and next to `not` or `or` they are invalid.
 */
function canCombine(condition: string): boolean {
  return !/^not\b/i.test(condition) && !condition.includes(',') && !/\sor[\s(]/i.test(condition)
}

function spaced(text: string): string {
  return text.replace(/_/g, ' ')
}

/** `md`, `min-md`, `max-md`, `min-[500px]` and `max-[40rem]`. */
function breakpointCondition(screens: Map<string, string>, variant: string): string | undefined {
  const width = screens.get(variant)
  if (width !== undefined)
    return `(min-width: ${width})`
  const arbitrary = arbitraryBreakpoint(variant)
  if (arbitrary !== undefined)
    return arbitrary
  const bound = /^m(?:in|ax)-/.test(variant) ? screens.get(variant.slice(4)) : undefined
  if (bound === undefined)
    return undefined
  if (variant.startsWith('min-'))
    return `(min-width: ${bound})`
  // Stop just short, so `max-md` and `md` never both apply.
  const px = /^([\d.]+)px$/.exec(bound)
  return px ? `(max-width: ${formatNumber(Number(px[1]) - 0.02)}px)` : `${NOT_ALL}(min-width: ${bound})`
}

/**
 * The media condition of an arbitrary viewport breakpoint, `min-[420px]` or
 * `max-[40rem]`, or undefined when the variant is not one.
 *
 * Only a length is accepted (a number with a unit, or a `calc()`/`var()` the
 * browser resolves). Anything else is not a width, and passing it through
 * would write a media query that never matches while looking handled.
 */
export function arbitraryBreakpoint(variant: string): string | undefined {
  const inner = /^m(?:in|ax)-/.test(variant) ? bracketed(variant.slice(4)) : undefined
  const size = inner === undefined ? '' : spaced(inner).trim()
  return MEDIA_LENGTH.test(size) && isSelfContained(size) ? `(${variant.slice(0, 3)}-width: ${size})` : undefined
}

/**
 * `@md`, `@max-md`, `@[300px]`, each optionally with a `/name`.
 *
 * Range syntax is safe here: whatever understands `@container` understands
 * it, and it needs no 0.02px to express an exclusive bound.
 */
function containerQuery(containers: Map<string, string>, token: string, negated: boolean): string | undefined {
  const [size, name] = splitName(token)
  if (size === '' || (name === '' && size.length !== token.length))
    return undefined
  if (name && (!CONTAINER_NAME_RE.test(name) || RESERVED_CONTAINER_NAMES.has(name.toLowerCase())))
    return undefined
  const below = size.startsWith('max-')
  const bound = below || size.startsWith('min-') ? size.slice(4) : size
  const inner = bracketed(bound)
  const length = inner === undefined
    ? containers.get(bound)
    : (isSelfContained(inner) && !/[{};]/.test(inner)) ? spaced(inner).trim() : undefined
  if (!length)
    return undefined
  return `@container ${name ? `${name} ` : ''}${negated ? 'not ' : ''}(width ${below ? '<' : '>='} ${length})`
}

/** `hover/name` into its parts; a slash inside brackets is not a name. */
function splitName(token: string): [string, string] {
  const parts = splitTopLevel(token, '/')
  return parts.length === 1 ? [token, ''] : [parts.slice(0, -1).join('/'), parts[parts.length - 1]]
}

/**
 * The condition `in-`, `group-` and `peer-` place on another element. In an
 * arbitrary selector `&` is that element, written as `element`.
 */
function elementCondition(token: string, element: string): string | undefined {
  const inner = bracketed(token)
  if (inner !== undefined) {
    const text = spaced(inner).trim()
    // An at-rule says nothing about an element.
    if (text === '' || text.startsWith('@') || /[{};]/.test(text) || !isSelfContained(text))
      return undefined
    return text.includes('&') ? text.replaceAll('&', element) : `:is(${text})`
  }
  if (token.startsWith('not-')) {
    const condition = elementCondition(token.slice(4), '*')
    return condition === undefined ? undefined : `:not(${condition})`
  }
  if (token.startsWith('has-'))
    return hasCondition(token.slice(4))
  if (token.startsWith('data-'))
    return attributeCondition('data', token.slice(5))
  if (token.startsWith('aria-'))
    return attributeCondition('aria', token.slice(5))
  if (token.startsWith('nth-'))
    return nthSelector(token)
  // Pseudo-elements cannot be tested for.
  const known = VARIANT_SELECTORS[token]
  return known?.startsWith('::') ? undefined : known
}

function negatableSelector(token: string): string | undefined {
  // `in-range` is not `in-*`.
  const known = VARIANT_SELECTORS[token]
  if (known === undefined && token.startsWith('in-')) {
    const condition = elementCondition(token.slice(3), '*')
    return condition === undefined ? undefined : `:where(${condition}) *`
  }
  return elementCondition(token, '*')
}

function hasCondition(token: string): string | undefined {
  const inner = bracketed(token)
  if (inner !== undefined) {
    const text = spaced(inner).trim()
    return text === '' || /^@|[{};]/.test(text) || !isSelfContained(text) ? undefined : `:has(${text})`
  }
  // One `:has()` cannot contain another.
  const condition = token.includes('has-') ? undefined : elementCondition(token, '*')
  return condition === undefined ? undefined : `:has(${condition})`
}

/** `nth-3`, `nth-last-[2n+1]`, `nth-of-type-2`. */
function nthSelector(variant: string): string | undefined {
  for (const [prefix, name] of NTH_FUNCTIONS) {
    if (!variant.startsWith(prefix))
      continue
    const argument = variant.slice(prefix.length)
    const inner = bracketed(argument)
    const text = inner === undefined ? (/^\d+$/.test(argument) ? argument : '') : spaced(inner).trim()
    return text === '' || /[{};]/.test(text) || !isSelfContained(text) ? undefined : `:${name}(${text})`
  }
  return undefined
}

/**
 * `supports-grid` asks whether there is such a property. In brackets it is a
 * declaration, as in `[display:grid]`, or a whole condition.
 */
function supportsCondition(token: string): string | undefined {
  const inner = spaced(bracketed(token) ?? token).trim()
  if (inner === '' || /[{};]/.test(inner) || !isSelfContained(inner))
    return undefined
  const [, property, value] = /^([^:]*)(?::(.*))?$/s.exec(inner)!
  if (!/^\s*[a-z\d-]+\s*$/i.test(property))
    return `(${inner})`
  return `(${property.trim()}: ${value === undefined ? 'var(--tc)' : value.trim()})`
}

/**
 * `data-open` tests for presence, `aria-checked` for `"true"`, and
 * `data-[state=open]` for a value. That is quoted, since an unquoted one such
 * as `w=1/2` has to be an identifier.
 */
function attributeCondition(kind: 'aria' | 'data', token: string): string | undefined {
  const inner = bracketed(token)
  if (inner === undefined) {
    if (!/^[\w-]+$/.test(token))
      return undefined
    return kind === 'aria' ? `[aria-${token}="true"]` : `[data-${token}]`
  }
  const match = /^([\w-]+)\s*(?:([~|^$*]?=)\s*(.*?)(\s+[is])?)?$/is.exec(spaced(inner).trim())
  if (!match)
    return undefined
  const [, name, operator, value, flag = ''] = match
  if (operator === undefined)
    return `[${kind}-${name}]`
  const quoted = /^(["']).*\1$/s.test(value) && value.length > 1
  return `[${kind}-${name}${operator}${quoted ? value : `"${value.replace(/["\\]/g, '\\$&')}"`}${flag}]`
}

/** Write a class name so that it can follow a `.` in a selector. */
export function escapeClass(name: string): string {
  // eslint-disable-next-line no-control-regex
  const escaped = name.replace(/[\0-\x20\x7F]|[^\w\-\x80-\uFFFF]/g, c =>
    c <= ' ' || c === '\x7F' ? `\\${c.charCodeAt(0).toString(16)} ` : `\\${c}`)
  // An identifier cannot start with a digit, nor with a hyphen and a digit.
  // The digit is written as its code point; the space ends the escape, so a
  // hex letter after it stays a letter.
  return escaped.replace(/^(-?)(\d)/, '$1\\3$2 ')
}
