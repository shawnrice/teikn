import { describe, expect, test } from 'bun:test';

import { group, ref, theme } from '../builders.js';
import { testOpts } from '../fixtures/testOpts.js';
import { ColorTransformPlugin } from '../Plugins/ColorTransformPlugin.js';
import { camelCase } from '../string-utils.js';
import { Teikn } from '../Teikn.js';
import type { ThemeLayer, Token, TokenValue } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Duration } from '../TokenTypes/Duration.js';
import { LinearGradient } from '../TokenTypes/Gradient.js';
import { Transition } from '../TokenTypes/Transition.js';
import { Typography } from '../TokenTypes/Typography.js';
import { CssVars } from './CssVars.js';
import { Dtcg } from './Dtcg.js';
import type { Generator } from './Generator.js';
import { JavaScript } from './JavaScript.js';
import { Json } from './Json.js';
import { Scss } from './Scss.js';
import { ScssVars } from './ScssVars.js';
import { TypeScriptDeclarations } from './TypeScriptDeclarations.js';

// ─── Helpers ─────────────────────────────────────────────────

const opts = testOpts;

const colorToken = (modes: Record<string, unknown>): Token[] => [
  { name: 'surface', type: 'color', value: '#ffffff', modes },
];

// ─── No [object Object] in any generator ─────────────────────

describe('mode values must not produce [object Object]', () => {
  const objectString = '[object Object]';

  const colorModes = { dark: new Color('#1a1a1a') };

  test('CssVars stringifies Color in modes', () => {
    const output = new CssVars(opts).generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
    expect(output).toContain('--surface:');
  });

  test('Scss stringifies Color in modes', () => {
    const output = new Scss(opts).generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
  });

  test('ScssVars stringifies Color in modes', () => {
    const output = new ScssVars(opts).generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
  });

  test('JavaScript (ESM) stringifies Color in modes', () => {
    const output = new JavaScript(opts).generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
  });

  test('JavaScript (CJS) stringifies Color in modes', () => {
    const output = new JavaScript({ ...opts, module: 'cjs' }).generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
  });

  test('Json stringifies Color in modes', () => {
    const output = new Json().generate(colorToken(colorModes));
    expect(output).not.toContain(objectString);
  });

  test('CssVars stringifies BoxShadow in modes', () => {
    const token: Token[] = [
      {
        name: 'elevation',
        type: 'shadow',
        value: new BoxShadow(0, 1, 2, 0, 'rgb(0 0 0 / .1)'),
        modes: { high: new BoxShadow(0, 4, 16, 0, 'rgb(0 0 0 / .2)') },
      },
    ];
    const output = new CssVars(opts).generate(token);
    expect(output).not.toContain(objectString);
  });

  test('CssVars stringifies CubicBezier in modes', () => {
    const token: Token[] = [
      {
        name: 'ease',
        type: 'timing',
        value: CubicBezier.standard,
        modes: { reduced: CubicBezier.linear },
      },
    ];
    const output = new CssVars(opts).generate(token);
    expect(output).not.toContain(objectString);
  });

  test('CssVars stringifies Transition in modes', () => {
    const token: Token[] = [
      {
        name: 'fade',
        type: 'transition',
        value: Transition.fade,
        modes: { reduced: Transition.quick },
      },
    ];
    const output = new CssVars(opts).generate(token);
    expect(output).not.toContain(objectString);
  });

  test('CssVars stringifies LinearGradient in modes', () => {
    const token: Token[] = [
      {
        name: 'brand',
        type: 'gradient',
        value: new LinearGradient(90, [
          ['#ff0000', '0%'],
          ['#0000ff', '100%'],
        ]),
        modes: {
          dark: new LinearGradient(90, [
            ['#330000', '0%'],
            ['#000033', '100%'],
          ]),
        },
      },
    ];
    const output = new CssVars(opts).generate(token);
    expect(output).not.toContain(objectString);
  });
});

// ─── Plugins must run on mode values ────────────────────────

describe('plugins must transform mode values', () => {
  test('ColorTransformPlugin converts mode Color values to rgba', () => {
    const tokens: Token[] = [
      { name: 'surface', type: 'color', value: 'steelblue', modes: { dark: 'crimson' } },
    ];
    const output = new CssVars(opts).generate(tokens, [new ColorTransformPlugin({ type: 'rgba' })]);

    // Base value should be rgba
    expect(output).toContain('rgba(');
    // Mode value should also be rgba, not the raw color name
    expect(output).not.toContain('crimson');
  });

  test('ColorTransformPlugin converts mode values in Scss', () => {
    const tokens: Token[] = [
      { name: 'surface', type: 'color', value: 'steelblue', modes: { dark: 'crimson' } },
    ];
    const output = new Scss(opts).generate(tokens, [new ColorTransformPlugin({ type: 'rgba' })]);

    expect(output).not.toContain('crimson');
  });

  test('ColorTransformPlugin converts mode values in JavaScript (ESM)', () => {
    const tokens: Token[] = [
      { name: 'surface', type: 'color', value: 'steelblue', modes: { dark: 'crimson' } },
    ];
    const output = new JavaScript(opts).generate(tokens, [
      new ColorTransformPlugin({ type: 'rgba' }),
    ]);

    expect(output).not.toContain('crimson');
  });

  test('ColorTransformPlugin converts mode values in Json', () => {
    const tokens: Token[] = [
      { name: 'surface', type: 'color', value: 'steelblue', modes: { dark: 'crimson' } },
    ];
    const output = new Json().generate(tokens, [new ColorTransformPlugin({ type: 'rgba' })]);
    const json = JSON.parse(output);

    expect(json.surface.modes.dark).toContain('rgba(');
  });
});

// ─── References and modes agree in every generator ───────────

// Every value a generator emits for one token: its default, then its modes.
type Format = {
  name: string;
  file: string;
  make: () => Generator;
  emitted: (text: string, token: string) => unknown[];
};

const all = (text: string, pattern: string): string[] =>
  [...text.matchAll(new RegExp(pattern, 'gm'))].map(match => match[1]!);

const formats: Format[] = [
  {
    name: 'CssVars',
    file: 'tokens.css',
    make: () => new CssVars(opts),
    emitted: (text, token) => all(text, `--${token}: (.*);`),
  },
  {
    name: 'Scss',
    file: 'tokens.scss',
    make: () => new Scss(opts),
    emitted: (text, token) => all(text, `'${token}': (.*),`),
  },
  {
    name: 'ScssVars',
    file: 'vars.scss',
    make: () => new ScssVars({ ...opts, filename: 'vars' }),
    emitted: (text, token) => all(text, `^\\$${token}(?:-dark)?: (.*);$`),
  },
  {
    name: 'JavaScript',
    file: 'tokens.mjs',
    make: () => new JavaScript(opts),
    emitted: (text, token) => all(text, `${camelCase(token)}: (.*),`),
  },
  {
    name: 'Json',
    file: 'tokens.json',
    make: () => new Json(),
    emitted: (text, token) => {
      const { value, modes = {} } = JSON.parse(text)[camelCase(token)];

      return [value, ...Object.values(modes)];
    },
  },
  {
    name: 'TypeScriptDeclarations',
    file: 'tokens.d.mts',
    make: () => new TypeScriptDeclarations(opts),
    emitted: (text, token) => all(text, `${camelCase(token)}\\??: (.*);`),
  },
  {
    name: 'Dtcg',
    file: 'tokens.tokens.json',
    make: () => new Dtcg(),
    emitted: (text, token) => {
      const { $value, $extensions } = JSON.parse(text)[token];

      return [$value, ...Object.values($extensions?.mode ?? {})];
    },
  },
];

const build = (tokens: Token[], themes: ThemeLayer[]): Map<string, string> =>
  new Teikn({ generators: formats.map(format => format.make()), themes }).generateToStrings(tokens);

describe('references and modes agree in every generator', () => {
  // A linked ref is a live alias where the format has one, and is flattened
  // (in the default and in every mode) where it does not.
  test.each([
    ['CssVars', ['var(--color-primary)', 'var(--color-primary)']],
    ['Scss', ['#0066cc', '#3399ff']],
    ['ScssVars', ['$color-primary', '#3399ff']],
    ['JavaScript', ["'#0066cc'", "'#3399ff'"]],
    ['Json', ['#0066cc', '#3399ff']],
    ['TypeScriptDeclarations', ["'#0066cc'", "'#3399ff'"]],
    ['Dtcg', ['{color-primary}']],
  ])('%s emits a linked ref to a themed token as %j', (name, expected) => {
    const colors = group('color', {
      primary: '#0066cc',
      linked: ref('primary', { link: true }),
      plain: ref('primary'),
    });
    const files = build(colors, [theme('dark', colors, { primary: '#3399ff' })]);
    const { file, emitted } = formats.find(format => format.name === name)!;

    expect(emitted(files.get(file)!, 'color-linked')).toEqual(expected);

    // In a mode, a generator that cannot alias gives the linked token the value a plain one gets.
    if (expected.length > 1 && name !== 'CssVars') {
      expect(emitted(files.get(file)!, 'color-linked').slice(1)).toEqual(
        emitted(files.get(file)!, 'color-plain').slice(1),
      );
    }
  });

  // A wrapper that holds a token's own instance refers to that token exactly
  // as the `{ref}` spelling does: in its default, in a mode it inherits (card)
  // and in a mode value of its own (own).
  type Shared = {
    name: string;
    leaf: [type: string, light: TokenValue, dark: TokenValue];
    wrapper: [type: string, make: (leaf: any) => TokenValue];
  };

  const shared: Shared[] = [
    {
      name: 'BoxShadow color',
      leaf: ['color', new Color('#000000'), new Color('#ffffff')],
      wrapper: ['shadow', color => new BoxShadow({ offsetY: 1, blur: 2, color })],
    },
    {
      name: 'Border color',
      leaf: ['color', new Color('#000000'), new Color('#ffffff')],
      wrapper: ['border', color => new Border({ width: '1px', style: 'solid', color })],
    },
    {
      name: 'Border width',
      leaf: ['size', new Dimension(1, 'px'), new Dimension(3, 'px')],
      wrapper: ['border', width => new Border({ width, style: 'solid', color: '#000000' })],
    },
    {
      name: 'gradient stop',
      leaf: ['color', new Color('#000000'), new Color('#ffffff')],
      wrapper: [
        'gradient',
        color =>
          new LinearGradient(90, [
            [color, '0%'],
            ['#ff0000', '100%'],
          ]),
      ],
    },
    {
      name: 'Transition duration',
      leaf: ['duration', new Duration(100, 'ms'), new Duration(300, 'ms')],
      wrapper: ['transition', duration => new Transition({ duration, timingFunction: 'ease' })],
    },
    {
      name: 'Typography fontSize',
      leaf: ['font-size', new Dimension(16, 'px'), new Dimension(18, 'px')],
      wrapper: ['typography', fontSize => new Typography({ fontFamily: 'Inter', fontSize })],
    },
  ];

  describe.each(shared)('$name shared by identity', ({ leaf, wrapper }) => {
    const [leafType, light, dark] = leaf;
    const [wrapperType, make] = wrapper;

    const files = (held: unknown): Map<string, string> => {
      const tokens = [
        ...group(leafType, { base: light }),
        ...group(wrapperType, { card: make(held), own: make(held) }),
      ];

      return build(tokens, [theme('dark', tokens, { base: dark, own: make(held) })]);
    };

    const byIdentity = files(light);
    const byRef = files(`{${leafType}.base}`);

    test.each(formats)('$name emits what the {ref} spelling does', ({ file, emitted }) => {
      expect(byIdentity.get(file)).toBe(byRef.get(file)!);

      for (const token of [`${wrapperType}-card`, `${wrapperType}-own`]) {
        const [value, mode] = emitted(byIdentity.get(file)!, token);

        expect(mode).toBeDefined();
        expect(mode).not.toEqual(value);
      }
    });
  });

  // A `{ref}` field names its token even when another token holds the same
  // instance, whether both were authored with it or one is a flattened alias.
  type Named = {
    name: string;
    leaf: [type: string, make: () => TokenValue, dark: TokenValue];
    wrapper: [type: string, make: (leaf: string) => TokenValue];
  };

  const named: Named[] = [
    {
      name: 'Color',
      leaf: ['color', () => new Color('#ffffff'), new Color('#000000')],
      wrapper: ['border', color => new Border({ width: '2px', style: 'solid', color })],
    },
    {
      name: 'Dimension',
      leaf: ['size', () => new Dimension(2, 'px'), new Dimension(4, 'px')],
      wrapper: ['border', width => new Border({ width, style: 'solid', color: '#000000' })],
    },
    {
      name: 'Duration',
      leaf: ['duration', () => new Duration(100, 'ms'), new Duration(300, 'ms')],
      wrapper: ['transition', duration => new Transition({ duration, timingFunction: 'ease' })],
    },
    {
      name: 'CubicBezier',
      leaf: ['timing', () => new CubicBezier(0.4, 0, 0.2, 1), new CubicBezier(0, 0, 1, 1)],
      wrapper: [
        'transition',
        timingFunction => new Transition({ duration: '100ms', timingFunction }),
      ],
    },
  ];

  const aliases: Record<string, (token: string) => string> = {
    CssVars: token => `var(--${token})`,
    ScssVars: token => `$${token}`,
    Dtcg: token => `{${token}}`,
  };

  describe.each(named)('a {ref} field to a $name token', ({ leaf, wrapper }) => {
    const [leafType, makeLeaf, dark] = leaf;
    const [wrapperType, make] = wrapper;

    // `first` is declared before `second` and themed; `card` references `second`.
    const files = (first: (second: TokenValue) => unknown): Map<string, string> => {
      const second = makeLeaf();
      const leaves = group(leafType, { first: first(second), second } as Record<string, any>);
      const tokens = [...leaves, ...group(wrapperType, { card: make(`{${leafType}.second}`) })];

      return build(tokens, [theme('dark', leaves, { first: dark })]);
    };

    const apart = files(makeLeaf);

    describe.each([
      ['holds the same instance', files(second => second)],
      ['is a flattened ref to it', files(() => ref('second'))],
    ])('when an earlier token %s', (_, together) => {
      test.each(formats)('$name still refers to the named token', ({ name, file, emitted }) => {
        expect(together.get(file)).toBe(apart.get(file)!);
        expect(emitted(together.get(file)!, `${wrapperType}-card`)).toHaveLength(1);

        const alias = aliases[name]?.(`${leafType}-second`);

        if (alias) {
          expect(JSON.stringify(emitted(together.get(file)!, `${wrapperType}-card`))).toContain(
            alias,
          );
        }
      });
    });
  });
});
