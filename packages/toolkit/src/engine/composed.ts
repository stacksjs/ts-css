/**
 * Utilities that share one CSS property.
 *
 * `translate-x-4`, `rotate-45` and `scale-110` all write `transform`, so each
 * of them setting it outright left only the last one in effect. Instead every
 * utility sets a variable of its own, and the shared property is put together
 * from all of them.
 *
 * A custom property inherits, and `transform` does not: a rotated card would
 * hand its angle to every scaled button inside it. The variables listed here
 * are therefore registered as not inheriting, through `@property`.
 */

const TRANSFORM_FUNCTIONS = 'var(--tc-translate-z, ) rotate(var(--tc-rotate, 0deg)) var(--tc-rotate-x, ) var(--tc-rotate-y, ) var(--tc-rotate-z, ) skewX(var(--tc-skew-x, 0deg)) skewY(var(--tc-skew-y, 0deg)) scaleX(var(--tc-scale-x, 1)) scaleY(var(--tc-scale-y, 1)) var(--tc-scale-z, )'

/**
 * The composed `transform` value.
 *
 * The 2D functions are always there with an identity fallback, so `transform`
 * on its own still establishes the containing block and stacking context it
 * exists for, and a transition between two states moves each function by
 * itself. The 3D ones hold their whole function and leave nothing behind when
 * unset, because a 3D function makes the browser give the element a layer.
 */
export const TRANSFORM_2D: string = `translate(var(--tc-translate-x, 0), var(--tc-translate-y, 0)) ${TRANSFORM_FUNCTIONS}`
export const TRANSFORM_3D: string = `translate3d(var(--tc-translate-x, 0), var(--tc-translate-y, 0), 0) ${TRANSFORM_FUNCTIONS}`

/** `via-*` brings its own comma, so a gradient without one has just two stops. */
export const GRADIENT_STOPS: string = 'var(--tc-gradient-from, transparent) var(--tc-gradient-from-position, ), var(--tc-gradient-via, ) var(--tc-gradient-to, transparent) var(--tc-gradient-to-position, )'

/** Where the middle stop is; read inside the variable that holds the stop. */
export const GRADIENT_VIA_POSITION = 'var(--tc-gradient-via-position, )'

export const FONT_VARIANT_NUMERIC: string = 'var(--tc-numeric-ordinal, ) var(--tc-numeric-zero, ) var(--tc-numeric-figure, ) var(--tc-numeric-spacing, ) var(--tc-numeric-fraction, )'

export const FONT_VARIANT_LIGATURES: string = 'var(--tc-ligatures-common, ) var(--tc-ligatures-discretionary, ) var(--tc-ligatures-historical, ) var(--tc-ligatures-contextual, )'

export const BORDER_SPACING: string = 'var(--tc-border-spacing-x, 0) var(--tc-border-spacing-y, 0)'

/**
 * Every variable the values above read. `--tc-gradient-stops` is not one of
 * them: it holds the finished stops, and `before:bg-gradient-to-r` takes them
 * from the element it belongs to.
 */
const COMPOSED_VARIABLES: ReadonlySet<string> = new Set(
  [TRANSFORM_2D, GRADIENT_STOPS, GRADIENT_VIA_POSITION, FONT_VARIANT_NUMERIC, FONT_VARIANT_LIGATURES, BORDER_SPACING]
    .flatMap(value => value.match(/--tc-[a-z-]+/g) ?? []),
)

/** Add the variables among `properties` that must not inherit to `found`. */
export function collectComposedVariables(properties: Record<string, string>, found: Set<string>): void {
  for (const property in properties) {
    if (COMPOSED_VARIABLES.has(property))
      found.add(property)
  }
}

/** The `@property` rules that keep `variables` on the element that sets them. */
export function composedVariablesToCSS(variables: Iterable<string>, minify = false): string {
  return Array.from(variables, name => minify
    ? `@property ${name}{syntax:"*";inherits:false}`
    : `@property ${name} {\n  syntax: "*";\n  inherits: false;\n}`).join(minify ? '' : '\n\n')
}
