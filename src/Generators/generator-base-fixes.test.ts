import { describe, expect, test } from 'bun:test';

import { compileString } from 'sass';

import { composite, dp, group, ref, scale, theme, tokens } from '../builders.js';
import { ColorTransformPlugin, StripTypePrefixPlugin } from '../Plugins/index.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { LinearGradient } from '../TokenTypes/Gradient.js';
import { Typography } from '../TokenTypes/Typography.js';
import { CssVars } from './CssVars.js';
import { Dtcg } from './Dtcg.js';
import { Html } from './Html.js';
import { JavaScript } from './JavaScript.js';
import { Json } from './Json.js';
import { Scss } from './Scss.js';
import { ScssVars } from './ScssVars.js';
import { Storybook } from './Storybook.js';
import { TypeScript } from './TypeScript.js';
import { TypeScriptDeclarations } from './TypeScriptDeclarations.js';
import { cssValue } from './value-serializers.js';

const generators = () => [
  new CssVars(),
  new Scss(),
  new ScssVars({ filename: 'vars' }),
  new JavaScript(),
  new Json(),
];

describe('plugins run before stringification in every generator', () => {
  const shadows = group('shadow', { s: new BoxShadow('0 1px 2px #336699') });
  const set = tokens(
    shadows,
    group('border', { b: new Border('1px solid #336699') }),
    group('gradient', { g: new LinearGradient(90, ['#336699', '#ffffff']) }),
  );
  const dark = theme('dark', shadows, { s: new BoxShadow('0 1px 2px #ff0000') });
  const out = new Teikn({
    generators: generators(),
    plugins: [new ColorTransformPlugin({ type: 'hsl' })],
    themes: [dark],
  }).generateToStrings(set);

  test.each([...out.keys()])('%s emits hsl for nested colors', file => {
    const content = out.get(file)!;

    // shadow + border + gradient stop share #336699
    expect(content.match(/hsl\(210 50% 40%\)/g)?.length).toBeGreaterThanOrEqual(3);
    // gradient second stop and the dark mode value
    expect(content).toContain('hsl(0 0% 100%)');
    expect(content).toContain('hsl(0 100% 50%)');
    expect(content).not.toMatch(/rgb\(|#336699/);
  });

  test('covers all five generators', () => {
    expect(out.size).toBe(5);
  });
});

describe('emitted-name collisions throw', () => {
  const cases: [string, Token[]][] = [
    ['a-1 / a1', scale('spacing', { 'a-1': dp(6), a1: dp(60) })],
    ['blue-100 / blue100', group('color', { 'blue-100': '#00f', blue100: '#00e' })],
    ['textPrimary / text-primary', group('color', { textPrimary: '#000', 'text-primary': '#111' })],
  ];

  for (const [label, set] of cases) {
    test.each([CssVars, Scss, JavaScript, Json])(`${label}: %p`, Gen => {
      expect(() => new Teikn({ generators: [new Gen()] }).generateToStrings(set)).toThrow(
        new RegExp(`Generator \`${Gen.name}\` emits the name .* for two different tokens`),
      );
    });
  }

  test('names the generator, emitted name and both sources', () => {
    const set = scale('spacing', { 'a-1': dp(6), a1: dp(60) });

    expect(() => new Teikn({ generators: [new CssVars()] }).generateToStrings(set)).toThrow(
      'Generator `CssVars` emits the name `var(--spacing-a-1)` for two different tokens: ' +
        '`spacing.a-1` and `spacing.a1`.',
    );
  });

  test('a separator between two digits survives kebab-case, so 1-5 and 15 do not collide', () => {
    const set = scale('spacing', { '1-5': dp(6), '15': dp(60) });

    for (const Gen of [CssVars, Scss]) {
      const out = new Teikn({ generators: [new Gen()] }).generateToStrings(set);

      expect([...out.values()][0]).toMatch(/spacing-1-5'?:/);
      expect([...out.values()][0]).toMatch(/spacing-15'?:/);
    }

    for (const Gen of [JavaScript, Json]) {
      expect(() => new Teikn({ generators: [new Gen()] }).generateToStrings(set)).toThrow(
        /emits the name .* for two different tokens/,
      );
    }
  });

  test('same name and type across groups', () => {
    const set: Token[] = [
      { name: 'primary', type: 'color', value: '#111' },
      { name: 'primary', type: 'color', group: 'color', value: '#222' },
      { name: 'primary', type: 'color', group: 'brand', value: '#333' },
    ];

    for (const generator of generators()) {
      expect(() =>
        new Teikn({ generators: [generator], validate: false }).generateToStrings(set),
      ).toThrow('for two different tokens: `primary` and `color.primary`');
    }
  });

  test('ScssVars keeps names verbatim, so 1-5 and 15 do not collide', () => {
    const set = scale('spacing', { '1-5': dp(6), '15': dp(60) });
    const out = new Teikn({ generators: [new ScssVars()] }).generateToStrings(set);

    expect([...out.values()][0]).toContain('$spacing-1-5:');
  });
});

describe('plain border composite', () => {
  test('keeps a zero width', () => {
    expect(cssValue({ width: 0, style: 'solid', color: 'red' })).toBe('0 solid red');
  });
});

describe('group accessors reject two tokens with one short name', () => {
  // StripTypePrefixPlugin leaves `size` and `font-size`; the accessor strips
  // the type again, so both would be `font('size')`.
  const set = group('font', { size: '16px', 'font-size': '99px' });

  test.each([
    ['JavaScript', () => new JavaScript({ groups: true })],
    ['TypeScriptDeclarations', () => new TypeScriptDeclarations({ groups: true })],
    ['Scss', () => new Scss({ groups: true })],
    ['ScssVars', () => new ScssVars({ groups: true })],
  ])('%s', (_name, make) => {
    const teikn = new Teikn({ generators: [make()], plugins: [new StripTypePrefixPlugin()] });

    expect(() => teikn.generateToStrings(set)).toThrow(
      /tokens `size` and `font-size` are both `size` in the "font" group accessor/,
    );
  });

  test('without the plugin the short names differ and both resolve', () => {
    const out = new Teikn({ generators: [new JavaScript({ groups: true })] })
      .generateToStrings(set)
      .get('tokens.mjs')!;

    expect(out).toContain('size: tokens.fontSize,');
    expect(out).toContain("'font-size': tokens.fontFontSize,");
  });
});

describe('an empty prefix is no prefix', () => {
  const set: Token[] = [{ name: 'color-primary', type: 'color', value: '#06c' }];

  test.each<[string, string | string[]]>([
    ["''", ''],
    ["['']", ['']],
  ])('prefix: %s', (_label, prefix) => {
    expect(new CssVars({ prefix }).generate(set)).toContain('  --color-primary: #06c;');
    expect(new Scss({ prefix }).generate(set)).toContain("  'color-primary': #06c,");
    expect(new ScssVars({ prefix }).generate(set)).toContain('$color-primary: #06c;');
  });

  test('an empty segment among others is skipped', () => {
    expect(new CssVars({ prefix: ['ds', ''] }).generate(set)).toContain(
      '  --ds-color-primary: #06c;',
    );
  });
});

describe('nameTransformer passed as undefined keeps its default', () => {
  const set: Token[] = [{ name: 'color-text-primary', type: 'color', value: '#111' }];

  test.each([
    ['CssVars', CssVars],
    ['Scss', Scss],
    ['ScssVars', ScssVars],
    ['JavaScript', JavaScript],
    ['Json', Json],
    ['TypeScriptDeclarations', TypeScriptDeclarations],
    ['TypeScript', TypeScript],
    ['Html', Html],
    ['Storybook', Storybook],
  ])('%s', (_name, Gen) => {
    const files = (options: object) => [...new Gen(options).generateFiles(set)];

    // `importPath` is read by Storybook only, which has no sibling generator here.
    const base = { version: 'test', importPath: './tokens.mjs' };

    expect(files({ ...base, nameTransformer: undefined })).toEqual(files(base));
  });
});

describe('a standalone font-weight keyword is emitted as CSS can read it', () => {
  const weights: Token[] = [
    { name: 'semi', type: 'font-weight', value: 'semi-bold', modes: { dense: 'extra-bold' } },
    { name: 'strong', type: 'font-weight', value: 'bold' },
    { name: 'label', type: 'font-family', value: 'medium' },
  ];
  const files = new Teikn({
    generators: [
      new CssVars(),
      new Scss(),
      new ScssVars({ filename: 'vars' }),
      new JavaScript(),
      new Json(),
      new Dtcg(),
    ],
  }).generateToStrings(weights);

  test('DTCG-only keywords become their number, in the value and in modes', () => {
    expect(files.get('tokens.css')).toContain('--font-weight-semi: 600;');
    expect(files.get('tokens.css')).toContain('--font-weight-semi: 800;');
    expect(files.get('vars.scss')).toContain('$font-weight-semi: 600;');
    expect(files.get('tokens.scss')).toMatch(/'font-weight-semi': 600,/);
    expect(files.get('tokens.mjs')).toMatch(/fontWeightSemi: 600,/);
    expect(files.get('tokens.json')).toMatch(/"value": 600\b/);

    for (const [name, text] of files) {
      if (name !== 'tokens.tokens.json') {
        expect(text).not.toContain('semi-bold');
      }
    }
  });

  test('CSS keywords and other token types are left as written', () => {
    expect(files.get('tokens.css')).toContain('--font-weight-strong: bold;');
    expect(files.get('tokens.css')).toContain('--font-family-label: medium;');
  });

  test('DTCG output keeps the keyword', () => {
    expect(files.get('tokens.tokens.json')).toContain('"semi-bold"');
  });
});

describe('ColorTransformPlugin hex reaches colors inside composites', () => {
  const pink = '#ffd1df';
  const nested: Token[] = [
    { name: 'a', type: 'color', value: pink },
    { name: 's', type: 'shadow', value: new BoxShadow(`0 1px 2px ${pink}`) },
    { name: 'b', type: 'border', value: new Border(`1px solid ${pink}`) },
    { name: 'g', type: 'gradient', value: new LinearGradient(90, [pink, '#000000']) },
  ];
  const run = (type: 'hex' | 'hex3' | 'named') =>
    new Teikn({
      generators: [new CssVars(), new Scss(), new ScssVars({ filename: 'vars' }), new JavaScript()],
      plugins: [new ColorTransformPlugin({ type })],
    }).generateToStrings(nested);

  test('hex: no rgb() is left in any generator', () => {
    const files = run('hex');

    expect(files.get('tokens.css')).toContain(`--shadow-s: 0 1px 2px ${pink};`);
    expect(files.get('tokens.css')).toContain(`--border-b: 1px solid ${pink};`);
    expect(files.get('tokens.css')).toContain(`linear-gradient(to right, ${pink}, #000000)`);

    for (const text of files.values()) {
      expect(text).not.toContain('rgb(');
    }
  });

  test('hex3 and named reach them too', () => {
    expect(run('hex3').get('tokens.css')).toContain(`linear-gradient(to right, ${pink}, #000)`);
    expect(run('named').get('tokens.css')).toContain(
      'linear-gradient(to right, rgb(255 209 223), black)',
    );
  });

  test('a color keeps its print format through a copy, and loses it when changed', () => {
    const hex = new Color(pink).withFormat('hex');

    expect(String(hex)).toBe(pink);
    expect(String(new Color(hex))).toBe(pink);
    expect(JSON.stringify(hex)).toBe(`"${pink}"`);
    expect(String(hex.setAlpha(0.5))).toBe('rgb(255 209 223 / 0.5)');
  });
});

const everyGenerator = () => [
  new CssVars(),
  new Scss(),
  new ScssVars({ filename: 'vars' }),
  new JavaScript(),
  new TypeScriptDeclarations(),
  new Json(),
  new Html(),
  new Storybook(),
  new Dtcg(),
];

describe('a font stack is printed from its list of family names', () => {
  const families = group('font-family', {
    stack: {
      value: ['Helvetica Neue', 'Font 2', 'sans-serif'],
      modes: { dense: ['Exo 2', 'serif'] },
    },
    quoted: { value: ['"Roboto Condensed"', 'sans-serif'] },
    written: '"Roboto Condensed", sans-serif',
    bare: 'Source Sans 3',
  });
  const set = tokens(
    families,
    group('typography', {
      body: new Typography({ fontFamily: 'Source Sans 3', fontSize: dp(16), fontWeight: 400 }),
      exo: new Typography({ fontFamily: ['Exo 2', 'sans-serif'], fontSize: dp(16) }),
    }),
    composite('typography', {
      plain: { fontFamily: ['Exo 2', 'sans-serif'] as unknown as string, fontSize: '1rem' },
    }),
    group('button', { font: ref('font-family.stack') }),
    // Not a font type: the list is left alone.
    group('other', { list: { value: ['a b', 'c'] } }),
  );
  const files = new Teikn({
    generators: everyGenerator(),
    themes: [theme('dark', families, { stack: ['Font 3', 'serif'] })],
  }).generateToStrings(set);
  const file = (name: string): string => files.get(name)!;

  test('M7: a font-family list is comma-joined, quoting a name CSS cannot read bare', () => {
    expect(file('tokens.css')).toContain(
      '--font-family-stack: Helvetica Neue, "Font 2", sans-serif;',
    );
    expect(file('tokens.css')).toContain('--font-family-stack: "Exo 2", serif;');
    expect(file('tokens.css')).toContain('--font-family-stack: "Font 3", serif;');
    expect(file('tokens.css')).toContain('--font-family-quoted: "Roboto Condensed", sans-serif;');
    expect(file('vars.scss')).toContain(
      '$font-family-stack: Helvetica Neue, "Font 2", sans-serif;',
    );
    expect(file('vars.scss')).toContain('$font-family-stack-dense: "Exo 2", serif;');
    expect(file('tokens.scss')).toContain(
      `'font-family-stack': (Helvetica Neue, "Font 2", sans-serif),`,
    );
    expect(file('tokens.mjs')).toContain(
      `fontFamilyStack: 'Helvetica Neue, "Font 2", sans-serif',`,
    );
    expect(file('tokens.mjs')).toContain(`fontFamilyStack: '"Exo 2", serif',`);
    expect(file('tokens.d.mts')).toContain(
      `readonly fontFamilyStack: 'Helvetica Neue, "Font 2", sans-serif';`,
    );
    expect(JSON.parse(file('tokens.json')).fontFamilyStack).toMatchObject({
      value: 'Helvetica Neue, "Font 2", sans-serif',
      modes: { dense: '"Exo 2", serif', dark: '"Font 3", serif' },
    });
    expect(file('tokens.html')).toContain(
      'style="font-family:Helvetica Neue, &quot;Font 2&quot;, sans-serif"',
    );
    // A token of another type that refers to the stack gets the same CSS.
    expect(file('tokens.css')).toContain('--button-font: Helvetica Neue, "Font 2", sans-serif;');
    expect(file('tokens.css')).toContain('--button-font: "Exo 2", serif;');
    expect(file('tokens.mjs')).toContain(`buttonFont: 'Helvetica Neue, "Font 2", sans-serif',`);
    expect(file('tokens.stories.tsx')).toContain(`'dense': "\\"Exo 2\\", serif"`);
  });

  test('M7: Sass reads the list as a font stack', () => {
    const { css } = compileString(`${file('vars.scss')}\n.a { font-family: $font-family-stack; }`);

    expect(css).toContain('font-family: Helvetica Neue, "Font 2", sans-serif;');
    expect(() => compileString(file('tokens.scss'))).not.toThrow();
  });

  test('M2: a typography quotes a family CSS cannot read bare', () => {
    for (const name of ['tokens.css', 'tokens.scss', 'vars.scss', 'tokens.mjs', 'tokens.d.mts']) {
      expect(file(name)).toContain('400 1rem "Source Sans 3"');
      expect(file(name)).toContain('1rem "Exo 2", sans-serif');
    }

    const json = JSON.parse(file('tokens.json'));

    expect(json.typographyBody.value).toBe('400 1rem "Source Sans 3"');
    expect(json.typographyPlain.value.fontFamily).toBe('"Exo 2", sans-serif');
    expect(file('tokens.mjs')).toContain(String.raw`{"fontFamily":"\"Exo 2\", sans-serif"`);
    expect(file('tokens.html')).toContain('style="font-family:&quot;Source Sans 3&quot;;');
    expect(file('tokens.html')).toContain('style="font-family:&quot;Exo 2&quot;, sans-serif;');
    expect(file('tokens.html')).not.toContain('Exo 2,sans-serif');
  });

  test('a font-family string is emitted exactly as written, and other lists are untouched', () => {
    expect(file('tokens.css')).toContain('--font-family-written: "Roboto Condensed", sans-serif;');
    expect(file('tokens.css')).toContain('--font-family-bare: Source Sans 3;');
    expect(file('tokens.css')).toContain('--other-list: a b c;');
    expect(file('tokens.mjs')).toContain('otherList: ["a b","c"],');
  });

  test('H2: DTCG gets unquoted names, a list for a stack and a string for one family', () => {
    const doc = JSON.parse(file('tokens.tokens.json'));
    const condensed = ['Roboto Condensed', 'sans-serif'];

    expect(doc['font-family-stack'].$value).toEqual(['Helvetica Neue', 'Font 2', 'sans-serif']);
    expect(doc['font-family-stack'].$extensions.mode).toEqual({
      dense: ['Exo 2', 'serif'],
      dark: ['Font 3', 'serif'],
    });
    expect(doc['font-family-quoted'].$value).toEqual(condensed);
    expect(doc['font-family-written'].$value).toEqual(condensed);
    expect(doc['font-family-bare'].$value).toBe('Source Sans 3');
    expect(doc['typography-body'].$value.fontFamily).toBe('Source Sans 3');
    expect(doc['typography-exo'].$value.fontFamily).toEqual(['Exo 2', 'sans-serif']);
    expect(doc['typography-plain'].$value.fontFamily).toEqual(['Exo 2', 'sans-serif']);
  });
});

describe('a font-weight keyword reads as its number wherever CSS will see it', () => {
  const weights = group('font-weight', { strong: 'semi-bold', top: 'black' });
  const set = tokens(
    weights,
    group('button', {
      weight: ref('font-weight.strong'),
      text: '{font-weight.strong}',
      linked: ref('font-weight.strong', { link: true }),
    }),
    group('font-weight', { alias: ref('strong') }),
    composite('typography', {
      plain: { fontFamily: 'Inter', fontSize: '12px', fontWeight: 'semi-bold' },
      refd: { fontFamily: 'Inter', fontSize: '12px', fontWeight: '{font-weight.strong}' },
    }),
  );
  const files = new Teikn({
    generators: everyGenerator(),
    themes: [theme('dark', weights, { strong: 'heavy' })],
  }).generateToStrings(set);
  const file = (name: string): string => files.get(name)!;

  test('H3: no generator but DTCG emits the keyword', () => {
    for (const [name, text] of files) {
      if (name !== 'tokens.tokens.json') {
        expect([name, text.match(/.*(?:semi-bold|heavy|black).*/)?.[0]]).toEqual([name, undefined]);
      }
    }
  });

  test('H3: a reference from another type is the number, in the value and in a mode', () => {
    expect(file('tokens.css')).toContain('--button-weight: 600;');
    expect(file('tokens.css')).toContain('--button-text: 600;');
    expect(file('tokens.css')).toContain('--button-weight: 900;');
    expect(file('tokens.css')).toContain('--button-linked: var(--font-weight-strong);');
    expect(file('vars.scss')).toContain('$button-weight: 600;');
    expect(file('vars.scss')).toContain('$button-weight-dark: 900;');
    expect(file('tokens.scss')).toContain(`'button-text': 600,`);
    expect(file('tokens.mjs')).toContain('buttonWeight: 600,');
    expect(file('tokens.mjs')).toContain('buttonLinked: 600,');
    expect(file('tokens.mjs')).toContain('buttonLinked: 900,');
    expect(file('tokens.d.mts')).toContain('readonly buttonLinked: 600;');
    expect(JSON.parse(file('tokens.json')).buttonLinked).toMatchObject({
      value: 600,
      modes: { dark: 900 },
    });
  });

  test('H3: a plain typography composite holds the number', () => {
    expect(file('tokens.css')).toContain('--typography-plain: 600 12px Inter;');
    expect(file('tokens.css')).toContain('--typography-refd: 600 12px Inter;');
    expect(file('tokens.mjs')).toContain('"fontWeight":600}');
    expect(file('tokens.d.mts')).toContain('readonly fontWeight: 600 }');
    expect(JSON.parse(file('tokens.json')).typographyPlain.value.fontWeight).toBe(600);
  });

  test('H3: Html shows and applies the number', () => {
    expect(file('tokens.html')).toContain('style="font-weight:600"');
    expect(file('tokens.html')).toContain('font-size:12px;font-weight:600"');
  });

  test('DTCG keeps each keyword where it was authored', () => {
    const doc = JSON.parse(file('tokens.tokens.json'));

    expect(doc['font-weight-strong'].$value).toBe('semi-bold');
    expect(doc['font-weight-strong'].$extensions.mode).toEqual({ dark: 'heavy' });
    expect(doc['font-weight-alias'].$value).toBe('semi-bold');
    expect(doc['typography-plain'].$value.fontWeight).toBe('semi-bold');
    expect(doc['button-linked'].$value).toBe('{font-weight-strong}');
  });
});

describe('a plain typography composite prints as the font shorthand', () => {
  const plain = composite('typography', {
    body: {
      fontFamily: ['Source Sans 3', 'sans-serif'],
      fontSize: '1rem',
      fontWeight: 'semi-bold',
      lineHeight: 1.5,
      letterSpacing: 'normal',
    },
    small: { fontSize: '12px', fontFamily: 'Inter' },
    odd: { fontFamily: 'Inter', fontSize: '12px', textDecoration: 'underline' },
  });
  const files = new Teikn({
    generators: [new CssVars(), new Scss(), new ScssVars({ filename: 'vars' }), new JavaScript()],
  }).generateToStrings(plain);

  test('in the order CSS reads, whatever order the fields were written in', () => {
    const body = '600 1rem/1.5 "Source Sans 3", sans-serif';

    expect(files.get('tokens.css')).toContain(`--typography-body: ${body};`);
    expect(files.get('tokens.css')).toContain('--typography-small: 12px Inter;');
    expect(files.get('vars.scss')).toContain(body);
    expect(files.get('tokens.scss')).toContain(body);
  });

  test('a field the shorthand cannot carry leaves the value as it was', () => {
    expect(files.get('tokens.css')).toContain('--typography-odd: Inter 12px underline;');
  });

  test('JavaScript keeps the object', () => {
    expect(files.get('tokens.mjs')).toContain('"lineHeight":1.5');
  });
});

describe('ScssVars names follow the name transformer, as Scss and CssVars do', () => {
  const colors = group('color', { textPrimary: '#111', 'surface-2': '#fff' });
  const dark = theme('dark', colors, { textPrimary: '#eee' });
  const out = (generator: ScssVars) =>
    new Teikn({ generators: [generator], themes: [dark] })
      .generateToStrings(colors)
      .get('vars.scss')!;

  test('a camelCase token name is kebab-cased by default, mode suffix included', () => {
    const scss = out(new ScssVars({ filename: 'vars' }));

    expect(scss).toContain('$color-text-primary: #111;');
    expect(scss).toContain('$color-text-primary-dark: #eee;');
    expect(scss).toContain('$color-surface-2: #fff;');
    expect(scss).not.toContain('textPrimary');
  });

  test('an explicit nameTransformer is applied', () => {
    const scss = out(new ScssVars({ filename: 'vars', nameTransformer: (s: string) => s }));

    expect(scss).toContain('$color-textPrimary: #111;');
  });
});
