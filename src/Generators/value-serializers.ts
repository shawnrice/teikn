import { splitTopLevel } from '../string-utils.js';
import type { CompositeValue, ModeValues, Token, TokenValue } from '../Token.js';
import { authoredText } from '../TokenTypes/authored.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { cssFontValue, isFontToken, isTypographyComposite } from '../TokenTypes/font-family.js';
import { GradientList, LinearGradient, RadialGradient } from '../TokenTypes/Gradient.js';
import { formatNumber } from '../TokenTypes/parse-utils.js';
import { isRefString } from '../TokenTypes/ref-guard.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import { Typography } from '../TokenTypes/Typography.js';
import { isFirstClassValue } from '../type-classifiers.js';

// ─── CSS/SCSS value serialization ────────────────────────────────
// Shared by CssVars, Scss, and ScssVars generators.

const MAX_PRECISION = 4;

// Four decimals, except for a number that would round away to nothing: that
// one keeps four significant digits.
const rounded = (n: number): string => {
  const fixed = parseFloat(n.toFixed(MAX_PRECISION));

  return fixed === 0 && n !== 0
    ? formatNumber(Number(n.toPrecision(MAX_PRECISION)))
    : fixed.toString();
};

const roundNumber = (n: number): string => {
  const str = String(n);

  // Exponential notation (very small or very large magnitudes) is not valid CSS
  // `<number>` syntax, so `String(n)` betrays us for |n| < 1e-6 or ≥ 1e21.
  // Expand to plain decimal: tiny magnitudes round to MAX_PRECISION (collapsing
  // to "0" when smaller than that), large integers expand to full digits.
  if (str.includes('e') || str.includes('E')) {
    if (Math.abs(n) < 1) {
      return rounded(n);
    }

    return Number.isInteger(n) ? BigInt(n).toString() : n.toFixed(MAX_PRECISION);
  }

  const dot = str.indexOf('.');

  if (dot === -1 || str.length - dot - 1 <= MAX_PRECISION) {
    return str;
  }

  return rounded(n);
};

const FONT_FIELDS: ReadonlySet<string> = new Set([
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'lineHeight',
  'letterSpacing',
]);

const isFontField = (key: string): boolean => FONT_FIELDS.has(key);

export const cssValue = (value: unknown): string => {
  if (typeof value === 'number') {
    return roundNumber(value);
  }

  if (typeof value !== 'object' || value === null) {
    return String(value);
  }

  if (isFirstClassValue(value)) {
    return String(value);
  }

  const obj = value as Record<string, unknown>;

  if ('width' in obj && 'style' in obj && 'color' in obj && Object.keys(obj).length === 3) {
    // border shorthand: width style color
    return [obj.width, obj.style, obj.color].filter(v => v != null && v !== '').join(' ');
  }

  // A typography prints as the `font` shorthand, which has a fixed order and no
  // letter-spacing. One with a field the shorthand cannot carry is left alone.
  if (
    isTypographyComposite(obj) &&
    'fontFamily' in obj &&
    'fontSize' in obj &&
    Object.keys(obj).every(isFontField)
  ) {
    const { fontStyle, fontVariant, fontWeight, fontStretch, fontSize, lineHeight, fontFamily } =
      obj;
    const size = lineHeight == null ? fontSize : `${String(fontSize)}/${String(lineHeight)}`;

    return [fontStyle, fontVariant, fontWeight, fontStretch, size, fontFamily]
      .filter(v => v != null && v !== '')
      .join(' ');
  }

  // A shadow's boolean `inset` is the keyword or nothing, placed as BoxShadow does.
  if (typeof obj.inset === 'boolean') {
    const { inset, ...rest } = obj;

    return [...(inset ? ['inset'] : []), ...Object.values(rest)].join(' ');
  }

  // Unknown composite shape: space-join the values. This matches CSS
  // shorthand order for typography (`font:` shorthand) when field order
  // is roughly family, size, weight, line-height — fragile but usable
  // in a CSS property-value context. SCSS contexts that put this in a
  // map entry need to wrap the output in parens themselves to keep
  // internal commas from being parsed as map-entry separators; see
  // `cssMapValue` below.
  return Object.values(obj).join(' ');
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !isFirstClassValue(v);

type MapValuesArgs = {
  token: Token;
  convert: (value: TokenValue | CompositeValue) => TokenValue | CompositeValue;
};

/** Apply `convert` to a token's value and each mode value, keeping the token when nothing changes. */
export const mapTokenValues = ({ token, convert }: MapValuesArgs): Token => {
  const { value, modes } = token;
  const convertedValue = convert(value);

  if (!modes) {
    return convertedValue === value ? token : { ...token, value: convertedValue };
  }

  const convertedModes: ModeValues = Object.fromEntries(
    Object.entries(modes).map(([mode, modeVal]) => [mode, convert(modeVal)]),
  );
  const modesChanged = Object.entries(modes).some(([mode, val]) => convertedModes[mode] !== val);

  if (convertedValue === value && !modesChanged) {
    return token;
  }

  return { ...token, value: convertedValue, modes: modesChanged ? convertedModes : modes };
};

const holdsObject = (v: unknown): boolean =>
  isPlainObject(v) || (Array.isArray(v) && v.some(holdsObject));

/** Throw, naming the token, for a plain composite `cssValue` has no way to write. */
export const assertCssValue = (token: Token): void => {
  const values: [string, unknown][] = [
    ['', token.value],
    ...Object.entries(token.modes ?? {}).map(([mode, v]): [string, unknown] => [
      `mode "${mode}" `,
      v,
    ]),
  ];

  for (const [where, value] of values) {
    const nested = isPlainObject(value)
      ? Object.keys(value).find(key => holdsObject(value[key]))
      : undefined;

    if (nested !== undefined) {
      throw new Error(
        `Token "${token.name}": ${where}field "${nested}" is a nested object, which has no CSS value. ` +
          `Flatten the composite or split it into separate tokens.`,
      );
    }
  }
};

// Sass ends a line (and so a `//` comment or a string) at any of these.
export const sassLines = (text: string): string[] => text.split(/\r\n|[\r\n\f]/);

// Quoted so Sass reads a key as a string, never as a color (`red`) or number (`100`).
export const sassQuote = (str: string): string =>
  `'${sassLines(str.replace(/[\\']/g, '\\$&').replace(/#\{/g, '#\\{')).join('\\a ')}'`;

export const isSassIdentifier = (name: string): boolean =>
  /^(?:--|-?[a-z_\u0080-\u{10ffff}])[\w\u0080-\u{10ffff}-]*$/iu.test(name);

// Names Sass refuses for a `@function`, plus `if`, which always calls the built-in.
const SASS_RESERVED_FUNCTIONS = new Set([
  'and',
  'element',
  'expression',
  'if',
  'not',
  'or',
  'type',
  'url',
]);

/** Why `name` cannot be an `@function` Sass accepts and can call, or `null`. */
export const unusableSassFunction = (name: string): string | null => {
  if (!isSassIdentifier(name)) {
    return 'is not a valid Sass identifier';
  }

  return SASS_RESERVED_FUNCTIONS.has(name) ? 'is reserved by Sass' : null;
};

// Where Sass leaves a `/` as written: quoted strings, `url()`, and color
// functions (which must stay colors rather than become strings).
const SLASH_SAFE =
  /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:url|rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/gi;

// Sass divides `16/9` and evaluates `calc(100% / 3)`. An interpolated string is
// the one form it passes through verbatim. A value that already interpolates is
// left to its author.
const sassVerbatim = (serialized: string): string | null =>
  !serialized.includes('#{') && serialized.replace(SLASH_SAFE, '').includes('/')
    ? `#{${sassQuote(serialized)}}`
    : null;

// Sass's own `lab()` and `lch()` take one space-separated argument and reject
// the comma form, so that call alone is passed through as written.
const SASS_SINGLE_ARGUMENT = /(?<![\w-])(?:lab|lch)\([^()]*,[^()]*\)/gi;

const sassCalls = (serialized: string): string =>
  serialized.replace(SASS_SINGLE_ARGUMENT, call => `#{${sassQuote(call)}}`);

/** Serialize a value for a Sass variable, keeping any `/` in it from being divided. */
export const sassValue = (value: unknown): string => {
  const serialized = cssValue(value);

  return sassVerbatim(serialized) ?? sassCalls(serialized);
};

/**
 * Serialize a value for use as an SCSS map-entry value. Wraps compound
 * objects whose serialization contains a top-level comma in parens so
 * SCSS parses them as a single nested list — otherwise the comma inside
 * a typography composite's fontFamily (or similar) would be treated as
 * a map-entry separator and mangle the map.
 *
 * Scalars like `rgb(1, 2, 3)` also contain commas but don't need
 * wrapping — the parens are part of the function-call syntax, which
 * SCSS's parser already treats as one token.
 */
export const cssMapValue = (value: unknown): string => {
  const serialized = cssValue(value);

  // In a SCSS map, a top-level comma is parsed as a map-entry separator and
  // mangles the whole map. Wrap any value whose serialization has a comma at
  // paren depth 0 — typography (`400 1rem/1.5 Inter, system-ui`), multi-layer
  // shadows/gradients, and font stacks — in parens so SCSS reads it as one
  // nested list. Commas inside function syntax like `rgb(0, 0, 0)` sit at
  // depth > 0 and are left alone.
  //
  // Note: this must key off the serialized string, not the value's type. By the
  // time a first-class composite reaches here it has already been stringified
  // (Generator.stringifyValues), so a type check would never fire for the exact
  // cases this guards.
  return (
    sassVerbatim(serialized) ??
    (splitTopLevel(serialized).length > 1 ? `(${sassCalls(serialized)})` : sassCalls(serialized))
  );
};

// ─── JS value serialization ─────────────────────────────────────
// Shared by the JavaScript generator (both ESM and CJS modes).

// U+2028 LINE SEPARATOR and U+2029 PARAGRAPH SEPARATOR are valid JSON
// but are LineTerminators in ECMAScript string literals — they break
// single-quoted / double-quoted source strings at parse time. Build
// the regex via String.fromCharCode so the source file itself doesn't
// contain literal line terminators.
const JS_LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

// Single-quote a string for emission into generated source. Using single
// quotes means values containing double quotes (e.g. font stacks like
// `"Times New Roman"`) don't need escaping. JSON.stringify covers \n, \r, \t,
// NUL, and other control chars; we then strip its double-quote wrapper,
// unescape \", hand-escape U+2028 / U+2029, and escape single quotes.
export const quoteString = (val: string): string => {
  const escaped = JSON.stringify(val)
    .slice(1, -1)
    .replace(/\\"/g, '"')
    .replace(JS_LINE_SEPARATORS, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .replace(/'/g, "\\'");

  return `'${escaped}'`;
};

export const maybeQuote = (val: unknown): string => {
  if (typeof val === 'string') {
    return quoteString(val);
  }

  if (typeof val === 'object' && val !== null) {
    return JSON.stringify(val);
  }

  return String(val);
};

export const isValidIdentifier = (name: string): boolean => /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name);

// Non-identifier keys are quoted. Route them through `quoteString` (rather than
// a bare `'${name}'`) so a name containing a single quote, backslash, newline,
// or U+2028/2029 is escaped instead of producing an unparseable object key —
// e.g. a mode named `it's dark`.
export const quoteKey = (name: string): string =>
  isValidIdentifier(name) ? name : quoteString(name);

// ─── Linked refs ───────────────────────────────────────────────

/**
 * Give each linked ref the mode values of its target, as a plain `ref()` has.
 * For generators whose output for a linked ref does not follow the target in
 * every mode: the ones that flatten it, and ScssVars' static `$alias`.
 */
export const flattenLinkedModes = (tokens: Token[]): Token[] => {
  if (!tokens.some(t => t.link)) {
    return tokens;
  }

  const byName = new Map(tokens.map(t => [t.name, t]));

  const modesOf = (token: Token, seen: Set<Token>): ModeValues | undefined => {
    const target = token.link === undefined ? undefined : byName.get(token.link);

    if (!target || seen.has(target)) {
      return token.modes;
    }

    const own = token.modes ?? {};
    // A font value inherited by a token of another type is given as CSS reads it.
    const inherited = Object.entries(modesOf(target, new Set([...seen, target])) ?? {})
      .filter(([mode]) => !Object.hasOwn(own, mode))
      .map(([mode, value]): [string, TokenValue | CompositeValue] => [
        mode,
        isFontToken(token)
          ? value
          : (cssFontValue({ type: target.type, value }) as TokenValue | CompositeValue),
      ]);

    return inherited.length > 0 ? { ...own, ...Object.fromEntries(inherited) } : token.modes;
  };

  return tokens.map(token => {
    const modes = modesOf(token, new Set([token]));

    return modes && modes !== token.modes ? { ...token, modes } : token;
  });
};

// ─── Reference-aware serialization ─────────────────────────────
// Used by CssVars and ScssVars to emit references (var(--x) / $x)
// instead of inlining values when the component is a known token.

export type RefResolver = (value: unknown) => string | null;

const fmtLength = (v: number, unit: string): string => (v === 0 ? '0' : `${v}${unit}`);

export const stringifyTransitionWithRefs = (t: Transition, ref: RefResolver): string => {
  const parts: string[] = [];

  if (t.property !== 'all') {
    parts.push(t.property);
  }

  parts.push(ref(t.duration) ?? t.duration.toString());
  const timing = ref(t.timingFunction);

  if (timing) {
    parts.push(timing);
  } else if (isRefString(t.timingFunction)) {
    parts.push(t.timingFunction);
  } else {
    const { keyword } = t.timingFunction;
    parts.push(keyword ?? t.timingFunction.toString());
  }

  const delayHasValue = isRefString(t.delay) ? true : t.delay.value !== 0;

  if (delayHasValue) {
    parts.push(ref(t.delay) ?? t.delay.toString());
  }

  return parts.join(' ');
};

export const stringifyBoxShadowWithRefs = (s: BoxShadow, ref: RefResolver): string => {
  const parts: string[] = [];

  if (s.inset) {
    parts.push('inset');
  }

  parts.push(fmtLength(s.offsetX, s.unit));
  parts.push(fmtLength(s.offsetY, s.unit));

  if (s.blur !== 0 || s.spread !== 0) {
    parts.push(fmtLength(s.blur, s.unit));
  }

  if (s.spread !== 0) {
    parts.push(fmtLength(s.spread, s.unit));
  }

  parts.push(ref(s.color) ?? s.color.toString());

  return parts.join(' ');
};

export const stringifyBoxShadowListWithRefs = (s: BoxShadowList, ref: RefResolver): string =>
  s.layers.map(layer => stringifyBoxShadowWithRefs(layer, ref)).join(', ');

export const stringifyTypographyWithRefs = (t: Typography, ref: RefResolver): string => {
  const sizeLine =
    t.lineHeight !== null
      ? `${ref(t.fontSize) ?? t.fontSize.toString()}/${t.lineHeight}`
      : (ref(t.fontSize) ?? t.fontSize.toString());

  return [t.fontWeight !== null ? String(t.fontWeight) : null, sizeLine, t.fontFamily]
    .filter((part): part is string => part !== null)
    .join(' ');
};

export const stringifyBorderWithRefs = (b: Border, ref: RefResolver): string =>
  [ref(b.width) ?? b.width.toString(), b.style, ref(b.color) ?? b.color.toString()].join(' ');

// Comma-join the layers, keeping each layer reference-aware so a shared token
// used inside a layer still emits var(--x) / $x rather than being inlined.
export const stringifyTransitionListWithRefs = (list: TransitionList, ref: RefResolver): string =>
  list.layers.map(t => stringifyTransitionWithRefs(t, ref)).join(', ');

// Render each stop color through the ref resolver so a stop that references a
// color token emits `var(--…)` instead of the inlined color.
export const stringifyGradientWithRefs = (
  g: LinearGradient | RadialGradient | GradientList,
  ref: RefResolver,
): string => g.toCSSWith(color => ref(color) ?? String(color));

export const stringifyWithRefs = (value: TokenValue, ref: RefResolver): string => {
  // A value still standing for the string it was parsed from holds no
  // reference, and prints as that string.
  if (typeof value === 'object' && authoredText(value) !== undefined) {
    return String(value);
  }

  if (value instanceof Transition) {
    return stringifyTransitionWithRefs(value, ref);
  }

  if (value instanceof TransitionList) {
    return stringifyTransitionListWithRefs(value, ref);
  }

  if (value instanceof BoxShadow) {
    return stringifyBoxShadowWithRefs(value, ref);
  }

  if (value instanceof BoxShadowList) {
    return stringifyBoxShadowListWithRefs(value, ref);
  }

  if (
    value instanceof LinearGradient ||
    value instanceof RadialGradient ||
    value instanceof GradientList
  ) {
    return stringifyGradientWithRefs(value, ref);
  }

  if (value instanceof Typography) {
    return stringifyTypographyWithRefs(value, ref);
  }

  if (value instanceof Border) {
    return stringifyBorderWithRefs(value, ref);
  }

  return String(value);
};

/**
 * Visit the referenceable components of a composed value.
 * Shared by stringifyWithRefs (serialization) and valueDependencies (topo sort)
 * to keep field enumeration in one place.
 */
export const visitComponents = (value: unknown, fn: (v: unknown) => void): void => {
  if (value instanceof Transition) {
    fn(value.duration);
    fn(value.timingFunction);

    if (isRefString(value.delay) ? true : value.delay.value !== 0) {
      fn(value.delay);
    }
  } else if (value instanceof BoxShadowList) {
    value.layers.forEach(s => visitComponents(s, fn));
  } else if (value instanceof TransitionList) {
    value.layers.forEach(t => visitComponents(t, fn));
  } else if (value instanceof BoxShadow) {
    fn(value.color);
  } else if (value instanceof Typography) {
    fn(value.fontSize);
  } else if (value instanceof Border) {
    fn(value.width);
    fn(value.color);
  } else if (value instanceof LinearGradient || value instanceof RadialGradient) {
    value.stops.forEach(stop => fn(stop.color));
  } else if (value instanceof GradientList) {
    value.layers.forEach(layer => layer.stops.forEach(stop => fn(stop.color)));
  }
};

/**
 * Extract the set of token names that a value's components reference.
 * Used for dependency ordering (SCSS topological sort).
 */
export const valueDependencies = (value: unknown, refMap: Map<unknown, string>): string[] => {
  const deps: string[] = [];
  visitComponents(value, v => {
    const name = refMap.get(v);

    if (name) {
      deps.push(name);
    }
  });

  return deps;
};
