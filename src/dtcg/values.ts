import { Border, isBorderStyle } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Dimension, isDimensionUnit } from '../TokenTypes/Dimension.js';
import type { DimensionUnit } from '../TokenTypes/Dimension.js';
import { Duration, isDurationUnit } from '../TokenTypes/Duration.js';
import {
  cssFontFamily,
  dtcgFontFamily,
  isFontFamilyType,
  isFontNameList,
} from '../TokenTypes/font-family.js';
import { isFontWeightType, WEIGHT_KEYWORDS } from '../TokenTypes/font-weight.js';
import type { GradientStop, StopInput } from '../TokenTypes/Gradient.js';
import { GradientList, LinearGradient, RadialGradient } from '../TokenTypes/Gradient.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import type { TransitionInput } from '../TokenTypes/Transition.js';
import { Typography } from '../TokenTypes/Typography.js';
import { isFirstClassValue } from '../type-classifiers.js';
import type {
  DtcgColorValue,
  DtcgCubicBezierValue,
  DtcgDimensionValue,
  DtcgDurationValue,
  DtcgValue,
} from './types.js';
import { DtcgTypes } from './types.js';

// ─── Helpers ─────────────────────────────────────────────────

// Numeric prefix + unit suffix. The unit is validated against teikn's full set
// of dimension units (not just px/rem) so em, %, vh, etc. serialize to a
// structured `{value, unit}` DTCG dimension instead of an unparseable string.
const numberSrc = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const dimensionRe = new RegExp(`^(${numberSrc})([a-z%]+)$`, 'i');
const durationRe = new RegExp(`^(${numberSrc})(ms|s)$`, 'i');
const bareNumberRe = new RegExp(`^${numberSrc}$`, 'i');

const parseDimension = (str: string): { value: number; unit: DimensionUnit } | null => {
  const m = str.trim().match(dimensionRe);

  if (!m || !isDimensionUnit(m[2]!)) {
    return null;
  }

  return { value: parseFloat(m[1]!), unit: m[2]! as DimensionUnit };
};

// A percentage is neither a DTCG dimension (px and rem lengths) nor a number,
// and other tools write one as a plain string; so does teikn.
const writableDimension = (str: string): { value: number; unit: DimensionUnit } | null => {
  const dim = parseDimension(str);

  return dim?.unit === '%' ? null : dim;
};

const parseDuration = (str: string): { value: number; unit: 'ms' | 's' } | null => {
  const m = str.trim().match(durationRe);

  if (!m) {
    return null;
  }

  return { value: parseFloat(m[1]!), unit: m[2]!.toLowerCase() as 'ms' | 's' };
};

// Deliberately not a type guard: a non-alias string must stay a `string`.
const isAlias = (value: unknown): boolean =>
  typeof value === 'string' && value.startsWith('{') && value.endsWith('}');

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const tryMake = <T>(make: () => T): T | null => {
  try {
    return make();
  } catch {
    return null;
  }
};

// Trims float noise from unit conversions (×100, ÷100) so values round-trip.
const trim = (n: number, digits: number): number => Number(n.toFixed(digits));

/**
 * Rewrite every `{alias}` string in a DTCG value (top-level, composite fields,
 * array elements). `Object.fromEntries` keeps a `__proto__` key an own property.
 */
export const mapAliases = (value: unknown, rewrite: (alias: string) => string): unknown => {
  if (typeof value === 'string') {
    return isAlias(value) ? rewrite(value) : value;
  }

  if (Array.isArray(value)) {
    return value.map(item => mapAliases(item, rewrite));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [key, mapAliases(val, rewrite)]),
    );
  }

  return value;
};

// ─── Dtcg → teikn type mapping ──────────────────────────────

const dtcgToTeiknMap: Record<string, string> = {
  fontFamily: 'font-family',
  fontWeight: 'font-weight',
  cubicBezier: 'timing',
  strokeStyle: 'strokeStyle',
  fontStyle: 'font-style',
};

const teiknToDtcgMap: Record<string, string> = {
  spacing: 'dimension',
  size: 'dimension',
  'border-radius': 'dimension',
  breakpoint: 'dimension',
  'font-size': 'dimension',
  'letter-spacing': 'dimension',
  // Unitless ratio, not a length — DTCG has no line-height type, so `number`
  // is the faithful (and spec-valid) mapping. A `dimension` type here would
  // emit a bare number that the parser cannot reconstruct into a Dimension.
  'line-height': 'number',
  opacity: 'number',
  'z-layer': 'number',
  'z-index': 'number',
  'font-family': 'fontFamily',
  'font-weight': 'fontWeight',
  timing: 'cubicBezier',
  easing: 'cubicBezier',
  'font-style': 'fontStyle',
};

// Own-property lookups: a `$type` of `constructor` is just an unknown name.
export const dtcgTypeToTeikn = (type: string): string =>
  Object.hasOwn(dtcgToTeiknMap, type) ? dtcgToTeiknMap[type]! : type;

export const teiknTypeToDtcg = (type: string): string => {
  if (isFontWeightType(type)) {
    return DtcgTypes.fontWeight;
  }

  if (isFontFamilyType(type)) {
    return DtcgTypes.fontFamily;
  }

  return Object.hasOwn(teiknToDtcgMap, type) ? teiknToDtcgMap[type]! : type;
};

const dtcgTypeNames: ReadonlySet<string> = new Set(Object.values(DtcgTypes));

// The DTCG type a teikn type *name* implies, or undefined when it has none.
export const namedDtcgType = (type: string): string | undefined => {
  const mapped = teiknTypeToDtcg(type);

  return dtcgTypeNames.has(mapped) ? mapped : undefined;
};

// ─── CSS string → first-class value ─────────────────────────
// Shared by both directions: serializing a CSS string authored under a
// structured type, and parsing older-draft DTCG that used strings.

// Leading-dot numbers (`.2s`, `.5px`) trip the shorthand parsers.
const padLeadingDots = (str: string): string => str.replace(/(^|[\s,(])([+-]?)\.(\d)/g, '$1$20.$3');

const single = <L extends { length: number; at(index: number): unknown }>(list: L): unknown =>
  list.length === 1 ? list.at(0) : list;

const timeRe = /(?:^|[\s,])[+-]?(?:\d+\.?\d*|\.\d+)(?:ms|s)(?=$|[\s,])/i;

const stringParsers: Record<string, (str: string) => unknown> = {
  [DtcgTypes.color]: str => new Color(str),
  [DtcgTypes.cubicBezier]: str => new CubicBezier(str),
  [DtcgTypes.border]: str => new Border(str),
  [DtcgTypes.shadow]: str => single(new BoxShadowList(padLeadingDots(str))),
  [DtcgTypes.gradient]: str => single(new GradientList(str)),
  // The transition shorthand parser accepts any word as a property name, so
  // require an actual time value before trusting it.
  [DtcgTypes.transition]: str =>
    timeRe.test(str) ? single(new TransitionList(padLeadingDots(str))) : null,
  [DtcgTypes.dimension]: str => {
    const dim = parseDimension(str);

    return dim && new Dimension(dim.value, dim.unit);
  },
  [DtcgTypes.duration]: str => {
    const dur = parseDuration(str);

    return dur && new Duration(dur.value, dur.unit);
  },
};

export const parseCssString = (str: string, dtcgType: string | undefined): unknown => {
  const parser =
    dtcgType !== undefined && Object.hasOwn(stringParsers, dtcgType)
      ? stringParsers[dtcgType]
      : undefined;

  if (!parser || str.trim() === '') {
    return null;
  }

  return tryMake(() => parser(str)) ?? null;
};

// ─── Dtcg → teikn value converters ──────────────────────────

// The DTCG object a Color was parsed from, re-emitted verbatim so `hex`,
// `"none"` components and exact floats survive. Colors are immutable, so any
// transformed color is a new instance and falls back to its computed form.
const colorSources = new WeakMap<Color, DtcgColorValue>();

// Color's sRGB channels are 8-bit, so a float component is rounded to the
// nearest byte. An untransformed parsed color still re-emits its exact floats
// through `colorSources`.
const toChannel = (unit: number): number => Math.round(unit * 255);

type ColorFactory = (a: number, b: number, c: number, alpha: number) => Color;

const colorFactories: Record<string, ColorFactory> = {
  srgb: (r, g, b, alpha) => Color.fromRGB([toChannel(r), toChannel(g), toChannel(b)], alpha),
  hsl: (h, s, l, alpha) => Color.fromHSL(h, s / 100, l / 100, alpha),
  lab: (l, a, b, alpha) => Color.fromLAB(l, a, b, alpha),
  lch: (l, c, h, alpha) => Color.fromLCH(l, c, h, alpha),
  oklab: (l, a, b, alpha) => Color.fromOklab(l, a, b, alpha),
  oklch: (l, c, h, alpha) => Color.fromOklch(l, c, h, alpha),
  'xyz-d65': (x, y, z, alpha) => Color.fromXYZ(x, y, z, alpha),
};

const isDtcgColor = (val: unknown): val is DtcgColorValue =>
  val != null && typeof val === 'object' && 'colorSpace' in val;

// A color space `Color` cannot represent (display-p3, hwb, …) is returned as
// the untouched DTCG object rather than being relabeled as sRGB. `parseDtcg`
// refuses such a value before it gets here (`unreadableDtcg`).
const colorToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.color) ?? value;
  }

  if (!isDtcgColor(value) || !Array.isArray(value.components)) {
    return value;
  }

  const make = Object.hasOwn(colorFactories, value.colorSpace)
    ? colorFactories[value.colorSpace]
    : undefined;

  if (!make) {
    return value;
  }

  // `"none"` converts as 0.
  const [a, b, c] = (value.components as unknown[]).map(n => (typeof n === 'number' ? n : 0));
  const alpha = typeof value.alpha === 'number' ? value.alpha : 1;
  const color = make(a ?? 0, b ?? 0, c ?? 0, alpha);
  colorSources.set(color, value);

  return color;
};

const isDtcgDimension = (val: unknown): val is DtcgDimensionValue =>
  val != null && typeof val === 'object' && 'value' in val && 'unit' in val;

const dimensionToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.dimension) ?? value;
  }

  return isDtcgDimension(value) && typeof value.value === 'number' && isDimensionUnit(value.unit)
    ? new Dimension(value.value, value.unit)
    : value;
};

const durationToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.duration) ?? value;
  }

  return isDtcgDimension(value) && typeof value.value === 'number' && isDurationUnit(value.unit)
    ? new Duration(value.value, value.unit)
    : value;
};

const isDtcgCubicBezier = (val: unknown): val is DtcgCubicBezierValue =>
  Array.isArray(val) && val.length === 4 && val.every(v => typeof v === 'number');

const cubicBezierToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.cubicBezier) ?? value;
  }

  return isDtcgCubicBezier(value)
    ? (tryMake(() => new CubicBezier(value[0], value[1], value[2], value[3])) ?? value)
    : value;
};

type ShadowLength = { value: number; unit: string | null };

// A shadow length BoxShadow can hold: a number with a unit. Anything else (an
// alias, a malformed value) yields null.
const shadowLength = (d: unknown): ShadowLength | null => {
  if (d === undefined) {
    return { value: 0, unit: null };
  }

  if (isDtcgDimension(d) && typeof d.value === 'number' && typeof d.unit === 'string') {
    return { value: d.value, unit: d.unit };
  }

  if (typeof d !== 'string' || isAlias(d)) {
    return null;
  }

  const parsed = parseDimension(d);

  if (parsed) {
    return parsed;
  }

  return bareNumberRe.test(d.trim()) ? { value: parseFloat(d), unit: null } : null;
};

// An aliased color (a shared color token) comes back as a `{ref}` string and
// is kept as-is — BoxShadow holds it via the RefFields protocol.
const fieldColorToTeikn = (c: unknown): Color | string | null => {
  if (typeof c === 'string' && isAlias(c)) {
    return c;
  }

  const color = colorToTeikn(c);

  return color instanceof Color ? color : null;
};

// The fields a BoxShadow's DTCG layer was parsed with, so a `spread` the
// document left out and an `inset: false` it spelled out go back as they were.
const shadowFields = new WeakMap<BoxShadow, ReadonlySet<string>>();

// Zero is unit-agnostic; only non-zero lengths have to agree.
const shadowUnits = (lengths: (ShadowLength | null)[]): (string | null)[] => [
  ...new Set(lengths.filter(l => l !== null && l.value !== 0 && l.unit !== null).map(l => l!.unit)),
];

// BoxShadow offsets are plain numbers sharing one unit, so a layer with mixed
// units, an aliased length, an aliased layer, or an unrepresentable color yields null and
// the caller keeps the raw DTCG value instead of corrupting it.
const shadowToTeikn = (value: unknown): BoxShadow | null => {
  if (!isPlainObject(value) || (value.inset !== undefined && typeof value.inset !== 'boolean')) {
    return null;
  }

  const lengths = [value.offsetX, value.offsetY, value.blur, value.spread].map(shadowLength);
  const color = fieldColorToTeikn(value.color);

  if (color === null || lengths.includes(null)) {
    return null;
  }

  const [offsetX, offsetY, blur, spread] = lengths as ShadowLength[];
  const units = shadowUnits(lengths);

  if (units.length > 1) {
    return null;
  }

  const unit = units[0] ?? (lengths as ShadowLength[]).find(l => l.unit !== null)?.unit;
  const shadow = new BoxShadow({
    offsetX: offsetX!.value,
    offsetY: offsetY!.value,
    blur: blur!.value,
    spread: spread!.value,
    color,
    inset: value.inset === true,
    unit: unit ?? 'px',
  });

  shadowFields.set(shadow, new Set(Object.keys(value)));

  return shadow;
};

const shadowsToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.shadow) ?? value;
  }

  // DTCG allows a shadow `$value` to be an array of layers — reconstruct a
  // BoxShadowList in that case, mirroring how the list is serialized.
  if (Array.isArray(value)) {
    const layers = value.map(shadowToTeikn);

    return layers.includes(null) ? value : new BoxShadowList(layers as BoxShadow[]);
  }

  return shadowToTeikn(value) ?? value;
};

// A stop teikn can hold: a concrete or aliased color, and a numeric (or
// absent) position. An aliased position or whole-stop alias yields null.
const stopToTeikn = (stop: unknown): StopInput | null => {
  if (!isPlainObject(stop)) {
    return null;
  }

  const color = fieldColorToTeikn(stop.color);

  if (color === null) {
    return null;
  }

  if (stop.position === undefined) {
    return { color };
  }

  return typeof stop.position === 'number'
    ? { color, position: `${trim(stop.position * 100, 10)}%` }
    : null;
};

const gradientToTeikn = (stops: unknown): LinearGradient | null => {
  if (!Array.isArray(stops)) {
    return null;
  }

  const gradientStops = stops.map(stopToTeikn);

  return gradientStops.includes(null)
    ? null
    : new LinearGradient(180, gradientStops as StopInput[]);
};

const gradientsToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, DtcgTypes.gradient) ?? value;
  }

  // A GradientList serializes to an array of gradients (each itself an
  // array of stops); a single gradient is a flat array of stops. A nested
  // array therefore marks the list form.
  if (Array.isArray(value) && Array.isArray(value[0])) {
    const layers = value.map(gradientToTeikn);

    return layers.includes(null) ? value : new GradientList(layers as LinearGradient[]);
  }

  return gradientToTeikn(value) ?? value;
};

// A DTCG list holds one family per element, so a comma inside an element is
// part of the name; a string is a name, or a stack an older teikn wrote.
const fontFamilyToTeikn = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return cssFontFamily(value);
  }

  return isFontNameList(value)
    ? cssFontFamily(value.map(name => (name.includes(',') ? JSON.stringify(name) : name)))
    : value;
};

// ─── Composite field converter ───────────────────────────────

// The DTCG shapes that mean one thing whatever the `$type` says: `{value,
// unit}` and `{colorSpace, components}`, at any depth. This is what recovers
// the values of a token serialized with no `$type`. Strings are never touched.
const shapeToTeikn = (val: unknown): unknown => {
  if (Array.isArray(val)) {
    return val.map(shapeToTeikn);
  }

  if (!isPlainObject(val)) {
    return val;
  }

  if (isDtcgDimension(val) && Object.keys(val).length === 2) {
    return isDurationUnit(String(val.unit)) ? durationToTeikn(val) : dimensionToTeikn(val);
  }

  if (isDtcgColor(val)) {
    return colorToTeikn(val);
  }

  return Object.fromEntries(Object.entries(val).map(([key, field]) => [key, shapeToTeikn(field)]));
};

// Only ever runs on an object: a string here (older-draft or hand-written
// input) is parsed when a constructor accepts it and otherwise left untouched.
const compositeToTeikn = (value: unknown, type: string): unknown => {
  if (typeof value === 'string') {
    return parseCssString(value, type) ?? value;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  // Four numbers are a cubic-bezier only in a field the type declares as one.
  const fieldTypes = Object.hasOwn(compositeFieldTypes, type) ? compositeFieldTypes[type]! : {};

  return Object.fromEntries(
    Object.entries(value).map(([key, val]) => [
      key,
      Object.hasOwn(fieldTypes, key) && fieldTypes[key] === DtcgTypes.cubicBezier
        ? cubicBezierToTeikn(val)
        : shapeToTeikn(val),
    ]),
  );
};

const transitionsToTeikn = (value: unknown): unknown => {
  if (!Array.isArray(value)) {
    return compositeToTeikn(value, DtcgTypes.transition);
  }

  if (!value.every(isPlainObject)) {
    return value;
  }

  // A TransitionList serializes to an array of transition composites;
  // rebuild each layer into a Transition, mirroring the serialized form.
  return (
    tryMake(
      () =>
        new TransitionList(
          value.map(
            layer =>
              new Transition(
                compositeToTeikn(layer, DtcgTypes.transition) as unknown as TransitionInput,
              ),
          ),
        ),
    ) ?? value
  );
};

const typedValueToTeikn = (value: DtcgValue, type: string): any => {
  switch (type) {
    case DtcgTypes.color:
      return colorToTeikn(value);
    case DtcgTypes.dimension:
      // Structured `{value, unit}` rebuilds a Dimension; anything else (a bare
      // unitless string like "0", a legacy raw form) passes through untouched
      // rather than crashing the Dimension constructor.
      return dimensionToTeikn(value);
    case DtcgTypes.duration:
      return durationToTeikn(value);
    case DtcgTypes.cubicBezier:
      return cubicBezierToTeikn(value);
    case DtcgTypes.number:
      return value;
    case DtcgTypes.fontFamily:
      return fontFamilyToTeikn(value);
    case DtcgTypes.fontWeight:
      return value;
    case DtcgTypes.strokeStyle:
      return value;
    case DtcgTypes.fontStyle:
      return value;
    case DtcgTypes.shadow:
      return shadowsToTeikn(value);
    case DtcgTypes.gradient:
      return gradientsToTeikn(value);
    case DtcgTypes.border:
      return compositeToTeikn(value, DtcgTypes.border);
    case DtcgTypes.transition:
      return transitionsToTeikn(value);
    case DtcgTypes.typography:
      return compositeToTeikn(value, DtcgTypes.typography);
    default:
      return value;
  }
};

// ─── teikn → Dtcg value converters ──────────────────────────

/** A serialized value plus the DTCG `$type` it has, if any. */
export type DtcgConverted = { value: DtcgValue; type?: string };

export type DtcgRefMap = Map<unknown, string>;

const dtcgAlias = (name: string): string => `{${name}}`;

// Components in the color's own space — no forced conversion to sRGB.
const colorComponents = (color: Color): [string, [number, number, number]] => {
  switch (color.space) {
    case 'hsl': {
      const [h, s, l] = color.asHSL();

      return ['hsl', [h, trim(s * 100, 10), trim(l * 100, 10)]];
    }
    case 'lab':
      return ['lab', [...color.asLAB()]];
    case 'lch':
      return ['lch', [...color.asLCH()]];
    case 'oklab':
      return ['oklab', [...color.asOklab()]];
    case 'oklch':
      return ['oklch', [...color.asOklch()]];
    case 'xyz':
      return ['xyz-d65', [...color.asXYZ()]];
    default:
      return ['srgb', [color.red / 255, color.green / 255, color.blue / 255]];
  }
};

const colorToDtcg = (color: Color): DtcgColorValue => {
  const source = colorSources.get(color);

  if (source) {
    return { ...source, components: [...source.components] };
  }

  const [colorSpace, components] = colorComponents(color);
  const result: DtcgColorValue = { colorSpace, components };

  if (color.alpha !== 1) {
    result.alpha = color.alpha;
  }

  return result;
};

const cubicBezierToDtcg = (cb: CubicBezier): DtcgCubicBezierValue => [cb.x1, cb.y1, cb.x2, cb.y2];

const durationToDtcg = (d: Duration): DtcgDurationValue => ({ value: d.value, unit: d.unit });

// A wrapper field is a concrete value, OR — when it shares an instance with
// another token — an identity ref (emitted as a `{alias}`), OR a leftover
// `{ref}` string (already a valid DTCG alias, passed through verbatim).
const NO_SPACING = { value: 0, unit: 'px' };

const dimFieldToDtcg = (value: Dimension | string, refMap?: DtcgRefMap): unknown => {
  const refName = refMap?.get(value);

  if (refName) {
    return dtcgAlias(refName);
  }

  if (!(value instanceof Dimension)) {
    return value;
  }

  // DTCG `dimension` has no percentages: written as the string, which leaves
  // the composite holding it untyped.
  return value.unit === '%' ? value.toString() : { value: value.value, unit: value.unit };
};

const colorFieldToDtcg = (value: Color | string, refMap?: DtcgRefMap): unknown => {
  const refName = refMap?.get(value);

  if (refName) {
    return dtcgAlias(refName);
  }

  return value instanceof Color ? colorToDtcg(value) : value;
};

const percentRe = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/;

// DTCG stop positions are unitless fractions of the gradient axis, so only an
// absent, aliased or single percentage position converts.
const isStopFraction = (position: string | undefined): boolean =>
  position === undefined || isAlias(position) || percentRe.test(position.trim());

// A stop's position as a DTCG 0–1 fraction; null when the stop has none.
const stopFraction = (position: string | undefined): number | string | null => {
  if (position === undefined) {
    return null;
  }

  return isAlias(position) ? position : trim(parseFloat(position) / 100, 12);
};

// CSS's rule for unpositioned stops: the first is 0, the last is 1, and the
// rest are spread evenly between their nearest positioned neighbors. Null when
// a position cannot be expressed, or an unpositioned stop sits next to an
// aliased position and so cannot be placed.
const stopPositions = (stops: readonly GradientStop[]): (number | string)[] | null => {
  if (!stops.every(stop => isStopFraction(stop.position))) {
    return null;
  }

  const ends = new Map([
    [stops.length - 1, 1],
    [0, 0],
  ]);
  const anchored = stops.map((stop, i) => stopFraction(stop.position) ?? ends.get(i) ?? null);

  const placed = anchored.map((p, i) => {
    if (p !== null) {
      return p;
    }

    const prev = anchored.findLastIndex((q, k) => k < i && q !== null);
    const next = anchored.findIndex((q, k) => k > i && q !== null);
    const from = anchored[prev];
    const to = anchored[next];

    return typeof from === 'number' && typeof to === 'number'
      ? trim(from + ((to - from) * (i - prev)) / (next - prev), 12)
      : null;
  });

  return placed.includes(null) ? null : (placed as (number | string)[]);
};

// Null when DTCG's `{ color, position }` stops cannot express the gradient.
const gradientToDtcg = (
  gradient: LinearGradient | RadialGradient,
  refMap?: DtcgRefMap,
): unknown[] | null => {
  const positions = stopPositions(gradient.stops);

  // Handles an identity ref (shared Color → `{alias}`), a leftover `{ref}`
  // string, or a concrete color — same as shadow/border colors.
  return (
    positions &&
    gradient.stops.map((stop, i) => ({
      color: colorFieldToDtcg(stop.color, refMap),
      position: positions[i],
    }))
  );
};

const transitionToDtcg = (t: Transition, refMap?: DtcgRefMap): Record<string, unknown> => {
  // A shared instance → `{alias}`; an already-`{ref}` field (from a parsed
  // document) passes through verbatim; otherwise the concrete conversion.
  const field = <T>(value: T | string, toDtcg: (value: T) => unknown): unknown => {
    const refName = refMap?.get(value);

    if (refName) {
      return dtcgAlias(refName);
    }

    return isAlias(value) ? value : toDtcg(value as T);
  };

  // DTCG requires all three, so a zero delay is written out too.
  const result: Record<string, unknown> = {
    duration: field(t.duration, durationToDtcg),
    timingFunction: field(t.timingFunction, cubicBezierToDtcg),
    delay: field(t.delay, durationToDtcg),
  };

  if (t.property && t.property !== 'all') {
    result.property = t.property;
  }

  return result;
};

const shadowToDtcgWithRefs = (shadow: BoxShadow, refMap?: DtcgRefMap): Record<string, unknown> => {
  const { unit } = shadow;
  const parsedWith = shadowFields.get(shadow);

  // DTCG `dimension` only permits px/rem; any other unit is written as it is,
  // as a dimension or border width is, since relabeling it px would resize it.
  return {
    // Handles an identity ref (shared Color → `{alias}`), a leftover `{ref}`
    // string, or a concrete color — mirroring how borders serialize their color.
    color: colorFieldToDtcg(shadow.color, refMap),
    offsetX: { value: shadow.offsetX, unit },
    offsetY: { value: shadow.offsetY, unit },
    blur: { value: shadow.blur, unit },
    ...(parsedWith?.has('spread') === false ? {} : { spread: { value: shadow.spread, unit } }),
    ...(shadow.inset || parsedWith?.has('inset') ? { inset: shadow.inset } : {}),
  };
};

const typographyToDtcg = (t: Typography, refMap?: DtcgRefMap): Record<string, unknown> => {
  // The fields as authored: the getters join a font stack array into one
  // string and read a weight keyword as its number.
  const authored = t.__teikn_fields__();
  const result: Record<string, unknown> = {
    fontFamily: dtcgFontFamily(authored.fontFamily as string | string[]),
    fontSize: dimFieldToDtcg(t.fontSize, refMap),
  };

  if (t.fontWeight !== null) {
    result.fontWeight = authored.fontWeight;
  }

  if (t.lineHeight !== null) {
    result.lineHeight = t.lineHeight;
  }

  if (t.letterSpacing !== null) {
    result.letterSpacing =
      t.letterSpacing === 'normal' ? NO_SPACING : dimFieldToDtcg(t.letterSpacing, refMap);
  }

  return result;
};

const borderToDtcg = (b: Border, refMap?: DtcgRefMap): Record<string, unknown> => ({
  width: dimFieldToDtcg(b.width, refMap),
  style: b.style,
  color: colorFieldToDtcg(b.color, refMap),
});

const as = (type: string, converted: unknown): DtcgConverted => ({
  value: converted as DtcgValue,
  type,
});

// Convert a first-class teikn value (instanceof-based) to its Dtcg
// representation; the `$type` follows from the value, whatever the token's
// type is called. Returns null when the value is not a first-class type. A
// gradient DTCG cannot express is its CSS string, with no `$type`.
const convertInstance = (value: unknown, refMap?: DtcgRefMap): DtcgConverted | null => {
  if (value instanceof Color) {
    return as(DtcgTypes.color, colorToDtcg(value));
  }

  if (value instanceof CubicBezier) {
    return as(DtcgTypes.cubicBezier, cubicBezierToDtcg(value));
  }

  if (value instanceof BoxShadow) {
    return as(DtcgTypes.shadow, shadowToDtcgWithRefs(value, refMap));
  }

  if (value instanceof BoxShadowList) {
    return as(
      DtcgTypes.shadow,
      value.layers.map(s => shadowToDtcgWithRefs(s, refMap)),
    );
  }

  if (value instanceof LinearGradient || value instanceof RadialGradient) {
    const stops = gradientToDtcg(value, refMap);

    return stops ? as(DtcgTypes.gradient, stops) : untyped(value.toString());
  }

  if (value instanceof GradientList) {
    const [only, ...more] = value.layers.map(g => gradientToDtcg(g, refMap));

    return only && more.length === 0 ? as(DtcgTypes.gradient, only) : untyped(value.toString());
  }

  if (value instanceof Dimension) {
    return value.unit === '%'
      ? untyped(value.toString())
      : as(DtcgTypes.dimension, { value: value.value, unit: value.unit });
  }

  if (value instanceof Duration) {
    return as(DtcgTypes.duration, durationToDtcg(value));
  }

  // DTCG `transition` is one transition and `gradient` one list of stops:
  // neither has a form for several layers.
  if (value instanceof TransitionList) {
    return untyped(value.toString());
  }

  if (value instanceof Transition) {
    return as(DtcgTypes.transition, transitionToDtcg(value, refMap));
  }

  if (value instanceof Typography) {
    return structured(DtcgTypes.typography, typographyToDtcg(value, refMap));
  }

  if (value instanceof Border) {
    return structured(DtcgTypes.border, borderToDtcg(value, refMap));
  }

  return null;
};

const untyped = (value: unknown): DtcgConverted => ({ value: value as DtcgValue });

// A wrapper's fields as its type, unless one holds what the type cannot: a
// string where a dimension or color belongs, a keyword for a number.
const structured = (type: string, fields: Record<string, unknown>): DtcgConverted => {
  const typedFields = compositeFieldTypes[type] ?? {};
  const checks = fieldChecks[type] ?? {};
  const fits = Object.entries(fields).every(
    ([key, val]) =>
      isAlias(val) ||
      ((!Object.hasOwn(typedFields, key) || typeof val !== 'string') &&
        (!Object.hasOwn(checks, key) || checks[key]!(val))),
  );

  return fits ? as(type, fields) : untyped(fields);
};

// First-class values nested in arrays and objects (a list of dimensions, a
// border's `style.dashArray`), which have no DTCG type of their own.
const convertNested = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(convertNested);
  }

  const instance = convertInstance(value);

  if (instance !== null) {
    return instance.value;
  }

  return isPlainObject(value)
    ? Object.fromEntries(Object.entries(value).map(([key, val]) => [key, convertField(val)]))
    : value;
};

// Four bare numbers read as a cubic-bezier only in a field declared as one, so
// in any other field the curve is written as its CSS string.
const convertField = (value: unknown): unknown =>
  value instanceof CubicBezier ? value.toString() : convertNested(value);

// A string or number authored under a DTCG type. When the value cannot be
// expressed as that type (`currentColor`, `calc(…)`), it is emitted as-is with
// no `$type` rather than as an invalid structured token.
const convertScalar = (value: string | number, dtcgType: string | undefined): DtcgConverted => {
  if (isAlias(value)) {
    return dtcgType ? { value, type: dtcgType } : { value };
  }

  if (typeof value === 'number') {
    if (dtcgType === DtcgTypes.number || dtcgType === DtcgTypes.fontWeight) {
      return { value, type: dtcgType };
    }

    // A bare number in a length slot is read as px.
    return dtcgType === DtcgTypes.dimension && Number.isFinite(value)
      ? { value: { value, unit: 'px' }, type: dtcgType }
      : { value };
  }

  switch (dtcgType) {
    case DtcgTypes.fontFamily:
      // A font family is names: not nothing, a function or a CSS-wide keyword.
      return value.trim() === '' || value.includes('(') || cssWide.test(value.trim())
        ? { value }
        : { value: dtcgFontFamily(value), type: dtcgType };
    case DtcgTypes.fontWeight:
    case DtcgTypes.fontStyle:
    case DtcgTypes.strokeStyle:
      return { value, type: dtcgType };
    case DtcgTypes.dimension: {
      const dim = writableDimension(value);

      if (dim) {
        return { value: dim, type: dtcgType };
      }

      return bareNumberRe.test(value.trim())
        ? { value: { value: parseFloat(value), unit: 'px' }, type: dtcgType }
        : { value };
    }
    case DtcgTypes.duration: {
      const dur = parseDuration(value);

      return dur ? { value: dur, type: dtcgType } : { value };
    }
    case DtcgTypes.number: {
      // A length under a unitless type name (`line-height: 24px`) is a dimension.
      const dim = writableDimension(value);

      if (dim) {
        return { value: dim, type: DtcgTypes.dimension };
      }

      return bareNumberRe.test(value.trim())
        ? { value: parseFloat(value), type: dtcgType }
        : { value };
    }
    default: {
      const parsed = parseCssString(value, dtcgType);
      const converted = parsed === null ? null : convertInstance(parsed);

      // An inexpressible value stays the string it was authored as.
      return converted?.type === undefined ? { value } : converted;
    }
  }
};

const cssWide = /^(?:inherit|initial|unset|revert|revert-layer)$/i;

// Fields of the DTCG composite types that hold a typed sub-value.
const compositeFieldTypes: Record<string, Record<string, string>> = {
  [DtcgTypes.border]: { color: DtcgTypes.color, width: DtcgTypes.dimension },
  [DtcgTypes.shadow]: {
    color: DtcgTypes.color,
    offsetX: DtcgTypes.dimension,
    offsetY: DtcgTypes.dimension,
    blur: DtcgTypes.dimension,
    spread: DtcgTypes.dimension,
  },
  [DtcgTypes.transition]: {
    duration: DtcgTypes.duration,
    delay: DtcgTypes.duration,
    timingFunction: DtcgTypes.cubicBezier,
  },
  [DtcgTypes.typography]: { fontSize: DtcgTypes.dimension, letterSpacing: DtcgTypes.dimension },
};

// The fields a plain composite needs before it is a value of the type.
const requiredFields: Record<string, readonly string[]> = {
  [DtcgTypes.border]: ['color', 'width', 'style'],
  [DtcgTypes.shadow]: ['color', 'offsetX', 'offsetY', 'blur'],
  [DtcgTypes.transition]: ['duration', 'delay', 'timingFunction'],
  [DtcgTypes.typography]: ['fontFamily', 'fontSize'],
};

// Four numbers are a DTCG cubic-bezier only with both x values in 0–1.
const isCubicBezierArray = (value: unknown): boolean =>
  isDtcgCubicBezier(value) &&
  value.every(Number.isFinite) &&
  [value[0], value[2]].every(x => x >= 0 && x <= 1);

// What a field with no structured sub-value still has to be.
const fieldChecks: Record<string, Record<string, (value: unknown) => boolean>> = {
  [DtcgTypes.border]: {
    style: value => typeof value !== 'string' || (isBorderStyle(value) && !noStroke.has(value)),
  },
  [DtcgTypes.typography]: {
    fontWeight: value =>
      typeof value === 'number' ? value >= 1 && value <= 1000 : WEIGHT_KEYWORDS.has(String(value)),
    lineHeight: value => typeof value === 'number',
  },
};

// CSS border styles that are not a DTCG `strokeStyle`.
const noStroke: ReadonlySet<string> = new Set(['none', 'hidden']);

// Composite objects — convert nested Color/CubicBezier/BoxShadow/dimensions
const convertComposite = (
  value: Record<string, unknown>,
  dtcgType: string | undefined,
): DtcgConverted => {
  const fieldTypes = dtcgType === undefined ? undefined : compositeFieldTypes[dtcgType];
  const checks =
    dtcgType !== undefined && Object.hasOwn(fieldChecks, dtcgType) ? fieldChecks[dtcgType]! : {};
  const required =
    dtcgType !== undefined && Object.hasOwn(requiredFields, dtcgType)
      ? requiredFields[dtcgType]!
      : [];
  let expressible = required.every(key => Object.hasOwn(value, key) && value[key] !== undefined);

  // A typography's weight and line height are numbers, also when quoted.
  const unquoted = (key: string, raw: unknown): unknown =>
    dtcgType === DtcgTypes.typography &&
    (key === 'fontWeight' || key === 'lineHeight') &&
    typeof raw === 'string' &&
    bareNumberRe.test(raw.trim())
      ? parseFloat(raw)
      : raw;

  const fields = Object.entries(value).map(([key, raw]): [string, unknown] => {
    const val = unquoted(key, raw);
    const fieldType = fieldTypes && Object.hasOwn(fieldTypes, key) ? fieldTypes[key] : undefined;

    if (Object.hasOwn(checks, key) && !isAlias(val)) {
      expressible &&= checks[key]!(val);
    }

    if (fieldType === DtcgTypes.cubicBezier && Array.isArray(val)) {
      expressible &&= isCubicBezierArray(val);
    }

    if (fieldType !== DtcgTypes.cubicBezier && val instanceof CubicBezier) {
      return [key, convertField(val)];
    }

    const converted = convertInstance(val);

    if (converted !== null) {
      expressible &&= fieldType === undefined || converted.type === fieldType;

      return [key, converted.value];
    }

    if (
      dtcgType === DtcgTypes.typography &&
      key === 'fontFamily' &&
      isFontNameList([val].flat(2))
    ) {
      return [key, dtcgFontFamily([val].flat(2) as string[])];
    }

    if (typeof val !== 'string' && typeof val !== 'number') {
      return [key, convertNested(val)];
    }

    // DTCG holds letter-spacing as a dimension; `normal` is no extra spacing.
    if (key === 'letterSpacing' && val === 'normal') {
      return [key, NO_SPACING];
    }

    if (fieldType !== undefined) {
      const field = convertScalar(val, fieldType);
      expressible &&= field.type !== undefined;

      return [key, field.value];
    }

    if (typeof val === 'number') {
      return [key, val];
    }

    // Under a type teikn does not own, a string is left as the string it is.
    return [
      key,
      dtcgType === undefined ? val : (writableDimension(val) ?? parseDuration(val) ?? val),
    ];
  });

  const result = Object.fromEntries(fields) as DtcgValue;
  // Only a composite type, or a stroke style, is ever an object.
  const holdsObject =
    dtcgType !== undefined &&
    (Object.hasOwn(requiredFields, dtcgType) || dtcgType === DtcgTypes.strokeStyle);

  return dtcgType !== undefined && expressible && holdsObject
    ? { value: result, type: dtcgType }
    : untyped(result);
};

// The types whose value can be an array: a font stack, a list of layers or
// stops, and the four numbers of a curve.
const arrayIsOfType = (value: unknown[], dtcgType: string): boolean => {
  if (dtcgType === DtcgTypes.cubicBezier) {
    return isCubicBezierArray(value);
  }

  if (dtcgType === DtcgTypes.fontFamily) {
    return isFontNameList(value);
  }

  // A shadow may be a list of layers and a gradient is a list of stops; a
  // transition has no list form.
  return (
    dtcgType === DtcgTypes.shadow || (dtcgType === DtcgTypes.gradient && value.every(isPlainObject))
  );
};

/**
 * Convert a teikn value to DTCG. The `$type` is derived from the value first
 * and the token's type name second; it is absent when neither yields a real
 * DTCG type, so the caller must omit `$type` rather than invent one.
 */
export const teiknToDtcg = (value: unknown, type: string, refMap?: DtcgRefMap): DtcgConverted => {
  const instance = convertInstance(value, refMap);

  if (instance !== null) {
    return instance;
  }

  const dtcgType = namedDtcgType(type);

  if (typeof value === 'string' || typeof value === 'number') {
    return convertScalar(value, dtcgType);
  }

  // A raw DTCG value kept by the parser (an unrepresentable color space, a
  // shadow or gradient holding aliases) goes back out untouched.
  if (isDtcgColor(value)) {
    return dtcgType ? { value: value as DtcgValue, type: dtcgType } : untyped(value);
  }

  // A list of first-class values is not a value of the token's type, nor is
  // any array under a type that has no array form.
  if (Array.isArray(value)) {
    if (dtcgType === DtcgTypes.fontFamily && isFontNameList(value)) {
      return { value: dtcgFontFamily(value), type: dtcgType };
    }

    return dtcgType && !value.some(isFirstClassValue) && arrayIsOfType(value, dtcgType)
      ? { value: convertNested(value) as DtcgValue, type: dtcgType }
      : untyped(convertNested(value));
  }

  return isPlainObject(value) ? convertComposite(value, dtcgType) : untyped(value);
};

export const teiknValueToDtcg = (value: any, type: string, refMap?: DtcgRefMap): DtcgValue =>
  teiknToDtcg(value, type, refMap).value;

// ─── Dtcg → teikn, whole value ──────────────────────────────

const sameDtcg = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameDtcg(item, b[i]));
  }

  if (!isPlainObject(a) || !isPlainObject(b)) {
    return a === b;
  }

  const keys = Object.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameDtcg(a[key], b[key]))
  );
};

// The classes of the DTCG composites that have one.
const wrappers: Record<string, (fields: any) => unknown> = {
  [DtcgTypes.border]: fields => new Border(fields),
  [DtcgTypes.typography]: fields => new Typography(fields),
  [DtcgTypes.transition]: fields => new Transition(fields),
};

// Required fields a document may still leave out, and the value that means.
const omittable: Record<string, Record<string, unknown>> = {
  [DtcgTypes.transition]: { delay: { value: 0, unit: 's' } },
};

// A composite becomes its class only when that loses nothing: the instance has
// to serialize back to the very value it was read from.
const wrapComposite = (fields: unknown, type: string, value: DtcgValue): unknown => {
  const wrap = isPlainObject(fields) && Object.hasOwn(wrappers, type) ? wrappers[type] : undefined;
  const wrapped = wrap ? tryMake(() => wrap(fields)) : null;
  const complete =
    Object.hasOwn(omittable, type) && isPlainObject(value)
      ? { ...omittable[type], ...value }
      : value;

  return wrapped !== null && sameDtcg(convertInstance(wrapped)?.value, complete) ? wrapped : fields;
};

const shadowLengths = ['offsetX', 'offsetY', 'blur', 'spread'];

// What a `{value, unit}` under a declared length or time type has to hold.
const unitChecks: Record<string, (unit: string) => boolean> = {
  [DtcgTypes.dimension]: isDimensionUnit,
  [DtcgTypes.duration]: isDurationUnit,
};

// The types whose value can be a list of layers or stops.
const listTypes: ReadonlySet<string> = new Set([
  DtcgTypes.shadow,
  DtcgTypes.gradient,
  DtcgTypes.transition,
]);

// sRGB components run from 0 to 1. Anything else would be clamped into a
// different color (`[255, 128, 0]` into yellow), so it is refused; float
// noise at the ends is not.
const outOfRange = (n: unknown): boolean => typeof n === 'number' && (n < -1e-6 || n > 1 + 1e-6);

const mixedUnits = (shadow: Record<string, unknown>): string | null => {
  const units = shadowUnits(shadowLengths.map(field => shadowLength(shadow[field])));

  return units.length > 1
    ? `mixes length units (${units.join(', ')}) in its shadow. teikn's BoxShadow holds one unit ` +
        `for its offsets, blur and spread — use a single unit per shadow.`
    : null;
};

/**
 * What teikn has no way to hold in a DTCG value, worded to follow the token's
 * name in an error; null when the whole value converts.
 */
export const unreadableDtcg = (value: unknown, type: string): string | null => {
  if (Array.isArray(value)) {
    if (listTypes.has(type) && value.length === 0) {
      return `has an empty ${type} list as its value; a ${type} needs at least one entry.`;
    }

    const alias = listTypes.has(type) ? value.find(isAlias) : undefined;

    if (alias !== undefined) {
      return (
        `has the alias ${String(alias)} inside its ${type} list. teikn's ${type} lists hold ` +
        `concrete layers and stops, so only the whole value or a color inside it can be an ` +
        `alias; write the entry out.`
      );
    }

    return value.map(item => unreadableDtcg(item, type)).find(problem => problem !== null) ?? null;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  if (type === DtcgTypes.border && isPlainObject(value.style)) {
    return (
      `has an object as its border \`style\` (${Object.keys(value.style).join(', ')}). teikn ` +
      `holds a border's style as a CSS keyword and has no way to print a dash pattern; use a ` +
      `keyword such as "dashed".`
    );
  }

  if (type === DtcgTypes.gradient && isAlias(value.position)) {
    return (
      `has the alias ${String(value.position)} as a gradient stop \`position\`. teikn's ` +
      `gradients hold a stop's position as a plain number, so only a stop's color can be an ` +
      `alias; write the position out.`
    );
  }

  const isUnit = Object.hasOwn(unitChecks, type) ? unitChecks[type] : undefined;

  if (isUnit && isDtcgDimension(value)) {
    return typeof value.value === 'number' && isUnit(String(value.unit))
      ? null
      : `has the ${type} ${JSON.stringify(value)}, which teikn cannot read: \`value\` must be ` +
          `a number and \`unit\` a ${type} unit teikn knows (lower-case, such as ` +
          `${type === DtcgTypes.duration ? '"ms" or "s"' : '"px" or "rem"'}).`;
  }

  if (
    isDtcgColor(value) &&
    value.colorSpace === 'srgb' &&
    Array.isArray(value.components) &&
    value.components.some(outOfRange)
  ) {
    return (
      `has the sRGB components ${JSON.stringify(value.components)}. DTCG sRGB components run ` +
      `from 0 to 1 (255 in 8-bit is 1, 128 is about 0.5); divide 8-bit values by 255.`
    );
  }

  if (isDtcgColor(value) && Array.isArray(value.components)) {
    return Object.hasOwn(colorFactories, value.colorSpace)
      ? null
      : `has a color in the "${String(value.colorSpace)}" color space, which teikn's Color does ` +
          `not model. Supported color spaces: ${Object.keys(colorFactories).join(', ')}; convert ` +
          `the color to one of them.`;
  }

  const fields: Record<string, unknown> = value;
  const aliased =
    type === DtcgTypes.shadow ? shadowLengths.find(field => isAlias(fields[field])) : undefined;

  if (aliased !== undefined) {
    return (
      `has the alias ${String(fields[aliased])} as its shadow \`${aliased}\`. teikn's BoxShadow ` +
      `holds its offsets, blur and spread as plain numbers, so only a shadow's color can be an ` +
      `alias; write the length out.`
    );
  }

  // A field the type declares is checked as that type; any other by shape.
  const fieldTypes = Object.hasOwn(compositeFieldTypes, type) ? compositeFieldTypes[type]! : {};

  return (
    Object.entries(fields)
      .map(([key, field]) =>
        unreadableDtcg(field, Object.hasOwn(fieldTypes, key) ? fieldTypes[key]! : 'unknown'),
      )
      .find(problem => problem !== null) ?? (type === DtcgTypes.shadow ? mixedUnits(fields) : null)
  );
};

export const dtcgValueToTeikn = (value: DtcgValue, type: string, plain = false): any => {
  if (isAlias(value)) {
    return value;
  }

  // A composite recorded as a plain one is read field by field, never into
  // the class of its type.
  if (plain && isPlainObject(value)) {
    return compositeToTeikn(value, type);
  }

  const converted = typedValueToTeikn(value, type);

  // Whatever the type had no use for (a mode of another type, a value with no
  // type at all) is still read by shape.
  return converted === value ? shapeToTeikn(value) : wrapComposite(converted, type, value);
};

/**
 * Whether a plain composite would be read back from its DTCG form as the class
 * of its type. The document cannot tell the two apart, so `serializeDtcg`
 * records the plain one.
 */
export const readsAsClass = (value: unknown, type: string): boolean => {
  if (!isPlainObject(value) || isFirstClassValue(value)) {
    return false;
  }

  const converted = teiknToDtcg(value, type);

  return isFirstClassValue(
    dtcgValueToTeikn(converted.value, converted.type ?? namedDtcgType(type) ?? 'unknown'),
  );
};
