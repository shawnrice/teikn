import { authoredText } from './authored.js';
import { CSS_NUMBER, formatNumber, tidy, tidySum } from './parse-utils.js';
import { assertNotRef } from './ref-guard.js';

// ─── Unit Type ──────────────────────────────────────────────

export type DurationUnit = 'ms' | 's';

export const durationUnits: ReadonlySet<DurationUnit> = new Set<DurationUnit>(['ms', 's']);

export const isDurationUnit = (unit: string): unit is DurationUnit => unit === 'ms' || unit === 's';

// ─── Conversion ─────────────────────────────────────────────
// ms is canonical (like px for Dimension, RGB for Color).

export const convertDuration = (value: number, from: DurationUnit, to: DurationUnit): number => {
  if (from === to) {
    return value;
  }

  return tidy(from === 'ms' ? value / 1000 : value * 1000);
};

// ─── Parsing ────────────────────────────────────────────────

const PARSE_RE = new RegExp(`^(${CSS_NUMBER})(ms|s)$`, 'i');

const tryParseCss = (css: string): { value: number; unit: DurationUnit } | null => {
  const m = css.trim().match(PARSE_RE);
  const value = m ? Number(m[1]) : NaN;

  return m && Number.isFinite(value) ? { value, unit: m[2]!.toLowerCase() as DurationUnit } : null;
};

const assertValid = (value: number, unit: string): void => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid duration value: ${value} — expected a finite number`);
  }

  if (!isDurationUnit(unit)) {
    throw new Error(`Invalid duration unit: "${unit}". Valid units: ms, s`);
  }
};

// ─── Duration ───────────────────────────────────────────────

export type DurationInput = { value: number; unit: DurationUnit };

export class Duration {
  /** @internal brand — do not use directly; see `isFirstClassValue()` */
  readonly __teikn_fcv__: true = true;
  readonly #value: number;
  readonly #unit: DurationUnit;

  constructor(value: number, unit: DurationUnit);
  constructor(input: DurationInput | Duration | string);
  constructor(first: number | string | Duration | DurationInput, unit?: DurationUnit) {
    if (first instanceof Duration) {
      this.#value = first.#value;
      this.#unit = first.#unit;

      return;
    }

    if (typeof first === 'string') {
      assertNotRef(first, 'Duration');
      const parsed = tryParseCss(first);

      if (!parsed) {
        throw new Error(`Invalid duration: "${first}"`);
      }

      this.#value = parsed.value;
      this.#unit = parsed.unit;

      return;
    }

    if (typeof first === 'object') {
      assertValid(first.value, first.unit);
      this.#value = first.value;
      this.#unit = first.unit;

      return;
    }

    if (unit === undefined) {
      throw new Error('Duration(number) requires a unit: "ms" or "s"');
    }

    assertValid(first, unit);
    this.#value = first;
    this.#unit = unit;
  }

  /** The duration `value` holds — an instance or a CSS time — or `null`. Never throws. */
  static tryParse(value: unknown): Duration | null {
    if (value instanceof Duration) {
      return value;
    }

    const parsed = typeof value === 'string' ? tryParseCss(value) : null;

    return parsed && new Duration(parsed.value, parsed.unit);
  }

  get value(): number {
    return this.#value;
  }
  get unit(): DurationUnit {
    return this.#unit;
  }

  // ─── Conversion ─────────────────────────────────────────────

  to(targetUnit: DurationUnit): Duration {
    return new Duration(convertDuration(this.#value, this.#unit, targetUnit), targetUnit);
  }

  toMs(): Duration {
    return this.to('ms');
  }

  toS(): Duration {
    return this.to('s');
  }

  ms(): number {
    return convertDuration(this.#value, this.#unit, 'ms');
  }

  // ─── Math ───────────────────────────────────────────────────

  scale(factor: number): Duration {
    return new Duration(tidy(this.#value * factor), this.#unit);
  }

  add(other: Duration): Duration {
    if (this.#unit === other.#unit) {
      return new Duration(tidySum({ a: this.#value, b: other.#value }), this.#unit);
    }

    const converted = other.to(this.#unit);

    return new Duration(tidySum({ a: this.#value, b: converted.value }), this.#unit);
  }

  subtract(other: Duration): Duration {
    if (this.#unit === other.#unit) {
      return new Duration(tidySum({ a: this.#value, b: -other.#value }), this.#unit);
    }

    const converted = other.to(this.#unit);

    return new Duration(tidySum({ a: this.#value, b: -converted.value }), this.#unit);
  }

  // ─── Comparison ─────────────────────────────────────────────

  equals(other: Duration): boolean {
    return this.#value === other.#value && this.#unit === other.#unit;
  }

  // ─── Serialization ─────────────────────────────────────────

  toJSON(): string {
    return this.toString();
  }

  toString(): string {
    const written = authoredText(this);

    if (written !== undefined) {
      return written;
    }

    return `${formatNumber(this.#value)}${this.#unit}`;
  }

  // ─── Static helpers ──────────────────────────────────────────

  static zero(unit: DurationUnit = 'ms'): Duration {
    return new Duration(0, unit);
  }

  static from(value: Duration | DurationInput | string): Duration {
    if (typeof value === 'object' && !(value instanceof Duration)) {
      return new Duration(value);
    }

    return new Duration(value);
  }

  static parse(css: string): Duration {
    return new Duration(css);
  }

  static convert(value: number, from: DurationUnit, to: DurationUnit): number {
    return convertDuration(value, from, to);
  }
}
