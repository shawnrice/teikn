import { describe, expect, test } from 'bun:test';

import type { Token } from '../Token.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Duration } from '../TokenTypes/Duration.js';
import { GradientList, LinearGradient } from '../TokenTypes/Gradient.js';
import { Transition } from '../TokenTypes/Transition.js';
import { parseDtcg } from './parse.js';
import { serializeDtcg } from './serialize.js';

describe('serializeDtcg', () => {
  test('serializes a simple color token', () => {
    const tokens: Token[] = [{ name: 'primary', value: new Color(255, 0, 0), type: 'color' }];
    const doc = serializeDtcg(tokens);
    const primary = doc.primary as any;
    expect(primary.$value).toEqual({ colorSpace: 'srgb', components: [1, 0, 0] });
    expect(primary.$type).toBe('color');
  });

  test('serializes a color with alpha', () => {
    const tokens: Token[] = [
      { name: 'overlay', value: new Color(0, 0, 0).setAlpha(0.5), type: 'color' },
    ];
    const doc = serializeDtcg(tokens);
    const overlay = doc.overlay as any;
    expect(overlay.$value.alpha).toBe(0.5);
  });

  test('serializes CubicBezier to array', () => {
    const tokens: Token[] = [
      { name: 'ease', value: new CubicBezier(0.42, 0, 0.58, 1), type: 'timing' },
    ];
    const doc = serializeDtcg(tokens);
    const ease = doc.ease as any;
    expect(ease.$value).toEqual([0.42, 0, 0.58, 1]);
    expect(ease.$type).toBe('cubicBezier');
  });

  test('serializes BoxShadow to Dtcg shadow', () => {
    const tokens: Token[] = [
      { name: 'shadow', value: new BoxShadow(0, 4, 8, 0, new Color(0, 0, 0)), type: 'shadow' },
    ];
    const doc = serializeDtcg(tokens);
    const shadow = doc.shadow as any;
    expect(shadow.$value.offsetY).toEqual({ value: 4, unit: 'px' });
    expect(shadow.$value.blur).toEqual({ value: 8, unit: 'px' });
    expect(shadow.$value.color.colorSpace).toBe('srgb');
  });

  test('serializes LinearGradient to Dtcg gradient stops', () => {
    const tokens: Token[] = [
      {
        name: 'bg',
        value: new LinearGradient(180, [
          [new Color(255, 0, 0), '0%'],
          [new Color(0, 0, 255), '100%'],
        ]),
        type: 'gradient',
      },
    ];
    const doc = serializeDtcg(tokens);
    const bg = doc.bg as any;
    expect(bg.$value).toHaveLength(2);
    expect(bg.$value[0].position).toBe(0);
    expect(bg.$value[1].position).toBe(1);
  });

  test('hierarchical mode reconstructs groups', () => {
    const tokens: Token[] = [
      { name: 'color.primary', value: new Color(255, 0, 0), type: 'color' },
      { name: 'color.secondary', value: new Color(0, 0, 255), type: 'color' },
    ];
    const doc = serializeDtcg(tokens, { hierarchical: true });
    const color = doc.color as any;
    expect(color).toBeDefined();
    expect(color.$type).toBe('color');
    expect(color.primary.$value).toBeDefined();
    expect(color.secondary.$value).toBeDefined();
    // Type should be hoisted to group, not on children
    expect(color.primary.$type).toBeUndefined();
  });

  test('flat mode puts all tokens at root', () => {
    const tokens: Token[] = [
      { name: 'color.primary', value: new Color(255, 0, 0), type: 'color' },
      { name: 'color.secondary', value: new Color(0, 0, 255), type: 'color' },
    ];
    const doc = serializeDtcg(tokens, { hierarchical: false });
    expect(doc['color.primary']).toBeDefined();
    expect(doc['color.secondary']).toBeDefined();
    expect(doc.color).toBeUndefined();
  });

  test('preserves usage as $description', () => {
    const tokens: Token[] = [
      { name: 'primary', value: new Color(255, 0, 0), type: 'color', usage: 'Brand color' },
    ];
    const doc = serializeDtcg(tokens);
    expect((doc.primary as any).$description).toBe('Brand color');
  });

  test('maps teikn type names to Dtcg', () => {
    const tokens: Token[] = [{ name: 'sm', value: '8px', type: 'spacing' }];
    const doc = serializeDtcg(tokens);
    const sm = doc.sm as any;
    expect(sm.$type).toBe('dimension');
    expect(sm.$value).toEqual({ value: 8, unit: 'px' });
  });

  test('maps font-family to fontFamily', () => {
    const tokens: Token[] = [{ name: 'body', value: 'Arial, sans-serif', type: 'font-family' }];
    const doc = serializeDtcg(tokens);
    expect((doc.body as any).$type).toBe('fontFamily');
  });

  test('maps font-weight to fontWeight', () => {
    const tokens: Token[] = [{ name: 'bold', value: 700, type: 'font-weight' }];
    const doc = serializeDtcg(tokens);
    expect((doc.bold as any).$type).toBe('fontWeight');
    expect((doc.bold as any).$value).toBe(700);
  });

  test('serializes string dimension values', () => {
    const tokens: Token[] = [{ name: 'gap', value: '1rem', type: 'spacing' }];
    const doc = serializeDtcg(tokens);
    expect((doc.gap as any).$value).toEqual({ value: 1, unit: 'rem' });
  });

  test('serializes number values', () => {
    const tokens: Token[] = [{ name: 'opacity', value: 0.5, type: 'opacity' }];
    const doc = serializeDtcg(tokens);
    expect((doc.opacity as any).$value).toBe(0.5);
    expect((doc.opacity as any).$type).toBe('number');
  });

  test('round-trip: parse then serialize produces equivalent data', () => {
    const original = {
      color: {
        $type: 'color',
        red: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $description: 'Pure red' },
        blue: { $value: { colorSpace: 'srgb', components: [0, 0, 1] } },
      },
      spacing: { $type: 'dimension', sm: { $value: { value: 8, unit: 'px' } } },
    };

    const tokens = parseDtcg(original);
    const result = serializeDtcg(tokens);

    // Color group should be reconstructed
    const colorGroup = result.color as any;
    expect(colorGroup.$type).toBe('color');
    expect(colorGroup.red.$value.components[0]).toBeCloseTo(1, 2);
    expect(colorGroup.red.$description).toBe('Pure red');
    expect(colorGroup.blue.$value.components[2]).toBeCloseTo(1, 2);

    // Spacing group should be reconstructed
    const spacingGroup = result.spacing as any;
    expect(spacingGroup.$type).toBe('dimension');
    expect(spacingGroup.sm.$value).toEqual({ value: 8, unit: 'px' });
  });

  test('does not hoist $type when children have different types', () => {
    const tokens: Token[] = [
      { name: 'theme.primary', value: new Color(255, 0, 0), type: 'color' },
      { name: 'theme.spacing', value: '8px', type: 'spacing' },
    ];
    const doc = serializeDtcg(tokens, { hierarchical: true });
    const theme = doc.theme as any;
    // Different types → no hoisting
    expect(theme.$type).toBeUndefined();
    expect(theme.primary.$type).toBe('color');
    expect(theme.spacing.$type).toBe('dimension');
  });

  test('serializes Transition to Dtcg transition composite', () => {
    const tokens: Token[] = [
      {
        name: 'fade',
        value: new Transition('300ms', new CubicBezier(0.4, 0, 0.2, 1)),
        type: 'transition',
      },
    ];
    const doc = serializeDtcg(tokens);
    const fade = doc.fade as any;
    expect(fade.$type).toBe('transition');
    expect(fade.$value.duration).toEqual({ value: 300, unit: 'ms' });
    expect(fade.$value.timingFunction).toEqual([0.4, 0, 0.2, 1]);
  });

  test('serializes Transition with delay and property', () => {
    const tokens: Token[] = [
      {
        name: 'slide',
        value: new Transition('0.3s', 'ease', '0.1s', 'transform'),
        type: 'transition',
      },
    ];
    const doc = serializeDtcg(tokens);
    const slide = doc.slide as any;
    expect(slide.$value.delay).toEqual({ value: 0.1, unit: 's' });
    expect(slide.$value.property).toBe('transform');
  });

  test('includes $extensions.mode when token has modes', () => {
    const tokens: Token[] = [
      {
        name: 'surface',
        value: new Color(255, 255, 255),
        type: 'color',
        modes: { dark: new Color(26, 26, 26) },
      },
    ];
    const doc = serializeDtcg(tokens);
    const surface = doc.surface as any;
    expect(surface.$extensions).toBeDefined();
    expect(surface.$extensions.mode).toBeDefined();
    expect(surface.$extensions.mode.dark).toEqual({
      colorSpace: 'srgb',
      components: [
        expect.closeTo(26 / 255, 2),
        expect.closeTo(26 / 255, 2),
        expect.closeTo(26 / 255, 2),
      ],
    });
  });

  test('does not include $extensions when token has no modes', () => {
    const tokens: Token[] = [{ name: 'primary', value: new Color(255, 0, 0), type: 'color' }];
    const doc = serializeDtcg(tokens);
    expect((doc.primary as any).$extensions).toBeUndefined();
  });

  test('mode values go through teiknValueToDtcg conversion', () => {
    const tokens: Token[] = [
      { name: 'gap', value: '16px', type: 'spacing', modes: { compact: '8px' } },
    ];
    const doc = serializeDtcg(tokens);
    const gap = doc.gap as any;
    expect(gap.$extensions.mode.compact).toEqual({ value: 8, unit: 'px' });
  });

  test('transition emits DTCG aliases for referenced duration and timing tokens', () => {
    const fast = new Duration(100, 'ms');
    const standard = new CubicBezier(0.4, 0, 0.2, 1);
    const tokens: Token[] = [
      { name: 'fast', type: 'duration', value: fast },
      { name: 'standard', type: 'timing', value: standard },
      { name: 'fade', type: 'transition', value: new Transition(fast, standard) },
    ];
    const doc = serializeDtcg(tokens);
    const fade = doc.fade as any;
    expect(fade.$value.duration).toBe('{fast}');
    expect(fade.$value.timingFunction).toBe('{standard}');
  });

  test('transition inlines values when no matching token exists', () => {
    const tokens: Token[] = [
      { name: 'fade', type: 'transition', value: new Transition('100ms', 'ease') },
    ];
    const doc = serializeDtcg(tokens);
    const fade = doc.fade as any;
    expect(fade.$value.duration).toEqual({ value: 100, unit: 'ms' });
    expect(fade.$value.timingFunction).toEqual([0.25, 0.1, 0.25, 1]);
  });

  test('shadow emits DTCG alias for referenced color token', () => {
    const shadowColor = new Color(0, 0, 0, 0.12);
    const tokens: Token[] = [
      { name: 'shadow-color', type: 'color', value: shadowColor },
      {
        name: 'sm',
        type: 'shadow',
        value: new BoxShadow({ offsetY: 1, blur: 2, color: shadowColor }),
      },
    ];
    const doc = serializeDtcg(tokens);
    const sm = doc.sm as any;
    expect(sm.$value.color).toBe('{shadow-color}');
    expect(sm.$value.offsetY).toEqual({ value: 1, unit: 'px' });
  });

  test('an empty separator is refused when names are split into groups', () => {
    const tokens: Token[] = [{ name: 'primary', group: 'color', value: 1, type: 'number' }];

    expect(() => serializeDtcg(tokens, { separator: '' })).toThrow(/`separator` must not be empty/);
    expect(serializeDtcg(tokens, { separator: '', hierarchical: false })).toHaveProperty(
      'colorprimary',
    );
  });

  // DTCG stops are `{ color, position }` with a 0–1 position: no lengths, no
  // two-position stops.
  test.each([
    ['a px stop', 'linear-gradient(red 10px, blue)'],
    ['a two-position stop', 'linear-gradient(red 10% 30%, blue)'],
    ['a LinearGradient', new LinearGradient(90, [['red', '10px'], 'blue'])],
    [
      'a GradientList',
      new GradientList([
        new LinearGradient(90, ['red', 'blue']),
        new LinearGradient(90, [['red', '10px'], 'blue']),
      ]),
    ],
  ])('a gradient DTCG cannot express (%s) is written as its CSS string', (_, value) => {
    const tokens: Token[] = [
      { name: 'g', type: 'gradient', value, modes: { dark: value } },
      { name: 'ok', type: 'gradient', value: 'linear-gradient(red, blue)', modes: { dark: value } },
    ];
    const doc = serializeDtcg(tokens) as any;

    expect(doc.g.$value).toBe(String(value));
    expect(doc.g).not.toHaveProperty('$type');
    expect(doc.g.$extensions.teikn.type).toBe('gradient');
    expect(doc.g.$extensions.mode.dark).toBe(String(value));
    // A mode the type cannot hold leaves the whole token untyped.
    expect(doc.ok).not.toHaveProperty('$type');
    expect(doc.ok.$extensions.mode.dark).toBe(String(value));
  });

  test.each([
    ['spacing', ['4px', '8px']],
    ['duration', ['1s', '2s']],
    ['timing', [2, 0, 1, 1]],
    ['timing', [1, 2, 3]],
    ['color', ['red', 'blue']],
  ])('an array under %s is not given the type it is not a value of', (type, value) => {
    const doc = serializeDtcg([{ name: 'a', type, value } as Token]) as any;

    expect(doc.a).not.toHaveProperty('$type');
    expect(doc.a.$value).toEqual(value);
  });

  test('four numbers in range under a cubic-bezier type keep the type', () => {
    const doc = serializeDtcg([{ name: 'a', type: 'timing', value: [0.1, -2, 0.3, 4] }]) as any;

    expect(doc.a).toEqual({ $type: 'cubicBezier', $value: [0.1, -2, 0.3, 4] });
  });

  const typography = { fontFamily: 'Inter', fontSize: '16px', fontWeight: 700, lineHeight: 1.5 };
  const shadow = { offsetX: '0px', offsetY: '1px', blur: '2px', spread: '0px', color: 'red' };
  const border = { width: '1px', style: 'solid', color: 'red' };
  const transition = { duration: '1s', timingFunction: 'ease', delay: '0s' };

  test.each([
    ['typography', { ...typography, lineHeight: '24px' }],
    ['typography', { ...typography, fontWeight: '700' }],
    ['typography', { ...typography, fontSize: undefined }],
    ['shadow', { x: 0, y: 1, blur: '2px', color: 'red' }],
    ['border', { width: '1px', color: 'red' }],
    ['border', { ...border, style: 'none' }],
    ['transition', { duration: '1s', timingFunction: 'ease' }],
    ['transition', { ...transition, timingFunction: [2, 0, 1, 1] }],
  ])('a plain %s the type cannot hold is written without the type: %j', (type, value) => {
    const typed = { typography, shadow, border, transition }[type]!;
    const tokens = [
      { name: 'a', type, value },
      { name: 'ok', type, value: typed },
    ] as Token[];
    const doc = serializeDtcg(tokens) as any;
    const withType = serializeDtcg([{ name: 'a', type, value: typed } as Token]) as any;

    expect(doc.a).not.toHaveProperty('$type');
    expect(doc.a.$extensions.teikn.type).toBe(type);
    expect(doc.ok.$type).toBe(type);
    // Only the type goes: every field `value` shares with the typed one is written the same.
    Object.entries(value)
      .filter(([key, field]) => (typed as Record<string, unknown>)[key] === field)
      .forEach(([key]) => expect(doc.a.$value[key]).toEqual(withType.a.$value[key]));
  });

  test.each([
    ['{', 'a{b', '.'],
    ['}', 'a}b', '.'],
    ['.', 'a.b', '-'],
    ['.', 'a.b', '/'],
  ])('a name holding "%s" is refused, naming the token', (char, name, separator) => {
    const tokens: Token[] = [{ name, group: 'color', value: 1, type: 'number' }];

    expect(() => serializeDtcg(tokens, { separator })).toThrow(
      `token "color.${name}" has the path segment`,
    );
    expect(() => serializeDtcg(tokens, { separator })).toThrow(`must not contain "${char}"`);
  });

  test('a dot in a flat key is still written', () => {
    const tokens: Token[] = [{ name: 'a.b', group: 'color', value: 1, type: 'number' }];

    expect(serializeDtcg(tokens, { hierarchical: false })).toHaveProperty(['color.a.b']);
  });

  test.each([
    ['number', NaN],
    ['number', Infinity],
    ['font-weight', -Infinity],
    ['custom', { x: [NaN] }],
  ])('a %s of %p is refused, naming the token', (type, value) => {
    const bad = { name: 'bad', group: 'g', type, value } as Token;
    const mode = { name: 'm', group: 'g', type, value: 1, modes: { dark: value } } as Token;

    expect(() => serializeDtcg([bad])).toThrow(/token "g\.bad" .* JSON cannot hold/);
    expect(() => serializeDtcg([mode])).toThrow(/token "g\.m" \(mode "dark"\) .* JSON cannot hold/);
  });
});

describe('font types', () => {
  test('H2: a font stack is a list of unquoted names, one family a string', () => {
    const doc = serializeDtcg([
      { name: 'css', value: '"Roboto Condensed", sans-serif', type: 'font-family' },
      { name: 'list', value: ['"Roboto Condensed"', 'sans-serif'], type: 'font-family' },
      { name: 'one', value: "'Font Awesome 5 Free'", type: 'font-family', modes: { alt: 'A, B' } },
    ]) as any;

    expect(doc.css.$value).toEqual(['Roboto Condensed', 'sans-serif']);
    expect(doc.list.$value).toEqual(['Roboto Condensed', 'sans-serif']);
    expect(doc.one.$value).toBe('Font Awesome 5 Free');
    expect(doc.one.$extensions.mode.alt).toEqual(['A', 'B']);
    expect([doc.css.$type, doc.list.$type, doc.one.$type]).toEqual(Array(3).fill('fontFamily'));
  });

  test.each(['font-weight', 'fontWeight', 'font_weight', 'Font-Weight', 'FONT_WEIGHT'])(
    'low: type %p is a DTCG fontWeight',
    type => {
      const doc = serializeDtcg([{ name: 'w', value: 'semi-bold', type }]) as any;

      expect(doc.w).toMatchObject({ $type: 'fontWeight', $value: 'semi-bold' });
    },
  );

  test('low: font_family is a DTCG fontFamily', () => {
    const doc = serializeDtcg([{ name: 'f', value: ['Exo 2', 'serif'], type: 'font_family' }]);

    expect(doc.f).toMatchObject({ $type: 'fontFamily', $value: ['Exo 2', 'serif'] });
  });
});

describe('a font-family value that is not a list of names', () => {
  test.each([[[1, 2]], [['A', ['B']]], [{ a: 1 }]])(
    '%j is written untyped, not thrown on',
    value => {
      const doc = serializeDtcg([{ name: 'a', type: 'font-family', value: value as never }]) as any;

      expect(doc.a.$type).toBeUndefined();
      expect(doc.a.$value).toEqual(value);
    },
  );
});

describe('a percentage is written as a plain string', () => {
  const doc = serializeDtcg([
    { name: 'half', type: 'opacity', value: '50%' },
    { name: 'loose', type: 'line-height', value: '150%' },
    { name: 'pct', type: 'spacing', value: '50%', modes: { wide: '25%', fixed: '8px' } },
    { name: 'inst', type: 'spacing', value: new Dimension(50, '%') },
    { name: 'px', type: 'spacing', value: '8px' },
    { name: 'b', type: 'border', value: { width: '10%', style: 'solid', color: '#000' } },
  ]) as any;

  test.each(['half', 'loose', 'pct', 'inst'])('%s has no $type and no unit object', name => {
    expect(doc[name].$type).toBeUndefined();
    expect(doc[name].$value).toMatch(/^\d+%$/);
  });

  test('a mode value in percent is a string too, beside a typed length', () => {
    expect(doc.pct.$extensions.mode.wide).toBe('25%');
    expect(doc.pct.$extensions.mode.fixed).toEqual({ value: 8, unit: 'px' });
  });

  test('other lengths keep the dimension type', () => {
    expect(doc.px).toMatchObject({ $type: 'dimension', $value: { value: 8, unit: 'px' } });
  });

  test('a border with a percent width is written without $type', () => {
    expect(doc.b.$type).toBeUndefined();
    expect(doc.b.$value.width).toBe('10%');
  });

  test('it reads back as the same CSS value', () => {
    const back = parseDtcg(structuredClone(doc));

    expect(back.slice(0, 4).map(token => String(token.value))).toEqual([
      '50%',
      '150%',
      '50%',
      '50%',
    ]);
  });
});
