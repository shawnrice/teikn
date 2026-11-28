import { describe, expect, test } from 'bun:test';

import { composite, group } from '../builders.js';
import { testOpts } from '../fixtures/testOpts.js';
import { applyPlugin } from '../Generators/Generator.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import type { ColorFormat } from '../TokenTypes/Color/types.js';
import { GradientList, LinearGradient, RadialGradient } from '../TokenTypes/Gradient.js';
import { ColorTransformPlugin } from './ColorTransformPlugin.js';

describe('ColorTransformPlugin', () => {
  const makeToken = (name: string, value: unknown): Token => ({ name, type: 'color', value });

  test('tokenType matches every type (colors can be nested in composites)', () => {
    const plugin = new ColorTransformPlugin({ type: 'hex' });
    expect(plugin.tokenType).toBeInstanceOf(RegExp);
    expect((plugin.tokenType as RegExp).test('shadow')).toBe(true);
    expect((plugin.tokenType as RegExp).test('color')).toBe(true);
  });

  test('transforms a color string to the specified format', () => {
    const plugin = new ColorTransformPlugin({ type: 'rgb' });
    const token = makeToken('primary', '#ff0000');
    const result = plugin.transform(token);
    expect(result.value).toBe('rgb(255 0 0)');
  });

  test('transforms a Color instance to the specified format', () => {
    const plugin = new ColorTransformPlugin({ type: 'hex' });
    const token = makeToken('primary', new Color(255, 0, 0));
    const result = plugin.transform(token);
    expect(result.value).toBe('#ff0000');
  });

  test('passes ref strings through unchanged', () => {
    const plugin = new ColorTransformPlugin({ type: 'hex' });
    const token = makeToken('alias', '{primary}');
    const result = plugin.transform(token);
    expect(result).toBe(token);
    expect(result.value).toBe('{primary}');
  });

  test('passes nested ref strings through unchanged', () => {
    const plugin = new ColorTransformPlugin({ type: 'rgb' });
    const token = makeToken('alias', '{colors.primary.500}');
    const result = plugin.transform(token);
    expect(result).toBe(token);
  });

  describe('colors nested in composites', () => {
    test('re-bases a color inside a BoxShadow into the target space', () => {
      const plugin = new ColorTransformPlugin({ type: 'hsl' });
      const shadow = new BoxShadow({ offsetY: 2, blur: 8, color: new Color(255, 0, 0) });
      const result = plugin.transform({ name: 'card', type: 'shadow', value: shadow });
      const { color } = result.value as BoxShadow;
      expect(color).toBeInstanceOf(Color);
      expect(String(color)).toBe('hsl(0 100% 50%)');
    });

    test('re-bases a color inside a Border', () => {
      const plugin = new ColorTransformPlugin({ type: 'rgb' });
      const border = new Border({
        width: '1px',
        style: 'solid',
        color: new Color('hsl(0 100% 50%)'),
      });
      const result = plugin.transform({ name: 'edge', type: 'border', value: border });
      expect(String((result.value as Border).color)).toBe('rgb(255 0 0)');
    });

    test('re-bases gradient stop colors', () => {
      const plugin = new ColorTransformPlugin({ type: 'rgb' });
      const grad = new LinearGradient(180, [
        [new Color('hsl(0 100% 50%)'), '0%'],
        [new Color('hsl(240 100% 50%)'), '100%'],
      ]);
      const result = plugin.transform({ name: 'sweep', type: 'gradient', value: grad });
      const { stops } = result.value as LinearGradient;
      expect(String(stops[0]!.color)).toBe('rgb(255 0 0)');
      expect(String(stops[1]!.color)).toBe('rgb(0 0 255)');
    });

    test('leaves an unresolved ref color inside a shadow untouched', () => {
      const plugin = new ColorTransformPlugin({ type: 'rgb' });
      const shadow = new BoxShadow({ offsetY: 2, blur: 8, color: '{ink}' });
      const result = plugin.transform({ name: 'card', type: 'shadow', value: shadow });
      expect((result.value as BoxShadow).color).toBe('{ink}');
    });

    test('leaves non-color tokens unchanged (referential identity)', () => {
      const plugin = new ColorTransformPlugin({ type: 'rgb' });
      const token: Token = { name: 'size', type: 'dimension', value: '16px' };
      expect(plugin.transform(token)).toBe(token);
    });
  });

  test('hex carries alpha, so nothing is reported as lost', () => {
    const shadow = new BoxShadow({ offsetY: 2, blur: 8, color: new Color(0, 0, 0, 0.5) });
    const tokens: Token[] = [
      makeToken('fade', 'rgb(255 0 0 / 0.5)'),
      { name: 'card', type: 'shadow', value: shadow },
    ];

    for (const type of ['hex', 'hex3'] as const) {
      const teikn = new Teikn({ generators: [], plugins: [new ColorTransformPlugin({ type })] });

      expect(teikn.audit(tokens)).toEqual([]);
    }

    const plugin = new ColorTransformPlugin({ type: 'hex' });

    expect(plugin.transform(tokens[0]!).value).toBe('#ff000080');
    expect(String(plugin.transform(tokens[1]!).value)).toBe('0 2px 8px #00000080');
  });
});

describe('ColorTransformPlugin keywords', () => {
  const plugin = new ColorTransformPlugin({ type: 'hsl' });

  test.each(['currentColor', 'inherit', 'initial', 'unset', 'revert', 'CURRENTCOLOR'])(
    'passes %s through untouched',
    value => {
      const token: Token = { name: 'c', type: 'color', value };
      expect(plugin.transform(token)).toBe(token);
    },
  );

  test('passes keyword mode values through and still converts colors', () => {
    const token: Token = {
      name: 'c',
      type: 'color',
      value: '#ff0000',
      modes: { dark: 'inherit', hc: '#00ff00' },
    };
    const result = applyPlugin(plugin, token);
    expect(result.value).toBe('hsl(0 100% 50%)');
    expect(result.modes).toEqual({ dark: 'inherit', hc: 'hsl(120 100% 50%)' });
  });

  test('a value that is not a parseable color passes through untouched', () => {
    const token: Token = { name: 'color-bad', type: 'color', value: 'not-a-color' };
    expect(applyPlugin(plugin, token).value).toBe('not-a-color');
  });
});

const outputs = ({ tokens, type }: { tokens: Token[]; type?: ColorFormat }): string[] => {
  const { CssVars, Scss, ScssVars, JavaScript, Json, Dtcg } = Teikn.generators;
  const generators = [
    new CssVars(testOpts),
    new Scss(testOpts),
    new ScssVars({ ...testOpts, filename: 'vars' }),
    new JavaScript(testOpts),
    new Json(testOpts),
    new Dtcg(testOpts),
  ];
  const plugins = [new ColorTransformPlugin({ type })];

  return [...new Teikn({ generators, plugins }).generateToStrings(tokens).values()];
};

describe('ColorTransformPlugin keeps a gradient as authored', () => {
  const GRADIENTS = [
    'linear-gradient(to top right, rgb(255 0 0), rgb(0 0 255))',
    'linear-gradient(to right, rgb(255 0 0), rgb(0 0 255))',
    'linear-gradient(33deg, rgb(255 0 0), rgb(0 0 255))',
    'radial-gradient(circle closest-side at 10% 20%, rgb(255 0 0), rgb(0 0 255))',
  ];
  const prelude = (css: string): string => css.slice(0, css.indexOf(', '));

  test.each(GRADIENTS)('%s with no type', css => {
    const value = css.startsWith('linear') ? new LinearGradient(css) : new RadialGradient(css);
    const result = new ColorTransformPlugin({}).transform({ name: 'g', type: 'gradient', value });

    expect(String(result.value)).toBe(css);
  });

  test.each(GRADIENTS)('%s keeps its direction when colors are converted', css => {
    const value = css.startsWith('linear') ? new LinearGradient(css) : new RadialGradient(css);
    const plugin = new ColorTransformPlugin({ type: 'hex' });
    const result = plugin.transform({ name: 'g', type: 'gradient', value });
    const list = plugin.transform({
      name: 'g',
      type: 'gradient',
      value: new GradientList([value]),
    });

    expect(String(result.value)).toBe(`${prelude(css)}, #ff0000, #0000ff)`);
    expect(String(list.value)).toBe(`${prelude(css)}, #ff0000, #0000ff)`);
  });

  test('a corner keyword reaches every generator that prints the direction', () => {
    const tokens = group('gradient', { g: new LinearGradient(GRADIENTS[0]!) });
    const [css, scss, scssVars, js, json] = outputs({ tokens });

    for (const output of [css, scss, scssVars, js, json]) {
      expect(output).toContain('linear-gradient(to top right, ');
      expect(output).not.toContain('45deg');
    }
  });
});

describe('ColorTransformPlugin: a nested color is the same color as a standalone one', () => {
  const FORMATS = [
    'rgb rgba hex hex3 hsl hsla named',
    'xyz xyza lab laba lch lcha oklab oklaba oklch oklcha native',
  ]
    .join(' ')
    .split(' ') as ColorFormat[];
  const SOURCES = [
    'rgb(51 102 153)',
    'rgb(51 102 153 / 0.5)',
    'oklch(0.7 0.3 150)',
    'oklch(0.7 0.3 150 / 0.5)',
  ];
  const cases = FORMATS.flatMap(type => SOURCES.map(source => [type, source] as const));

  test.each(cases)('%s from %s', (type, source) => {
    const color = () => new Color(source);
    const tokens = [
      ...group('color', { c: color() }),
      ...group('border', { b: new Border({ width: '1px', style: 'solid', color: color() }) }),
      ...group('shadow', { s: new BoxShadow({ offsetY: 2, blur: 8, color: color() }) }),
      ...group('gradient', { g: new LinearGradient(90, [{ color: color() }, { color: color() }]) }),
    ];
    const all = outputs({ tokens, type });
    const text = color().toString(type);

    for (const output of all.slice(0, 5)) {
      expect(output.split(text).length - 1).toBeGreaterThanOrEqual(5);
    }

    const dtcg = JSON.parse(all[5]!);
    const standalone = dtcg['color-c'].$value;

    expect(standalone.colorSpace).toBeDefined();
    expect(dtcg['border-b'].$value.color).toEqual(standalone);
    expect(dtcg['shadow-s'].$value.color).toEqual(standalone);
    expect(dtcg['gradient-g'].$value.map((s: { color: unknown }) => s.color)).toEqual([
      standalone,
      standalone,
    ]);
  });
});

describe('ColorTransformPlugin reaches a Color held in a plain composite field', () => {
  const card = () => ({ width: '1px', style: 'solid', color: new Color(0, 0, 0, 0.4) });

  test('converts the Color instance and leaves strings alone', () => {
    const plugin = new ColorTransformPlugin({ type: 'hsl' });
    const result = plugin.transform({ name: 'card', type: 'border', value: card() });
    const strings: Token = { name: 'x', type: 'border', value: { ...card(), color: '#ff0000' } };

    expect(String((result.value as { color: Color }).color)).toBe('hsl(0 0% 0% / 0.4)');
    expect((result.value as { width: string }).width).toBe('1px');
    expect(plugin.transform(strings)).toBe(strings);
  });

  test('in every generator', () => {
    const tokens = composite('border', { card: card() });
    const all = outputs({ tokens, type: 'hsl' });

    for (const output of all.slice(0, 5)) {
      expect(output).toContain('hsl(0 0% 0% / 0.4)');
    }

    expect(JSON.parse(all[5]!)['border-card'].$value.color).toMatchObject({
      colorSpace: 'hsl',
      alpha: 0.4,
    });
  });
});
