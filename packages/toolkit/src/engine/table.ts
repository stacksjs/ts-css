/**
 * A lookup table for names that come from class attributes.
 *
 * A plain object also answers to what it inherits: `VALUES['constructor']` is
 * a function, so `justify-constructor` generated a declaration holding its
 * source code. A table has the entries it was given and nothing else.
 */
export function table<T>(entries: Record<string, NoInfer<T>>): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, entries)
}

/** `map[key]`, unless `key` only names something every object has, like `constructor`. */
export function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined
}
