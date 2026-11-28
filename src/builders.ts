import { kindOf } from './kinds.js';
import { flatten } from './Plugins/color-format.js';
import { buildKeyAliasIndex, resolveKey, tokenKey } from './token-keys.js';
import type {
  CompositeInput,
  CompositeTokenInput,
  CompositeValue,
  FontStack,
  ThemeLayer,
  Token,
  TokenInput,
  TokenInputObject,
  TypeSpec,
  TokenValue,
} from './Token.js';
import { Color } from './TokenTypes/Color/index.js';
import { Dimension, allUnits } from './TokenTypes/Dimension.js';
import type { DimensionUnit } from './TokenTypes/Dimension.js';
import { Duration, durationUnits } from './TokenTypes/Duration.js';
import type { DurationUnit } from './TokenTypes/Duration.js';
import { isFontNameList } from './TokenTypes/font-family.js';
import { isRefString } from './TokenTypes/ref-guard.js';
import { isFirstClassValue } from './type-classifiers.js';

const arrayKeys = new Set(Object.getOwnPropertyNames(Array.prototype));

/**
 * A builder's first argument: a bare type string, or a {@link TypeSpec}
 * object carrying a documentation-only `preview` hint alongside the type.
 */
export type TypeArg = string | TypeSpec;

const normalizeTypeArg = (arg: TypeArg): TypeSpec =>
  typeof arg === 'string' ? { type: arg } : arg;

// Attach the optional `preview` hint to a built token. Kept as a helper so
// the three group builders stamp it identically and only when present.
const withPreview = <T extends Token>(token: T, { preview }: Omit<TypeSpec, 'type'>): T =>
  preview ? { ...token, preview } : token;

// Numeric-string keys (e.g. "0", "1") are valid array indices — defining a
// property at that key overwrites the array slot, corrupting iteration.
// Skip the by-name shortcut for these; access the value via .find(...) instead.
const isArrayIndex = (n: string): boolean => /^\d+$/.test(n) && Number(n) < 2 ** 32 - 1;

const INPUT_KEYS: ReadonlySet<string> = new Set(['value', 'usage', 'modes', 'link']);

const isTokenInputObject = (v: unknown): v is TokenInputObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !isFirstClassValue(v) && 'value' in v;

const resolveTokenInput = (name: string, input: TokenInput): Omit<Token, 'type'> => {
  if (Array.isArray(input)) {
    return { name, value: input[0], usage: input[1] };
  }

  if (isTokenInputObject(input)) {
    const unknown = Object.keys(input).find(key => !INPUT_KEYS.has(key));

    if (unknown !== undefined) {
      throw new Error(
        `token "${name}" has an unknown key ${JSON.stringify(unknown)} beside \`value\`. ` +
          `An entry with \`value\` takes only \`usage\`, \`modes\` and \`link\`. ` +
          `If the object is itself the value, declare it with composite().`,
      );
    }

    const { value, usage, modes, link } = input;
    const token: Omit<Token, 'type'> = { name, value };

    if (usage) {
      token.usage = usage;
    }

    if (modes) {
      token.modes = modes;
    }

    if (link) {
      token.link = link;
    }

    return token;
  }

  return { name, value: input };
};

const COMPOSITE_ENTRY_KEYS = new Set(['value', 'usage', 'modes']);

const resolveCompositeInput = (name: string, input: CompositeTokenInput): Omit<Token, 'type'> => {
  if (input === null || input === undefined) {
    throw new Error(`composite(): token "${name}" has no value (got ${input})`);
  }

  if (Array.isArray(input)) {
    return { name, value: input[0], usage: input[1] };
  }

  // A `ref()` entry is a token-input object too: its value is a `{ref}` string.
  if (isRefString((input as TokenInputObject).value)) {
    return resolveTokenInput(name, input as TokenInputObject);
  }

  // `{ value, usage }` is an entry whatever `value` holds; an object with any
  // other key beside an object `value` is a mistake, reported below.
  const keys = typeof input === 'object' ? Object.keys(input) : [];
  const wraps = keys.length > 1 && keys.every(key => COMPOSITE_ENTRY_KEYS.has(key));

  if (typeof input === 'object' && 'value' in input && (typeof input.value === 'object' || wraps)) {
    const obj = input as { value: CompositeInput; usage?: string; modes?: Record<string, any> };
    const unknown = Object.keys(obj).find(key => !COMPOSITE_ENTRY_KEYS.has(key));

    if (unknown !== undefined) {
      throw new Error(
        `composite(): token "${name}" has an unknown key ${JSON.stringify(unknown)} beside \`value\`. ` +
          `An entry with \`value\` takes only \`usage\` and \`modes\`; put fields inside \`value\`.`,
      );
    }

    const token: Omit<Token, 'type'> = { name, value: obj.value };

    if (obj.usage) {
      token.usage = obj.usage;
    }

    if (obj.modes) {
      token.modes = obj.modes;
    }

    return token;
  }

  return { name, value: input as CompositeValue };
};

/**
 * Create a group of tokens sharing a type.
 *
 * Values can be:
 * - A plain value: `'#0066cc'` or `16` or `new Color(...)``
 * - A tuple: `['#0066cc', 'Primary brand color']`
 * - An object: `{ value: '#0066cc', usage: 'Primary brand color', modes: { dark: '#3399ff' } }`
 *
 * The first argument is normally the type string, but can be an object to
 * attach a documentation-only `preview` hint — useful when a semantic type
 * name wouldn't be recognized by the doc generators' inference:
 *
 * @example
 * ```ts
 * const colors = group('color', {
 *   primary: '#0066cc',
 *   secondary: ['#cc6600', 'Secondary brand color'],
 *   surface: { value: '#ffffff', modes: { dark: '#1a1a1a' } },
 * });
 *
 * // Name the group whatever you like; tell the docs how to picture it:
 * const elevation = group({ type: 'elevation', preview: 'shadow' }, {
 *   card: new BoxShadow(0, 1, 2, 0, '#0003'),
 * });
 * ```
 */
type ExtractFromObject<T> = T extends { value: infer V } ? V : T;
type ExtractTokenValue<T> = T extends [infer V, string] ? V : ExtractFromObject<T>;

export type TokenGroup<E extends Record<string, TokenInput>> = Token[] & {
  [K in keyof E]: ExtractTokenValue<E[K]>;
};

export const group = <E extends Record<string, TokenInput>>(
  typeArg: TypeArg,
  entries: E,
): TokenGroup<E> => {
  if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) {
    throw new TypeError(`group(): entries must be a plain object, got ${typeof entries}`);
  }

  const { type, ...hints } = normalizeTypeArg(typeArg);

  // Under a font-family type a list of names is a font stack, not a value and
  // its usage. A stack with a usage is `[[...names], usage]`.
  const stack = (input: TokenInput): FontStack | null =>
    kindOf({ type }) === 'fontFamily' && isFontNameList(input) ? input : null;

  const result = Object.entries(entries).map(([name, input]) =>
    withPreview(
      {
        ...(stack(input) === null
          ? resolveTokenInput(name, input)
          : { name, value: stack(input) as FontStack }),
        type,
        group: type,
      },
      hints,
    ),
  );

  for (const token of result) {
    // A name an array already has (`flat`, `fill`, `length`) is a token like
    // any other; it only gets no by-name shortcut, which would shadow the array's.
    if (arrayKeys.has(token.name) || isArrayIndex(token.name)) {
      continue;
    }

    Object.defineProperty(result, token.name, { value: token.value, enumerable: false });
  }

  return result as TokenGroup<E>;
};

/**
 * Create a scale of tokens — useful for spacing, font sizes, z-indices, etc.
 *
 * @example
 * ```ts
 * const spacing = scale('spacing', {
 *   xs: '0.25rem',
 *   sm: '0.5rem',
 *   md: '1rem',
 *   lg: '1.5rem',
 * });
 *
 * // Or with a numeric array + transform:
 * const fontSizes = scale('fontSize', [10, 12, 14, 16, 18, 20, 24, 36], {
 *   transform: n => `${n * 0.0625}rem`,
 *   names: ['100', '200', '300', '400', '500', '600', '700', '800'],
 * });
 * ```
 */
export const scale = (
  typeArg: TypeArg,
  values: Record<string, TokenInput> | number[],
  options?: { names?: string[]; transform?: (n: number) => TokenValue; usage?: string },
): Token[] => {
  if (!Array.isArray(values) && (typeof values !== 'object' || values === null)) {
    throw new TypeError(`scale(): values must be a plain object or array, got ${typeof values}`);
  }

  const { type, ...hints } = normalizeTypeArg(typeArg);

  if (Array.isArray(values)) {
    const { names, transform = (n: number) => n, usage } = options ?? {};

    return values.map((v, i) => {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        throw new Error(`scale(): values[${i}] must be a finite number, got ${v}`);
      }

      const name = names?.[i] ?? String(i);
      const token: Token = { name, value: transform(v), type, group: type };

      if (usage) {
        token.usage = usage;
      }

      return withPreview(token, hints);
    });
  }

  const { transform, usage } = options ?? {};
  const scaled = <V>(v: V): V | TokenValue =>
    typeof v === 'number' && transform ? transform(v) : v;
  // A number is transformed wherever an entry carries one: bare, in a
  // `[value, usage]` tuple, or as an object entry's `value` and mode values.
  const scaleInput = (input: TokenInput): TokenInput => {
    if (Array.isArray(input)) {
      return [scaled(input[0]), input[1]];
    }

    if (!isTokenInputObject(input)) {
      return scaled(input);
    }

    const { modes } = input;
    const value = scaled(input.value);

    return modes
      ? {
          ...input,
          value,
          modes: Object.fromEntries(Object.entries(modes).map(([k, v]) => [k, scaled(v)])),
        }
      : { ...input, value };
  };
  const entries = transform
    ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, scaleInput(v)]))
    : values;

  // Re-pass the original arg so `group` applies the same preview stamping.
  const result = group(typeArg, entries);

  if (usage) {
    for (const token of result) {
      token.usage ??= usage;
    }
  }

  return result;
};

/**
 * Create a composite token (typography, border, shadow, etc.)
 *
 * @example
 * ```ts
 * const heading = composite('typography', {
 *   h1: { fontFamily: 'Rubik', fontSize: '2.5rem', fontWeight: 700, lineHeight: 1.2 },
 *   h2: { fontFamily: 'Rubik', fontSize: '2rem', fontWeight: 700, lineHeight: 1.3 },
 * });
 * ```
 */
export const composite = (
  typeArg: TypeArg,
  entries: Record<string, CompositeTokenInput>,
): Token[] => {
  const { type, ...hints } = normalizeTypeArg(typeArg);

  return Object.entries(entries).map(([name, input]) => {
    const token = withPreview({ ...resolveCompositeInput(name, input), type, group: type }, hints);
    const compositeValue = token.value;

    if (
      typeof compositeValue === 'object' &&
      compositeValue !== null &&
      !isFirstClassValue(compositeValue) &&
      !Array.isArray(compositeValue)
    ) {
      for (const [field, fieldVal] of Object.entries(compositeValue as Record<string, unknown>)) {
        if (
          typeof fieldVal === 'object' &&
          fieldVal !== null &&
          !isFirstClassValue(fieldVal) &&
          !Array.isArray(fieldVal)
        ) {
          throw new Error(
            `composite(): nested objects are not supported. Token "${name}" field "${field}" contains an object. Flatten your composite or split into separate tokens.`,
          );
        }
      }
    }

    return token;
  });
};

// TODO: consider supporting custom text colors beyond black/white for cases where neither meets WCAG AA
/**
 * Determine the best contrasting text color (black or white) for a given background.
 *
 * Uses WCAG contrast ratio to pick the candidate with higher contrast.
 *
 * @example
 * ```ts
 * onColor(new Color('#0066cc'))                // => white (dark bg)
 * onColor(new Color('#ffe335'))                // => dark (light bg)
 * onColor('#0066cc', { dark: '#222', light: '#fff' })
 * ```
 */
export const onColor = (
  color: Color | string,
  {
    dark = new Color(40, 50, 56),
    light = new Color(255, 255, 255),
  }: { dark?: Color | string; light?: Color | string } = {},
): Color => {
  const given = color instanceof Color ? color : new Color(color);
  // A translucent background is judged as it renders over white.
  const c = given.alpha < 1 ? flatten(given, new Color(255, 255, 255)) : given;
  // A translucent candidate is judged as it renders over the background.
  const over = (candidate: Color | string): Color => {
    const text = candidate instanceof Color ? candidate : new Color(candidate);

    return text.alpha < 1 ? flatten(text, c) : text;
  };
  const d = over(dark);
  const l = over(light);

  // WCAG contrast ratio: (L1 + 0.05) / (L2 + 0.05) where L1 > L2
  const cLum = c.luminance();
  const dLum = d.luminance();
  const lLum = l.luminance();

  const contrastWithDark =
    cLum > dLum ? (cLum + 0.05) / (dLum + 0.05) : (dLum + 0.05) / (cLum + 0.05);
  const contrastWithLight =
    cLum > lLum ? (cLum + 0.05) / (lLum + 0.05) : (lLum + 0.05) / (cLum + 0.05);

  const chosen = contrastWithDark > contrastWithLight ? dark : light;

  return chosen instanceof Color ? chosen : new Color(chosen);
};

/**
 * Generate "on" color tokens for a set of named colors.
 *
 * For each entry in the input map, creates a token named `on{Name}` with
 * the best contrasting text color.
 *
 * @example
 * ```ts
 * const onColors = onColors('color', {
 *   primary: new Color('#0066cc'),
 *   secondary: new Color('#cc6600'),
 * });
 * // => [{ name: 'onPrimary', type: 'color', value: Color(white) }, ...]
 * ```
 */
export const onColors = (
  type: string,
  colors: Record<string, Color | string>,
  options?: { dark?: Color | string; light?: Color | string },
): Token[] =>
  Object.entries(colors).map(([name, color]) => ({
    name: `on${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    type,
    group: type,
    value: onColor(color, options),
  }));

/**
 * Convert a pixel value to a rem-based Dimension (assuming 16px base).
 * The name `dp` stands for "density-independent pixel" — a concept borrowed
 * from Android's display system. In web terms: converts a px design spec
 * value to its rem equivalent.
 *
 * @example
 * ```ts
 * dp(16)  // => Dimension(1, 'rem')
 * dp(8)   // => Dimension(0.5, 'rem')
 * ```
 */
export const dp = (px: number): Dimension => {
  if (!Number.isFinite(px)) {
    throw new Error(`dp(): value must be a finite number, got ${px}`);
  }

  return new Dimension(px / 16, 'rem');
};

/**
 * Create a Dimension value.
 *
 * @example
 * ```ts
 * dim(16, 'px')  // => Dimension(16, 'px')
 * dim(1, 'rem')  // => Dimension(1, 'rem')
 * ```
 */
export const dim = (value: number, unit: DimensionUnit): Dimension => {
  if (!Number.isFinite(value)) {
    throw new Error(`dim(): value must be a finite number, got ${value}`);
  }

  if (!allUnits.has(unit)) {
    throw new Error(`dim(): invalid unit "${unit}". Valid units: ${[...allUnits].join(', ')}`);
  }

  return new Dimension(value, unit);
};

/**
 * Create a Duration value.
 *
 * @example
 * ```ts
 * dur(200, 'ms')  // => Duration(200, 'ms')
 * dur(0.3, 's')   // => Duration(0.3, 's')
 * ```
 */
export const dur = (value: number, unit: DurationUnit): Duration => {
  if (!Number.isFinite(value)) {
    throw new Error(`dur(): value must be a finite number, got ${value}`);
  }

  if (!durationUnits.has(unit)) {
    throw new Error(`dur(): invalid unit "${unit}". Valid units: ${[...durationUnits].join(', ')}`);
  }

  return new Duration(value, unit);
};

/**
 * Merge multiple token arrays into one.
 *
 * @example
 * ```ts
 * const all = tokens(colors, spacing, fontSizes, typography);
 * ```
 */
export const tokens = (...groups: Token[][]): Token[] => groups.flat();

/**
 * Create a theme layer — a named partial override of a token set.
 *
 * @example
 * ```ts
 * const dark = theme('dark', colors, { background: '#1a1a1a', text: '#eee' });
 * const highContrast = theme('high-contrast', dark, { text: '#fff' });
 * ```
 */
export const theme = (
  name: string,
  source: Token[] | ThemeLayer,
  overrides: Record<string, TokenValue>,
): ThemeLayer => {
  const isTokenArray = Array.isArray(source);
  const tokenNames = isTokenArray ? source.map(token => tokenKey(token)) : source.tokenNames;
  const keyIndex = buildKeyAliasIndex(tokenNames);
  const resolvedOverrides: Record<string, TokenValue> = {};

  for (const key of Object.keys(overrides)) {
    const resolved = resolveKey(key, keyIndex);

    if (resolved.status === 'missing') {
      throw new Error(
        `Theme "${name}": unknown token "${key}". Available: ${tokenNames.join(', ')}`,
      );
    }

    if (resolved.status === 'ambiguous') {
      throw new Error(
        `Theme "${name}": ambiguous token name "${key}". Matches: ${resolved.candidates.join(', ')}. ` +
          `Use the qualified name (e.g. "${resolved.candidates[0]}") to disambiguate, or rename one of the tokens.`,
      );
    }

    // A `ref()` or `{ value }` input is unwrapped, as `group()` unwraps one. An
    // object with any other key is a composite value that has a `value` field.
    const input: unknown = overrides[key];

    if (isTokenInputObject(input) && (input.link !== undefined || input.modes !== undefined)) {
      throw new Error(
        `Theme "${name}": the override for "${key}" carries \`${input.link !== undefined ? 'link' : 'modes'}\`. ` +
          `A theme override is one value: use ref() without \`link\`, and one theme per mode.`,
      );
    }

    const wraps =
      isTokenInputObject(input) && Object.keys(input).every(field => INPUT_KEYS.has(field));

    resolvedOverrides[resolved.key] = wraps
      ? ((input as TokenInputObject).value as TokenValue)
      : overrides[key]!;
  }

  const merged = isTokenArray ? resolvedOverrides : { ...source.overrides, ...resolvedOverrides };

  return { name, tokenNames, overrides: merged };
};

/** Options for {@link ref}. */
export type RefOptions = {
  /** Documentation string, same as passing a bare string as the second arg. */
  usage?: string;
  /**
   * Emit this reference as a live *alias* to the target rather than baking in
   * its resolved value. Reference-aware generators (CssVars, ScssVars, Dtcg)
   * emit `var(--target)` / `$target` / `{target}`; every other generator, and
   * `resolveReferences()`, still see the flattened concrete value. Default:
   * `false` (flatten).
   *
   * Use this for the "styling hooks" pattern — a consumer that overrides the
   * target token at runtime gets the aliasing token updated live — and for
   * small theme layers that move a shared ramp tier and let every semantic
   * token referencing it follow.
   */
  link?: boolean;
};

/**
 * Create a token that references another token by name.
 * References are resolved before plugins run.
 *
 * The second argument may be a bare usage string, or an options object. Pass
 * `{ link: true }` to emit the reference as a live alias in reference-aware
 * formats instead of flattening it (see {@link RefOptions.link}).
 *
 * @example
 * ```ts
 * const colors = group('color', {
 *   primary: '#0066cc',
 *   link: ref('primary'),
 *   linkHover: ref('primary', 'Hover state for links'),
 *   // Emits `var(--color-primary)` in CSS, resolved by the browser at runtime:
 *   surface: ref('primary', { link: true }),
 * });
 * ```
 */
export const ref = (tokenName: string, usageOrOptions?: string | RefOptions): TokenInputObject => {
  if (!tokenName || typeof tokenName !== 'string') {
    throw new Error(`ref(): token name must be a non-empty string`);
  }

  if (tokenName !== tokenName.trim()) {
    throw new Error(
      `ref(): token name ${JSON.stringify(tokenName)} has leading or trailing whitespace`,
    );
  }

  // `ref('{primary}')` would emit the literal `{{primary}}`.
  if (!isRefString(`{${tokenName}}`)) {
    throw new Error(
      `ref(): pass the token name without braces: ref("primary"), not ref(${JSON.stringify(tokenName)})`,
    );
  }

  const { usage, link } =
    typeof usageOrOptions === 'string'
      ? { usage: usageOrOptions, link: false }
      : (usageOrOptions ?? {});

  const result: TokenInputObject = { value: `{${tokenName}}` };

  if (usage) {
    result.usage = usage;
  }

  if (link) {
    result.link = tokenName;
  }

  return result;
};
