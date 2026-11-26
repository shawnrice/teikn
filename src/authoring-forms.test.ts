import { describe, expect, test } from 'bun:test';

import { composite, group, ref, theme, tokens } from './builders.js';
import { Plugin } from './Plugins/Plugin.js';
import { sortPlugins } from './Plugins/Plugin.js';
import { Teikn } from './Teikn.js';
import type { Token } from './Token.js';
import { Dimension } from './TokenTypes/Dimension.js';
import { LinearGradient } from './TokenTypes/Gradient.js';
import { Typography } from './TokenTypes/Typography.js';

const G = Teikn.generators;

const output = ({
  generator,
  input,
  themes = [],
}: {
  generator: InstanceType<typeof Teikn.Generator>;
  input: Token[];
  themes?: ReturnType<typeof theme>[];
}): string =>
  [...new Teikn({ generators: [generator], themes }).generateToStrings(input).values()][0]!;

const dtcg = (input: Token[]): any =>
  JSON.parse(output({ generator: new G.Dtcg({ version: 'test' } as never), input }));

describe('Typography keeps CSS it does not read', () => {
  const base = { fontFamily: 'Inter', fontSize: '1rem' };

  test.each([
    [{ ...base, fontSize: 'clamp(1rem, 2vw, 2rem)' }, 'clamp(1rem, 2vw, 2rem) Inter'],
    [{ ...base, fontSize: 'large', lineHeight: 'normal' }, 'large/normal Inter'],
    [{ ...base, lineHeight: '24px' }, '1rem/24px Inter'],
    [{ ...base, lineHeight: '150%' }, '1rem/150% Inter'],
    [{ ...base, fontWeight: 'var(--w)' }, 'var(--w) 1rem Inter'],
  ])('%j', (input, css) => {
    expect(String(new Typography(input))).toBe(css);
  });

  test('a value that is neither a length, a keyword of the field nor a function is refused', () => {
    expect(() => new Typography({ ...base, fontSize: 'biggish' })).toThrow(
      'Typography fontSize must be a CSS length, got "biggish"',
    );
    expect(() => new Typography({ ...base, fontWeight: 'bolder' })).toThrow('fontWeight');
  });
});

describe('plugin order', () => {
  test('two plugins that run after the base class they share are not a cycle', () => {
    class Base extends Plugin {
      tokenType = /./;
      outputType = /./;
      // oxlint-disable-next-line class-methods-use-this
      transform = (token: Token): Token => token;
    }

    class One extends Base {
      override runAfter = ['Base'];
    }

    class Two extends Base {
      override runAfter = ['Base'];
    }

    const base = new Base();
    const sorted = sortPlugins([new One(), new Two(), base]);

    expect(sorted[0]).toBe(base);
    expect(sorted).toHaveLength(3);
  });
});

describe('builder entry forms', () => {
  test('the unknown-key error points at composite()', () => {
    expect(() => group('dimension', { a: { value: 16, unit: 'px' } } as never)).toThrow(
      'declare it with composite()',
    );
  });

  test('composite() reads { value, usage } around a string value', () => {
    const [token] = composite('border', { a: { value: '1px solid red', usage: 'u' } } as never);

    expect(token).toMatchObject({ value: '1px solid red', usage: 'u' });
  });

  const colors = group('color', { bg: '#fff', brand: '#00f' });

  test('a theme override that carries link or modes is refused', () => {
    expect(() =>
      theme('dark', colors, { brand: ref('color.bg', { link: true }) } as never),
    ).toThrow('carries `link`');
    expect(() =>
      theme('dark', colors, { brand: { value: '#000', modes: { hc: '#111' } } } as never),
    ).toThrow('carries `modes`');
  });

  test('a [value, usage] pair as a mode value is an error, not a value', () => {
    const themes = [theme('dark', colors, { brand: ['#39f', 'desc'] } as never)];

    expect(() => output({ generator: new G.CssVars(), input: colors, themes })).toThrow(
      'A mode takes a value, not a [value, usage] pair',
    );
  });
});

describe('Html', () => {
  const html = (input: Token[]): string =>
    output({ generator: new G.Html({ version: 'test' } as never), input });

  test('a gradient under a color type gets the gradient card', () => {
    const page = html(
      group('color', { brandGradient: new LinearGradient(90, ['red', 'blue']) } as never),
    );

    expect(page).toContain('class="gradient-stop-swatch"');
  });

  test('a mode value in the table row is spelled as authored', () => {
    const page = html(group('color', { a: { value: 'red', modes: { dark: 'navy' } } }));

    expect(page).toContain('<div class="token-mode">dark: <code>navy</code></div>');
  });
});

describe('usage snippets', () => {
  const spacing = group('spacing', { '2xl': '4rem' });

  test('ScssVars names the namespace after the file and the variable in kebab-case', () => {
    expect(new G.ScssVars({ filename: 'vars' }).describe()!.usage).toContain('vars.$token-name');
  });

  test('a key that is not an identifier is reached with brackets', () => {
    const [token] = spacing;

    expect(new G.JavaScript({ nameTransformer: (s: string) => s }).tokenUsage(token!)).toBe(
      "tokens['2xl']",
    );
  });
});

describe('Dtcg: a $type only where the value fits it', () => {
  test('a mode the type cannot hold leaves the token untyped', () => {
    const doc = dtcg(group('size', { w: { value: '320px', modes: { dark: '100%' } } }));

    expect(doc['size-w']).not.toHaveProperty('$type');
  });

  test('a percentage inside a composite leaves the composite untyped', () => {
    const doc = dtcg(
      tokens(
        composite('typography', {
          a: new Typography({ fontFamily: 'Inter', fontSize: '120%' }),
        } as never),
        composite('border', {
          b: { width: new Dimension(50, '%'), style: 'solid', color: '#000' },
        } as never),
      ),
    );

    expect(doc['typography-a'].$value.fontSize).toBe('120%');
    expect(doc['typography-a']).not.toHaveProperty('$type');
    expect(doc['border-b']).not.toHaveProperty('$type');
  });

  test('an alias has no $type when its target has none', () => {
    const doc = dtcg(group('size', { w: '100%', x: ref('w', { link: true }) } as never));

    expect(doc['size-x'].$value).toBe('{size-w}');
    expect(doc['size-x']).not.toHaveProperty('$type');
  });

  test('an object under a scalar type is untyped', () => {
    const doc = dtcg(group('spacing', { pad: { top: '1px', left: '2px' } } as never));

    expect(doc['spacing-pad']).not.toHaveProperty('$type');
  });

  test('several gradient layers are a CSS string; one layer is a stop list', () => {
    const doc = dtcg(
      group('gradient', {
        two: 'linear-gradient(red, blue), linear-gradient(green, white)',
        one: 'linear-gradient(red, blue)',
      }),
    );

    expect(doc['gradient-two'].$value).toBe(
      'linear-gradient(red, blue), linear-gradient(green, white)',
    );
    expect(doc['gradient-two']).not.toHaveProperty('$type');
    expect(doc['gradient-one'].$type).toBe('gradient');
  });
});
