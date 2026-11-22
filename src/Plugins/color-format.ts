import { Color } from '../TokenTypes/Color/index.js';
import type { ColorFormat } from '../TokenTypes/Color/types.js';
import type { AuditIssue } from './Plugin.js';

// The formats with an alpha-carrying `<format>a` form. `hex`/`hex3` have none
// (audit warns); `named` and `native` already fall back to an alpha form.
const HAS_ALPHA_FORM = /^(rgb|hsl|xyz|lab|lch|oklab|oklch)$/;

/** `format`, or its alpha-carrying form for a translucent color. */
export const alphaFormat = <F extends ColorFormat | undefined>(
  color: Color,
  format: F,
): ColorFormat | F =>
  color.alpha < 1 && format && HAS_ALPHA_FORM.test(format) ? (`${format}a` as ColorFormat) : format;

/** `fg` as it renders over the opaque `bg`. */
export const flatten = (fg: Color, bg: Color): Color => {
  const a = fg.alpha;
  const channel = (over: number, under: number): number => Math.round(over * a + under * (1 - a));

  return new Color(channel(fg.red, bg.red), channel(fg.green, bg.green), channel(fg.blue, bg.blue));
};

/** Whether `format` has no way to carry an alpha channel. */
export const discardsAlpha = (format: string | undefined): format is 'hex' | 'hex3' =>
  format === 'hex' || format === 'hex3';

export const alphaLossIssue = (token: string, color: Color, format: ColorFormat): AuditIssue => ({
  severity: 'warning',
  token,
  message: `Color has alpha ${color.alpha} but output format "${format}" discards the alpha channel`,
});
