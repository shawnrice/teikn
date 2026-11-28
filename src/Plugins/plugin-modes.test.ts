import { describe, expect, test } from 'bun:test';

import { group, ref, theme, tokens as merge } from '../builders.js';
import { testOpts } from '../fixtures/testOpts.js';
import { CssVars } from '../Generators/CssVars.js';
import { Json } from '../Generators/Json.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Color } from '../TokenTypes/Color/index.js';
import { AlphaMultiplyPlugin } from './AlphaMultiplyPlugin.js';
import { ColorTransformPlugin } from './ColorTransformPlugin.js';
import { ContrastValidatorPlugin } from './ContrastValidatorPlugin.js';
import { DeprecationPlugin } from './DeprecationPlugin.js';
import { MinFontSizePlugin } from './MinFontSizePlugin.js';
import { NameConventionPlugin } from './NameConventionPlugin.js';
import { PerceptualDistancePlugin } from './PerceptualDistancePlugin.js';
import type { Plugin } from './Plugin.js';
import { RemUnitPlugin } from './RemUnitPlugin.js';
import { TouchTargetPlugin } from './TouchTargetPlugin.js';

const opts = testOpts;

// ─── ColorTransformPlugin with modes ─────────────────────────

describe('ColorTransformPlugin with modes', () => {
  const plugin = new ColorTransformPlugin({ type: 'rgba' });

  test('transforms color values in modes', () => {
    const tokens: Token[] = [
      { name: 'bg', type: 'color', value: 'steelblue', modes: { dark: 'crimson' } },
    ];
    const output = new CssVars(opts).generate(tokens, [plugin]);
    expect(output).not.toContain('steelblue');
    expect(output).not.toContain('crimson');
    expect(output).toContain('rgba(');
  });

  test('transforms Color instances in modes', () => {
    const tokens: Token[] = [
      {
        name: 'bg',
        type: 'color',
        value: new Color('steelblue'),
        modes: { dark: new Color('crimson') },
      },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.bg.value).toContain('rgba(');
    expect(json.bg.modes.dark).toContain('rgba(');
  });

  test('handles multiple modes', () => {
    const tokens: Token[] = [
      {
        name: 'surface',
        type: 'color',
        value: '#ffffff',
        modes: { dark: '#1a1a1a', 'high-contrast': '#000000' },
      },
    ];
    const output = new CssVars(opts).generate(tokens, [plugin]);
    expect(output).not.toContain('#1a1a1a');
    expect(output).not.toContain('#000000');
  });
});

// ─── RemUnitPlugin with modes ────────────────────────────────

describe('RemUnitPlugin with modes', () => {
  const plugin = new RemUnitPlugin({ base: 16 });

  test('converts px to rem in mode values', () => {
    const tokens: Token[] = [
      { name: 'gap', type: 'spacing', value: '16px', modes: { dense: '8px' } },
    ];
    const output = new CssVars(opts).generate(tokens, [plugin]);
    expect(output).toContain('1rem');
    expect(output).toContain('0.5rem');
    expect(output).not.toContain('16px');
    expect(output).not.toContain('8px');
  });

  test('converts composite values with px in modes', () => {
    const tokens: Token[] = [
      {
        name: 'heading',
        type: 'typography',
        value: {
          fontFamily: 'Arial',
          fontSize: '32px',
          fontWeight: 700,
          lineHeight: 1.2,
          letterSpacing: '0',
        },
        modes: {
          mobile: {
            fontFamily: 'Arial',
            fontSize: '24px',
            fontWeight: 700,
            lineHeight: 1.2,
            letterSpacing: '0',
          },
        },
      },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.heading.value.fontSize).toBe('2rem');
    expect(json.heading.modes.mobile.fontSize).toBe('1.5rem');
  });

  test('leaves non-px values unchanged in modes', () => {
    const tokens: Token[] = [
      { name: 'gap', type: 'spacing', value: '1em', modes: { dense: '0.5em' } },
    ];
    const output = new CssVars(opts).generate(tokens, [plugin]);
    expect(output).toContain('1em');
    expect(output).toContain('0.5em');
  });
});

// ─── AlphaMultiplyPlugin with modes ──────────────────────────

describe('AlphaMultiplyPlugin with modes', () => {
  const plugin = new AlphaMultiplyPlugin({ background: '#ffffff' });

  test('flattens semi-transparent colors in modes', () => {
    const tokens: Token[] = [
      {
        name: 'overlay',
        type: 'color',
        value: 'rgb(0 0 0 / 0.5)',
        modes: { dark: 'rgb(255 255 255 / 0.5)' },
      },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    // Semi-transparent black on white → gray
    expect(json.overlay.value).not.toContain('0.5');
    // Semi-transparent white on white → white
    expect(json.overlay.modes.dark).not.toContain('0.5');
  });

  test('leaves fully opaque colors unchanged in modes', () => {
    const tokens: Token[] = [
      { name: 'bg', type: 'color', value: '#ff0000', modes: { dark: '#0000ff' } },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    // Opaque colors pass through unchanged
    expect(json.bg.modes.dark).toBe('#0000ff');
  });
});

// ─── DeprecationPlugin with modes ────────────────────────────

describe('DeprecationPlugin with modes', () => {
  const plugin = new DeprecationPlugin({ tokens: { oldColor: 'newColor' } });

  test('marks deprecated tokens that have modes', () => {
    const tokens: Token[] = [
      { name: 'oldColor', type: 'color', value: '#000', modes: { dark: '#fff' } },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.oldColor.deprecated).toBe(true);
    // Modes should survive
    expect(json.oldColor.modes.dark).toBe('#fff');
  });
});

// ─── NameConventionPlugin with modes ─────────────────────────

describe('NameConventionPlugin with modes', () => {
  test('transforms token name but preserves mode values', () => {
    const plugin = new NameConventionPlugin({ convention: 'camelCase' });
    const tokens: Token[] = [
      { name: 'my-color', type: 'color', value: '#000', modes: { dark: '#fff' } },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.myColor).toBeDefined();
    expect(json.myColor.modes.dark).toBe('#fff');
  });

  test('transforms mode keys to match convention', () => {
    const plugin = new NameConventionPlugin({ convention: 'camelCase' });
    const tokens: Token[] = [
      {
        name: 'surface',
        type: 'color',
        value: '#fff',
        modes: { 'high-contrast': '#000', 'color-blind': '#111' },
      },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.surface.modes.highContrast).toBe('#000');
    expect(json.surface.modes.colorBlind).toBe('#111');
    expect(json.surface.modes['high-contrast']).toBeUndefined();
  });

  test('transforms mode keys to kebab-case', () => {
    const plugin = new NameConventionPlugin({ convention: 'kebab-case' });
    const tokens: Token[] = [
      { name: 'surface', type: 'color', value: '#fff', modes: { darkMode: '#000' } },
    ];
    const output = new Json().generate(tokens, [plugin]);
    const json = JSON.parse(output);
    expect(json.surface.modes['dark-mode']).toBe('#000');
    expect(json.surface.modes.darkMode).toBeUndefined();
  });
});

// ─── Audits judge every mode ─────────────────────────────────

describe('audits judge every mode as well as the default', () => {
  const colors = group('color', { text: '#111', surface: '#fff', danger: '#d00', success: '#080' });
  const all = merge(colors, group('font-size', { sm: '14px' }), group('size', { tap: '48px' }));
  const dark = theme('dark', all, {
    text: '#222',
    surface: '#111',
    danger: '#a11',
    success: '#a21',
    sm: '8px',
    tap: '20px',
  });
  const audit = (plugins: Plugin[], themes = [dark]) =>
    new Teikn({ generators: [], themes, plugins }).audit(all).map(({ message }) => message);

  test('each audit reports a failure that only a theme mode has, labeled with the mode', () => {
    expect(
      audit([
        new ContrastValidatorPlugin({ pairs: [{ foreground: 'text', background: 'surface' }] }),
        new PerceptualDistancePlugin({ sets: [['danger', 'success']] }),
        new MinFontSizePlugin(),
        new TouchTargetPlugin(),
      ]),
    ).toEqual([
      '[mode "dark"] Contrast ratio 1.19:1 between "text" and "surface" is below WCAG AA threshold of 4.5:1',
      '[mode "dark"] Colors "danger" and "success" are very similar (ΔE = 2.14), minimum is 5',
      '[mode "dark"] Font size 8px (8px) is below minimum of 12px',
      '[mode "dark"] Touch target size 20px (20px) is below minimum of 44px',
    ]);
  });

  test('a pair is compared within one mode, a token without the mode using its default', () => {
    const pairs = [{ foreground: 'text', background: 'surface' }];
    // Dark text on the dark surface fails; the default pair and the light text
    // on the dark surface pass.
    const onlySurface = theme('dark', all, { surface: '#111' });
    const both = theme('dark', all, { surface: '#111', text: '#eee' });

    expect(audit([new ContrastValidatorPlugin({ pairs })], [onlySurface])).toEqual([
      expect.stringContaining('[mode "dark"] Contrast ratio 1'),
    ]);
    expect(audit([new ContrastValidatorPlugin({ pairs })], [both])).toEqual([]);
  });

  test('a finding the mode shares with the default is reported once, unlabeled', () => {
    const small: Token[] = [
      { name: 'sm', type: 'font-size', value: '8px' },
      { name: 'other', type: 'color', value: '#fff', modes: { dark: '#000', dim: '#111' } },
    ];

    expect(new MinFontSizePlugin().audit(small).map(({ message }) => message)).toEqual([
      'Font size 8px (8px) is below minimum of 12px',
    ]);
  });
});

describe('mode audits measure what each mode shows', () => {
  const messages = ({ set, plugins }: { set: Token[]; plugins: Plugin[] }): string[] =>
    new Teikn({ generators: [], plugins }).audit(set).map(({ message }) => message);
  const contrast = (foreground: string, background: string) =>
    new ContrastValidatorPlugin({ pairs: [{ foreground, background }] });

  test('a linked reference is judged by its target’s value in the mode', () => {
    const follows = group('color', {
      base: { value: '#000', modes: { dark: '#fff' } },
      text: ref('base', { link: true }),
      bg: { value: '#fff', modes: { dark: '#000' } },
      paper: '#fff',
    });

    // Black on white, then white on black: 21:1 both ways.
    expect(messages({ set: follows, plugins: [contrast('text', 'bg')] })).toEqual([]);
    // The alias turns white in dark mode over a surface that stays white.
    expect(messages({ set: follows, plugins: [contrast('text', 'paper')] })).toEqual([
      expect.stringMatching(/^\[mode "dark"\] Contrast ratio 1:1 between "text" and "paper"/),
    ]);
  });

  test('a mode that fails with the same ratio as the default is still reported', () => {
    const inverted = group('color', {
      text: { value: '#777', modes: { dark: '#fff' } },
      bg: { value: '#fff', modes: { dark: '#777' } },
    });

    expect(messages({ set: inverted, plugins: [contrast('text', 'bg')] })).toEqual([
      expect.stringMatching(/^Contrast ratio 4\.48:1/),
      expect.stringMatching(/^\[mode "dark"\] Contrast ratio 4\.48:1/),
    ]);
  });

  test('tokens of one name in two groups are judged separately', () => {
    const sizes = merge(
      group('size', { sm: '20px' }),
      group('touch-target', { sm: { value: '48px', modes: { compact: '20px' } } }),
    );

    expect(messages({ set: sizes, plugins: [new TouchTargetPlugin()] })).toEqual([
      'Touch target size 20px (20px) is below minimum of 44px',
      '[mode "compact"] Touch target size 20px (20px) is below minimum of 44px',
    ]);
  });

  test('a pair no mode changes is measured once, and a changed pair once per mode', () => {
    const palette = group('color', {
      a: { value: '#ff0000', modes: { dark: '#00ff00' } },
      b: { value: '#fe0000', modes: { dark: '#00fe00' } },
      c: '#0000ff',
      d: '#0000fe',
      same: { value: '#123456', modes: { dark: '#123456' } },
    });
    const report = messages({
      set: palette,
      plugins: [new PerceptualDistancePlugin({ report: true })],
    });
    const lines = (pair: string): string[] => report.filter(line => line.endsWith(pair));

    expect(lines('between "a" and "b"')).toHaveLength(2);
    expect(lines('between "c" and "d"')).toHaveLength(1);
    expect(lines('between "c" and "same"')).toHaveLength(1);
    expect(lines('between "a" and "c"')).toHaveLength(2);
  });

  test('a name the audit cannot find is reported once, not once per mode', () => {
    const set = group('color', { a: { value: '#000', modes: { dark: '#fff' } } });

    expect(messages({ set, plugins: [contrast('a', 'missing')] })).toEqual([
      'Background token "missing" not found',
    ]);
  });
});
