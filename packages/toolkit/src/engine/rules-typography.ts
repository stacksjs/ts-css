import type { UtilityRule } from './rules'
import type { CssConfig } from './types'
import { FONT_VARIANT_LIGATURES, FONT_VARIANT_NUMERIC } from './composed'
import { utilityColor, valueKind } from './color'
import { isCount, isNumber, LINE_HEIGHTS, negate, spacingStep } from './format'
import { pixels, setAll, signedPixels, signedSpacing } from './lengths'
import { own, table } from './table'

const FONT_STYLE_STYLES: Record<string, string> = table({
  'italic': 'italic',
  'not-italic': 'normal',
})

// The variable each kind of figure goes into; two of a kind replace each other.
const FONT_VARIANT_NUMERIC_VARIABLES: Record<string, string> = table({
  'ordinal': '--tc-numeric-ordinal',
  'slashed-zero': '--tc-numeric-zero',
  'lining-nums': '--tc-numeric-figure',
  'oldstyle-nums': '--tc-numeric-figure',
  'proportional-nums': '--tc-numeric-spacing',
  'tabular-nums': '--tc-numeric-spacing',
  'diagonal-fractions': '--tc-numeric-fraction',
  'stacked-fractions': '--tc-numeric-fraction',
})

const LIST_STYLE_POSITION_POSITIONS: Record<string, string> = table({
  'list-inside': 'inside',
  'list-outside': 'outside',
})

const LIST_STYLE_TYPE_TYPES: Record<string, string> = table({
  none: 'none',
  disc: 'disc',
  decimal: 'decimal',
})

const TEXT_DECORATION_DECORATIONS: Record<string, string> = table({
  'underline': 'underline',
  'overline': 'overline',
  'line-through': 'line-through',
  'no-underline': 'none',
})

const TEXT_TRANSFORM_TRANSFORMS: Record<string, string> = table({
  'uppercase': 'uppercase',
  'lowercase': 'lowercase',
  'capitalize': 'capitalize',
  'normal-case': 'none',
})

const TEXT_WRAP_WRAPS: Record<string, string> = table({
  'text-wrap': 'wrap',
  'text-nowrap': 'nowrap',
  'text-balance': 'balance',
  'text-pretty': 'pretty',
})

const VERTICAL_ALIGN_ALIGNS: Record<string, string> = table({
  'align-baseline': 'baseline',
  'align-top': 'top',
  'align-middle': 'middle',
  'align-bottom': 'bottom',
  'align-text-top': 'text-top',
  'align-text-bottom': 'text-bottom',
  'align-sub': 'sub',
  'align-super': 'super',
})

const WHITE_SPACE_SPACES: Record<string, string> = table({
  'whitespace-normal': 'normal',
  'whitespace-nowrap': 'nowrap',
  'whitespace-pre': 'pre',
  'whitespace-pre-line': 'pre-line',
  'whitespace-pre-wrap': 'pre-wrap',
  'whitespace-break-spaces': 'break-spaces',
})

const WORD_BREAK_BREAKS: Record<string, string> = table({
  'break-all': 'break-all',
  'break-keep': 'keep-all',
})

const HYPHENS_VALUES: Record<string, string> = table({
  'hyphens-none': 'none',
  'hyphens-manual': 'manual',
  'hyphens-auto': 'auto',
})

const WRITING_MODE_VALUES: Record<string, string> = table({
  'writing-horizontal-tb': 'horizontal-tb',
  'writing-vertical-rl': 'vertical-rl',
  'writing-vertical-lr': 'vertical-lr',
})

const TEXT_ORIENTATION_VALUES: Record<string, string> = table({
  'text-orientation-mixed': 'mixed',
  'text-orientation-upright': 'upright',
  'text-orientation-sideways': 'sideways',
})

const DIRECTION_VALUES: Record<string, string> = table({
  'direction-ltr': 'ltr',
  'direction-rtl': 'rtl',
})

const FONT_VARIANT_CAPS_VALUES: Record<string, string> = table({
  'small-caps': 'small-caps',
  'all-small-caps': 'all-small-caps',
  'petite-caps': 'petite-caps',
  'all-petite-caps': 'all-petite-caps',
  'unicase': 'unicase',
  'titling-caps': 'titling-caps',
  'normal-caps': 'normal',
})

const FONT_VARIANT_LIGATURES_VALUES: Record<string, string> = table({
  'ligatures-normal': 'normal',
  'ligatures-none': 'none',
})

const FONT_VARIANT_LIGATURES_VARIABLES: Record<string, string> = table({
  'common-ligatures': '--tc-ligatures-common',
  'no-common-ligatures': '--tc-ligatures-common',
  'discretionary-ligatures': '--tc-ligatures-discretionary',
  'no-discretionary-ligatures': '--tc-ligatures-discretionary',
  'historical-ligatures': '--tc-ligatures-historical',
  'no-historical-ligatures': '--tc-ligatures-historical',
  'contextual': '--tc-ligatures-contextual',
  'no-contextual': '--tc-ligatures-contextual',
})


// Typography utilities

export const fontFamilyRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'font' || !parsed.value)
    return undefined
  return setAll(['font-family'], own(config.theme.fontFamily, parsed.value)?.join(', '))
}

const FONT_SMOOTHING_VALUES: Record<string, Record<string, string>> = table({
  'antialiased': {
    '-webkit-font-smoothing': 'antialiased',
    '-moz-osx-font-smoothing': 'grayscale',
  },
  'subpixel-antialiased': {
    '-webkit-font-smoothing': 'auto',
    '-moz-osx-font-smoothing': 'auto',
  },
})

export const fontSmoothingRule: UtilityRule = (parsed) => {
  return FONT_SMOOTHING_VALUES[parsed.base]
}

export const fontStyleRule: UtilityRule = (parsed) => {
  return FONT_STYLE_STYLES[parsed.base] ? { 'font-style': FONT_STYLE_STYLES[parsed.base] } : undefined
}

export const fontStretchRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'font-stretch' && parsed.value) {
    const stretches = ['ultra-condensed', 'extra-condensed', 'condensed', 'semi-condensed', 'normal', 'semi-expanded', 'expanded', 'extra-expanded', 'ultra-expanded']
    if (stretches.includes(parsed.value))
      return { 'font-stretch': parsed.value }
    // font-stretch also takes a percentage (font-stretch-75%) or an arbitrary
    // value, per Tailwind v4.
    if (parsed.arbitrary || /^\d+(?:\.\d+)?%$/.test(parsed.value))
      return { 'font-stretch': parsed.value }
    return undefined
  }
}

export const fontVariantNumericRule: UtilityRule = (parsed) => {
  if (parsed.base === 'normal-nums')
    return { 'font-variant-numeric': 'normal' }
  const variable = FONT_VARIANT_NUMERIC_VARIABLES[parsed.base]
  return variable ? { [variable]: parsed.base, 'font-variant-numeric': FONT_VARIANT_NUMERIC } : undefined
}

const LETTER_SPACING_VALUES: Record<string, string> = table({
  tighter: '-0.05em',
  tight: '-0.025em',
  normal: '0em',
  wide: '0.025em',
  wider: '0.05em',
  widest: '0.1em',
})

export const letterSpacingRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'tracking' || !parsed.value)
    return undefined
  if (parsed.arbitrary)
    return { 'letter-spacing': parsed.value }
  const negative = parsed.value.startsWith('-')
  const spacing = LETTER_SPACING_VALUES[negative ? parsed.value.slice(1) : parsed.value]
  if (spacing === undefined)
    return undefined
  // The opposite of `tight` is wider; two minus signs would be invalid.
  return { 'letter-spacing': !negative ? spacing : spacing.startsWith('-') ? spacing.slice(1) : negate(spacing) }
}

export const lineClampRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'line-clamp' && parsed.value) {
    // Tailwind: line-clamp-none unsets the clamp
    if (parsed.value === 'none') {
      return {
        'overflow': 'visible',
        'display': 'block',
        '-webkit-box-orient': 'horizontal',
        '-webkit-line-clamp': 'none',
      }
    }
    // A clamp is a line count: integers or arbitrary values only
    if (!parsed.arbitrary && !isCount(parsed.value))
      return undefined
    return {
      'overflow': 'hidden',
      'display': '-webkit-box',
      '-webkit-box-orient': 'vertical',
      '-webkit-line-clamp': parsed.value,
    }
  }
}

/** `list-image-none`, `list-image-[url(/dot.svg)]`. */
export const listStyleImageRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'list-image' || !parsed.value)
    return undefined
  return parsed.arbitrary || parsed.value === 'none' ? { 'list-style-image': parsed.value } : undefined
}

export const listStylePositionRule: UtilityRule = (parsed) => {
  return LIST_STYLE_POSITION_POSITIONS[parsed.base] ? { 'list-style-position': LIST_STYLE_POSITION_POSITIONS[parsed.base] } : undefined
}

/**
 * Any other word is not a list style: `list-item` is a display value, which
 * displayRule has.
 */
export const listStyleTypeRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'list' || !parsed.value)
    return undefined
  return setAll(['list-style-type'], parsed.arbitrary ? parsed.value : LIST_STYLE_TYPE_TYPES[parsed.value])
}

const TEXT_DECORATION_STYLES: Record<string, string> = table({
  solid: 'solid',
  double: 'double',
  dotted: 'dotted',
  dashed: 'dashed',
  wavy: 'wavy',
})

/** `underline`, `decoration-wavy`, `decoration-2`, `decoration-red-500/50`. */
export const textDecorationRule: UtilityRule = (parsed, config) => {
  const line = TEXT_DECORATION_DECORATIONS[parsed.base]
  if (line)
    return { 'text-decoration-line': line }
  if (parsed.utility !== 'decoration' || !parsed.value)
    return undefined

  const { value } = parsed
  if (parsed.arbitrary) {
    return parsed.modified || valueKind(parsed, value) === 'color'
      ? setAll(['text-decoration-color'], utilityColor(parsed, config))
      : { 'text-decoration-thickness': value }
  }
  if (TEXT_DECORATION_STYLES[value])
    return { 'text-decoration-style': TEXT_DECORATION_STYLES[value] }
  if (value === 'auto' || value === 'from-font' || isNumber(value))
    return { 'text-decoration-thickness': pixels(parsed) ?? value }
  return setAll(['text-decoration-color'], utilityColor(parsed, config))
}

export const underlineOffsetRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'underline-offset' || !parsed.value)
    return undefined
  return setAll(['text-underline-offset'], parsed.value === 'auto' ? 'auto' : signedPixels(parsed))
}

export const textTransformRule: UtilityRule = (parsed) => {
  return TEXT_TRANSFORM_TRANSFORMS[parsed.base] ? { 'text-transform': TEXT_TRANSFORM_TRANSFORMS[parsed.base] } : undefined
}

const TEXT_OVERFLOW_OVERFLOWS: Record<string, Record<string, string>> = table({
  'truncate': {
    'overflow': 'hidden',
    'text-overflow': 'ellipsis',
    'white-space': 'nowrap',
  },
  'text-ellipsis': { 'text-overflow': 'ellipsis' },
  'text-clip': { 'text-overflow': 'clip' },
})

export const textOverflowRule: UtilityRule = (parsed) => {
  return TEXT_OVERFLOW_OVERFLOWS[parsed.base]
}

export const textWrapRule: UtilityRule = (parsed) => {
  return TEXT_WRAP_WRAPS[parsed.base] ? { 'text-wrap': TEXT_WRAP_WRAPS[parsed.base] } : undefined
}

export const textIndentRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'indent' ? setAll(['text-indent'], signedSpacing(parsed, config)) : undefined

export const verticalAlignRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'align' && parsed.arbitrary && parsed.value)
    return { 'vertical-align': parsed.value }
  return VERTICAL_ALIGN_ALIGNS[parsed.base] ? { 'vertical-align': VERTICAL_ALIGN_ALIGNS[parsed.base] } : undefined
}

export const whiteSpaceRule: UtilityRule = (parsed) => {
  return WHITE_SPACE_SPACES[parsed.base] ? { 'white-space': WHITE_SPACE_SPACES[parsed.base] } : undefined
}

export const wordBreakRule: UtilityRule = (parsed) => {
  if (parsed.base === 'break-normal') {
    return {
      'overflow-wrap': 'normal',
      'word-break': 'normal',
    } as Record<string, string>
  }
  if (parsed.base === 'break-words') {
    return { 'overflow-wrap': 'break-word' } as Record<string, string>
  }
  return WORD_BREAK_BREAKS[parsed.base] ? { 'word-break': WORD_BREAK_BREAKS[parsed.base] } : undefined
}

const OVERFLOW_WRAP_WRAPS: Record<string, string> = table({
  'overflow-wrap-normal': 'normal',
  'overflow-wrap-break': 'break-word',
  'overflow-wrap-anywhere': 'anywhere',
  // Tailwind v4's shorter spelling of the same three values.
  'wrap-normal': 'normal',
  'wrap-break-word': 'break-word',
  'wrap-anywhere': 'anywhere',
})

export const overflowWrapRule: UtilityRule = (parsed) => {
  return OVERFLOW_WRAP_WRAPS[parsed.base] ? { 'overflow-wrap': OVERFLOW_WRAP_WRAPS[parsed.base] } : undefined
}

/**
 * `tab-<integer>` / `tab-[<value>]` — the size of a tab character.
 * Only integers and lengths are valid; an unknown word is not a tab size.
 */
export const tabSizeRule: UtilityRule = (parsed) => {
  if (parsed.utility !== 'tab' || !parsed.value)
    return undefined
  if (parsed.arbitrary || /^\d+$/.test(parsed.value))
    return { 'tab-size': parsed.value }
  return undefined
}

export const hyphensRule: UtilityRule = (parsed) => {
  return HYPHENS_VALUES[parsed.base] ? { hyphens: HYPHENS_VALUES[parsed.base] } : undefined
}

const CONTENT_VALUES: Record<string, string> = table({
  none: 'none',
})

export const contentRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'content' && parsed.value) {
    // If value is already quoted or is a special value, use as-is
    // Only none, already-quoted strings, and arbitrary CONTENT_VALUES. Auto-quoting
    // bare words turned semantic class names like `content-wrapper` into
    // `content: "wrapper"`; align-content keywords (content-center, ...)
    // are handled by their own rule.
    if (CONTENT_VALUES[parsed.value] || parsed.value.startsWith('"') || parsed.value.startsWith('\'')) {
      return { content: CONTENT_VALUES[parsed.value] || parsed.value }
    }
    if (parsed.arbitrary)
      return { content: parsed.value }
    return undefined
  }
}

/** The line height a token names: `tight`, or `6` for so many quarter rems. */
export function lineHeightValue(token: string, config: CssConfig): string | undefined {
  return own(config.theme.lineHeight, token) ?? LINE_HEIGHTS[token] ?? spacingStep(token)
}

export const lineHeightRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'leading' || !parsed.value)
    return undefined
  return setAll(['line-height'], parsed.arbitrary ? parsed.value : lineHeightValue(parsed.value, config))
}

// Writing mode
export const writingModeRule: UtilityRule = (parsed) => {
  return WRITING_MODE_VALUES[parsed.base] ? { 'writing-mode': WRITING_MODE_VALUES[parsed.base] } : undefined
}

// Text orientation
export const textOrientationRule: UtilityRule = (parsed) => {
  return TEXT_ORIENTATION_VALUES[parsed.base] ? { 'text-orientation': TEXT_ORIENTATION_VALUES[parsed.base] } : undefined
}

// Direction (ltr/rtl)
export const directionRule: UtilityRule = (parsed) => {
  return DIRECTION_VALUES[parsed.base] ? { direction: DIRECTION_VALUES[parsed.base] } : undefined
}

// Text emphasis
const TEXT_EMPHASIS_STYLES: Record<string, string> = table({
  'none': 'none',
  'filled': 'filled',
  'open': 'open',
  'dot': 'dot',
  'circle': 'circle',
  'double-circle': 'double-circle',
  'triangle': 'triangle',
  'sesame': 'sesame',
})

export const textEmphasisRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'text-emphasis' && parsed.value) {
    if (TEXT_EMPHASIS_STYLES[parsed.value])
      return { 'text-emphasis': TEXT_EMPHASIS_STYLES[parsed.value] }
    return parsed.arbitrary ? { 'text-emphasis': parsed.value } : undefined
  }
}

export const textEmphasisColorRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'text-emphasis-color' ? setAll(['text-emphasis-color'], utilityColor(parsed, config)) : undefined

// Word spacing
const WORD_SPACING_VALUES: Record<string, string> = table({
  'tighter': '-0.05em',
  'tight': '-0.025em',
  'normal': 'normal',
  'wide': '0.025em',
  'wider': '0.05em',
  'widest': '0.1em',
})

export const wordSpacingRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'word-spacing' || !parsed.value)
    return undefined
  return setAll(['word-spacing'], WORD_SPACING_VALUES[parsed.value] ?? signedSpacing(parsed, config))
}

// Font variant caps
export const fontVariantCapsRule: UtilityRule = (parsed) => {
  return FONT_VARIANT_CAPS_VALUES[parsed.base] ? { 'font-variant-caps': FONT_VARIANT_CAPS_VALUES[parsed.base] } : undefined
}

// Font variant ligatures
export const fontVariantLigaturesRule: UtilityRule = (parsed) => {
  const value = FONT_VARIANT_LIGATURES_VALUES[parsed.base]
  if (value)
    return { 'font-variant-ligatures': value }
  const variable = FONT_VARIANT_LIGATURES_VARIABLES[parsed.base]
  return variable ? { [variable]: parsed.base, 'font-variant-ligatures': FONT_VARIANT_LIGATURES } : undefined
}

export const typographyRules: UtilityRule[] = [
  fontFamilyRule,
  fontSmoothingRule,
  fontStyleRule,
  fontStretchRule,
  fontVariantNumericRule,
  fontVariantCapsRule,
  fontVariantLigaturesRule,
  letterSpacingRule,
  lineHeightRule,
  lineClampRule,
  listStyleImageRule,
  listStylePositionRule,
  listStyleTypeRule,
  textDecorationRule,
  underlineOffsetRule,
  textTransformRule,
  textOverflowRule,
  textWrapRule,
  textIndentRule,
  verticalAlignRule,
  whiteSpaceRule,
  wordBreakRule,
  overflowWrapRule,
  tabSizeRule,
  hyphensRule,
  contentRule,
  writingModeRule,
  textOrientationRule,
  directionRule,
  textEmphasisRule,
  textEmphasisColorRule,
  wordSpacingRule,
]
