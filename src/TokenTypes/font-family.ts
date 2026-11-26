import { kindOf } from '../kinds.js';
import type { Token } from '../Token.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { cssFontWeight } from './font-weight.js';
import { isRefString } from './ref-guard.js';

export const isFontFamilyType = (type: string): boolean => /^font[-_]?family$/i.test(type);

/** Whether a value is a font stack written as a list of family names. */
export const isFontNameList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(name => typeof name === 'string');

const PAREN_STEP: ReadonlyMap<string, number> = new Map([
  ['(', 1],
  [')', -1],
]);

type Scan = { names: string[]; name: string; depth: number; quote: string; escaped: boolean };

// A stack split on its top-level commas: a comma inside quotes, or inside
// parentheses at any depth (`var(--a, var(--b, Arial))`), is part of a name.
const splitStack = (stack: string): string[] => {
  const end = [...stack].reduce<Scan>(
    ({ names, name, depth, quote, escaped }, char) => {
      if (quote !== '') {
        const closes = !escaped && char === quote;

        return {
          names,
          name: name + char,
          depth,
          quote: closes ? '' : quote,
          escaped: !escaped && char === '\\',
        };
      }

      if (char === ',' && depth === 0) {
        return { names: [...names, name], name: '', depth, quote, escaped: false };
      }

      const opens = char === '"' || char === "'";
      const step = PAREN_STEP.get(char) ?? 0;

      return {
        names,
        name: name + char,
        depth: Math.max(0, depth + step),
        quote: opens ? char : '',
        escaped: false,
      };
    },
    { names: [], name: '', depth: 0, quote: '', escaped: false },
  );

  return [...end.names, end.name];
};

/**
 * The family names of a font stack, each as its author wrote it (quotes
 * included). A list element that is itself a stack contributes all its names.
 */
export const fontFamilyNames = (stack: string | readonly string[]): string[] =>
  [stack]
    .flat()
    .flatMap(splitStack)
    .map(name => name.trim())
    .filter(name => name !== '');

const IDENT = String.raw`-?(?:[a-z_]|[^\x00-\x7f])(?:[\w-]|[^\x00-\x7f])*`;
// CSS reads a run of identifiers as one family name, and a generic or CSS-wide
// keyword (`serif`, `inherit`) only when it is not quoted.
const BARE_NAME = new RegExp(`^${IDENT}(?:\\s+${IDENT})*$`, 'i');
const QUOTED_NAME = /^(["']).*\1$/s;
const FUNCTION = /^[a-z-]+\(.*\)$/is;

const cssName = (name: string): string => {
  const readable: boolean =
    QUOTED_NAME.test(name) || BARE_NAME.test(name) || FUNCTION.test(name) || isRefString(name);

  return readable ? name : `"${name.replace(/["\\]/g, '\\$&')}"`;
};

const plainName = (name: string): string =>
  QUOTED_NAME.test(name) ? name.slice(1, -1).replace(/\\(.)/gs, '$1') : name;

/** A font stack as a CSS `font-family` value: a name CSS cannot read bare is quoted. */
export const cssFontFamily = (stack: string | readonly string[]): string =>
  fontFamilyNames(stack).map(cssName).join(', ');

/** A font stack as a DTCG `fontFamily` value: one unquoted name, or a list of them. */
export const dtcgFontFamily = (stack: string | readonly string[]): string | string[] => {
  const names = fontFamilyNames(stack).map(plainName);

  return names.length <= 1 ? (names[0] ?? '') : names;
};

type Kinded = { type: string; kind?: Token['kind'] | undefined };

const FONT_KINDS: ReadonlySet<string | undefined> = new Set([
  'fontFamily',
  'fontWeight',
  'typography',
]);

/** Whether a token holds font values in the form its author gave them. */
export const isFontToken = (token: Kinded | undefined): boolean =>
  token !== undefined && FONT_KINDS.has(kindOf(token));

// The plain composites a typography token holds, as given out by `cssFontValue`.
const typographies = new WeakSet<object>();

/** Whether a plain composite is the value of a typography token. */
export const isTypographyComposite = (value: object): boolean => typographies.has(value);

const isPlainComposite = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !isFirstClassValue(value);

/**
 * A font value as CSS reads it, decided by the token's declared type: a weight
 * keyword CSS has no word for becomes its number, and a font stack written as
 * a list becomes a `font-family` value. Anything else is returned as it is.
 */
export const cssFontValue = ({ type, kind, value }: Kinded & { value: unknown }): unknown => {
  const fontKind = kindOf({ type, kind });

  if (fontKind === 'fontWeight') {
    return cssFontWeight(value) ?? value;
  }

  // A stack prints in one spelling however it was written: a list, or a string
  // whose names may need the quotes CSS asks for.
  if (fontKind === 'fontFamily') {
    const stack = isFontNameList(value) || (typeof value === 'string' && !isRefString(value));

    return stack ? cssFontFamily(value as string | readonly string[]) : value;
  }

  if (fontKind !== 'typography' || !isPlainComposite(value)) {
    return value;
  }

  const { fontFamily, fontWeight } = value;
  // A list element that was a reference to a stack is itself a list.
  const names = [fontFamily].flat(2);
  const family = isFontNameList(names) ? cssFontFamily(names) : fontFamily;
  const weight = cssFontWeight(fontWeight) ?? fontWeight;

  const typography =
    family === fontFamily && weight === fontWeight
      ? value
      : {
          ...value,
          ...(family === fontFamily ? {} : { fontFamily: family }),
          ...(weight === fontWeight ? {} : { fontWeight: weight }),
        };

  typographies.add(typography);

  return typography;
};
