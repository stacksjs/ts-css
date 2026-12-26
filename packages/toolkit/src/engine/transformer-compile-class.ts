import type { CssConfig } from './types'
import { CSSGenerator } from './generator'

export interface CompileClassOptions {
  /**
   * Trigger string to mark classes for compilation
   * @default ':tc:'
  */
  trigger?: string
  /**
   * Prefix for generated class names
   * @default 'tc-'
  */
  classPrefix?: string
  /**
   * Hash function to generate class names
  */
  hashFn?: (content: string) => string
  /**
   * Layer name for compiled classes
   * @default 'shortcuts'
  */
  layer?: string
}

/**
 * Simple hash function for generating class names
*/
function simpleHash(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = (hash << 5) - hash + char
    hash = hash & hash // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36)
}

interface MarkedAttribute {
  /** Where the value starts and ends, without its quotes. */
  start: number
  end: number
  classes: string[]
}

/**
 * Every `class=":tc: ..."` and `className=":tc: ..."`. A value ends at the
 * quote it starts with: `content-['x']` may have the other kind in it.
 */
function* markedAttributes(content: string, trigger: string): Generator<MarkedAttribute> {
  for (const match of content.matchAll(/(?<![\w$.:@-])class(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const value = match[1] ?? match[2]!
    const text = value.trimStart()
    if (!text.startsWith(trigger))
      continue
    // Sorted and without repeats, so that the same classes share a name.
    const classes = [...new Set(text.slice(trigger.length).split(/\s+/).filter(Boolean))].sort()
    if (classes.length === 0)
      continue
    const end = match.index + match[0].length - 1
    yield { start: end - value.length, end, classes }
  }
}

/**
 * Extract compile class markers from content
*/
export function extractCompileClasses(
  content: string,
  options: CompileClassOptions = {},
): Map<string, string[]> {
  const compiledClasses = new Map<string, string[]>()
  for (const { classes } of markedAttributes(content, options.trigger || ':tc:'))
    compiledClasses.set(classes.join(' '), classes)
  return compiledClasses
}

/**
 * Transform content by replacing compile markers with generated class names
*/
export function transformContent(
  content: string,
  compiledClassMap: Map<string, string>,
  options: CompileClassOptions = {},
): string {
  let transformed = ''
  let copied = 0
  for (const { start, end, classes } of markedAttributes(content, options.trigger || ':tc:')) {
    const className = compiledClassMap.get(classes.join(' '))
    if (className === undefined)
      continue
    transformed += content.slice(copied, start) + className
    copied = end
  }
  return transformed + content.slice(copied)
}

/**
 * Generate class names for compiled classes
*/
export function generateCompiledClassNames(
  compiledClasses: Map<string, string[]>,
  options: CompileClassOptions = {},
): Map<string, string> {
  const classPrefix = options.classPrefix || 'tc-'
  const hashFn = options.hashFn || simpleHash

  const classMap = new Map<string, string>()

  for (const [classKey] of compiledClasses) {
    const hash = hashFn(classKey)
    const generatedClassName = `${classPrefix}${hash}`
    classMap.set(classKey, generatedClassName)
  }

  return classMap
}

/**
 * Main transformer class
*/
export class CompileClassTransformer {
  private compiledClasses = new Map<string, string[]>()
  private classNameMap = new Map<string, string>()
  private options: CompileClassOptions

  constructor(options: CompileClassOptions = {}) {
    this.options = {
      trigger: ':tc:',
      classPrefix: 'tc-',
      layer: 'shortcuts',
      ...options,
    }
  }

  /**
   * Process a file and extract compile classes
  */
  processFile(content: string): { content: string, hasChanges: boolean } {
    const extracted = extractCompileClasses(content, this.options)

    if (extracted.size === 0) {
      return { content, hasChanges: false }
    }

    // Merge with existing compiled classes
    let hasNewClasses = false
    for (const [key, classes] of extracted) {
      if (!this.compiledClasses.has(key)) {
        this.compiledClasses.set(key, classes)
        hasNewClasses = true
      }
    }

    // Generate class names if we have new classes
    if (hasNewClasses || this.classNameMap.size !== this.compiledClasses.size) {
      this.classNameMap = generateCompiledClassNames(this.compiledClasses, this.options)
    }

    // Transform the content
    const transformed = transformContent(content, this.classNameMap, this.options)

    return {
      content: transformed,
      hasChanges: transformed !== content,
    }
  }

  /**
   * Get all compiled classes and their generated names
  */
  getCompiledClasses(): Map<string, { className: string, utilities: string[] }> {
    const result = new Map<string, { className: string, utilities: string[] }>()

    for (const [key, utilities] of this.compiledClasses) {
      const className = this.classNameMap.get(key)
      if (className) {
        result.set(key, { className, utilities })
      }
    }

    return result
  }

  /**
   * The stylesheet for the compiled classes alone.
   */
  generateCSS(config: CssConfig, generator: CSSGenerator = new CSSGenerator(config)): string {
    for (const { className, utilities } of this.getCompiledClasses().values())
      generator.generateCompiledClass(className, utilities)
    return generator.toCSS(false)
  }

  /**
   * Reset the transformer state
  */
  reset(): void {
    this.compiledClasses.clear()
    this.classNameMap.clear()
  }

  /**
   * Get statistics about compiled classes
  */
  getStats(): {
    totalGroups: number
    totalUtilities: number
    averageUtilitiesPerGroup: number
  } {
    let totalUtilities = 0
    for (const [, utilities] of this.compiledClasses) {
      totalUtilities += utilities.length
    }

    return {
      totalGroups: this.compiledClasses.size,
      totalUtilities,
      averageUtilitiesPerGroup: this.compiledClasses.size > 0
        ? totalUtilities / this.compiledClasses.size
        : 0,
    }
  }
}
