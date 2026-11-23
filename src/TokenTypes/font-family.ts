import { isFirstClassValue } from '../type-classifiers.js';
import { cssFontWeight, isFontWeightType } from './font-weight.js';
import { isRefString } from './ref-guard.js';

export const isFontFamilyType = (type: string): boolean => /^font[-_]?family$/i.test(type);

/** Whether a value is a font stack written as a list of family names. */
export const isFontNameList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(name => typeof name === 'string');

// One family of a comma-separated stack: a comma inside quotes or parentheses
// does not end it.
const STACK_NAME = /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\([^()]*\)|[^,])+/g;

/**
 * The family names of a font stack, each as its author wrote it (quotes
 * included). A list element that is itself a stack contributes all its names.
 */
export const fontFamilyNames = (stack: string | readonly string[]): string[] =>
  [stack]
    .flat()
    .flatMap(part => part.match(STACK_NAME) ?? [])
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

/** Whether a token of this type holds font values in the form its author gave them. */
export const isFontType = (type: string | undefined): boolean =>
  type !== undefined && (isFontWeightType(type) || isFontFamilyType(type) || type === 'typography');

const isPlainComposite = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !isFirstClassValue(value);

/**
 * A font value as CSS reads it, decided by the token's declared type: a weight
 * keyword CSS has no word for becomes its number, and a font stack written as
 * a list becomes a `font-family` value. Anything else is returned as it is.
 */
export const cssFontValue = ({ type, value }: { type: string; value: unknown }): unknown => {
  if (isFontWeightType(type)) {
    return cssFontWeight(value) ?? value;
  }

  if (isFontFamilyType(type)) {
    return isFontNameList(value) ? cssFontFamily(value) : value;
  }

  if (type !== 'typography' || !isPlainComposite(value)) {
    return value;
  }

  const { fontFamily, fontWeight } = value;
  // A list element that was a reference to a stack is itself a list.
  const names = [fontFamily].flat(2);
  const family = isFontNameList(names) ? cssFontFamily(names) : fontFamily;
  const weight = cssFontWeight(fontWeight) ?? fontWeight;

  return family === fontFamily && weight === fontWeight
    ? value
    : {
        ...value,
        ...(family === fontFamily ? {} : { fontFamily: family }),
        ...(weight === fontWeight ? {} : { fontWeight: weight }),
      };
};
