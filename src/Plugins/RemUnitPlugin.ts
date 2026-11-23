import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Typography } from '../TokenTypes/Typography.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { Plugin } from './Plugin.js';

export type RemUnitPluginOptions = { base?: number; targetUnit?: string };

const PX_RE = /^(-?\d+(?:\.\d+)?)px$/;

const convertValue = (value: unknown, base: number, targetUnit: string): unknown => {
  if (value instanceof Dimension) {
    return value.unit === 'px' ? new Dimension(value.value / base, targetUnit as 'rem') : value;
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
          offsetX: value.offsetX / base,
          offsetY: value.offsetY / base,
          blur: value.blur / base,
          spread: value.spread / base,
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
      return `${parseFloat(match[1]!) / base}${targetUnit}`;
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
