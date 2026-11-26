import { describe, expect, test } from 'bun:test';

import { composite, dim, dur, group, ref, tokens } from './builders.js';
import { CssVars, Dtcg, JavaScript, Json, Scss, ScssVars } from './Generators/index.js';
import { ColorTransformPlugin, RemUnitPlugin } from './Plugins/index.js';
import type { Plugin } from './Plugins/index.js';
import { Teikn } from './Teikn.js';
import type { Token } from './Token.js';
import { Border } from './TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from './TokenTypes/BoxShadow.js';
import { Color } from './TokenTypes/Color/index.js';
import { CubicBezier } from './TokenTypes/CubicBezier.js';
import { LinearGradient } from './TokenTypes/Gradient.js';
import { Transition } from './TokenTypes/Transition.js';

const run = ({ set, plugins = [] }: { set: Token[]; plugins?: Plugin[] }): Map<string, string> =>
  new Teikn({
    generators: [
      new CssVars(),
      new Scss({ filename: 'map' }),
      new ScssVars({ filename: 'vars' }),
      new JavaScript(),
      new Json(),
      new Dtcg(),
    ],
    plugins,
  }).generateToStrings(set);

const css = (args: { set: Token[]; plugins?: Plugin[] }): string => run(args).get('tokens.css')!;

const dtcg = (set: Token[]): Record<string, { $value: unknown; $type?: string }> =>
  JSON.parse(run({ set }).get('tokens.tokens.json')!);

// One value of each kind, as its author would write it and as the class it parses to.
const kinds: [type: string, written: string, instance: () => unknown][] = [
  ['color', '#0066cc', () => new Color('#0066cc')],
  ['color', 'hsl(210 20.0% 99.0%)', () => new Color('hsl(210 20.0% 99.0%)')],
  ['spacing', '0.125rem', () => dim(0.125, 'rem')],
  ['duration', '150ms', () => dur(150, 'ms')],
  [
    'timing',
    'cubic-bezier(.175, .885, .32, 1.275)',
    () => new CubicBezier(0.175, 0.885, 0.32, 1.275),
  ],
  [
    'shadow',
    '0px 3px 4px -3px hsl(250 15% 11% / 25%)',
    () => new BoxShadow('0px 3px 4px -3px hsl(250 15% 11% / 25%)'),
  ],
  [
    'shadow',
    '0 0 1px #000, 0px 4px 6px -4px rgb(0 0 0 / 0.5)',
    () => new BoxShadowList('0 0 1px #000, 0px 4px 6px -4px rgb(0 0 0 / 0.5)'),
  ],
  ['border', '1px solid #cccccc', () => new Border('1px solid #cccccc')],
  [
    'gradient',
    'linear-gradient(to right, #f00 0%, #00f 100%)',
    () => new LinearGradient('linear-gradient(to right, #f00 0%, #00f 100%)'),
  ],
  ['transition', 'opacity 200ms ease-in', () => new Transition('opacity 200ms ease-in')],
];

describe('a value written as a string is the same value as its class', () => {
  test.each(kinds)('%s %p prints as written in every text generator', (type, written) => {
    const files = run({ set: group(type, { a: written }) });

    expect(files.get('tokens.css')).toContain(`--${type}-a: ${written};`);
    expect(files.get('vars.scss')).toContain(written);
    expect(files.get('map.scss')).toContain(written);
    expect(files.get('tokens.mjs')).toContain(written);
    expect(files.get('tokens.json')).toContain(JSON.stringify(written).slice(1, -1));
  });

  test.each(kinds)('%s %p goes to DTCG as its class does', (type, written, instance) => {
    const fromString = dtcg(group(type, { a: written }))[`${type}-a`]!;
    const fromClass = dtcg(group(type, { a: instance() as never }))[`${type}-a`]!;

    expect(fromString.$type).toBe(fromClass.$type!);
    expect(fromString.$value).toEqual(fromClass.$value);
  });

  test('a mode value written as a string is parsed too', () => {
    const set = group('spacing', { gap: { value: '16px', modes: { dense: '8px' } } });

    expect(css({ set, plugins: [new RemUnitPlugin()] })).toMatch(/--spacing-gap: 0\.5rem;/);
  });
});

describe('value plugins reach values written as strings', () => {
  test('RemUnitPlugin converts the lengths in a border and a shadow string', () => {
    const set = tokens(
      group('border', { line: '16px solid #000' }),
      group('shadow', { card: '0 8px 16px #000' }),
    );
    const out = css({ set, plugins: [new RemUnitPlugin()] });

    expect(out).toContain('--border-line: 1rem solid');
    expect(out).toContain('--shadow-card: 0 0.5rem 1rem');
  });

  test('ColorTransformPlugin converts the color in a shadow string', () => {
    const set = group('shadow', { card: '0 8px 16px #ff0000' });

    expect(css({ set, plugins: [new ColorTransformPlugin({ type: 'hsl' })] })).toContain(
      '--shadow-card: 0 8px 16px hsl(0 100% 50%);',
    );
  });
});

describe('a kind tells teikn what a custom type name holds', () => {
  test('a group kind types every token in it', () => {
    const set = tokens(
      group({ type: 'colors', kind: 'color' }, { brand: 'hsl(210 20% 99%)' }),
      group({ type: 'space', kind: 'dimension' }, { '2': '0.125rem' }),
    );
    const doc = dtcg(set);

    expect(doc['colors-brand']!.$type).toBe('color');
    expect(doc['space-2']).toMatchObject({
      $type: 'dimension',
      $value: { value: 0.125, unit: 'rem' },
    });
    expect(css({ set })).toContain('--colors-brand: hsl(210 20% 99%);');
  });

  test('a token kind overrides the group kind, for a group that mixes kinds', () => {
    const set = group(
      { type: 'transitions', kind: 'duration' },
      { dur: '150ms', fn: { value: 'cubic-bezier(0.4, 0, 0.2, 1)', kind: 'easing' } },
    );
    const doc = dtcg(set);

    expect(doc['transitions-dur']!.$type).toBe('duration');
    expect(doc['transitions-fn']).toMatchObject({ $type: 'cubicBezier', $value: [0.4, 0, 0.2, 1] });
  });

  test('a value the kind cannot read is left exactly as written', () => {
    const set = group(
      { type: 'colors', kind: 'color' },
      { v: 'var(--brand)', m: 'color-mix(in srgb, red 40%, blue)' },
    );
    const out = css({ set });

    expect(out).toContain('--colors-v: var(--brand);');
    expect(out).toContain('--colors-m: color-mix(in srgb, red 40%, blue);');
  });
});

describe('references through values written as strings', () => {
  test('a reference inside a shadow string is an alias to a string-valued token', () => {
    const set = tokens(
      group('color', { ink: '#000000' }),
      group('shadow', { card: '0 1px 2px {color.ink}' }),
    );

    expect(css({ set })).toContain('--shadow-card: 0 1px 2px var(--color-ink);');
  });

  test('a flat reference prints the target as its author wrote it', () => {
    const set = group('color', { brand: '#06c', link: ref('brand') });

    expect(css({ set })).toContain('--color-link: #06c;');
  });

  test('a plain composite field is left alone', () => {
    const set = composite('card', { a: { radius: '4px', label: 'x' } });

    expect(css({ set })).toContain('--card-a: 4px x;');
  });
});

describe('the fields of a plain composite are values too', () => {
  const set = tokens(
    composite('border', { line: { width: '16px', style: 'solid', color: '#ff0000' } }),
    composite('shadow', {
      card: { offsetX: '0px', offsetY: '8px', blur: '16px', spread: '0px', color: '#ff0000' },
    }),
    composite('transition', {
      fade: { duration: '200ms', timingFunction: 'ease-in', delay: '0s' },
    }),
  );

  test('they print as written when nothing changes them', () => {
    const files = run({ set });

    expect(files.get('tokens.css')).toContain('--border-line: 16px solid #ff0000;');
    expect(files.get('tokens.css')).toContain('--shadow-card: 0px 8px 16px 0px #ff0000;');
    expect(files.get('tokens.mjs')).toContain(
      'borderLine: {"width":"16px","style":"solid","color":"#ff0000"},',
    );
  });

  test('a value plugin reaches a field written as a string', () => {
    const hsl = css({ set, plugins: [new ColorTransformPlugin({ type: 'hsl' })] });
    const rem = run({ set, plugins: [new RemUnitPlugin()] });

    expect(hsl).toContain('--border-line: 16px solid hsl(0 100% 50%);');
    expect(hsl).toContain('--shadow-card: 0px 8px 16px 0px hsl(0 100% 50%);');
    expect(rem.get('tokens.css')).toContain('--border-line: 1rem solid #ff0000;');
    expect(rem.get('tokens.mjs')).toContain('"width":"1rem"');
  });

  test('a kind gives a composite of any type name its fields', () => {
    const outline = composite(
      { type: 'outline', kind: 'border' },
      { focus: { width: '2px', style: 'solid', color: '#0000ff' } },
    );

    expect(css({ set: outline, plugins: [new ColorTransformPlugin({ type: 'hsl' })] })).toContain(
      '--outline-focus: 2px solid hsl(240 100% 50%);',
    );
    expect(dtcg(outline)['outline-focus']).toMatchObject({
      $type: 'border',
      $value: { width: { value: 2, unit: 'px' }, style: 'solid' },
    });
  });
});

describe('a plain typography prints as the font shorthand by its kind, not its shape', () => {
  const fields = {
    fontSize: '2rem',
    fontFamily: ['Source Sans 3', 'sans-serif'],
    fontWeight: 'semi-bold',
    lineHeight: 1.1,
  };

  test('a typography of any type name, given the kind, is a valid shorthand', () => {
    const set = composite({ type: 'heading', kind: 'typography' }, { h1: fields });
    const files = run({ set });

    expect(files.get('tokens.css')).toContain(
      '--heading-h-1: 600 2rem/1.1 "Source Sans 3", sans-serif;',
    );
    expect(files.get('vars.scss')).toContain('600 2rem/1.1 "Source Sans 3", sans-serif');
    expect(files.get('tokens.mjs')).toContain('"fontWeight":600');
  });

  test('without the kind, a composite that only looks like one is left as its fields', () => {
    const out = css({ set: composite('heading', { h1: fields }) });

    expect(out).not.toContain('2rem/1.1');
    expect(out).toContain('--heading-h-1: 2rem ');
  });

  test('the typography type name still implies it', () => {
    expect(css({ set: composite('typography', { h1: fields }) })).toContain(
      '--typography-h-1: 600 2rem/1.1 "Source Sans 3", sans-serif;',
    );
  });
});
