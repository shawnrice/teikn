import { describe, expect, test } from 'bun:test';

import { CssVars } from '../Generators/CssVars.js';
import { Dtcg } from '../Generators/Dtcg.js';
import { JavaScript } from '../Generators/JavaScript.js';
import { Json } from '../Generators/Json.js';
import { Scss } from '../Generators/Scss.js';
import { ScssVars } from '../Generators/ScssVars.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Duration } from '../TokenTypes/Duration.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import { Typography } from '../TokenTypes/Typography.js';
import { parseDtcg } from './parse.js';
import { serializeDtcg } from './serialize.js';
import type { DtcgDocument } from './types.js';

// What every text generator prints for a token set.
const outputs = (tokens: Token[]): Record<string, string> => {
  const options = { version: 'test', dateFn: () => 'date' };
  const generators = [
    new CssVars(options),
    new Scss(options),
    new ScssVars({ ...options, filename: 'vars' }),
    new JavaScript(options),
    new Json(options),
  ];

  return Object.fromEntries(new Teikn({ generators }).generateToStrings(tokens));
};

const css = (tokens: Token[]): string => outputs(tokens)['tokens.css']!;

// Through JSON, so nothing survives the trip that a file would not hold.
const reparse = (doc: unknown): Token[] => {
  const file = JSON.stringify(doc);

  return parseDtcg(JSON.parse(file));
};

const identity = ({ group, name, type }: Token) => ({ group, name, type });

// Keys in the order `parseDtcg` builds a token, which is the order Json prints.
const token = (
  { group, name }: { group?: string; name: string },
  type: string,
  value: unknown,
  modes?: Record<string, unknown>,
): Token =>
  ({ ...(group ? { group } : {}), name, value, type, ...(modes ? { modes } : {}) }) as Token;

const one = (type: string, value: unknown, modes?: Record<string, unknown>): Token =>
  token({ group: type, name: 'a' }, type, value, modes);

const srgb = { colorSpace: 'srgb', components: [0, 0, 0] };
const px = (value: number) => ({ value, unit: 'px' });
const ms = (value: number) => ({ value, unit: 'ms' });

describe('R1: four numbers are a cubic-bezier only where the type says so', () => {
  const curve = new CubicBezier(0.4, 0, 0.2, 1);
  const grid = { $type: 'grid', $value: { columns: 12, padding: [8, 16, 8, 16] } };
  const typed: DtcgDocument = {
    ease: { $type: 'cubicBezier', $value: [0.4, 0, 0.2, 1] },
    fade: {
      $type: 'transition',
      $value: { duration: ms(200), delay: ms(0), timingFunction: [0.4, 0, 0.2, 1] },
    },
  };

  test.each<[string, Token[], string[]]>([
    ['a hand-written foreign type', parseDtcg({ layout: { page: grid } }), ['12 8,16,8,16;']],
    [
      'native number arrays, default and mode',
      [one('grid', { margins: [0, 16, 0, 16] }, { compact: { margins: [2, 8, 2, 8] } })],
      ['--grid-a: 0,16,0,16;', '--grid-a: 2,8,2,8;'],
    ],
    [
      'a curve in a field no type declares, default and mode',
      [one('card', { easing: curve }, { calm: { easing: new CubicBezier(0, 0, 1, 1) } })],
      ['--card-a: cubic-bezier(0.4, 0, 0.2, 1);', '--card-a: cubic-bezier(0, 0, 1, 1);'],
    ],
    [
      'a declared cubicBezier token and transition timingFunction',
      parseDtcg(typed),
      [
        '--timing-ease: cubic-bezier(0.4, 0, 0.2, 1);',
        '--transition-fade: 200ms cubic-bezier(0.4, 0, 0.2, 1);',
      ],
    ],
  ])('%s', (_, tokens, printed) => {
    const before = outputs(tokens);

    for (const line of printed) {
      expect(before['tokens.css']).toContain(line);
    }

    expect(outputs(reparse(serializeDtcg(tokens)))).toEqual(before);
  });

  test('a foreign array reaches the token and the document untouched', () => {
    const [page] = parseDtcg({ layout: { page: grid } }) as any[];

    const [nested] = parseDtcg({ m: { $value: { deep: { matrix: [1, 0, 0, 1] } } } }) as any[];

    expect(page.value.padding).toEqual([8, 16, 8, 16]);
    expect((serializeDtcg([page]) as any).layout.page.$value).toEqual(grid.$value);
    expect(nested.value.deep.matrix).toEqual([1, 0, 0, 1]);
  });
});

describe('R2: an aliased shadow length is an error naming the token and field', () => {
  const shadow = (fields: Record<string, unknown>) => ({
    color: srgb,
    offsetX: px(1),
    offsetY: px(2),
    blur: px(4),
    spread: px(0),
    ...fields,
  });
  const doc = ($value: unknown, mode?: unknown): DtcgDocument => ({
    one: { $type: 'dimension', $value: px(1) },
    ink: { $type: 'color', $value: srgb },
    shadow: {
      $type: 'shadow',
      a: { $value: $value as any, ...(mode ? { $extensions: { mode: { dark: mode } } } : {}) },
    },
  });

  test.each<[string, DtcgDocument, string]>([
    ['inset, offsetX', doc(shadow({ offsetX: '{one}', inset: true })), 'offsetX'],
    ['outset, blur', doc(shadow({ blur: '{one}' })), 'blur'],
    ['a list layer, spread', doc([shadow({}), shadow({ spread: '{one}' })]), 'spread'],
    ['a mode value, offsetY', doc(shadow({}), shadow({ offsetY: '{one}' })), 'offsetY'],
  ])('%s', (_, document, field) => {
    expect(() => parseDtcg(document)).toThrow(`token "shadow.a" has the alias {one}`);
    expect(() => parseDtcg(document)).toThrow(`shadow \`${field}\``);
  });

  test('an aliased color is still a BoxShadow, inset included', () => {
    const tokens = parseDtcg(doc(shadow({ color: '{ink}', inset: true })));

    expect(tokens[2]!.value).toBeInstanceOf(BoxShadow);
    expect(css(tokens)).toContain('--shadow-a: inset 1px 2px 4px var(--color-ink);');
  });
});

describe('H5: a shared instance in a mode value is an alias, as in the default', () => {
  const line = new Color('#ff0000');
  const thin = new Dimension(1, 'px');
  const fast = new Duration(100, 'ms');
  const targets: Token[] = [one('color', line), one('size', thin), one('duration', fast)];
  const ease = new CubicBezier(0, 0, 1, 1);

  test.each<[string, unknown, unknown, Record<string, string>]>([
    [
      'border',
      new Border({ width: thin, style: 'solid', color: line }),
      new Border({ width: thin, style: 'dashed', color: line }),
      { width: '{size.a}', color: '{color.a}' },
    ],
    [
      'shadow',
      new BoxShadow({ offsetY: 1, blur: 2, color: line }),
      new BoxShadow({ offsetY: 4, blur: 8, color: line }),
      { color: '{color.a}' },
    ],
    [
      'transition',
      new Transition(fast, ease),
      new Transition(fast, ease, new Duration(50, 'ms')),
      { duration: '{duration.a}' },
    ],
    [
      'typography',
      new Typography({ fontFamily: 'Inter', fontSize: thin }),
      new Typography({ fontFamily: 'Georgia', fontSize: thin }),
      { fontSize: '{size.a}' },
    ],
  ])('%s', (type, value, dark, aliases) => {
    const tokens = [...targets, one(type, value, { dark })];
    const doc = serializeDtcg(tokens) as any;

    expect(doc[type].a.$value).toMatchObject(aliases);
    expect(doc[type].a.$extensions.mode.dark).toMatchObject(aliases);
    expect(outputs(reparse(doc))).toEqual(outputs(tokens));
  });

  test('a mode alias follows a target that has that mode', () => {
    const tokens = [
      one('color', line, { dark: new Color('#00ff00') }),
      one('border', new Border({ width: '1px', style: 'solid', color: line }), {
        dark: new Border({ width: '1px', style: 'dashed', color: line }),
      }),
    ];

    expect(css(reparse(serializeDtcg(tokens)))).toContain('1px dashed rgb(0 255 0);');
  });
});

describe('H6: what teikn emits reparses to the tokens it was given', () => {
  const tokens: Token[] = [
    token({ group: 'color', name: 'primary' }, 'color', new Color('#336699'), {
      dark: new Color('#99ccff'),
    }),
    token({ group: 'color', name: 'brand-primary' }, 'color', new Color('#ff0000')),
    token({ group: 'color', name: 'link' }, 'color', '{color.primary}'),
    token({ group: 'font-size', name: 'body' }, 'font-size', new Dimension(1, 'rem'), {
      dark: new Dimension(2, 'rem'),
    }),
    token({ group: 'layout', name: 'gap' }, 'spacing', new Dimension(8, 'px')),
    token({ name: 'loose' }, 'color', new Color('#000000')),
  ];
  const generated = (options: Record<string, unknown>) => (): unknown =>
    JSON.parse(
      new Teikn({ generators: [new Dtcg(options)] })
        .generateToStrings(tokens)
        .get('tokens.tokens.json')!,
    );
  const byKey = (a: Token, b: Token): number =>
    `${a.group}.${a.name}`.localeCompare(`${b.group}.${b.name}`);

  test.each<[string, () => unknown]>([
    ['Dtcg generator, defaults', generated({})],
    ['Dtcg generator, flat', generated({ hierarchical: false })],
    ['Dtcg generator, separator "-"', generated({ separator: '-' })],
    ['serializeDtcg, defaults', () => serializeDtcg(tokens)],
    ['serializeDtcg, flat', () => serializeDtcg(tokens, { hierarchical: false })],
    [
      'serializeDtcg, flat, separator "-"',
      () => serializeDtcg(tokens, { hierarchical: false, separator: '-' }),
    ],
    [
      'serializeDtcg, flat, separator "/"',
      () => serializeDtcg(tokens, { hierarchical: false, separator: '/' }),
    ],
  ])('%s', (_, emit) => {
    const reparsed = reparse(emit());

    expect(reparsed.map(identity).toSorted(byKey)).toEqual(tokens.map(identity).toSorted(byKey));
    expect(outputs(reparsed.toSorted(byKey))).toEqual(outputs(tokens.toSorted(byKey)));

    // The recorded group and name are consumed on the way in and written again
    // on the way out.
    expect(reparsed.every(t => (t as any).extensions === undefined)).toBe(true);
    expect(reparse(serializeDtcg(reparsed)).map(identity)).toEqual(reparsed.map(identity));
  });
});

describe('H7: a transition always carries its delay', () => {
  const timingFunction = [0.4, 0, 0.2, 1];
  const fade = 'cubic-bezier(0.4, 0, 0.2, 1)';

  test.each<[string, Record<string, unknown>, string]>([
    ['zero delay first', { delay: ms(0), duration: ms(200), timingFunction }, `200ms ${fade}`],
    [
      'zero delay in seconds',
      { duration: ms(200), timingFunction, delay: { value: 0, unit: 's' } },
      `200ms ${fade}`,
    ],
    ['no delay', { duration: ms(200), timingFunction }, `200ms ${fade}`],
    ['a delay', { delay: ms(50), duration: ms(200), timingFunction }, `200ms ${fade} 50ms`],
  ])('%s, default and mode', (_, $value, printed) => {
    const doc = {
      transition: { a: { $type: 'transition', $value, $extensions: { mode: { dark: $value } } } },
    };
    const tokens = parseDtcg(doc as any);
    const [parsed] = tokens as any[];

    expect(parsed.value).toBeInstanceOf(Transition);
    expect(parsed.modes.dark).toBeInstanceOf(Transition);
    expect(css(tokens).split(`--transition-a: ${printed};`)).toHaveLength(3);

    const back = serializeDtcg(tokens) as any;

    expect(back.transition.a.$value.delay).toEqual($value.delay ?? { value: 0, unit: 's' });
    expect(back.transition.a.$extensions.mode.dark.delay).toEqual(back.transition.a.$value.delay);
    expect(outputs(reparse(back))).toEqual(outputs(tokens));
  });

  // DTCG `transition` is one transition; a list has no form there.
  test('a list of transitions is written as its CSS string, untyped', () => {
    const list = new TransitionList([
      new Transition('100ms', 'ease'),
      new Transition('1s', 'linear', '2s'),
    ]);
    const doc = serializeDtcg([one('transition', list, { dark: list })]) as any;

    expect(doc.transition.a.$value).toBe(String(list));
    expect(doc.transition.a).not.toHaveProperty('$type');
    expect(doc.transition).not.toHaveProperty('$type');
  });
});

describe('H8: a color space Color does not model is an error naming the token', () => {
  const border = (color: unknown) => ({ color, width: px(1), style: 'solid' });
  const shadow = (color: unknown) => ({
    color,
    offsetX: px(0),
    offsetY: px(1),
    blur: px(2),
    spread: px(0),
  });
  const stops = (color: unknown) => [
    { color, position: 0 },
    { color: srgb, position: 1 },
  ];

  test.each(['display-p3', 'srgb-linear', 'hwb', 'xyz-d50', 'a98-rgb', 'prophoto-rgb', 'rec2020'])(
    '%s',
    colorSpace => {
      const color = { colorSpace, components: [1, 0, 0] };
      const positions: Record<string, [string, unknown, unknown?]> = {
        'a color': ['color', color],
        'a color with "none"': ['color', { colorSpace, components: [1, 'none', 0] }],
        'a border color': ['border', border(color)],
        'a shadow color': ['shadow', shadow(color)],
        'a shadow list layer': ['shadow', [shadow(srgb), shadow(color)]],
        'a gradient stop': ['gradient', stops(color)],
        'a field of an unknown type': ['card', { fill: color }],
        'a mode value': ['color', srgb, color],
      };

      for (const [$type, $value, mode] of Object.values(positions)) {
        const doc = {
          g: { a: { $type, $value, ...(mode ? { $extensions: { mode: { dark: mode } } } : {}) } },
        };

        expect(() => parseDtcg(doc as any)).toThrow(
          `token "g.a" has a color in the "${colorSpace}" color space`,
        );
      }
    },
  );
});

describe('M15: a composite teikn cannot hold is an error naming the token', () => {
  const layer = { color: srgb, offsetX: px(0), offsetY: px(1), blur: px(2), spread: px(0) };
  const fade = { duration: ms(200), delay: ms(0), timingFunction: [0, 0, 1, 1] };
  const stopsOf = (position: unknown) => [
    { color: srgb, position },
    { color: srgb, position: 1 },
  ];

  test.each<[string, unknown, string, string]>([
    [
      'a border with an object stroke style',
      { color: srgb, width: px(1), style: { dashArray: [px(2), px(4)], lineCap: 'round' } },
      'border',
      'has an object as its border `style`',
    ],
    ['a shadow list with an alias layer', [layer, '{one}'], 'shadow', 'has the alias {one}'],
    ['a gradient with an alias stop', [...stopsOf(0), '{one}'], 'gradient', 'has the alias {one}'],
    [
      'a gradient list with an alias layer',
      [stopsOf(0), '{one}'],
      'gradient',
      'has the alias {one}',
    ],
    ['a transition list with an alias layer', [fade, '{one}'], 'transition', 'has the alias {one}'],
    [
      'a gradient stop with an aliased position',
      stopsOf('{one}'),
      'gradient',
      'has the alias {one} as a gradient stop `position`',
    ],
  ])('%s', (_, $value, $type, problem) => {
    const doc = (value: unknown, mode?: unknown) =>
      ({
        one: { $type: 'number', $value: 0.5 },
        group: {
          a: { $type, $value: value, ...(mode ? { $extensions: { mode: { dark: mode } } } : {}) },
        },
      }) as DtcgDocument;

    expect(() => parseDtcg(doc($value))).toThrow(`DTCG parse: token "group.a" ${problem}`);
    expect(() => parseDtcg(doc('{one}', $value))).toThrow(`token "group.a" ${problem}`);
  });

  test('what teikn can hold still parses and prints in every generator', () => {
    const tokens = parseDtcg({
      ink: { $type: 'color', $value: srgb },
      border: { $type: 'border', $value: { color: '{ink}', width: px(1), style: 'dashed' } },
      shadow: { $type: 'shadow', $value: [layer, { ...layer, color: '{ink}' }] },
      gradient: { $type: 'gradient', $value: [{ color: '{ink}', position: 0 }, ...stopsOf(0.5)] },
    } as DtcgDocument);
    const printed = outputs(tokens);

    expect(tokens.slice(1).map(({ value }) => value.constructor.name)).toEqual([
      'Border',
      'BoxShadowList',
      'LinearGradient',
    ]);

    for (const file of Object.values(printed)) {
      expect(file).not.toContain('[object');
    }
  });
});

describe('M14: a typography with a font stack array is a Typography', () => {
  const $value = {
    fontFamily: ['Roboto', 'sans-serif'],
    fontSize: px(42),
    fontWeight: 700,
    letterSpacing: px(0.1),
    lineHeight: 1.2,
  };
  const doc: DtcgDocument = { typography: { $type: 'typography', heading: { $value } } };

  test('it parses to the class and prints the font shorthand in every generator', () => {
    const tokens = parseDtcg(doc);
    const printed = outputs(tokens);

    expect(tokens[0]!.value).toBeInstanceOf(Typography);
    expect(printed['tokens.css']).toContain(
      '--typography-heading: 700 42px/1.2 Roboto, sans-serif;',
    );
    expect(printed['vars.scss']).toContain(
      "$typography-heading: #{'700 42px/1.2 Roboto, sans-serif'};",
    );
    expect(printed['tokens.scss']).toContain('700 42px/1.2 Roboto, sans-serif');
    expect(printed['tokens.mjs']).toContain("'700 42px/1.2 Roboto, sans-serif'");
    expect(printed['tokens.json']).toContain('"700 42px/1.2 Roboto, sans-serif"');
  });

  test('the array survives DTCG → teikn → DTCG, modes included', () => {
    const moded = {
      heading: {
        $type: 'typography',
        $value,
        $extensions: { mode: { compact: { ...$value, fontFamily: ['Inter', 'serif'] } } },
      },
    } as DtcgDocument;

    expect(serializeDtcg(parseDtcg(doc))).toEqual(doc);
    expect(parseDtcg(moded)[0]!.modes!.compact).toBeInstanceOf(Typography);
    expect(serializeDtcg(parseDtcg(moded))).toEqual(moded);
  });

  test('a weight keyword makes a Typography, prints as a number, and goes back as the keyword', () => {
    const keyed: DtcgDocument = {
      typography: {
        $type: 'typography',
        heading: { $value: { ...$value, fontWeight: 'semi-bold' } },
      },
    };
    const tokens = parseDtcg(keyed);
    const printed = outputs(tokens);

    expect(tokens[0]!.value).toBeInstanceOf(Typography);
    expect(printed['tokens.css']).toContain(
      '--typography-heading: 600 42px/1.2 Roboto, sans-serif;',
    );
    expect(printed['tokens.scss']).toContain('600 42px/1.2 Roboto, sans-serif');
    expect(printed['vars.scss']).toContain('600 42px/1.2 Roboto, sans-serif');
    expect(printed['tokens.mjs']).toContain("'600 42px/1.2 Roboto, sans-serif'");
    expect(printed['tokens.json']).toContain('"600 42px/1.2 Roboto, sans-serif"');
    expect(serializeDtcg(tokens)).toEqual(keyed);
  });

  test('a native Typography with a font stack array serializes the array', () => {
    const native = new Typography({ fontFamily: ['Inter', 'serif'], fontSize: '16px' });
    const out = serializeDtcg([{ name: 'body', type: 'typography', value: native }]);

    expect(out).toEqual({
      body: { $type: 'typography', $value: { fontFamily: ['Inter', 'serif'], fontSize: px(16) } },
    });
    expect(serializeDtcg(parseDtcg(out))).toEqual(out);
  });

  test('a typography teikn generated reparses to the same output', () => {
    const native = [one('typography', new Typography({ ...$value, fontSize: '42px' } as any))];

    expect(outputs(reparse(serializeDtcg(native)))).toEqual(outputs(native));
  });
});

describe('malformed dimensions, durations and empty lists are errors naming the token', () => {
  const layer = { color: srgb, offsetX: px(0), offsetY: px(1), blur: px(2), spread: px(0) };

  test.each<[string, string, unknown, string]>([
    ['a string dimension value', 'dimension', { value: '16', unit: 'px' }, 'has the dimension'],
    ['an upper-case unit', 'dimension', { value: 16, unit: 'PX' }, 'has the dimension'],
    ['a time as a dimension', 'dimension', { value: 1, unit: 's' }, 'has the dimension'],
    ['a duration in hours', 'duration', { value: 1, unit: 'h' }, 'has the duration'],
    ['a length as a duration', 'duration', { value: 1, unit: 'px' }, 'has the duration'],
    [
      'a border width',
      'border',
      { color: srgb, width: { value: '1', unit: 'px' }, style: 'solid' },
      'has the dimension {"value":"1","unit":"px"}',
    ],
    [
      'a transition duration',
      'transition',
      { duration: { value: 1, unit: 'h' }, delay: ms(0), timingFunction: [0, 0, 1, 1] },
      'has the duration {"value":1,"unit":"h"}',
    ],
    [
      'a shadow length in a list',
      'shadow',
      [layer, { ...layer, blur: { value: 2, unit: 'zz' } }],
      'has the dimension {"value":2,"unit":"zz"}',
    ],
    ['an empty shadow list', 'shadow', [], 'has an empty shadow list'],
    ['an empty gradient', 'gradient', [], 'has an empty gradient list'],
  ])('%s', (_, $type, $value, problem) => {
    const doc = (value: unknown, mode?: unknown) =>
      ({
        one: { $type: 'number', $value: 1 },
        group: {
          a: { $type, $value: value, ...(mode ? { $extensions: { mode: { dark: mode } } } : {}) },
        },
      }) as DtcgDocument;

    expect(() => parseDtcg(doc($value))).toThrow(`DTCG parse: token "group.a" ${problem}`);
    expect(() => parseDtcg(doc('{one}', $value))).toThrow(`token "group.a" ${problem}`);
  });

  test('every unit teikn holds still parses, and prints in every generator', () => {
    const tokens = parseDtcg({
      em: { $type: 'dimension', $value: { value: 1.5, unit: 'em' } },
      percent: { $type: 'dimension', $value: { value: 50, unit: '%' } },
      seconds: { $type: 'duration', $value: { value: 0.2, unit: 's' } },
    } as DtcgDocument);
    const printed = outputs(tokens);
    // Not a declared dimension field, so its shape decides nothing.
    const loose = { $type: 'grid', $value: { gap: { value: 'auto', unit: 'tracks' } } };

    expect(parseDtcg({ loose } as DtcgDocument)[0]!.value).toEqual(loose.$value);

    expect(tokens.map(({ value }) => String(value))).toEqual(['1.5em', '50%', '0.2s']);
    expect(printed['tokens.css']).toContain('--dimension-em: 1.5em;');
    expect(printed['vars.scss']).toContain('$dimension-percent: 50%;');
    expect(printed['tokens.mjs']).toContain("durationSeconds: '0.2s'");
    expect(printed['tokens.json']).toContain('"1.5em"');
    expect(printed['tokens.scss']).toContain("'duration-seconds': 0.2s");
  });
});
