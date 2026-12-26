import type { AppliedUtilities, CSSGenerator } from './generator'
import type { Theme } from './types'
import { Tokenizer, TokenType } from '../parse'
import { composedVariablesToCSS } from './composed'
import { resolveThemeCalls } from './theme-function'

/**
 * Processing an authored stylesheet.
 *
 * `@apply` expands to the declarations the named utilities produce, and
 * `theme()` reads the registered theme. Both are driven from the real
 * generator, so a utility expands to exactly what it would have emitted on
 * its own. Everything else is left as written, nesting included: that is
 * native CSS, and it is also what a utility with a variant becomes, since
 * `&:hover` holds for every selector of the rule it is in.
 */

export interface StylesheetResult {
  css: string
  /**
   * `@charset` and `@import`, which only work at the top of a file. They are
   * not in `css`, so that it can be put after other rules.
   */
  head: string
  /** Utilities named by `@apply` that the engine could not generate. */
  unknownUtilities: string[]
  /** `theme()` lookups that resolved to nothing. */
  unknownThemePaths: string[]
  /** Every `@apply` that is not inside a rule, where it means nothing. */
  misplacedApplies: string[]
}

/** What a `{` opened. */
interface OpenBlock {
  /** Whether the declarations in it apply to something. */
  inRule: boolean
  /** Whether that is a pseudo-element, which nothing can be nested under. */
  pseudoElement: boolean
}

const TOP_LEVEL: OpenBlock = { inRule: false, pseudoElement: false }

/** The list of an `@apply` as separate utilities; a space inside brackets does not end one. */
function splitUtilities(list: string): string[] {
  const utilities: string[] = []
  let depth = 0
  let current = ''
  for (const character of list) {
    if (character === '[' || character === '(')
      depth++
    else if (character === ']' || character === ')')
      depth = Math.max(0, depth - 1)
    if (!/\s/.test(character)) {
      current += character
    }
    else if (depth > 0) {
      current += '_'
    }
    else if (current !== '') {
      utilities.push(current)
      current = ''
    }
  }
  if (current !== '')
    utilities.push(current)
  return utilities
}

/** Run an authored stylesheet through `theme()` and `@apply`. */
export function processStylesheet(css: string, generator: CSSGenerator, theme: Theme = generator.resolvedConfig.theme): StylesheetResult {
  const { colorVariables } = generator.resolvedConfig
  const result: StylesheetResult = { css: '', head: '', unknownUtilities: [], unknownThemePaths: [], misplacedApplies: [] }
  const keyframes: AppliedUtilities['keyframes'] = new Map()
  const variables: AppliedUtilities['variables'] = new Set()

  const { tokens } = new Tokenizer(css)
  const blocks: OpenBlock[] = []
  let copied = 0
  /** Where the statement being read starts. */
  let statement = 0
  const copyUntil = (end: number): void => {
    const themed = resolveThemeCalls(css.slice(copied, end), theme, colorVariables)
    result.css += themed.css
    result.unknownThemePaths.push(...themed.unknown)
    copied = end
  }
  /** The index of the token that ends the statement at `from`, which is not part of it unless it is a `;`. */
  const statementEnd = (from: number): number => {
    let depth = 0
    for (let i = from; i < tokens.length; i++) {
      switch (tokens[i].type) {
        case TokenType.LeftParenthesis:
        case TokenType.LeftSquareBracket:
        case TokenType.Function:
          depth++
          break
        case TokenType.RightParenthesis:
        case TokenType.RightSquareBracket:
          depth--
          break
        case TokenType.Semicolon:
        case TokenType.RightCurlyBracket:
          if (depth <= 0)
            return i
          break
      }
    }
    return tokens.length
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const block = blocks.at(-1) ?? TOP_LEVEL
    switch (token.type) {
      case TokenType.LeftCurlyBracket: {
        const prelude = css.slice(statement, token.start).replace(/\/\*[\s\S]*?\*\//g, '').trim()
        // An at-rule applies to whatever the rule it is in does.
        const conditional = prelude.startsWith('@')
        blocks.push({
          inRule: block.inRule || !conditional,
          pseudoElement: conditional ? block.pseudoElement : /::[\w-]+/.test(prelude),
        })
        statement = token.end
        break
      }
      case TokenType.RightCurlyBracket:
        blocks.pop()
        statement = token.end
        break
      case TokenType.Semicolon:
        statement = token.end
        break
      case TokenType.AtKeyword: {
        const name = css.slice(token.start, token.end).toLowerCase()
        const isHead = blocks.length === 0 && (name === '@import' || name === '@charset')
        if (name !== '@apply' && !isHead)
          break
        const last = statementEnd(i + 1)
        const end = tokens[last]?.type === TokenType.Semicolon ? tokens[last].end : tokens[last]?.start ?? css.length
        i = tokens[last]?.type === TokenType.Semicolon ? last : last - 1
        statement = end
        if (isHead) {
          copyUntil(token.start)
          result.head += `${css.slice(token.start, end).replace(/;?\s*$/, ';')}\n`
          copied = end
          break
        }
        if (!block.inRule) {
          result.misplacedApplies.push(css.slice(token.start, end).trim())
          break
        }

        copyUntil(token.start)
        copied = end
        const list = css.slice(token.end, end).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/[;\s]+$/, '')
        const important = /\s!important$/.test(list)
        const line = css.lastIndexOf('\n', token.start - 1) + 1
        const applied = generator.applied(splitUtilities(important ? list.replace(/\s!important$/, '') : list), {
          important,
          indent: /^[ \t]*/.exec(css.slice(line, token.start))![0],
        })
        result.unknownUtilities.push(...applied.unknown)
        // `&:hover` in a rule for `a::before` would match nothing.
        if (block.pseudoElement)
          result.unknownUtilities.push(...applied.nested)
        result.css += applied.css
        for (const [keyframesName, steps] of applied.keyframes)
          keyframes.set(keyframesName, steps)
        for (const variable of applied.variables)
          variables.add(variable)
        break
      }
    }
  }
  copyUntil(css.length)

  const additions = [...keyframes].filter(([name]) => !generator.hasKeyframes(name)).map(([, steps]) => steps)
  if (variables.size > 0)
    additions.push(composedVariablesToCSS(variables))
  if (additions.length > 0)
    result.css = `${result.css.trimEnd()}\n\n${additions.join('\n\n')}\n`
  return result
}

/** Expand every `@apply` in a stylesheet. */
export function expandApply(css: string, generator: CSSGenerator): { css: string, unknown: string[] } {
  const { head, css: body, unknownUtilities } = processStylesheet(css, generator)
  return { css: head + body, unknown: unknownUtilities }
}

/**
 * Whether a stylesheet still has an `@apply`. A preflight is shipped as it is,
 * so one in there reaches the browser, which drops it without a word.
 */
export function containsApply(css: string): boolean {
  return css.includes('@apply') && new Tokenizer(css).tokens.some(token =>
    token.type === TokenType.AtKeyword && css.slice(token.start, token.end).toLowerCase() === '@apply')
}
