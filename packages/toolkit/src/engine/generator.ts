import type { AtRuleOrder } from './order'
import type { ResolvedConfig } from './resolved-config'
import type { CSSRule, CssConfig, ParsedClass, UtilityRuleResult } from './types'
import { minifyBlock } from '../optimize'
import { collectComposedVariables, composedVariablesToCSS } from './composed'
import { defaultConfig } from './config'
import { atRuleOrder, compareAtRules, stateRank, utilityRank } from './order'
import { parseClass } from './parser'
import { resolveConfig } from './resolved-config'
import { builtInRules, isWronglySigned } from './rules'
import { STATIC_UTILITIES } from './static-utilities'
import { resolveThemeCalls } from './theme-function'
import { escapeClass, VariantResolver } from './variants'

/** The layer preflights land in: below everything an author writes. */
const BASE_LAYER = 'tc-base'
/** The layer utilities land in, but only once `layers` opts the sheet in. */
const UTILITIES_LAYER = 'tc-utilities'
/** How many utilities a config remembers before starting over, for a long watch session. */
const MAX_MATCHES = 20_000

/**
 * Minification is the toolkit's own optimiser. Squeezing with patterns cannot
 * tell a space inside a string or `url()` from one between tokens.
 */
function minifyCSSBlock(css: string): string {
  return minifyBlock(css).css
}

/** A rule and what decides where it goes. */
interface OrderedRule extends CSSRule {
  state: number
  /** Where the class goes among others on the same element. */
  rank: number
  /** Where its declarations go among others under the same selector. */
  declarationRank: number
}

/** The rules inside one list of at-rules. */
interface RuleGroup {
  atRules: string[]
  order: AtRuleOrder
  rules: OrderedRule[]
}

function compareRules(a: OrderedRule, b: OrderedRule): number {
  return a.state - b.state || a.rank - b.rank || a.declarationRank - b.declarationRank
}

/** Wrap `css` in `atRules`, the first of them outermost. */
function wrapInAtRules(css: string, atRules: string[], minify: boolean): string {
  return atRules.reduceRight((inner, atRule) => minify ? `${atRule}{${inner}}` : `${atRule} {\n${inner}\n}`, css)
}

export class CSSGenerator {
  private readonly resolved: ResolvedConfig
  private readonly config: CssConfig
  private readonly variants: VariantResolver
  private readonly hasShortcuts: boolean
  /** By their at-rules; the ones without any are under the empty string. */
  private groups = new Map<string, RuleGroup>()
  private classCache = new Set<string>()
  private usedKeyframes = new Set<string>()
  /** Variables to register as not inheriting; see composed.ts. */
  private composedVariables = new Set<string>()
  private compiledGenerated = new Set<string>()
  /** Generates for others without touching this generator's own output. */
  private probe: CSSGenerator | null = null
  /**
   * Bumped by every change to what is emitted, so that `toCSS()` can tell
   * whether its previous answer still holds. A watch rebuild calls it on every
   * pass, usually with nothing new to say.
   */
  private revision = 0
  private cssCache: { css: string, revision: number, preflight: boolean, minify: boolean } | null = null

  constructor(config: CssConfig) {
    this.resolved = resolveConfig(config)
    this.config = this.resolved.config
    this.variants = new VariantResolver(this.config, this.resolved.screens, this.resolved.containers)
    this.hasShortcuts = Object.keys(this.config.shortcuts).length > 0
  }

  /** The config with its presets and `theme.extend` folded in. */
  get resolvedConfig(): CssConfig {
    return this.config
  }

  /** Generate CSS for several classes. */
  generateBatch(classNames: string[]): void {
    for (const className of classNames)
      this.generate(className)
  }

  /** Generate CSS for a utility class or a shortcut. Returns whether that added anything. */
  generate(className: string): boolean {
    if (this.classCache.has(className))
      return false
    this.classCache.add(className)
    if (this.isBlocked(className))
      return false
    const before = this.revision

    const parsed = parseClass(className)
    if (this.hasShortcuts && this.config.shortcuts[parsed.base] !== undefined)
      this.expandShortcut(`.${escapeClass(className)}`, parsed, [])
    else
      this.generateUtility(parsed)
    return this.revision !== before
  }

  /**
   * Generate rules for a compiled class group (compile-class transformer):
   * every utility in the group goes on the compiled class's own selector,
   * exactly like a shortcut.
   */
  generateCompiledClass(className: string, utilities: string[]): void {
    // The class usually reaches `generate()` too, since the scanner finds it
    // in the transformed markup. That emits nothing but claims the name, so
    // this needs a guard of its own.
    if (this.compiledGenerated.has(className))
      return
    this.compiledGenerated.add(className)
    this.classCache.add(className)
    this.generateAs(`.${escapeClass(className)}`, utilities)
  }

  private isBlocked(className: string): boolean {
    return this.resolved.blocked?.test(className) ?? false
  }

  /**
   * Generate `utilities` on `selector`. `outer` is the class they stand for,
   * whose variants and importance apply to each of them; `trail` has the
   * shortcuts being expanded, so that one naming itself ends.
   */
  private generateAs(selector: string, utilities: string[], outer?: ParsedClass, trail: string[] = []): void {
    for (const utility of utilities) {
      if (utility === '' || this.isBlocked(utility))
        continue
      const own = parseClass(utility)
      const parsed = outer === undefined || (outer.variants.length === 0 && !outer.important)
        ? own
        : { ...own, variants: [...outer.variants, ...own.variants], important: own.important || outer.important }
      if (this.config.shortcuts[own.base] === undefined)
        this.generateUtility(parsed, selector)
      else if (!trail.includes(own.base))
        this.expandShortcut(selector, parsed, trail)
    }
  }

  /**
   * Generate what a shortcut stands for on its own selector. The markup only
   * carries the shortcut, so `hover:bg-accent` inside it becomes `.btn:hover`.
   */
  private expandShortcut(selector: string, parsed: ParsedClass, trail: string[]): void {
    const shortcut = this.config.shortcuts[parsed.base]
    this.generateAs(selector, Array.isArray(shortcut) ? shortcut.flatMap(splitWords) : splitWords(shortcut), parsed, [...trail, parsed.base])
  }

  /** `as` is the selector to style when it is not the class itself. */
  private generateUtility(parsed: ParsedClass, as?: string): void {
    const { matches } = this.resolved
    let result = matches.get(parsed.base)
    if (result === undefined) {
      result = this.matchRules(parsed) ?? null
      if (matches.size >= MAX_MATCHES)
        matches.clear()
      matches.set(parsed.base, result)
    }
    if (result !== null)
      this.addRule(parsed, result, as)
  }

  private matchRules(parsed: ParsedClass): UtilityRuleResult | undefined {
    if (parsed.arbitrary && parsed.value?.includes('theme(')) {
      const { css, unknown } = resolveThemeCalls(parsed.value, this.config.theme, this.config.colorVariables)
      if (unknown.length > 0)
        return undefined
      parsed = { ...parsed, value: css }
    }

    // The config's own rules come first, so that they can replace built-in ones.
    for (const [pattern, handler] of this.config.rules) {
      const match = parsed.base.match(pattern)
      const properties = match ? handler(match) : undefined
      if (properties && Object.keys(properties).length > 0)
        return { properties }
    }

    const fixed = this.resolved.animations[parsed.base] ?? STATIC_UTILITIES[parsed.base]
    if (fixed)
      return { properties: fixed }
    if (isWronglySigned(parsed))
      return undefined
    for (const rule of builtInRules) {
      const result = rule(parsed, this.config)
      if (result) {
        // A rule returns either just its declarations or those and where they go.
        return 'properties' in result && typeof result.properties === 'object'
          ? result as UtilityRuleResult
          : { properties: result as Record<string, string> }
      }
    }
    return undefined
  }

  /** Add what a utility sets, with its variants applied. */
  private addRule(parsed: ParsedClass, result: UtilityRuleResult, as?: string): void {
    const chain = this.variants.resolve(parsed.variants)
    const { childSelector } = result
    let selector = chain?.selector(as ?? `.${escapeClass(parsed.raw)}`, result.pseudoElement, childSelector)
    if (chain === undefined || selector === undefined)
      return
    // At zero specificity, so that a page's own stylesheet can declare the
    // same icon again without shrinking every sized one. A pseudo-element
    // cannot go inside `:where()`.
    if (result.defaults && !selector.includes('::'))
      selector = `:where(${selector})`

    // `[--tc-rotate:45deg]` is the author's own variable, inheritance included.
    if (!parsed.base.startsWith('['))
      collectComposedVariables(result.properties, this.composedVariables)
    this.useKeyframes(result.properties.animation)
    this.useKeyframes(result.properties['animation-name'])

    // A new object, since what a rule returns is often shared.
    const properties = parsed.important
      ? Object.fromEntries(Object.entries(result.properties).map(([property, value]) => [property, `${value} !important`]))
      : result.properties

    const { atRules } = chain
    const key = atRules.join('\n')
    let group = this.groups.get(key)
    if (group === undefined) {
      group = { atRules, order: atRuleOrder(atRules), rules: [] }
      this.groups.set(key, group)
    }
    const rank = utilityRank(parsed, properties)
    group.rules.push({
      selector,
      properties,
      ...(atRules.length > 0 ? { mediaQuery: atRules.join(' '), atRules } : {}),
      ...(childSelector === undefined ? {} : { childSelector }),
      state: stateRank(parsed.variants),
      rank: as === undefined ? rank : 0,
      declarationRank: rank,
    })
    this.revision++
  }

  private useKeyframes(animation: string | undefined): void {
    for (const word of animation?.split(/[\s,]+/) ?? []) {
      if (this.resolved.keyframes[word] !== undefined)
        this.usedKeyframes.add(word)
    }
  }

  /** Write a class name so that it can follow a `.` in a selector. */
  escapeSelector(className: string): string {
    return escapeClass(className)
  }

  /**
   * Build web-font CSS (Google `@import` + raw `@font-face`) from `config.fonts`.
   * Returns an empty string when no fonts are configured.
   */
  private buildFontCSS(): string {
    const fonts = this.config.fonts
    if (!fonts)
      return ''

    const lines: string[] = []
    const google = fonts.google?.filter(Boolean) ?? []
    if (google.length > 0) {
      const families = google
        .map(family => `family=${family.trim().replace(/\s+/g, '+')}`)
        .join('&')
      const display = fonts.display ?? 'swap'
      lines.push(`@import url('https://fonts.googleapis.com/css2?${families}&display=${display}');`)
    }
    if (fonts.faces?.length)
      lines.push(...fonts.faces.map(face => face.trim()).filter(Boolean))

    return lines.join('\n')
  }

  /** The stylesheet for everything generated so far. */
  toCSS(includePreflight = true, minify = false): string {
    const { cssCache } = this
    if (cssCache !== null && cssCache.revision === this.revision && cssCache.preflight === includePreflight && cssCache.minify === minify)
      return cssCache.css

    const parts: string[] = []
    const addBlock = (css: string): void => {
      parts.push(minify ? minifyCSSBlock(css) : css)
    }

    // An `@import` only works in front of every other rule.
    const fontCSS = this.buildFontCSS()
    if (fontCSS)
      parts.push(minify ? fontCSS.replace(/\s*\n\s*/g, '') : fontCSS)

    // The order has to be declared before the layers it names.
    const layers = this.config.layers ?? []
    if (layers.length > 0)
      parts.push(`@layer ${layers.join(', ')};`)

    if (includePreflight) {
      const sans = this.config.theme.fontFamily?.sans
      for (const preflight of this.config.preflights) {
        let css = preflight.getCSS()
        if (Array.isArray(sans))
          css = css.replace(/font-family:\s*ui-sans-serif[^;]+;/g, () => `font-family: ${sans.join(', ')};`)
        // In a layer, since an unlayered rule beats any layered one: a page's
        // own `input { padding: … }` wins over the reset even though the
        // reset may be injected after it.
        addBlock(`@layer ${preflight.layer ?? BASE_LAYER} {\n${css}\n}`)
      }
    }

    // Whatever `cssVariables` says, because the utilities already refer to
    // these variables and would show their base value in every mode.
    const { modeTokens } = this.resolved
    if (modeTokens.length > 0) {
      addBlock(`:root {\n${modeTokens.map(token => `  --color-${token.name}: ${token.base};`).join('\n')}\n}`)
      for (const [mode, selector] of Object.entries(this.config.theme.modes ?? {})) {
        const declarations = modeTokens
          .filter(token => token.byMode[mode] !== undefined)
          .map(token => `  --color-${token.name}: ${token.byMode[mode]};`)
        if (declarations.length > 0)
          addBlock(`${selector} {\n${declarations.join('\n')}\n}`)
      }
    }
    if (this.config.cssVariables) {
      const variables = this.generateCSSVariables()
      if (variables)
        addBlock(variables)
    }

    const utilities = this.utilityBlocks(minify)
    if (layers.length > 0 && utilities.length > 0)
      parts.push(wrapInAtRules(utilities.join(minify ? '' : '\n\n'), [`@layer ${UTILITIES_LAYER}`], minify))
    else
      parts.push(...utilities)

    // Outside the layer: a registration holds for the whole document.
    if (this.composedVariables.size > 0)
      parts.push(composedVariablesToCSS(this.composedVariables, minify))

    const css = parts.join(minify ? '' : '\n\n')
    this.cssCache = { css, revision: this.revision, preflight: includePreflight, minify }
    return css
  }

  /**
   * The utilities: those that always apply, the keyframes, and then the ones
   * inside at-rules. Keyframes stay with them, since in another layer they
   * would be different ones to the cascade.
   */
  private utilityBlocks(minify: boolean): string[] {
    const blocks: string[] = []
    const always = this.groups.get('')
    if (always)
      blocks.push(this.rulesToCSS(always.rules, minify))
    for (const name of this.usedKeyframes)
      blocks.push(minify ? minifyCSSBlock(this.resolved.keyframes[name]) : this.resolved.keyframes[name])
    for (const group of this.conditionalGroups())
      blocks.push(wrapInAtRules(this.rulesToCSS(group.rules, minify), group.atRules, minify))
    return blocks
  }

  private conditionalGroups(): RuleGroup[] {
    return [...this.groups.values()]
      .filter(group => group.atRules.length > 0)
      .sort((a, b) => compareAtRules(a.order, b.order))
  }

  /** Put `rules` in order, with those for the same selector as one. */
  private mergeRules(rules: OrderedRule[]): Map<string, Map<string, string>> {
    const merged = new Map<string, Map<string, string>>()
    for (const rule of rules.toSorted(compareRules)) {
      let properties = merged.get(rule.selector)
      if (properties === undefined) {
        properties = new Map()
        merged.set(rule.selector, properties)
      }
      for (const property in rule.properties) {
        const value = rule.properties[property]
        const existing = properties.get(property)
        if (existing !== undefined) {
          if (existing.endsWith('!important') && !value.endsWith('!important'))
            continue
          // Last, so that it also comes after a shorthand in between.
          properties.delete(property)
        }
        properties.set(property, value)
      }
    }
    return merged
  }

  private rulesToCSS(rules: OrderedRule[], minify: boolean): string {
    const parts: string[] = []
    for (const [selector, properties] of this.mergeRules(rules)) {
      const declarations: string[] = []
      for (const [property, value] of properties)
        declarations.push(minify ? `${property}:${value}` : `  ${property}: ${value};`)
      parts.push(minify ? `${selector}{${declarations.join(';')}}` : `${selector} {\n${declarations.join('\n')}\n}`)
    }
    return parts.join(minify ? '' : '\n\n')
  }

  /**
   * Generate :root CSS variables from theme colors
   * Uses only extend colors (custom) if available, to avoid dumping 300+ default Tailwind colors.
   * Flattens nested color objects: { monokai: { bg: '#2d2a2e' } } -> --monokai-bg: #2d2a2e
  */
  private generateCSSVariables(): string | null {
    // Prefer extend colors (user's custom colors only). Otherwise emit only
    // colors that differ from the stock palette — falling back to ALL theme
    // colors dumped the full ~300-variable default palette into :root.
    let colors = this.resolved.extendColors
    if (!colors) {
      const stock = defaultConfig.theme.colors as Record<string, string | Record<string, string>>
      const custom: Record<string, string | Record<string, string>> = {}
      for (const [name, value] of Object.entries(this.config.theme.colors)) {
        const base = stock[name]
        if (typeof value === 'string') {
          if (base !== value)
            custom[name] = value
        }
        else if (value && typeof value === 'object') {
          if (!base || typeof base !== 'object') {
            custom[name] = value as Record<string, string>
          }
          else {
            const diff: Record<string, string> = {}
            for (const [shade, shadeValue] of Object.entries(value)) {
              if (typeof shadeValue === 'string' && (base as Record<string, string>)[shade] !== shadeValue)
                diff[shade] = shadeValue
            }
            if (Object.keys(diff).length > 0)
              custom[name] = diff
          }
        }
      }
      colors = custom
    }
    if (!colors || Object.keys(colors).length === 0) return null

    const vars: string[] = []
    for (const [name, value] of Object.entries(colors)) {
      if (typeof value === 'string') {
        vars.push(`  --${name}: ${value};`)
      }
      else if (typeof value === 'object' && value !== null) {
        for (const [shade, shadeValue] of Object.entries(value)) {
          if (typeof shadeValue === 'string') {
            // The `DEFAULT` shade maps to the bare color name (Tailwind convention),
            // emitting `--brand` rather than `--brand-DEFAULT`.
            vars.push(shade === 'DEFAULT' ? `  --${name}: ${shadeValue};` : `  --${name}-${shade}: ${shadeValue};`)
          }
        }
      }
    }

    if (vars.length === 0) return null
    return `:root {\n${vars.join('\n')}\n}`
  }

  private scratch(): CSSGenerator {
    this.probe ??= new CSSGenerator(this.config)
    this.probe.reset()
    return this.probe
  }

  /**
   * The rules a single class generates, in the order a stylesheet has them.
   * This generator's own output is untouched.
   */
  rulesFor(className: string): CSSRule[] {
    const probe = this.scratch()
    probe.generate(className)
    return [probe.groups.get(''), ...probe.conditionalGroups()].flatMap(group =>
      (group?.rules ?? []).toSorted(compareRules).map(({ selector, properties, mediaQuery, atRules, childSelector }) => ({
        selector,
        properties,
        ...(mediaQuery === undefined ? {} : { mediaQuery, atRules }),
        ...(childSelector === undefined ? {} : { childSelector }),
      })))
  }

  /**
   * What `@apply` puts in a rule: the declarations of `utilities`, and nested
   * rules for those with a variant. Lines after the first start with `indent`.
   */
  applied(utilities: string[], options: { important?: boolean, indent?: string } = {}): AppliedUtilities {
    const { important = false, indent = '' } = options
    const probe = this.scratch()
    const unknown: string[] = []
    const nestedUtilities: string[] = []
    for (const utility of utilities) {
      const before = probe.revision
      const nested = probe.nestedRuleCount()
      probe.generateAs('&', [important ? `!${utility.replace(/^!/, '')}` : utility])
      if (probe.revision === before)
        unknown.push(utility)
      else if (probe.nestedRuleCount() > nested)
        nestedUtilities.push(utility)
    }

    const blocks: string[] = []
    const write = (rules: OrderedRule[], depth: string): string[] => {
      const written: string[] = []
      for (const [selector, properties] of probe.mergeRules(rules)) {
        const inner = selector === '&' ? depth : `${depth}  `
        const body = Array.from(properties, ([property, value]) => `${property}: ${value};`).join(`\n${inner}`)
        written.push(selector === '&' ? body : `${selector} {\n${inner}${body}\n${depth}}`)
      }
      return written
    }
    blocks.push(...write(probe.groups.get('')?.rules ?? [], indent))
    for (const { atRules, rules } of probe.conditionalGroups()) {
      const depths = atRules.map((_, i) => indent + '  '.repeat(i))
      const innermost = indent + '  '.repeat(atRules.length)
      let css = write(rules, innermost).join(`\n\n${innermost}`)
      for (let i = atRules.length - 1; i >= 0; i--)
        css = `${atRules[i]} {\n${depths[i]}  ${css}\n${depths[i]}}`
      blocks.push(css)
    }
    return {
      css: blocks.join(`\n\n${indent}`),
      unknown,
      nested: nestedUtilities,
      keyframes: new Map(Array.from(probe.usedKeyframes, name => [name, this.resolved.keyframes[name]])),
      variables: new Set(probe.composedVariables),
    }
  }

  /** How many rules style something else than `&` itself. */
  private nestedRuleCount(): number {
    let count = 0
    for (const { rules } of this.groups.values())
      count += rules.filter(rule => rule.selector !== '&').length
    return count
  }

  /** Whether the stylesheet already has the keyframes `name`. */
  hasKeyframes(name: string): boolean {
    return this.usedKeyframes.has(name)
  }

  /**
   * The custom properties this engine defines, as one mode sees them.
   *
   * These are the `theme.modes` tokens: `--color-<name>` at its base value,
   * or at the value `mode` gives it where it gives one. A renderer that is not
   * a browser cannot apply the `:root` and per-mode blocks itself, so this is
   * how it learns what a `var(--color-panel, ...)` in a resolved utility
   * should read in dark mode. Pass the result to `resolveColor`'s `variables`.
   *
   * Variables set by something other than the engine -- a framework's role
   * tokens -- are not here, because their values were never given to it; the
   * caller merges those in.
   */
  variables(mode?: string): Record<string, string> {
    const variables: Record<string, string> = {}
    for (const token of this.resolved.modeTokens) {
      const value = mode === undefined ? undefined : token.byMode[mode]
      variables[`--color-${token.name}`] = value ?? token.base
    }
    return variables
  }

  /** Forget everything generated so far. */
  reset(): void {
    this.revision++
    this.groups.clear()
    this.classCache.clear()
    this.usedKeyframes.clear()
    this.composedVariables.clear()
    this.compiledGenerated.clear()
    // What a name or a variant means depends on the config alone.
  }
}

/** The result of `CSSGenerator.applied()`. */
export interface AppliedUtilities {
  css: string
  /** Those that generate nothing. */
  unknown: string[]
  /** Those that need a selector of their own. */
  nested: string[]
  keyframes: Map<string, string>
  /** Variables to register; see composed.ts. */
  variables: Set<string>
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}
