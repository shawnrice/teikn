import { describe, expect, test } from 'bun:test';

import { testOpts } from '../fixtures/testOpts.js';
import type { Generator } from '../Generators/Generator.js';
import { CssVars, Dtcg, JavaScript, Json, Scss, ScssVars } from '../Generators/index.js';
import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Typography } from '../TokenTypes/Typography.js';
import { RemUnitPlugin } from './RemUnitPlugin.js';

describe('RemUnitPlugin', () => {
  const plugin = new RemUnitPlugin();

  test('tokenType and outputType match everything', () => {
    expect(plugin.tokenType.test('spacing')).toBe(true);
    expect(plugin.tokenType.test('font-size')).toBe(true);
    expect(plugin.outputType.test('css')).toBe(true);
  });

  test('converts a Dimension with px unit to rem', () => {
    const token: Token = { name: 'spacing-md', type: 'spacing', value: new Dimension(16, 'px') };
    const result = plugin.transform(token);
    expect(result.value).toBeInstanceOf(Dimension);
    expect(result.value.toString()).toBe('1rem');
  });

  test('converts a Dimension with non-px unit unchanged', () => {
    const token: Token = { name: 'spacing-sm', type: 'spacing', value: new Dimension(1, 'em') };
    const result = plugin.transform(token);
    expect(result.value.toString()).toBe('1em');
  });

  test('converts a string px value to rem', () => {
    const token: Token = { name: 'size', type: 'font-size', value: '32px' };
    const result = plugin.transform(token);
    expect(result.value).toBe('2rem');
  });

  test('leaves a non-px string value unchanged', () => {
    const token: Token = { name: 'weight', type: 'font-weight', value: 'bold' };
    const result = plugin.transform(token);
    expect(result.value).toBe('bold');
  });

  test('handles composite values recursively', () => {
    const token: Token = {
      name: 'border',
      type: 'border',
      value: { width: new Dimension(2, 'px'), style: 'solid', color: '#000' },
    };
    const result = plugin.transform(token);
    expect(result.value.width.toString()).toBe('0.125rem');
    expect(result.value.style).toBe('solid');
    expect(result.value.color).toBe('#000');
  });

  test('respects custom base option', () => {
    const customPlugin = new RemUnitPlugin({ base: 10 });
    const token: Token = { name: 'size', type: 'font-size', value: '20px' };
    const result = customPlugin.transform(token);
    expect(result.value).toBe('2rem');
  });

  test('respects custom targetUnit option', () => {
    const customPlugin = new RemUnitPlugin({ targetUnit: 'em' });
    const token: Token = { name: 'size', type: 'font-size', value: '32px' };
    const result = customPlugin.transform(token);
    expect(result.value).toBe('2em');
  });

  test('handles fractional px values', () => {
    const token: Token = { name: 'size', type: 'font-size', value: '12px' };
    const result = plugin.transform(token);
    expect(result.value).toBe('0.75rem');
  });

  test('preserves other token fields', () => {
    const token: Token = { name: 'gap', type: 'spacing', value: '16px', usage: 'Standard gap' };
    const result = plugin.transform(token);
    expect(result.usage).toBe('Standard gap');
    expect(result.name).toBe('gap');
  });
});

describe('RemUnitPlugin reaches the lengths inside first-class composites', () => {
  const shadow = new BoxShadow({ offsetX: 0, offsetY: 4, blur: 8, spread: 0, color: '#000' });
  const composites: Token[] = [
    {
      name: 'body',
      type: 'typography',
      value: new Typography({
        fontFamily: 'Inter',
        fontSize: new Dimension(16, 'px'),
        lineHeight: 1.5,
        letterSpacing: '0.8px',
      }),
    },
    {
      name: 'edge',
      type: 'border',
      value: new Border({ width: '2px', style: 'solid', color: '#000' }),
    },
    { name: 'card', type: 'shadow', value: shadow },
    {
      name: 'stack',
      type: 'shadow',
      value: new BoxShadowList([shadow, shadow.with({ blur: 16 })]),
    },
    {
      name: 'em',
      type: 'border',
      value: new Border({ width: '1em', style: 'solid', color: '#000' }),
    },
  ];
  const generate = (generator: Generator) => generator.generate(composites, [new RemUnitPlugin()]);

  test.each([
    ['CssVars', new CssVars(testOpts)],
    ['Scss', new Scss(testOpts)],
    ['ScssVars', new ScssVars(testOpts)],
    ['JavaScript', new JavaScript(testOpts)],
    ['Json', new Json(testOpts)],
  ])('%s prints rem, and leaves another unit alone', (_name, generator) => {
    const output = generate(generator);

    expect(output).toContain('1rem/1.5 Inter');
    expect(output).toContain('0.125rem solid rgb(0 0 0)');
    expect(output).toContain('0 0.25rem 0.5rem rgb(0 0 0)');
    expect(output).toContain('0 0.25rem 0.5rem rgb(0 0 0), 0 0.25rem 1rem rgb(0 0 0)');
    expect(output).toContain('1em solid rgb(0 0 0)');
    expect(output).not.toMatch(/\dpx/);
  });

  test('Dtcg writes the converted dimensions', () => {
    const doc = JSON.parse(generate(new Dtcg(testOpts)));

    expect(doc.body.$value.fontSize).toEqual({ value: 1, unit: 'rem' });
    expect(doc.body.$value.letterSpacing).toEqual({ value: 0.05, unit: 'rem' });
    expect(doc.edge.$value.width).toEqual({ value: 0.125, unit: 'rem' });
    expect(doc.em.$value.width).toEqual({ value: 1, unit: 'em' });
    expect(doc.card.$value.offsetY).toEqual({ value: 0.25, unit: 'rem' });
    expect(doc.card.$value.blur).toEqual({ value: 0.5, unit: 'rem' });
    expect(doc.stack.$value[1].blur).toEqual({ value: 1, unit: 'rem' });
  });

  test('a custom base and target unit apply inside a composite too', () => {
    const plugin = new RemUnitPlugin({ base: 10, targetUnit: 'em' });
    const [typography, , card] = composites.map(token => plugin.transform(token).value);

    expect(String((typography as Typography).fontSize)).toBe('1.6em');
    expect(String(card)).toBe('0 0.4em 0.8em rgb(0 0 0)');
  });
});
