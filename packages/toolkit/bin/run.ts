import type { CLI } from '@stacksjs/clapp'
import process from 'node:process'

/** Run a command line, reporting a mistake in it without a stack trace. */
export async function run(cli: CLI): Promise<void> {
  // `ts-css parse a.css | head` closes the pipe early, which is not an error.
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE')
      throw error
    process.exit(0)
  })
  try {
    await cli.parse()
  }
  catch (error) {
    if (!(error instanceof Error) || error.name !== 'ClappError')
      throw error
    console.error(`❌ ${error.message}`)
    process.exitCode = 1
  }
}
