import type { Stats } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Glob } from 'bun'

/** When each file changed last, and its size. */
export type Snapshot = Map<string, string>

const INTERVAL = 100
/** How long files have to be quiet: saving one can take several steps. */
const SETTLE = 50

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

/**
 * Notices when the files of a project change.
 *
 * Modification times are compared rather than asking the system for events:
 * it behaves the same everywhere, network drives and containers included, and
 * a new file or directory that matches a pattern is noticed as well. How often
 * depends on how long looking takes, so a large project does not keep a core
 * busy.
 */
export class Watcher {
  /** `extra` are files outside the patterns, such as the config; they may not exist. */
  constructor(private readonly patterns: readonly string[], private readonly extra: readonly string[] = []) {}

  async snapshot(): Promise<Snapshot> {
    const paths = new Set(this.extra)
    await Promise.all(this.patterns.map(async (pattern) => {
      try {
        for await (const file of new Glob(pattern).scan('.'))
          paths.add(file)
      }
      catch {
        // Its directory does not exist, or not yet.
      }
    }))
    const snapshot: Snapshot = new Map()
    await Promise.all(Array.from(paths, async (path) => {
      let stats: Stats
      try {
        stats = await stat(path)
      }
      catch {
        return
      }
      snapshot.set(path, `${stats.mtimeMs}:${stats.size}`)
    }))
    return snapshot
  }

  /** Resolves with the path of a file that differs from `before`, once they stop changing. */
  async wait(before: Snapshot): Promise<string> {
    let pause = INTERVAL
    for (;;) {
      await sleep(pause)
      const started = performance.now()
      let now = await this.snapshot()
      pause = Math.min(2000, Math.max(INTERVAL, (performance.now() - started) * 10))
      const changed = difference(before, now)
      if (changed === undefined)
        continue
      for (;;) {
        await sleep(SETTLE)
        const later = await this.snapshot()
        if (difference(now, later) === undefined)
          return changed
        now = later
      }
    }
  }
}

/** A file that was changed, added or removed. */
function difference(before: Snapshot, after: Snapshot): string | undefined {
  for (const [path, stamp] of after) {
    if (before.get(path) !== stamp)
      return path
  }
  for (const path of before.keys()) {
    if (!after.has(path))
      return path
  }
  return undefined
}
