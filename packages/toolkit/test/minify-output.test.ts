import { describe, expect, it } from 'bun:test'
import { minify } from '../src/optimize'
import { generate, parse } from '../src/parse'

function check(cases: Record<string, string>): void {
  for (const [source, expected] of Object.entries(cases)) {
    it(JSON.stringify(source), () => {
      const { css } = minify(source)
      expect(css).toBe(expected)
      expect(minify(css).css).toBe(expected)
    })
  }
}

describe('values keep their meaning', () => {
  check({
    // A unitless zero is a number, and no length, where something is calculated.
    'a{width:calc(0px + 10%)}': 'a{width:calc(0px + 10%)}',
    'a{width:max(0px,var(--x,0px))}': 'a{width:max(0px,var(--x,0px))}',
    'a{padding:env(safe-area-inset-top, 0px)}': 'a{padding:env(safe-area-inset-top,0px)}',
    'a{flex:0px}': 'a{flex:0px}',
    '@property --x{syntax:"<length>";inherits:false;initial-value:0px}': '@property --x{syntax:"<length>";inherits:false;initial-value:0px}',
    'a{margin:0px 0.50em -0.5px +1px;transition:0s;rotate:0deg}': 'a{margin:0 .5em -.5px 1px;transition:0s;rotate:0deg}',
    'a{b:1e3px 1.0e-3 .0 00.5 -0px -0.0}': 'a{b:1e3px 1e-3 0 .5 0 0}',
    'a{width:calc(1px + +2px)}': 'a{width:calc(1px + +2px)}',
    'a{x:U+26}': 'a{x:U+26}',
    // Nothing runs together.
    'a{b:0px/**/.5px 1/**/--x c/**/d}': 'a{b:0 .5px 1 --x c d}',
    'a{grid-area:1/2/3/4}': 'a{grid-area:1/2/3/4}',
    'a{aspect-ratio:16.0 / 9}': 'a{aspect-ratio:16/9}',
    'a{width:--Double(2px)}': 'a{width:--Double(2px)}',
    // Colors.
    'a{color:rgb(255, 0, 0);fill:rgb(1 2 3 / 50%);background:white var(--white)}': 'a{color:red;fill:rgb(1 2 3/50%);background:#fff var(--white)}',
    'a{color:rgb(50%,50%,50%);fill:#ff0000ff;b:#AABBCC}': 'a{color:gray;fill:red;b:#ABC}',
    'a{color:rgb(1,2%,3);fill:attr(white)}': 'a{color:rgb(1,2%,3);fill:attr(white)}',
    // Strings and URLs.
    'a{content:"\\e900"}': 'a{content:"\\e900"}',
    'a{content:\'"\'}': 'a{content:\'"\'}',
    'a{b:url(a\\)b.png) url("a b.png") url(\'c-d.png\')}': 'a{b:url("a)b.png") url("a b.png") url(c-d.png)}',
    'a{font-family:\\31 a;width:1px\\9}': 'a{font-family:\\31 a;width:1px\\9}',
    // Custom properties.
    'a{--x: 0px  1px/* c */;--y:;--z:{a:b};--w:a/**/b}': 'a{--x:0px 1px;--y: ;--z:{a:b};--w:a/**/b}',
  })
})

describe('declarations that something may still use', () => {
  check({
    'a{height:100vh;height:100dvh;top:1px;top:2px}': 'a{height:100vh;height:100dvh;top:2px}',
    'a{display:-webkit-box;display:flex}': 'a{display:-webkit-box;display:flex}',
    'a{color:red;color:color-mix(in srgb,red,blue)}': 'a{color:red;color:color-mix(in srgb,red,blue)}',
    'a{color:oklch(0 0 0);color:red}': 'a{color:red}',
    'a{color:x;color:y;color:x}': 'a{color:y;color:x}',
    'a{color:red!important;color:blue}': 'a{color:red!important}',
    'a{color:oklch(0 0 0)!important;color:blue!important}': 'a{color:blue!important}',
    'a{--X:1;--x:2;Color:red;color:blue}': 'a{--X:1;--x:2;color:blue}',
    'a{*zoom:1;zoom:2}': 'a{*zoom:1;zoom:2}',
    'a{b:c;/*! x */d:e}': 'a{b:c;/*! x */d:e}',
  })
})

describe('selectors and conditions keep their meaning', () => {
  check({
    'li:nth-child( 2n + 1 ) , a :hover , svg|a , [ data-x = \'y\' i ]{a:b}': 'li:nth-child(2n + 1),a :hover,svg|a,[data-x="y" i]{a:b}',
    'a:nth-child(2n+1 of .b , .c){d:e}': 'a:nth-child(2n+1 of .b,.c){d:e}',
    '*|*,|a,[svg|href],[*|x="1"]{b:c}': '*|*,|a,[svg|href],[*|x="1"]{b:c}',
    '.a/**/.b{c:d}': '.a.b{c:d}',
    // No selector, so browsers ignore the rule. It must stay that way.
    'a/**/b{c:d}': 'a/**/b{c:d}',
    'a, {b:c}': 'a,{b:c}',
    'a > {b:c}': 'a >{b:c}',
    '?!{a:b}': '?!{a:b}',
    '}a{b:c}': '}a{b:c}',
    '#ffffff{a:b}': '#ffffff{a:b}',
    '@scope (.a :hover) to (#aabbcc){c{d:e}}': '@scope (.a :hover) to (#aabbcc){c{d:e}}',
    '@supports (height: 0dvh) and (color: rgb(0 0 0)){a{b:c}}': '@supports (height:0dvh) and (color:rgb(0 0 0)){a{b:c}}',
    '@supports selector(a :hover){a{b:c}}': '@supports selector(a :hover){a{b:c}}',
    '@media (min-width: 10px) and (width >= 2em){a{b:c}}': '@media (min-width:10px) and (width>=2em){a{b:c}}',
    '@container style(--x: 0px){a{b:c}}': '@container style(--x:0px){a{b:c}}',
    '.x { } @layer a { } @media print{.x{}} @keyframes k{}': '@layer a{}@keyframes k{}',
  })
})

describe('broken input is read as in a browser', () => {
  check({
    'a{b:c\\\n}d{e:f}': 'a{b:c \\\n}d{e:f}',
    'a{content:\'x\n;b:c}d{e:f}': 'a{content:\'x\n;b:c}d{e:f}',
    'a{content:\'x': 'a{content:"x"}',
    'a{b:url(x': 'a{b:url(x)}',
    'a{--x:(1px': 'a{--x:(1px)}',
    '\uFEFFa{b:c}': 'a{b:c}',
    'a{@apply b} c{d:e}': 'a{@apply b;}c{d:e}',
    'a{b:c)d;e:f}': 'a{b:c)d;e:f}',
    'a{b:c}}; d{e:f}': 'a{b:c}}; d{e:f}',
    'a{}': '',
    'color:red': '',
  })

  it('ends, whatever is between two rules', () => {
    for (const junk of ['};', ';', '}', ')', ']', '};;}', '@', '\\'])
      expect(minify(`a{b:c}${junk}`).css).toBe('a{b:c}')
  })
})

describe('parse and generate', () => {
  it('keeps what a value says when a consumer changes a string', () => {
    const ast = parse('a{content:"\\e900"}') as any
    const string = ast.children.first.block.children.first.value.children.first
    expect(string.value).toBe('\uE900')
    string.value = 'x'
    expect(generate(ast)).toBe('a{content:"x"}')
  })

  it('has positions inside :is()', () => {
    const ast = parse('a:is(.b, .c){}', { positions: true }) as any
    const pseudo = ast.children.first.prelude.children.first.children.last
    expect(pseudo.children.first.children.last.loc.start.offset).toBe(9)
  })
})
