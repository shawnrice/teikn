import { describe, expect, test } from 'bun:test';

import type { PreviewKind } from './Token.js';
import { Border } from './TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from './TokenTypes/BoxShadow.js';
import { Color } from './TokenTypes/Color/index.js';
import { CubicBezier } from './TokenTypes/CubicBezier.js';
import { Dimension } from './TokenTypes/Dimension.js';
import { GradientList, LinearGradient, RadialGradient } from './TokenTypes/Gradient.js';
import { Transition } from './TokenTypes/Transition.js';
import { Typography } from './TokenTypes/Typography.js';
import {
  classifyTokenType,
  resolveGroupPreviewKind,
  resolvePreviewKind,
} from './type-classifiers.js';

describe('classifyTokenType', () => {
  test('maps canonical kebab-case types to their kind', () => {
    expect(classifyTokenType('color')).toBe('color');
    expect(classifyTokenType('radius')).toBe('borderRadius');
    expect(classifyTokenType('border-radius')).toBe('borderRadius');
    expect(classifyTokenType('border-width')).toBe('borderWidth');
    expect(classifyTokenType('border-style')).toBe('borderStyle');
    expect(classifyTokenType('z-index')).toBe('zLayer');
    expect(classifyTokenType('z-layer')).toBe('zLayer');
    expect(classifyTokenType('line-height')).toBe('lineHeight');
  });

  test('is case- and separator-tolerant (agent-friendly variance)', () => {
    expect(classifyTokenType('borderRadius')).toBe('borderRadius');
    expect(classifyTokenType('border_radius')).toBe('borderRadius');
    expect(classifyTokenType('Color')).toBe('color');
  });

  test('resolves overlaps by priority — specific before broad', () => {
    // /spacing/ would also match "letter-spacing"; letterSpacing must win.
    expect(classifyTokenType('letter-spacing')).toBe('letterSpacing');
    expect(classifyTokenType('spacing')).toBe('spacing');
    // border-* trio must win over bare border.
    expect(classifyTokenType('border-width')).not.toBe('border');
    expect(classifyTokenType('border')).toBe('border');
  });

  test("falls back to 'table' for unrecognized types", () => {
    expect(classifyTokenType('widgetThing')).toBe('table');
    expect(classifyTokenType('')).toBe('table');
  });
});

// The survey-4 reviewer's list (`cls.ts`), by the kind each name should get.
const expectedKinds: Record<PreviewKind, string[]> = {
  color: [
    'color',
    'colors',
    'Color',
    'background-color',
    'border-color',
    'text-color',
    'shadow-color',
  ],
  opacity: ['opacity', 'opacities', 'shadow-opacity'],
  typography: ['typography', 'typographies'],
  fontSize: ['font-size', 'fontSize', 'Font Size', 'font size', 'fontSizes', 'font-size-adjust'],
  fontFamily: ['font-family', 'fontFamily'],
  fontWeight: ['font-weight', 'fontWeights'],
  letterSpacing: ['letter-spacing', 'letter spacing', 'letter-spacing-size'],
  lineHeight: ['line-height', 'line height'],
  borderWidth: ['border-width'],
  borderStyle: ['border-style'],
  borderRadius: [
    'border-radius',
    'border radius',
    'radius',
    'radii',
    'radius-shadow',
    'border-radius-shadow',
  ],
  border: ['border', 'borders'],
  shadow: ['shadow', 'shadows', 'box-shadow', 'text-shadow', 'drop-shadow'],
  duration: [
    'duration',
    'durations',
    'transition-duration',
    'animation-duration',
    'spacing-duration',
    'duration-easing',
  ],
  timing: [
    'timing',
    'easing',
    'timing-function',
    'transition-timing-function',
    'cubicBezier',
    'cubic-bezier',
  ],
  spacing: ['spacing', 'gap', 'gapless', 'singapore', 'size-spacing', 'icon-gap', 'breakpoint-gap'],
  gradient: ['gradient', 'gradients', 'gradient-stop'],
  breakpoint: ['breakpoint', 'breakpoints'],
  size: ['size', 'sizes'],
  aspectRatio: ['aspect-ratio', 'aspectRatio', 'aspect ratio'],
  zLayer: ['z-index', 'zIndex', 'z index', 'z-layer'],
  transition: ['transition', 'transitions'],
  table: [
    'colour',
    'fill',
    'brand',
    'font',
    'fonts',
    'font-style',
    'leading',
    'tracking',
    'corner',
    'rounded',
    'elevation',
    'delay',
    'ease',
    'motion',
    'space',
    'spaces',
    'padding',
    'margin',
    'inset',
    'alpha',
    'screen',
    'screens',
    'media',
    'sizing',
    'icon-size',
    'width',
    'height',
    'dimension',
    'ratio',
    'layer',
    'text-style',
    'strokeStyle',
    'stroke-style',
    'stroke-width',
    'outline-width',
    'number',
  ],
};

describe('classifyTokenType: plurals, separators and trailing words', () => {
  for (const [kind, types] of Object.entries(expectedKinds)) {
    for (const type of types) {
      test(`${JSON.stringify(type)} → ${kind}`, () => {
        expect(classifyTokenType(type)).toBe(kind as PreviewKind);
      });
    }
  }
});

describe('resolvePreviewKind: first-class values under an unclassified type', () => {
  const stops: [string, string][] = [
    ['#f00', '0%'],
    ['#00f', '100%'],
  ];
  const shadow = new BoxShadow(0, 2, 4, 0, '#000');
  const values: [PreviewKind, unknown][] = [
    ['gradient', new LinearGradient(90, stops)],
    ['gradient', new RadialGradient({ shape: 'circle' }, stops)],
    ['gradient', new GradientList([new LinearGradient(90, stops)])],
    ['shadow', shadow],
    ['shadow', new BoxShadowList([shadow])],
    ['color', new Color(70, 130, 180)],
    ['timing', new CubicBezier(0.4, 0, 0.2, 1)],
    ['transition', new Transition('opacity 200ms ease')],
    ['typography', new Typography({ fontFamily: 'Inter', fontSize: '16px' })],
    ['border', new Border('1px solid #000')],
    // No class of its own to picture, and never guessed from a value's shape.
    ['table', new Dimension(8, 'px')],
    ['table', 'linear-gradient(90deg, #f00, #00f)'],
    ['table', { offsetX: 0, offsetY: 2, blur: 4, color: '#000' }],
  ];

  test.each(values)('%s', (kind, value) => {
    const token = { type: 'background', value: value as never };

    expect(resolvePreviewKind(token)).toBe(kind);
    // An explicit hint always wins, and so does a type name that says something.
    expect(resolvePreviewKind({ ...token, preview: 'table' })).toBe('table');
    expect(resolvePreviewKind({ ...token, type: 'spacing' })).toBe('spacing');
  });

  test('a group is pictured by the kind its tokens share, else as a table', () => {
    const hero = { name: 'hero', type: 'background', value: new LinearGradient(90, stops) };
    const plain = { name: 'plain', type: 'background', value: '#fff' };

    expect(resolveGroupPreviewKind([hero, { ...hero, name: 'other' }])).toBe('gradient');
    expect(resolveGroupPreviewKind([hero, plain])).toBe('table');
    expect(resolveGroupPreviewKind([])).toBe('table');
  });
});

describe('resolvePreviewKind', () => {
  test('an explicit preview hint overrides inference', () => {
    expect(resolvePreviewKind({ type: 'elevation', preview: 'shadow' })).toBe('shadow');
    // A type that would infer to borderRadius, overridden to size.
    expect(resolvePreviewKind({ type: 'radius', preview: 'size' })).toBe('size');
  });

  test('falls back to type inference when no hint is present', () => {
    expect(resolvePreviewKind({ type: 'radius' })).toBe('borderRadius');
    expect(resolvePreviewKind({ type: 'mystery' })).toBe('table');
  });
});
