import { describe, expect, test } from 'bun:test';

import { ref, scale } from '../builders.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { MinFontSizePlugin } from './MinFontSizePlugin.js';

describe('MinFontSizePlugin', () => {
  const makeToken = (name: string, value: unknown, type = 'font-size'): Token => ({
    name,
    type,
    value,
  });

  test('tokenType matches font-size', () => {
    const plugin = new MinFontSizePlugin({});
    expect(plugin.tokenType.test('font-size')).toBe(true);
    expect(plugin.tokenType.test('spacing')).toBe(false);
  });

  test('transform returns token unchanged', () => {
    const plugin = new MinFontSizePlugin({});
    const token = makeToken('fs', '16px');
    expect(plugin.transform(token)).toBe(token);
  });

  test('passes when font size meets minimum', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('body', '16px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('warns when px font size is below minimum', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('tiny', '10px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('warning');
    expect(issues[0]!.message).toContain('10px');
    expect(issues[0]!.message).toContain('12px');
  });

  test('warns when rem font size converts to below minimum', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('small', '0.5rem')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain('8px');
  });

  test('respects custom basePx for rem conversion', () => {
    const plugin = new MinFontSizePlugin({ basePx: 10 });
    // 1rem at base 10 = 10px, below default 12px min
    const tokens = [makeToken('body', '1rem')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('respects custom minPx', () => {
    const plugin = new MinFontSizePlugin({ minPx: 14 });
    const tokens = [makeToken('body', '12px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('handles Dimension instances', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('tiny', new Dimension(10, 'px'))];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('warning');
  });

  test('handles Dimension with rem unit', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('small', new Dimension(0.5, 'rem'))];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('skips tokens with non-font-size type', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('spacing', '4px', 'spacing')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('skips tokens with non-convertible values', () => {
    const plugin = new MinFontSizePlugin({});
    const tokens = [makeToken('fs', 'inherit')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('handles pt unit', () => {
    const plugin = new MinFontSizePlugin({});
    // 8pt = 10.67px, below 12px
    const tokens = [makeToken('small', '8pt')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });
});

describe('MinFontSizePlugin type matching', () => {
  test.each(['fontSize', 'font-size', 'font_size', 'FontSize'])('audits type "%s"', type => {
    const issues = new MinFontSizePlugin({}).audit(scale(type, { xs: '8px', md: '16px' }));
    expect(issues.map(i => i.token)).toEqual(['xs']);
  });

  test('ignores unrelated types', () => {
    expect(new MinFontSizePlugin({}).audit(scale('spacing', { xs: '8px' }))).toEqual([]);
  });

  test('Teikn.audit checks a size that references another token', () => {
    const tokens = scale('fontSize', { tiny: '8px', caption: ref('tiny') });
    const issues = new Teikn({ plugins: [new MinFontSizePlugin({})] }).audit(tokens);
    expect(issues.map(i => i.token)).toEqual(['tiny', 'caption']);
  });
});

describe('MinFontSizePlugin options and string lengths', () => {
  const makeToken = (name: string, value: unknown): Token => ({ name, type: 'font-size', value });

  test.each([
    ['basePx', NaN],
    ['basePx', 0],
    ['minPx', NaN],
    ['minPx', '12'],
  ])('rejects %s %p in the constructor', (option, value) => {
    expect(() => new MinFontSizePlugin({ [option]: value } as never)).toThrow(
      new RegExp(`MinFontSizePlugin: \`${option}\` must be a (positive|non-negative) number`),
    );
  });

  test.each(['.5rem', '8PX', '2mm'])('checks the string %s like a Dimension', value => {
    expect(new MinFontSizePlugin().audit([makeToken('a', value)])).toHaveLength(1);
  });

  test('a string em has no px value, like a Dimension em', () => {
    const plugin = new MinFontSizePlugin();

    expect(plugin.audit([makeToken('a', '0.5em')])).toEqual([]);
    expect(plugin.audit([makeToken('a', new Dimension(0.5, 'em'))])).toEqual([]);
  });

  test('the message rounds the px value', () => {
    const [issue] = new MinFontSizePlugin().audit([makeToken('a', '2mm')]);

    expect(issue!.message).toBe('Font size 2mm (7.56px) is below minimum of 12px');
  });
});
