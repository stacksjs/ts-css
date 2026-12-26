import type { UtilityRule } from './rules'
import { isCount } from './format'
import { setAll, spacingLength } from './lengths'
import { table } from './table'

const GAP_PROPS: Record<string, string> = table({
  'gap': 'gap',
  'gap-x': 'column-gap',
  'gap-y': 'row-gap',
})


// Grid utilities

// Grid placement values a class token may resolve to without brackets:
// `auto`, integers (including negatives for *-start/*-end), `span-<n>`, and
// `span-full`. Anything else must come through an arbitrary value
// (`row-[header]`). Passing unknown words through verbatim would turn
// unrelated semantic class names like `row-list` or `col-header` into
// named-grid-line placements that silently break grid layouts.
const TRACKS: Record<string, string> = table({
  'grid-cols': 'grid-template-columns',
  'grid-rows': 'grid-template-rows',
})

/** `grid-cols-3`, `grid-rows-subgrid`, `grid-cols-[1fr_2fr]`. */
export const gridTemplateRule: UtilityRule = (parsed) => {
  const property = TRACKS[parsed.utility]
  const { value } = parsed
  if (!property || !value)
    return undefined
  if (isCount(value))
    return { [property]: `repeat(${value}, minmax(0, 1fr))` }
  return parsed.arbitrary || value === 'none' || value === 'subgrid' ? { [property]: value } : undefined
}

const PLACEMENT = /^(col|row)(?:-(span|start|end))?$/

/** `col-span-2`, `row-start-1`, `col-auto`, `-row-end-1`, `col-[main]`. */
export const gridPlacementRule: UtilityRule = (parsed) => {
  const match = PLACEMENT.exec(parsed.utility)
  let { value } = parsed
  if (!match || !value)
    return undefined
  const property = match[1] === 'col' ? 'grid-column' : 'grid-row'
  let part = match[2]
  if (part === undefined && !parsed.arbitrary && value.startsWith('span-')) {
    part = 'span'
    value = value.slice('span-'.length)
  }

  if (part === 'span') {
    if (value === 'full' || value === 'auto')
      return { [property]: value === 'full' ? '1 / -1' : 'auto' }
    return parsed.arbitrary || isCount(value) ? { [property]: `span ${value} / span ${value}` } : undefined
  }
  // Lines count from either side, and there is no line 0.
  const isLine = parsed.arbitrary || value === 'auto' || isCount(value.replace(/^-/, ''))
  return isLine ? { [part === undefined ? property : `${property}-${part}`]: value } : undefined
}

const GRID_AUTO_FLOW_FLOWS: Record<string, string> = table({
  'row': 'row',
  'col': 'column',
  'dense': 'dense',
  'row-dense': 'row dense',
  'col-dense': 'column dense',
})

export const gridAutoFlowRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'grid-flow' && parsed.value) {
    return GRID_AUTO_FLOW_FLOWS[parsed.value] ? { 'grid-auto-flow': GRID_AUTO_FLOW_FLOWS[parsed.value] } : undefined
  }
  return undefined
}

const GRID_AUTO_COLUMNS_VALUES: Record<string, string> = table({
  auto: 'auto',
  min: 'min-content',
  max: 'max-content',
  fr: 'minmax(0, 1fr)',
})

export const gridAutoColumnsRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'auto-cols' && parsed.value) {
    if (parsed.arbitrary)
      return { 'grid-auto-columns': parsed.value } as Record<string, string>
    return GRID_AUTO_COLUMNS_VALUES[parsed.value] ? { 'grid-auto-columns': GRID_AUTO_COLUMNS_VALUES[parsed.value] } : undefined
  }
}

const GRID_AUTO_ROWS_VALUES: Record<string, string> = table({
  auto: 'auto',
  min: 'min-content',
  max: 'max-content',
  fr: 'minmax(0, 1fr)',
})

export const gridAutoRowsRule: UtilityRule = (parsed) => {
  if (parsed.utility === 'auto-rows' && parsed.value) {
    if (parsed.arbitrary)
      return { 'grid-auto-rows': parsed.value } as Record<string, string>
    return GRID_AUTO_ROWS_VALUES[parsed.value] ? { 'grid-auto-rows': GRID_AUTO_ROWS_VALUES[parsed.value] } : undefined
  }
}

export const gapRule: UtilityRule = (parsed, config) => {
  const property = GAP_PROPS[parsed.utility]
  return property ? setAll([property], spacingLength(parsed, config)) : undefined
}

// The grid shorthands take `safe end`, not the flexbox `safe flex-end`.
const PLACE_VALUES: Record<string, string> = table({
  'center': 'center',
  'start': 'start',
  'end': 'end',
  'between': 'space-between',
  'around': 'space-around',
  'evenly': 'space-evenly',
  'stretch': 'stretch',
  'baseline': 'baseline',
  'center-safe': 'safe center',
  'end-safe': 'safe end',
})

/** `place-content-between`, `place-items-center`, `place-self-auto`. */
export const placeRule: UtilityRule = (parsed) => {
  const match = parsed.utility === 'place' ? /^(content|items|self)-(.+)$/.exec(parsed.value ?? '') : null
  if (!match)
    return undefined
  const [, target, name] = match
  return setAll([`place-${target}`], target === 'self' && name === 'auto' ? 'auto' : PLACE_VALUES[name])
}

export const gridRules: UtilityRule[] = [
  gridTemplateRule,
  gridPlacementRule,
  gridAutoFlowRule,
  gridAutoColumnsRule,
  gridAutoRowsRule,
  gapRule,
  placeRule,
]
