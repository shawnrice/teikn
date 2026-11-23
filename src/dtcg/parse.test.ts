import { describe, expect, test } from 'bun:test';

import { resolveReferences } from '../resolve.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { Color } from '../TokenTypes/Color/index.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import { Duration } from '../TokenTypes/Duration.js';
import { LinearGradient } from '../TokenTypes/Gradient.js';
import { validate } from '../validate.js';
import { parseDtcg } from './parse.js';
import { serializeDtcg } from './serialize.js';
import type { DtcgDocument } from './types.js';

describe('parseDtcg', () => {
  test('parses a simple color token', () => {
    const doc: DtcgDocument = {
      primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $type: 'color' },
    };
    const tokens = parseDtcg(doc);
    expect(tokens).toHaveLength(1);
    expect(tokens[0]!.name).toBe('primary');
    expect(tokens[0]!.type).toBe('color');
    expect(tokens[0]!.value).toBeInstanceOf(Color);
    expect(tokens[0]!.value.red).toBe(255);
    expect(tokens[0]!.value.green).toBe(0);
    expect(tokens[0]!.value.blue).toBe(0);
  });

  test('parses a color with alpha', () => {
    const doc: DtcgDocument = {
      overlay: {
        $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 },
        $type: 'color',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value.alpha).toBe(0.5);
  });

  test('groups inherit $type to children', () => {
    const doc: DtcgDocument = {
      color: {
        $type: 'color',
        primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } },
        secondary: { $value: { colorSpace: 'srgb', components: [0, 0, 1] } },
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens).toHaveLength(2);
    expect(tokens[0]!.type).toBe('color');
    expect(tokens[1]!.type).toBe('color');
  });

  test('child $type overrides inherited type', () => {
    const doc: DtcgDocument = {
      tokens: { $type: 'color', size: { $value: { value: 16, unit: 'px' }, $type: 'dimension' } },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.type).toBe('dimension');
    expect(tokens[0]!.value).toBeInstanceOf(Dimension);
    expect(tokens[0]!.value.toString()).toBe('16px');
  });

  test('the top-level group is the token group; deeper segments join into the name', () => {
    const doc: DtcgDocument = {
      color: {
        brand: {
          primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $type: 'color' },
        },
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.group).toBe('color');
    expect(tokens[0]!.name).toBe('brand-primary');
  });

  test('custom separator joins the segments below the group', () => {
    const doc: DtcgDocument = {
      color: {
        primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $type: 'color' },
        brand: { dark: { $value: '{color.primary}' } },
      },
    };
    const tokens = parseDtcg(doc, { separator: '/' });
    expect(tokens.map(t => [t.group, t.name])).toEqual([
      ['color', 'primary'],
      ['color', 'brand/dark'],
    ]);
  });

  test('dimension values are converted to Dimension instances', () => {
    const doc: DtcgDocument = {
      spacing: {
        sm: { $value: { value: 8, unit: 'px' }, $type: 'dimension' },
        md: { $value: { value: 1, unit: 'rem' }, $type: 'dimension' },
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBeInstanceOf(Dimension);
    expect(tokens[0]!.value.toString()).toBe('8px');
    expect(tokens[1]!.value).toBeInstanceOf(Dimension);
    expect(tokens[1]!.value.toString()).toBe('1rem');
  });

  test('duration values are converted to Duration instances', () => {
    const doc: DtcgDocument = {
      fast: { $value: { value: 200, unit: 'ms' }, $type: 'duration' },
      slow: { $value: { value: 0.5, unit: 's' }, $type: 'duration' },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBeInstanceOf(Duration);
    expect(tokens[0]!.value.toString()).toBe('200ms');
    expect(tokens[1]!.value).toBeInstanceOf(Duration);
    expect(tokens[1]!.value.toString()).toBe('0.5s');
  });

  test('cubicBezier values are converted to CubicBezier instances', () => {
    const doc: DtcgDocument = { ease: { $value: [0.42, 0, 0.58, 1], $type: 'cubicBezier' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBeInstanceOf(CubicBezier);
    expect(tokens[0]!.value.x1).toBe(0.42);
    expect(tokens[0]!.value.y1).toBe(0);
    expect(tokens[0]!.value.x2).toBe(0.58);
    expect(tokens[0]!.value.y2).toBe(1);
    // type should be mapped to teikn's "timing"
    expect(tokens[0]!.type).toBe('timing');
  });

  test('number type is preserved', () => {
    const doc: DtcgDocument = { opacity: { $value: 0.5, $type: 'number' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe(0.5);
    expect(tokens[0]!.type).toBe('number');
  });

  test('fontFamily string is preserved', () => {
    const doc: DtcgDocument = { body: { $value: 'Arial', $type: 'fontFamily' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe('Arial');
    expect(tokens[0]!.type).toBe('font-family');
  });

  test('fontFamily array is joined', () => {
    const doc: DtcgDocument = {
      body: { $value: ['Roboto', 'Arial', 'sans-serif'], $type: 'fontFamily' },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe('Roboto, Arial, sans-serif');
  });

  test('fontWeight is preserved', () => {
    const doc: DtcgDocument = { bold: { $value: 700, $type: 'fontWeight' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe(700);
    expect(tokens[0]!.type).toBe('font-weight');
  });

  test('strokeStyle string is preserved', () => {
    const doc: DtcgDocument = { border: { $value: 'dashed', $type: 'strokeStyle' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe('dashed');
  });

  test('strokeStyle object is preserved', () => {
    const doc: DtcgDocument = {
      border: { $value: { dashArray: [2, 4], lineCap: 'round' }, $type: 'strokeStyle' },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toEqual({ dashArray: [2, 4], lineCap: 'round' });
  });

  test('fontStyle is preserved', () => {
    const doc: DtcgDocument = { italic: { $value: 'italic', $type: 'fontStyle' } };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBe('italic');
    expect(tokens[0]!.type).toBe('font-style');
  });

  test('parses mode values from $extensions.mode', () => {
    const doc: DtcgDocument = {
      surface: {
        $value: { colorSpace: 'srgb', components: [1, 1, 1] },
        $type: 'color',
        $extensions: { mode: { dark: { colorSpace: 'srgb', components: [0.1, 0.1, 0.1] } } },
      },
    };

    const tokens = parseDtcg(doc);
    expect(tokens[0]!.modes).toBeDefined();
    expect(tokens[0]!.modes!.dark).toBeInstanceOf(Color);
  });

  test('$extensions.mode value of null does not crash the parser', () => {
    const doc: DtcgDocument = {
      surface: {
        $value: { colorSpace: 'srgb', components: [1, 1, 1] },
        $type: 'color',
        $extensions: { mode: { dark: null as never } },
      },
    };

    expect(() => parseDtcg(doc)).not.toThrow();
  });

  test('shadow composite values are converted to BoxShadow', () => {
    const doc: DtcgDocument = {
      elevation: {
        $value: {
          color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.25 },
          offsetX: { value: 0, unit: 'px' },
          offsetY: { value: 4, unit: 'px' },
          blur: { value: 8, unit: 'px' },
          spread: { value: 0, unit: 'px' },
        },
        $type: 'shadow',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBeInstanceOf(BoxShadow);
    expect(tokens[0]!.value.offsetY).toBe(4);
    expect(tokens[0]!.value.blur).toBe(8);
  });

  test('gradient values are converted to LinearGradient', () => {
    const doc: DtcgDocument = {
      bg: {
        $value: [
          { color: { colorSpace: 'srgb', components: [1, 0, 0] }, position: 0 },
          { color: { colorSpace: 'srgb', components: [0, 0, 1] }, position: 1 },
        ],
        $type: 'gradient',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value).toBeInstanceOf(LinearGradient);
    expect(tokens[0]!.value.stops).toHaveLength(2);
  });

  test('border composite is converted to an object', () => {
    const doc: DtcgDocument = {
      divider: {
        $value: {
          color: { colorSpace: 'srgb', components: [0, 0, 0] },
          width: { value: 1, unit: 'px' },
          style: 'solid',
        },
        $type: 'border',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value.color).toBeInstanceOf(Color);
    expect(tokens[0]!.value.width).toBeInstanceOf(Dimension);
    expect(tokens[0]!.value.width.toString()).toBe('1px');
    expect(tokens[0]!.value.style).toBe('solid');
  });

  test('transition composite is converted to an object', () => {
    const doc: DtcgDocument = {
      fade: {
        $value: {
          duration: { value: 200, unit: 'ms' },
          timingFunction: [0.42, 0, 0.58, 1],
          delay: { value: 0, unit: 'ms' },
        },
        $type: 'transition',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value.duration).toBeInstanceOf(Duration);
    expect(tokens[0]!.value.duration.toString()).toBe('200ms');
    expect(tokens[0]!.value.timingFunction).toBeInstanceOf(CubicBezier);
    expect(tokens[0]!.value.delay).toBeInstanceOf(Duration);
    expect(tokens[0]!.value.delay.toString()).toBe('0ms');
  });

  test('typography composite is converted', () => {
    const doc: DtcgDocument = {
      heading: {
        $value: {
          fontFamily: ['Inter', 'sans-serif'],
          fontSize: { value: 24, unit: 'px' },
          fontWeight: 700,
          lineHeight: 1.2,
        },
        $type: 'typography',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.value.fontSize).toBeInstanceOf(Dimension);
    expect(tokens[0]!.value.fontSize.toString()).toBe('24px');
    expect(tokens[0]!.value.fontWeight).toBe(700);
    expect(tokens[0]!.value.lineHeight).toBe(1.2);
  });

  test('alias references are preserved', () => {
    const doc: DtcgDocument = {
      color: {
        $type: 'color',
        primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } },
        action: { $value: '{color.primary}' },
      },
    };
    const tokens = parseDtcg(doc);
    const action = tokens.find(t => t.group === 'color' && t.name === 'action');
    expect(action!.value).toBe('{color.primary}');
  });

  test('$description maps to usage', () => {
    const doc: DtcgDocument = {
      primary: {
        $value: { colorSpace: 'srgb', components: [1, 0, 0] },
        $type: 'color',
        $description: 'The primary brand color',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.usage).toBe('The primary brand color');
  });

  test('$deprecated boolean is included in usage', () => {
    const doc: DtcgDocument = {
      old: {
        $value: { colorSpace: 'srgb', components: [1, 0, 0] },
        $type: 'color',
        $deprecated: true,
        $description: 'Use primary instead',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.usage).toBe('[DEPRECATED] Use primary instead');
  });

  test('$deprecated string is included in usage', () => {
    const doc: DtcgDocument = {
      old: {
        $value: { colorSpace: 'srgb', components: [1, 0, 0] },
        $type: 'color',
        $deprecated: 'Removed in v3',
      },
    };
    const tokens = parseDtcg(doc);
    expect(tokens[0]!.usage).toBe('[Removed in v3]');
  });

  test('mapTypes: false preserves Dtcg type names', () => {
    const doc: DtcgDocument = { ease: { $value: [0.42, 0, 0.58, 1], $type: 'cubicBezier' } };
    const tokens = parseDtcg(doc, { mapTypes: false });
    expect(tokens[0]!.type).toBe('cubicBezier');
  });

  test('empty document returns empty array', () => {
    expect(parseDtcg({})).toEqual([]);
  });

  test('ignores non-object children', () => {
    const doc = {
      $description: 'Top-level description',
      primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $type: 'color' },
    } as DtcgDocument;
    const tokens = parseDtcg(doc);
    expect(tokens).toHaveLength(1);
  });

  test('DTCG-flattened dotted names resolve as fully-qualified alias targets', () => {
    // parseDtcg flattens nested groups into dotted names like
    // `color.brand.primary`. Such a name has no `group` field but IS a
    // valid full-key in `tokenKey`'s output, and `resolveKey` should
    // resolve `{color.brand.primary}` to it via the fullKeys check.
    const doc: DtcgDocument = {
      color: {
        brand: {
          primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0] }, $type: 'color' },
        },
      },
      link: { $value: '{color.brand.primary}', $type: 'color' },
    };

    const tokens = parseDtcg(doc);
    const resolved = resolveReferences(tokens);

    // The link token should now hold the same Color value as the
    // brand primary — proving the dotted name resolved through the
    // alias index without ambiguity.
    expect(resolved[1]!.value).toBeInstanceOf(Color);
    expect(String(resolved[1]!.value)).toBe(String(resolved[0]!.value));
  });

  test('two paths that join to the same token key are refused (R4)', () => {
    const red = { colorSpace: 'srgb', components: [1, 0, 0] };
    const doc: DtcgDocument = {
      color: {
        $type: 'color',
        'brand-primary': { $value: red },
        brand: { primary: { $value: red } },
        link: { $value: '{color.brand-primary}' },
      },
    };

    expect(() => parseDtcg(doc)).toThrow(
      /"color\.brand-primary" and "color\.brand\.primary" both become the token "color\.brand-primary"/,
    );
    expect(parseDtcg(doc, { separator: '/' }).map(t => t.name)).toEqual([
      'brand-primary',
      'brand/primary',
      'link',
    ]);
  });

  test('a `$ref` inside a mode value is refused like one inside `$value`', () => {
    const red = { colorSpace: 'srgb', components: [1, 0, 0] };
    const doc = {
      color: {
        $type: 'color',
        a: { $value: red },
        b: { $value: red, $extensions: { mode: { dark: { $ref: '#/color/a/$value' } } } },
      },
    } as unknown as DtcgDocument;

    expect(() => parseDtcg(doc)).toThrow(
      /`\$ref` inside a value is not supported \(at "color\.b"\)/,
    );
  });
});

describe('parseDtcg: a top-level group that is not the token type (M16)', () => {
  const px = (value: number) => ({ $type: 'dimension', $value: { value, unit: 'px' } });
  const red = { colorSpace: 'srgb', components: [1, 0, 0] };
  const doc: DtcgDocument = {
    spacing: { sm: px(4) },
    radius: { sm: px(2) },
    semantic: { action: { bg: { $type: 'color', $value: red } } },
    color: { primary: { $type: 'color', $value: red }, link: { $value: '{semantic.action.bg}' } },
  };

  test('the group is folded into the name, so same-named tokens do not collide', () => {
    const tokens = parseDtcg(doc);

    expect(tokens.map(({ group, name, type }) => `${type}: ${group}.${name}`)).toEqual([
      'dimension: spacing.spacing-sm',
      'dimension: radius.radius-sm',
      'color: semantic.semantic-action-bg',
      'color: color.primary',
      'color: color.link',
    ]);
    expect(tokens.at(-1)!.value).toBe('{semantic.semantic-action-bg}');
  });

  test('every generator-facing name is distinct and the document validates', () => {
    const result = validate(parseDtcg(doc));

    expect(result.issues.filter(({ severity }) => severity === 'error')).toEqual([]);
  });

  test('the document serializes back to the paths it came from', () => {
    expect(Object.keys(serializeDtcg(parseDtcg(doc)))).toEqual([
      'spacing',
      'radius',
      'semantic',
      'color',
    ]);
    expect(serializeDtcg(parseDtcg(doc)).spacing).toHaveProperty('sm');
  });

  test('a teikn token whose group is not its type keeps its name through two trips', () => {
    const native = [{ group: 'surface', name: 'text', type: 'color', value: new Color('#f00') }];
    const once = parseDtcg(serializeDtcg(native));
    const twice = parseDtcg(serializeDtcg(once));

    expect(once.map(({ group, name }) => [group, name])).toEqual([['surface', 'text']]);
    expect(twice.map(({ group, name }) => [group, name])).toEqual([['surface', 'text']]);
  });

  test('a parsed token retyped to its group name keeps its name', () => {
    const [token] = parseDtcg({ spacing: { sm: px(4) } });
    const retyped = [{ ...token!, type: 'spacing' }];

    expect(parseDtcg(serializeDtcg(retyped))[0]!.name).toBe('spacing-sm');
  });

  test('mapTypes: false compares the group with the DTCG type only', () => {
    const native = [
      { group: 'spacing', name: 'sm', type: 'spacing', value: new Dimension(4, 'px') },
      { group: 'radius', name: 'sm', type: 'radius', value: new Dimension(2, 'px') },
    ];
    const tokens = parseDtcg(serializeDtcg(native), { mapTypes: false });

    expect(tokens.map(({ type, name }) => `${type}-${name}`)).toEqual([
      'dimension-spacing-sm',
      'dimension-radius-sm',
    ]);
  });
});

describe('parseDtcg: sRGB components outside 0 to 1', () => {
  const srgb = (...components: number[]) => ({ colorSpace: 'srgb', components });
  const color = (...components: number[]) => ({ $type: 'color', $value: srgb(...components) });

  test('0 to 255 components are an error naming the token, not a clamped color', () => {
    expect(() => parseDtcg({ brand: { orange: color(255, 128, 0) } })).toThrow(
      /token "brand\.orange" has the sRGB components \[255,128,0\].*0 to 1/,
    );
    expect(() => parseDtcg({ a: color(0.2, -0.5, 0.2) })).toThrow(/token "a"/);
  });

  test('a color inside a shadow or a mode is checked too', () => {
    const px = { value: 1, unit: 'px' };
    const shadow = { color: srgb(255, 0, 0), offsetX: px, offsetY: px, blur: px, spread: px };

    expect(() => parseDtcg({ s: { $type: 'shadow', $value: shadow } })).toThrow(/token "s"/);
    expect(() =>
      parseDtcg({ a: { ...color(1, 0, 0), $extensions: { mode: { dark: srgb(0, 255, 0) } } } }),
    ).toThrow(/token "a"/);
  });

  test('components in range, at the ends and with float noise, still parse', () => {
    expect(String(parseDtcg({ a: color(1, 0.5, 0) })[0]!.value)).toBe('rgb(255 128 0)');
    expect(String(parseDtcg({ a: color(1.0000000001, 0, -1e-12) })[0]!.value)).toBe('rgb(255 0 0)');
  });
});

describe('font families read from DTCG', () => {
  test('M2: a name CSS cannot read bare is quoted', () => {
    const parsed = parseDtcg({
      stack: { $type: 'fontFamily', $value: ['Exo 2', 'sans-serif'] },
      icons: { $type: 'fontFamily', $value: 'Font Awesome 5 Free' },
      apostrophe: { $type: 'fontFamily', $value: "O'Reilly Sans" },
      plain: { $type: 'fontFamily', $value: ['Helvetica Neue', 'serif'] },
    });

    expect(parsed.map(t => t.value)).toEqual([
      '"Exo 2", sans-serif',
      '"Font Awesome 5 Free"',
      `"O'Reilly Sans"`,
      'Helvetica Neue, serif',
    ]);
    expect(serializeDtcg(parsed).icons).toMatchObject({ $value: 'Font Awesome 5 Free' });
  });
});

describe('parseDtcg: a family name holding a comma', () => {
  test('is one quoted family, not split into two', () => {
    const [token] = parseDtcg({
      font: { $type: 'fontFamily', $value: ['Arial, Bold', 'Exo 2', 'serif'] },
    });

    expect(token!.value).toBe('"Arial, Bold", "Exo 2", serif');
  });
});
