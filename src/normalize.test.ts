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

describe('a value teikn cannot read', () => {
  test('is left exactly as written', () => {
    const set = group('color', { v: 'var(--brand)', m: 'color-mix(in srgb, red 40%, blue)' });
    const out = css({ set });

    expect(out).toContain('--color-v: var(--brand);');
    expect(out).toContain('--color-m: color-mix(in srgb, red 40%, blue);');
  });

  test('is anything under a type name teikn does not know', () => {
    const set = group('elevation', { card: '0 8px 16px #ff0000' });

    expect(css({ set, plugins: [new ColorTransformPlugin({ type: 'hsl' })] })).toContain(
      '--elevation-card: 0 8px 16px #ff0000;',
    );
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
});

describe('a plain typography prints as the font shorthand by its type, not its shape', () => {
  const fields = {
    fontSize: '2rem',
    fontFamily: ['Source Sans 3', 'sans-serif'],
    fontWeight: 'semi-bold',
    lineHeight: 1.1,
  };

  test('a composite of another type that only looks like one is left as its fields', () => {
    const out = css({ set: composite('heading', { h1: fields }) });

    expect(out).not.toContain('2rem/1.1');
    expect(out).toContain('--heading-h-1: 2rem ');
  });

  test('a typography is a valid shorthand, whatever order its fields are in', () => {
    expect(css({ set: composite('typography', { h1: fields }) })).toContain(
      '--typography-h-1: 600 2rem/1.1 "Source Sans 3", sans-serif;',
    );
  });
});
