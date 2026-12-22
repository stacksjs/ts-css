import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { build } from '../../src/engine/build'
import { defaultConfig } from '../../src/engine/config'
import { Scanner } from '../../src/engine/scanner'

// Within one utility rank, rules emit in the order their classes were found,
// so that order has to be the same on every run. It used to follow whichever
// glob and file read finished first, and a rebuild of unchanged sources could
// reorder same-specificity utilities that set the same property.
const DIR = join(import.meta.dir, '.scan-order-test')
const rel = relative(process.cwd(), DIR)

// Files of very different sizes, spread over two patterns, so reads finish out
// of order. Each holds two classes found nowhere else, plus shared ones.
const FILES = Array.from({ length: 60 }, (_, i) => {
  const name = `${i % 2 ? 'b' : 'a'}/f${String(i).padStart(2, '0')}.html`
  const pad = 'x'.repeat(((i * 7919) % 60) * 4096)
  return { name, body: `<div class="p-${i % 13} m-${i % 11} text-center"></div><!-- ${pad} --><i class="mx-${i % 9} w-${i}"></i>` }
})

function expectedOrder(): string[] {
  const seen = new Set<string>()
  for (const f of [...FILES].sort((x, y) => (x.name < y.name ? -1 : 1))) {
    for (const cls of f.body.match(/class="([^"]*)"/g)!.flatMap(m => m.slice(7, -1).split(' ')))
      seen.add(cls)
  }
  return [...seen]
}

describe('scan order', () => {
  beforeAll(async () => {
    await mkdir(join(DIR, 'a'), { recursive: true })
    await mkdir(join(DIR, 'b'), { recursive: true })
    for (const f of FILES)
      await writeFile(join(DIR, f.name), f.body)
  })
  afterAll(() => rm(DIR, { recursive: true, force: true }))

  it('reports classes file by file in path order, whatever finishes first', async () => {
    const patterns = [`${rel}/b/*.html`, `${rel}/a/*.html`]
    for (let run = 0; run < 5; run++) {
      const { classes } = await new Scanner(patterns).scan()
      expect([...classes]).toEqual(expectedOrder())
    }
  })

  it('builds the same stylesheet on every run', async () => {
    const config = { ...defaultConfig, content: [`${rel}/**/*.html`], output: '', minify: false }
    const first = (await build(config)).css
    for (let run = 0; run < 4; run++)
      expect((await build(config)).css).toBe(first)
  })
})
