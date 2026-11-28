import type { Token } from '../Token.js';
/* eslint-disable @typescript-eslint/no-useless-constructor */
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import type { ColorFormat } from '../TokenTypes/Color/types.js';
import type { GradientStop } from '../TokenTypes/Gradient.js';
import { GradientList, LinearGradient, RadialGradient } from '../TokenTypes/Gradient.js';
import { isRefString } from '../TokenTypes/ref-guard.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { Plugin } from './Plugin.js';

export type ColorTransformPluginOptions = { type?: ColorFormat };

/**
 * Normalizes colors to a single format — including colors nested inside
 * composite tokens (box shadows, borders, gradients), not just standalone
 * `color` tokens. This keeps a shadow's color in the same space as the color
 * tokens rather than falling through to the default serialization.
 */
export class ColorTransformPlugin extends Plugin<ColorTransformPluginOptions> {
  outputType: RegExp = /.*/;

  // Match every token type: colors can live inside shadows, borders, gradients,
  // etc., so we can't gate on `type === 'color'`. `#transformValue` no-ops on
  // any value that carries no color.
  tokenType: RegExp = /.*/;

  override readonly runAfter: string[] = ['AlphaMultiplyPlugin'];

  constructor(options: ColorTransformPluginOptions) {
    super(options);

    const type: unknown = options?.type;

    if (type !== undefined && !Color.isFormat(type)) {
      throw new Error(`ColorTransformPlugin: unknown type "${String(type)}"`);
    }
  }

  // Re-base a single color into the target space. A `{ref}` string (an
  // unresolved per-field reference) passes through untouched.
  #reColor(color: Color | string): Color | string {
    const { type } = this.options;

    if (typeof color === 'string' || !type) {
      return color;
    }

    // Round-trip through the target format so the stored color's native space
    // becomes `type` — the composite serializers then emit it in that space.
    const text = color.toString(type);
    const rebased = new Color(text);

    // A format that is not a space of its own (hex, hex3, named, rgba, …) would
    // print as rgb() again, so the rebased color is told to print in it as well.
    return rebased.toString() === text ? rebased : rebased.withFormat(type);
  }

  #reStop(stop: GradientStop): GradientStop {
    return { ...stop, color: this.#reColor(stop.color) as Color };
  }

  // Rebuilt from the gradient's own fields, so the direction (corner keyword,
  // side keyword or angle) and the radial shape stay exactly as authored.
  #reStops<G extends LinearGradient | RadialGradient>(gradient: G): G {
    const stops = gradient.stops.map(s => this.#reStop(s));

    return gradient.__teikn_fromFields__({ ...gradient.__teikn_fields__(), stops }) as G;
  }

  // A plain composite: only `Color` instances held directly in a field are
  // converted; its strings are never parsed.
  #transformFields(value: Record<string, unknown>): Record<string, unknown> {
    const entries = Object.entries(value);
    const next = entries.map(([key, v]) => [key, v instanceof Color ? this.#reColor(v) : v]);

    return next.every(([, v], i) => v === entries[i]![1]) ? value : Object.fromEntries(next);
  }

  // Return `value` with every color it contains re-based to the target format.
  // Values that carry no color are returned unchanged (referential identity),
  // so the plugin is a no-op on dimensions, durations, etc.
  #transformValue(value: unknown, tokenType: string): unknown {
    if (value instanceof Color) {
      // Standalone color token → normalized string (long-standing behavior).
      return value.toString(this.options.type);
    }

    if (value instanceof BoxShadow) {
      return value.with({ color: this.#reColor(value.color) });
    }

    if (value instanceof BoxShadowList) {
      return value.map(s => s.with({ color: this.#reColor(s.color) }));
    }

    if (value instanceof Border) {
      return value.with({ color: this.#reColor(value.color) });
    }

    if (value instanceof LinearGradient || value instanceof RadialGradient) {
      return this.#reStops(value);
    }

    if (value instanceof GradientList) {
      return value.map(g => this.#transformValue(g, tokenType) as LinearGradient | RadialGradient);
    }

    if (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      !isFirstClassValue(value)
    ) {
      return this.#transformFields(value as Record<string, unknown>);
    }

    // A bare color string only appears on a color-typed token; other string
    // values (dimensions, durations, …) must be left alone. So is a string
    // that holds no color to convert (`currentColor`, `var(--x)`, …).
    const color =
      typeof value === 'string' && !isRefString(value) && tokenType === 'color'
        ? Color.tryParse(value)
        : null;

    return color ? color.toString(this.options.type) : value;
  }

  override transform(token: Token): Token {
    // Skip whole-value references — they resolve later.
    if (typeof token.value === 'string' && isRefString(token.value)) {
      return token;
    }

    const value = this.#transformValue(token.value, token.type);

    return value === token.value ? token : { ...token, value: value as Token['value'] };
  }
}
