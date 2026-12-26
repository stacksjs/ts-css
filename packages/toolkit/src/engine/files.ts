import { stat } from 'node:fs/promises'
import { isAbsolute, normalize, relative, resolve, sep } from 'node:path'
import { Glob } from 'bun'

export interface FoundFiles {
  /** Each file once, in the order of the patterns. */
  files: string[]
  /** The patterns that found nothing. */
  unmatched: string[]
}

/**
 * The files that content patterns stand for, without those a pattern starting
 * with `!` stands for. `node_modules` is only searched by patterns that name it.
 *
 * A path to a file is that file, even when it is absolute or has brackets in
 * its name, as in `app/[id]/page.tsx`.
 */
export async function findFiles(patterns: readonly string[], cwd: string = '.'): Promise<FoundFiles> {
  const excluded = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => slashes(normalize(pattern.slice(1))))
  const wanted = patterns.filter(pattern => !pattern.startsWith('!'))
  const found = await Promise.all(wanted.map(pattern => match(pattern, cwd)))

  const files = new Map<string, string>()
  for (const file of found.flat()) {
    const path = resolve(cwd, file)
    if (!files.has(path) && !excluded.some(pattern => isMatch(pattern, path, cwd)))
      files.set(path, file)
  }
  return { files: [...files.values()], unmatched: wanted.filter((_, index) => found[index]!.length === 0) }
}

async function match(pattern: string, cwd: string): Promise<string[]> {
  if (await isFile(resolve(cwd, pattern)))
    return [pattern]
  const files: string[] = []
  try {
    for await (const file of new Glob(pattern).scan(cwd)) {
      if (pattern.includes('node_modules') || !/(?:^|[\\/])node_modules[\\/]/.test(file))
        files.push(file)
    }
  }
  catch {
    // A pattern that starts in a directory that does not exist finds nothing.
  }
  return files
}

function isMatch(pattern: string, path: string, cwd: string): boolean {
  const text = slashes(isAbsolute(pattern) ? path : relative(resolve(cwd), path))
  return text === pattern || new Glob(pattern).match(text)
}

function slashes(path: string): string {
  return path.split(sep).join('/')
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  }
  catch {
    return false
  }
}
