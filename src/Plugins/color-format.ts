import { Color } from '../TokenTypes/Color/index.js';

/** `fg` as it renders over the opaque `bg`. */
export const flatten = (fg: Color, bg: Color): Color => {
  const a = fg.alpha;
  const channel = (over: number, under: number): number => Math.round(over * a + under * (1 - a));

  return new Color(channel(fg.red, bg.red), channel(fg.green, bg.green), channel(fg.blue, bg.blue));
};
