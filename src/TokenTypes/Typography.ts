import { authoredText } from './authored.js';
import { Dimension } from './Dimension.js';
import { cssFontFamily } from './font-family.js';
import { WEIGHT_KEYWORDS } from './font-weight.js';
import { CSS_NUMBER, assertNotPaddedRef, formatNumber } from './parse-utils.js';
import type { RefFields } from './ref-guard.js';
import { assertNotRef, isRefString } from './ref-guard.js';

// ─── Field coercion ──────────────────────────────────────────
// Every coercion passes a `{ref}` string through untouched: references are
// resolved later by `resolve.ts` (which rebuilds the wrapper via the RefFields
// protocol), then the resolved concrete value flows back through these helpers.

// A font stack is one-or-more family names. An array is kept as an array so
// each element stays individually resolvable (`["{font.body}", "sans-serif"]`)
// and is joined to the comma-separated CSS form on read, so every
// getter/serializer sees a single string. A plain string (including a `{ref}`)
// passes through. A resolved element may itself be a stack, hence the flatten.
const toFamily = (value: string | readonly string[]): string | readonly string[] => {
  const names: unknown[] = [value].flat(2);

  if (names.length === 0 || !names.every(name => typeof name === 'string' && name.trim() !== '')) {
    throw new Error(
      `Typography fontFamily must be a font name or a non-empty list of them, ` +
        `got ${JSON.stringify(value)}`,
    );
  }

  names.forEach(name => assertNotPaddedRef(name, 'Typography fontFamily'));

  return Array.isArray(value) ? (names as string[]) : (value as string);
};

// A unitless field is a number, or a `{ref}` string emitted verbatim.
const fmt = (n: number | string): string => (typeof n === 'number' ? formatNumber(n) : n);

// A function (`clamp(...)`, `calc(...)`, `var(...)`) or one of a field's own
// keywords is CSS teikn does not read: it is kept as written.
const isCssFunction = (value: unknown): value is string =>
  typeof value === 'string' && /^-?[a-z][a-z-]*\(.*\)$/is.test(value);

const SIZE_KEYWORDS = new Set(
  'xx-small x-small small medium large x-large xx-large xxx-large smaller larger math'.split(' '),
);

// fontSize / letterSpacing are lengths. We accept a `Dimension` or a CSS
// string and coerce to `Dimension`, mirroring how `Transition` coerces its
// `Duration` fields. A bare `number` is rejected: a length without a unit is
// ambiguous (px? rem?), and forcing the author to say `dim(16, "px")` / `dp(16)`
// keeps the unit explicit.
const toDimension = (value: Dimension | string, field: string): Dimension | string => {
  if (value instanceof Dimension || (field === 'fontSize' && SIZE_KEYWORDS.has(value))) {
    return value;
  }

  if (value === null || value === undefined) {
    throw new Error(`Typography ${field} is required, got ${value}`);
  }

  if (typeof value === 'number') {
    throw new Error(
      `Typography ${field} must carry a unit — pass a Dimension (e.g. \`dp(16)\` or ` +
        `\`dim(16, "px")\`) rather than the bare number ${value}.`,
    );
  }

  if (isRefString(value) || isCssFunction(value)) {
    return value;
  }

  // An object (`{ value, unit }`) is the constructor's to read or refuse.
  const parsed = typeof value === 'string' ? Dimension.tryParse(value) : new Dimension(value);

  if (parsed === null) {
    throw new Error(`Typography ${field} must be a CSS length, got ${JSON.stringify(value)}`);
  }

  return parsed;
};

const numberRe = new RegExp(`^${CSS_NUMBER}$`, 'i');

// fontWeight / lineHeight are unitless numbers (see the DTCG `number` type).
// A numeric string is tolerated so authors can paste values from a spec.
const toNumber = (value: number | string, field: string): number | string => {
  if (
    (field === 'lineHeight' && value === 'normal') ||
    isRefString(value) ||
    isCssFunction(value)
  ) {
    return value;
  }

  // Decimal numbers only: `Number()` alone would read `""` as 0 and `"0x10"` as 16.
  const n = typeof value === 'number' || numberRe.test(String(value).trim()) ? Number(value) : NaN;

  if (!Number.isFinite(n)) {
    throw new Error(`Typography ${field} must be a finite number, got ${JSON.stringify(value)}`);
  }

  return n;
};

// The limits CSS puts on the `font` shorthand's parts. A `{ref}` is checked
// when it resolves and the wrapper is rebuilt.
const toFontSize = (value: Dimension | string): Dimension | string => {
  const size = toDimension(value, 'fontSize');

  if (size instanceof Dimension && size.unit === 'fr') {
    throw new Error(`Typography fontSize must be a length or percentage, got ${size}`);
  }

  if (size instanceof Dimension && size.value < 0) {
    throw new Error(`Typography fontSize cannot be negative, got ${size}`);
  }

  return size;
};

const toFontWeight = (value: number | string): number | string => {
  if (typeof value === 'string' && WEIGHT_KEYWORDS.has(value)) {
    return value;
  }

  const weight = toNumber(value, 'fontWeight');

  if (typeof weight === 'number' && (weight < 1 || weight > 1000)) {
    throw new Error(`Typography fontWeight must be between 1 and 1000, got ${weight}`);
  }

  return weight;
};

const toLineHeight = (value: number | string): number | string => {
  // A line height may also be a length or a percentage (`24px`, `150%`).
  if (typeof value === 'string' && !numberRe.test(value.trim()) && Dimension.tryParse(value)) {
    return value;
  }

  const lineHeight = toNumber(value, 'lineHeight');

  if (typeof lineHeight === 'number' && lineHeight < 0) {
    throw new Error(`Typography lineHeight cannot be negative, got ${lineHeight}`);
  }

  return lineHeight;
};

// letterSpacing is a length, except for the `"normal"` keyword which is
// preserved verbatim. Any other string is coerced to a Dimension.
const toLetterSpacing = (value: Dimension | string): Dimension | string => {
  if (value instanceof Dimension || value === 'normal' || isRefString(value)) {
    return value;
  }

  return toDimension(value, 'letterSpacing');
};

// ─── Input ───────────────────────────────────────────────────

// Any field also accepts a `{tokenName}` reference string, resolved per-field.
export type TypographyInput = {
  fontFamily: string | readonly string[];
  fontSize: Dimension | string;
  fontWeight?: number | string;
  lineHeight?: number | string;
  /** `"normal"`, a `Dimension`, or any CSS length string. */
  letterSpacing?: Dimension | string;
};

// ─── Typography ──────────────────────────────────────────────

/**
 * A composite typography value (DTCG `typography`): font family, size, weight,
 * line-height, and optional letter-spacing in one named token.
 *
 * Any field may be a `{tokenName}` reference string, resolved per-field before
 * generation (the wrapper implements the {@link RefFields} protocol). A
 * whole-value reference, by contrast, should be the token value itself, not a
 * `Typography` — see {@link assertNotRef}.
 *
 * `toString()` emits the CSS `font` shorthand. Note that `letterSpacing` is not
 * representable in that shorthand and is therefore omitted from it; the getter
 * still exposes it for generators (e.g. Html docs) that read fields directly.
 *
 * @example
 * ```ts
 * new Typography({
 *   fontFamily: ["Inter", "system-ui", "sans-serif"],
 *   fontSize: dp(16),
 *   fontWeight: 400,
 *   lineHeight: 1.5,
 * }).toString(); // "400 1rem/1.5 Inter, system-ui, sans-serif"
 *
 * // Per-field references:
 * new Typography({ fontFamily: "{font.body}", fontSize: "{fontSize.md}" });
 * ```
 */
export class Typography implements RefFields {
  /** @internal brand — do not use directly; see `isFirstClassValue()` */
  readonly __teikn_fcv__: true = true;
  readonly #fontFamily: string | readonly string[];
  readonly #fontSize: Dimension | string;
  readonly #fontWeight: number | string | null;
  readonly #lineHeight: number | string | null;
  readonly #letterSpacing: Dimension | string | null;

  constructor(input: TypographyInput | Typography) {
    if (input instanceof Typography) {
      this.#fontFamily = input.#fontFamily;
      this.#fontSize = input.#fontSize;
      this.#fontWeight = input.#fontWeight;
      this.#lineHeight = input.#lineHeight;
      this.#letterSpacing = input.#letterSpacing;

      return;
    }

    if (typeof input === 'string') {
      assertNotRef(input, 'Typography');

      throw new Error(
        `Typography cannot be parsed from a string — there is no unambiguous single-string form ` +
          `(letter-spacing is not part of the CSS \`font\` shorthand). Construct it from an object: ` +
          `\`new Typography({ fontFamily, fontSize, fontWeight, lineHeight })\`.`,
      );
    }

    this.#fontFamily = toFamily(input.fontFamily);
    this.#fontSize = toFontSize(input.fontSize);
    this.#fontWeight = input.fontWeight !== undefined ? toFontWeight(input.fontWeight) : null;
    this.#lineHeight = input.lineHeight !== undefined ? toLineHeight(input.lineHeight) : null;
    this.#letterSpacing =
      input.letterSpacing === undefined ? null : toLetterSpacing(input.letterSpacing);
  }

  get fontFamily(): string {
    return cssFontFamily(this.#fontFamily);
  }
  get fontSize(): Dimension | string {
    return this.#fontSize;
  }
  /** The numeric weight; a keyword such as `"bold"` reads as its number. */
  get fontWeight(): number | string | null {
    const weight = this.#fontWeight;

    return typeof weight === 'string' ? (WEIGHT_KEYWORDS.get(weight) ?? weight) : weight;
  }
  get lineHeight(): number | string | null {
    return this.#lineHeight;
  }
  get letterSpacing(): Dimension | string | null {
    return this.#letterSpacing;
  }

  // ─── Immutable setters ──────────────────────────────────────

  with(updates: Partial<TypographyInput>): Typography {
    const next: TypographyInput = {
      fontFamily: updates.fontFamily ?? this.#fontFamily,
      fontSize: updates.fontSize ?? this.#fontSize,
    };
    const fontWeight = updates.fontWeight ?? this.#fontWeight;

    if (fontWeight !== null) {
      next.fontWeight = fontWeight;
    }

    const lineHeight = updates.lineHeight ?? this.#lineHeight;

    if (lineHeight !== null) {
      next.lineHeight = lineHeight;
    }

    const letterSpacing = updates.letterSpacing ?? this.#letterSpacing;

    if (letterSpacing !== null) {
      next.letterSpacing = letterSpacing;
    }

    return new Typography(next);
  }

  // ─── Per-field reference protocol ────────────────────────────

  /** @internal */
  __teikn_fields__(): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      fontFamily: typeof this.#fontFamily === 'string' ? this.#fontFamily : [...this.#fontFamily],
      fontSize: this.#fontSize,
    };

    if (this.#fontWeight !== null) {
      fields.fontWeight = this.#fontWeight;
    }

    if (this.#lineHeight !== null) {
      fields.lineHeight = this.#lineHeight;
    }

    if (this.#letterSpacing !== null) {
      fields.letterSpacing = this.#letterSpacing;
    }

    return fields;
  }

  /** @internal */
  // oxlint-disable-next-line class-methods-use-this -- protocol method, detected per-instance
  __teikn_fromFields__(fields: Record<string, unknown>): Typography {
    return new Typography(fields as TypographyInput);
  }

  // ─── Serialization ──────────────────────────────────────────

  toJSON(): string {
    return this.toString();
  }

  /**
   * CSS `font` shorthand: `[weight] size[/line-height] family`. `letterSpacing`
   * is intentionally excluded — it has no place in the `font` shorthand.
   */
  toString(): string {
    const written = authoredText(this);

    if (written !== undefined) {
      return written;
    }

    const size = String(this.#fontSize);
    const sizeLine = this.#lineHeight !== null ? `${size}/${fmt(this.#lineHeight)}` : size;

    const weight = this.fontWeight;

    return [weight !== null ? fmt(weight) : null, sizeLine, this.fontFamily]
      .filter((part): part is string => part !== null)
      .join(' ');
  }

  // ─── Static helpers ──────────────────────────────────────────

  static from(value: Typography | TypographyInput): Typography {
    return new Typography(value);
  }
}
