import { describe, expect, test } from 'bun:test';

import { composite, dim, group, onColor, tokens } from './builders.js';
import { serializeDtcg } from './dtcg/serialize.js';
import { cssValue } from './Generators/value-serializers.js';
import { deriveShortName } from './string-utils.js';
import { Teikn } from './Teikn.js';
import type { Token } from './Token.js';
import { LinearGradient } from './TokenTypes/Gradient.js';
import { Typography } from './TokenTypes/Typography.js';
import { validate } from './validate.js';

const G = Teikn.generators;
const P = Teikn.plugins;

const css = ({ input, plugins = [] }: { input: Token[]; plugins?: unknown[] }): string =>
  [
    ...new Teikn({ generators: [new G.CssVars()], plugins: plugins as never })
      .generateToStrings(input)
      .values(),
  ][0]!;

describe('value types', () => {
  test('addStop() places a percentage stop in order', () => {
    const gradient = new LinearGradient(90, [
      ['red', '0%'],
      ['blue', '100%'],
    ]).addStop('green', '50%');

    expect(gradient.stops.map(stop => stop.position)).toEqual(['0%', '50%', '100%']);
  });

  test('a stop with no percentage goes last', () => {
    const gradient = new LinearGradient(90, [
      ['red', '0%'],
      ['blue', '100%'],
    ]).addStop('green');

    expect(gradient.stops.map(stop => stop.position)).toEqual(['0%', '100%', undefined]);
  });

  test('errors name what was wrong', () => {
    expect(() => new Typography({ fontFamily: 'a', fontSize: null as never })).toThrow(
      'Typography fontSize is required, got null',
    );
    expect(() => dim(8, 'px').add('8px' as never)).toThrow('Dimension.add() takes a Dimension');
  });

  test('onColor() judges a translucent candidate over the background', () => {
    // Nearly transparent white on white has no contrast; opaque gray has some.
    const light = 'rgb(255 255 255 / 0.05)';

    expect(String(onColor('#fff', { dark: '#777', light }))).toBe(
      String(onColor('#fff', { dark: '#777' })),
    );
    expect(onColor('#000', { dark: 'rgb(0 0 0 / 0.05)', light: '#777' }).hex).toBe('#777777');
  });
});

describe('CSS output', () => {
  test('a small number keeps four significant digits', () => {
    expect(cssValue(0.00001234)).toBe('0.00001234');
    expect(cssValue(0.123456789)).toBe('0.1235');
    expect(cssValue(0)).toBe('0');
  });

  test('fontVariant and fontStretch take their place in the font shorthand', () => {
    const out = css({
      input: composite('typography', {
        a: {
          fontFamily: 'Inter',
          fontSize: '1rem',
          fontStretch: 'condensed',
          fontVariant: 'small-caps',
          fontWeight: 700,
        },
      } as never),
    });

    expect(out).toContain('--typography-a: small-caps 700 condensed 1rem Inter;');
  });
});

describe('names', () => {
  test.each([
    ['color_brand_primary', 'brand_primary'],
    ['COLOR_BRAND_PRIMARY', 'BRAND_PRIMARY'],
    ['ColorBrandPrimary', 'BrandPrimary'],
    ['colorBrandPrimary', 'brandPrimary'],
    ['color-brand-primary', 'brand-primary'],
    ['colorful', 'colorful'],
  ])('deriveShortName(%s)', (name, short) => {
    expect(deriveShortName(name, 'color')).toBe(short);
  });

  test('a token named like an array member is kept', () => {
    expect(css({ input: group('radius', { flat: '0', fill: '1px' }) })).toContain(
      '--radius-flat: 0;',
    );
  });
});

describe('validation', () => {
  const messages = (input: Token[]): string[] => validate(input).issues.map(i => i.message);

  test('a font weight CSS reads is not reported; one it cannot read is', () => {
    const fine = group('font-weight', { a: 'Bold', b: 'NORMAL', c: 'round(550, 100)', d: 700 });

    expect(messages(fine)).toEqual([]);
    expect(messages(group('font-weight', { a: 1500 }))).toEqual([
      'Font weight 1500 is outside 1 to 1000; it is emitted as written',
    ]);
    expect(
      messages(
        composite('typography', {
          t: { fontFamily: 'a', fontSize: '1rem', fontWeight: 'semibold' },
        } as never),
      ),
    ).toEqual([
      'Font weight "semibold" is not a number or a keyword CSS or DTCG knows; it is emitted as written',
    ]);
  });

  test('an empty font stack is reported', () => {
    expect(messages(group('font-family', { x: [] } as never))).toEqual(['Empty font stack']);
  });
});

describe('plugins', () => {
  test('ClampPlugin refuses malformed pairs when it is built', () => {
    expect(() => new P.ClampPlugin({ pairs: 'nope' } as never)).toThrow('pairs must be a list');
    expect(() => new P.ClampPlugin({ pairs: [{ min: 'a' }] } as never)).toThrow(
      'pairs must be a list',
    );
  });

  test('two instances of one expand plugin are named as that', () => {
    expect(() =>
      css({
        input: group('color', { a: '#00f' }),
        plugins: [new P.PalettePlugin(), new P.PalettePlugin()],
      }),
    ).toThrow('Duplicate plugin instance: two instances of `PalettePlugin`');
  });

  test('RemUnitPlugin converts gradient stops and rounds', () => {
    const out = css({
      input: tokens(
        group('gradient', { g: 'linear-gradient(red 16px, blue)' }),
        group('size', { b: '10px' }),
      ),
      plugins: [new P.RemUnitPlugin({ base: 3 })],
    });

    expect(out).toContain('5.333333rem');
    expect(out).toContain('--size-b: 3.333333rem;');
  });
});

describe('Dtcg', () => {
  test('a quoted number in a plain typography is a number', () => {
    const doc = serializeDtcg(
      composite('typography', {
        t: { fontFamily: 'a', fontSize: '1rem', fontWeight: '700', lineHeight: '1.5' },
      } as never),
    ) as any;

    expect(doc.typography.t.$value).toMatchObject({ fontWeight: 700, lineHeight: 1.5 });
    expect(doc.typography.$type ?? doc.typography.t.$type).toBe('typography');
  });

  test('a font family that is not names is untyped', () => {
    const doc = serializeDtcg(group('font-family', { a: 'var(--x)', b: 'inherit' })) as any;

    expect(doc['font-family'].a).toEqual(expect.not.objectContaining({ $type: 'fontFamily' }));
    expect(doc['font-family']).not.toHaveProperty('$type');
  });

  test('two tokens on one path are named with their types', () => {
    const clash: Token[] = [
      { name: 'a', type: 'color', value: '#fff' },
      { name: 'a', type: 'size', value: '1px' },
    ];

    expect(() => serializeDtcg(clash)).toThrow(
      'tokens "a" (type color) and "a" (type size) share the path "a"',
    );
  });
});
