/**
 * Drop rules without declarations, and conditions around nothing. An empty
 * layer or animation still means something: it sets an order, or replaces
 * another of its name.
 */

import type { CssNode } from '../../parse'
import { walk } from '../../parse'

const CONDITIONS: ReadonlySet<string> = new Set(['media', 'supports', 'container'])

export function removeEmptyRules(ast: CssNode): void {
  walk(ast, {
    leave(node, item, list) {
      if (!item || !list)
        return
      // What no block follows is no rule.
      const isStray = node.type === 'Raw' && !this.rule && !this.atrule && !this.declaration
      const isEmpty = node.type === 'Rule'
        ? !isKeyframe(this.atrule?.name) && node.block.children.isEmpty
        : node.type === 'Atrule' && CONDITIONS.has(node.name) && node.block?.children.isEmpty
      if (isStray || isEmpty)
        list.remove(item)
    },
  })
}

function isKeyframe(atrule: string | undefined): boolean {
  return atrule !== undefined && atrule.endsWith('keyframes')
}
