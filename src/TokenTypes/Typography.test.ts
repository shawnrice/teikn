import { describe, expect, test } from 'bun:test';

import { Dimension } from './Dimension.js';
import { Typography } from './Typography.js';

describe('Typography', () => {
  describe('construction', () => {
    test('from a full object', () => {
      const t = new Typography({
        fontFamily: ['Inter', 'system-ui', 'sans-serif'],
        fontSize: new Dimension('1rem'),
        fontWeight: 400,
        lineHeight: 1.5,
        letterSpacing: '-0.01em',
      });
      expect(t.fontFamily).toBe('Inter, system-ui, sans-serif');
      expect(t.fontSize.toString()).toBe('1rem');
      expect(t.fontWeight).toBe(400);
      expect(t.lineHeight).toBe(1.5);
      expect((t.letterSpacing as Dimension).toString()).toBe('-0.01em');
    });

    test('single font family string is kept as-is', () => {
      const t = new Typography({ fontFamily: 'Georgia, serif', fontSize: '16px' });
      expect(t.fontFamily).toBe('Georgia, serif');
    });

    test('fontSize string coerces to Dimension', () => {
      const t = new Typography({ fontFamily: 'Inter', fontSize: '2.5rem' });
      expect(t.fontSize).toBeInstanceOf(Dimension);
      expect(t.fontSize.toString()).toBe('2.5rem');
    });

    test('optional fields default to null', () => {
      const t = new Typography({ fontFamily: 'Inter', fontSize: '1rem' });
      expect(t.fontWeight).toBeNull();
      expect(t.lineHeight).toBeNull();
      expect(t.letterSpacing).toBeNull();
    });

    test('letterSpacing "normal" is preserved as a keyword', () => {
      const t = new Typography({ fontFamily: 'Inter', fontSize: '1rem', letterSpacing: 'normal' });
      expect(t.letterSpacing).toBe('normal');
    });

    test('numeric strings for weight/lineHeight coerce to numbers', () => {
      const t = new Typography({
        fontFamily: 'Inter',
        fontSize: '1rem',
        fontWeight: '700',
        lineHeight: '1.2',
      });
      expect(t.fontWeight).toBe(700);
      expect(t.lineHeight).toBe(1.2);
    });

    test('copy constructor', () => {
      const original = new Typography({ fontFamily: 'Inter', fontSize: '1rem', fontWeight: 400 });
      const copy = new Typography(original);
      expect(copy.fontFamily).toBe('Inter');
      expect(copy.fontWeight).toBe(400);
    });
  });

  describe('validation', () => {
    test('bare-number fontSize is rejected (no unit)', () => {
      expect(() => new Typography({ fontFamily: 'Inter', fontSize: 16 as never })).toThrow(
        /must carry a unit/,
      );
    });

    test('a fontWeight that is neither a number nor a weight keyword is rejected', () => {
      expect(
        () => new Typography({ fontFamily: 'Inter', fontSize: '1rem', fontWeight: 'chunky' }),
      ).toThrow(/finite number/);
    });

    test('values the font shorthand cannot carry are rejected', () => {
      const make = (fields: object) => () =>
        new Typography({ fontFamily: 'Inter', fontSize: '16px', ...fields });

      for (const fontWeight of [0, -400, 1001, '0', 0.5]) {
        expect(make({ fontWeight })).toThrow(/fontWeight must be between 1 and 1000/);
      }

      expect(make({ lineHeight: -1 })).toThrow(/lineHeight cannot be negative, got -1/);
      expect(make({ fontSize: '-16px' })).toThrow(/fontSize cannot be negative, got -16px/);
      expect(make({ fontSize: new Dimension(-1, 'rem') })).toThrow(/fontSize cannot be negative/);
      expect(make({ fontSize: '1fr' })).toThrow(/fontSize must be a length or percentage, got 1fr/);
      expect(() =>
        Typography.from({ fontFamily: 'Inter', fontSize: '1rem' }).with({ fontWeight: 0 }),
      ).toThrow(/fontWeight must be between 1 and 1000/);
    });

    test('the limits themselves and references are accepted', () => {
      const t = new Typography({
        fontFamily: 'Inter',
        fontSize: '0',
        fontWeight: 1,
        lineHeight: 0,
        letterSpacing: '-0.5px',
      });
      expect(String(t)).toBe('1 0px/0 Inter');
      expect(String(t.with({ fontWeight: '1000', fontSize: '120%' }))).toBe('1000 120%/0 Inter');
      expect(String(t.with({ fontWeight: '{w}', lineHeight: '{lh}', fontSize: '{size}' }))).toBe(
        '{w} {size}/{lh} Inter',
      );
    });

    test('string construction is rejected with guidance', () => {
      expect(() => new Typography('1rem Inter' as never)).toThrow(/no unambiguous single-string/);
    });

    test('a whole-value reference string is rejected', () => {
      expect(() => new Typography('{type.body}' as never)).toThrow(/reference/);
    });
  });

  describe('per-field references', () => {
    test('a `{ref}` string is accepted and stored verbatim in any field', () => {
      const t = new Typography({
        fontFamily: '{font.body}',
        fontSize: '{fontSize.md}',
        fontWeight: '{fontWeight.regular}',
      });
      expect(t.fontFamily).toBe('{font.body}');
      expect(t.fontSize).toBe('{fontSize.md}');
      expect(t.fontWeight).toBe('{fontWeight.regular}');
    });

    test('__teikn_fromFields__ rebuilds with resolved field values', () => {
      const withRef = new Typography({ fontFamily: 'Inter', fontSize: '{fontSize.md}' });
      const resolved = withRef.__teikn_fromFields__({
        ...withRef.__teikn_fields__(),
        fontSize: new Dimension('1.25rem'),
      });
      expect((resolved as Typography).fontSize.toString()).toBe('1.25rem');
    });
  });

  describe('serialization', () => {
    test('toString emits the CSS font shorthand', () => {
      const t = new Typography({
        fontFamily: 'Inter, sans-serif',
        fontSize: new Dimension('1rem'),
        fontWeight: 400,
        lineHeight: 1.5,
      });
      expect(t.toString()).toBe('400 1rem/1.5 Inter, sans-serif');
    });

    test('toString omits weight and line-height when absent', () => {
      const t = new Typography({ fontFamily: 'Inter', fontSize: '1rem' });
      expect(t.toString()).toBe('1rem Inter');
    });

    test('toString excludes letterSpacing (not part of font shorthand)', () => {
      const t = new Typography({
        fontFamily: 'Inter',
        fontSize: '1rem',
        fontWeight: 400,
        letterSpacing: '-0.02em',
      });
      expect(t.toString()).toBe('400 1rem Inter');
    });

    test('toJSON mirrors toString', () => {
      const t = new Typography({ fontFamily: 'Inter', fontSize: '1rem', fontWeight: 600 });
      expect(t.toJSON()).toBe(t.toString());
    });
  });

  describe('with', () => {
    test('returns a new instance with overrides applied', () => {
      const base = new Typography({ fontFamily: 'Inter', fontSize: '1rem', fontWeight: 400 });
      const bold = base.with({ fontWeight: 700 });
      expect(bold.fontWeight).toBe(700);
      expect(base.fontWeight).toBe(400);
      expect(bold.fontFamily).toBe('Inter');
    });
  });
});

describe('fontWeight keywords', () => {
  const base = { fontFamily: 'Inter', fontSize: '16px' };

  test.each([
    ['thin', 100],
    ['hairline', 100],
    ['extra-light', 200],
    ['ultra-light', 200],
    ['light', 300],
    ['normal', 400],
    ['regular', 400],
    ['book', 400],
    ['medium', 500],
    ['semi-bold', 600],
    ['demi-bold', 600],
    ['bold', 700],
    ['extra-bold', 800],
    ['ultra-bold', 800],
    ['black', 900],
    ['heavy', 900],
    ['extra-black', 950],
    ['ultra-black', 950],
  ])('%s reads as %d and is kept as written', (keyword, weight) => {
    const typography = new Typography({ ...base, fontWeight: keyword });

    expect(typography.fontWeight).toBe(weight);
    expect(String(typography)).toBe(`${weight} 16px Inter`);
    expect(typography.__teikn_fields__().fontWeight).toBe(keyword);
    expect(typography.with({ fontSize: '18px' }).__teikn_fields__().fontWeight).toBe(keyword);
  });

  test.each(['bolder', 'lighter', 'Bold', 'semibold', ''])('%p is not a weight', keyword => {
    expect(() => new Typography({ ...base, fontWeight: keyword })).toThrow(
      'Typography fontWeight must be a finite number',
    );
  });
});

describe('font family printing', () => {
  const size = { fontSize: '16px' };

  test.each([
    ['Source Sans 3', '"Source Sans 3"'],
    [['Exo 2', 'sans-serif'], '"Exo 2", sans-serif'],
    ["O'Reilly Sans", `"O'Reilly Sans"`],
    ['Helvetica Neue, system-ui, sans-serif', 'Helvetica Neue, system-ui, sans-serif'],
    [`'Font Awesome 5 Free', "serif", serif`, `'Font Awesome 5 Free', "serif", serif`],
    [['"Roboto Condensed", Exo 2', 'serif'], '"Roboto Condensed", "Exo 2", serif'],
    ['var(--font, "A, B"), ui-sans-serif', 'var(--font, "A, B"), ui-sans-serif'],
    ['{font.body}', '{font.body}'],
  ])('M2: %p prints as %p', (fontFamily, printed) => {
    const typography = new Typography({ ...size, fontFamily });

    expect(typography.fontFamily).toBe(printed);
    expect(String(typography)).toBe(`16px ${printed}`);
  });
});
