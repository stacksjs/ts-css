import type { CssConfig, Theme, UtilityRuleResult } from './types'
import { defaultConfig } from './config'
import { table } from './table'

/**
 * A config with its presets and `theme.extend` folded in, and the lookup
 * tables the generator reads. The config it is made from is left as it was:
 * a shared one used to grow every time it was read.
 */

type Tree = Record<string, any>

function isTree(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `target` with everything `source` sets, at every level. */
function deepMerge<T extends Tree>(target: T, source: Tree): T {
  const result: Tree = { ...target }
  for (const [key, value] of Object.entries(source)) {
    const existing = Object.hasOwn(result, key) ? result[key] : undefined
    if (isTree(value) && isTree(existing))
      result[key] = deepMerge(existing, value)
    else if (value !== undefined)
      result[key] = value
  }
  return result as T
}

/**
 * `own` with what `preset` sets wherever `own` still has the default. A config
 * is loaded with the defaults filled in, so those are not something its author
 * chose over the preset.
 */
function underlay(own: Tree, preset: Tree, defaults: Tree): Tree {
  const result: Tree = { ...own }
  for (const [key, value] of Object.entries(preset)) {
    const existing = Object.hasOwn(result, key) ? result[key] : undefined
    const standard = Object.hasOwn(defaults, key) ? defaults[key] : undefined
    if (isTree(value) && isTree(existing))
      result[key] = underlay(existing, value, isTree(standard) ? standard : {})
    else if (value !== undefined && (existing === undefined || existing === standard))
      result[key] = value
  }
  return result
}

/** Later presets go over earlier ones, and what the config says over both. */
function withPresets(config: CssConfig): CssConfig {
  if (!config.presets?.length)
    return config
  const presets = config.presets
  const merge = (pick: (preset: CssConfig['presets'][number]) => Tree | undefined): Tree =>
    presets.reduce((merged, preset) => deepMerge(merged, pick(preset) ?? {}), {} as Tree)
  return {
    ...config,
    theme: underlay(config.theme, merge(preset => preset.theme), defaultConfig.theme) as Theme,
    variants: underlay(config.variants ?? {}, merge(preset => preset.variants), defaultConfig.variants) as CssConfig['variants'],
    shortcuts: { ...Object.assign({}, ...presets.map(preset => preset.shortcuts)), ...config.shortcuts },
    // The first rule that matches is the one that counts.
    rules: [...(config.rules ?? []), ...presets.toReversed().flatMap(preset => preset.rules ?? [])],
    preflights: [...presets.flatMap(preset => preset.preflights ?? []), ...(config.preflights ?? [])],
  }
}

/** A colour that varies by mode: the base value plus one per named mode. */
export interface ModeToken {
  name: string
  base: string
  byMode: Record<string, string>
}

/**
 * Pull the mode tokens out of a theme's colours.
 *
 * A colour is a mode token when its value is an object whose every key is
 * `light` or a declared mode, and at least one is a mode. That test is what
 * keeps a shade legitimately named `dark` a shade: it only reads as a mode
 * once `theme.modes` says `dark` is one.
 *
 * Returns the tokens alongside a NEW colours record in which each is
 * flattened to its base value, so every existing path -- shade lookup,
 * opacity, arbitrary values -- resolves it as an ordinary colour and uses
 * that value as the variable's fallback.
 *
 * The record is rebuilt rather than written through, because the theme a
 * caller passes may be a shared object: flattening it in place left the
 * second generator built from the same config literal with a plain string
 * where the token had been, and its utilities silently stopped referencing
 * the variable.
 */
function extractModeTokens(
  colors: Record<string, string | Record<string, string>>,
  modes: Record<string, string>,
): { tokens: ModeToken[], colors: Record<string, string | Record<string, string>> } {
  const modeNames = Object.keys(modes)
  if (modeNames.length === 0)
    return { tokens: [], colors }

  const tokens: ModeToken[] = []
  for (const [name, value] of Object.entries(colors)) {
    if (typeof value !== 'object' || value === null)
      continue
    const keys = Object.keys(value)
    if (keys.length === 0)
      continue
    if (!keys.every(key => key === 'light' || modeNames.includes(key)))
      continue
    if (!keys.some(key => modeNames.includes(key)))
      continue

    // `light` is the base when given; otherwise the first value is, so a
    // token written with only a mode still paints something unscoped.
    const base = typeof value.light === 'string' ? value.light : value[keys[0]]
    if (typeof base !== 'string')
      continue
    const byMode: Record<string, string> = {}
    for (const mode of modeNames) {
      const modeValue = value[mode]
      if (typeof modeValue === 'string')
        byMode[mode] = modeValue
    }
    tokens.push({ name, base, byMode })
  }
  if (tokens.length === 0)
    return { tokens, colors }

  const flattened = { ...colors }
  for (const token of tokens)
    flattened[token.name] = token.base
  return { tokens, colors: flattened }
}

/**
 * Render a theme `keyframes` entry as a CSS block.
 *
 * The shape is the one Tailwind takes -- selector (`from`, `to`, `50%`) to
 * declarations -- so a theme written for either engine renders the same.
 */
function keyframesToCSS(name: string, steps: Record<string, Record<string, string>>): string {
  const body = Object.entries(steps)
    .map(([step, declarations]) => {
      const inner = Object.entries(declarations).map(([property, value]) => `${property}: ${value};`).join(' ')
      return `  ${step} { ${inner} }`
    })
    .join('\n')
  return `@keyframes ${name} {\n${body}\n}`
}

// Keyframe definitions for built-in animations
const KEYFRAMES: Record<string, string> = table({
  spin: `@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}`,
  ping: `@keyframes ping {
  75%, 100% { transform: scale(2); opacity: 0; }
}`,
  pulse: `@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .5; }
}`,
  bounce: `@keyframes bounce {
  0%, 100% { transform: translateY(-25%); animation-timing-function: cubic-bezier(0.8, 0, 1, 1); }
  50% { transform: translateY(0); animation-timing-function: cubic-bezier(0, 0, 0.2, 1); }
}`,
})

export interface ResolvedConfig {
  config: CssConfig
  /**
   * Breakpoints by name. A config written by hand may lack either scale, and
   * then has the default one: its variants would mean nothing otherwise.
   */
  screens: Map<string, string>
  containers: Map<string, string>
  /** Matches a class that must not be generated. */
  blocked: RegExp | undefined
  /** The colours `theme.extend` adds, before modes are taken out of them. */
  extendColors: Record<string, string | Record<string, string>> | undefined
  /** `animate-<name>` for every animation in the theme. */
  animations: Record<string, Record<string, string>>
  /** The built-in `@keyframes` with the theme's over them, by name. */
  keyframes: Record<string, string>
  /** Colours that vary by mode, written as variables. */
  modeTokens: ModeToken[]
  /**
   * What each utility sets, null for a name that means nothing. It depends on
   * the config alone, and a name often comes back behind other variants.
   */
  matches: Map<string, UtilityRuleResult | null>
}

const cache = new WeakMap<CssConfig, ResolvedConfig>()

export function resolveConfig(source: CssConfig): ResolvedConfig {
  const cached = cache.get(source)
  if (cached)
    return cached

  const config = { ...withPresets(source) }
  config.rules ??= []
  config.preflights ??= []
  config.shortcuts = table(config.shortcuts ?? {})

  const { extend, ...theme } = config.theme
  config.theme = extend ? deepMerge(theme, extend) : theme
  let extendColors = extend?.colors

  // The utilities of a mode token have to read its variable, or the mode could
  // never change what they paint.
  const { tokens, colors } = extractModeTokens(config.theme.colors, config.theme.modes ?? {})
  if (tokens.length > 0) {
    config.theme = { ...config.theme, colors }
    config.colorVariables = [...new Set([...(config.colorVariables ?? []), ...tokens.map(token => token.name)])]
    if (extendColors) {
      extendColors = { ...extendColors }
      for (const token of tokens) {
        if (Object.hasOwn(extendColors, token.name))
          extendColors[token.name] = token.base
      }
    }
  }

  // An animation in the theme is a utility like any other, so that it composes
  // with variants and is left out when nothing uses it.
  const animations: ResolvedConfig['animations'] = table({})
  for (const [name, animation] of Object.entries(config.theme.animation ?? {}))
    animations[`animate-${name}`] = { animation }

  const keyframes: Record<string, string> = table({ ...KEYFRAMES })
  for (const [name, steps] of Object.entries(config.theme.keyframes ?? {}))
    keyframes[name] = keyframesToCSS(name, steps)

  const resolved: ResolvedConfig = {
    config,
    screens: new Map(Object.entries(config.theme.screens ?? defaultConfig.theme.screens)),
    containers: new Map(Object.entries(config.theme.containers ?? defaultConfig.theme.containers)),
    blocked: blocklistPattern(config.blocklist ?? []),
    extendColors,
    animations,
    keyframes,
    modeTokens: tokens,
    matches: new Map(),
  }
  cache.set(source, resolved)
  return resolved
}

/** One pattern for the whole list, in which `*` stands for anything. */
function blocklistPattern(blocklist: string[]): RegExp | undefined {
  if (blocklist.length === 0)
    return undefined
  const patterns = blocklist.map(entry => entry.split('*').map(part => part.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')).join('.*'))
  return new RegExp(`^(?:${patterns.join('|')})$`, 's')
}
