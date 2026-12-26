import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'

/** The minified CSS for one class, written as `.x`. */
function output(className: string): string {
  const generator = new CSSGenerator(defaultConfig)
  generator.generate(className)
  return generator.toCSS(false, true).replaceAll(`.${generator.escapeSelector(className)}`, '.x')
}

describe('what a variant adds', () => {
  it.each([
    ['[@supports(display:grid)]:flex', '@supports (display:grid){.x{display:flex}}'],
    ['[@container(width>1px)]:flex', '@container (width>1px){.x{display:flex}}'],
    ['[@media(hover)]:flex', '@media (hover){.x{display:flex}}'],
    ['has-checked:flex', '.x:has(:checked){display:flex}'],
    ['has-[>img_+_p]:flex', '.x:has(>img + p){display:flex}'],
    ['has-data-open:flex', '.x:has([data-open]){display:flex}'],
    ['group/x:flex', '.group\\/x .x{display:flex}'],
    ['group-hover/a.b:flex', '.group\\/a\\.b:hover .x{display:flex}'],
    ['group-not-hover:flex', '.group:not(:hover) .x{display:flex}'],
    ['peer-not-checked/n:flex', '.peer\\/n:not(:checked) ~ .x{display:flex}'],
    // A condition a pseudo-element cannot take is about its element.
    ['before:hover:flex', '.x:hover::before{display:flex}'],
    ['rtl:before:flex', '.x:is([dir="rtl"], [dir="rtl"] *)::before{display:flex}'],
    ['file:hover:flex', '.x::file-selector-button:hover{display:flex}'],
    ['before:marker:flex', '.x::before::marker{display:flex}'],
    ['before:[&:hover]:flex', '.x:hover::before{display:flex}'],
    ['[&::-webkit-scrollbar-thumb]:hover:flex', '.x::-webkit-scrollbar-thumb:hover{display:flex}'],
    // Each selector of a list takes the variants around it.
    ['[&_p,&_a]:hover:flex', '.x p:hover, .x a:hover{display:flex}'],
    ['[.a_&,.b_&]:group-hover:flex', '.group:hover .a .x, .group:hover .b .x{display:flex}'],
    // Several conditions on other elements all hold, whichever is inside the other.
    ['group-hover:group-focus:flex', '.group:hover .x:is(.group:focus *){display:flex}'],
    ['peer-checked:peer-focus:flex', '.peer:checked ~ .x:is(.peer:focus ~ *){display:flex}'],
    ['in-[.a]:in-focus:flex', ':where(:is(.a)) .x:is(:where(:focus) *){display:flex}'],
    ['supports-grid:flex', '@supports (grid: var(--tc)){.x{display:flex}}'],
    ['supports-[display:grid]:flex', '@supports (display: grid){.x{display:flex}}'],
    ['supports-[selector(:has(a))]:flex', '@supports (selector(:has(a))){.x{display:flex}}'],
    ['not-supports-[gap:1px]:flex', '@supports not (gap: 1px){.x{display:flex}}'],
    // Queries that cannot be joined with "and" are nested.
    ['md:print:flex', '@media print and (min-width: 768px){.x{display:flex}}'],
    ['not-md:print:flex', '@media print{@media not (min-width: 768px){.x{display:flex}}}'],
    ['not-print:not-md:flex', '@media not print{@media not (min-width: 768px){.x{display:flex}}}'],
    ['[@media_print,_screen]:md:flex', '@media (min-width: 768px){@media print, screen{.x{display:flex}}}'],
    ['not-[@media_print]:flex', '@media not print{.x{display:flex}}'],
    ['not-[@media(hover)_and_(color)]:flex', '@media not ((hover) and (color)){.x{display:flex}}'],
    ['not-max-md:flex', '@media not (max-width: 767.98px){.x{display:flex}}'],
    ['not-min-[600px]:flex', '@media not (min-width: 600px){.x{display:flex}}'],
    ['not-@md/main:flex', '@container main not (width >= 28rem){.x{display:flex}}'],
    ['@max-md/side:flex', '@container side (width < 28rem){.x{display:flex}}'],
    ['data-[state=open_i]:flex', '.x[data-state="open" i]{display:flex}'],
    ['data-[a=\'b_c\']:flex', '.x[data-a=\'b c\']{display:flex}'],
  ])('%s', (className, expected) => {
    expect(output(className)).toBe(expected)
  })

  // A class that is only half understood has to generate nothing: without its
  // condition a rule always applies, and an invalid value drops others with it.
  it.each([
    '[@media]:flex',
    '[foo]:flex',
    '[&_{]:flex',
    '[&amp;>p]:m-2',
    'has-foo:flex',
    'has-[@media]:flex',
    'data-:flex',
    'aria-:flex',
    'group/:flex',
    'peer-/x:flex',
    'constructor:flex',
    'toString:flex',
    'not-bogus:flex',
    'min-[red]:flex',
    'before:*:flex',
    'before:after:flex',
    'before:[&_p]:flex',
    'before:space-x-2',
    'before:placeholder-red-500',
  ])('%s means nothing', (className) => {
    expect(output(className)).toBe('')
  })
})
