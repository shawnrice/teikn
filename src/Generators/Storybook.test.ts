import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { renderToStaticMarkup } from 'react-dom/server';

import { composite, group } from '../builders.js';
import { testOpts } from '../fixtures/testOpts.js';
import { tokenSet1 } from '../fixtures/tokenSet1.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Border } from '../TokenTypes/Border.js';
import { BoxShadow } from '../TokenTypes/BoxShadow.js';
import { CubicBezier } from '../TokenTypes/CubicBezier.js';
import { LinearGradient } from '../TokenTypes/Gradient.js';
import { Transition, TransitionList } from '../TokenTypes/Transition.js';
import { Typography } from '../TokenTypes/Typography.js';
import type { Generator } from './Generator.js';
import { JavaScript } from './JavaScript.js';
import { Storybook } from './Storybook.js';
import { TypeScript } from './TypeScript.js';

const fixedDate = () => 'Mon Jan 01 2024 12:00:00';

describe('Storybook generator', () => {
  test('It generates the full token set', () => {
    expect(
      new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' }).generate(
        tokenSet1,
      ),
    ).toMatchSnapshot();
  });

  test('It sets the correct file extension', () => {
    const gen = new Storybook();
    expect(gen.file).toBe('tokens.stories.tsx');
  });

  test('It detects JavaScript (ESM) sibling import path', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test' });
    const js = new JavaScript();
    sb.siblings = [sb, js];

    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('from "./tokens.mjs"');
  });

  test('It detects JavaScript (CJS) sibling import path', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test' });
    const js = new JavaScript({ module: 'cjs' });
    sb.siblings = [sb, js];

    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('from "./tokens.cjs"');
  });

  test('It detects TypeScript meta sibling and imports the runtime file', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test' });
    const ts = new TypeScript({ filename: 'design' });
    sb.siblings = [sb, ts];

    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('from "./design.mjs"');
  });

  test("composite mode values are preserved as objects, not stringified to '[object Object]'", () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      {
        name: 'heading',
        type: 'typography',
        value: { fontFamily: 'Inter', fontSize: '1rem' },
        modes: { dark: { fontFamily: 'Inter', fontSize: '1.125rem' } as unknown as string },
      },
    ];
    const output = sb.generate(tokens);
    expect(output).not.toContain('[object Object]');
    // The mode's composite fields should survive into the output as JSON.
    expect(output).toContain('Inter');
    expect(output).toContain('1.125rem');
  });

  test('It prefers TypeScript meta sibling over a standalone JavaScript when both are present', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test' });
    const js = new JavaScript({ filename: 'js-only' });
    const ts = new TypeScript({ filename: 'meta' });
    sb.siblings = [sb, js, ts];

    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('from "./meta.mjs"');
  });

  test('It uses custom importPath when provided', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: '@design/tokens' });

    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('from "@design/tokens"');
  });

  test('It uses custom storyTitle', () => {
    const sb = new Storybook({
      dateFn: fixedDate,
      version: 'test',
      importPath: './tokens',
      storyTitle: 'Brand Tokens',
    });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('title: "Brand Tokens"');
  });

  test('It renders color stories with Swatch', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'colorPrimary', type: 'color', value: '#ff0000' },
      { name: 'colorSecondary', type: 'color', value: '#00ff00' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Color: Story');
    expect(output).toContain('Swatch');
    expect(output).toContain("const colorKeys = ['colorPrimary', 'colorSecondary'] as const;");
  });

  test('It renders spacing stories with SpacingBar', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'spacingSm', type: 'spacing', value: '8px' },
      { name: 'spacingMd', type: 'spacing', value: '16px' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Spacing: Story');
    expect(output).toContain('SpacingBar');
    expect(output).toContain("const spacingKeys = ['spacingSm', 'spacingMd'] as const;");
  });

  test('It renders font-size stories with FontSample', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'fontSizeBase', type: 'font-size', value: '1rem' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const FontSize: Story');
    expect(output).toContain('FontSample');
    expect(output).toContain('styleProp="fontSize"');
  });

  test('It renders font-family stories with correct styleProp', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'fontFamilyBody', type: 'font-family', value: 'Arial, sans-serif' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const FontFamily: Story');
    expect(output).toContain('styleProp="fontFamily"');
  });

  test('It renders font-weight stories with correct styleProp', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'fontWeightBold', type: 'font-weight', value: '700' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const FontWeight: Story');
    expect(output).toContain('styleProp="fontWeight"');
  });

  test('It renders typography stories with TypographyBlock', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      {
        name: 'typographyBody',
        type: 'typography',
        value: { fontFamily: 'Arial', fontSize: '1rem', fontWeight: 400 },
      },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Typography: Story');
    expect(output).toContain('TypographyBlock');
    expect(output).toContain('Record<string, unknown>');
  });

  test('It renders shadow stories with ShadowBox', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'shadowMd', type: 'shadow', value: new BoxShadow(0, 2, 8, 0, 'rgb(0 0 0 / .12)') },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Shadow: Story');
    expect(output).toContain('ShadowBox');
  });

  test('It renders duration stories with DurationBar', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'durationFast', type: 'duration', value: '0.1s' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Duration: Story');
    expect(output).toContain('DurationBar');
  });

  test('It renders timing stories with TimingDemo', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'timingEase', type: 'timing', value: CubicBezier.standard }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Timing: Story');
    expect(output).toContain('TimingDemo');
  });

  test('It renders border-radius stories with RadiusBox', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'borderRadiusStandard', type: 'border-radius', value: '8px' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const BorderRadius: Story');
    expect(output).toContain('RadiusBox');
  });

  test('A preview hint overrides type inference (elevation → ShadowBox)', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      {
        name: 'elevationCard',
        type: 'elevation',
        preview: 'shadow',
        value: new BoxShadow(0, 1, 2, 0, 'rgb(0 0 0 / .12)'),
      },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Elevation: Story');
    expect(output).toContain('ShadowBox');
    // Without the hint, "elevation" would fall back to the generic table.
    expect(output).not.toContain('TokenTable');
  });

  test('A preview hint wins over a conflicting type inference (radius would be RadiusBox, forced to SpacingBar)', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      // `type: "radius"` infers to borderRadius/RadiusBox; the explicit hint
      // must override that and pick the spacing component instead.
      { name: 'radiusSm', type: 'radius', preview: 'spacing', value: '4px' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('SpacingBar');
    expect(output).not.toContain('RadiusBox');
  });

  test('It renders bare radius stories with RadiusBox', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'radiusSm', type: 'radius', value: '4px' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Radius: Story');
    expect(output).toContain('RadiusBox');
  });

  test('It renders border-width stories with BorderWidthDemo', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'borderWidthThin', type: 'border-width', value: '1px' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const BorderWidth: Story');
    expect(output).toContain('BorderWidthDemo');
  });

  test('It renders border-style stories with BorderStyleDemo', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'borderStyleDashed', type: 'border-style', value: 'dashed' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const BorderStyle: Story');
    expect(output).toContain('BorderStyleDemo');
  });

  test('It omits the dark chrome and forces light when darkMode is false', () => {
    const sb = new Storybook({
      dateFn: fixedDate,
      version: 'test',
      importPath: './tokens',
      darkMode: false,
    });
    const tokens: Token[] = [{ name: 'colorPrimary', type: 'color', value: '#0066cc' }];
    const output = sb.generate(tokens);

    expect(output).toContain('<TokenStory colorScheme="light">');
    expect(output).not.toContain('<TokenStory>');
  });

  test('It emits the dark chrome by default', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'colorPrimary', type: 'color', value: '#0066cc' }];
    const output = sb.generate(tokens);

    expect(output).toContain('<TokenStory>');
    expect(output).not.toContain('colorScheme');
  });

  test('It renders border stories with BorderDemo', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      {
        name: 'borderDefault',
        type: 'border',
        value: { width: '1px', style: 'solid', color: '#e0e0e0' },
      },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Border: Story');
    expect(output).toContain('BorderDemo');
  });

  test('It renders gradient stories with GradientSwatch', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      {
        name: 'gradientBrand',
        type: 'gradient',
        value: new LinearGradient(135, [
          ['#ff0000', '0%'],
          ['#0000ff', '100%'],
        ]),
      },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Gradient: Story');
    expect(output).toContain('GradientSwatch');
  });

  test('It renders opacity stories with OpacityDemo', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'opacityDisabled', type: 'opacity', value: 0.38 }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Opacity: Story');
    expect(output).toContain('OpacityDemo');
  });

  test('It renders line-height stories with LineHeightSample', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'lineHeightTight', type: 'line-height', value: 1.2 }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const LineHeight: Story');
    expect(output).toContain('LineHeightSample');
  });

  test('It renders letter-spacing stories with LetterSpacingSample', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'letterSpacingWide', type: 'letter-spacing', value: '0.05em' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const LetterSpacing: Story');
    expect(output).toContain('LetterSpacingSample');
  });

  test('It renders breakpoint stories with BreakpointBar', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'breakpointMd', type: 'breakpoint', value: '768px' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Breakpoint: Story');
    expect(output).toContain('BreakpointBar');
  });

  test('It renders size stories with SizeBox', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'sizeIconSm', type: 'size', value: '16px' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Size: Story');
    expect(output).toContain('SizeBox');
  });

  test('It renders aspect-ratio stories with RatioBox', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'aspectRatioVideo', type: 'aspect-ratio', value: '16/9' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const AspectRatio: Story');
    expect(output).toContain('RatioBox');
  });

  test('It renders z-layer stories with ZLayerStack', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'zLayerModal', type: 'z-layer', value: 5000 },
      { name: 'zLayerDropdown', type: 'z-layer', value: 1000 },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const ZLayer: Story');
    expect(output).toContain('ZLayerStack');
  });

  test('It renders unknown types with TokenTable fallback', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'customThing', type: 'custom-type', value: 'some-value' }];
    const output = sb.generate(tokens);

    expect(output).toContain('export const CustomType: Story');
    expect(output).toContain('TokenTable');
  });

  test('It emits CSF 3.0 meta structure', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain("import type { Meta, StoryObj } from '@storybook/react'");
    expect(output).toContain("from 'teikn/storybook'");
    expect(output).toContain('satisfies Meta');
    expect(output).toContain('export default meta');
    expect(output).toContain('type Story = StoryObj<typeof meta>');
    expect(output).toContain("tags: ['autodocs']");
    expect(output).toContain("layout: 'fullscreen'");
    expect(output).not.toContain('import React');
    expect(output).toContain('<TokenStory>');
  });

  test('It generates valid JSX when ext is stories.jsx', () => {
    const sb = new Storybook({
      dateFn: fixedDate,
      version: 'test',
      ext: 'stories.jsx',
      importPath: './tokens',
    });
    const tokens: Token[] = [
      { name: 'primary', type: 'color', value: '#ff0000' },
      {
        name: 'heading',
        type: 'typography',
        value: { fontFamily: 'Arial', fontSize: '2rem', fontWeight: 700 },
      },
    ];
    const output = sb.generate(tokens);

    // No TypeScript syntax
    expect(output).not.toContain('import type');
    expect(output).not.toContain('as const');
    expect(output).not.toContain('satisfies Meta');
    expect(output).not.toContain('type Story');
    expect(output).not.toContain(': Story');
    expect(output).not.toContain('Record<');
    expect(output).not.toContain('as Record');

    // Still has valid structure
    expect(output).toContain('export default meta');
    expect(output).toContain('export const Color');
    expect(output).toContain('<TokenStory>');
    expect(output).toContain("from 'teikn/storybook'");
  });

  test('It only imports components needed by present token types', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('Swatch');
    expect(output).toContain('TokenGrid');
    expect(output).toContain('TokenStory');
    expect(output).not.toContain('SpacingBar');
    expect(output).not.toContain('ShadowBox');
    expect(output).not.toContain('DurationBar');
  });

  test('describe() returns correct info', () => {
    const sb = new Storybook();
    const info = sb.describe();

    expect(info).toEqual({ format: 'Storybook', usage: '// View in Storybook\nnpx storybook dev' });
  });

  test('tokenUsage() returns flat-mode accessor', () => {
    const sb = new Storybook();
    const token: Token = { name: 'colorPrimary', type: 'color', value: '#ff0000' };

    expect(sb.tokenUsage(token)).toBe('tokens.colorPrimary');
  });

  test('It applies custom nameTransformer', () => {
    const sb = new Storybook({
      dateFn: fixedDate,
      version: 'test',
      nameTransformer: (name: string) => name.toUpperCase(),
      importPath: './tokens',
    });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain("'PRIMARY'");
  });

  test('generateToken returns empty string', () => {
    const sb = new Storybook();
    const token: Token = { name: 'primary', type: 'color', value: '#ff0000' };

    expect(sb.generateToken(token)).toBe('');
  });

  test('Multiple types produce multiple stories', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'primary', type: 'color', value: '#ff0000' },
      { name: 'spacingSm', type: 'spacing', value: '8px' },
      { name: 'shadowMd', type: 'shadow', value: '0 2px 4px rgb(0 0 0 / .1)' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('export const Color: Story');
    expect(output).toContain('export const Spacing: Story');
    expect(output).toContain('export const Shadow: Story');

    expect(output).toContain('const colorKeys');
    expect(output).toContain('const spacingKeys');
    expect(output).toContain('const shadowKeys');
  });

  test('It includes header with signature and date', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).toContain('Teikn v');
    expect(output).toContain('Mon Jan 01 2024 12:00:00');
    expect(output).toContain('Storybook stories for design tokens');
  });

  // ── Breakpoint bar ────────────────────────────────────────

  test('It imports BreakpointBar for breakpoint stories', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'sm', type: 'breakpoint', value: '640px' },
      { name: 'md', type: 'breakpoint', value: '48rem' },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('BreakpointBar');
    expect(output).toContain('breakpointKeys');
    expect(output).toContain("from 'teikn/storybook'");
  });

  // ── Mode variants ─────────────────────────────────────────

  test('It emits modesData and ModeTable when tokens have modes', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'colorSurface', type: 'color', value: '#ffffff', modes: { dark: '#1a1a1a' } },
    ];
    const output = sb.generate(tokens);

    expect(output).toContain('modesData');
    expect(output).toContain("'colorSurface'");
    expect(output).toContain("'dark'");
    expect(output).toContain('#1a1a1a');
    expect(output).toContain('ModeTable');
  });

  test('It does not emit modesData when no tokens have modes', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [{ name: 'primary', type: 'color', value: '#ff0000' }];
    const output = sb.generate(tokens);

    expect(output).not.toContain('modesData');
    expect(output).not.toContain('ModeTable');
  });

  test('It only shows ModeTable in stories with mode tokens', () => {
    const sb = new Storybook({ dateFn: fixedDate, version: 'test', importPath: './tokens' });
    const tokens: Token[] = [
      { name: 'colorSurface', type: 'color', value: '#fff', modes: { dark: '#111' } },
      { name: 'spacingSm', type: 'spacing', value: '4px' },
    ];
    const output = sb.generate(tokens);

    // Color story should have ModeTable
    const colorStoryMatch = output.match(/export const Color: Story[\s\S]*?};/);
    expect(colorStoryMatch).toBeTruthy();
    expect(colorStoryMatch![0]).toContain('ModeTable');

    // Spacing story should NOT have ModeTable
    const spacingStoryMatch = output.match(/export const Spacing: Story[\s\S]*?};/);
    expect(spacingStoryMatch).toBeTruthy();
    expect(spacingStoryMatch![0]).not.toContain('ModeTable');
  });
});

// ─── Emitted stories, rendered and type-checked ──────────────

const root = fileURLToPath(new URL('../../', import.meta.url));
const tscBin = path.join(root, 'node_modules/.bin/tsc');
const components = path.join(root, 'src/storybook/index.ts');
// Inside the repo so the emitted file resolves `react` and `@storybook/react`.
const scratch = path.join(root, '.cache');
const dirs: string[] = [];

const tsconfig = JSON.stringify({
  compilerOptions: {
    noEmit: true,
    strict: true,
    module: 'esnext',
    moduleResolution: 'bundler',
    target: 'es2023',
    jsx: 'react-jsx',
    types: [],
    noUnusedLocals: true,
    skipLibCheck: true,
    paths: { 'teikn/storybook': [components] },
  },
  include: ['tokens.*'],
});

/** Write what `TypeScript` + `Storybook` emit for `tokens` to a fresh directory. */
const emitStories = (
  tokens: Token[],
  generators: Generator[] = [new TypeScript(testOpts), new Storybook(testOpts)],
): string => {
  fs.mkdirSync(scratch, { recursive: true });
  const dir = fs.mkdtempSync(path.join(scratch, 'stories-'));
  dirs.push(dir);
  const files = new Teikn({ generators }).generateToStrings(tokens);

  for (const [file, content] of files) {
    fs.writeFileSync(path.join(dir, file), content);
  }

  fs.writeFileSync(path.join(dir, 'tsconfig.json'), tsconfig);
  // The same stories, importing the components from source rather than the built package.
  fs.writeFileSync(
    path.join(dir, 'render.tsx'),
    files.get('tokens.stories.tsx')!.replace("'teikn/storybook'", JSON.stringify(components)),
  );

  return dir;
};

/** Server-render every story the emitted file exports; returns markup by story name. */
const renderStories = async (
  tokens: Token[],
  generators?: Generator[],
): Promise<Map<string, string>> => {
  const dir = emitStories(tokens, generators);
  const mod = await import(pathToFileURL(path.join(dir, 'render.tsx')).href);

  return new Map(
    Object.entries(mod)
      .filter(([name]) => name !== 'default')
      .map(([name, story]) => [
        name,
        renderToStaticMarkup((story as { render: () => React.JSX.Element }).render())
          .replace(/<style>[\s\S]*?<\/style>/g, '')
          .replace(/&quot;/g, '"'),
      ]),
  );
};

/** Type-check the emitted stories file; returns diagnostic lines. */
const typecheckStories = (tokens: Token[], generators?: Generator[]): string[] => {
  const dir = emitStories(tokens, generators);
  const { stdout, stderr, status } = spawnSync(tscBin, ['-p', dir, '--pretty', 'false'], {
    cwd: dir,
  });
  const lines = `${stdout}${stderr}`.split('\n').filter(Boolean);

  return status === 0 || lines.length > 0 ? lines : [`tsc exited with status ${status}`];
};

describe('Storybook: emitted stories render and type-check', () => {
  afterAll(() => {
    for (const dir of dirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const modeTokens: Token[] = [
    ...group('color', { primary: { value: '#0066cc', modes: { dark: '#66aaff' } } }),
    ...composite('typography', {
      body: {
        value: { fontFamily: 'Inter', fontSize: '1rem' },
        modes: { dense: { fontFamily: 'Inter', fontSize: '0.875rem' } },
      },
    }),
  ];

  test('a composite token with modes renders its mode table (M20)', async () => {
    const stories = await renderStories(modeTokens);

    expect(stories.get('Typography')).toContain('{"fontFamily":"Inter","fontSize":"0.875rem"}');
    expect(stories.get('Color')).toContain('#66aaff');
  });

  test('a token type named after a global the file calls still renders (M21)', async () => {
    const stories = await renderStories([
      ...group('string', { greeting: 'hello' }),
      ...group('color', { primary: '#0066cc' }),
    ]);

    expect([...stories.keys()].toSorted()).toEqual(['Color', 'StringTokens']);
    expect(stories.get('StringTokens')).toContain('hello');
    expect(stories.get('Color')).toContain('#0066cc');
  });

  test('the emitted file passes tsc with modes and first-class composites (M22)', () => {
    expect(typecheckStories(modeTokens)).toEqual([]);
    expect(
      typecheckStories([
        ...group('typography', {
          body: new Typography({ fontFamily: 'Inter', fontSize: '16px', fontWeight: 400 }),
        }),
        ...group('border', { thin: new Border({ width: '1px', style: 'solid', color: '#123' }) }),
        ...composite('border', { plain: { width: '2px', style: 'dashed', color: '#456' } }),
        ...composite('shadow', {
          plain: { offsetX: 0, offsetY: '2px', blur: '4px', spread: 0, color: '#000' },
        }),
        ...composite('button', { primary: { bg: '#0066cc', fg: '#fff' } }),
        ...group('z-index', { modal: 100 }),
      ]),
    ).toEqual([]);
    expect(typecheckStories(group('shadow', { none: 0 }))).toEqual([]);
  }, 120_000);

  test('plain composites render as their values, not [object Object] (M23)', async () => {
    const stories = await renderStories([
      ...composite('shadow', {
        plain: { offsetX: 0, offsetY: '2px', blur: '4px', spread: 0, color: '#000' },
      }),
      ...group('shadow', { card: new BoxShadow(0, 2, 8, 0, '#000'), none: 0 }),
      ...composite('transition', { plain: { duration: '0.2s', timingFunction: 'ease' } }),
      ...composite('button', { primary: { bg: '#0066cc', fg: '#fff' } }),
      ...group('opacity', { half: 0.5, pct: '50%' }),
    ]);

    expect([...stories.values()].join('')).not.toContain('[object Object]');
    expect(stories.get('Shadow')).toContain('box-shadow:0 2px 4px 0 #000');
    expect(stories.get('Shadow')).toContain('box-shadow:0 2px 8px rgb(0 0 0)');
    expect(stories.get('Shadow')).toContain('box-shadow:0"');
    expect(stories.get('Transition')).toContain('transition:0.2s ease');
    expect(stories.get('Button')).toContain('{"bg":"#0066cc","fg":"#fff"}');
    expect(stories.get('Opacity')).toContain('opacity:0.5"');
    expect(stories.get('Opacity')).toContain('opacity:50%"');
    expect(stories.get('Opacity')).not.toContain('NaN');
  });

  test('an object value under any single-value preview falls back to the table', async () => {
    const object = { light: '#fff', dark: '#000' };
    const types = [
      'color',
      'font-size',
      'font-family',
      'font-weight',
      'duration',
      'timing',
      'border-width',
      'border-style',
      'border-radius',
      'letter-spacing',
      'spacing',
      'gradient',
      'opacity',
      'line-height',
      'breakpoint',
      'size',
      'aspect-ratio',
      'z-index',
    ];
    const tokens = types.flatMap(type => composite(type, { odd: object }));
    const stories = await renderStories(tokens);

    expect(stories.size).toBe(types.length);

    for (const html of stories.values()) {
      expect(html).not.toContain('[object Object]');
      expect(html).toContain('{"light":"#fff","dark":"#000"}');
    }

    expect(typecheckStories(tokens)).toEqual([]);
  });

  test("an aspect ratio written '16:9' draws the same box as '16/9'", async () => {
    const stories = await renderStories(group('aspect-ratio', { slash: '16/9', colon: '16:9' }));

    expect(stories.get('AspectRatio')!.match(/width:120px;height:68px/g)).toHaveLength(2);
  });

  const constantCase = (name: string): string =>
    name.replace(/[^\p{L}\p{N}]+/gu, '_').toUpperCase();

  test("stories index tokens by the sibling runtime generator's keys (M9)", async () => {
    const tokens = [
      ...group('color', { primary: { value: '#0066cc', modes: { dark: '#66aaff' } } }),
      ...group('border', { thin: new Border({ width: '1px', style: 'solid', color: '#123' }) }),
      ...group('spacing', { small: '4px' }),
    ];
    const siblings: (() => Generator)[] = [
      () => new TypeScript({ ...testOpts, nameTransformer: constantCase }),
      () => new JavaScript({ ...testOpts, nameTransformer: constantCase }),
    ];

    for (const sibling of siblings) {
      const generators = (): Generator[] => [sibling(), new Storybook(testOpts)];
      const stories = await renderStories(tokens, generators());

      expect(stories.get('Color')).toContain('COLOR_PRIMARY');
      expect(stories.get('Color')).toContain('#0066cc');
      expect(stories.get('Color')).toContain('#66aaff');
      expect(stories.get('Border')).toContain('1px solid');
      expect(stories.get('Spacing')).toContain('4px');
      expect([...stories.values()].join('')).not.toContain('undefined');
    }

    expect(typecheckStories(tokens, [siblings[0]!(), new Storybook(testOpts)])).toEqual([]);
    // The usage shown on the Html card follows the same keys.
    const sb = new Storybook(testOpts);
    sb.siblings = [siblings[1]!(), sb];
    expect(sb.tokenUsage({ name: 'color-primary', type: 'color', value: '#000' })).toBe(
      'tokens.COLOR_PRIMARY',
    );
  }, 120_000);

  test('a Storybook nameTransformer that disagrees with the sibling runtime throws (M9)', () => {
    const tokens = group('color', { primary: '#0066cc' });
    const generate = (sb: Storybook, sibling: Generator): Map<string, string> =>
      new Teikn({ generators: [sibling, sb] }).generateToStrings(tokens);

    expect(() =>
      generate(
        new Storybook({ ...testOpts, nameTransformer: (name: string) => name }),
        new TypeScript({ ...testOpts, nameTransformer: constantCase }),
      ),
    ).toThrow(/"color-primary".*"color-primary".*tokens\.mjs.*"COLOR_PRIMARY"/s);
    // The same keys from both is not a disagreement, and an `importPath` module is the author's.
    expect(
      generate(
        new Storybook({ ...testOpts, nameTransformer: constantCase }),
        new JavaScript({ ...testOpts, nameTransformer: constantCase }),
      ).get('tokens.stories.tsx'),
    ).toContain("['COLOR_PRIMARY']");
    expect(
      generate(
        new Storybook({ ...testOpts, importPath: './mine', nameTransformer: (n: string) => n }),
        new TypeScript({ ...testOpts, nameTransformer: constantCase }),
      ).get('tokens.stories.tsx'),
    ).toContain("['color-primary']");
  });

  test('a first-class value under an unclassified type is pictured by its class', async () => {
    const stops: [string, string][] = [
      ['#f00', '0%'],
      ['#00f', '100%'],
    ];
    const hero = new LinearGradient(90, stops);
    const emit = (tokens: Token[]): string =>
      new Storybook({ ...testOpts, importPath: './tokens' }).generate(tokens);

    expect(emit(group('background', { hero }))).toContain('<GradientSwatch');
    expect(emit(group({ type: 'background', preview: 'table' }, { hero }))).toContain(
      '<TokenTable',
    );
    expect(emit(group({ type: 'gradient', preview: 'table' }, { hero }))).toContain('<TokenTable');
    // Different classes share no picture.
    expect(emit(group('background', { hero, plain: '#fff' }))).toContain('<TokenTable');

    const stories = await renderStories(group('background', { hero }));

    expect(stories.get('Background')).toContain(`background:${hero}`);
    expect(typecheckStories(group('background', { hero }))).toEqual([]);
  }, 120_000);

  test('the transition demo animates with the timing of a single transition', async () => {
    const stories = await renderStories(
      group('transition', {
        fade: new Transition('200ms', 'ease', '50ms', 'opacity'),
        list: new TransitionList([
          new Transition('200ms', 'ease', '0s', 'opacity'),
          new Transition('300ms', 'linear', '0s', 'transform'),
        ]),
      }),
    );

    expect(stories.get('Transition')!.match(/transition:[^"]*/g)).toEqual([
      'transition:opacity 200ms ease 50ms;transition-property:all',
      'transition:opacity 200ms ease, transform 300ms linear',
    ]);
  });

  test("a non-numeric aspect ratio ('auto') draws no box", async () => {
    const stories = await renderStories(group('aspect-ratio', { auto: 'auto', wide: '16/9' }));

    expect(stories.get('AspectRatio')).not.toContain('NaN');
    expect(stories.get('AspectRatio')!.match(/width:120px;height:\d+px/g)).toEqual([
      'width:120px;height:68px',
    ]);
    expect(stories.get('AspectRatio')).toContain('auto');
  });

  test('an empty token set emits a stories file with nothing unused', () => {
    expect(typecheckStories([])).toEqual([]);
  }, 120_000);
});
