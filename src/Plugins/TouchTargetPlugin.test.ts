import { describe, expect, test } from 'bun:test';

import type { Token } from '../Token.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { TouchTargetPlugin } from './TouchTargetPlugin.js';

describe('TouchTargetPlugin', () => {
  const makeToken = (name: string, value: unknown, type = 'size'): Token => ({ name, type, value });

  test('transform returns token unchanged', () => {
    const plugin = new TouchTargetPlugin({});
    const token = makeToken('btn', '48px');
    expect(plugin.transform(token)).toBe(token);
  });

  test('passes when size meets minimum', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('btn', '48px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('warns when size is below minimum (44px)', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('btn', '32px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('warning');
    expect(issues[0]!.message).toContain('32px');
    expect(issues[0]!.message).toContain('44px');
  });

  test('checks touch-target type by default', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('target', '24px', 'touch-target')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('does not check icon type by default', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('icon-sm', '16px', 'icon')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('checks icon type when opted in via types option', () => {
    const plugin = new TouchTargetPlugin({ types: ['size', 'touch-target', 'icon'] });
    const tokens = [makeToken('icon-sm', '16px', 'icon')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('ignores types not in the default list', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('spacing', '4px', 'spacing')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('respects custom types option', () => {
    const plugin = new TouchTargetPlugin({ types: ['button-size'] });
    const tokens = [makeToken('btn', '32px', 'button-size'), makeToken('icon', '16px', 'icon')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.token).toBe('btn');
  });

  test('respects custom minPx', () => {
    const plugin = new TouchTargetPlugin({ minPx: 48 });
    const tokens = [makeToken('btn', '44px')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('handles rem values', () => {
    const plugin = new TouchTargetPlugin({});
    // 2rem at base 16 = 32px, below 44px
    const tokens = [makeToken('btn', '2rem')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('respects custom basePx for rem conversion', () => {
    const plugin = new TouchTargetPlugin({ basePx: 20 });
    // 2.5rem at base 20 = 50px, above 44px
    const tokens = [makeToken('btn', '2.5rem')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });

  test('handles Dimension instances', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('btn', new Dimension(32, 'px'))];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(1);
  });

  test('skips non-parseable values', () => {
    const plugin = new TouchTargetPlugin({});
    const tokens = [makeToken('btn', 'auto')];
    const issues = plugin.audit!(tokens);
    expect(issues).toHaveLength(0);
  });
});

describe('TouchTargetPlugin options and string lengths', () => {
  const makeToken = (name: string, value: unknown): Token => ({ name, type: 'size', value });

  test.each([
    ['basePx', NaN],
    ['minPx', -1],
  ])('rejects %s %p in the constructor', (option, value) => {
    expect(() => new TouchTargetPlugin({ [option]: value } as never)).toThrow(
      new RegExp(`TouchTargetPlugin: \`${option}\` must be a (positive|non-negative) number`),
    );
  });

  test('rejects `types` that is not an array of strings', () => {
    expect(() => new TouchTargetPlugin({ types: 'size' as unknown as string[] })).toThrow(
      'TouchTargetPlugin: `types` must be an array of token types',
    );
  });

  test('a string and a Dimension are measured alike, with a rounded px value', () => {
    const issues = new TouchTargetPlugin().audit([
      makeToken('s', '5mm'),
      makeToken('d', new Dimension(5, 'mm')),
    ]);

    expect(issues.map(i => i.message)).toEqual([
      'Touch target size 5mm (18.9px) is below minimum of 44px',
      'Touch target size 5mm (18.9px) is below minimum of 44px',
    ]);
  });
});
