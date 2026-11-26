import { clamp } from '../utils.js';
import { authoredText } from './authored.js';
import { CSS_NUMBER, formatNumber, tidy, tidySum } from './parse-utils.js';
import { assertNotRef } from './ref-guard.js';

const EPSILON = 1e-6;
const MAX_ITERATIONS = 8;

type ControlPoints = readonly [x1: number, y1: number, x2: number, y2: number];

// prettier-ignore
const cssTimings: ReadonlyMap<string, ControlPoints> = new Map<string, ControlPoints>([
  ['ease',        [0.25, 0.1,   0.25, 1]],
  ['ease-in',     [0.42,   0,      1, 1]],
  ['ease-out',    [0,      0,   0.58, 1]],
  ['ease-in-out', [0.42,   0,   0.58, 1]],
  ['linear',      [0,      0,      1, 1]],
]);

// prettier-ignore
const presets: ReadonlyMap<string, ControlPoints> = new Map<string, ControlPoints>([
  ...cssTimings,
  ['standard',    [0.4,    0,    0.2, 1]],
  ['accelerate',  [0.4,    0,      1, 1]],
  ['decelerate',  [0,      0,    0.2, 1]],
]);

const POINT = String.raw`\s*(${CSS_NUMBER})\s*`;
const RE = new RegExp(String.raw`^cubic-bezier\(${[POINT, POINT, POINT, POINT].join(',')}\)$`, 'i');

const assertFinite = (points: readonly number[]): void => {
  if (!points.every(p => typeof p === 'number' && Number.isFinite(p))) {
    throw new Error(`Invalid cubic-bezier: control points must be finite numbers, got ${points}`);
  }
};

const clampX = (v: number): number => clamp(0, 1, v);

// The control points of a preset name or a `cubic-bezier()` whose numbers are
// finite, or `null`. The x range is checked by the caller, which reports it.
const tryParseCss = (css: string): ControlPoints | null => {
  const points = css.trim().match(RE)?.slice(1).map(Number);

  return (
    presets.get(css.trim().toLowerCase()) ??
    (points?.every(Number.isFinite) ? (points as unknown as ControlPoints) : null)
  );
};

const xInRange = ([x1, , x2]: ControlPoints): boolean => x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1;

// Parametric cubic bezier for one axis:
//   B(t) = 3(1-t)^2 * t * p1 + 3(1-t) * t^2 * p2 + t^3
const bezierAt = (p1: number, p2: number, t: number): number => {
  const mt = 1 - t;

  return 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t;
};

// Derivative: dB/dt
const bezierDeriv = (p1: number, p2: number, t: number): number => {
  const mt = 1 - t;

  return 3 * mt * mt * p1 + 6 * mt * t * (p2 - p1) + 3 * t * t * (1 - p2);
};

// Solve for parametric t given an x value, using Newton-Raphson with bisection fallback
const solveX = (x1: number, x2: number, x: number): number => {
  let t = x;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const err = bezierAt(x1, x2, t) - x;

    if (Math.abs(err) < EPSILON) {
      return t;
    }

    const d = bezierDeriv(x1, x2, t);

    if (Math.abs(d) < EPSILON) {
      break;
    }

    t -= err / d;
  }

  let lo = 0;
  let hi = 1;
  t = x;

  for (let i = 0; i < 20; i++) {
    const v = bezierAt(x1, x2, t);

    if (Math.abs(v - x) < EPSILON) {
      return t;
    }

    if (v < x) {
      lo = t;
    } else {
      hi = t;
    }

    t = (lo + hi) / 2;
  }

  return t;
};

export class CubicBezier {
  /** @internal brand — do not use directly; see `isFirstClassValue()` */
  readonly __teikn_fcv__: true = true;
  readonly #x1: number;
  readonly #y1: number;
  readonly #x2: number;
  readonly #y2: number;

  constructor(x1: number, y1: number, x2: number, y2: number);
  constructor(input: { x1: number; y1: number; x2: number; y2: number } | CubicBezier | string);
  constructor(
    first: number | string | CubicBezier | { x1: number; y1: number; x2: number; y2: number },
    y1?: number,
    x2?: number,
    y2?: number,
  ) {
    if (first instanceof CubicBezier) {
      this.#x1 = first.#x1;
      this.#y1 = first.#y1;
      this.#x2 = first.#x2;
      this.#y2 = first.#y2;

      return;
    }

    if (typeof first === 'string') {
      assertNotRef(first, 'CubicBezier');
      const points = tryParseCss(first);

      if (!points) {
        throw new Error(`Invalid cubic-bezier: "${first}"`);
      }

      if (!xInRange(points)) {
        throw new Error(`Invalid cubic-bezier: "${first}" — x values must be within [0, 1]`);
      }

      [this.#x1, this.#y1, this.#x2, this.#y2] = points;

      return;
    }

    if (typeof first === 'object') {
      assertFinite([first.x1, first.y1, first.x2, first.y2]);
      this.#x1 = clampX(first.x1);
      this.#y1 = first.y1;
      this.#x2 = clampX(first.x2);
      this.#y2 = first.y2;

      return;
    }

    assertFinite([first, y1!, x2!, y2!]);
    this.#x1 = clampX(first);
    this.#y1 = y1!;
    this.#x2 = clampX(x2!);
    this.#y2 = y2!;
  }

  /** The easing `value` holds — an instance, a preset name or `cubic-bezier()` — or `null`. Never throws. */
  static tryParse(value: unknown): CubicBezier | null {
    if (value instanceof CubicBezier) {
      return value;
    }

    const points = typeof value === 'string' ? tryParseCss(value) : null;

    return points && xInRange(points) ? new CubicBezier(...points) : null;
  }

  static from(
    value: CubicBezier | { x1: number; y1: number; x2: number; y2: number } | string,
  ): CubicBezier {
    if (typeof value === 'object' && !(value instanceof CubicBezier)) {
      return new CubicBezier(value);
    }

    return new CubicBezier(value);
  }

  get x1(): number {
    return this.#x1;
  }

  get y1(): number {
    return this.#y1;
  }

  get x2(): number {
    return this.#x2;
  }

  get y2(): number {
    return this.#y2;
  }

  get controlPoints(): ControlPoints {
    return [this.#x1, this.#y1, this.#x2, this.#y2];
  }

  /** Evaluate the easing curve at a given time (0–1), returning progress (0–1) */
  at(t: number): number {
    if (t <= 0) {
      return 0;
    }

    if (t >= 1) {
      return 1;
    }

    return bezierAt(this.#y1, this.#y2, solveX(this.#x1, this.#x2, t));
  }

  /** Create the time-reversed curve (plays the animation backwards) */
  reverse(): CubicBezier {
    return new CubicBezier(
      tidySum({ a: 1, b: -this.#x2 }),
      tidySum({ a: 1, b: -this.#y2 }),
      tidySum({ a: 1, b: -this.#x1 }),
      tidySum({ a: 1, b: -this.#y1 }),
    );
  }

  /** Scale the progress-axis intensity of the curve */
  scaleY(factor: number): CubicBezier {
    return new CubicBezier(this.#x1, tidy(this.#y1 * factor), this.#x2, tidy(this.#y2 * factor));
  }

  /** The CSS keyword for this curve, or null if it doesn't match a named timing */
  get keyword(): string | null {
    for (const [name, pts] of cssTimings) {
      if (
        this.#x1 === pts[0] &&
        this.#y1 === pts[1] &&
        this.#x2 === pts[2] &&
        this.#y2 === pts[3]
      ) {
        return name;
      }
    }

    return null;
  }

  toJSON(): string {
    return this.toString();
  }

  toString(): string {
    const written = authoredText(this);

    if (written !== undefined) {
      return written;
    }

    return `cubic-bezier(${this.controlPoints.map(formatNumber).join(', ')})`;
  }

  // ─── Named presets ──────────────────────────────────────────

  static readonly ease: CubicBezier = new CubicBezier(...presets.get('ease')!);
  static readonly easeIn: CubicBezier = new CubicBezier(...presets.get('ease-in')!);
  static readonly easeOut: CubicBezier = new CubicBezier(...presets.get('ease-out')!);
  static readonly easeInOut: CubicBezier = new CubicBezier(...presets.get('ease-in-out')!);
  static readonly linear: CubicBezier = new CubicBezier(...presets.get('linear')!);

  // Material Design standard curves
  static readonly standard: CubicBezier = new CubicBezier(...presets.get('standard')!);
  static readonly accelerate: CubicBezier = new CubicBezier(...presets.get('accelerate')!);
  static readonly decelerate: CubicBezier = new CubicBezier(...presets.get('decelerate')!);
}
