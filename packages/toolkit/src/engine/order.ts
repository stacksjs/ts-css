import type { ParsedClass } from './types'

/**
 * Where a rule goes in the stylesheet. Classes on one element tie on
 * specificity, so whichever comes last wins, and that must not depend on the
 * order the classes were found in.
 */

/**
 * What other utilities adjust. An icon's `1em` is there so that a bare
 * `i-lucide-check` has a size at all, not to outrank the `w-5` beside it; and
 * a skip link's `focus:not-sr-only focus:fixed` has to come out fixed.
 */
const FOUNDATIONS = [
  'container', 'form', 'outline-hidden', 'sr-only', 'not-sr-only',
]

/** Set part of what a shorthand sets: `px-2` beside `p-4`, `leading-7` beside `text-base`. */
const AXES = [
  'mx', 'my', 'px', 'py', 'inset-x', 'inset-y', 'border-x', 'border-y', 'scroll-mx', 'scroll-my',
  'scroll-px', 'scroll-py', 'space-x', 'space-y', 'gap-x', 'gap-y', 'overflow-x', 'overflow-y',
  'leading', 'rounded-t', 'rounded-r', 'rounded-b', 'rounded-l', 'rounded-s', 'rounded-e',
  'translate-x', 'translate-y', 'scale-x', 'scale-y', 'skew-x', 'skew-y', 'border-spacing-x',
  'border-spacing-y', 'w', 'h', 'grow', 'shrink', 'basis', 'flex-grow', 'flex-shrink',
  'col-start', 'col-end', 'row-start', 'row-end', 'items', 'justify', 'justify-self', 'self',
  'duration', 'delay', 'ease', 'animate-duration', 'animate-delay', 'animate-iteration',
  'animate-running', 'animate-paused', 'animate-normal', 'animate-reverse', 'animate-alternate',
  'animate-alternate-reverse', 'animate-fill-none', 'animate-fill-forwards',
  'animate-fill-backwards', 'animate-fill-both', 'animate-ease-linear', 'animate-ease-in',
  'animate-ease-out', 'animate-ease-in-out', 'overscroll-x-auto', 'overscroll-x-contain',
  'overscroll-x-none', 'overscroll-y-auto', 'overscroll-y-contain', 'overscroll-y-none',
  'divide-x-reverse', 'divide-y-reverse',
]

/** Set part of what those set. */
const SIDES = [
  'scroll-ms', 'scroll-me', 'scroll-mbs', 'scroll-mbe', 'scroll-ps', 'scroll-pe', 'scroll-pbs',
  'scroll-pbe', 'inset-s', 'inset-e', 'inset-bs', 'inset-be', 'border-bs', 'border-be', 'pbs',
  'pbe', 'mbs', 'mbe', 'mt', 'mr', 'mb', 'ml', 'ms', 'me', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe',
  'top', 'right', 'bottom', 'left', 'start', 'end', 'border-t', 'border-r', 'border-b',
  'border-l', 'border-s', 'border-e', 'scroll-mt', 'scroll-mr', 'scroll-mb', 'scroll-ml',
  'scroll-pt', 'scroll-pr', 'scroll-pb', 'scroll-pl', 'rounded-tl', 'rounded-tr', 'rounded-bl',
  'rounded-br', 'rounded-ss', 'rounded-se', 'rounded-es', 'rounded-ee', 'space-x-reverse',
  'space-y-reverse',
]

const RANKS = new Map<string, number>([
  ...FOUNDATIONS.map(name => [name, -1] as const),
  ...AXES.map(name => [name, 1] as const),
  ...SIDES.map(name => [name, 2] as const),
])

/** -1 for a foundation, 0 for a shorthand, 1 for an axis and 2 for a side. */
export function utilityRank(parsed: ParsedClass, properties: Record<string, string> = {}): number {
  // `shadow-red-500` changes the shadow that `shadow-lg` sets.
  if (parsed.utility === 'shadow' && '--tc-shadow-color' in properties)
    return 1
  // Going by the name alone, since an icon and what sizes it must not rank
  // differently on a machine that lacks the collection.
  if (/^i-[a-z][a-z0-9]*(?:-[a-z0-9]+)*-./.test(parsed.base))
    return -1
  return (parsed.arbitrary ? undefined : RANKS.get(parsed.base.replace(/^-/, ''))) ?? RANKS.get(parsed.utility) ?? 0
}

/** States that often hold at once, the one that should win last. */
const STATES = ['focus-within', 'hover', 'focus', 'focus-visible', 'active', 'disabled']

export function stateRank(variants: string[]): number {
  let highest = 0
  for (const variant of variants)
    highest = Math.max(highest, STATES.indexOf(variant.replace(/^(?:group|peer)-/, '')) + 1)
  return highest
}

/** Where the rules inside a list of at-rules go. */
export interface AtRuleOrder {
  /** Whether they ask for more than a width. */
  conditional: boolean
  /** 0 for no width, then viewport from and below, then container from and below. */
  kind: number
  width: number
  conditions: number
}

/**
 * Wider breakpoints go after narrower ones, and `max-*` the other way around,
 * so the more specific one wins. Conditions such as `print` go last.
 */
export function atRuleOrder(atRules: string[]): AtRuleOrder {
  const order: AtRuleOrder = { conditional: false, kind: 0, width: 0, conditions: 0 }
  // The first width decides.
  const narrow = (kind: number, width: number): void => {
    if (order.kind !== 0)
      return
    order.kind = kind
    order.width = width
  }
  for (const rule of atRules) {
    const isMedia = rule.startsWith('@media ')
    if (!isMedia && !rule.startsWith('@container ')) {
      order.conditional = true
      order.conditions++
      continue
    }
    let excluded = false
    for (const condition of (isMedia ? rule.slice(7) : rule).split(' and ')) {
      order.conditions++
      if (condition === 'not all') {
        excluded = true
        continue
      }
      const match = /\((min-width:|max-width:|width >=|width <) (\d*\.?\d+)(r?em)?/.exec(condition)
      if (!match) {
        order.conditional = true
        continue
      }
      const width = Number(match[2]) * (match[3] ? 16 : 1)
      const upTo = match[1] === 'max-width:' || match[1] === 'width <'
      const below = upTo || excluded || /(?:^|\s)not \(/.test(condition)
      narrow((isMedia ? 1 : 3) + (below ? 1 : 0), below ? -width : width)
    }
  }
  return order
}

export function compareAtRules(a: AtRuleOrder, b: AtRuleOrder): number {
  return Number(a.conditional) - Number(b.conditional) || a.kind - b.kind || a.width - b.width || a.conditions - b.conditions
}
