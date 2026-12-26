import type { CompileClassTransformer } from './transformer-compile-class'
import type { ExtractClassesOptions } from './extract'
import { extractClasses } from './extract'
import { findFiles } from './files'

/**
 * How many files to read at once. High enough to keep the disk busy, low
 * enough to stay well clear of the default file-descriptor limit.
 */
const MAX_OPEN_FILES = 32

export interface ScanResult {
  classes: Set<string>
  transformedFiles: Map<string, string>
  /** Content patterns that matched no files (likely config typos). */
  unmatchedPatterns: string[]
}

/**
 * Scans files for utility classes using Bun's fast Glob API
*/
export class Scanner {
  constructor(
    private patterns: string[],
    private transformer: CompileClassTransformer | null | undefined = undefined,
    private extractOptions: ExtractClassesOptions | undefined = undefined,
  ) {}

  /**
   * Scan all files matching the patterns and extract utility classes
  */
  async scan(): Promise<ScanResult> {
    const allClasses = new Set<string>()
    const transformedFiles = new Map<string, string>()
    const { files, unmatched } = await findFiles(this.patterns)

    // Globs and reads finish in no fixed order, but within one utility rank
    // rules emit in the order their classes were found. Merge each file's
    // classes in path order so an unchanged source tree always builds the same
    // stylesheet.
    files.sort()
    const perFile: (Set<string> | undefined)[] = Array.from({ length: files.length })

    // Read with a bounded worker pool: unbounded Promise.all over a large repo
    // opens every file at once and hits the process file-descriptor limit,
    // while reading one at a time leaves the disk idle between awaits.
    const concurrency = Math.min(files.length, MAX_OPEN_FILES)
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < files.length) {
        const index = next++
        const file = files[index]
        try {
          let content = await Bun.file(file).text()

          // Apply transformer if enabled
          if (this.transformer) {
            const result = this.transformer.processFile(content)
            if (result.hasChanges) {
              transformedFiles.set(file, result.content)
              content = result.content
            }
          }

          perFile[index] = extractClasses(content, this.extractOptions)
        }
        catch {
          // Skip unreadable files (permission/FS errors). Note: binary
          // content does NOT throw — text() decodes it — so extension
          // globs should target source files only.
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, worker))
    for (const classes of perFile) {
      if (classes === undefined)
        continue
      for (const cls of classes)
        allClasses.add(cls)
    }

    return { classes: allClasses, transformedFiles, unmatchedPatterns: unmatched }
  }

  /**
   * Scan a single file for utility classes
  */
  async scanFile(filePath: string): Promise<Set<string>> {
    try {
      const content = await Bun.file(filePath).text()
      return extractClasses(content, this.extractOptions)
    }
    catch {
      return new Set<string>()
    }
  }

  /**
   * Scan content string for utility classes
  */
  scanContent(content: string): Set<string> {
    return extractClasses(content, this.extractOptions)
  }
}
