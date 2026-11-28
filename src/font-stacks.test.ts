import { describe, expect, test } from 'bun:test';

import { group, ref, theme, tokens } from './builders.js';
import { CssVars, Dtcg, JavaScript, Json, Scss, ScssVars } from './Generators/index.js';
import { Teikn } from './Teikn.js';
import type { ThemeLayer, Token } from './Token.js';
import { Typography } from './TokenTypes/Typography.js';

const run = ({ set, themes = [] }: { set: Token[]; themes?: ThemeLayer[] }): Map<string, string> =>
  new Teikn({
    generators: [
      new CssVars(),
      new Scss({ filename: 'map' }),
      new ScssVars({ filename: 'vars' }),
      new JavaScript(),
      new Json(),
      new Dtcg(),
    ],
    themes,
  }).generateToStrings(set);

const css = (args: { set: Token[]; themes?: ThemeLayer[] }): string => run(args).get('tokens.css')!;

describe('a font stack written as a string prints in teikn’s spelling', () => {
  const set = group('font-family', {
    one: 'Exo 2',
    stack: 'Source Sans 3,sans-serif',
    quoted: '"Roboto Condensed", sans-serif',
    plain: 'Inter, system-ui, sans-serif',
    moded: { value: 'Inter', modes: { dark: 'Exo 2, serif' } },
    alias: ref('one'),
  });
  const files = run({ set });

  test('a name CSS cannot read bare is quoted, in values, modes and references', () => {
    const out = files.get('tokens.css')!;

    expect(out).toContain('--font-family-one: "Exo 2";');
    expect(out).toContain('--font-family-stack: "Source Sans 3", sans-serif;');
    expect(out).toContain('--font-family-moded: "Exo 2", serif;');
    expect(out).toContain('--font-family-alias: "Exo 2";');
  });

  test('a stack that is already readable is unchanged', () => {
    const out = files.get('tokens.css')!;

    expect(out).toContain('--font-family-quoted: "Roboto Condensed", sans-serif;');
    expect(out).toContain('--font-family-plain: Inter, system-ui, sans-serif;');
  });

  test('every text generator carries the same spelling', () => {
    expect(files.get('vars.scss')).toContain('$font-family-stack: "Source Sans 3", sans-serif;');
    expect(files.get('map.scss')).toContain('"Source Sans 3", sans-serif');
    expect(files.get('tokens.mjs')).toContain(`'"Source Sans 3", sans-serif'`);
    expect(JSON.parse(files.get('tokens.json')!)).toBeDefined();
    expect(files.get('tokens.json')).toContain('\\"Source Sans 3\\", sans-serif');
  });

  test('DTCG gets the names, unquoted', () => {
    const doc = JSON.parse(files.get('tokens.tokens.json')!);

    expect(doc['font-family-stack'].$value).toEqual(['Source Sans 3', 'sans-serif']);
    expect(doc['font-family-one'].$value).toBe('Exo 2');
  });

  test('a token and a typography that refers to it agree', () => {
    const both = tokens(
      group('font-family', { body: 'Exo 2, sans-serif' }),
      group('typography', {
        text: new Typography({ fontFamily: '{font-family.body}', fontSize: '1rem' }),
      }),
    );
    const out = css({ set: both });

    expect(out).toContain('--font-family-body: "Exo 2", sans-serif;');
    expect(out).toMatch(/--typography-text: 1rem (var\(--font-family-body\)|"Exo 2", sans-serif);/);
  });
});

describe('a function in a font stack is kept whole', () => {
  test('a nested var() with its own commas is one family', () => {
    const typography = new Typography({
      fontFamily: 'var(--a, var(--b, Arial)), serif',
      fontSize: '1rem',
    });

    expect(String(typography)).toBe('1rem var(--a, var(--b, Arial)), serif');
    expect(
      css({ set: group('font-family', { a: 'Exo 2, var(--a, var(--b, "Fira Sans")), serif' }) }),
    ).toContain('--font-family-a: "Exo 2", var(--a, var(--b, "Fira Sans")), serif;');
  });
});

describe('a font stack written as a list in group()', () => {
  const set = group('font-family', {
    two: ['Inter', 'sans-serif'],
    three: ['Fira Code', 'Menlo', 'monospace'],
    digits: ['Exo 2', 'serif'],
    described: [['Inter', 'serif'], 'For body text'],
  });

  test('is the whole stack, not a value and a usage', () => {
    const out = css({ set });

    expect(out).toContain('--font-family-two: Inter, sans-serif;');
    expect(out).toContain('--font-family-three: Fira Code, Menlo, monospace;');
    expect(out).toContain('--font-family-digits: "Exo 2", serif;');
    expect(out).toContain('--font-family-described: Inter, serif;');
    expect(set.find(({ name }) => name === 'two')!.usage).toBeUndefined();
    expect(set.find(({ name }) => name === 'described')!.usage).toBe('For body text');
  });

  test('other types still read a two-element list as a value and its usage', () => {
    const [token] = group('color', { brand: ['#06c', 'The brand color'] });

    expect(token).toMatchObject({ value: '#06c', usage: 'The brand color' });
  });

  test('a theme may override it with a list', () => {
    const dark = theme('dark', set, { two: ['Georgia', 'serif'] });

    expect(css({ set, themes: [dark] })).toContain('--font-family-two: Georgia, serif;');
  });
});
