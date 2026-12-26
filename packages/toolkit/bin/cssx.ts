#!/usr/bin/env bun
import type { CssConfig } from '../src/engine/types'
import { existsSync } from 'node:fs'
import { unlink } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import process from 'node:process'
import { Glob } from 'bun'
import { CLI } from '@stacksjs/clapp'
import { version } from '../package.json'
import { build, buildAndWrite } from '../src/engine/build'
import { parseClass } from '../src/engine/parser'
import { tailwindPreflight } from '../src/engine/preflight'
import { loadProjectConfig } from '../src/engine/project'
import { Watcher } from '../src/engine/watcher'
import { run } from './run'

const cli = new CLI('cssx')

interface GlobalOptions {
  verbose?: boolean
  config?: string
}

interface BuildOptions extends GlobalOptions {
  output?: string
  minify?: boolean
  watch?: boolean
  content?: string
  preflight?: boolean
}

interface InitOptions {
  force?: boolean
}

interface AnalyzeOptions extends GlobalOptions {
  json?: boolean
  top?: string | number
}

interface Project {
  config: CssConfig
  /** Where it was read from. */
  path?: string
}

/** The project's config, or undefined once it was reported why there is none. */
async function tryLoadProject(options: BuildOptions): Promise<Project | undefined> {
  if (options.config && !existsSync(options.config)) {
    console.error(`❌ Config file not found: ${resolve(options.config)}`)
    return undefined
  }
  try {
    const { config, path, unknown } = await loadProjectConfig(options.config)
    for (const name of unknown)
      console.warn(`⚠️  ${relative('.', path!)}: unknown setting \`${name}\``)
    return { config: mergeConfig(config, options), path }
  }
  catch (error) {
    console.error('❌ Failed to load config file:', error instanceof Error ? error.message : error)
    return undefined
  }
}

async function loadProject(options: BuildOptions): Promise<Project> {
  return await tryLoadProject(options) ?? process.exit(1)
}

/**
 * Merge CLI options with config
*/
function mergeConfig(baseConfig: CssConfig, options: BuildOptions): CssConfig {
  return {
    ...baseConfig,
    output: options.output || baseConfig.output,
    minify: options.minify ?? baseConfig.minify,
    content: options.content ? [options.content] : baseConfig.content,
    verbose: options.verbose ?? baseConfig.verbose,
    includePreflight: options.preflight === false ? false : baseConfig.includePreflight,
  }
}

/**
 * Run the build process. Returns whether it succeeded.
*/
async function runBuild(buildConfig: CssConfig): Promise<boolean> {
  const verbose = buildConfig.verbose ?? false
  try {
    const startMsg = verbose ? '🚀 Building CSS (verbose mode)...' : '🚀 Building CSS...'
    console.log(startMsg)

    if (verbose) {
      console.log(`📂 Content patterns: ${buildConfig.content.join(', ')}`)
      console.log(`📝 Output: ${buildConfig.output}`)
      console.log(`🗜️  Minify: ${buildConfig.minify ? 'Yes' : 'No'}`)
    }

    const result = await buildAndWrite(buildConfig)

    if (result.unmatchedPatterns && result.unmatchedPatterns.length > 0) {
      for (const pattern of result.unmatchedPatterns) {
        console.warn(`⚠️  Content pattern matched no files: ${pattern}`)
      }
    }

    console.log(`✅ Built ${result.classes.size} classes in ${result.duration.toFixed(2)}ms`)
    console.log(`📝 Output: ${buildConfig.output}`)

    // Show compile class stats if enabled
    if (result.compiledClasses && result.compiledClasses.size > 0) {
      console.log(`🔨 Compiled ${result.compiledClasses.size} class groups`)
      if (result.transformedFiles) {
        console.log(`📝 Transformed ${result.transformedFiles.size} files`)
      }

      if (verbose) {
        console.log(`\n📦 Compiled classes:`)
        for (const [, { className, utilities }] of result.compiledClasses) {
          console.log(`  ${className} ← ${utilities.join(' ')}`)
        }
      }
    }

    if (verbose && result.classes.size > 0) {
      const classesArray = Array.from(result.classes).sort()
      console.log(`\n📋 Classes found (${result.classes.size}):`)
      classesArray.forEach(cls => console.log(`  - ${cls}`))
    }

    // Show size info
    if (existsSync(buildConfig.output)) {
      const file = Bun.file(buildConfig.output)
      const sizeKB = (file.size / 1024).toFixed(2)
      console.log(`📦 File size: ${sizeKB} KB`)
    }
    return true
  }
  catch (error) {
    console.error('❌ Build failed:', verbose || !(error instanceof Error) ? error : error.message)
    return false
  }
}

/**
 * Build again whenever something it depends on changes, one build at a time.
*/
async function watchProject(options: BuildOptions, first: Project): Promise<void> {
  // An edit can leave the config broken for a while. That does not end the
  // watch: the last one that worked says what to look at.
  let project = first
  let current: Project | undefined = first
  for (;;) {
    const { config } = project
    const extra = [project.path, options.config, config.input].filter(path => path !== undefined)
    // Without a config yet, one may be added.
    if (project.path === undefined)
      extra.push('css.config.ts', 'css.config.js', 'css.config.mjs', 'css.config.json')
    const watcher = new Watcher([...config.content, ...config.styles ?? []], extra)
    // Taken first, so that nothing saved during the build is missed.
    let before = await watcher.snapshot()
    if (current) {
      await runBuild(config)
      // The build may write files its own patterns match.
      const written = [...before.keys()].some(path => resolve(path) === resolve(config.output)) || config.compileClass?.enabled
      if (written)
        before = await watcher.snapshot()
    }
    console.log(`\n👀 Watching: ${config.content.join(', ')}`)
    const changed = await watcher.wait(before)
    console.log(`\n📝 ${relative('.', changed)} changed, rebuilding...`)
    current = await tryLoadProject(options)
    project = current ?? project
  }
}

// Build command
cli
  .command('build', 'Build CSS from content files')
  .option('--output <path>', 'Output CSS file path')
  .option('--minify', 'Minify CSS output')
  .option('--watch', 'Watch for file changes')
  .option('--content <pattern>', 'Content file pattern (can override config)')
  .option('--config <path>', 'Path to config file')
  .option('--verbose', 'Show detailed output')
  .option('--no-preflight', 'Skip preflight CSS')
  .example('cssx build')
  .example('cssx build --output ./dist/styles.css')
  .example('cssx build --minify --watch')
  .example('cssx build --verbose')
  .example('cssx build --config ./custom.config.ts')
  .action(async (options: BuildOptions) => {
    const project = await loadProject(options)
    if (options.watch || project.config.watch)
      await watchProject(options, project)
    else if (!await runBuild(project.config))
      process.exitCode = 1
  })

// Watch command (alias for build --watch)
cli
  .command('watch', 'Build and watch for changes')
  .option('--output <path>', 'Output CSS file path')
  .option('--minify', 'Minify CSS output')
  .option('--content <pattern>', 'Content file pattern')
  .option('--config <path>', 'Path to config file')
  .option('--verbose', 'Show detailed output')
  .option('--no-preflight', 'Skip preflight CSS')
  .example('cssx watch')
  .example('cssx watch --output ./dist/styles.css')
  .example('cssx watch --verbose')
  .action(async (options: BuildOptions) => {
    await watchProject(options, await loadProject(options))
  })

// Init command - Create a config file
cli
  .command('init', 'Create a css.config.ts file')
  .option('--force', 'Overwrite existing config file')
  .example('cssx init')
  .example('cssx init --force')
  .action(async (options: InitOptions) => {
    const configPath = './css.config.ts'

    if (existsSync(configPath) && !options.force) {
      console.error('❌ Config file already exists. Use --force to overwrite.')
      process.exit(1)
    }

    const defaultConfig = `import type { CssOptions } from '@stacksjs/ts-css/engine'

const config = {
  content: ['./src/**/*.{html,js,ts,jsx,tsx,stx,vue,svelte,astro}'],
  output: './dist/styles.css',
  minify: false,
  watch: false,
} satisfies CssOptions

export default config
`

    try {
      await Bun.write(configPath, defaultConfig)
      console.log('✅ Created css.config.ts')
      console.log('\nNext steps:')
      console.log('  1. Update the content paths in css.config.ts')
      console.log('  2. Run: cssx build')
    }
    catch (error) {
      console.error('❌ Failed to create config file:', error)
      process.exit(1)
    }
  })

// Analyze command - Show statistics
cli
  .command('analyze', 'Analyze utility class usage')
  .option('--config <path>', 'Path to config file')
  .option('--verbose', 'Show detailed output')
  .option('--json', 'Output as JSON')
  .option('--top <n>', 'Show top N most used classes', { default: 10 })
  .example('cssx analyze')
  .example('cssx analyze --top 20')
  .example('cssx analyze --json')
  .action(async (options: AnalyzeOptions) => {
    const top = Number(options.top ?? 10)
    if (!Number.isInteger(top) || top < 1) {
      console.error(`❌ --top needs a number, not '${options.top}'`)
      process.exit(1)
    }
    const { config: baseConfig } = await loadProject({ config: options.config })
    try {

      if (!options.json) {
        console.log('🔍 Analyzing utility classes...\n')
      }

      const result = await build(baseConfig)

      // Count real occurrences across the content files so "top classes"
      // reflects usage, not scan order (the classes set is de-duplicated).
      const counts = new Map<string, number>()
      for (const cls of result.classes) counts.set(cls, 0)
      const files = new Set<string>()
      for (const pattern of baseConfig.content) {
        try {
          for await (const file of new Glob(pattern).scan('.'))
            files.add(file)
        }
        catch {
          // Its directory does not exist, which the build has reported.
        }
      }
      for (const file of files) {
        let content: string
        try {
          content = await Bun.file(file).text()
        }
        catch {
          continue
        }
        // Whole words: `p-4` is not used in `gap-4`.
        for (const word of content.split(/[\s"'`]+/)) {
          const count = counts.get(word)
          if (count !== undefined)
            counts.set(word, count + 1)
        }
      }

      // Group classes by utility: without variants, importance and sign.
      // Arbitrary properties group under 'arbitrary'.
      const utilityRoot = (cls: string): string => {
        const base = parseClass(cls).base.replace(/^-/, '')
        if (base.startsWith('['))
          return 'arbitrary'
        return base.split('-')[0] || 'other'
      }
      const utilityGroups = new Map<string, string[]>()
      for (const cls of result.classes) {
        const utility = utilityRoot(cls)
        if (!utilityGroups.has(utility)) {
          utilityGroups.set(utility, [])
        }
        utilityGroups.get(utility)!.push(cls)
      }

      const stats = {
        totalClasses: result.classes.size,
        buildTime: result.duration,
        // Size of the CSS just built — the previous file-size read reported
        // a stale artifact (analyze never writes the output file).
        outputSize: Buffer.byteLength(result.css),
        utilityGroups: Object.fromEntries(
          Array.from(utilityGroups.entries())
            .map(([key, value]) => [key, value.length] as [string, number])
            .sort((a, b) => (b[1] as number) - (a[1] as number)),
        ),
        topClasses: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, top)
          .map(([cls, count]) => ({ class: cls, count })),
      }

      if (options.json) {
        console.log(JSON.stringify(stats, null, 2))
      }
      else {
        console.log(`📊 Total classes: ${stats.totalClasses}`)
        console.log(`⏱️  Build time: ${stats.buildTime.toFixed(2)}ms`)
        console.log(`📦 Output size: ${(stats.outputSize / 1024).toFixed(2)} KB\n`)

        console.log(`🏷️  Utility groups (top ${top}):`)
        const topGroups = Object.entries(stats.utilityGroups).slice(0, top)
        for (const [utility, count] of topGroups) {
          console.log(`  ${utility.padEnd(20)} ${count} classes`)
        }

        console.log(`\n🔝 Most used classes (top ${top}):`)
        for (const { class: name, count } of stats.topClasses)
          console.log(`  ${name.padEnd(20)} ${count}`)

        if (options.verbose) {
          console.log(`\n📋 All classes:`)
          for (const cls of Array.from(result.classes).sort()) {
            console.log(`  - ${cls}`)
          }
        }
      }
    }
    catch (error) {
      console.error('❌ Analysis failed:', error)
      process.exit(1)
    }
  })

// Clean command - Remove output file
cli
  .command('clean', 'Remove the output CSS file')
  .option('--config <path>', 'Path to config file')
  .option('--output <path>', 'Output CSS file path (defaults to the config output)')
  .example('cssx clean')
  .action(async (options: GlobalOptions & { output?: string }) => {
    const { config: baseConfig } = await loadProject({ config: options.config, output: options.output })
    if (baseConfig.input && resolve(baseConfig.input) === resolve(baseConfig.output)) {
      console.error(`❌ Not removing ${baseConfig.output}: it is the input stylesheet`)
      process.exit(1)
    }
    try {

      if (!existsSync(baseConfig.output)) {
        console.log('ℹ️  Output file does not exist')
        return
      }

      await unlink(baseConfig.output)
      console.log(`✅ Removed ${baseConfig.output}`)
    }
    catch (error) {
      console.error('❌ Failed to remove output file:', error)
      process.exit(1)
    }
  })

// Preflight command - Generate just the preflight CSS
cli
  .command('preflight', 'Generate preflight CSS only')
  .option('--output <path>', 'Output CSS file path', { default: './preflight.css' })
  .example('cssx preflight')
  .example('cssx preflight --output ./reset.css')
  .action(async (options: { output?: string }) => {
    try {
      const outputPath = options.output || './preflight.css'
      const preflightCSS = tailwindPreflight.getCSS()

      await Bun.write(outputPath, preflightCSS)
      console.log(`✅ Generated preflight CSS`)
      console.log(`📝 Output: ${outputPath}`)

      const file = Bun.file(outputPath)
      const sizeKB = (file.size / 1024).toFixed(2)
      console.log(`📦 File size: ${sizeKB} KB`)
    }
    catch (error) {
      console.error('❌ Failed to generate preflight CSS:', error)
      process.exit(1)
    }
  })

// Version command
cli
  .command('version', 'Show the version of ts-css')
  .action(() => {
    console.log(version)
  })

cli.version(version)
cli.help()

await run(cli)
