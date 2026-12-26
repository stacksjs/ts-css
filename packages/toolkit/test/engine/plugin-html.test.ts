import { afterAll, expect, it } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultConfig } from '../../src/engine/config'
import { plugin } from '../../src/engine/plugin'

const page = join(import.meta.dir, '.plugin-page.html')

afterAll(() => rm(page, { force: true }))

type Handler = (args: { path: string }) => Promise<{ contents: string }>

/** What the plugin makes of a page. */
async function load(html: string): Promise<string> {
  await Bun.write(page, html)
  let handle: Handler | undefined
  const build = {
    onLoad: (_: unknown, handler: Handler) => {
      handle = handler
    },
  }
  await plugin({ includePreflight: false, config: { minify: true, theme: defaultConfig.theme } }).setup(build as any)
  return (await handle!({ path: page })).contents
}

it('puts CSS in the head as it is, whatever is in it', async () => {
  // `$'` stands for what follows a match when it is in a replacement string.
  const html = await load(`<HEAD></HEAD><p class="[&[href$='.pdf']]:flex">`)
  expect(html).toBe(`<HEAD><style>.\\[\\&\\[href\\$\\=\\'\\.pdf\\'\\]\\]\\:flex[href$='.pdf']{display:flex}</style>\n</HEAD><p class="[&[href$='.pdf']]:flex">`)
})
