import { TRANSFORM_2D, TRANSFORM_3D } from './composed'
import { table } from './table'

// =============================================================================
// STATIC UTILITY MAPS - Pre-computed at module load for O(1) lookup
// These never change and are shared across all CSSGenerator instances
// =============================================================================

// Display utilities - direct raw class to CSS value
const DISPLAY_MAP: Record<string, Record<string, string>> = table({
  'block': { display: 'block' },
  'inline-block': { display: 'inline-block' },
  'inline': { display: 'inline' },
  'flex': { display: 'flex' },
  'inline-flex': { display: 'inline-flex' },
  'grid': { display: 'grid' },
  'inline-grid': { display: 'inline-grid' },
  'hidden': { display: 'none' },
  'none': { display: 'none' },
})

// Flex direction - direct raw class to CSS
const FLEX_DIRECTION_MAP: Record<string, Record<string, string>> = table({
  'flex-row': { 'flex-direction': 'row' },
  'flex-row-reverse': { 'flex-direction': 'row-reverse' },
  'flex-col': { 'flex-direction': 'column' },
  'flex-col-reverse': { 'flex-direction': 'column-reverse' },
})

// Flex wrap - direct raw class to CSS
const FLEX_WRAP_MAP: Record<string, Record<string, string>> = table({
  'flex-wrap': { 'flex-wrap': 'wrap' },
  'flex-wrap-reverse': { 'flex-wrap': 'wrap-reverse' },
  'flex-nowrap': { 'flex-wrap': 'nowrap' },
})

// Flex values - direct raw class to CSS
const FLEX_VALUES_MAP: Record<string, Record<string, string>> = table({
  'flex-1': { flex: '1 1 0%' },
  'flex-auto': { flex: '1 1 auto' },
  'flex-initial': { flex: '0 1 auto' },
  'flex-none': { flex: 'none' },
})

// Grow/Shrink - direct raw class to CSS
const GROW_SHRINK_MAP: Record<string, Record<string, string>> = table({
  'grow': { 'flex-grow': '1' },
  'grow-0': { 'flex-grow': '0' },
  'shrink': { 'flex-shrink': '1' },
  'shrink-0': { 'flex-shrink': '0' },
})

// Border style - direct raw class to CSS
const BORDER_STYLE_MAP: Record<string, Record<string, string>> = table({
  'border-solid': { 'border-style': 'solid' },
  'border-dashed': { 'border-style': 'dashed' },
  'border-dotted': { 'border-style': 'dotted' },
  'border-double': { 'border-style': 'double' },
  'border-none': { 'border-style': 'none' },
})

// Transform utilities - direct raw class to CSS
const TRANSFORM_MAP: Record<string, Record<string, string>> = table({
  'transform': { transform: TRANSFORM_2D },
  'transform-cpu': { transform: TRANSFORM_2D },
  'transform-gpu': { transform: TRANSFORM_3D },
  'transform-none': { transform: 'none' },
})

// Transition utilities - direct raw class to CSS. Each sets Tailwind's
// default duration and easing too — with only transition-property, the
// duration defaulted to 0s and `class="transition-colors"` alone animated
// NOTHING (duration-* still overrides via cascade order).
const TRANSITION_DEFAULTS: Record<string, string> = table({
  'transition-timing-function': 'cubic-bezier(0.4, 0, 0.2, 1)',
  'transition-duration': '150ms',
})
const TRANSITION_MAP: Record<string, Record<string, string>> = table({
  'transition-none': { 'transition-property': 'none' },
  'transition-all': { 'transition-property': 'all', ...TRANSITION_DEFAULTS },
  'transition': { 'transition-property': 'color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, filter, backdrop-filter', ...TRANSITION_DEFAULTS },
  'transition-colors': { 'transition-property': 'color, background-color, border-color, text-decoration-color, fill, stroke', ...TRANSITION_DEFAULTS },
  'transition-opacity': { 'transition-property': 'opacity', ...TRANSITION_DEFAULTS },
  'transition-shadow': { 'transition-property': 'box-shadow', ...TRANSITION_DEFAULTS },
  'transition-transform': { 'transition-property': 'transform', ...TRANSITION_DEFAULTS },
})

// Timing functions - direct raw class to CSS
const TIMING_MAP: Record<string, Record<string, string>> = table({
  'ease-linear': { 'transition-timing-function': 'linear' },
  'ease-in': { 'transition-timing-function': 'cubic-bezier(0.4, 0, 1, 1)' },
  'ease-out': { 'transition-timing-function': 'cubic-bezier(0, 0, 0.2, 1)' },
  'ease-in-out': { 'transition-timing-function': 'cubic-bezier(0.4, 0, 0.2, 1)' },
})

// Animation presets
const ANIMATION_MAP: Record<string, Record<string, string>> = table({
  'animate-none': { animation: 'none' },
  'animate-spin': { animation: 'spin 1s linear infinite' },
  'animate-ping': { animation: 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite' },
  'animate-pulse': { animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite' },
  'animate-bounce': { animation: 'bounce 1s infinite' },
})

// =============================================================================
// TYPOGRAPHY UTILITIES - Fast path for font/text utilities
// =============================================================================

// Font weight - direct raw class to CSS
const FONT_WEIGHT_MAP: Record<string, Record<string, string>> = table({
  'font-thin': { 'font-weight': '100' },
  'font-extralight': { 'font-weight': '200' },
  'font-light': { 'font-weight': '300' },
  'font-normal': { 'font-weight': '400' },
  'font-medium': { 'font-weight': '500' },
  'font-semibold': { 'font-weight': '600' },
  'font-bold': { 'font-weight': '700' },
  'font-extrabold': { 'font-weight': '800' },
  'font-black': { 'font-weight': '900' },
})

// Font style - direct raw class to CSS
const FONT_STYLE_MAP: Record<string, Record<string, string>> = table({
  'italic': { 'font-style': 'italic' },
  'not-italic': { 'font-style': 'normal' },
})

// Text transform - direct raw class to CSS
const TEXT_TRANSFORM_MAP: Record<string, Record<string, string>> = table({
  'uppercase': { 'text-transform': 'uppercase' },
  'lowercase': { 'text-transform': 'lowercase' },
  'capitalize': { 'text-transform': 'capitalize' },
  'normal-case': { 'text-transform': 'none' },
})

// Text decoration line - direct raw class to CSS
const TEXT_DECORATION_MAP: Record<string, Record<string, string>> = table({
  'underline': { 'text-decoration-line': 'underline' },
  'overline': { 'text-decoration-line': 'overline' },
  'line-through': { 'text-decoration-line': 'line-through' },
  'no-underline': { 'text-decoration-line': 'none' },
})

// Text decoration style - direct raw class to CSS
const TEXT_DECORATION_STYLE_MAP: Record<string, Record<string, string>> = table({
  'decoration-solid': { 'text-decoration-style': 'solid' },
  'decoration-double': { 'text-decoration-style': 'double' },
  'decoration-dotted': { 'text-decoration-style': 'dotted' },
  'decoration-dashed': { 'text-decoration-style': 'dashed' },
  'decoration-wavy': { 'text-decoration-style': 'wavy' },
})

// Text align - direct raw class to CSS
const TEXT_ALIGN_MAP: Record<string, Record<string, string>> = table({
  'text-left': { 'text-align': 'left' },
  'text-center': { 'text-align': 'center' },
  'text-right': { 'text-align': 'right' },
  'text-justify': { 'text-align': 'justify' },
  'text-start': { 'text-align': 'start' },
  'text-end': { 'text-align': 'end' },
})

// Text overflow - direct raw class to CSS
const TEXT_OVERFLOW_MAP: Record<string, Record<string, string>> = table({
  'truncate': { 'overflow': 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' },
  'text-ellipsis': { 'text-overflow': 'ellipsis' },
  'text-clip': { 'text-overflow': 'clip' },
})

// Text wrap - direct raw class to CSS
const TEXT_WRAP_MAP: Record<string, Record<string, string>> = table({
  'text-wrap': { 'text-wrap': 'wrap' },
  'text-nowrap': { 'text-wrap': 'nowrap' },
  'text-balance': { 'text-wrap': 'balance' },
  'text-pretty': { 'text-wrap': 'pretty' },
})

// Whitespace - direct raw class to CSS
const WHITESPACE_MAP: Record<string, Record<string, string>> = table({
  'whitespace-normal': { 'white-space': 'normal' },
  'whitespace-nowrap': { 'white-space': 'nowrap' },
  'whitespace-pre': { 'white-space': 'pre' },
  'whitespace-pre-line': { 'white-space': 'pre-line' },
  'whitespace-pre-wrap': { 'white-space': 'pre-wrap' },
  'whitespace-break-spaces': { 'white-space': 'break-spaces' },
})

// Word break - direct raw class to CSS
const WORD_BREAK_MAP: Record<string, Record<string, string>> = table({
  'break-normal': { 'overflow-wrap': 'normal', 'word-break': 'normal' },
  'break-words': { 'overflow-wrap': 'break-word' },
  'break-all': { 'word-break': 'break-all' },
  'break-keep': { 'word-break': 'keep-all' },
})

// Vertical align - direct raw class to CSS
const VERTICAL_ALIGN_MAP: Record<string, Record<string, string>> = table({
  'align-baseline': { 'vertical-align': 'baseline' },
  'align-top': { 'vertical-align': 'top' },
  'align-middle': { 'vertical-align': 'middle' },
  'align-bottom': { 'vertical-align': 'bottom' },
  'align-text-top': { 'vertical-align': 'text-top' },
  'align-text-bottom': { 'vertical-align': 'text-bottom' },
  'align-sub': { 'vertical-align': 'sub' },
  'align-super': { 'vertical-align': 'super' },
})

// List style type - direct raw class to CSS
const LIST_STYLE_MAP: Record<string, Record<string, string>> = table({
  'list-none': { 'list-style-type': 'none' },
  'list-disc': { 'list-style-type': 'disc' },
  'list-decimal': { 'list-style-type': 'decimal' },
  'list-inside': { 'list-style-position': 'inside' },
  'list-outside': { 'list-style-position': 'outside' },
})

// Hyphens - direct raw class to CSS
const HYPHENS_MAP: Record<string, Record<string, string>> = table({
  'hyphens-none': { hyphens: 'none' },
  'hyphens-manual': { hyphens: 'manual' },
  'hyphens-auto': { hyphens: 'auto' },
})

// =============================================================================
// LAYOUT UTILITIES - Fast path for layout/positioning
// =============================================================================

// Position - direct raw class to CSS
const POSITION_MAP: Record<string, Record<string, string>> = table({
  'static': { position: 'static' },
  'fixed': { position: 'fixed' },
  'absolute': { position: 'absolute' },
  'relative': { position: 'relative' },
  'sticky': { position: 'sticky' },
})

// Visibility - direct raw class to CSS
const VISIBILITY_MAP: Record<string, Record<string, string>> = table({
  'visible': { visibility: 'visible' },
  'invisible': { visibility: 'hidden' },
  'collapse': { visibility: 'collapse' },
})

// Float - direct raw class to CSS
const FLOAT_MAP: Record<string, Record<string, string>> = table({
  'float-left': { float: 'left' },
  'float-right': { float: 'right' },
  'float-none': { float: 'none' },
  'float-start': { float: 'inline-start' },
  'float-end': { float: 'inline-end' },
})

// Clear - direct raw class to CSS
const CLEAR_MAP: Record<string, Record<string, string>> = table({
  'clear-left': { clear: 'left' },
  'clear-right': { clear: 'right' },
  'clear-both': { clear: 'both' },
  'clear-none': { clear: 'none' },
  'clear-start': { clear: 'inline-start' },
  'clear-end': { clear: 'inline-end' },
})

// Isolation - direct raw class to CSS
const ISOLATION_MAP: Record<string, Record<string, string>> = table({
  'isolate': { isolation: 'isolate' },
  'isolation-auto': { isolation: 'auto' },
})

// Object fit - direct raw class to CSS
const OBJECT_FIT_MAP: Record<string, Record<string, string>> = table({
  'object-contain': { 'object-fit': 'contain' },
  'object-cover': { 'object-fit': 'cover' },
  'object-fill': { 'object-fit': 'fill' },
  'object-none': { 'object-fit': 'none' },
  'object-scale-down': { 'object-fit': 'scale-down' },
})

// Object position - direct raw class to CSS
const OBJECT_POSITION_MAP: Record<string, Record<string, string>> = table({
  'object-bottom': { 'object-position': 'bottom' },
  'object-center': { 'object-position': 'center' },
  'object-left': { 'object-position': 'left' },
  'object-left-bottom': { 'object-position': 'left bottom' },
  'object-left-top': { 'object-position': 'left top' },
  'object-right': { 'object-position': 'right' },
  'object-right-bottom': { 'object-position': 'right bottom' },
  'object-right-top': { 'object-position': 'right top' },
  'object-top': { 'object-position': 'top' },
})

// Overflow - direct raw class to CSS
const OVERFLOW_MAP: Record<string, Record<string, string>> = table({
  'overflow-auto': { overflow: 'auto' },
  'overflow-hidden': { overflow: 'hidden' },
  'overflow-clip': { overflow: 'clip' },
  // The odd one out: an `overflow-` class that sets text-overflow, not
  // overflow. It is Tailwind's legacy alias for `text-ellipsis` and is
  // still a live class in v4, so it belongs here rather than beside the
  // text-* utilities.
  'overflow-ellipsis': { 'text-overflow': 'ellipsis' },
  'overflow-visible': { overflow: 'visible' },
  'overflow-scroll': { overflow: 'scroll' },
  'overflow-x-auto': { 'overflow-x': 'auto' },
  'overflow-x-hidden': { 'overflow-x': 'hidden' },
  'overflow-x-clip': { 'overflow-x': 'clip' },
  'overflow-x-visible': { 'overflow-x': 'visible' },
  'overflow-x-scroll': { 'overflow-x': 'scroll' },
  'overflow-y-auto': { 'overflow-y': 'auto' },
  'overflow-y-hidden': { 'overflow-y': 'hidden' },
  'overflow-y-clip': { 'overflow-y': 'clip' },
  'overflow-y-visible': { 'overflow-y': 'visible' },
  'overflow-y-scroll': { 'overflow-y': 'scroll' },
})

// Overscroll - direct raw class to CSS
const OVERSCROLL_MAP: Record<string, Record<string, string>> = table({
  'overscroll-auto': { 'overscroll-behavior': 'auto' },
  'overscroll-contain': { 'overscroll-behavior': 'contain' },
  'overscroll-none': { 'overscroll-behavior': 'none' },
  'overscroll-x-auto': { 'overscroll-behavior-x': 'auto' },
  'overscroll-x-contain': { 'overscroll-behavior-x': 'contain' },
  'overscroll-x-none': { 'overscroll-behavior-x': 'none' },
  'overscroll-y-auto': { 'overscroll-behavior-y': 'auto' },
  'overscroll-y-contain': { 'overscroll-behavior-y': 'contain' },
  'overscroll-y-none': { 'overscroll-behavior-y': 'none' },
})

// Z-index - direct raw class to CSS
const Z_INDEX_MAP: Record<string, Record<string, string>> = table({
  'z-0': { 'z-index': '0' },
  'z-10': { 'z-index': '10' },
  'z-20': { 'z-index': '20' },
  'z-30': { 'z-index': '30' },
  'z-40': { 'z-index': '40' },
  'z-50': { 'z-index': '50' },
  'z-auto': { 'z-index': 'auto' },
})

// Aspect ratio - direct raw class to CSS
const ASPECT_RATIO_MAP: Record<string, Record<string, string>> = table({
  'aspect-auto': { 'aspect-ratio': 'auto' },
  'aspect-square': { 'aspect-ratio': '1 / 1' },
  'aspect-video': { 'aspect-ratio': '16 / 9' },
})

// Box sizing - direct raw class to CSS
const BOX_SIZING_MAP: Record<string, Record<string, string>> = table({
  'box-border': { 'box-sizing': 'border-box' },
  'box-content': { 'box-sizing': 'content-box' },
})

// Box decoration break - direct raw class to CSS
const BOX_DECORATION_MAP: Record<string, Record<string, string>> = table({
  'box-decoration-clone': { 'box-decoration-break': 'clone' },
  'box-decoration-slice': { 'box-decoration-break': 'slice' },
})

// =============================================================================
// BACKGROUND UTILITIES - Fast path for background
// =============================================================================

// Background attachment - direct raw class to CSS
const BG_ATTACHMENT_MAP: Record<string, Record<string, string>> = table({
  'bg-fixed': { 'background-attachment': 'fixed' },
  'bg-local': { 'background-attachment': 'local' },
  'bg-scroll': { 'background-attachment': 'scroll' },
})

// Background clip - direct raw class to CSS
const BG_CLIP_MAP: Record<string, Record<string, string>> = table({
  'bg-clip-border': { 'background-clip': 'border-box' },
  'bg-clip-padding': { 'background-clip': 'padding-box' },
  'bg-clip-content': { 'background-clip': 'content-box' },
  'bg-clip-text': { 'background-clip': 'text', '-webkit-background-clip': 'text' },
})

// Background origin - direct raw class to CSS
const BG_ORIGIN_MAP: Record<string, Record<string, string>> = table({
  'bg-origin-border': { 'background-origin': 'border-box' },
  'bg-origin-padding': { 'background-origin': 'padding-box' },
  'bg-origin-content': { 'background-origin': 'content-box' },
})

// Background position - direct raw class to CSS
const BG_POSITION_MAP: Record<string, Record<string, string>> = table({
  'bg-bottom': { 'background-position': 'bottom' },
  'bg-center': { 'background-position': 'center' },
  'bg-left': { 'background-position': 'left' },
  'bg-left-bottom': { 'background-position': 'left bottom' },
  'bg-left-top': { 'background-position': 'left top' },
  'bg-right': { 'background-position': 'right' },
  'bg-right-bottom': { 'background-position': 'right bottom' },
  'bg-right-top': { 'background-position': 'right top' },
  'bg-top': { 'background-position': 'top' },
})

// Background repeat - direct raw class to CSS
const BG_REPEAT_MAP: Record<string, Record<string, string>> = table({
  'bg-repeat': { 'background-repeat': 'repeat' },
  'bg-no-repeat': { 'background-repeat': 'no-repeat' },
  'bg-repeat-x': { 'background-repeat': 'repeat-x' },
  'bg-repeat-y': { 'background-repeat': 'repeat-y' },
  'bg-repeat-round': { 'background-repeat': 'round' },
  'bg-repeat-space': { 'background-repeat': 'space' },
})

// Background size - direct raw class to CSS
const BG_SIZE_MAP: Record<string, Record<string, string>> = table({
  'bg-auto': { 'background-size': 'auto' },
  'bg-cover': { 'background-size': 'cover' },
  'bg-contain': { 'background-size': 'contain' },
})

// Gradient direction - direct raw class to CSS
const GRADIENT_MAP: Record<string, Record<string, string>> = table({
  'bg-none': { 'background-image': 'none' },
  'bg-gradient-to-t': { 'background-image': 'linear-gradient(to top, var(--tc-gradient-stops))' },
  'bg-gradient-to-tr': { 'background-image': 'linear-gradient(to top right, var(--tc-gradient-stops))' },
  'bg-gradient-to-r': { 'background-image': 'linear-gradient(to right, var(--tc-gradient-stops))' },
  'bg-gradient-to-br': { 'background-image': 'linear-gradient(to bottom right, var(--tc-gradient-stops))' },
  'bg-gradient-to-b': { 'background-image': 'linear-gradient(to bottom, var(--tc-gradient-stops))' },
  'bg-gradient-to-bl': { 'background-image': 'linear-gradient(to bottom left, var(--tc-gradient-stops))' },
  'bg-gradient-to-l': { 'background-image': 'linear-gradient(to left, var(--tc-gradient-stops))' },
  'bg-gradient-to-tl': { 'background-image': 'linear-gradient(to top left, var(--tc-gradient-stops))' },
  // Radial gradients
  'bg-radial': { 'background-image': 'radial-gradient(var(--tc-gradient-stops))' },
  'bg-radial-at-t': { 'background-image': 'radial-gradient(at top, var(--tc-gradient-stops))' },
  'bg-radial-at-tr': { 'background-image': 'radial-gradient(at top right, var(--tc-gradient-stops))' },
  'bg-radial-at-r': { 'background-image': 'radial-gradient(at right, var(--tc-gradient-stops))' },
  'bg-radial-at-br': { 'background-image': 'radial-gradient(at bottom right, var(--tc-gradient-stops))' },
  'bg-radial-at-b': { 'background-image': 'radial-gradient(at bottom, var(--tc-gradient-stops))' },
  'bg-radial-at-bl': { 'background-image': 'radial-gradient(at bottom left, var(--tc-gradient-stops))' },
  'bg-radial-at-l': { 'background-image': 'radial-gradient(at left, var(--tc-gradient-stops))' },
  'bg-radial-at-tl': { 'background-image': 'radial-gradient(at top left, var(--tc-gradient-stops))' },
  'bg-radial-at-c': { 'background-image': 'radial-gradient(at center, var(--tc-gradient-stops))' },
  // Conic gradients
  'bg-conic': { 'background-image': 'conic-gradient(var(--tc-gradient-stops))' },
  'bg-conic-from-t': { 'background-image': 'conic-gradient(from 0deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-tr': { 'background-image': 'conic-gradient(from 45deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-r': { 'background-image': 'conic-gradient(from 90deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-br': { 'background-image': 'conic-gradient(from 135deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-b': { 'background-image': 'conic-gradient(from 180deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-bl': { 'background-image': 'conic-gradient(from 225deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-l': { 'background-image': 'conic-gradient(from 270deg at center, var(--tc-gradient-stops))' },
  'bg-conic-from-tl': { 'background-image': 'conic-gradient(from 315deg at center, var(--tc-gradient-stops))' },
})

// Content utility - direct raw class to CSS
const CONTENT_MAP: Record<string, Record<string, string>> = table({
  'content-none': { content: 'none' },
  'content-empty': { content: '""' },
})

// Scrollbar utilities - direct raw class to CSS
const SCROLLBAR_MAP: Record<string, Record<string, string>> = table({
  'scrollbar-auto': { 'scrollbar-width': 'auto' },
  'scrollbar-thin': { 'scrollbar-width': 'thin' },
  'scrollbar-none': { 'scrollbar-width': 'none' },
})

// =============================================================================
// INTERACTIVITY UTILITIES - Fast path for cursor/pointer/etc
// =============================================================================

// Cursor - direct raw class to CSS
const CURSOR_MAP: Record<string, Record<string, string>> = table({
  'cursor-auto': { cursor: 'auto' },
  'cursor-default': { cursor: 'default' },
  'cursor-pointer': { cursor: 'pointer' },
  'cursor-wait': { cursor: 'wait' },
  'cursor-text': { cursor: 'text' },
  'cursor-move': { cursor: 'move' },
  'cursor-help': { cursor: 'help' },
  'cursor-not-allowed': { cursor: 'not-allowed' },
  'cursor-none': { cursor: 'none' },
  'cursor-context-menu': { cursor: 'context-menu' },
  'cursor-progress': { cursor: 'progress' },
  'cursor-cell': { cursor: 'cell' },
  'cursor-crosshair': { cursor: 'crosshair' },
  'cursor-vertical-text': { cursor: 'vertical-text' },
  'cursor-alias': { cursor: 'alias' },
  'cursor-copy': { cursor: 'copy' },
  'cursor-no-drop': { cursor: 'no-drop' },
  'cursor-grab': { cursor: 'grab' },
  'cursor-grabbing': { cursor: 'grabbing' },
  'cursor-all-scroll': { cursor: 'all-scroll' },
  'cursor-col-resize': { cursor: 'col-resize' },
  'cursor-row-resize': { cursor: 'row-resize' },
  'cursor-n-resize': { cursor: 'n-resize' },
  'cursor-e-resize': { cursor: 'e-resize' },
  'cursor-s-resize': { cursor: 's-resize' },
  'cursor-w-resize': { cursor: 'w-resize' },
  'cursor-ne-resize': { cursor: 'ne-resize' },
  'cursor-nw-resize': { cursor: 'nw-resize' },
  'cursor-se-resize': { cursor: 'se-resize' },
  'cursor-sw-resize': { cursor: 'sw-resize' },
  'cursor-ew-resize': { cursor: 'ew-resize' },
  'cursor-ns-resize': { cursor: 'ns-resize' },
  'cursor-nesw-resize': { cursor: 'nesw-resize' },
  'cursor-nwse-resize': { cursor: 'nwse-resize' },
  'cursor-zoom-in': { cursor: 'zoom-in' },
  'cursor-zoom-out': { cursor: 'zoom-out' },
})

// Pointer events - direct raw class to CSS
const POINTER_EVENTS_MAP: Record<string, Record<string, string>> = table({
  'pointer-events-none': { 'pointer-events': 'none' },
  'pointer-events-auto': { 'pointer-events': 'auto' },
})

// Resize - direct raw class to CSS
const RESIZE_MAP: Record<string, Record<string, string>> = table({
  'resize-none': { resize: 'none' },
  'resize-y': { resize: 'vertical' },
  'resize-x': { resize: 'horizontal' },
  'resize': { resize: 'both' },
})

// User select - direct raw class to CSS
const USER_SELECT_MAP: Record<string, Record<string, string>> = table({
  'select-none': { 'user-select': 'none' },
  'select-text': { 'user-select': 'text' },
  'select-all': { 'user-select': 'all' },
  'select-auto': { 'user-select': 'auto' },
})

// Scroll behavior - direct raw class to CSS
const SCROLL_BEHAVIOR_MAP: Record<string, Record<string, string>> = table({
  'scroll-auto': { 'scroll-behavior': 'auto' },
  'scroll-smooth': { 'scroll-behavior': 'smooth' },
})

// Scroll snap type - direct raw class to CSS.
// The strictness var carries a `proximity` fallback (Tailwind's default):
// nothing declares --tc-scroll-snap-strictness unless snap-mandatory /
// snap-proximity is also used, and an unresolved var makes the whole
// declaration invalid at computed-value time — `snap-x` on its own snapped
// nothing at all.
const SCROLL_SNAP_MAP: Record<string, Record<string, string>> = table({
  'snap-none': { 'scroll-snap-type': 'none' },
  'snap-x': { 'scroll-snap-type': 'x var(--tc-scroll-snap-strictness, proximity)' },
  'snap-y': { 'scroll-snap-type': 'y var(--tc-scroll-snap-strictness, proximity)' },
  'snap-both': { 'scroll-snap-type': 'both var(--tc-scroll-snap-strictness, proximity)' },
  'snap-mandatory': { '--tc-scroll-snap-strictness': 'mandatory' },
  'snap-proximity': { '--tc-scroll-snap-strictness': 'proximity' },
  'snap-start': { 'scroll-snap-align': 'start' },
  'snap-end': { 'scroll-snap-align': 'end' },
  'snap-center': { 'scroll-snap-align': 'center' },
  'snap-align-none': { 'scroll-snap-align': 'none' },
  'snap-normal': { 'scroll-snap-stop': 'normal' },
  'snap-always': { 'scroll-snap-stop': 'always' },
})

// Touch action - direct raw class to CSS
// Pan/pinch utilities compose through variables (like Tailwind): each sets
// its own axis variable and rebuilds touch-action from all three, so
// `touch-pan-x touch-pan-y` yields `pan-x pan-y` instead of the last class
// clobbering the first. Empty fallbacks keep unused slots blank.
const TOUCH_COMPOSED = 'var(--tc-pan-x,) var(--tc-pan-y,) var(--tc-pinch-zoom,)'
const TOUCH_ACTION_MAP: Record<string, Record<string, string>> = table({
  'touch-auto': { 'touch-action': 'auto' },
  'touch-none': { 'touch-action': 'none' },
  'touch-pan-x': { '--tc-pan-x': 'pan-x', 'touch-action': TOUCH_COMPOSED },
  'touch-pan-left': { '--tc-pan-x': 'pan-left', 'touch-action': TOUCH_COMPOSED },
  'touch-pan-right': { '--tc-pan-x': 'pan-right', 'touch-action': TOUCH_COMPOSED },
  'touch-pan-y': { '--tc-pan-y': 'pan-y', 'touch-action': TOUCH_COMPOSED },
  'touch-pan-up': { '--tc-pan-y': 'pan-up', 'touch-action': TOUCH_COMPOSED },
  'touch-pan-down': { '--tc-pan-y': 'pan-down', 'touch-action': TOUCH_COMPOSED },
  'touch-pinch-zoom': { '--tc-pinch-zoom': 'pinch-zoom', 'touch-action': TOUCH_COMPOSED },
  'touch-manipulation': { 'touch-action': 'manipulation' },
})

// Will change - direct raw class to CSS
const WILL_CHANGE_MAP: Record<string, Record<string, string>> = table({
  'will-change-auto': { 'will-change': 'auto' },
  'will-change-scroll': { 'will-change': 'scroll-position' },
  'will-change-contents': { 'will-change': 'contents' },
  'will-change-transform': { 'will-change': 'transform' },
})

// Appearance - direct raw class to CSS
const APPEARANCE_MAP: Record<string, Record<string, string>> = table({
  'appearance-none': { appearance: 'none' },
  'appearance-auto': { appearance: 'auto' },
})

// =============================================================================
// TABLE UTILITIES - Fast path for table styling
// =============================================================================

// Border collapse - direct raw class to CSS
const BORDER_COLLAPSE_MAP: Record<string, Record<string, string>> = table({
  'border-collapse': { 'border-collapse': 'collapse' },
  'border-separate': { 'border-collapse': 'separate' },
})

// Table layout - direct raw class to CSS
const TABLE_LAYOUT_MAP: Record<string, Record<string, string>> = table({
  'table-auto': { 'table-layout': 'auto' },
  'table-fixed': { 'table-layout': 'fixed' },
})

// Caption side - direct raw class to CSS
const CAPTION_SIDE_MAP: Record<string, Record<string, string>> = table({
  'caption-top': { 'caption-side': 'top' },
  'caption-bottom': { 'caption-side': 'bottom' },
})

// =============================================================================
// ACCESSIBILITY UTILITIES - Fast path for a11y
// =============================================================================

// Screen reader only - direct raw class to CSS
const SR_ONLY_MAP: Record<string, Record<string, string>> = table({
  'sr-only': {
    position: 'absolute',
    width: '1px',
    height: '1px',
    padding: '0',
    margin: '-1px',
    overflow: 'hidden',
    clip: 'rect(0, 0, 0, 0)',
    'white-space': 'nowrap',
    'border-width': '0',
  },
  'not-sr-only': {
    position: 'static',
    width: 'auto',
    height: 'auto',
    padding: '0',
    margin: '0',
    overflow: 'visible',
    clip: 'auto',
    'white-space': 'normal',
  },
})

// Forced color adjust - direct raw class to CSS
const FORCED_COLOR_MAP: Record<string, Record<string, string>> = table({
  'forced-color-adjust-auto': { 'forced-color-adjust': 'auto' },
  'forced-color-adjust-none': { 'forced-color-adjust': 'none' },
})

// =============================================================================
// SVG UTILITIES - Fast path for SVG
// =============================================================================

// Fill - direct raw class to CSS
const FILL_MAP: Record<string, Record<string, string>> = table({
  'fill-none': { fill: 'none' },
  'fill-current': { fill: 'currentColor' },
  'fill-inherit': { fill: 'inherit' },
})

// Stroke - direct raw class to CSS
const STROKE_MAP: Record<string, Record<string, string>> = table({
  'stroke-none': { stroke: 'none' },
  'stroke-current': { stroke: 'currentColor' },
  'stroke-inherit': { stroke: 'inherit' },
  'stroke-0': { 'stroke-width': '0' },
  'stroke-1': { 'stroke-width': '1' },
  'stroke-2': { 'stroke-width': '2' },
})

// Stroke linecap - direct raw class to CSS
const STROKE_LINECAP_MAP: Record<string, Record<string, string>> = table({
  'stroke-linecap-butt': { 'stroke-linecap': 'butt' },
  'stroke-linecap-round': { 'stroke-linecap': 'round' },
  'stroke-linecap-square': { 'stroke-linecap': 'square' },
})

// Stroke linejoin - direct raw class to CSS
const STROKE_LINEJOIN_MAP: Record<string, Record<string, string>> = table({
  'stroke-linejoin-miter': { 'stroke-linejoin': 'miter' },
  'stroke-linejoin-round': { 'stroke-linejoin': 'round' },
  'stroke-linejoin-bevel': { 'stroke-linejoin': 'bevel' },
})

// =============================================================================
// FILTER UTILITIES - Fast path for filters
// =============================================================================

// Filter utilities compose through one custom property per function (see
// rules-interactivity.ts). These fast-path maps must emit the same shape, or
// a named utility like `backdrop-blur-md` would go back to writing the whole
// `backdrop-filter` and clobber any other filter set on the same element.
const CW_FILTER_FUNCTIONS = ['blur', 'brightness', 'contrast', 'grayscale', 'hue-rotate', 'invert', 'saturate', 'sepia', 'drop-shadow']
const CW_BACKDROP_FUNCTIONS = ['blur', 'brightness', 'contrast', 'grayscale', 'hue-rotate', 'invert', 'opacity', 'saturate', 'sepia']
const CW_FILTER_COMPOSED = CW_FILTER_FUNCTIONS.map(fn => `var(--tc-${fn}, )`).join(' ')
const CW_BACKDROP_COMPOSED = CW_BACKDROP_FUNCTIONS.map(fn => `var(--tc-backdrop-${fn}, )`).join(' ')

function cwFilter(fn: string, value: string): Record<string, string> {
  return { [`--tc-${fn}`]: value, filter: CW_FILTER_COMPOSED }
}

function cwBackdrop(fn: string, value: string): Record<string, string> {
  return {
    [`--tc-backdrop-${fn}`]: value,
    '-webkit-backdrop-filter': CW_BACKDROP_COMPOSED,
    'backdrop-filter': CW_BACKDROP_COMPOSED,
  }
}

// Blur - direct raw class to CSS
const BLUR_MAP: Record<string, Record<string, string>> = table({
  'blur-none': cwFilter('blur', 'blur(0)'),
  // v4 renamed the bottom of the blur scale: what v3 called `blur-sm`
  // (4px) is now `blur-xs`, and `blur-sm` moved up to 8px. This engine
  // had the v3 spelling, so `blur-xs` was missing and `blur-sm` was one
  // step too small.
  'blur-xs': cwFilter('blur', 'blur(4px)'),
  'blur-sm': cwFilter('blur', 'blur(8px)'),
  'blur': cwFilter('blur', 'blur(8px)'),
  'blur-md': cwFilter('blur', 'blur(12px)'),
  'blur-lg': cwFilter('blur', 'blur(16px)'),
  'blur-xl': cwFilter('blur', 'blur(24px)'),
  'blur-2xl': cwFilter('blur', 'blur(40px)'),
  'blur-3xl': cwFilter('blur', 'blur(64px)'),
})

// Backdrop blur - direct raw class to CSS (with -webkit- prefix for Safari)
const BACKDROP_BLUR_MAP: Record<string, Record<string, string>> = table({
  'backdrop-blur-none': cwBackdrop('blur', 'blur(0)'),
  // Same v4 rename as the plain blur scale above; the two share one
  // theme scale in Tailwind, so they must not drift apart.
  'backdrop-blur-xs': cwBackdrop('blur', 'blur(4px)'),
  'backdrop-blur-sm': cwBackdrop('blur', 'blur(8px)'),
  'backdrop-blur': cwBackdrop('blur', 'blur(8px)'),
  'backdrop-blur-md': cwBackdrop('blur', 'blur(12px)'),
  'backdrop-blur-lg': cwBackdrop('blur', 'blur(16px)'),
  'backdrop-blur-xl': cwBackdrop('blur', 'blur(24px)'),
  'backdrop-blur-2xl': cwBackdrop('blur', 'blur(40px)'),
  'backdrop-blur-3xl': cwBackdrop('blur', 'blur(64px)'),
})

// Grayscale/invert/sepia - direct raw class to CSS
const FILTER_TOGGLE_MAP: Record<string, Record<string, string>> = table({
  'grayscale-0': cwFilter('grayscale', 'grayscale(0)'),
  'grayscale': cwFilter('grayscale', 'grayscale(100%)'),
  'invert-0': cwFilter('invert', 'invert(0)'),
  'invert': cwFilter('invert', 'invert(100%)'),
  'sepia-0': cwFilter('sepia', 'sepia(0)'),
  'sepia': cwFilter('sepia', 'sepia(100%)'),
})

// Backdrop grayscale/invert/sepia - direct raw class to CSS (with -webkit- prefix)
const BACKDROP_FILTER_TOGGLE_MAP: Record<string, Record<string, string>> = table({
  'backdrop-grayscale-0': cwBackdrop('grayscale', 'grayscale(0)'),
  'backdrop-grayscale': cwBackdrop('grayscale', 'grayscale(100%)'),
  'backdrop-invert-0': cwBackdrop('invert', 'invert(0)'),
  'backdrop-invert': cwBackdrop('invert', 'invert(100%)'),
  'backdrop-sepia-0': cwBackdrop('sepia', 'sepia(0)'),
  'backdrop-sepia': cwBackdrop('sepia', 'sepia(100%)'),
})

// Mix blend mode - direct raw class to CSS
const MIX_BLEND_MAP: Record<string, Record<string, string>> = table({
  'mix-blend-normal': { 'mix-blend-mode': 'normal' },
  'mix-blend-multiply': { 'mix-blend-mode': 'multiply' },
  'mix-blend-screen': { 'mix-blend-mode': 'screen' },
  'mix-blend-overlay': { 'mix-blend-mode': 'overlay' },
  'mix-blend-darken': { 'mix-blend-mode': 'darken' },
  'mix-blend-lighten': { 'mix-blend-mode': 'lighten' },
  'mix-blend-color-dodge': { 'mix-blend-mode': 'color-dodge' },
  'mix-blend-color-burn': { 'mix-blend-mode': 'color-burn' },
  'mix-blend-hard-light': { 'mix-blend-mode': 'hard-light' },
  'mix-blend-soft-light': { 'mix-blend-mode': 'soft-light' },
  'mix-blend-difference': { 'mix-blend-mode': 'difference' },
  'mix-blend-exclusion': { 'mix-blend-mode': 'exclusion' },
  'mix-blend-hue': { 'mix-blend-mode': 'hue' },
  'mix-blend-saturation': { 'mix-blend-mode': 'saturation' },
  'mix-blend-color': { 'mix-blend-mode': 'color' },
  'mix-blend-luminosity': { 'mix-blend-mode': 'luminosity' },
  'mix-blend-plus-darker': { 'mix-blend-mode': 'plus-darker' },
  'mix-blend-plus-lighter': { 'mix-blend-mode': 'plus-lighter' },
})

// Background blend mode - direct raw class to CSS
const BG_BLEND_MAP: Record<string, Record<string, string>> = table({
  'bg-blend-normal': { 'background-blend-mode': 'normal' },
  'bg-blend-multiply': { 'background-blend-mode': 'multiply' },
  'bg-blend-screen': { 'background-blend-mode': 'screen' },
  'bg-blend-overlay': { 'background-blend-mode': 'overlay' },
  'bg-blend-darken': { 'background-blend-mode': 'darken' },
  'bg-blend-lighten': { 'background-blend-mode': 'lighten' },
  'bg-blend-color-dodge': { 'background-blend-mode': 'color-dodge' },
  'bg-blend-color-burn': { 'background-blend-mode': 'color-burn' },
  'bg-blend-hard-light': { 'background-blend-mode': 'hard-light' },
  'bg-blend-soft-light': { 'background-blend-mode': 'soft-light' },
  'bg-blend-difference': { 'background-blend-mode': 'difference' },
  'bg-blend-exclusion': { 'background-blend-mode': 'exclusion' },
  'bg-blend-hue': { 'background-blend-mode': 'hue' },
  'bg-blend-saturation': { 'background-blend-mode': 'saturation' },
  'bg-blend-color': { 'background-blend-mode': 'color' },
  'bg-blend-luminosity': { 'background-blend-mode': 'luminosity' },
})

// Combined static map for raw class lookups (display, flex, transform, etc.)
/** Every utility that is one fixed set of declarations, by its whole name. */
export const STATIC_UTILITIES: Record<string, Record<string, string>> = table({
  ...DISPLAY_MAP,
  ...FLEX_DIRECTION_MAP,
  ...FLEX_WRAP_MAP,
  ...FLEX_VALUES_MAP,
  ...GROW_SHRINK_MAP,
  ...BORDER_STYLE_MAP,
  ...TRANSFORM_MAP,
  ...TRANSITION_MAP,
  ...TIMING_MAP,
  ...ANIMATION_MAP,
  // Typography
  ...FONT_WEIGHT_MAP,
  ...FONT_STYLE_MAP,
  ...TEXT_TRANSFORM_MAP,
  ...TEXT_DECORATION_MAP,
  ...TEXT_DECORATION_STYLE_MAP,
  ...TEXT_ALIGN_MAP,
  ...TEXT_OVERFLOW_MAP,
  ...TEXT_WRAP_MAP,
  ...WHITESPACE_MAP,
  ...WORD_BREAK_MAP,
  ...VERTICAL_ALIGN_MAP,
  ...LIST_STYLE_MAP,
  ...HYPHENS_MAP,
  // Layout
  ...POSITION_MAP,
  ...VISIBILITY_MAP,
  ...FLOAT_MAP,
  ...CLEAR_MAP,
  ...ISOLATION_MAP,
  ...OBJECT_FIT_MAP,
  ...OBJECT_POSITION_MAP,
  ...OVERFLOW_MAP,
  ...OVERSCROLL_MAP,
  ...Z_INDEX_MAP,
  ...ASPECT_RATIO_MAP,
  ...BOX_SIZING_MAP,
  ...BOX_DECORATION_MAP,
  // Background
  ...BG_ATTACHMENT_MAP,
  ...BG_CLIP_MAP,
  ...BG_ORIGIN_MAP,
  ...BG_POSITION_MAP,
  ...BG_REPEAT_MAP,
  ...BG_SIZE_MAP,
  ...GRADIENT_MAP,
  // Interactivity
  ...CURSOR_MAP,
  ...POINTER_EVENTS_MAP,
  ...RESIZE_MAP,
  ...USER_SELECT_MAP,
  ...SCROLL_BEHAVIOR_MAP,
  ...SCROLL_SNAP_MAP,
  ...TOUCH_ACTION_MAP,
  ...WILL_CHANGE_MAP,
  ...APPEARANCE_MAP,
  // Table
  ...BORDER_COLLAPSE_MAP,
  ...TABLE_LAYOUT_MAP,
  ...CAPTION_SIDE_MAP,
  // Accessibility
  ...SR_ONLY_MAP,
  ...FORCED_COLOR_MAP,
  // SVG
  ...FILL_MAP,
  ...STROKE_MAP,
  ...STROKE_LINECAP_MAP,
  ...STROKE_LINEJOIN_MAP,
  // Filters
  ...BLUR_MAP,
  ...BACKDROP_BLUR_MAP,
  ...FILTER_TOGGLE_MAP,
  ...BACKDROP_FILTER_TOGGLE_MAP,
  ...MIX_BLEND_MAP,
  ...BG_BLEND_MAP,
  // Content
  ...CONTENT_MAP,
  // Scrollbar
  ...SCROLLBAR_MAP,
})
