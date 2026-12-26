import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// End-to-end tests for the CLI config resolution (issue #15): `--config`
// with a relative path must resolve from the invocation cwd (not the CLI's
// install dir), and with no flag the cwd's css.config.ts must be
// auto-discovered — including output path, safelist, and shortcuts.

const CLI = join(import.meta.dir, '..', '..', 'bin', 'cssx.ts')
const TEST_DIR = join(import.meta.dir, '.cli-test')

async function runCli(args: string[], cwd: string, entry = CLI): Promise<{ exitCode: number, out: string }> {
  const proc = Bun.spawn(['bun', entry, ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { exitCode, out: stdout + stderr }
}

describe('CLI config resolution (issue #15)', () => {
  beforeAll(async () => {
    await mkdir(join(TEST_DIR, 'src'), { recursive: true })
    await writeFile(
      join(TEST_DIR, 'css.config.ts'),
      `export default {
  content: ['./src/**/*.html'],
  output: './out/styles.css',
  minify: false,
  safelist: ['animate-pulse', 'bg-blue-500'],
  shortcuts: { btn: 'px-4 hover:bg-blue-700' },
}
`,
    )
    await writeFile(join(TEST_DIR, 'src', 'index.html'), '<div class="p-4 btn">hi</div>')
  })

  afterAll(async () => {
    await rm(TEST_DIR, { recursive: true, force: true })
  })

  it('resolves a relative --config path against cwd', async () => {
    await rm(join(TEST_DIR, 'out'), { recursive: true, force: true })
    const { exitCode, out } = await runCli(['build', '--config', './css.config.ts'], TEST_DIR)
    expect(out).not.toContain('Failed to load config')
    expect(exitCode).toBe(0)
    const css = await Bun.file(join(TEST_DIR, 'out', 'styles.css')).text()
    expect(css).toContain('.bg-blue-500')
  })

  it('auto-discovers css.config.ts in cwd without --config', async () => {
    await rm(join(TEST_DIR, 'out'), { recursive: true, force: true })
    const { exitCode } = await runCli(['build'], TEST_DIR)
    expect(exitCode).toBe(0)
    // The config's output path was honored (not the ./dist/styles.css default)
    expect(await Bun.file(join(TEST_DIR, 'out', 'styles.css')).exists()).toBe(true)
  })

  it('honors safelist keyframes and shortcut variants through the build', async () => {
    await rm(join(TEST_DIR, 'out'), { recursive: true, force: true })
    const { exitCode } = await runCli(['build'], TEST_DIR)
    expect(exitCode).toBe(0)
    const css = await Bun.file(join(TEST_DIR, 'out', 'styles.css')).text()
    // Safelisted animate-pulse builds without crashing and pulls its keyframes
    expect(css).toContain('@keyframes pulse')
    // Shortcut from the discovered config expands variants onto its selector
    expect(css).toContain('.btn:hover')
  })

  it('honors --no-preflight', async () => {
    await rm(join(TEST_DIR, 'out'), { recursive: true, force: true })
    const { exitCode } = await runCli(['build', '--no-preflight'], TEST_DIR)
    expect(exitCode).toBe(0)
    const css = await Bun.file(join(TEST_DIR, 'out', 'styles.css')).text()
    expect(css).not.toContain('box-sizing: border-box')
    expect(css).toContain('.p-4')
  })

  it('includes preflight by default', async () => {
    await rm(join(TEST_DIR, 'out'), { recursive: true, force: true })
    const { exitCode } = await runCli(['build'], TEST_DIR)
    expect(exitCode).toBe(0)
    const css = await Bun.file(join(TEST_DIR, 'out', 'styles.css')).text()
    expect(css).toContain('box-sizing: border-box')
  })

  it('errors clearly when --config points at a missing file', async () => {
    const { exitCode, out } = await runCli(['build', '--config', './nope.config.ts'], TEST_DIR)
    expect(exitCode).toBe(1)
    expect(out).toContain('Config file not found')
  })
})

describe('CLI analyze', () => {
  it('counts real occurrences and groups negatives/arbitrary correctly', async () => {
    await Bun.write(join(TEST_DIR, 'src', 'more.html'), '<div class="p-4 p-4 -mt-2 [mask-type:luminance]"><span class="p-4"></span></div>')
    const { exitCode, out } = await runCli(['analyze', '--json'], TEST_DIR)
    expect(exitCode).toBe(0)
    const stats = JSON.parse(out.slice(out.indexOf('{')))
    const top = stats.topClasses[0]
    // p-4 appears 4 times across the fixture files — must rank first with a real count
    expect(top.class).toBe('p-4')
    expect(top.count).toBeGreaterThanOrEqual(3)
    // negative utilities group under their root, not 'other'; arbitrary props under 'arbitrary'
    expect(stats.utilityGroups.mt).toBe(1)
    expect(stats.utilityGroups.arbitrary).toBe(1)
    expect(stats.outputSize).toBeGreaterThan(0)
  })
})

describe('CLI diagnostics', () => {
  it('warns when a content pattern matches no files', async () => {
    await writeFile(
      join(TEST_DIR, 'typo.config.ts'),
      `export default { content: ['./nonexistent/**/*.html'], output: './out/t.css', minify: false }\n`,
    )
    const { exitCode, out } = await runCli(['build', '--config', './typo.config.ts'], TEST_DIR)
    expect(exitCode).toBe(0)
    expect(out).toContain('Content pattern matched no files')
  })
})

describe('public CLI entry and generated config', () => {
  it('initializes and builds a project through the root launcher', async () => {
    const cwd = join(import.meta.dir, '.cli-init-test')
    const launcher = join(import.meta.dir, '..', '..', '..', '..', 'cssx')
    await mkdir(join(cwd, 'src'), { recursive: true })
    try {
      const initialized = await runCli(['init'], cwd, launcher)
      expect(initialized.exitCode).toBe(0)
      const config = await Bun.file(join(cwd, 'css.config.ts')).text()
      const moduleName = /from '([^']+)'/.exec(config)?.[1]
      expect(moduleName).toBe('@stacksjs/ts-css/engine')
      expect(Bun.resolveSync(moduleName!, cwd)).toBeTruthy()
      await writeFile(join(cwd, 'src', 'index.html'), '<main class="flex p-4 dark:bg-gray-900">HQ</main>')
      const built = await runCli(['build'], cwd, launcher)
      expect(built.exitCode).toBe(0)
      const css = await Bun.file(join(cwd, 'dist', 'styles.css')).text()
      expect(css).toContain('display: flex')
      expect(css).toContain('padding: 1rem')
      expect(css).toContain('dark\\:bg-gray-900')
    }
    finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })
})

describe('a project on the command line', () => {
  const root = join(import.meta.dir, '.cli-projects')
  let count = 0

  /** A new project with these files. */
  async function project(files: Record<string, string>): Promise<string> {
    const directory = join(root, String(count++))
    for (const [path, content] of Object.entries(files))
      await Bun.write(join(directory, path), content)
    return directory
  }
  const read = (directory: string, path: string): Promise<string> => Bun.file(join(directory, path)).text()
  const json = (config: object): string => JSON.stringify({ content: ['./src/*.html'], output: 'out.css', includePreflight: false, ...config })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.concurrent('reads a config the same way whether it is found or named', async () => {
    const directory = await project({
      'css.config.ts': `export default ${json({ theme: { colors: { brand: '#123456' } } })}`,
      'src/a.html': '<p class="text-brand text-red-500">',
    })
    await runCli(['build'], directory)
    const found = await read(directory, 'out.css')
    await runCli(['build', '--config', 'css.config.ts'], directory)
    expect(await read(directory, 'out.css')).toBe(found)
    expect(found).toContain('#123456')
    expect(found).toContain('oklch(')
  })

  it.concurrent('does not build with the defaults when the config is broken', async () => {
    const directory = await project({ 'css.config.ts': 'export default { output: oops', 'src/a.html': '<p class="p-4">' })
    const { exitCode, out } = await runCli(['build'], directory)
    expect(exitCode).toBe(1)
    expect(out).toContain('Failed to load config')
    expect(await Bun.file(join(directory, 'dist/styles.css')).exists()).toBe(false)
  })

  it.concurrent('names settings that do not exist', async () => {
    const directory = await project({ 'css.config.json': json({ ouput: 'x.css' }), 'src/a.html': '<p class="p-4">' })
    expect((await runCli(['build'], directory)).out).toContain('css.config.json: unknown setting `ouput`')
  })

  it.concurrent('compiles classes into copies, so that every build finds them', async () => {
    const source = '<p class=":tc: p-4 m-1">'
    const directory = await project({ 'css.config.json': json({ output: 'dist/out.css', compileClass: { enabled: true } }), 'src/a.html': source })
    await runCli(['build'], directory)
    const css = await read(directory, 'dist/out.css')
    expect(css).toContain('margin:0.25rem')
    expect(await read(directory, 'src/a.html')).toBe(source)
    expect(await read(directory, 'dist/src/a.html')).toMatch(/^<p class="tc-\w+">$/)
    await runCli(['build'], directory)
    expect(await read(directory, 'dist/out.css')).toBe(css)
  })

  it.concurrent('never replaces the input stylesheet', async () => {
    const directory = await project({ 'css.config.json': json({ input: './app.css', output: 'x/../app.css' }), 'app.css': 'a{@apply p-4}', 'src/a.html': '' })
    for (const command of ['build', 'clean'])
      expect((await runCli([command], directory)).exitCode).toBe(1)
    expect(await read(directory, 'app.css')).toBe('a{@apply p-4}')
  })

  it.concurrent('keeps imports of the input stylesheet on top', async () => {
    const directory = await project({
      'css.config.json': json({ input: 'app.css', minify: true }),
      'app.css': '\uFEFF@import "x.css";\n\na { @apply p-4; }\n',
      'src/a.html': '<p class="flex">',
    })
    await runCli(['build'], directory)
    expect(await read(directory, 'out.css')).toMatch(/^@import "x\.css";\.flex\{display:flex\}\s*a\{padding:1rem\}$/)
  })

  it.concurrent('counts whole classes, and only real ones', async () => {
    const directory = await project({ 'css.config.json': json({}), 'src/a.html': '<p class="p-4 gap-4 not-a-class"><p class="p-4 md:p-4">' })
    const { out } = await runCli(['analyze', '--json'], directory)
    const stats = JSON.parse(out)
    expect(stats.totalClasses).toBe(3)
    expect(stats.topClasses).toEqual([{ class: 'p-4', count: 2 }, { class: 'gap-4', count: 1 }, { class: 'md:p-4', count: 1 }])
    expect(stats.utilityGroups).toEqual({ p: 2, gap: 1 })
    expect((await runCli(['analyze', '--top', 'x'], directory)).exitCode).toBe(1)
  })

  it.concurrent('reports a wrong option without a stack trace', async () => {
    const directory = await project({ 'src/a.html': '' })
    const { exitCode, out } = await runCli(['build', '--bogus'], directory)
    expect(exitCode).toBe(1)
    expect(out).toContain('--bogus')
    expect(out).not.toMatch(/^\s+at /m)
  })

  it.concurrent('keeps watching through new files and a broken config', async () => {
    const directory = await project({
      'css.config.json': json({ content: ['./src/**/*.vue'], input: 'app.css' }),
      'src/a.vue': '<p class="p-1">',
      'app.css': 'a{@apply m-1}',
    })
    const watching = Bun.spawn(['bun', CLI, 'watch'], { cwd: directory, stdout: 'ignore', stderr: 'ignore' })
    const until = async (expected: string): Promise<void> => {
      for (let i = 0; i < 80; i++) {
        const file = Bun.file(join(directory, 'out.css'))
        if (await file.exists() && (await file.text()).includes(expected))
          return
        await Bun.sleep(100)
      }
      throw new Error(`never built ${expected}`)
    }
    try {
      await until('.p-1')
      await Bun.write(join(directory, 'src/new/b.vue'), '<p class="p-2">')
      await until('.p-2')
      await Bun.write(join(directory, 'app.css'), 'a{@apply m-3}')
      await until('.75rem')
      await Bun.write(join(directory, 'css.config.json'), '{')
      await Bun.sleep(400)
      expect(watching.exitCode).toBeNull()
      await Bun.write(join(directory, 'css.config.json'), json({ content: ['./src/**/*.vue'], safelist: ['p-7'] }))
      await until('.p-7')
    }
    finally {
      watching.kill()
      await watching.exited
    }
  }, 40_000)
})

describe('ts-css', () => {
  const TOOL = join(import.meta.dir, '..', '..', 'bin', 'cli.ts')

  it.concurrent.each([
    [['minify', '-'], 'a{color:red}'],
    [['format', '-'], 'a{color:red}'],
  ])('%j reads standard input', async (args, expected) => {
    const proc = Bun.spawn(['bun', TOOL, ...args], { stdin: new Blob(['\uFEFFa { color: red }']), stdout: 'pipe', stderr: 'pipe' })
    expect(await new Response(proc.stdout).text()).toBe(expected)
  })

  it.concurrent('writes to a file', async () => {
    const output = join(import.meta.dir, '.cli-output.css')
    const proc = Bun.spawn(['bun', TOOL, 'minify', '-', '--output', output], { stdin: new Blob(['a { color: red }']), stdout: 'pipe', stderr: 'pipe' })
    expect(await new Response(proc.stdout).text()).toBe('')
    await proc.exited
    expect(await Bun.file(output).text()).toBe('a{color:red}')
    await rm(output)
  })
})
