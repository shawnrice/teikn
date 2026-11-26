import { describe, expect, test } from 'bun:test';

import { composite, group } from '../builders.js';
import { Teikn } from '../Teikn.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Duration } from '../TokenTypes/Duration.js';
import { Transition } from '../TokenTypes/Transition.js';
import { CssVars } from './CssVars.js';
import { JavaScript } from './JavaScript.js';
import { Json } from './Json.js';
import { Scss } from './Scss.js';
import { ScssVars } from './ScssVars.js';
import {
  cssMapValue,
  cssValue,
  maybeQuote,
  quoteKey,
  stringifyBoxShadowWithRefs,
  stringifyTransitionWithRefs,
  stringifyWithRefs,
  valueDependencies,
  visitComponents,
} from './value-serializers.js';

const noRef = () => null;

describe('cssMapValue', () => {
  test('wraps a value with top-level commas so the SCSS map stays valid', () => {
    // A stringified typography / font stack — top-level commas must be parenthesized.
    expect(cssMapValue('400 1rem 1.5 Inter, system-ui, sans-serif')).toBe(
      '(400 1rem 1.5 Inter, system-ui, sans-serif)',
    );
    expect(cssMapValue('Arial, sans-serif')).toBe('(Arial, sans-serif)');
  });

  test('interpolates a value with a slash Sass would act on, commas included', () => {
    expect(cssMapValue('400 1rem/1.5 Inter, system-ui, sans-serif')).toBe(
      "#{'400 1rem/1.5 Inter, system-ui, sans-serif'}",
    );
    expect(cssMapValue('16/9')).toBe("#{'16/9'}");
    expect(cssMapValue("1 / 2 'it''s'")).toBe("#{'1 / 2 \\'it\\'\\'s\\''}");
  });

  test('leaves a slash alone where Sass keeps it', () => {
    for (const value of [
      '"a/b"',
      "'a/b'",
      'url(a/b.png)',
      'rgb(0 0 0 / 50%)',
      'linear-gradient(90deg, oklch(60% 0.15 250 / 0.5) 0%, #fff 100%)',
      '#{$a}/2',
    ]) {
      expect(cssMapValue(value)).toBe(value);
    }
  });

  test('leaves commas inside function syntax alone', () => {
    expect(cssMapValue('rgb(0 0 0)')).toBe('rgb(0 0 0)');
    expect(cssMapValue('#ffffff')).toBe('#ffffff');
  });
});

describe('quoteKey', () => {
  test('escapes a quote in a non-identifier key', () => {
    // A mode named "it's dark" must not break the emitted object literal.
    expect(quoteKey("it's dark")).toBe("'it\\'s dark'");
  });

  test('leaves valid identifiers unquoted', () => {
    expect(quoteKey('colorPrimary')).toBe('colorPrimary');
  });
});

describe('cssValue number formatting', () => {
  test('never emits scientific notation', () => {
    expect(cssValue(0.0000001)).toBe('0.0000001');
    expect(cssValue(1e21)).toBe('1000000000000000000000');
    expect(cssValue(0.0012)).toBe('0.0012');
  });
});

describe('maybeQuote', () => {
  test('escapes backslash', () => {
    expect(maybeQuote('a\\b')).toBe("'a\\\\b'");
  });

  test('escapes single quote', () => {
    expect(maybeQuote("a'b")).toBe("'a\\'b'");
  });

  test('escapes newline', () => {
    expect(maybeQuote('a\nb')).toBe("'a\\nb'");
  });

  test('escapes carriage return (SyntaxError otherwise inside single-quoted string)', () => {
    // A literal CR inside a '...' string is a LineTerminator per ECMAScript
    // and produces a SyntaxError at the consumer's runtime.
    expect(maybeQuote('a\rb')).not.toContain('\r');
  });

  test('escapes U+2028 LINE SEPARATOR and U+2029 PARAGRAPH SEPARATOR', () => {
    // Both are LineTerminators in JS strings and break source.
    expect(maybeQuote('a b')).not.toContain(' ');
    expect(maybeQuote('a b')).not.toContain(' ');
  });

  test('non-string scalars pass through String()', () => {
    expect(maybeQuote(42)).toBe('42');
    expect(maybeQuote(true)).toBe('true');
  });

  test('objects go through JSON.stringify', () => {
    expect(maybeQuote({ a: 1, b: 'two' })).toBe('{"a":1,"b":"two"}');
  });
});

describe('stringifyTransitionWithRefs', () => {
  test('all components referenced', () => {
    const dur = new Duration(200, 'ms');
    const cb = CubicBezier.standard;
    const t = new Transition(dur, cb);
    const refs = new Map<unknown, string>([
      [dur, 'var(--fast)'],
      [cb, 'var(--standard)'],
    ]);
    const ref = (v: unknown) => refs.get(v) ?? null;
    expect(stringifyTransitionWithRefs(t, ref)).toBe('var(--fast) var(--standard)');
  });

  test('no components referenced', () => {
    const t = new Transition('200ms', 'ease');
    expect(stringifyTransitionWithRefs(t, noRef)).toBe('200ms ease');
  });

  test('partial refs — only duration', () => {
    const dur = new Duration(200, 'ms');
    const t = new Transition(dur, 'ease');
    const ref = (v: unknown) => (v === dur ? 'var(--fast)' : null);
    expect(stringifyTransitionWithRefs(t, ref)).toBe('var(--fast) ease');
  });

  test('includes property when not all', () => {
    const t = new Transition('200ms', 'ease', '0s', 'opacity');
    expect(stringifyTransitionWithRefs(t, noRef)).toBe('opacity 200ms ease');
  });

  test('includes delay when non-zero', () => {
    const delay = new Duration(50, 'ms');
    const t = new Transition('200ms', 'ease', delay);
    const ref = (v: unknown) => (v === delay ? 'var(--delay)' : null);
    expect(stringifyTransitionWithRefs(t, ref)).toBe('200ms ease var(--delay)');
  });

  test('timing uses keyword when not referenced', () => {
    const t = new Transition('200ms', 'ease-in-out');
    expect(stringifyTransitionWithRefs(t, noRef)).toBe('200ms ease-in-out');
  });

  test('timing uses cubic-bezier() when custom and not referenced', () => {
    const t = new Transition('200ms', new CubicBezier(0.1, 0.2, 0.3, 0.4));
    expect(stringifyTransitionWithRefs(t, noRef)).toBe('200ms cubic-bezier(0.1, 0.2, 0.3, 0.4)');
  });
});

describe('stringifyBoxShadowWithRefs', () => {
  test('color referenced', () => {
    const c = new Color(0, 0, 0);
    const s = new BoxShadow({ offsetY: 2, blur: 4, color: c });
    const ref = (v: unknown) => (v === c ? 'var(--black)' : null);
    expect(stringifyBoxShadowWithRefs(s, ref)).toBe('0 2px 4px var(--black)');
  });

  test('color not referenced', () => {
    const s = new BoxShadow({ offsetY: 2, blur: 4, color: '#000' });
    expect(stringifyBoxShadowWithRefs(s, noRef)).toBe('0 2px 4px rgb(0 0 0)');
  });

  test('with inset', () => {
    const s = new BoxShadow(0, 2, 4, 0, '#000', true);
    expect(stringifyBoxShadowWithRefs(s, noRef)).toMatch(/^inset /);
  });

  test('with spread', () => {
    const s = new BoxShadow(0, 0, 0, 4, '#000');
    expect(stringifyBoxShadowWithRefs(s, noRef)).toContain('0 0 0 4px');
  });
});

describe('stringifyWithRefs', () => {
  test('falls through to String() for non-Transition, non-BoxShadow', () => {
    const d = new Duration(200, 'ms');
    expect(stringifyWithRefs(d, noRef)).toBe('200ms');
  });

  test('routes Transition to stringifyTransitionWithRefs', () => {
    const t = new Transition('200ms', 'ease');
    expect(stringifyWithRefs(t, noRef)).toBe('200ms ease');
  });

  test('routes BoxShadow to stringifyBoxShadowWithRefs', () => {
    const s = new BoxShadow({ offsetY: 2, blur: 4, color: '#000' });
    expect(stringifyWithRefs(s, noRef)).toContain('2px 4px');
  });
});

describe('visitComponents', () => {
  test('visits Transition duration, timingFunction', () => {
    const dur = new Duration(200, 'ms');
    const cb = CubicBezier.standard;
    const t = new Transition(dur, cb);
    const visited: unknown[] = [];
    visitComponents(t, v => visited.push(v));
    expect(visited).toContain(dur);
    expect(visited).toContain(cb);
  });

  test('visits Transition delay when non-zero', () => {
    const delay = new Duration(50, 'ms');
    const t = new Transition('200ms', 'ease', delay);
    const visited: unknown[] = [];
    visitComponents(t, v => visited.push(v));
    expect(visited).toContain(delay);
  });

  test('skips Transition delay when zero', () => {
    const t = new Transition('200ms', 'ease');
    const visited: unknown[] = [];
    visitComponents(t, v => visited.push(v));
    // duration + timingFunction, no delay
    expect(visited).toHaveLength(2);
  });

  test('visits BoxShadow color', () => {
    const c = new Color(255, 0, 0);
    const s = new BoxShadow({ color: c });
    const visited: unknown[] = [];
    visitComponents(s, v => visited.push(v));
    expect(visited).toEqual([c]);
  });

  test('does nothing for unknown value types', () => {
    const visited: unknown[] = [];
    visitComponents('hello', v => visited.push(v));
    visitComponents(42, v => visited.push(v));
    expect(visited).toHaveLength(0);
  });
});

describe('valueDependencies', () => {
  test('returns matching token names for Transition components', () => {
    const dur = new Duration(200, 'ms');
    const cb = CubicBezier.standard;
    const t = new Transition(dur, cb);
    const refMap = new Map<unknown, string>([
      [dur, 'fast'],
      [cb, 'standard'],
    ]);
    expect(valueDependencies(t, refMap)).toEqual(['fast', 'standard']);
  });

  test('returns empty for unknown value types', () => {
    const refMap = new Map<unknown, string>();
    expect(valueDependencies('hello', refMap)).toEqual([]);
  });

  test('only includes components that are in the refMap', () => {
    const dur = new Duration(200, 'ms');
    const t = new Transition(dur, 'ease');
    const refMap = new Map<unknown, string>([[dur, 'fast']]);
    // timingFunction is not in refMap (it's a new CubicBezier from "ease")
    expect(valueDependencies(t, refMap)).toEqual(['fast']);
  });
});

describe('cssValue with a border-shaped composite that has more fields', () => {
  const outline = { width: '2px', style: 'solid', color: 'blue', offset: '4px' };

  test('keeps every field', () => {
    expect(cssValue(outline)).toBe('2px solid blue 4px');
  });

  test('a composite of exactly width, style and color is still ordered as a border', () => {
    expect(cssValue({ color: 'red', style: 'dashed', width: '1px' })).toBe('1px dashed red');
  });

  test('CssVars, Scss and ScssVars emit the extra field JavaScript and Json keep', () => {
    const out = new Teikn({
      generators: [
        new CssVars(),
        new Scss(),
        new ScssVars({ filename: 'vars' }),
        new JavaScript(),
        new Json(),
      ],
    }).generateToStrings(composite('outline', { focus: outline }));

    expect(out.get('tokens.css')).toContain('--outline-focus: 2px solid blue 4px;');
    expect(out.get('tokens.scss')).toContain("'outline-focus': 2px solid blue 4px,");
    expect(out.get('vars.scss')).toContain('$outline-focus: 2px solid blue 4px;');
    expect(out.get('tokens.mjs')).toContain('"offset":"4px"');
    expect(out.get('tokens.json')).toContain('"offset": "4px"');
  });
});

describe('a nested object in a plain composite', () => {
  const set = group('foo', { a: { value: { x: { y: 1 } } as never } });

  test.each([
    ['CssVars', () => new CssVars()],
    ['Scss', () => new Scss()],
    ['ScssVars', () => new ScssVars()],
  ])('%s names the token when it cannot write the value', (_name, make) => {
    expect(() => new Teikn({ generators: [make()] }).generateToStrings(set)).toThrow(
      'Token "foo-a": field "x" is a nested object, which has no CSS value. ' +
        'Flatten the composite or split it into separate tokens.',
    );
  });

  test('a mode value is named too', () => {
    const themed = group('foo', {
      a: { value: { x: 1 } as never, modes: { dark: { x: [{ y: 1 }] } as never } },
    });

    expect(() => new Teikn({ generators: [new CssVars()] }).generateToStrings(themed)).toThrow(
      'Token "foo-a": mode "dark" field "x" is a nested object',
    );
  });

  test('JavaScript and Json still emit it', () => {
    const out = new Teikn({ generators: [new JavaScript(), new Json()] }).generateToStrings(set);

    expect(out.get('tokens.mjs')).toContain('fooA: {"x":{"y":1}},');
    expect(JSON.parse(out.get('tokens.json')!).fooA.value).toEqual({ x: { y: 1 } });
  });
});
