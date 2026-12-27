import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'

/** The minified CSS for one class, written as `.x`. */
function output(className: string): string {
  const generator = new CSSGenerator(defaultConfig)
  generator.generate(className)
  return generator.toCSS(false, true).replaceAll(`.${generator.escapeSelector(className)}`, '.x')
}

describe('a gradient mask in brackets', () => {
  it.each([
    ['mask-linear-[45deg]', '--tc-mask-linear-position:45deg}'],
    ['-mask-linear-[45deg]', '--tc-mask-linear-position:-45deg}'],
    ['mask-conic-(--x)', '--tc-mask-conic-position:var(--x)}'],
    ['mask-l-from-[3px]', '--tc-mask-left-from-position:3px}'],
    ['mask-y-to-(--x)', '--tc-mask-bottom-to-position:var(--x)}'],
    ['mask-conic-from-[red]', '--tc-mask-conic-from-color:red}'],
    ['mask-linear-to-(color:--x)', '--tc-mask-linear-to-color:var(--x)}'],
    ['mask-radial-from-[30%]', '--tc-mask-radial-from-position:30%}'],
    ['mask-radial-at-[50%_50%]', '.x{--tc-mask-radial-position:50% 50%}'],
  ])('%s', (className, expected) => {
    expect(output(className)).toEndWith(expected)
  })
})

describe('a shadow with its color replaced', () => {
  it.each([
    ['shadow-[0_1px_2px_red]', '0 1px 2px var(--tc-shadow-color)'],
    ['shadow-[0_1px_2px_var(--c)]', '0 1px 2px var(--tc-shadow-color)'],
    ['shadow-[var(--x)_1px_2px_#000]', 'var(--x) 1px 2px var(--tc-shadow-color)'],
    ['shadow-[0_1px_2px]', '0 1px 2px var(--tc-shadow-color)'],
    ['shadow-[inset_0_1px_red,0_0_#000]', 'inset 0 1px var(--tc-shadow-color),0 0 var(--tc-shadow-color)'],
    ['shadow-[0_0_0_3px_color-mix(in_srgb,var(--c)_16%,transparent)]', '0 0 0 3px var(--tc-shadow-color)'],
  ])('%s', (className, expected) => {
    expect(output(className)).toContain(`--tc-shadow-colored:${expected};`)
  })
})

describe('what a class generates', () => {
  it.each([
    // Logical sides.
    ['mbs-4', '.x{margin-block-start:1rem}'],
    ['-mbe-2', '.x{margin-block-end:-0.5rem}'],
    ['pbs-4', '.x{padding-block-start:1rem}'],
    ['inset-s-4', '.x{inset-inline-start:1rem}'],
    ['-inset-e-1/2', '.x{inset-inline-end:-50%}'],
    ['scroll-ms-4', '.x{scroll-margin-inline-start:1rem}'],
    ['scroll-pbe-2', '.x{scroll-padding-block-end:0.5rem}'],
    ['border-bs', '.x{border-block-start-width:1px}'],
    ['border-be-red-500', '.x{border-block-end-color:oklch(63.7% 0.237 25.331)}'],
    ['rounded-ss-lg', '.x{border-start-start-radius:0.5rem}'],
    ['inline-4', '.x{inline-size:1rem}'],
    ['max-block-full', '.x{max-block-size:100%}'],
    // Sizes.
    ['w-(--w)', '.x{width:var(--w)}'],
    ['w-[--w]', '.x{width:var(--w)}'],
    ['h-lh', '.x{height:1lh}'],
    ['min-h-lvh', '.x{min-height:100lvh}'],
    ['max-w-screen-md', '.x{max-width:768px}'],
    ['basis-xs', '.x{flex-basis:20rem}'],
    ['flex-1/2', '.x{flex:50%}'],
    ['flex-2', '.x{flex:2}'],
    ['size-1/3', '.x{width:33.333333%;height:33.333333%}'],
    // A bracketed value says what it is.
    ['border-[3px]', '.x{border-width:3px}'],
    ['border-[red]', '.x{border-color:red}'],
    ['border-3', '.x{border-width:3px}'],
    ['border-t-[red]', '.x{border-top-color:red}'],
    ['text-[teal]', '.x{color:teal}'],
    ['text-[larger]', '.x{font-size:larger}'],
    ['text-[length:var(--x)]', '.x{font-size:var(--x)}'],
    ['bg-[50%]', '.x{background-position:50%}'],
    ['bg-[length:auto_100px]', '.x{background-size:auto 100px}'],
    ['outline-[3px]', '.x{outline-width:3px}'],
    ['decoration-[red]', '.x{text-decoration-color:red}'],
    ['stroke-[1.5]', '.x{stroke-width:1.5}'],
    ['stroke-[url(#a)]', '.x{stroke:url(#a)}'],
    ['fill-[url(#a)_red]', '.x{fill:url(#a) red}'],
    ['fill-[context-stroke]', '.x{fill:context-stroke}'],
    ['rounded-t-[50%/10px]', '.x{border-top-left-radius:50% 10px;border-top-right-radius:50% 10px}'],
    // Gradients.
    ['bg-linear-[0.25turn]', '.x{background-image:linear-gradient(0.25turn, var(--tc-gradient-stops))}'],
    ['bg-linear-[25deg,red,blue]', '.x{background-image:linear-gradient(25deg,red,blue)}'],
    ['bg-radial-[at_50%_75%]', '.x{background-image:radial-gradient(at 50% 75%, var(--tc-gradient-stops))}'],
    ['bg-conic-[from_45deg]', '.x{background-image:conic-gradient(from 45deg, var(--tc-gradient-stops))}'],
    ['bg-conic-(--x)', '.x{background-image:conic-gradient(var(--x), var(--tc-gradient-stops))}'],
    ['bg-[center_10px]', '.x{background-position:center 10px}'],
    // A variable with something to fall back on.
    ['w-(--a,1px)', '.x{width:var(--a,1px)}'],
    ['text-(length:--a,var(--b_c))', '.x{font-size:var(--a,var(--b_c))}'],
    ['-mt-(--a,1px_+_2px)', '.x{margin-top:calc(var(--a,1px + 2px) * -1)}'],
    // Opacity.
    ['bg-[#fff]/50', '.x{background-color:rgb(255 255 255 / 0.5)}'],
    ['bg-red-500/2.5', '.x{background-color:oklch(63.7% 0.237 25.331 / 0.025)}'],
    ['bg-red-500/[50%]', '.x{background-color:oklch(63.7% 0.237 25.331 / 0.5)}'],
    ['bg-black/(--dim)', '.x{background-color:color-mix(in srgb, #000 var(--dim), transparent)}'],
    ['bg-current/50', '.x{background-color:color-mix(in srgb, currentColor 50%, transparent)}'],
    ['bg-[rgb(1_2_3/0.9)]/50', '.x{background-color:rgb(1 2 3 / 0.5)}'],
    ['bg-[var(--c)]/50', '.x{background-color:color-mix(in srgb, var(--c) 50%, transparent)}'],
    ['border-t-current/50', '.x{border-top-color:color-mix(in srgb, currentColor 50%, transparent)}'],
    ['placeholder-[#fff]/50', '.x::placeholder{color:rgb(255 255 255 / 0.5)}'],
    // Signs.
    ['-mt-(--x)', '.x{margin-top:calc(var(--x) * -1)}'],
    ['-mt-[-3px]', '.x{margin-top:3px}'],
    ['-col-start-[-1]', '.x{grid-column-start:1}'],
    ['-underline-offset-2', '.x{text-underline-offset:-2px}'],
    // Whole properties.
    ['[animation:pulse_1s_infinite]', '.x{animation:pulse 1s infinite}@keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}'],
    ['[--Brand_2:1px]', '.x{--Brand_2:1px}'],
    ['w-[var(--a_b)]', '.x{width:var(--a_b)}'],
    ['w-[url(/a_b.png)]', '.x{width:url(/a_b.png)}'],
    ['content-[\'a\\_b\']', '.x{content:\'a_b\'}'],
    ['w-[theme(spacing.4)]', '.x{width:1rem}'],
    ['w-[calc(100%-theme(spacing.4))]', '.x{width:calc(100% - 1rem)}'],
    ['w-[theme(spacing.nope,3px)]', '.x{width:3px}'],
    // Alignment.
    ['justify-stretch', '.x{justify-content:stretch}'],
    ['justify-center-safe', '.x{justify-content:safe center}'],
    ['items-baseline-last', '.x{align-items:last baseline}'],
    ['justify-self-end-safe', '.x{justify-self:safe end}'],
    ['place-self-auto', '.x{place-self:auto}'],
    ['@container-size/card', '.x{container-type:size;container-name:card}'],
    ['@container-normal', '.x{container-type:normal}'],
    ['scrollbar-gutter-stable', '.x{scrollbar-gutter:stable}'],
  ])('%s', (className, expected) => {
    expect(output(className)).toBe(expected)
  })

  // A class that is only half understood has to generate nothing: without its
  // condition a rule always applies, and an invalid value drops others with it.
  it.each([
    'min-w-none',
    'translate-z-1/2',
    'bg-red-500/101',
    'bg-red-500/abc',
    '-w-[3px]',
    '-p-[3px]',
    '-m-auto',
    '-top-[10px]/[2]',
    'border-[3px]/50',
    'bg-[3px]/50',
    'bg-[center]/50',
    'w-[a;b]',
    'w-[}]',
    'w-[(]',
    'w-[theme(spacing.nope)]',
    'rounded-constructor',
    'font-constructor',
    'shadow-constructor',
    'text-constructor',
    'p-constructor',
    'bg-constructor',
    'break-after-all',
    'p--4',
    '!!p-4',
    'w-(--a,{x})',
    'flex-col-[3px]',
    'flex-wrap-(--x)',
    'font-[3px]',
    'mask-linear-at-[3px]',
    'mask-l-[3px]',
    'mask-l-from-black-[3px]',
    '-mask-l-from-4',
    'bg-[#ffff1]',
    'text-[#12345]',
    'text-[color:#12]',
    'shadow-[#12]',
    'border-t-[#ggg]',
    'font-[...]',
    'w-[...]',
    'w-[length:...]',
    'font-[number:...]',
    '-flex',
    '-border',
    '-bg-gradient-to-b',
    'fixed-recipient',
    'collapse-1',
    'w-[{{ size }}px]',
    'bg-[${color}]',
  ])('%s means nothing', (className) => {
    expect(output(className)).toBe('')
  })
})
