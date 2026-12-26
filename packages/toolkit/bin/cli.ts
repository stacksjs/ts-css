#!/usr/bin/env bun
/**
 * ts-css CLI — minify, parse, or round-trip CSS files.
 */

import { readFileSync } from 'node:fs'
import { CLI } from '@stacksjs/clapp'
import { version } from '../package.json'
import { minify, minifyBlock } from '../src/optimize'
import { generate, parse } from '../src/parse'
import { run } from './run'

interface OutputOptions {
  output?: string
}

/** The text of a file, or of standard input for `-`. */
function readSource(file: string): string {
  try {
    return readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '')
  }
  catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    process.stderr.write(missing ? `ts-css: file not found: ${file}\n` : `ts-css: could not read ${file}: ${(error as Error).message}\n`)
    process.exit(1)
  }
}

async function write(text: string, options: OutputOptions): Promise<void> {
  if (options.output)
    await Bun.write(options.output, text)
  else
    process.stdout.write(text)
}

const cli = new CLI('ts-css')

cli
  .command('minify <file>', 'Minify a CSS file, or standard input for -')
  .option('--output <path>', 'Write to a file instead of standard output')
  .option('--no-comments', 'Strip /*!*/ comments too')
  .option('--block', 'Treat input as a declarationList (style="…" body)')
  .action(async (file: string, options: OutputOptions & { comments: boolean, block: boolean }) => {
    const css = readSource(file)
    const minOptions = { comments: options.comments === false ? false : ('exclamation' as const) }
    await write((options.block ? minifyBlock : minify)(css, minOptions).css, options)
  })

cli
  .command('parse <file>', 'Parse a CSS file and print its AST as JSON')
  .option('--output <path>', 'Write to a file instead of standard output')
  .option('--positions', 'Include source locations on every node')
  .action(async (file: string, options: OutputOptions & { positions: boolean }) => {
    await write(JSON.stringify(parse(readSource(file), { positions: options.positions }), null, 2), options)
  })

cli
  .command('format <file>', 'Round-trip CSS through parser/generator (deterministic single-line output)')
  .option('--output <path>', 'Write to a file instead of standard output')
  .action(async (file: string, options: OutputOptions) => {
    await write(generate(parse(readSource(file))), options)
  })

cli.command('version', 'Show the version of the CLI').action(() => {
  console.log(version)
})

cli.version(version)
cli.help()
await run(cli)
