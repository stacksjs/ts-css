import type { Preflight } from './types'

/**
 * The caret a single-line `<select>` draws, in the text's own colour.
 *
 * It used to be an SVG in a data URI with the stroke written in as `#6b7280`.
 * A data URI is a separate document: it cannot read `currentColor` or a custom
 * property, so on any palette that was not grey-on-white the arrow was the one
 * part of the control that did not match, and an app with light and dark themes
 * had to restate the whole background per theme (stacksjs/ts-css#45).
 *
 * Two gradients can read `currentColor` where the URI cannot. Each paints a
 * diagonal stroke across a square tile, `\` and `/`, and the two tiles side by
 * side make the chevron, so it takes the select's `color` under any theme
 * mechanism with nothing to override.
 *
 * A mask does not work here, though it looks like the obvious tool: a mask on
 * a `<select>` clips the WHOLE control, and a `<select>` does not reliably
 * render `::after` to carry one instead.
 *
 * Sized in em, so the caret and the room kept for it scale with the select's
 * own font: a compact 13px picker gets a smaller arrow, closer in, than a 16px
 * field, rather than one fixed size that crowds the small one.
 */
export const SELECT_CARET: Readonly<Record<string, string>> = {
  'background-image': 'linear-gradient(45deg, transparent 41%, currentColor 43% 57%, transparent 59%), linear-gradient(135deg, transparent 41%, currentColor 43% 57%, transparent 59%)',
  // Each tile is 0.375em square; the right one ends 0.875em in from the edge.
  'background-position': 'calc(100% - 1.25em) 50%, calc(100% - 0.875em) 50%',
  'background-size': '0.375em 0.375em',
  'background-repeat': 'no-repeat',
  // The 0.875em inset, the 0.75em caret and a gap, so a long label stops short of it.
  'padding-right': '2.25em',
  'print-color-adjust': 'exact',
}

/** The same declarations as a CSS block body, for the forms preflight. */
export function selectCaretCSS(indent = '  '): string {
  return Object.entries(SELECT_CARET).map(([property, value]) => `${indent}${property}: ${value};`).join('\n')
}

/** Selects that show one value and are not styled as something else. */
const PLAIN_SELECT = `select:not([multiple], [size]:not([size='1']), .appearance-none, .appearance-auto, .form-select)`

/**
 * Our caret on every plain `<select>`, for projects that style their own form
 * controls instead of using `form-select` or the whole forms preflight.
 *
 * Without it the browser draws its arrow hard against the border: Safari and
 * Chrome ignore `padding-right` for it, so no amount of padding moves it.
 *
 * `!important`, because an app's own `background: ...` or `padding: ...`
 * shorthand would otherwise silently take away the caret or the room kept for
 * it, and with `appearance: none` that leaves a select without any arrow. Only
 * the caret is claimed: colours, borders, height and the other paddings stay
 * the app's. `appearance-none` (draw your own), `appearance-auto` (the
 * browser's) and `form-select` opt a select out.
 */
export const selectPreflight: Preflight = {
  getCSS: () => {
    const { 'background-position': position, 'padding-right': room, ...caret } = SELECT_CARET
    const lines = (values: Record<string, string>) => Object.entries(values).map(([property, value]) => `  ${property}: ${value} !important;`).join('\n')
    return `${PLAIN_SELECT} {
${lines({ 'appearance': 'none', ...caret, 'background-position': position!, 'padding-inline-end': room! })}
}

${PLAIN_SELECT}:dir(rtl) {
${lines({ 'background-position': '0.875em 50%, 1.25em 50%' })}
}

@media (forced-colors: active) {
  ${PLAIN_SELECT} {
    appearance: auto !important;
    background-image: none !important;
  }
}`
  },
}
