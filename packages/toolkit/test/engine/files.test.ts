import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findFiles } from '../../src/engine/files'

let root = ''

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ts-css-files-'))
  for (const file of ['src/a.html', 'src/a.test.html', 'src/tests/b.html', 'app/[id]/page.html', 'node_modules/x/c.html'])
    await Bun.write(join(root, file), '')
})

afterAll(() => rm(root, { recursive: true, force: true }))

describe('findFiles', () => {
  const cases: [string[], string[]][] = [
    [['src/*.html'], ['src/a.html', 'src/a.test.html']],
    [['./**/*.html', '!./src/tests/**', '!**/*.test.html'], ['app/[id]/page.html', 'src/a.html']],
    [['!src/a.html', 'src/*.html'], ['src/a.test.html']],
    [['src/a.html', './src/a.html'], ['src/a.html']],
    [['app/[id]/page.html'], ['app/[id]/page.html']],
    [['node_modules/x/*.html'], ['node_modules/x/c.html']],
  ]
  it.each(cases)('%j', async (patterns, expected) => {
    const { files, unmatched } = await findFiles(patterns, root)
    expect(files.map(file => join(file).replaceAll('\\', '/')).sort()).toEqual(expected)
    expect(unmatched).toEqual([])
  })

  it('takes absolute paths', async () => {
    const file = join(root, 'src/a.html')
    expect((await findFiles([file], '.')).files).toEqual([file])
    expect((await findFiles([join(root, 'src/*.html'), `!${file}`], '.')).files).toEqual([join(root, 'src/a.test.html')])
  })

  it('reports what finds nothing', async () => {
    const { files, unmatched } = await findFiles(['src/*.vue', 'nowhere/*.html', '!nothing/**', 'src/a.html'], root)
    expect(files).toEqual(['src/a.html'])
    expect(unmatched).toEqual(['src/*.vue', 'nowhere/*.html'])
  })
})
