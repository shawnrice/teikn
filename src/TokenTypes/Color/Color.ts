import { authoredText } from '../authored.js';
import { assertNotRef } from '../ref-guard.js';
import type { Space, SpaceData } from './ColorSpace.js';
import { convertWithIntermediates } from './ColorSpace.js';
import { RGBToHex } from './conversions.js';
import type { NamedColorValue } from './namedColors.js';
import { namedColorsByValue } from './namedColors.js';
import { HSLOperations } from './operations/HSLOperations.js';
import { LABOperations } from './operations/LABOperations.js';
import { LCHOperations } from './operations/LCHOperations.js';
import { OklabOperations } from './operations/OklabOperations.js';
import { OklchOperations } from './operations/OklchOperations.js';
import { RGBOperations } from './operations/RGBOperations.js';
import { XYZOperations } from './operations/XYZOperations.js';
import { parseColorString, tryParseColorString } from './parseColorString.js';
import type {
  ColorBlindnessType,
  ColorFormat,
  HSL,
  HSLA,
  LAB,
  LABA,
  LCH,
  LCHA,
  Oklab,
  OklabA,
  Oklch,
  OklchA,
  RGB,
  RGBA,
  XYZ,
  XYZA,
} from './types.js';
import {
  assertFinite,
  byteRange,
  clamp,
  normalizeDegrees,
  percentRange,
  round,
  toPercent,
} from './util.js';
import { closest } from './xkcdNamedColors.js';

// Symbol for internal construction — only accessible within this module and operations
const INTERNAL: unique symbol = Symbol('Color.internal');

export type InternalCreate = (space: Space, data: SpaceData[Space], alpha: number) => Color;

// CSS Color 4 serialization precision per color space
const PRECISION_ALPHA = 4;
const PRECISION_LAB = 2;
const PRECISION_XYZ = 5;
// Oklab/Oklch L, a, b, C sit in tiny ranges (~0..1 / ~-0.4..0.4) so they need
// more decimals; hue is in degrees and needs fewer.
const PRECISION_OKLAB = 5;
const PRECISION_OK_HUE = 3;
// Two decimals on hue and on the s/l percentages round-trips every 8-bit sRGB color.
const PRECISION_HSL = 2;

// Clamp / wrap components to the ranges CSS accepts, so every color a caller can
// build serializes to a string the parser reads back.
const normalize = (space: Space, data: SpaceData[Space]): SpaceData[Space] => {
  const [a, b, c] = data;

  switch (space) {
    case 'rgb':
      return [byteRange(a), byteRange(b), byteRange(c)];
    case 'hsl':
      return [normalizeDegrees(a), percentRange(b), percentRange(c)];
    case 'lab':
      return [clamp(0, 100, a), b, c];
    case 'lch':
      return [clamp(0, 100, a), Math.max(0, b), normalizeDegrees(c)];
    case 'oklab':
      return [percentRange(a), b, c];
    case 'oklch':
      return [percentRange(a), Math.max(0, b), normalizeDegrees(c)];
    default:
      return [a, b, c];
  }
};

// Far beyond any real color, and small enough that the cubes in the Lab / Oklab
// conversions and the seventh powers in deltaE stay finite. Anything larger
// would overflow to Infinity and then NaN, so it is rejected when a color is built.
const MAX_COMPONENT = 1e9;

const isRepresentable = (data: SpaceData[Space]): boolean =>
  data.every(v => Math.abs(v) <= MAX_COMPONENT);

const assertRepresentable = (space: Space, data: SpaceData[Space]): void => {
  if (!isRepresentable(data)) {
    throw new Error(
      `Color: ${space} components must be within ±${MAX_COMPONENT}, got (${data.join(', ')})`,
    );
  }
};

// String formatters — each handles both opaque and alpha variants. CSS Color 4
// syntax throughout: space-separated components and `/ alpha`.
const fmtTriplet = (
  name: string,
  precision: number,
  a: number,
  b: number,
  c: number,
  alpha?: number,
): string => {
  const core = `${round(precision, a)} ${round(precision, b)} ${round(precision, c)}`;

  return alpha !== undefined
    ? `${name}(${core} / ${round(PRECISION_ALPHA, alpha)})`
    : `${name}(${core})`;
};

// Modern CSS oklab()/oklch() use space-separated components (never commas).
const fmtOkTriplet = (
  name: string,
  a: number,
  b: number,
  c: number,
  cPrecision: number,
  alpha?: number,
): string => {
  const core = `${round(PRECISION_OKLAB, a)} ${round(PRECISION_OKLAB, b)} ${round(cPrecision, c)}`;

  return alpha !== undefined
    ? `${name}(${core} / ${round(PRECISION_ALPHA, alpha)})`
    : `${name}(${core})`;
};

// A hue just under 360 rounds up to 360, which parses back as 0 — wrap it here
// so a serialized color re-serializes to the same string.
const wrapHue = (precision: number, hue: number): number => round(precision, hue) % 360;

const fmt = {
  // `rgb()` and `hsl()` print an alpha only when it is not 1.
  rgb: ([r, g, b, alpha]: RGBA): string => {
    const a = round(PRECISION_ALPHA, alpha);

    return a === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
  },
  // The legacy comma spelling, for consumers that cannot read the modern one.
  rgba: ([r, g, b, alpha]: RGBA): string =>
    `rgba(${r}, ${g}, ${b}, ${round(PRECISION_ALPHA, alpha)})`,
  hsl: ([h, s, l, alpha]: HSLA): string => {
    const core = `${wrapHue(PRECISION_HSL, h)} ${toPercent(s, PRECISION_HSL)} ${toPercent(l, PRECISION_HSL)}`;
    const a = round(PRECISION_ALPHA, alpha);

    return a === 1 ? `hsl(${core})` : `hsl(${core} / ${a})`;
  },
  hsla: ([h, s, l, alpha]: HSLA): string =>
    `hsla(${wrapHue(PRECISION_HSL, h)}, ${toPercent(s, PRECISION_HSL)}, ${toPercent(l, PRECISION_HSL)}, ${round(PRECISION_ALPHA, alpha)})`,
  // A lightness converted from another space can land outside the range the
  // parser clamps to; clamp it on the way out so the string reads back unchanged.
  lab: (values: LAB | LABA): string => {
    const [lightness, a, b] = values;
    const L = clamp(0, 100, lightness);

    return values.length === 4
      ? fmtTriplet('lab', PRECISION_LAB, L, a, b, values[3])
      : fmtTriplet('lab', PRECISION_LAB, L, a, b);
  },
  lch: (values: LCH | LCHA): string => {
    const [lightness, c, h] = values;
    const L = clamp(0, 100, lightness);

    return values.length === 4
      ? fmtTriplet('lch', PRECISION_LAB, L, c, wrapHue(PRECISION_LAB, h), values[3])
      : fmtTriplet('lch', PRECISION_LAB, L, c, wrapHue(PRECISION_LAB, h));
  },
  xyz: (values: XYZ | XYZA): string => {
    const [x, y, z] = values;

    return values.length === 4
      ? fmtTriplet('xyz', PRECISION_XYZ, x, y, z, values[3])
      : fmtTriplet('xyz', PRECISION_XYZ, x, y, z);
  },
  oklab: (values: Oklab | OklabA): string => {
    const [lightness, a, b] = values;
    const L = percentRange(lightness);

    return values.length === 4
      ? fmtOkTriplet('oklab', L, a, b, PRECISION_OKLAB, values[3])
      : fmtOkTriplet('oklab', L, a, b, PRECISION_OKLAB);
  },
  oklch: (values: Oklch | OklchA): string => {
    const [lightness, c, h] = values;
    const L = percentRange(lightness);

    return values.length === 4
      ? fmtOkTriplet('oklch', L, c, wrapHue(PRECISION_OK_HUE, h), PRECISION_OK_HUE, values[3])
      : fmtOkTriplet('oklch', L, c, wrapHue(PRECISION_OK_HUE, h), PRECISION_OK_HUE);
  },
};

// Maps each stored color space to the CSS format that round-trips it losslessly.
// Used by `toString('native')` (and the formatless default) to preserve the
// space a color was authored in rather than flattening everything to rgb.
const NATIVE_FORMAT: Record<Space, ColorFormat> = {
  rgb: 'rgb',
  hsl: 'hsl',
  xyz: 'xyz',
  lab: 'lab',
  lch: 'lch',
  oklab: 'oklab',
  oklch: 'oklch',
};

const ALPHA_FORM: ReadonlyMap<ColorFormat | undefined, ColorFormat> = new Map([
  ['xyz', 'xyza'],
  ['lab', 'laba'],
  ['lch', 'lcha'],
  ['oklab', 'oklaba'],
  ['oklch', 'oklcha'],
]);

const FORMATS =
  'rgb rgba hex hex3 hsl hsla xyz xyza lab laba lch lcha oklab oklaba oklch oklcha named xkcd native'.split(
    ' ',
  );

const quoteList = (items: readonly string[]): string => items.map(x => `'${x}'`).join(', ');

// sRGB linearization / delinearization helpers
const linearize = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const delinearize = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

// WCAG 2.0 uses 0.03928 threshold (slightly different from sRGB's 0.04045)
const wcagLinearize = (x: number): number =>
  x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;

/**
 * A class for working with colors, supporting RGB, HSL, XYZ, LAB, and LCH formats
 * with utilities for color manipulation, contrast checking, and format conversion.
 *
 * Colors are immutable. All mutation methods return new Color instances.
 * Internally, colors are stored in whatever space they were created in,
 * with lazy conversion and caching for other spaces.
 */
export class Color {
  /** @internal brand — do not use directly; see `isFirstClassValue()` */
  readonly __teikn_fcv__: true = true;
  #nativeSpace: Space;
  // The format `toString()` prints in when none is asked for; see `withFormat`.
  #format: ColorFormat | undefined;
  #nativeData: SpaceData[Space];
  #alpha: number;
  #cache: Partial<{ [K in Space]: SpaceData[K] }>;

  // Cached operations objects
  #rgb?: RGBOperations;
  #hsl?: HSLOperations;
  #lab?: LABOperations;
  #lch?: LCHOperations;
  #xyz?: XYZOperations;
  #oklab?: OklabOperations;
  #oklch?: OklchOperations;

  /**
   * Create a color from a string (hex, rgb, hsl, lab, lch, xyz, named color) or Color
   */
  constructor(color: string | Color);
  /**
   * Create a color from RGB(A) values
   * @param r Red component (0-255)
   * @param g Green component (0-255)
   * @param b Blue component (0-255)
   * @param a Alpha component (0-1), defaults to 1
   */
  constructor(r: number, g: number, b: number, a?: number);
  /** @internal */
  constructor(brand: typeof INTERNAL, space: Space, data: SpaceData[Space], alpha: number);
  constructor(
    r: string | Color | number | typeof INTERNAL,
    g?: number | Space,
    b?: number | SpaceData[Space],
    a?: number,
  ) {
    // Internal branded construction
    if (r === INTERNAL) {
      this.#nativeSpace = g as Space;
      this.#nativeData = Object.freeze(b as SpaceData[Space]);
      this.#alpha = a as number;
      assertRepresentable(this.#nativeSpace, this.#nativeData);
      this.#cache = { [this.#nativeSpace]: this.#nativeData };

      return;
    }

    // Copy constructor
    if (r instanceof Color) {
      this.#nativeSpace = r.#nativeSpace;
      this.#nativeData = r.#nativeData;
      this.#alpha = r.#alpha;
      this.#cache = { ...r.#cache };
      this.#format = r.#format;

      return;
    }

    // String constructor
    if (typeof r === 'string') {
      assertNotRef(r, 'Color');
      const parsed = parseColorString(r);
      this.#nativeSpace = parsed.space;
      this.#nativeData = Object.freeze(parsed.data);
      this.#alpha = parsed.alpha;
      assertRepresentable(this.#nativeSpace, this.#nativeData);
      this.#cache = { [this.#nativeSpace]: this.#nativeData };

      return;
    }

    // Numeric RGB constructor
    if (typeof r === 'number' && typeof g === 'number' && typeof b === 'number') {
      // Reject NaN/Infinity up front — otherwise they flow through hexRange
      // (clamp is NaN-preserving) into an invalid hex like `#NaN0000`.
      if (
        !Number.isFinite(r) ||
        !Number.isFinite(g) ||
        !Number.isFinite(b) ||
        (a !== undefined && !Number.isFinite(a))
      ) {
        throw new Error(
          `Color: RGB(A) components must be finite numbers, got (${r}, ${g}, ${b}${a === undefined ? '' : `, ${a}`})`,
        );
      }

      this.#nativeSpace = 'rgb';
      this.#nativeData = Object.freeze([
        byteRange(r),
        byteRange(g as number),
        byteRange(b as number),
      ] as RGB);
      this.#alpha = typeof a === 'number' ? percentRange(a) : 1;
      this.#cache = { rgb: this.#nativeData as RGB };

      return;
    }

    throw new Error('Invalid color constructor arguments');
  }

  static isColor(x: unknown): x is Color {
    return x instanceof this;
  }

  // ─── Internal helpers ──────────────────────────────────────

  #resolve<S extends Space>(space: S): SpaceData[S] {
    const cached = this.#cache[space];

    if (cached) {
      return cached as SpaceData[S];
    }

    const intermediates = convertWithIntermediates(this.#nativeSpace, space, this.#nativeData);
    Object.values(intermediates).forEach(Object.freeze);
    Object.assign(this.#cache, intermediates);

    return this.#cache[space] as SpaceData[S];
  }

  static #new(space: Space, data: SpaceData[Space], alpha: number): Color {
    assertFinite(`${space} components and alpha`, [...data, alpha]);

    return new Color(INTERNAL, space, normalize(space, data), percentRange(alpha));
  }

  // Bound version for operations classes — delegates to static factory, no `this` needed
  // eslint-disable-next-line class-methods-use-this
  #boundCreateInternal: InternalCreate = (space, data, alpha) => Color.#new(space, data, alpha);

  // ─── Backward-compatible property getters ──────────────────

  /** Red component (0-255) */
  get red(): number {
    return this.#resolve('rgb')[0];
  }

  /** Green component (0-255) */
  get green(): number {
    return this.#resolve('rgb')[1];
  }

  /** Blue component (0-255) */
  get blue(): number {
    return this.#resolve('rgb')[2];
  }

  /** Alpha component (0-1) */
  get alpha(): number {
    return this.#alpha;
  }

  // ─── HSL property getters ──────────────────────────────────

  /** Hue component (0-360) */
  get hue(): number {
    return this.asHSL()[0];
  }

  /** Saturation component (0-1) */
  get saturation(): number {
    return this.asHSL()[1];
  }

  /** Lightness component (0-1) */
  get lightness(): number {
    return this.asHSL()[2];
  }

  /**
   * The color's native (authored) space — the space its value is stored in and
   * that `toString()` / `toString('native')` serialize to. Useful for keeping a
   * derived color in the same space it was authored in.
   */
  get space(): Space {
    return this.#nativeSpace;
  }

  // ─── Factory methods ───────────────────────────────────────

  static from(color: Color | string): Color {
    return new Color(color);
  }

  /**
   * The color `value` holds, or `null` when it holds none: a CSS-wide keyword,
   * `currentColor`, `var(--x)`, a `{ref}`, a non-string. Never throws.
   */
  static tryParse(value: unknown): Color | null {
    if (value instanceof Color) {
      return value;
    }

    const parsed = typeof value === 'string' ? tryParseColorString(value) : null;

    return parsed && isRepresentable(parsed.data)
      ? new Color(INTERNAL, parsed.space, parsed.data, parsed.alpha)
      : null;
  }

  /** Whether `value` is a format {@link Color.toString} accepts. */
  static isFormat(value: unknown): value is ColorFormat {
    return FORMATS.includes(value as string);
  }

  static #fromSpace<S extends Space>(
    space: S,
    first: number | SpaceData[S],
    second?: number,
    third?: number,
    alpha?: number,
  ): Color {
    if (typeof first !== 'number') {
      return Color.#new(space, first, second ?? 1);
    }

    return Color.#new(space, [first, second!, third!] as SpaceData[S], alpha ?? 1);
  }

  static fromRGB(r: number, g: number, b: number, a?: number): Color;
  static fromRGB(rgb: RGB, a?: number): Color;
  static fromRGB(first: number | RGB, second?: number, third?: number, alpha?: number): Color {
    if (typeof first !== 'number') {
      return Color.#fromSpace('rgb', first, second);
    }

    return Color.#new('rgb', [first, second!, third!] as RGB, alpha ?? 1);
  }

  static fromHSL(h: number, s: number, l: number, a?: number): Color;
  static fromHSL(hsl: HSL, a?: number): Color;
  static fromHSL(first: number | HSL, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('hsl', first, second, third, alpha);
  }

  static fromLAB(l: number, a: number, b: number, alpha?: number): Color;
  static fromLAB(lab: LAB, alpha?: number): Color;
  static fromLAB(first: number | LAB, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('lab', first, second, third, alpha);
  }

  static fromLCH(l: number, c: number, h: number, a?: number): Color;
  static fromLCH(lch: LCH, a?: number): Color;
  static fromLCH(first: number | LCH, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('lch', first, second, third, alpha);
  }

  static fromXYZ(x: number, y: number, z: number, a?: number): Color;
  static fromXYZ(xyz: XYZ, a?: number): Color;
  static fromXYZ(first: number | XYZ, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('xyz', first, second, third, alpha);
  }

  static fromOklab(l: number, a: number, b: number, alpha?: number): Color;
  static fromOklab(oklab: Oklab, alpha?: number): Color;
  static fromOklab(first: number | Oklab, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('oklab', first, second, third, alpha);
  }

  static fromOklch(l: number, c: number, h: number, a?: number): Color;
  static fromOklch(oklch: Oklch, a?: number): Color;
  static fromOklch(first: number | Oklch, second?: number, third?: number, alpha?: number): Color {
    return Color.#fromSpace('oklch', first, second, third, alpha);
  }

  // ─── Space-scoped sub-APIs ─────────────────────────────────

  /** RGB-space operations (red, green, blue, mix, invert) */
  get rgb(): RGBOperations {
    if (!this.#rgb) {
      this.#rgb = new RGBOperations(this, this.#boundCreateInternal);
    }

    return this.#rgb;
  }

  /** HSL-space operations (hue, saturation, lightness, lighten, darken) */
  get hsl(): HSLOperations {
    if (!this.#hsl) {
      this.#hsl = new HSLOperations(this, this.#boundCreateInternal);
    }

    return this.#hsl;
  }

  /** LAB-space operations (lightness, a, b, mix, lighten, darken) */
  get lab(): LABOperations {
    if (!this.#lab) {
      this.#lab = new LABOperations(this, this.#boundCreateInternal);
    }

    return this.#lab;
  }

  /** LCH-space operations (lightness, chroma, hue, rotateHue, complement) */
  get lch(): LCHOperations {
    if (!this.#lch) {
      this.#lch = new LCHOperations(this, this.#boundCreateInternal);
    }

    return this.#lch;
  }

  /** XYZ-space operations (x, y, z) */
  get xyz(): XYZOperations {
    if (!this.#xyz) {
      this.#xyz = new XYZOperations(this, this.#boundCreateInternal);
    }

    return this.#xyz;
  }

  /** Oklab-space operations (lightness, a, b, mix, lighten, darken) */
  get oklab(): OklabOperations {
    if (!this.#oklab) {
      this.#oklab = new OklabOperations(this, this.#boundCreateInternal);
    }

    return this.#oklab;
  }

  /** Oklch-space operations (lightness, chroma, hue, rotateHue, lighten, darken) */
  get oklch(): OklchOperations {
    if (!this.#oklch) {
      this.#oklch = new OklchOperations(this, this.#boundCreateInternal);
    }

    return this.#oklch;
  }

  // ─── RGB mutation methods (backward-compatible) ────────────

  /** Create a modified copy with a new red value */
  setRed(red: number): Color {
    return Color.#new('rgb', [red, this.green, this.blue], this.#alpha);
  }

  /** Create a modified copy with a new green value */
  setGreen(green: number): Color {
    return Color.#new('rgb', [this.red, green, this.blue], this.#alpha);
  }

  /** Create a modified copy with a new blue value */
  setBlue(blue: number): Color {
    return Color.#new('rgb', [this.red, this.green, blue], this.#alpha);
  }

  /** Create a modified copy with a new alpha value */
  setAlpha(alpha: number): Color {
    return Color.#new(this.#nativeSpace, this.#nativeData, alpha);
  }

  /** Create a color with inverted RGB values */
  invert(): Color {
    const [r, g, b] = this.asRGB();

    return Color.#new('rgb', [255 - r, 255 - g, 255 - b] as RGB, this.#alpha);
  }

  // ─── HSL mutation methods (backward-compatible) ────────────

  /** Create a new color with the specified hue */
  setHue(hue: number): Color {
    const [, s, l] = this.asHSL();

    // Hue is circular — wrap out-of-range values (matching parseColorString and
    // rotateHue) instead of clamping, which would collapse e.g. 400° to 360°.
    return Color.#new('hsl', [normalizeDegrees(hue), s, l] as HSL, this.#alpha);
  }

  /** Create a new color with the hue rotated by the specified degrees */
  rotateHue(degrees: number): Color {
    const newHue = (this.hue + degrees) % 360;

    return this.setHue(newHue < 0 ? newHue + 360 : newHue);
  }

  /** Create a complementary color (hue rotated by 180 degrees) */
  complement(): Color {
    return this.rotateHue(180);
  }

  /** Create a new color with the specified saturation */
  setSaturation(saturation: number): Color {
    const [h, , l] = this.asHSL();

    return Color.#new('hsl', [h, percentRange(saturation), l] as HSL, this.#alpha);
  }

  /** Create a new color with the specified lightness */
  setLightness(lightness: number): Color {
    const [h, s] = this.asHSL();

    return Color.#new('hsl', [h, s, percentRange(lightness)] as HSL, this.#alpha);
  }

  /** Create a new color lightened by the specified amount (0-1) */
  lighten(amount: number): Color {
    const l = this.lightness;

    return this.setLightness(l + amount * l);
  }

  /** Create a new color darkened by the specified amount (0-1) */
  darken(amount: number): Color {
    return this.lighten(-amount);
  }

  /** Returns true if luminance > 0.5 */
  isLight(): boolean {
    return this.luminance() > 0.5;
  }

  /** Returns true if luminance <= 0.5 */
  isDark(): boolean {
    return !this.isLight();
  }

  /** Create a new color with saturation increased by the given percentage points (0-100) */
  saturate(amount: number): Color {
    const [h, s, l] = this.asHSL();

    return Color.#new('hsl', [h, percentRange(s + amount / 100), l] as HSL, this.#alpha);
  }

  /** Create a new color with saturation decreased by the given percentage points (0-100) */
  desaturate(amount: number): Color {
    return this.saturate(-amount);
  }

  /** Fully desaturate the color to grayscale */
  grayscale(): Color {
    return this.desaturate(100);
  }

  /** Create a new color by mixing with white */
  tint(amount: number): Color {
    return this.mix(new Color(255, 255, 255), amount);
  }

  /** Create a new color by mixing with black */
  shade(amount: number): Color {
    return this.mix(new Color(0, 0, 0), amount);
  }

  /**
   * Calculate the CIEDE2000 color difference between this color and another
   * @see Sharma, Wu, Dalal (2005) "The CIEDE2000 color-difference formula"
   */
  deltaE(other: Color): number {
    const [L1, a1, b1] = this.asLAB();
    const [L2, a2, b2] = other.asLAB();

    const RAD = Math.PI / 180;
    const DEG = 180 / Math.PI;
    const POW25_7 = 6103515625; // 25^7

    const C1 = Math.sqrt(a1 * a1 + b1 * b1);
    const C2 = Math.sqrt(a2 * a2 + b2 * b2);
    const Cab = (C1 + C2) / 2;
    const Cab7 = Cab ** 7;
    const G = 0.5 * (1 - Math.sqrt(Cab7 / (Cab7 + POW25_7)));

    const a1p = a1 * (1 + G);
    const a2p = a2 * (1 + G);
    const C1p = Math.sqrt(a1p * a1p + b1 * b1);
    const C2p = Math.sqrt(a2p * a2p + b2 * b2);

    const h1p =
      Math.abs(a1p) < 1e-10 && Math.abs(b1) < 1e-10 ? 0 : (Math.atan2(b1, a1p) * DEG + 360) % 360;
    const h2p =
      Math.abs(a2p) < 1e-10 && Math.abs(b2) < 1e-10 ? 0 : (Math.atan2(b2, a2p) * DEG + 360) % 360;

    const dLp = L2 - L1;
    const dCp = C2p - C1p;

    const dhp = (() => {
      if (C1p * C2p === 0) {
        return 0;
      }

      const diff = h2p - h1p;

      if (Math.abs(diff) <= 180) {
        return diff;
      }

      return diff > 180 ? diff - 360 : diff + 360;
    })();

    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * RAD);

    const Lbp = (L1 + L2) / 2;
    const Cbp = (C1p + C2p) / 2;

    const hbp = (() => {
      if (C1p * C2p === 0) {
        return h1p + h2p;
      }

      if (Math.abs(h1p - h2p) <= 180) {
        return (h1p + h2p) / 2;
      }

      return h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    })();

    const T =
      1 -
      0.17 * Math.cos((hbp - 30) * RAD) +
      0.24 * Math.cos(2 * hbp * RAD) +
      0.32 * Math.cos((3 * hbp + 6) * RAD) -
      0.2 * Math.cos((4 * hbp - 63) * RAD);

    const Lbp50sq = (Lbp - 50) ** 2;
    const SL = 1 + (0.015 * Lbp50sq) / Math.sqrt(20 + Lbp50sq);
    const SC = 1 + 0.045 * Cbp;
    const SH = 1 + 0.015 * Cbp * T;

    const Cbp7 = Cbp ** 7;
    const RC = 2 * Math.sqrt(Cbp7 / (Cbp7 + POW25_7));
    const dtheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
    const RT = -Math.sin(2 * dtheta * RAD) * RC;

    // kL = kC = kH = 1 (standard viewing conditions)
    const termL = dLp / SL;
    const termC = dCp / SC;
    const termH = dHp / SH;

    return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
  }

  /**
   * Simulate how this color appears under a color vision deficiency
   *
   * Protanopia and deuteranopia use Viénot, Brettel & Mollon (1999), "Digital video colourmaps for
   * checking the legibility of displays by dichromats"; tritanopia uses the two half-plane
   * projection of Brettel, Viénot & Mollon (1997), "Computerized simulation of color appearance
   * for dichromats". Both are applied to linearized sRGB, with the matrices libDaltonLens
   * precomputes for sRGB primaries. The anomalies are the halfway blend with the original.
   */
  simulateColorBlindness(type: ColorBlindnessType): Color {
    const [r, g, b] = this.asRGB();
    const lr = linearize(r / 255);
    const lg = linearize(g / 255);
    const lb = linearize(b / 255);

    const matrices: Record<
      'protanopia' | 'deuteranopia' | 'tritanopia',
      readonly (readonly [number, number, number])[]
    > = {
      protanopia: [
        [0.11238, 0.88762, 0],
        [0.11238, 0.88762, 0],
        [0.00401, -0.00401, 1],
      ],
      deuteranopia: [
        [0.29275, 0.70725, 0],
        [0.29275, 0.70725, 0],
        [-0.02234, 0.02234, 1],
      ],
      tritanopia:
        0.03901 * lr - 0.02788 * lg - 0.01113 * lb >= 0
          ? [
              [1.01277, 0.13548, -0.14826],
              [-0.01243, 0.86812, 0.14431],
              [0.07589, 0.805, 0.11911],
            ]
          : [
              [0.93678, 0.18979, -0.12657],
              [0.06154, 0.81526, 0.1232],
              [-0.37562, 1.12767, 0.24796],
            ],
    };

    const anomalyTypes: Record<string, 'protanopia' | 'deuteranopia' | 'tritanopia'> = {
      protanomaly: 'protanopia',
      deuteranomaly: 'deuteranopia',
      tritanomaly: 'tritanopia',
    };

    const isAnomaly = Object.hasOwn(anomalyTypes, type);
    const baseType = isAnomaly
      ? anomalyTypes[type]!
      : (type as 'protanopia' | 'deuteranopia' | 'tritanopia');

    if (!Object.hasOwn(matrices, baseType)) {
      const valid = [...Object.keys(matrices), ...Object.keys(anomalyTypes)];

      throw new Error(
        `Color: Unknown color blindness type '${type}'. Valid types: ${quoteList(valid)}`,
      );
    }

    const [row0, row1, row2] = matrices[baseType] as unknown as [
      readonly number[],
      readonly number[],
      readonly number[],
    ];

    const sr = row0[0]! * lr + row0[1]! * lg + row0[2]! * lb;
    const sg = row1[0]! * lr + row1[1]! * lg + row1[2]! * lb;
    const sb = row2[0]! * lr + row2[1]! * lg + row2[2]! * lb;

    const finalR = isAnomaly ? (lr + sr) / 2 : sr;
    const finalG = isAnomaly ? (lg + sg) / 2 : sg;
    const finalB = isAnomaly ? (lb + sb) / 2 : sb;

    const outR = Math.round(clamp01(delinearize(finalR)) * 255);
    const outG = Math.round(clamp01(delinearize(finalG)) * 255);
    const outB = Math.round(clamp01(delinearize(finalB)) * 255);

    return Color.#new('rgb', [outR, outG, outB] as RGB, this.#alpha);
  }

  /**
   * Create a new color by mixing with another color
   * @param color Color to mix with
   * @param amount Amount to mix (0-1), where 0 is this color and 1 is the other color
   */
  mix(color: Color | string, amount = 0.5): Color {
    assertFinite('mix amount', [amount]);

    const c = color instanceof Color ? color : new Color(color);
    const amt = percentRange(amount);
    const [r1, g1, b1] = this.asRGB();
    const a1 = this.#alpha;
    const [r2, g2, b2] = c.asRGB();
    const a2 = c.#alpha;

    // Premultiplied alpha interpolation (CSS color-mix spec)
    const resultAlpha = a1 * (1 - amt) + a2 * amt;

    if (resultAlpha === 0) {
      return Color.#new('rgb', [0, 0, 0] as RGB, 0);
    }

    const premulR1 = r1 * a1;
    const premulG1 = g1 * a1;
    const premulB1 = b1 * a1;
    const premulR2 = r2 * a2;
    const premulG2 = g2 * a2;
    const premulB2 = b2 * a2;

    const unmul = (p1: number, p2: number) =>
      byteRange(round(2, (p1 * (1 - amt) + p2 * amt) / resultAlpha));
    const resultR = unmul(premulR1, premulR2);
    const resultG = unmul(premulG1, premulG2);
    const resultB = unmul(premulB1, premulB2);

    return Color.#new('rgb', [resultR, resultG, resultB] as RGB, resultAlpha);
  }

  // ─── Luminance & contrast ─────────────────────────────────

  /**
   * Calculate the perceptual luminance of the color
   * @see https://www.w3.org/TR/WCAG20-TECHS/G17.html#G17-testsq
   */
  luminance(): number {
    const [red, green, blue] = this.asRGB().map(x => x / 255) as [number, number, number];

    return (
      0.2126 * wcagLinearize(red) + 0.7152 * wcagLinearize(green) + 0.0722 * wcagLinearize(blue)
    );
  }

  /**
   * Calculate the contrast ratio between this color and another
   * @see https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio
   */
  contrastRatio(color: Color): number {
    const colors = [this.luminance(), color.luminance()].map(x => x + 0.05);

    return Math.max(...colors) / Math.min(...colors);
  }

  /**
   * Check if this color has sufficient contrast with another for WCAG AA text
   * @param color Color to compare with
   * @param largeText Whether the text is large (18pt or 14pt bold)
   */
  isTextWCAG2CompliantWith(color: Color, largeText = false): boolean {
    return this.contrastRatio(color) >= (largeText ? 3 : 4.5);
  }

  /**
   * Check if this color has sufficient contrast with another for WCAG AAA text
   * @param color Color to compare with
   * @param largeText Whether the text is large (18pt or 14pt bold)
   */
  isTextWCAG3CompliantWith(color: Color, largeText = false): boolean {
    return this.contrastRatio(color) >= (largeText ? 4.5 : 7);
  }

  /**
   * Check if this color has sufficient contrast with another for UI elements
   * @see https://www.w3.org/TR/WCAG21/#non-text-contrast
   */
  isUIWCAGCompliantWith(color: Color): boolean {
    return this.contrastRatio(color) >= 3;
  }

  // ─── Output methods (tuples) ──────────────────────────────

  /** Get the color as an RGB tuple */
  asRGB(): RGB {
    return this.#resolve('rgb');
  }

  /** Get the color as an RGBA tuple */
  asRGBA(): RGBA {
    return [...this.asRGB(), this.#alpha] as unknown as RGBA;
  }

  /** Get the color as an HSL tuple */
  asHSL(): HSL {
    return this.#resolve('hsl');
  }

  /** Get the color as an HSLA tuple */
  asHSLA(): HSLA {
    return [...this.asHSL(), this.#alpha] as unknown as HSLA;
  }

  /** Get the color as an XYZ tuple */
  asXYZ(): XYZ {
    return this.#resolve('xyz');
  }

  /** Get the color as an XYZA tuple */
  asXYZA(): XYZA {
    return [...this.asXYZ(), this.#alpha] as unknown as XYZA;
  }

  /** Get the color as a LAB tuple */
  asLAB(): LAB {
    return this.#resolve('lab');
  }

  /** Get the color as a LABA tuple */
  asLABA(): LABA {
    return [...this.asLAB(), this.#alpha] as unknown as LABA;
  }

  /** Get the color as an LCH tuple */
  asLCH(): LCH {
    return this.#resolve('lch');
  }

  /** Get the color as an LCHA tuple */
  asLCHA(): LCHA {
    return [...this.asLCH(), this.#alpha] as unknown as LCHA;
  }

  /** Get the color as an Oklab tuple */
  asOklab(): Oklab {
    return this.#resolve('oklab');
  }

  /** Get the color as an Oklab tuple with alpha */
  asOklabA(): OklabA {
    return [...this.asOklab(), this.#alpha] as unknown as OklabA;
  }

  /** Get the color as an Oklch tuple */
  asOklch(): Oklch {
    return this.#resolve('oklch');
  }

  /** Get the color as an Oklch tuple with alpha */
  asOklchA(): OklchA {
    return [...this.asOklch(), this.#alpha] as unknown as OklchA;
  }

  /** Get the color as a 3-digit hex string (if possible) */
  asHex3(): string {
    return `#${RGBToHex(this.asRGB().map(byteRange) as unknown as RGB, true)}`;
  }

  /** Get the color as a 3-digit hex string */
  get hex3(): string {
    return this.asHex3();
  }

  /** Get the color as a 6-digit hex string */
  asHex(): string {
    return `#${RGBToHex(this.asRGB().map(byteRange) as unknown as RGB, false)}`;
  }

  /** Get the color as a 6-digit hex string */
  get hex(): string {
    return this.asHex();
  }

  // ─── Serialization ────────────────────────────────────────

  /**
   * A copy that prints in `format` whenever no format is asked for — in
   * `toString()`, `toJSON()` and inside a shadow, border or gradient. Formats
   * that are not a color space of their own (`hex`, `hex3`, `named`) are only
   * kept this way. Any operation that changes the color drops it.
   */
  withFormat(format: ColorFormat): Color {
    const copy = new Color(this);
    copy.#format = format;

    return copy;
  }

  // `opaque` for an opaque color, else hex with an alpha byte: `#rgba` when
  // every channel, alpha included, has a short form, and `#rrggbbaa` otherwise.
  #hexWithAlpha(opaque: string, long: string): string {
    const alphaHex = Math.round(this.#alpha * 255)
      .toString(16)
      .padStart(2, '0');

    // An alpha that rounds to `ff` is opaque.
    if (alphaHex === 'ff') {
      return opaque;
    }

    return opaque.length === 4 && alphaHex[0] === alphaHex[1]
      ? `${opaque}${alphaHex[0]}`
      : `${long}${alphaHex}`;
  }

  /** Serialize to a string (defaults to RGB) */
  toJSON(): string {
    return this.toString();
  }

  /** Convert to a string in the specified format */
  toString(type?: ColorFormat): string {
    // With no format asked for, a color parsed from a token's string prints as written.
    return (type === undefined ? authoredText(this) : undefined) ?? this.#print(type);
  }

  #print(type?: ColorFormat): string {
    // Alpha as it will be printed: one that rounds to 1 serializes as opaque,
    // so the string picks the same variant when it is parsed and printed again.
    const alpha = round(PRECISION_ALPHA, this.#alpha);

    // These print no alpha of their own, so a translucent color takes the `…a` form.
    if (alpha !== 1 && ALPHA_FORM.has(type)) {
      return this.toString(ALPHA_FORM.get(type));
    }

    switch (type) {
      case 'named': {
        const { hex } = this;

        if (alpha === 0 && hex === '#000000') {
          return 'transparent';
        }

        // A non-opaque color has no CSS name
        if (alpha !== 1) {
          return this.toString('rgb');
        }

        return namedColorsByValue[hex as NamedColorValue] ?? this.toString('rgb');
      }
      case 'xkcd': {
        const match = closest(this);

        return match ? match.name : this.toString('hex');
      }
      case 'rgb':
        return fmt.rgb(this.asRGBA());
      case 'rgba':
        return fmt.rgba(this.asRGBA());
      case 'hex':
        return this.#hexWithAlpha(this.hex, this.hex);
      case 'hex3':
        return this.#hexWithAlpha(this.hex3, this.hex);
      case 'hsl':
        return fmt.hsl(this.asHSLA());
      case 'hsla':
        return fmt.hsla(this.asHSLA());
      case 'lab':
        return fmt.lab(this.asLAB());
      case 'laba':
        return fmt.lab(this.asLABA());
      case 'lch':
        return fmt.lch(this.asLCH());
      case 'lcha':
        return fmt.lch(this.asLCHA());
      case 'oklab':
        return fmt.oklab(this.asOklab());
      case 'oklaba':
        return fmt.oklab(this.asOklabA());
      case 'oklch':
        return fmt.oklch(this.asOklch());
      case 'oklcha':
        return fmt.oklch(this.asOklchA());
      case 'xyz':
        return fmt.xyz(this.asXYZ());
      case 'xyza':
        return fmt.xyz(this.asXYZA());
      case undefined:
      case 'native': {
        if (type === undefined && this.#format !== undefined) {
          return this.toString(this.#format);
        }

        // Serialize in whatever space the color was authored in, so oklch stays
        // oklch, hex/rgb stays rgb, etc. Reading the native space is a cache hit
        // (no conversion), so this is lossless apart from decimal rounding.
        return this.toString(NATIVE_FORMAT[this.#nativeSpace]);
      }
      default:
        throw new Error(
          `Color: Unknown color format '${String(type)}'. Valid formats: ${quoteList(FORMATS)}`,
        );
    }
  }
}
