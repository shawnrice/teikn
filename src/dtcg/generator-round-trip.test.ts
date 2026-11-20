import { describe, expect, test } from 'bun:test';

import { CssVars } from '../Generators/CssVars.js';
import { JavaScript } from '../Generators/JavaScript.js';
import { Json } from '../Generators/Json.js';
import { Scss } from '../Generators/Scss.js';
import { ScssVars } from '../Generators/ScssVars.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import { parseDtcg } from './parse.js';
import { serializeDtcg } from './serialize.js';

// What every text generator prints for a token set.
const outputs = (tokens: Token[]): Record<string, string> => {
  const options = { version: 'test', dateFn: () => 'date' };
  const generators = [
    new CssVars(options),
    new Scss(options),
    new ScssVars({ ...options, filename: 'vars' }),
    new JavaScript(options),
    new Json(options),
  ];

  return Object.fromEntries(new Teikn({ generators }).generateToStrings(tokens));
};

const css = (tokens: Token[]): string => outputs(tokens)['tokens.css']!;

// Through JSON, so nothing survives the trip that a file would not hold.
const reparse = (doc: unknown): Token[] => {
  const file = JSON.stringify(doc);

  return parseDtcg(JSON.parse(file));
};

// Keys in the order `parseDtcg` builds a token, which is the order Json prints.
const token = (
  { group, name }: { group?: string; name: string },
  type: string,
  value: unknown,
  modes?: Record<string, unknown>,
): Token =>
  ({ ...(group ? { group } : {}), name, value, type, ...(modes ? { modes } : {}) }) as Token;

const one = (type: string, value: unknown, modes?: Record<string, unknown>): Token =>
  token({ group: type, name: 'a' }, type, value, modes);

const ms = (value: number) => ({ value, unit: 'ms' });

describe('H7: a transition always carries its delay', () => {
  const timingFunction = [0.4, 0, 0.2, 1];
  const fade = 'cubic-bezier(0.4, 0, 0.2, 1)';

  test.each<[string, Record<string, unknown>, string]>([
    ['zero delay first', { delay: ms(0), duration: ms(200), timingFunction }, `200ms ${fade}`],
    [
      'zero delay in seconds',
      { duration: ms(200), timingFunction, delay: { value: 0, unit: 's' } },
      `200ms ${fade}`,
    ],
    ['no delay', { duration: ms(200), timingFunction }, `200ms ${fade}`],
    ['a delay', { delay: ms(50), duration: ms(200), timingFunction }, `200ms ${fade} 50ms`],
  ])('%s, default and mode', (_, $value, printed) => {
    const doc = {
      transition: { a: { $type: 'transition', $value, $extensions: { mode: { dark: $value } } } },
    };
    const tokens = parseDtcg(doc as any);
    const [parsed] = tokens as any[];

    expect(parsed.value).toBeInstanceOf(Transition);
    expect(parsed.modes.dark).toBeInstanceOf(Transition);
    expect(css(tokens).split(`--transition-a: ${printed};`)).toHaveLength(3);

    const back = serializeDtcg(tokens) as any;

    expect(back.transition.a.$value.delay).toEqual($value.delay ?? { value: 0, unit: 's' });
    expect(back.transition.a.$extensions.mode.dark.delay).toEqual(back.transition.a.$value.delay);
    expect(outputs(reparse(back))).toEqual(outputs(tokens));
  });

  test('every layer of a list is written with its delay', () => {
    const list = new TransitionList([
      new Transition('100ms', 'ease'),
      new Transition('1s', 'linear', '2s'),
    ]);
    const tokens = [one('transition', list, { dark: list })];
    const doc = serializeDtcg(tokens) as any;

    expect(doc.transition.a.$value.map((layer: any) => layer.delay)).toEqual([
      { value: 0, unit: 's' },
      { value: 2, unit: 's' },
    ]);
    expect(outputs(reparse(doc))).toEqual(outputs(tokens));
  });
});
