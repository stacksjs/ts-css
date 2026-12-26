/** Finding and reading a project's config, for the command line. */
import type { CssConfig, CssOptions } from './types'
import { resolve } from 'node:path'
import process from 'node:process'
import { defaultConfig, getConfig } from './config'

export interface LoadedConfig {
  config: CssConfig
  /** The file it was read from. */
  path?: string
  /** Names in it that mean nothing, most likely misspelled. */
  unknown: string[]
}

const KNOWN: ReadonlySet<string> = new Set<keyof CssConfig>([
  ...Object.keys(defaultConfig) as (keyof CssConfig)[],
  'verbose',
  'includePreflight',
  'darkMode',
  'fonts',
  'layers',
  'compileClass',
  'attributify',
  'bracketSyntax',
  'codeStrings',
  'input',
  'cssVariables',
  'colorVariables',
  'styles',
])

/**
 * Read a project's config: the file at `path`, or else the one found in the
 * working directory. A file that cannot be read is an error, never a reason to
 * build with the defaults.
 */
export async function loadProjectConfig(path?: string): Promise<LoadedConfig> {
  const { findLocalConfig } = await import('bunfig')
  const file = path === undefined ? findLocalConfig({ name: 'css' }) : resolve(process.cwd(), path)
  // There may still be one in `package.json` or the home directory.
  if (file === null)
    return { config: await getConfig(), unknown: [] }
  // Modules are cached by path, and a watching build has to see each edit. Bun
  // leaves the query off a `file:` URL, so this has to be a plain path.
  const module = await import(`${file}?t=${performance.now()}`) as { default?: CssOptions | (() => CssOptions | Promise<CssOptions>) } & CssOptions
  const exported = module.default ?? module
  const options = typeof exported === 'function' ? await exported() : exported
  return {
    config: withDefaults(options),
    path: file,
    unknown: Object.keys(options).filter(name => !KNOWN.has(name)),
  }
}

/** `options` over the default config. Settings with parts are merged; a list replaces the default one. */
export function withDefaults(options: CssOptions): CssConfig {
  return merge(defaultConfig as unknown as Dictionary, options as Dictionary) as unknown as CssConfig
}

type Dictionary = Record<string, unknown>

function merge(base: Dictionary, over: Dictionary): Dictionary {
  const result = { ...base }
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined)
      continue
    const current = result[key]
    result[key] = isDictionary(current) && isDictionary(value) ? merge(current, value) : value
  }
  return result
}

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && [Object.prototype, null].includes(Object.getPrototypeOf(value))
}
