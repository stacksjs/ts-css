/**
 * Reading the values written in brackets: `w-[calc(100%-1rem)]`,
 * `bg-[url(/a.png)]`, `w-(--sidebar)`.
 */

/**
 * Whether `text` can be put in a rule without ending it: brackets and quotes
 * are closed, and nothing outside them ends the declaration.
 */
export function isSelfContained(text: string): boolean {
  const open: string[] = []
  for (let i = 0; i < text.length; i++) {
    const character = text[i]!
    switch (character) {
      case '\\':
        if (++i >= text.length)
          return false
        break
      case '"':
      case '\'':
        i = endOfString(text, i)
        if (i === -1)
          return false
        break
      case '/':
        if (text[i + 1] === '*') {
          i = text.indexOf('*/', i + 2) + 1
          if (i === 0)
            return false
        }
        break
      case '(':
        if (/(?:^|[^\w-])url$/i.test(text.slice(Math.max(0, i - 4), i)) && !/^\(\s*["']/.test(text.slice(i))) {
          i = endOfUrl(text, i)
          if (i === -1)
            return false
        }
        else {
          open.push(')')
        }
        break
      case '[':
        open.push(']')
        break
      case '{':
        open.push('}')
        break
      case ')':
      case ']':
      case '}':
        if (open.pop() !== character)
          return false
        break
      case ';':
        if (open.length === 0)
          return false
        break
    }
  }
  return open.length === 0
}

/** Where the string that opens at `start` closes, or -1. */
function endOfString(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\')
      i++
    else if (text[i] === text[start])
      return i
    else if (text[i] === '\n')
      return -1
  }
  return -1
}

/** Where the unquoted `url(` that opens at `start` closes, or -1 when it has something no such url can. */
function endOfUrl(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\')
      i++
    else if (text[i] === ')')
      return i
    else if (text[i] === '"' || text[i] === '\'' || text[i] === '(')
      return -1
  }
  return -1
}

/** Split at every `separator` outside brackets. Always returns at least one piece. */
export function splitTopLevel(text: string, separator: string): string[] {
  const pieces: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const character = text[i]
    if (character === '[' || character === '(') {
      depth++
    }
    else if (character === ']' || character === ')') {
      depth = Math.max(0, depth - 1)
    }
    else if (character === separator && depth === 0) {
      pieces.push(text.slice(start, i))
      start = i + 1
    }
  }
  pieces.push(text.slice(start))
  return pieces
}

/** What is between a pair of brackets that spans all of `text`. */
function enclosed(text: string, open: string, close: string): string | undefined {
  if (text.length < 3 || text[0] !== open || text[text.length - 1] !== close)
    return undefined
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === open)
      depth++
    else if (text[i] === close && --depth === 0 && i + 1 < text.length)
      return undefined
  }
  return text.slice(1, -1)
}

/** The inside of `[...]`, unless it would end the rule it is put in. */
export function bracketed(text: string): string | undefined {
  const inner = enclosed(text, '[', ']')
  return inner !== undefined && isSelfContained(inner) ? inner : undefined
}

const VARIABLE = /^(?:([a-z-]+):)?(--[\w\u0080-\uFFFF-]+)(?:,(.*))?$/s

/**
 * The CSS in `[...]`, or for the variable in `(--x)`, `(--x,1px)` or
 * `(length:--x)`, with a type hint still in front.
 *
 * `[--x]` is how a variable was written before there was `(--x)`. A property
 * that takes the name of a property (`takesNames`) keeps it as it is.
 */
export function unwrapArbitrary(text: string, takesNames = false): string | undefined {
  const inner = bracketed(text)
  const variable = VARIABLE.exec(inner ?? enclosed(text, '(', ')') ?? '')
  if (variable !== null && !(inner !== undefined && (takesNames || variable[3] !== undefined))) {
    const [, hint, name, fallback] = variable
    if (fallback !== undefined && (!isSelfContained(fallback) || /[{}]/.test(fallback)))
      return undefined
    return `${hint === undefined ? '' : `${hint}:`}var(${name}${fallback === undefined ? '' : `,${decodeArbitrary(fallback)}`})`
  }
  // Only a custom property can hold a block. A template's `w-[{{ size }}px]`
  // stands for a class that is not known here.
  if (inner === undefined || /[{}]/.test(inner.replace(/"[^"]*"|'[^']*'/g, '')))
    return undefined
  // Dots stand for a value in prose, and only colors start with a `#`.
  if (/^(?:[a-z-]+:)?\.+$/i.test(inner) || /^(?:[a-z-]+:)?#(?!(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![a-z\d-]))/i.test(inner))
    return undefined
  return decodeArbitrary(inner)
}

const MATH_FUNCTIONS = [
  'calc',
  'min',
  'max',
  'clamp',
  'mod',
  'rem',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'pow',
  'sqrt',
  'hypot',
  'log',
  'exp',
  'round',
] as const
const MATH_FUNCTION_SET = new Set<string>(MATH_FUNCTIONS)

/** Functions whose first argument is a name. */
const NAME_ARGUMENT = /^(?:var\(--|theme\()/

/**
 * CSS math requires whitespace around binary + and - operators. Arbitrary
 * values commonly omit it because spaces delimit utility classes, so match
 * Tailwind's decoding semantics and restore operator whitespace while
 * preserving unary signs, scientific notation, and nested non-math functions.
 */
function addWhitespaceAroundMathOperators(value: string): string {
  if (!MATH_FUNCTIONS.some(fn => value.includes(`${fn}(`)))
    return value

  let result = ''
  const formattable: boolean[] = []
  let valuePosition: number | null = null
  let lastValuePosition: number | null = null

  for (let index = 0; index < value.length; index++) {
    const character = value.charCodeAt(index)

    if (character >= 0x30 && character <= 0x39) {
      valuePosition = index
    }
    else if (
      valuePosition !== null
      && (
        character === 0x25
        || (character >= 0x61 && character <= 0x7A)
        || (character >= 0x41 && character <= 0x5A)
      )
    ) {
      valuePosition = index
    }
    else {
      lastValuePosition = valuePosition
      valuePosition = null
    }

    if (character === 0x28) {
      result += value[index]
      let functionStart = index

      for (let cursor = index - 1; cursor >= 0; cursor--) {
        const inner = value.charCodeAt(cursor)
        if (
          (inner >= 0x30 && inner <= 0x39)
          || (inner >= 0x61 && inner <= 0x7A)
        ) {
          functionStart = cursor
        }
        else {
          break
        }
      }

      const functionName = value.slice(functionStart, index)
      if (MATH_FUNCTION_SET.has(functionName))
        formattable.unshift(true)
      else if (formattable[0] && functionName === '')
        formattable.unshift(true)
      else
        formattable.unshift(false)

      continue
    }

    if (character === 0x29) {
      result += value[index]
      formattable.shift()
      continue
    }

    if (character === 0x2C && formattable[0]) {
      result += ', '
      continue
    }

    if (character === 0x20 && formattable[0] && result.charCodeAt(result.length - 1) === 0x20)
      continue

    const isMathOperator = character === 0x2B
      || character === 0x2D
      || character === 0x2A
      || character === 0x2F

    if (isMathOperator && formattable[0]) {
      const trimmed = result.trimEnd()
      const previous = trimmed.charCodeAt(trimmed.length - 1)
      const previousPrevious = trimmed.charCodeAt(trimmed.length - 2)
      const next = value.charCodeAt(index + 1)
      const previousIsOperator = previous === 0x2B
        || previous === 0x2D
        || previous === 0x2A
        || previous === 0x2F
      const nextIsOperator = next === 0x2B
        || next === 0x2D
        || next === 0x2A
        || next === 0x2F

      if (
        (previous === 0x65 || previous === 0x45)
        && previousPrevious >= 0x30
        && previousPrevious <= 0x39
      ) {
        result += value[index]
      }
      else if (previousIsOperator || previous === 0x28 || previous === 0x2C) {
        result += value[index]
      }
      else if (value.charCodeAt(index - 1) === 0x20) {
        result += `${value[index]} `
      }
      else if (
        (previous >= 0x30 && previous <= 0x39)
        || (next >= 0x30 && next <= 0x39)
        || previous === 0x29
        || next === 0x28
        || nextIsOperator
        || (lastValuePosition !== null && lastValuePosition === index - 1)
      ) {
        result += ` ${value[index]} `
      }
      else {
        result += value[index]
      }

      continue
    }

    result += value[index]
  }

  return result
}

/**
 * Convert underscores to spaces in arbitrary values (Tailwind convention).
 * e.g. grid-cols-[120px_1fr_200px] → "120px 1fr 200px"
 *      max-h-[calc(100vh_-_120px)] → "calc(100vh - 120px)"
 *
 * Names keep theirs: a path in `url(...)`, a variable in `var(--a_b)` and a
 * theme key in `theme(a_b)`. Everywhere else an underscore stands for a space.
 *
 * To emit a literal underscore in a non-url value, escape it as `\_`.
 */
export function decodeArbitrary(value: string): string {
  if (!value.includes('_'))
    return addWhitespaceAroundMathOperators(value)

  let result = ''
  let i = 0
  while (i < value.length) {
    const ch = value[i]

    // Escaped underscore → literal underscore, skip the backslash.
    if (ch === '\\' && value[i + 1] === '_') {
      result += '_'
      i += 2
      continue
    }

    // Detect url(...) and copy its contents verbatim, preserving underscores.
    if (ch === 'u' && value.slice(i, i + 4) === 'url(') {
      const start = i
      let depth = 1
      i += 4
      while (i < value.length && depth > 0) {
        if (value[i] === '(') depth++
        else if (value[i] === ')') depth--
        i++
      }
      result += value.slice(start, i)
      continue
    }

    const name = NAME_ARGUMENT.exec(value.slice(i, i + 6))
    if (name) {
      const end = value.slice(i).search(/[,)]/)
      const stop = end === -1 ? value.length : i + end
      result += value.slice(i, stop)
      i = stop
      continue
    }

    result += ch === '_' ? ' ' : ch
    i++
  }
  return addWhitespaceAroundMathOperators(result)
}
