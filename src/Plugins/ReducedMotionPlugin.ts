import { createSeedResolver } from '../resolve.js';
import { tokenKey } from '../token-keys.js';
import type { Token } from '../Token.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Duration } from '../TokenTypes/Duration.js';
import { isRefString } from '../TokenTypes/ref-guard.js';
import type { TransitionInput } from '../TokenTypes/Transition.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { Plugin } from './Plugin.js';

export type ReducedMotionPluginOptions = { prefix?: string; zeroDuration?: boolean };

const DEFAULT_PREFIX = 'reduced-';

const TOKEN_TYPE_RE = /^(duration|timing|transition)$/;

// `zeroDuration: false` leaves a 0.01s tick. A source already that short is
// kept, so reducing never lengthens it.
const getDurationValue = (value: unknown): Duration | string => {
  const source = Duration.tryParse(value);

  if (source && source.toMs().value <= 10) {
    return value as Duration | string;
  }

  return value instanceof Duration ? new Duration(0.01, 's') : '0.01s';
};

// A transition (or list) in any authored form: first-class, shorthand string or
// plain composite. `null` when the value is not one (`none`, `var(--x)`, …).
const toTransition = (value: unknown): Transition | TransitionList | null => {
  if (typeof value !== 'object' || value === null || isFirstClassValue(value)) {
    return Transition.tryParse(value) ?? TransitionList.tryParse(value);
  }

  // A plain composite reads as the shorthand its fields spell.
  const { property, duration, timingFunction, delay } = value as Partial<TransitionInput>;

  return Transition.tryParse(
    [property, duration, timingFunction, delay].filter(part => part !== undefined).join(' '),
  );
};

// A fresh instance per use: generators read an instance two tokens share as
// one token referencing the other.
const linear = (): CubicBezier => new CubicBezier(CubicBezier.linear);

// Only the motion goes: the property and delay are kept.
const reduceTransition =
  (zeroDuration: boolean) =>
  (transition: Transition): Transition =>
    transition
      .setDuration(zeroDuration ? '0s' : getDurationValue(transition.duration))
      .setTimingFunction(linear());

const reduceValue = (
  type: string,
  value: unknown,
  zeroDuration: boolean,
): Token['value'] | null => {
  if (type === 'duration') {
    return zeroDuration ? new Duration(0, 's') : getDurationValue(value);
  }

  if (type === 'timing') {
    return linear();
  }

  if (type === 'transition') {
    const transition = toTransition(value);

    if (transition instanceof TransitionList) {
      return transition.map(reduceTransition(zeroDuration));
    }

    // Anything that is not a transition falls back to a bare zero-duration transition.
    return transition ? reduceTransition(zeroDuration)(transition) : new Transition('0s', linear());
  }

  return null;
};

type Resolve = (value: unknown, mode?: string) => unknown;

const makeReducedToken = (
  token: Token,
  prefix: string,
  zeroDuration: boolean,
  resolve: Resolve,
): Token | null => {
  // The reduced token is derived, so it carries reduced mode values (a theme or
  // mode on the source must not put the unreduced value back) and no `link`.
  const { modes, link: _link, ...rest } = token;
  const value = reduceValue(token.type, resolve(token.value), zeroDuration);

  if (value === null) {
    return null;
  }

  const reducedModes = Object.entries(modes ?? {}).map(
    ([mode, modeValue]) =>
      [mode, reduceValue(token.type, resolve(modeValue, mode), zeroDuration)!] as const,
  );

  return {
    ...rest,
    name: `${prefix}${token.name}`,
    value,
    ...(reducedModes.length ? { modes: Object.fromEntries(reducedModes) } : {}),
  };
};

export class ReducedMotionPlugin extends Plugin<ReducedMotionPluginOptions> {
  tokenType: RegExp = TOKEN_TYPE_RE;
  outputType: RegExp = /.*/;

  constructor(options: ReducedMotionPluginOptions = {}) {
    super(options);
  }

  expand(tokens: Token[]): Token[] {
    const prefix = this.options.prefix ?? DEFAULT_PREFIX;
    const zeroDuration = this.options.zeroDuration ?? true;
    const resolveSeed = createSeedResolver(tokens);

    return tokens.flatMap(token => {
      if (!TOKEN_TYPE_RE.test(token.type)) {
        return [token];
      }

      // An alias is reduced as its target, so it keeps the target's property.
      // One that does not resolve before expansion is left for the fallback.
      const resolve: Resolve = (value, mode) =>
        isRefString(value) ? (resolveSeed(value, tokenKey(token), mode).value ?? value) : value;

      const reduced = makeReducedToken(token, prefix, zeroDuration, resolve);

      return reduced ? [token, reduced] : [token];
    });
  }
}
