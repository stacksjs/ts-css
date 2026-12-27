import type { UtilityRule } from './rules'
import type { CssConfig, ParsedClass } from './types'
import { BORDER_SPACING } from './composed'
import { applyOpacity, splitColor, utilityColor, valueKind } from './color'
import { isNumber } from './format'
import { setAll, signedSpacing, spacingLength } from './lengths'
import { hasParts, recolorShadow } from './shadow-layers'
import { table } from './table'

const BORDER_COLLAPSE_VALUES: Record<string, string> = table({
  'border-collapse': 'collapse',
  'border-separate': 'separate',
})

const CAPTION_SIDE_VALUES: Record<string, string> = table({
  'caption-top': 'top',
  'caption-bottom': 'bottom',
})

const FIELD_SIZING_VALUES: Record<string, string> = table({
  'field-sizing-content': 'content',
  'field-sizing-fixed': 'fixed',
})

const CURSOR_CURSORS: Record<string, string> = table({
  'cursor-auto': 'auto',
  'cursor-default': 'default',
  'cursor-pointer': 'pointer',
  'cursor-wait': 'wait',
  'cursor-text': 'text',
  'cursor-move': 'move',
  'cursor-help': 'help',
  'cursor-not-allowed': 'not-allowed',
  'cursor-none': 'none',
  'cursor-context-menu': 'context-menu',
  'cursor-progress': 'progress',
  'cursor-cell': 'cell',
  'cursor-crosshair': 'crosshair',
  'cursor-vertical-text': 'vertical-text',
  'cursor-alias': 'alias',
  'cursor-copy': 'copy',
  'cursor-no-drop': 'no-drop',
  'cursor-grab': 'grab',
  'cursor-grabbing': 'grabbing',
  'cursor-all-scroll': 'all-scroll',
  'cursor-col-resize': 'col-resize',
  'cursor-row-resize': 'row-resize',
  'cursor-n-resize': 'n-resize',
  'cursor-e-resize': 'e-resize',
  'cursor-s-resize': 's-resize',
  'cursor-w-resize': 'w-resize',
  'cursor-ne-resize': 'ne-resize',
  'cursor-nw-resize': 'nw-resize',
  'cursor-se-resize': 'se-resize',
  'cursor-sw-resize': 'sw-resize',
  'cursor-ew-resize': 'ew-resize',
  'cursor-ns-resize': 'ns-resize',
  'cursor-nesw-resize': 'nesw-resize',
  'cursor-nwse-resize': 'nwse-resize',
  'cursor-zoom-in': 'zoom-in',
  'cursor-zoom-out': 'zoom-out',
})

const POINTER_EVENTS_VALUES: Record<string, string> = table({
  'pointer-events-none': 'none',
  'pointer-events-auto': 'auto',
})

const RESIZE_VALUES: Record<string, string> = table({
  'resize-none': 'none',
  'resize': 'both',
  'resize-y': 'vertical',
  'resize-x': 'horizontal',
})

const SCROLL_BEHAVIOR_VALUES: Record<string, string> = table({
  'scroll-auto': 'auto',
  'scroll-smooth': 'smooth',
})

// Kept in step with the generator's static scroll-snap map. The axis
// utilities defer the strictness to a variable (default proximity, as
// Tailwind does) so snap-mandatory / snap-proximity can change it; the
// strictness utilities only set that variable, because `scroll-snap-type:
// mandatory` on its own is not a valid declaration.
const SCROLL_SNAP_TYPES: Record<string, string> = table({
  'snap-none': 'none',
  'snap-x': 'x var(--tc-scroll-snap-strictness, proximity)',
  'snap-y': 'y var(--tc-scroll-snap-strictness, proximity)',
  'snap-both': 'both var(--tc-scroll-snap-strictness, proximity)',
})

const SCROLL_SNAP_STRICTNESS: Record<string, string> = table({
  'snap-mandatory': 'mandatory',
  'snap-proximity': 'proximity',
})

const SCROLL_SNAP_ALIGNS: Record<string, string> = table({
  'snap-start': 'start',
  'snap-end': 'end',
  'snap-center': 'center',
  'snap-align-none': 'none',
})

const SCROLL_SNAP_STOPS: Record<string, string> = table({
  'snap-normal': 'normal',
  'snap-always': 'always',
})

const TOUCH_ACTION_ACTIONS: Record<string, string> = table({
  'touch-auto': 'auto',
  'touch-none': 'none',
  'touch-pan-x': 'pan-x',
  'touch-pan-left': 'pan-left',
  'touch-pan-right': 'pan-right',
  'touch-pan-y': 'pan-y',
  'touch-pan-up': 'pan-up',
  'touch-pan-down': 'pan-down',
  'touch-pinch-zoom': 'pinch-zoom',
  'touch-manipulation': 'manipulation',
})

const USER_SELECT_SELECTS: Record<string, string> = table({
  'select-none': 'none',
  'select-text': 'text',
  'select-all': 'all',
  'select-auto': 'auto',
})

const WILL_CHANGE_VALUES: Record<string, string> = table({
  'will-change-auto': 'auto',
  'will-change-scroll': 'scroll-position',
  'will-change-contents': 'contents',
  'will-change-transform': 'transform',
})

const STROKE_LINECAP_VALUES: Record<string, string> = table({
  'stroke-linecap-butt': 'butt',
  'stroke-linecap-round': 'round',
  'stroke-linecap-square': 'square',
})

const STROKE_LINEJOIN_VALUES: Record<string, string> = table({
  'stroke-linejoin-miter': 'miter',
  'stroke-linejoin-round': 'round',
  'stroke-linejoin-bevel': 'bevel',
})

const FORCED_COLOR_ADJUST_VALUES: Record<string, string> = table({
  'forced-color-adjust-auto': 'auto',
  'forced-color-adjust-none': 'none',
})


// Filters, Tables, Interactivity, SVG, Accessibility utilities

// Shared named-size map for `blur-*` and `backdrop-blur-*` (Tailwind parity).
// Callers fall back to `<value>px` when the value isn't a named key.
const BLUR_SIZES: Record<string, string> = table({
  'none': '0',
  'sm': '4px',
  'DEFAULT': '8px',
  'md': '12px',
  'lg': '16px',
  'xl': '24px',
  '2xl': '40px',
  '3xl': '64px',
})

// Percentage-scale filter amount: brightness-150 -> 1.5. Rejects unknown
// words — Number('foo')/100 previously emitted filter: brightness(NaN).
function filterAmount(parsed: { value?: string, arbitrary: boolean }): string | undefined {
  if (parsed.arbitrary)
    return parsed.value
  if (/^\d+(?:\.\d+)?$/.test(parsed.value!))
    return `${Number(parsed.value) / 100}`
  return undefined
}

// Blur size: named scale, bare numbers (px implied), or arbitrary. Unknown
// words previously emitted filter: blur(foo).
function blurSize(parsed: { value?: string, arbitrary: boolean }): string | undefined {
  if (!parsed.value)
    return BLUR_SIZES.DEFAULT
  if (BLUR_SIZES[parsed.value] !== undefined)
    return BLUR_SIZES[parsed.value]
  if (parsed.arbitrary)
    return parsed.value
  if (/^\d+(?:\.\d+)?$/.test(parsed.value))
    return `${parsed.value}px`
  return undefined
}

const PERCENT_FILTERS = ['brightness', 'contrast', 'grayscale', 'invert', 'saturate', 'sepia']

/**
 * Filter utilities compose through one custom property per function instead
 * of each writing a complete `filter` / `backdrop-filter`.
 *
 * A whole-property write means two filter utilities on one element cannot
 * coexist: `backdrop-blur-[50px] backdrop-saturate-[180%]` emitted two rules
 * that each set `backdrop-filter`, so whichever landed later in the sheet
 * won and the other silently did nothing. Naming each function lets the
 * shared declaration list them all, and the empty `var(--x, )` fallback means
 * a function nobody set contributes nothing — no global reset rule needed.
 */
const FILTER_FUNCTIONS = ['blur', 'brightness', 'contrast', 'grayscale', 'hue-rotate', 'invert', 'saturate', 'sepia', 'drop-shadow']
const BACKDROP_FUNCTIONS = ['blur', 'brightness', 'contrast', 'grayscale', 'hue-rotate', 'invert', 'opacity', 'saturate', 'sepia']

const FILTER_COMPOSED = FILTER_FUNCTIONS.map(fn => `var(--tc-${fn}, )`).join(' ')
const BACKDROP_COMPOSED = BACKDROP_FUNCTIONS.map(fn => `var(--tc-backdrop-${fn}, )`).join(' ')

/** One filter function, plus the composed `filter` that includes it. */
function filterDecl(fn: string, value: string): Record<string, string> {
  return {
    [`--tc-${fn}`]: value,
    filter: FILTER_COMPOSED,
  }
}

/** One backdrop function, plus the composed `backdrop-filter`. */
function backdropDecl(fn: string, value: string): Record<string, string> {
  return { [`--tc-backdrop-${fn}`]: value, ...wholeBackdrop(BACKDROP_COMPOSED) }
}

/** Safari only knows the prefixed name before version 18. */
function wholeBackdrop(value: string): Record<string, string> {
  return { '-webkit-backdrop-filter': value, 'backdrop-filter': value }
}

/** `90`, `-90` or whatever is in brackets, as an angle. */
function filterAngle(parsed: { value?: string, arbitrary: boolean }): string | undefined {
  if (parsed.arbitrary)
    return parsed.value
  return /^-?\d+(?:\.\d+)?$/.test(parsed.value!) ? `${parsed.value}deg` : undefined
}

/**
 * The v4 drop-shadow scale: a SINGLE drop-shadow each from `xs` to `xl`, where
 * v3 stacked two, so a v3 `drop-shadow-sm` maps to `drop-shadow-xs` here. The
 * bare DEFAULT and `2xl` are the two v4 kept from v3.
 */
const DROP_SHADOWS: Record<string, string[]> = table({
  'xs': ['0 1px 1px rgb(0 0 0 / 0.05)'],
  'sm': ['0 1px 2px rgb(0 0 0 / 0.15)'],
  'DEFAULT': ['0 1px 2px rgb(0 0 0 / 0.1)', '0 1px 1px rgb(0 0 0 / 0.06)'],
  'md': ['0 3px 3px rgb(0 0 0 / 0.12)'],
  'lg': ['0 4px 4px rgb(0 0 0 / 0.15)'],
  'xl': ['0 9px 7px rgb(0 0 0 / 0.1)'],
  '2xl': ['0 25px 25px rgb(0 0 0 / 0.15)'],
})

/** `drop-shadow-lg`, `drop-shadow-lg/50`, `drop-shadow-[0_1px_2px_#000]`, `drop-shadow-red-500`. */
export const dropShadowRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'drop-shadow')
    return undefined
  const value = parsed.value ?? 'DEFAULT'
  if (value === 'none')
    return filterDecl('drop-shadow', 'drop-shadow(0 0 #0000)')

  if (parsed.arbitrary) {
    if (hasParts(value) || valueKind(parsed, value) === 'unknown' && !parsed.modified)
      return parsed.modified ? undefined : filterDecl('drop-shadow', `drop-shadow(${value})`)
  }
  else {
    const parts = splitColor(value)
    const shadows = parts && DROP_SHADOWS[parts.name]
    if (shadows) {
      // Through a variable, so that a color can replace it without the offsets.
      const { opacity } = parts
      const recolor = (color: string): string => `var(--tc-drop-shadow-color, ${opacity === undefined ? color : applyOpacity('#000', opacity)})`
      return filterDecl('drop-shadow', shadows.map(shadow => `drop-shadow(${recolorShadow(shadow, recolor)})`).join(' '))
    }
  }
  return setAll(['--tc-drop-shadow-color'], utilityColor(parsed, config))
}

export const filterRule: UtilityRule = (parsed) => {
  // Handle filter-none
  if (parsed.base === 'filter-none')
    return { filter: 'none' }
  if (parsed.base === 'filter')
    return { filter: FILTER_COMPOSED }
  if (parsed.utility === 'filter' && parsed.arbitrary && parsed.value)
    return { filter: parsed.value }
  if (parsed.utility === 'blur') {
    const size = blurSize(parsed)
    return size !== undefined ? filterDecl('blur', `blur(${size})`) : undefined
  }
  if (PERCENT_FILTERS.includes(parsed.utility) && parsed.value) {
    const amount = filterAmount(parsed)
    return amount !== undefined ? filterDecl(parsed.utility, `${parsed.utility}(${amount})`) : undefined
  }
  if (parsed.utility === 'hue-rotate' && parsed.value) {
    const angle = filterAngle(parsed)
    return angle !== undefined ? filterDecl('hue-rotate', `hue-rotate(${angle})`) : undefined
  }
}

export const backdropFilterRule: UtilityRule = (parsed): Record<string, string> | undefined => {
  // Handle backdrop-filter-none
  if (parsed.base === 'backdrop-filter-none')
    return wholeBackdrop('none')
  if (parsed.base === 'backdrop-filter')
    return wholeBackdrop(BACKDROP_COMPOSED)
  if (parsed.utility === 'backdrop-filter' && parsed.arbitrary && parsed.value)
    return wholeBackdrop(parsed.value)
  if (parsed.utility === 'backdrop-blur') {
    const size = blurSize(parsed)
    return size !== undefined ? backdropDecl('blur', `blur(${size})`) : undefined
  }
  if (parsed.utility.startsWith('backdrop-') && parsed.value) {
    const fn = parsed.utility.slice(9)
    if (PERCENT_FILTERS.includes(fn) || fn === 'opacity') {
      const amount = filterAmount(parsed)
      if (amount === undefined)
        return undefined
      return backdropDecl(fn, `${fn}(${amount})`)
    }
    if (fn === 'hue-rotate') {
      const angle = filterAngle(parsed)
      return angle !== undefined ? backdropDecl(fn, `hue-rotate(${angle})`) : undefined
    }
  }
}

// Table utilities
export const borderCollapseRule: UtilityRule = (parsed) => {
  return BORDER_COLLAPSE_VALUES[parsed.base] ? { 'border-collapse': BORDER_COLLAPSE_VALUES[parsed.base] } : undefined
}

export const borderSpacingRule: UtilityRule = (parsed, config) => {
  if (!/^border-spacing(?:-[xy])?$/.test(parsed.utility))
    return undefined
  const value = spacingLength(parsed, config)
  if (value === undefined)
    return undefined
  const properties: Record<string, string> = {}
  if (parsed.utility !== 'border-spacing-y')
    properties['--tc-border-spacing-x'] = value
  if (parsed.utility !== 'border-spacing-x')
    properties['--tc-border-spacing-y'] = value
  properties['border-spacing'] = BORDER_SPACING
  return properties
}

const TABLE_LAYOUT_VALUES: Record<string, string> = table({
  auto: 'auto',
  fixed: 'fixed',
})

export const tableLayoutRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'table' && parsed.value) {
    return TABLE_LAYOUT_VALUES[parsed.value] ? { 'table-layout': TABLE_LAYOUT_VALUES[parsed.value] } : undefined
  }
  return undefined
}

export const captionSideRule: UtilityRule = (parsed) => {
  return CAPTION_SIDE_VALUES[parsed.base] ? { 'caption-side': CAPTION_SIDE_VALUES[parsed.base] } : undefined
}

export const accentColorRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'accent' ? setAll(['accent-color'], parsed.value === 'auto' ? 'auto' : utilityColor(parsed, config)) : undefined

const APPEARANCE_VALUES: Record<string, string> = table({
  'appearance-none': 'none',
  'appearance-auto': 'auto',
  // v4: opts a form control into the browser's new base styling.
  'appearance-base': 'base',
})

export const appearanceRule: UtilityRule = (parsed) => {
  return APPEARANCE_VALUES[parsed.base] ? { appearance: APPEARANCE_VALUES[parsed.base] } : undefined
}


export const caretColorRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'caret' ? setAll(['caret-color'], parsed.value === 'auto' ? 'auto' : utilityColor(parsed, config)) : undefined

/**
 * Which colour schemes an element renders its UI in.
 *
 * Tailwind v4 spells these `scheme-*`; the longer `color-scheme-*` form this
 * package shipped first stays accepted. `only-*` maps to CSS's `only <scheme>`.
 */
const COLOR_SCHEMES: Record<string, string> = table({
  normal: 'normal',
  light: 'light',
  dark: 'dark',
  'light-dark': 'light dark',
  'only-dark': 'only dark',
  'only-light': 'only light',
})

export const colorSchemeRule: UtilityRule = (parsed) => {
  const base = parsed.base
  const suffix = base.startsWith('scheme-')
    ? base.slice(7)
    : base.startsWith('color-scheme-') ? base.slice(13) : undefined
  if (suffix === undefined)
    return undefined
  const scheme = COLOR_SCHEMES[suffix]
  return scheme ? { 'color-scheme': scheme } : undefined
}

export const fieldSizingRule: UtilityRule = (parsed) => {
  return FIELD_SIZING_VALUES[parsed.base] ? { 'field-sizing': FIELD_SIZING_VALUES[parsed.base] } : undefined
}

export const cursorRule: UtilityRule = (parsed) => {
  return CURSOR_CURSORS[parsed.base] ? { cursor: CURSOR_CURSORS[parsed.base] } : undefined
}

export const pointerEventsRule: UtilityRule = (parsed) => {
  return POINTER_EVENTS_VALUES[parsed.base] ? { 'pointer-events': POINTER_EVENTS_VALUES[parsed.base] } : undefined
}

export const resizeRule: UtilityRule = (parsed) => {
  return RESIZE_VALUES[parsed.base] ? { resize: RESIZE_VALUES[parsed.base] } : undefined
}

export const scrollBehaviorRule: UtilityRule = (parsed) => {
  return SCROLL_BEHAVIOR_VALUES[parsed.base] ? { 'scroll-behavior': SCROLL_BEHAVIOR_VALUES[parsed.base] } : undefined
}

const SCROLL_SPACING: Record<string, string[]> = table({
  'scroll-m': ['scroll-margin'],
  'scroll-mx': ['scroll-margin-left', 'scroll-margin-right'],
  'scroll-my': ['scroll-margin-top', 'scroll-margin-bottom'],
  'scroll-mt': ['scroll-margin-top'],
  'scroll-mr': ['scroll-margin-right'],
  'scroll-mb': ['scroll-margin-bottom'],
  'scroll-ml': ['scroll-margin-left'],
  'scroll-ms': ['scroll-margin-inline-start'],
  'scroll-me': ['scroll-margin-inline-end'],
  'scroll-mbs': ['scroll-margin-block-start'],
  'scroll-mbe': ['scroll-margin-block-end'],
  'scroll-p': ['scroll-padding'],
  'scroll-px': ['scroll-padding-left', 'scroll-padding-right'],
  'scroll-py': ['scroll-padding-top', 'scroll-padding-bottom'],
  'scroll-pt': ['scroll-padding-top'],
  'scroll-pr': ['scroll-padding-right'],
  'scroll-pb': ['scroll-padding-bottom'],
  'scroll-pl': ['scroll-padding-left'],
  'scroll-ps': ['scroll-padding-inline-start'],
  'scroll-pe': ['scroll-padding-inline-end'],
  'scroll-pbs': ['scroll-padding-block-start'],
  'scroll-pbe': ['scroll-padding-block-end'],
})

/** `scroll-mt-4`, `-scroll-ms-2`, `scroll-p-[10px]`. Only margins can be negative. */
export const scrollSpacingRule: UtilityRule = (parsed, config) => {
  const properties = SCROLL_SPACING[parsed.utility]
  if (!properties)
    return undefined
  return setAll(properties, parsed.utility.startsWith('scroll-m') ? signedSpacing(parsed, config) : spacingLength(parsed, config))
}

export const scrollSnapRule: UtilityRule = (parsed) => {
  if (SCROLL_SNAP_TYPES[parsed.base]) {
    return { 'scroll-snap-type': SCROLL_SNAP_TYPES[parsed.base] }
  }

  if (SCROLL_SNAP_STRICTNESS[parsed.base]) {
    return { '--tc-scroll-snap-strictness': SCROLL_SNAP_STRICTNESS[parsed.base] }
  }

  if (SCROLL_SNAP_ALIGNS[parsed.base]) {
    return { 'scroll-snap-align': SCROLL_SNAP_ALIGNS[parsed.base] } as Record<string, string>
  }

  if (SCROLL_SNAP_STOPS[parsed.base]) {
    return { 'scroll-snap-stop': SCROLL_SNAP_STOPS[parsed.base] } as Record<string, string>
  }
}

export const touchActionRule: UtilityRule = (parsed) => {
  return TOUCH_ACTION_ACTIONS[parsed.base] ? { 'touch-action': TOUCH_ACTION_ACTIONS[parsed.base] } : undefined
}

export const userSelectRule: UtilityRule = (parsed) => {
  return USER_SELECT_SELECTS[parsed.base] ? { 'user-select': USER_SELECT_SELECTS[parsed.base] } : undefined
}

export const willChangeRule: UtilityRule = (parsed) => {
  return WILL_CHANGE_VALUES[parsed.base] ? { 'will-change': WILL_CHANGE_VALUES[parsed.base] } : undefined
}

/** What fills a shape besides a color: a gradient or pattern, with a fallback. */
const PAINT_SOURCE = /^(?:url\(.*\)(?: .+)?|context-fill|context-stroke)$/

/** The value of `fill` or `stroke` that a class names. */
function paint(parsed: ParsedClass, config: CssConfig): string | undefined {
  if (parsed.value === 'none' || (parsed.arbitrary && PAINT_SOURCE.test(parsed.value ?? '')))
    return parsed.value
  return utilityColor(parsed, config)
}

/** `fill-red-500/50`, `fill-none`, `fill-[url(#gradient)]`. */
export const fillRule: UtilityRule = (parsed, config) =>
  parsed.utility === 'fill' ? setAll(['fill'], paint(parsed, config)) : undefined

/** `stroke-red-500/50`, `stroke-2`, `stroke-[red]`, `stroke-[1.5]`. */
export const strokeRule: UtilityRule = (parsed, config) => {
  if (parsed.utility !== 'stroke' || !parsed.value)
    return undefined
  const color = paint(parsed, config)
  if (color !== undefined)
    return setAll(['stroke'], color)
  return !parsed.modified && (parsed.arbitrary || isNumber(parsed.value)) ? setAll(['stroke-width'], parsed.value) : undefined
}

const SCROLLBAR_COLORS: Record<string, string> = table({
  'scrollbar-thumb': '--tc-scrollbar-thumb',
  'scrollbar-track': '--tc-scrollbar-track',
})

/** `scrollbar-thumb-red-500`: one property holds both colors, so each has a variable. */
export const scrollbarColorRule: UtilityRule = (parsed, config) => {
  const variable = SCROLLBAR_COLORS[parsed.utility]
  const color = variable ? utilityColor(parsed, config) : undefined
  // `inherit` cannot be one of two colors.
  if (color === undefined || color === 'inherit')
    return undefined
  return { [variable]: color, 'scrollbar-color': 'var(--tc-scrollbar-thumb, currentColor) var(--tc-scrollbar-track, transparent)' }
}

const SCROLLBAR_GUTTERS: Record<string, string> = table({
  'scrollbar-gutter-auto': 'auto',
  'scrollbar-gutter-stable': 'stable',
  'scrollbar-gutter-both': 'stable both-edges',
})

export const scrollbarGutterRule: UtilityRule = parsed => setAll(['scrollbar-gutter'], SCROLLBAR_GUTTERS[parsed.base])

const ARBITRARY_KEYWORDS: Record<string, string> = table({
  'cursor': 'cursor',
  'font-features': 'font-feature-settings',
  'will-change': 'will-change',
})

/** Families of keywords that take any other value in brackets. */
export const arbitraryKeywordRule: UtilityRule = (parsed) => {
  const property = parsed.arbitrary ? ARBITRARY_KEYWORDS[parsed.utility] : undefined
  return property ? setAll([property], parsed.value) : undefined
}

// SVG stroke-dasharray
export const strokeDasharrayRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'stroke-dasharray' && parsed.value) {
    if (parsed.value === 'none')
      return { 'stroke-dasharray': 'none' }
    // Dash lists are numbers (or arbitrary values); words are not dashes
    if (parsed.arbitrary || /^\d+(?:\.\d+)?$/.test(parsed.value))
      return { 'stroke-dasharray': parsed.value }
    return undefined
  }
}

// SVG stroke-dashoffset
export const strokeDashoffsetRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'stroke-dashoffset' && parsed.value) {
    if (parsed.arbitrary || /^-?\d+(?:\.\d+)?$/.test(parsed.value))
      return { 'stroke-dashoffset': parsed.value }
    return undefined
  }
}

// SVG stroke-linecap
export const strokeLinecapRule: UtilityRule = (parsed) => {
  return STROKE_LINECAP_VALUES[parsed.base] ? { 'stroke-linecap': STROKE_LINECAP_VALUES[parsed.base] } : undefined
}

// SVG stroke-linejoin
export const strokeLinejoinRule: UtilityRule = (parsed) => {
  return STROKE_LINEJOIN_VALUES[parsed.base] ? { 'stroke-linejoin': STROKE_LINEJOIN_VALUES[parsed.base] } : undefined
}

// Accessibility
export const screenReaderRule: UtilityRule = (parsed) => {
  if (parsed.base === 'sr-only') {
    return {
      'position': 'absolute',
      'width': '1px',
      'height': '1px',
      'padding': '0',
      'margin': '-1px',
      'overflow': 'hidden',
      'clip': 'rect(0, 0, 0, 0)',
      'white-space': 'nowrap',
      'border-width': '0',
    } as Record<string, string>
  }
  if (parsed.base === 'not-sr-only') {
    return {
      'position': 'static',
      'width': 'auto',
      'height': 'auto',
      'padding': '0',
      'margin': '0',
      'overflow': 'visible',
      'clip': 'auto',
      'white-space': 'normal',
    } as Record<string, string>
  }
  return undefined
}

export const forcedColorAdjustRule: UtilityRule = (parsed) => {
  return FORCED_COLOR_ADJUST_VALUES[parsed.base] ? { 'forced-color-adjust': FORCED_COLOR_ADJUST_VALUES[parsed.base] } : undefined
}

export const interactivityRules: UtilityRule[] = [
  filterRule,
  dropShadowRule,
  backdropFilterRule,
  borderCollapseRule,
  borderSpacingRule,
  tableLayoutRule,
  captionSideRule,
  accentColorRule,
  appearanceRule,
  colorSchemeRule,
  caretColorRule,
  colorSchemeRule,
  fieldSizingRule,
  cursorRule,
  pointerEventsRule,
  resizeRule,
  scrollBehaviorRule,
  scrollSpacingRule,
  scrollSnapRule,
  touchActionRule,
  userSelectRule,
  willChangeRule,
  fillRule,
  strokeRule,
  scrollbarColorRule,
  scrollbarGutterRule,
  arbitraryKeywordRule,
  strokeDasharrayRule,
  strokeDashoffsetRule,
  strokeLinecapRule,
  strokeLinejoinRule,
  screenReaderRule,
  forcedColorAdjustRule,
]
