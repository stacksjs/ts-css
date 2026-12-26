import { describe, expect, it } from 'bun:test'
import { defaultConfig } from '../../src/engine/config'
import { CSSGenerator } from '../../src/engine/generator'
import { processStylesheet } from '../../src/engine/stylesheet'

function sheet(classes: string, minify = false): string {
  const gen = new CSSGenerator(defaultConfig)
  gen.generateBatch(classes.split(' '))
  return gen.toCSS(false, minify)
}

/**
 * What `property` comes to on an element carrying every class in `classes`:
 * the rules applied in stylesheet order, then its variables put in, the way a
 * browser does it. Only for classes without variants, which all have the same
 * specificity.
 */
function computed(classes: string, property: string): string {
  const declarations = new Map<string, string>()
  for (const [, body] of sheet(classes).matchAll(/^\.[^{]+\{([^}]*)\}/gm)) {
    for (const [, name, value] of body!.matchAll(/^ {2}([\w-]+): (.*);$/gm))
      declarations.set(name!, value!)
  }
  let value = declarations.get(property) ?? ''
  const innermost = /var\((--[\w-]+)(?:,([^()]*))?\)/
  for (let match = innermost.exec(value); match; match = innermost.exec(value))
    value = value.replace(match[0], () => declarations.get(match![1]!) ?? match![2]!.trim())
  return value.replace(/\s+/g, ' ').replaceAll(' ,', ',').trim()
}

describe('utilities that share a property', () => {
  describe('transform', () => {
    it('combines translate, rotate, skew and scale', () => {
      expect(computed('translate-x-4 translate-y-2 rotate-45 skew-x-6 scale-110', 'transform'))
        .toBe('translate(1rem, 0.5rem) rotate(45deg) skewX(6deg) skewY(0deg) scaleX(1.1) scaleY(1.1)')
    })

    it('comes out the same whatever the order of the classes', () => {
      expect(computed('scale-110 rotate-45 translate-x-4', 'transform'))
        .toBe(computed('translate-x-4 rotate-45 scale-110', 'transform'))
    })

    it('adds 3D functions only when asked for', () => {
      expect(computed('rotate-x-30 translate-x-4 translate-z-2 scale-z-50', 'transform'))
        .toBe('translate(1rem, 0) translateZ(0.5rem) rotate(0deg) rotateX(30deg) skewX(0deg) skewY(0deg) scaleX(1) scaleY(1) scaleZ(0.5)')
      expect(computed('translate-x-4', 'transform')).not.toMatch(/Z\(|rotateX|rotateY|3d/)
    })

    it('lets one axis override scale on both', () => {
      for (const classes of ['scale-110 scale-x-50', 'scale-x-50 scale-110'])
        expect(computed(classes, 'transform')).toContain('scaleX(0.5) scaleY(1.1)')
      expect(computed('-scale-x-100 scale-110', 'transform')).toContain('scaleX(-1) scaleY(1.1)')
    })

    it('splits an arbitrary scale into its axes', () => {
      expect(computed('scale-[1.5,2]', 'transform')).toContain('scaleX(1.5) scaleY(2)')
      expect(computed('scale-[min(1,2)]', 'transform')).toContain('scaleX(min(1, 2)) scaleY(min(1, 2))')
    })

    it('still applies the variables an author sets', () => {
      expect(computed('transform [--tc-rotate:45deg]', 'transform')).toContain('rotate(45deg)')
    })
  })

  describe('gradient', () => {
    it('keeps the via color whatever the order of the classes', () => {
      for (const classes of ['from-black via-[red] to-white', 'to-white via-[red] from-black', 'via-[red] to-white from-black'])
        expect(computed(classes, '--tc-gradient-stops')).toBe(computed('from-black via-[red] to-white', '--tc-gradient-stops'))
      expect(computed('from-[blue] via-[red] to-[lime]', '--tc-gradient-stops')).toBe('blue, red, lime')
    })

    it('has two stops without a via color, and fades where one is missing', () => {
      expect(computed('from-[blue] to-[lime]', '--tc-gradient-stops')).toBe('blue, lime')
      expect(computed('from-[blue]', '--tc-gradient-stops')).toBe('blue, transparent')
      expect(computed('via-[red]', '--tc-gradient-stops')).toBe('transparent, red, transparent')
    })

    it('leaves the other colors alone under a variant', () => {
      const [, body] = /\.hover\\:from-black:hover \{([^}]*)\}/.exec(sheet('hover:from-black to-white'))!
      expect(body).not.toContain('--tc-gradient-to:')
    })
  })

  describe('font variants', () => {
    it('combines kinds of figures', () => {
      expect(computed('tabular-nums slashed-zero ordinal', 'font-variant-numeric')).toBe('ordinal slashed-zero tabular-nums')
    })

    it('replaces a figure with one of the same kind', () => {
      expect(computed('lining-nums tabular-nums oldstyle-nums', 'font-variant-numeric')).toBe('oldstyle-nums tabular-nums')
    })

    it('combines ligatures', () => {
      expect(computed('no-contextual common-ligatures', 'font-variant-ligatures')).toBe('common-ligatures no-contextual')
    })

    it('still turns them all off', () => {
      expect(computed('normal-nums', 'font-variant-numeric')).toBe('normal')
      expect(computed('ligatures-none', 'font-variant-ligatures')).toBe('none')
    })
  })

  describe('border spacing', () => {
    it('combines the two axes', () => {
      expect(computed('border-spacing-x-2 border-spacing-y-4', 'border-spacing')).toBe('0.5rem 1rem')
    })

    it('lets one axis override both', () => {
      for (const classes of ['border-spacing-1 border-spacing-x-2', 'border-spacing-x-2 border-spacing-1'])
        expect(computed(classes, 'border-spacing')).toBe('0.5rem 0.25rem')
    })
  })

  describe('variables stay on their element', () => {
    it('registers the variables in use, once each', () => {
      const css = sheet('rotate-45 rotate-90 hover:rotate-12')
      expect(css.match(/@property/g)).toHaveLength(1)
      expect(css).toContain('@property --tc-rotate {\n  syntax: "*";\n  inherits: false;\n}')
    })

    it('registers nothing for a page that uses none', () => {
      expect(sheet('flex transform [--tc-rotate:45deg]')).not.toContain('@property')
    })

    it('minifies', () => {
      expect(sheet('rotate-45', true)).toEndWith('@property --tc-rotate{syntax:"*";inherits:false}')
    })

    it('forgets them on reset', () => {
      const gen = new CSSGenerator(defaultConfig)
      gen.generate('rotate-45')
      gen.reset()
      gen.generate('flex')
      expect(gen.toCSS(false)).not.toContain('@property')
    })

    it('registers them for @apply as well', () => {
      const { css } = processStylesheet('.card { @apply rotate-45 hover:scale-110; }', new CSSGenerator(defaultConfig), defaultConfig.theme)
      for (const name of ['rotate', 'scale-x', 'scale-y'])
        expect(css).toContain(`@property --tc-${name} {`)
    })
  })
})
