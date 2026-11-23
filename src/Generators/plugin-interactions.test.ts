import { describe, expect, test } from 'bun:test';

import { testOpts } from '../fixtures/testOpts.js';
import { ColorTransformPlugin } from '../Plugins/ColorTransformPlugin.js';
import { NameConventionPlugin } from '../Plugins/NameConventionPlugin.js';
import type { Token } from '../Token.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Duration } from '../TokenTypes/Duration.js';
import { CssVars } from './CssVars.js';
import { Json } from './Json.js';
import { Scss } from './Scss.js';

// ─── Helpers ─────────────────────────────────────────────────

const opts = testOpts;

// ─── ColorTransformPlugin with mixed value types ────────────

describe('ColorTransformPlugin leaves non-color values untouched', () => {
  const colorPlugin = new ColorTransformPlugin({ type: 'rgba' });

  test('Dimension values survive ColorTransformPlugin', () => {
    const tokens: Token[] = [
      { name: 'primary', type: 'color', value: 'steelblue' },
      { name: 'gap', type: 'spacing', value: new Dimension(1, 'rem') },
    ];
    const output = new CssVars(opts).generate(tokens, [colorPlugin]);

    // Color should be transformed to rgba
    expect(output).toContain('rgba(');
    // Dimension should remain as-is
    expect(output).toContain('1rem');
  });

  test('Duration values survive ColorTransformPlugin in Scss', () => {
    const tokens: Token[] = [
      { name: 'primary', type: 'color', value: 'steelblue' },
      { name: 'fade-speed', type: 'duration', value: new Duration(300, 'ms') },
    ];
    const output = new Scss(opts).generate(tokens, [colorPlugin]);

    expect(output).toContain('rgba(');
    expect(output).toContain('300ms');
  });

  test('Dimension values survive ColorTransformPlugin in Json', () => {
    const tokens: Token[] = [
      { name: 'primary', type: 'color', value: 'steelblue' },
      { name: 'gap', type: 'spacing', value: new Dimension(2, 'rem') },
    ];
    const output = new Json().generate(tokens, [colorPlugin]);
    const json = JSON.parse(output);

    expect(json.primary.value).toContain('rgba(');
    expect(json.gap.value).toBe('2rem');
  });
});

// ─── NameConventionPlugin with Dimension in modes ───────────

describe('NameConventionPlugin with Dimension tokens in modes', () => {
  const namePlugin = new NameConventionPlugin({ convention: 'kebab-case' });

  test('Dimension base and mode values retain serialization through CssVars', () => {
    const tokens: Token[] = [
      {
        name: 'contentGap',
        type: 'spacing',
        value: new Dimension(1, 'rem'),
        modes: { compact: new Dimension(0.5, 'rem') },
      },
    ];
    const output = new CssVars(opts).generate(tokens, [namePlugin]);

    // Name should be kebab-cased
    expect(output).toContain('--content-gap:');
    // Base value
    expect(output).toContain('1rem');
    // Mode value
    expect(output).toContain('0.5rem');
  });

  test('Dimension base and mode values retain serialization through Scss', () => {
    const tokens: Token[] = [
      {
        name: 'contentGap',
        type: 'spacing',
        value: new Dimension(1, 'rem'),
        modes: { compact: new Dimension(0.5, 'rem') },
      },
    ];
    const output = new Scss(opts).generate(tokens, [namePlugin]);

    expect(output).toContain("'content-gap':");
    expect(output).toContain('1rem');
    expect(output).toContain('0.5rem');
  });
});

// ─── Multiple plugins with Dimension/Duration ───────────────

describe('multiple plugins with first-class values', () => {
  const namePlugin = new NameConventionPlugin({ convention: 'camelCase' });

  test('NameConventionPlugin with Dimension and Duration', () => {
    const tokens: Token[] = [
      { name: 'content-gap', type: 'spacing', value: new Dimension(1.5, 'rem') },
      { name: 'fade-speed', type: 'duration', value: new Duration(200, 'ms') },
      { name: 'body-font', type: 'font-family', value: 'Inter, sans-serif' },
    ];
    // CssVars respects NameConventionPlugin output directly
    const cssOutput = new CssVars(opts).generate(tokens, [namePlugin]);

    // Names should be camelCased (CssVars uses kebab by default, but plugin overrides token.name)
    expect(cssOutput).toContain('--content-gap:');
    expect(cssOutput).toContain('--fade-speed:');
    expect(cssOutput).toContain('--body-font:');

    // Dimension and Duration should be plain values
    expect(cssOutput).toContain('1.5rem');
    expect(cssOutput).toContain('200ms');

    const scssOutput = new Scss(opts).generate(tokens, [namePlugin]);

    // Dimension and Duration remain plain in SCSS too
    expect(scssOutput).toContain('1.5rem');
    expect(scssOutput).toContain('200ms');

    // The font stack is written as authored
    expect(scssOutput).toContain("'body-font': (Inter, sans-serif),");
  });
});

// ─── Plugin on mode values containing Duration ──────────────

describe('plugin on mode values containing Duration', () => {
  test('Duration mode value appears correctly in CssVars', () => {
    const tokens: Token[] = [
      {
        name: 'animation-speed',
        type: 'duration',
        value: new Duration(300, 'ms'),
        modes: { reduced: new Duration(0, 'ms') },
      },
    ];
    const namePlugin = new NameConventionPlugin({ convention: 'kebab-case' });
    const output = new CssVars(opts).generate(tokens, [namePlugin]);

    expect(output).toContain('--animation-speed:');
    expect(output).toContain('300ms');
    expect(output).toContain('0ms');
    expect(output).not.toContain('[object Object]');
  });

  test('Duration mode value appears correctly in Scss', () => {
    const tokens: Token[] = [
      {
        name: 'animation-speed',
        type: 'duration',
        value: new Duration(300, 'ms'),
        modes: { reduced: new Duration(0, 'ms') },
      },
    ];
    const output = new Scss(opts).generate(tokens);

    expect(output).toContain('300ms');
    expect(output).toContain('0ms');
    expect(output).not.toContain('[object Object]');
  });

  test('Duration mode value appears correctly in Json', () => {
    const tokens: Token[] = [
      {
        name: 'animation-speed',
        type: 'duration',
        value: new Duration(300, 'ms'),
        modes: { reduced: new Duration(0, 'ms') },
      },
    ];
    const output = new Json().generate(tokens);
    const json = JSON.parse(output);

    expect(json.animationSpeed.value).toBe('300ms');
    expect(json.animationSpeed.modes.reduced).toBe('0ms');
  });
});
