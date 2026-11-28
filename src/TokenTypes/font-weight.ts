import { CSS_NUMBER } from './parse-utils.js';

// The DTCG `fontWeight` keywords and the weight each one names. A keyword is
// kept as written, so it goes back to DTCG unchanged, and read as its number.
export const WEIGHT_KEYWORDS: ReadonlyMap<string, number> = new Map([
  ['thin', 100],
  ['hairline', 100],
  ['extra-light', 200],
  ['ultra-light', 200],
  ['light', 300],
  ['normal', 400],
  ['regular', 400],
  ['book', 400],
  ['medium', 500],
  ['semi-bold', 600],
  ['demi-bold', 600],
  ['bold', 700],
  ['extra-bold', 800],
  ['ultra-bold', 800],
  ['black', 900],
  ['heavy', 900],
  ['extra-black', 950],
  ['ultra-black', 950],
]);

const CSS_WEIGHT_KEYWORDS = new Set(['normal', 'bold']);

export const isFontWeightType = (type: string): boolean => /^font[-_]?weight$/i.test(type);

// CSS reads its own keywords in any case, and any function is its to compute.
const CSS_ONLY_WEIGHTS =
  /^(?:normal|bold|bolder|lighter|inherit|initial|unset|revert|revert-layer)$/i;
const CSS_EXPRESSION = /^-?[a-z][a-z-]*\(.*\)$/is;
const NUMBER = new RegExp(`^${CSS_NUMBER}$`, 'i');

/** Whether a string is a font weight CSS or DTCG can read: a number, a keyword, an expression. */
export const isFontWeightString = (value: string): boolean =>
  WEIGHT_KEYWORDS.has(value) ||
  CSS_ONLY_WEIGHTS.test(value) ||
  CSS_EXPRESSION.test(value) ||
  (NUMBER.test(value) && inWeightRange(Number(value)));

/** CSS font weights run from 1 to 1000. */
export const inWeightRange = (weight: number): boolean => weight >= 1 && weight <= 1000;

/**
 * The number for a DTCG `fontWeight` keyword CSS has no word for (`semi-bold`
 * → 600), or undefined for anything CSS reads as written.
 */
export const cssFontWeight = (value: unknown): number | undefined =>
  typeof value === 'string' && !CSS_WEIGHT_KEYWORDS.has(value)
    ? WEIGHT_KEYWORDS.get(value)
    : undefined;
