/**
 * Finds class names in source text: `class` attributes in any of the usual
 * template dialects, string literals in code, and attributes themselves.
 */
import type { AttributifyConfig, BracketSyntaxConfig } from './types'
import { bracketed, unwrapArbitrary } from './arbitrary'
import { extractAttributifyClasses } from './attributify'
import { expandBracketSyntax } from './groups'
import { splitTopLevelColons } from './parser'

export interface ExtractClassesOptions {
  attributify?: AttributifyConfig
  bracketSyntax?: BracketSyntaxConfig
  codeStrings?: CodeStringsConfig
}

/**
 * Extraction from string literals in code, not just from class attributes.
 *
 * Utility classes routinely live in code rather than in markup: a helper that
 * returns a class string, a lookup table of icons keyed by status, a signal
 * holding the current variant. Reading only attributes, those classes silently
 * never generate and the element renders unstyled, with no error.
 *
 * Only *compound* names are taken from code — see `isCompound`.
 */
export interface CodeStringsConfig {
  /**
   * Extract utility classes from string literals in scanned files.
   * Defaults to true.
   */
  enabled?: boolean
}

/** Every class name in `content`, in the order they were found. */
export function extractClasses(content: string, options: ExtractClassesOptions = {}): Set<string> {
  const extractor = new Extractor(content, options)
  extractor.classAttributes()
  if (options.codeStrings?.enabled !== false) {
    extractor.classCalls()
    extractor.codeStrings(content)
  }
  if (options.attributify?.enabled) {
    for (const name of extractAttributifyClasses(content, options.attributify))
      extractor.classes.add(name)
  }
  return extractor.classes
}

/**
 * Where a string came from, which decides how much of it to believe:
 * - `markup`: a plain class attribute, where every word is a class
 * - `expression`: a string in an expression for one, the same but without entities
 * - `code`: any other string, where words are common
 */
type Origin = 'markup' | 'expression' | 'code'

interface Literal {
  text: string
  /** Just past the closing quote. */
  end: number
}

/** What template languages put their code between. */
const HOLES = [['${', '}'], ['{{', '}}'], ['{%', '%}'], ['<%', '%>'], ['<?', '?>']] as const

/** What only takes classes, called as `cn('flex')` or as a tag, `` tw`flex` ``. */
const CLASS_CALL = /(?<![\w$])(?:(?:cn|cx|clsx|cva|tv|tw(?!\([\w$.]*\)`)|twMerge|twJoin|classNames|classnames|(?:add|toggle|remove)Class)|tw\.\w+|tw\([\w$.]*\)(?=`))(?=[(`])/g

/** `i-<collection>-<name>`, bare (`icon="i-lucide-x"`) or quoted (`:icon="'i-lucide-x'"`). */
const ICON = /(?<![\w-])i-[a-z0-9]+(?:-[a-z0-9]+)+(?![\w-])/gi

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', '#39': '\'', '#34': '"' }

class Extractor {
  readonly classes = new Set<string>()
  /** Attribute values and words read so far. A page repeats most of its own. */
  private readonly readTexts = new Set<string>()
  private readonly readWords = new Set<string>()

  /**
   * How many more characters may be looked at for the end of something. In
   * text that only resembles code every bracket may be one that never closes;
   * looking for all of them to the end of a large file takes minutes.
   */
  private patience: number

  constructor(private readonly content: string, private readonly options: ExtractClassesOptions) {
    this.patience = content.length * 32 + 1024
  }

  /**
   * `class="..."`, `className={...}`, `class:list={...}`, `:class="..."`,
   * `inputClassName="..."`, `class: "..."`, `:class => [...]`, and the ones
   * that hold a single class, `class:flex={on}` and `[class.flex]="on"`.
   */
  classAttributes(): void {
    const { content } = this
    const tags = new Tags(content)
    const names = /class/gi
    for (let match = names.exec(content); match !== null; match = names.exec(content)) {
      const at = match.index
      const spelling = match[0]
      if (spelling !== 'class' && spelling !== 'Class' && spelling !== 'CLASS')
        continue
      const before = content[at - 1] ?? ''
      // `subclass` is a word of its own, `inputClass` and `enter-class` are not.
      if (spelling === 'class' && /[a-z0-9$]/i.test(before))
        continue
      let start = at
      while (start > 0 && at - start < 64 && /[\w$.:-]/.test(content[start - 1]!))
        start--
      const prefix = content.slice(start, at)
      let index = at + spelling.length

      // `el.classList.add('flex', 'grid')`
      const method = after(content, index, /List\.\w+(?=\()/y)
      if (method !== undefined) {
        const end = this.closing(content, index + method.length)
        if (end !== undefined) {
          this.expression(content.slice(index + method.length + 1, end))
          names.lastIndex = end + 1
        }
        continue
      }
      // Blade's `@class(['flex', 'grid' => $on])`
      if (before === '@' && content[index] === '(') {
        const end = this.closing(content, index)
        if (end !== undefined) {
          this.expression(content.slice(index + 1, end))
          names.lastIndex = end + 1
        }
        continue
      }
      if (prefix === '' && before === '[' && content[index] === '.') {
        const end = this.closing(content, at - 1)
        if (end !== undefined) {
          this.words(content.slice(index + 1, end), 'expression')
          names.lastIndex = end + 1
        }
        continue
      }
      if (prefix === '' && content[index] === ':' && !content.startsWith(':list', index) && tags.enclose(at)) {
        const name = this.directive(index + 1)
        if (name !== '') {
          this.words(name, 'expression')
          names.lastIndex = index + 1 + name.length
          continue
        }
      }

      const suffix = after(content, index, /Names|Name|es|List(?==)|:list/y) ?? ''
      index += suffix.length
      // `[class]`, `[ngClass]`, `"class": ...`, `setAttribute('class', ...)`
      const opener = content[start - 1] ?? ''
      const bracketedName = opener === '[' && content[index] === ']'
      const quotedName = (opener === '"' || opener === '\'') && content[index] === opener
      if (bracketedName || quotedName)
        index++
      const separator = after(content, index, quotedName ? /\s*(?:=>|=(?!=)|:|,)\s*/y : /\s*(?:=>|\+?=(?!=)|:)\s*/y)
      if (separator === undefined)
        continue
      const inTag = separator === '=' && tags.enclose(at)
      // Ruby's `:class => "flex"` is not an expression, unlike `:class="..."`.
      const bound = !separator.includes('=>') && (bracketedName || prefix.includes(':') || prefix === 'x-' || prefix === 'ng-')
      index += separator.length
      // Lit's `class=${classMap({ flex: on })}`
      if (content.startsWith('${', index))
        index++

      switch (content[index]) {
        case '"':
        case '\'': {
          const end = this.attributeEnd(index)
          if (end === undefined)
            continue
          const value = content.slice(index + 1, end)
          if (!bound)
            this.markup(value)
          if (bound || /["'`]/.test(value))
            this.expression(value)
          names.lastIndex = end + 1
          break
        }
        // `"<p class=\"flex\">"`
        case '\\': {
          const quote = content[index + 1]
          if (quote !== '"' && quote !== '\'')
            continue
          const end = content.indexOf(`\\${quote}`, index + 2)
          this.spend((end === -1 ? content.length : end) - index)
          if (end === -1 || this.patience === 0)
            continue
          this.markup(content.slice(index + 2, end))
          names.lastIndex = end + 2
          break
        }
        case '`': {
          const literal = this.literal(content, index, 'expression')
          if (literal === undefined)
            continue
          this.words(literal.text, 'expression')
          names.lastIndex = literal.end
          break
        }
        case '{':
        case '[':
        case '(': {
          const end = this.closing(content, index)
          if (end === undefined)
            continue
          this.expression(content.slice(index + 1, end))
          names.lastIndex = end + 1
          break
        }
        case undefined:
          break
        default: {
          // `<p class=flex>`
          if (inTag) {
            const value = after(content, index, /[^\s>"'`]+/y) ?? ''
            this.words(value, 'markup')
            names.lastIndex = index + value.length
          }
          // `el.className = open ? 'flex' : 'hidden'`
          else if (suffix === 'Name') {
            const end = this.expressionEnd(index)
            this.expression(content.slice(index, end))
            names.lastIndex = end
          }
        }
      }
    }
  }

  /** The arguments of functions that only take classes. */
  classCalls(): void {
    const { content } = this
    CLASS_CALL.lastIndex = 0
    for (let match = CLASS_CALL.exec(content); match !== null; match = CLASS_CALL.exec(content)) {
      const at = match.index + match[0].length
      if (content[at] === '`') {
        const literal = this.literal(content, at, 'expression')
        if (literal === undefined)
          continue
        this.words(literal.text, 'expression')
        CLASS_CALL.lastIndex = literal.end
      }
      else {
        const end = this.closing(content, at)
        if (end === undefined)
          continue
        this.expression(content.slice(at + 1, end))
        CLASS_CALL.lastIndex = end + 1
      }
    }
  }

  /**
   * Every string literal of a source file.
   *
   * Quote handling follows JavaScript, because getting it wrong is how a
   * scanner silently loses classes. `'` and `"` literals stop at the end of a
   * line, which keeps an apostrophe in prose from opening one that swallows
   * the rest of the file. Comments and regex literals are skipped whole: a
   * backtick in a doc comment or a quote inside `/["']/` would otherwise have
   * every literal after it read inside out.
   */
  codeStrings(content: string): void {
    // The nearest `<` and `>`, including those inside of strings and comments.
    let tagStart = -1
    let tagEnd = -1
    let nextStart = nextIndexOf(content, '<', 0)
    let nextEnd = nextIndexOf(content, '>', 0)
    // The last character that was not a space decides whether `/` divides or
    // starts a regular expression. Code has been read without a break since
    // `resumed`, and `before` is what counts as the last character there.
    let resumed = 0
    let before = ''
    const interesting = /["'`/]/g

    let i = 0
    while (i < content.length) {
      interesting.lastIndex = i
      const token = interesting.exec(content)
      if (token === null)
        break
      i = token.index
      const character = token[0]
      if (character === '/') {
        const previous = lastCharacter(content, resumed, i) ?? before
        if (content[i + 1] === '/' && previous !== ':') {
          const end = content.indexOf('\n', i)
          i = end === -1 ? content.length : end
          resumed = i
          before = previous
          continue
        }
        if (content[i + 1] === '*') {
          const end = content.indexOf('*/', i + 2)
          i = end === -1 ? content.length : end + 2
          resumed = i
          before = previous
          continue
        }
        // `</p>` closes a tag.
        if (!/[\w$)\]<]/.test(previous) || followsRegexKeyword(content, i)) {
          const end = regexLiteralEnd(content, i)
          if (end !== undefined) {
            i = end
            resumed = i
            before = ')'
            continue
          }
        }
      }
      if (character === '/' || (character === '\'' && isApostrophe(content, i))) {
        i++
        continue
      }
      before = ')'

      for (; nextStart < i; nextStart = nextIndexOf(content, '<', nextStart + 1))
        tagStart = nextStart
      for (; nextEnd < i; nextEnd = nextIndexOf(content, '>', nextEnd + 1))
        tagEnd = nextEnd
      const literal = this.literal(content, i, 'code')
      // Never closed, so most likely an apostrophe after all. There may still
      // be a literal later on the same line.
      if (literal === undefined) {
        i++
        resumed = i
        continue
      }
      // Class attributes have been read already. The one other thing an
      // attribute may name is an icon (`<EmptyState icon="i-lucide-x">`); its
      // value may also be a token, a URL or a sentence.
      if (tagStart > tagEnd && isAttributeValue(content, i, tagStart)) {
        for (const [icon] of literal.text.matchAll(ICON))
          this.add(icon)
      }
      else {
        this.words(literal.text, 'code')
      }
      i = literal.end
      resumed = i
    }
  }

  /** Count `length` characters as looked at. */
  private spend(length: number): void {
    this.patience = Math.max(0, this.patience - length)
  }

  /**
   * The quote that ends the attribute value starting with one at `start`.
   * Code in between may have quotes of its own.
   */
  private attributeEnd(start: number): number | undefined {
    const { content } = this
    const quote = content[start]!
    const interesting = quote === '"' ? /["$<{(]/g : /['$<{(]/g
    let i = start + 1
    scan: while (this.patience > 0) {
      interesting.lastIndex = i
      const token = interesting.exec(content)
      if (token === null)
        break
      i = token.index
      const character = token[0]
      if (character === quote) {
        this.spend(i - start)
        return i
      }
      if (character === '$' || character === '{' || character === '<') {
        for (const [open, close] of HOLES) {
          if (!content.startsWith(open, i))
            continue
          const end = content.indexOf(close, i + open.length)
          this.spend((end === -1 ? content.length : end) - i)
          if (end === -1)
            continue
          i = end + close.length
          continue scan
        }
      }
      // Svelte's `{on ? "a" : "b"}` and Razor's `@(on ? "a" : "b")`
      const embedded = (character === '{' && (i === start + 1 || /\s/.test(content[i - 1]!)))
        || (character === '(' && content[i - 1] === '@')
      if (embedded) {
        const end = this.closing(content, i)
        if (end !== undefined && !content.slice(i, end).includes('\n'))
          i = end
      }
      i++
    }
    this.spend(content.length - start)
    return undefined
  }

  /** The class in `class:hover:w-[calc(1px+2px)]={on}`. */
  private directive(start: number): string {
    const { content } = this
    let depth = 0
    for (let i = start; i < content.length && i - start < 1024; i++) {
      const character = content[i]!
      if (character === '[')
        depth++
      else if (character === ']')
        depth = Math.max(0, depth - 1)
      else if (depth === 0 && /[=>{"'\s]/.test(character))
        return content.slice(start, i)
    }
    return ''
  }

  /** The last character of the string or comment at `start`, or `start` when nothing closes it. */
  private skip(text: string, start: number): number {
    if (this.patience === 0)
      return start
    const end = text[start] === '/' ? commentEnd(text, start) : stringEnd(text, start)
    // It took reading everything to find out that nothing closes it.
    if (end === undefined && (text[start] !== '/' || text[start + 1] === '*'))
      this.spend(text.length - start)
    return end ?? start
  }

  /** What closes the bracket at `open`, ignoring those in strings and comments. */
  private closing(text: string, open: number): number | undefined {
    const opener = text[open]
    const closer = opener === '(' ? ')' : opener === '[' ? ']' : '}'
    let depth = 0
    let i = open
    for (; i < text.length && i - open < this.patience; i++) {
      const character = text[i]
      if (character === '"' || character === '\'' || character === '`') {
        // An apostrophe in text is not a string.
        i = this.skip(text, i)
      }
      else if (character === '/') {
        i = this.skip(text, i)
      }
      else if (character === opener) {
        depth++
      }
      else if (character === closer && --depth === 0) {
        this.spend(i - open)
        return i
      }
    }
    this.spend(i - open)
    return undefined
  }

  /** Where the expression at `start` ends that no bracket or quote encloses. */
  private expressionEnd(start: number): number {
    const { content } = this
    let i = start
    for (; i < content.length; i++) {
      const character = content[i]!
      if (character === '"' || character === '\'' || character === '`')
        i = this.skip(content, i)
      else if (character === '(' || character === '[' || character === '{')
        i = this.closing(content, i) ?? i
      else if (/[,;\n)\]}<>]/.test(character))
        break
    }
    return i
  }

  /** Plain attribute text, which a template may have put expressions into. */
  private markup(value: string): void {
    let text = value
    for (const [open, close] of HOLES)
      text = blankHoles(text, open, close)
    this.words(text.replaceAll('`', ' '), 'markup')
    // `class="[&amp;>p]:m-1"` is how HTML writes `[&>p]:m-1`.
    if (text.includes('&'))
      this.words(text.replace(/&(\w+|#\d+);/g, (entity, name: string) => ENTITIES[name] ?? entity), 'markup')
  }

  /** The string literals of an expression, and the names in `{ flex: on }`. */
  private expression(text: string): void {
    let i = 0
    while (i < text.length) {
      switch (text[i]) {
        case '"':
        case '\'':
        case '`': {
          const literal = this.literal(text, i, 'expression')
          if (literal === undefined) {
            i++
            break
          }
          // `variant === 'block'` asks about a word, it does not name a class.
          if (!isCompared(text, i, literal.end))
            this.words(literal.text, 'expression')
          i = literal.end
          break
        }
        // The quotes in `content-['x']` belong to the class.
        case '[':
          i = (text[i - 1] === '-' ? bracketEnd(text, i) : undefined) ?? i + 1
          break
        case '/':
          i = this.skip(text, i) + 1
          break
        case '{':
        case ',': {
          i++
          // In `{ root: 'flex' }` the name only says what the class is for.
          const key = after(text, i, /\s*[a-z0-9]+\s*:\s*(?=[^\s"'`[{])/iy)
          if (key !== undefined) {
            this.words(key.slice(0, key.lastIndexOf(':')), 'expression')
            i += key.length
          }
          break
        }
        default:
          i++
      }
    }
  }

  /**
   * The literal whose quote is at `start`, unescaped. What its `${...}` holes
   * contain is code with literals of its own, and is read as such.
   */
  private literal(text: string, start: number, origin: Origin): Literal | undefined {
    if (this.patience === 0)
      return undefined
    const quote = text[start]!
    const special = quote === '`' ? /[`\\]|\$\{/g : quote === '"' ? /["\\\n]/g : /['\\\n]/g
    let result = ''
    let from = start + 1
    special.lastIndex = from
    for (let match = special.exec(text); match !== null; match = special.exec(text)) {
      const i = match.index
      result += text.slice(from, i)
      from = i + match[0].length
      if (match[0] === quote)
        return { text: result, end: from }
      if (match[0] === '\\') {
        const escaped = text[from] ?? ''
        // `'flex\ngrid'` is two classes.
        result += /[nrt]/.test(escaped) ? ' ' : escaped
        from++
      }
      else if (match[0] === '${') {
        const end = this.closing(text, i + 1)
        if (end === undefined)
          return undefined
        const inside = text.slice(from, end)
        if (origin === 'code')
          this.codeStrings(inside)
        else
          this.expression(inside)
        result += ' '
        from = end + 1
      }
      else {
        if (origin === 'code') {
          this.spend(i - start)
          return undefined
        }
        result += '\n'
      }
      special.lastIndex = from
    }
    this.spend(text.length - start)
    return undefined
  }

  private words(text: string, origin: Origin): void {
    if (this.readTexts.has(text))
      return
    // Fewer words count in code, so the same text may name more elsewhere.
    if (origin !== 'code')
      this.readTexts.add(text)
    for (const word of splitWords(text)) {
      if (this.readWords.has(word) || (origin === 'code' && !isCompound(word)))
        continue
      this.readWords.add(word)
      if (isClassName(word, this.options.bracketSyntax))
        this.add(word)
    }
  }

  private add(name: string): void {
    const groups = this.options.bracketSyntax
    for (const expanded of groups?.enabled ? expandBracketSyntax(name, groups) : [name])
      this.classes.add(expanded)
  }
}

/** Which positions of a text are inside tags. They have to be asked in order. */
class Tags {
  private inside = false
  private open: number
  private close: number

  constructor(private readonly content: string) {
    this.open = nextIndexOf(content, '<', 0)
    this.close = nextIndexOf(content, '>', 0)
  }

  enclose(position: number): boolean {
    for (;;) {
      const index = Math.min(this.open, this.close)
      if (index >= position)
        return this.inside
      if (index === this.open) {
        this.inside = /[a-z]/i.test(this.content[index + 1]!)
        this.open = nextIndexOf(this.content, '<', index + 1)
      }
      else {
        // `=>` does not end one.
        if (this.content[index - 1] !== '=')
          this.inside = false
        this.close = nextIndexOf(this.content, '>', index + 1)
      }
    }
  }
}

/** Where `character` is next, after everything else when it is not. */
function nextIndexOf(text: string, character: string, from: number): number {
  const index = text.indexOf(character, from)
  return index === -1 ? Infinity : index
}

/** The last character in `text` from `start` to `end` that is not a space. */
function lastCharacter(text: string, start: number, end: number): string | undefined {
  for (let i = end - 1; i >= start; i--) {
    if (!/\s/.test(text[i]!))
      return text[i]
  }
  return undefined
}

/** What the sticky `pattern` matches at `index`. */
function after(text: string, index: number, pattern: RegExp): string | undefined {
  pattern.lastIndex = index
  return pattern.exec(text)?.[0]
}

/** The quote that closes the one at `start`. */
function stringEnd(text: string, start: number): number | undefined {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\')
      i++
    else if (text[i] === text[start])
      return i
  }
  return undefined
}

/** The last character of the comment at `start`, if there is one: `url(//cdn)` has none. */
function commentEnd(text: string, start: number): number | undefined {
  if (text[start + 1] === '*') {
    const end = text.indexOf('*/', start + 2)
    return end === -1 ? undefined : end + 1
  }
  if (text[start + 1] !== '/' || (start > 0 && !/[\s,;(){}[\]]/.test(text[start - 1]!)))
    return undefined
  const end = text.indexOf('\n', start)
  return end === -1 ? undefined : end
}

function blankHoles(text: string, open: string, close: string): string {
  let result = ''
  let from = 0
  for (;;) {
    const start = text.indexOf(open, from)
    const end = start === -1 ? -1 : text.indexOf(close, start + open.length)
    if (end === -1)
      return from === 0 ? text : result + text.slice(from)
    result += `${text.slice(from, start)} `
    from = end + close.length
  }
}

/** Split at spaces outside square brackets, and at a `\n` that is written out. */
function splitWords(text: string): string[] {
  if (!text.includes('[') && !text.includes('\\'))
    return text.match(/\S+/g) ?? []
  const words: string[] = []
  let depth = 0
  let start = 0
  const separators = /[\s[\]\\]/g
  for (let match = separators.exec(text); match !== null; match = separators.exec(text)) {
    const i = match.index
    const character = match[0]
    if (character === '[') {
      depth++
    }
    else if (character === ']') {
      depth = Math.max(0, depth - 1)
    }
    else if (depth === 0) {
      const width = character !== '\\' ? 1 : /[nrt]/.test(text[i + 1] ?? '') ? 2 : 0
      if (width === 0)
        continue
      if (i > start)
        words.push(text.slice(start, i))
      start = i + width
      separators.lastIndex = start
    }
  }
  if (start < text.length)
    words.push(text.slice(start))
  return words
}

/** Whether the literal from `start` to `end` is one side of a comparison. */
function isCompared(text: string, start: number, end: number): boolean {
  return /[=!]=\s*$/.test(text.slice(Math.max(0, start - 8), start)) || /^\s*[=!]==?/.test(text.slice(end, end + 8))
}

/** Whether the literal at `quote` is the value of an attribute, as in `a="..."` or `` a={`...`} ``. */
function isAttributeValue(content: string, quote: number, tagStart: number): boolean {
  if (!/[a-z!/]/i.test(content[tagStart + 1] ?? ''))
    return false
  let i = quote - 1
  while (i > tagStart && /\s/.test(content[i]!))
    i--
  if (content[i] === '{') {
    i--
    while (i > tagStart && /\s/.test(content[i]!))
      i--
  }
  return content[i] === '='
}

/** Whether the `'` at `quote` is part of a word, as in "don't". */
function isApostrophe(content: string, quote: number): boolean {
  return /[a-z0-9]{2}$/i.test(content.slice(Math.max(0, quote - 2), quote)) && !followsRegexKeyword(content, quote)
}

/** Keywords after which `/` starts a regex literal rather than dividing. */
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await', 'instanceof'])

/**
 * Whether the word just before `index` is one of `REGEX_KEYWORDS`.
 *
 * A word before `/` is usually an operand (`total / 2`). A keyword is the
 * exception: in `return /"/.test(s)` it opens a regex, and reading it as
 * division lets the quote inside open a "string" (stacksjs/stacks#2974). A
 * property such as `obj.return / 2` is still an operand.
 */
function followsRegexKeyword(content: string, index: number): boolean {
  let end = index
  while (end > 0 && /\s/.test(content[end - 1]!))
    end--
  let start = end
  while (start > 0 && end - start < 12 && /[\w$]/.test(content[start - 1]!))
    start--
  if (!REGEX_KEYWORDS.has(content.slice(start, end)))
    return false
  let before = start
  while (before > 0 && /\s/.test(content[before - 1]!))
    before--
  return content[before - 1] !== '.'
}

/** Just past the regex literal at `start`. None closes on the same line when `/` divides after all. */
function regexLiteralEnd(content: string, start: number): number | undefined {
  let inClass = false
  for (let i = start + 1; i < content.length && content[i] !== '\n'; i++) {
    const character = content[i]
    if (character === '\\') {
      i++
    }
    else if (character === '[') {
      inClass = true
    }
    else if (character === ']') {
      inClass = false
    }
    else if (character === '/' && !inClass) {
      i++
      while (i < content.length && /[a-z]/i.test(content[i]!))
        i++
      return i
    }
  }
  return undefined
}

/**
 * Whether a word is worth taking from a string that need not hold classes.
 *
 * `class="flex"` names a class. `'block'` in code is far more likely to be a
 * value, an enum member or a word in a sentence, and the utilities that look
 * like that are the short words code is full of: block, table, grid, fixed,
 * static, hidden. So it has to have punctuation no prose word has, as in
 * `bg-blue-500`, `hover:flex` or `text-[13px]`. That is about its shape rather
 * than about known names, because a project can have rules and icons of its own.
 */
function isCompound(word: string): boolean {
  return /[-:/[]/.test(word) && (word[0] !== '-' || /^-[a-z]/i.test(word))
}

/**
 * Whether `name` has the shape of a class. This only has to rule out text that
 * cannot be one, since unknown names generate nothing.
 *
 * Variants are split off the way `parseClass` does it, so that the two agree
 * on where they end: the `:` in `[animation:none]` is not one (ts-css#37).
 */
function isClassName(name: string, groups: BracketSyntaxConfig | undefined): boolean {
  if (groups?.colonSyntax && /^[a-z]+:[^[\]:]+$/i.test(name))
    return true
  // `!p-4`, `p-4!`, `!hover:p-4` and `hover:!p-4` are all important.
  const segments = splitTopLevelColons(name.replace(/^!/, '').replace(/!$/, ''))
  const utility = segments.pop()!.replace(/^!/, '')
  return segments.every(isVariant) && isUtility(utility, groups?.enabled === true)
}

/**
 * `hover`, `2xl`, `group-hover/item`, `data-[state=open]`, `supports-(--x)`,
 * `@sm/sidebar`, `@min-[400px]`, `not-@md`, `*`, `**` and `[&>p]`.
 */
function isVariant(segment: string): boolean {
  const text = segment.startsWith('not-@') ? segment.slice('not-'.length) : segment
  if (text === '*' || text === '**')
    return true
  if (text.startsWith('['))
    return bracketed(text) !== undefined
  const start = /^(?:@[a-z0-9]|[a-z]|\d+[a-z])/i.exec(text)
  return start !== null && isShaped(text, start[0].length, true)
}

/** `p-4`, `-mt-2.5`, `@container/card`, `bg-(--x)/50`, `w-[1px]`, `[color:red]` or, with groups, `flex[col center]`. */
function isUtility(text: string, grouped: boolean): boolean {
  if (text.startsWith('['))
    return /^[^:]+:./s.test(bracketed(text) ?? '')
  const start = /^[-@]?[a-z]/i.exec(text)
  return start !== null && isShaped(text, start[0].length, grouped)
}

/** Whether a name continues at `from`, then `-[...]` or `-(--x)` (or `[...]` when `loose`), then a modifier. */
function isShaped(text: string, from: number, loose: boolean): boolean {
  let i = from + after(text, from, /[\w.%-]*/y)!.length
  if (text[i] === '[' || text[i] === '(') {
    if (text[i - 1] !== '-' && !(loose && text[i] === '['))
      return false
    const end = argumentEnd(text, i)
    if (end === undefined)
      return false
    i = end
  }
  if (i === text.length)
    return true
  if (text[i] !== '/' || ++i === text.length)
    return false
  return (text[i] === '[' || text[i] === '(' ? argumentEnd(text, i) : i + after(text, i, /[\w.%-]*/y)!.length) === text.length
}

/** Just past `[...]` or `(--x)`. */
function argumentEnd(text: string, open: number): number | undefined {
  if (text[open] === '[')
    return bracketEnd(text, open)
  const end = bracketEnd(text, open, '(', ')')
  return end !== undefined && unwrapArbitrary(text.slice(open, end)) !== undefined ? end : undefined
}

/** Just past the bracket closing the one at `open`, unless it is empty or never closed. */
function bracketEnd(text: string, open: number, opening = '[', closing = ']'): number | undefined {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === opening)
      depth++
    else if (text[i] === closing && --depth === 0)
      return i > open + 1 ? i + 1 : undefined
  }
  return undefined
}
