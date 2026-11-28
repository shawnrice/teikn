import { describe, expect, test } from 'bun:test';

import { group, ref } from '../builders.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Color } from '../TokenTypes/Color/index.js';
import { ContrastValidatorPlugin } from './ContrastValidatorPlugin.js';

describe('ContrastValidatorPlugin', () => {
  const makeToken = (name: string, value: string | Color): Token => ({
    name,
    type: 'color',
    value,
  });

  test('tokenType and outputType', () => {
    const plugin = new ContrastValidatorPlugin({ pairs: [] });
    expect(plugin.tokenType).toBe('color');
    expect(plugin.outputType.test('css')).toBe(true);
  });

  test('transform returns token unchanged', () => {
    const plugin = new ContrastValidatorPlugin({ pairs: [] });
    const token = makeToken('fg', '#000');
    expect(plugin.transform(token)).toBe(token);
  });

  test('passes when contrast ratio meets AA threshold', () => {
    const plugin = new ContrastValidatorPlugin({ pairs: [{ foreground: 'fg', background: 'bg' }] });
    const tokens = [makeToken('fg', '#000000'), makeToken('bg', '#ffffff')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('reports error when contrast ratio is below AA threshold', () => {
    const plugin = new ContrastValidatorPlugin({ pairs: [{ foreground: 'fg', background: 'bg' }] });
    const tokens = [makeToken('fg', '#777777'), makeToken('bg', '#888888')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('warning');
    expect(issues[0]!.message).toContain('WCAG AA');
    expect(issues[0]!.message).toContain('4.5:1');
  });

  test('uses AAA threshold when specified', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [{ foreground: 'fg', background: 'bg', level: 'AAA' }],
    });
    // Black on medium gray — passes AA (4.5:1) but fails AAA (7:1)
    const tokens = [makeToken('fg', '#000000'), makeToken('bg', '#767676')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain('WCAG AAA');
    expect(issues[0]!.message).toContain('7:1');
  });

  test('uses custom minRatio when specified', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [{ foreground: 'fg', background: 'bg' }],
      minRatio: 3,
    });
    // A pair that meets 3:1 but not 4.5:1
    const tokens = [makeToken('fg', '#767676'), makeToken('bg', '#ffffff')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('a custom minRatio is not called a WCAG level', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [{ foreground: 'fg', background: 'bg' }],
      minRatio: 3,
    });
    const issues = plugin.audit([makeToken('fg', '#999999'), makeToken('bg', '#ffffff')]);

    expect(issues.map(({ message }) => message)).toEqual([
      'Contrast ratio 2.85:1 between "fg" and "bg" is below the required ratio of 3:1',
    ]);
  });

  test('reports error when foreground token is not found', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [{ foreground: 'missing-fg', background: 'bg' }],
    });
    const tokens = [makeToken('bg', '#fff')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('warning');
    expect(issues[0]!.message).toContain('not found');
  });

  test('reports error when background token is not found', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [{ foreground: 'fg', background: 'missing-bg' }],
    });
    const tokens = [makeToken('fg', '#000')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain('not found');
  });

  test('works with Color instances as values', () => {
    const plugin = new ContrastValidatorPlugin({ pairs: [{ foreground: 'fg', background: 'bg' }] });
    const tokens = [makeToken('fg', new Color('#000000')), makeToken('bg', new Color('#ffffff'))];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('checks multiple pairs', () => {
    const plugin = new ContrastValidatorPlugin({
      pairs: [
        { foreground: 'fg', background: 'bg' },
        { foreground: 'low-fg', background: 'low-bg' },
      ],
    });
    const tokens = [
      makeToken('fg', '#000000'),
      makeToken('bg', '#ffffff'),
      makeToken('low-fg', '#aaaaaa'),
      makeToken('low-bg', '#bbbbbb'),
    ];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.token).toBe('low-fg');
  });
});

describe('ContrastValidatorPlugin lookups', () => {
  const pair = (foreground: string, background: string) =>
    new ContrastValidatorPlugin({ pairs: [{ foreground, background }] });

  test('Teikn.audit resolves alias tokens before auditing', () => {
    const tokens = group('color', {
      black: '#000',
      white: '#fff',
      grey: '#aaa',
      text: ref('black'),
      muted: ref('grey'),
      bg: ref('white'),
    });
    expect(new Teikn({ plugins: [pair('text', 'bg')] }).audit(tokens)).toEqual([]);

    const issues = new Teikn({ plugins: [pair('muted', 'bg')] }).audit(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain('Contrast ratio 2.32:1');
  });

  test('prefers the color token when a bare name is shared with another type', () => {
    const tokens = [
      ...group('color', { primary: '#000', bg: '#fff' }),
      ...group('spacing', { primary: '4px' }),
    ];
    expect(pair('primary', 'bg').audit(tokens)).toEqual([]);
  });

  test('accepts qualified and prefixed names', () => {
    const tokens = [
      ...group('color', { primary: '#000', bg: '#fff' }),
      { name: 'primary', type: 'color', group: 'brand', value: '#fefefe' },
    ];
    expect(pair('color.primary', 'color-bg').audit(tokens)).toEqual([]);
    expect(pair('brand.primary', 'bg').audit(tokens)).toHaveLength(1);
  });

  test('reports an ambiguous name instead of picking one', () => {
    const tokens = [
      ...group('color', { primary: '#000', bg: '#fff' }),
      { name: 'primary', type: 'color', group: 'brand', value: '#fefefe' },
    ];
    expect(pair('primary', 'bg').audit(tokens)).toEqual([
      {
        severity: 'warning',
        token: 'primary',
        message:
          'Foreground token "primary" is ambiguous — matches color.primary, brand.primary. Use a qualified name.',
      },
    ]);
  });
});

describe('ContrastValidatorPlugin options', () => {
  const pair = { foreground: 'fg', background: 'bg' };

  test.each([
    ['a null pair', { pairs: [null] }, 'pairs'],
    ['a pair without names', { pairs: [{ foreground: 'fg' }] }, 'pairs'],
    ['a lowercase level', { pairs: [{ ...pair, level: 'aa' }] }, 'level'],
    ['a NaN minRatio', { pairs: [pair], minRatio: NaN }, 'minRatio'],
    ['a minRatio below 1', { pairs: [pair], minRatio: 0 }, 'minRatio'],
  ])('rejects %s in the constructor', (_label, options, option) => {
    expect(() => new ContrastValidatorPlugin(options as never)).toThrow(
      new RegExp(`ContrastValidatorPlugin: .*\`${option}\``),
    );
  });
});

describe('ContrastValidatorPlugin alpha', () => {
  const plugin = new ContrastValidatorPlugin({ pairs: [{ foreground: 'fg', background: 'bg' }] });
  const audit = (fg: string, bg: string) =>
    plugin.audit([
      { name: 'fg', type: 'color', value: fg },
      { name: 'bg', type: 'color', value: bg },
    ]);

  test('a translucent foreground is measured as it renders on the background', () => {
    expect(audit('rgb(0 0 0 / 0.05)', '#fff')[0]!.message).toContain('Contrast ratio 1.12:1');
    expect(audit('transparent', '#fff')[0]!.message).toContain('Contrast ratio 1:1');
    expect(audit('rgb(0 0 0 / 0.9)', '#fff')).toEqual([]);
  });

  test('a translucent background cannot be measured and is reported', () => {
    expect(audit('#000', 'rgb(255 255 255 / 0.5)')).toEqual([
      {
        severity: 'warning',
        token: 'fg',
        message:
          'Could not compute contrast between "fg" and "bg" — the background is translucent (alpha 0.5)',
      },
    ]);
  });
});
