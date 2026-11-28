import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { GradientList, LinearGradient, RadialGradient } from '../TokenTypes/Gradient.js';
import { Typography } from '../TokenTypes/Typography.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { Plugin } from './Plugin.js';

export type RemUnitPluginOptions = { base?: number; targetUnit?: string };

const PX_RE = /^(-?\d+(?:\.\d+)?)px$/;

// Six decimals: exact for the usual bases, and no float tail for the others.
const divide = (px: number, base: number): number => parseFloat((px / base).toFixed(6));

// A gradient with its px stop positions converted, or the same gradient.
const convertGradient = <G extends LinearGradient | RadialGradient>(
  gradient: G,
  base: number,
  targetUnit: string,
): G => {
  const fields = gradient.__teikn_fields__();
  const stops = fields.stops as { color: unknown; position?: string }[];
  const moved = stops.map(stop => {
    const position = convertValue(stop.position, base, targetUnit) as string | undefined;

    return position === stop.position ? stop : { ...stop, position };
  });

  return moved.every((stop, i) => stop === stops[i])
    ? gradient
    : (gradient.__teikn_fromFields__({
        ...fields,
        stops: moved.map(({ color, position }) => [color, position]),
      }) as G);
};

const convertValue = (value: unknown, base: number, targetUnit: string): unknown => {
  if (value instanceof Dimension) {
    return value.unit === 'px'
      ? new Dimension(divide(value.value, base), targetUnit as 'rem')
      : value;
  }

  if (value instanceof LinearGradient || value instanceof RadialGradient) {
    return convertGradient(value, base, targetUnit);
  }

  if (value instanceof GradientList) {
    const layers = value.layers.map(layer => convertGradient(layer, base, targetUnit));

    return layers.every((layer, i) => layer === value.layers[i]) ? value : new GradientList(layers);
  }

  // The lengths inside a first-class composite. One with nothing in px is
  // returned as it is.
  if (value instanceof Typography) {
    const fontSize = convertValue(value.fontSize, base, targetUnit) as Dimension | string;
    const letterSpacing = convertValue(value.letterSpacing, base, targetUnit) as typeof fontSize;

    return fontSize === value.fontSize && letterSpacing === value.letterSpacing
      ? value
      : value.with({ fontSize, ...(letterSpacing === null ? {} : { letterSpacing }) });
  }

  if (value instanceof Border) {
    const width = convertValue(value.width, base, targetUnit) as Dimension | string;

    return width === value.width ? value : value.with({ width });
  }

  if (value instanceof BoxShadow) {
    return value.unit === 'px'
      ? value.with({
          offsetX: divide(value.offsetX, base),
          offsetY: divide(value.offsetY, base),
          blur: divide(value.blur, base),
          spread: divide(value.spread, base),
          unit: targetUnit,
        })
      : value;
  }

  if (value instanceof BoxShadowList) {
    return value.map(layer => convertValue(layer, base, targetUnit) as BoxShadow);
  }

  // Preserve other first-class values (Color, CubicBezier, etc.)
  if (isFirstClassValue(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const match = value.match(PX_RE);

    if (match) {
      return `${divide(parseFloat(match[1]!), base)}${targetUnit}`;
    }

    return value;
  }

  // Composite values — recurse into object fields
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    const converted = entries.map(([k, v]) => [k, convertValue(v, base, targetUnit)] as const);

    return Object.fromEntries(converted);
  }

  return value;
};

export class RemUnitPlugin extends Plugin<RemUnitPluginOptions> {
  tokenType: RegExp = /.*/;
  outputType: RegExp = /.*/;

  constructor(options: RemUnitPluginOptions = {}) {
    super(options);

    const { base } = options;

    if (base !== undefined && !(Number.isFinite(base) && base > 0)) {
      throw new Error(`RemUnitPlugin: base must be a positive, finite number, got ${base}`);
    }
  }

  override transform(token: Token): Token {
    const { base = 16, targetUnit = 'rem' } = this.options;

    return { ...token, value: convertValue(token.value, base, targetUnit) as Token['value'] };
  }
}
