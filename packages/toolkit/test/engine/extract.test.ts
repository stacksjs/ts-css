import { describe, expect, it } from 'bun:test'
import { extractAttributifyClasses } from '../../src/engine/attributify'
import { extractClasses } from '../../src/engine/extract'
import { expandBracketSyntax } from '../../src/engine/groups'

const found = (source: string, options = {}): string[] => [...extractClasses(source, options)]

describe('classes in templates', () => {
  it.each([
    // HTML
    ['<p class=flex>', 'flex'],
    ['<p CLASS="flex">', 'flex'],
    ['<p class = "flex">', 'flex'],
    ['<p class="content-[\'x\']">', 'content-[\'x\']'],
    ['<p class="bg-[url(\'/a_b.png\')]">', 'bg-[url(\'/a_b.png\')]'],
    ['<p class="w-(--a,var(--b)) text-(length:--a,calc(var(--b)*2))/[1] w-(--a,(1px) w-(1px)">', 'w-(--a,var(--b)) text-(length:--a,calc(var(--b)*2))/[1]'],
    ['<p class="[&_[data-x]]:flex bg-(--x)/50 not-@md:flex">', '[&_[data-x]]:flex bg-(--x)/50 not-@md:flex'],
    ['<p class="[&amp;>p]:m-1">', '[&>p]:m-1'],
    // Svelte, Astro
    ['<p class="{on ? \'flex\' : \'grid\'} p-1">', 'flex grid p-1'],
    ['<p class="{on ? "flex" : "grid"} p-1">', 'flex grid p-1'],
    ['<p class:flex={on}>', 'flex'],
    ['<p class:hover:w-[calc(1px+2px)]={on}>', 'hover:w-[calc(1px+2px)]'],
    ['<p class:list={["flex", { grid: on }]}>', 'flex grid'],
    // Vue, Alpine
    ['<p :class="{ flex: on, \'p-1 m-1\': off }">', 'flex p-1 m-1'],
    ['<p v-bind:class="{ flex: on }">', 'flex'],
    ['<p x-bind:class="on && \'flex\'">', 'flex'],
    ['<p :class="`flex ${on ? \'grid\' : \'block\'}`">', 'flex grid block'],
    // Angular
    ['<p [class.flex]="on">', 'flex'],
    ['<p [class.w-[1px]]="on">', 'w-[1px]'],
    ['<p [ngClass]="{ flex: on }">', 'flex'],
    ['<p [class]="on ? \'flex\' : \'\'">', 'flex'],
    // JSX, Solid, Lit
    ['<p className={`flex ${on ? `grid` : ``} p-1`}>', 'flex grid p-1'],
    ['<p className={"flex " + rest}>', 'flex'],
    ['<p classList={{ flex: on() }}>', 'flex'],
    ['<Field inputClassName="flex" classNames={{ root: "grid" }} />', 'flex grid'],
    ['html`<p class=${classMap({ flex: on })}>`', 'flex'],
    // PHP, Ruby, Python, Go
    ['<p class="flex <?= $on ? "grid" : "" ?> p-1">', 'flex grid p-1'],
    ['<p class="flex {% if on %}grid{% endif %}">', 'flex grid'],
    ['<p class="flex {{ $rest }} p-1">', 'flex p-1'],
    ['<p @class(["flex", "grid" => $on])>', 'flex grid'],
    ['link_to "x", y, class: "flex"', 'flex'],
    ['link_to "x", y, :class => "flex"', 'flex'],
    // Markup in strings
    ['"<p class=\\"flex p-1\\">"', 'flex p-1'],
    ['{"class": "flex"}', 'flex'],
  ])('%s', (source, expected) => {
    expect(found(source).sort()).toEqual(expected.split(' ').sort())
  })
})

describe('classes in code', () => {
  it.each([
    ['cn("flex", on && "grid", { block: on })', 'flex grid block'],
    ['cva("flex", { variants: { size: { sm: "grid" } } })', 'flex grid'],
    ['tw`flex grid`', 'flex grid'],
    ['tw.div`flex`', 'flex'],
    ['tw(Button)`flex`', 'flex'],
    ['cn(\n  "flex", // don\'t remove\n  "grid"\n)', 'flex grid'],
    ['cn(kind === "block" && "flex")', 'flex'],
    ['el.classList.add("flex", "grid")', 'flex grid'],
    ['el.className = "flex"', 'flex'],
    ['el.className += " flex"', 'flex'],
    ['el.className = on ? "flex" : "grid"; x = "block"', 'flex grid'],
    ['el.setAttribute("class", "flex")', 'flex'],
    ['h("p", { class: "flex" })', 'flex'],
    ['$(el).addClass("flex")', 'flex'],
    ['const a = "p-1\\nm-1"', 'p-1 m-1'],
    ['// it doesn\'t matter\nconst a = "p-1"', 'p-1'],
  ])('%s', (source, expected) => {
    expect(found(source).sort()).toEqual(expected.split(' ').sort())
  })

  it.each([
    ['const a = "block"'],
    ['class Table extends Grid {}'],
    ['const subclass = "flex"'],
    ['if (el.className === "flex") {}'],
    ['<p title="p-1 m-1">'],
    ['clsx'],
    ['class'],
  ])('%s names none', (source) => {
    expect(found(source).filter(name => /^(?:block|table|grid|flex|p-1|m-1)$/i.test(name))).toEqual([])
  })

  it('takes time in proportion to the size of a file', () => {
    // None of these brackets and quotes ever closes, so every one of them
    // could be looked for to the end.
    for (const hostile of ['class={[(', 'cn(\'', 'class="{', 'class="<%', '`${{', 'class:a[', 'class=\\"', '<a tc-b="', '"/*', 'cn(/* ', 'class={ /* ', 'cn(\'\\', 'className = \'\\'])
      expect(timed(() => extractClasses(hostile.repeat(40_000), { attributify: { enabled: true } }))).toBeLessThan(4000)
  })
})

function timed(run: () => void): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

describe('grouped classes', () => {
  it.each([
    ['hover:flex[col]', 'hover:flex-col'],
    ['group-focus-within:flex[col]', 'group-focus-within:flex-col'],
    ['!flex[col jc-c]', '!flex-col !justify-center'],
    ['-m[4 -2]', '-m-4 m-2'],
    ['p[4 data-open:8]', 'p-4 data-open:p-8'],
  ])('%s', (group, expected) => {
    expect(found(`<p class="${group}">`, { bracketSyntax: { enabled: true } })).toEqual(expected.split(' '))
  })

  it('knows a variant from a utility before a colon', () => {
    const options = { colonSyntax: true }
    expect(expandBracketSyntax('bg:black', options)).toEqual(['bg-black'])
    expect(expandBracketSyntax('max-md:flex', options)).toEqual(['max-md:flex'])
    expect(expandBracketSyntax('md:bg:black', options)).toEqual(['md:bg-black'])
  })

  it('has no group named like something every object has', () => {
    expect(expandBracketSyntax('constructor[a]')).toEqual(['constructor-a'])
    expect(expandBracketSyntax('flex[constructor]')).toEqual([])
  })
})

describe('utilities as attributes', () => {
  it.each([
    ['<p tc-p="2.5">', 'p-2.5'],
    ['<p tc-p="4 md:8">', 'p-4 md:p-8'],
    ['<p tc-m="-2 !4">', '-m-2 !m-4'],
    ['<p tc-w=full tc-h=\'1/2\'>', 'w-full h-1/2'],
    ['<p tc-bg="red-500/50 (--x) [url(/a.png)]">', 'bg-red-500/50 bg-(--x) bg-[url(/a.png)]'],
    ['<p tc-group-focus-within:p="1">', 'group-focus-within:p-1'],
    ['<p title="a > b" tc-flex/>', 'flex'],
    ['<p\n  tc-flex\n  tc-p="1"\n>', 'flex p-1'],
  ])('%s', (source, expected) => {
    expect([...extractAttributifyClasses(source, { enabled: true })]).toEqual(expected.split(' '))
  })

  it('leaves attributes alone that have another namespace', () => {
    expect([...extractAttributifyClasses('<a xlink:href="x" v-on:p="x" p="1">', { enabled: true, prefix: '' })]).toEqual(['p-1'])
  })
})
