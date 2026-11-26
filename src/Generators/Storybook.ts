import { EOL } from 'node:os';

import type { Plugin } from '../Plugins/index.js';
import { camelCase } from '../string-utils.js';
import type { PreviewKind, Token } from '../Token.js';
import {
  groupTokens,
  isFirstClassValue,
  resolveGroupPreviewKind,
  resolvePreviewKind,
} from '../type-classifiers.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator } from './Generator.js';
import { JavaScript } from './JavaScript.js';
import { propertyAccess } from './js-emit.js';
import { TypeScript } from './TypeScript.js';
import { flattenLinkedModes, quoteString } from './value-serializers.js';

// ─── Options ─────────────────────────────────────────────────

const defaultOptions = {
  ext: 'stories.tsx',
  nameTransformer: camelCase,
  storyTitle: 'Design Tokens',
  darkMode: true,
};

export type StorybookOpts = {
  nameTransformer?: (name: string) => string;
  importPath?: string;
  storyTitle?: string;
  dateFn?: () => string | null;
  /**
   * Emit the dark-mode "chrome" (the `prefers-color-scheme` / `[data-theme]`
   * variants). When `false`, stories render with the light palette only.
   * Defaults to `true`.
   */
  darkMode?: boolean;
} & GeneratorOptions;

// ─── Type → component mapping ───────────────────────────────

type ComponentMapping = {
  component: string;
  layout: 'grid' | 'list' | 'none';
  extraProps?: string;
  valueType?: 'composite' | 'string';
};

// Each preview kind maps to exactly one component + layout. Using a
// Record (rather than an if-ladder) makes the mapping order-independent and
// gives compile-time exhaustiveness: add a PreviewKind and TypeScript flags
// the missing entry here.
const componentByKind: Record<PreviewKind, ComponentMapping> = {
  color: { component: 'Swatch', layout: 'grid' },
  typography: { component: 'TypographyBlock', layout: 'list', valueType: 'composite' },
  fontSize: { component: 'FontSample', layout: 'list', extraProps: ' styleProp="fontSize"' },
  fontFamily: { component: 'FontSample', layout: 'list', extraProps: ' styleProp="fontFamily"' },
  fontWeight: { component: 'FontSample', layout: 'list', extraProps: ' styleProp="fontWeight"' },
  shadow: { component: 'ShadowBox', layout: 'grid', valueType: 'composite' },
  duration: { component: 'DurationBar', layout: 'list' },
  timing: { component: 'TimingDemo', layout: 'list' },
  borderWidth: { component: 'BorderWidthDemo', layout: 'list' },
  borderStyle: { component: 'BorderStyleDemo', layout: 'list' },
  borderRadius: { component: 'RadiusBox', layout: 'grid' },
  border: { component: 'BorderDemo', layout: 'list', valueType: 'composite' },
  letterSpacing: { component: 'LetterSpacingSample', layout: 'list' },
  spacing: { component: 'SpacingBar', layout: 'list' },
  gradient: { component: 'GradientSwatch', layout: 'grid' },
  opacity: { component: 'OpacityDemo', layout: 'grid' },
  lineHeight: { component: 'LineHeightSample', layout: 'list' },
  breakpoint: { component: 'BreakpointBar', layout: 'list' },
  size: { component: 'SizeBox', layout: 'grid' },
  aspectRatio: { component: 'RatioBox', layout: 'grid' },
  zLayer: { component: 'ZLayerStack', layout: 'none' },
  transition: { component: 'TransitionDemo', layout: 'list', valueType: 'composite' },
  table: { component: 'TokenTable', layout: 'none' },
};

// All tokens in a group share a type (and, if set, a preview), so the first
// token is representative of the whole group's visualization.
//
// A component that takes one string cannot show an object, so a group holding
// one is listed in the table, which prints objects as JSON.
const isObjectValue = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.some(isObjectValue)
    : typeof value === 'object' && value !== null && !isFirstClassValue(value);

const classifyGroup = (members: Token[]): ComponentMapping => {
  const mapping = componentByKind[resolvePreviewKind(members[0]!)];
  const takesObjects = mapping.valueType === 'composite' || mapping.component === 'TokenTable';
  const hasObject = members.some(({ value }) => isObjectValue(value));

  return !takesObjects && hasObject ? componentByKind.table : mapping;
};

// Names a stories file already binds: its imports and the `Story` type alias.
const TAKEN_STORY_NAMES = new Set([
  ...Object.values(componentByKind).map(({ component }) => component),
  'TokenStory',
  'TokenGrid',
  'TokenList',
  'ModeTable',
  'Meta',
  'StoryObj',
  'Story',
  // Globals the file calls.
  'String',
]);

// camelCase keeps any Unicode letter or number, but not all of those may
// appear in an identifier (`²`), and the result may be empty (emoji-only) or
// start with a digit.
const toIdentifier = (type: string): string => {
  const base = camelCase(type).replace(/[^\p{ID_Continue}]/gu, '');

  return /^\p{ID_Start}/u.test(base) ? base : `type${base}`;
};

const toStoryName = (type: string): string => {
  const name = toIdentifier(type).replace(/^./, c => c.toUpperCase());

  return TAKEN_STORY_NAMES.has(name) ? `${name}Tokens` : name;
};

const toKeysVarName = (type: string): string =>
  `${toStoryName(type).replace(/^./, c => c.toLowerCase())}Keys`;

// ─── Story render builder ───────────────────────────────────

const buildRenderBody = (mapping: ComponentMapping, keysVarName: string, ts = true): string[] => {
  const { component, layout, extraProps = '', valueType } = mapping;
  const lines: string[] = [];

  // Through `unknown`: the declared type of a token is its literal value, which
  // TypeScript will not cast straight to the prop type when the two do not overlap.
  const compositeExpr = ts
    ? 'tokens[key] as unknown as Record<string, unknown> | string'
    : 'tokens[key]';
  const valueCast = valueType === 'composite' ? compositeExpr : 'String(tokens[key])';

  if (component === 'ZLayerStack') {
    lines.push(
      `        <ZLayerStack items={${keysVarName}.map(key => ({ name: key, value: String(tokens[key]) }))} />`,
    );

    return lines;
  }

  if (component === 'TokenTable') {
    lines.push(
      `        <TokenTable items={${keysVarName}.map(key => ({ name: key, value: tokens[key] }))} />`,
    );

    return lines;
  }

  const inner = `          {${keysVarName}.map(key => <${component} key={key} name={key} value={${valueCast}}${extraProps} />)}`;

  if (layout === 'grid') {
    lines.push(`        <TokenGrid>`);
    lines.push(inner);
    lines.push(`        </TokenGrid>`);
  } else if (layout === 'list') {
    lines.push(`        <TokenList>`);
    lines.push(inner);
    lines.push(`        </TokenList>`);
  } else {
    lines.push(inner);
  }

  return lines;
};

// ─── Generator ───────────────────────────────────────────────

export class Storybook extends Generator<StorybookOpts> {
  // The `nameTransformer` the author passed, if any; the default is not a choice.
  private readonly ownNameTransformer: ((name: string) => string) | undefined;

  constructor(options = {}) {
    // An explicit `nameTransformer: undefined` must not replace the default.
    const { nameTransformer = defaultOptions.nameTransformer } = options as StorybookOpts;
    super(Object.assign({}, defaultOptions, options, { nameTransformer }));
    this.ownNameTransformer = (options as StorybookOpts).nameTransformer;
  }

  override describe(): GeneratorInfo {
    return { format: 'Storybook', usage: '// View in Storybook\nnpx storybook dev' };
  }

  override tokenUsage(token: Token): string | null {
    return `tokens${propertyAccess(this.keyTransformer()(token.name))}`;
  }

  override header(): string {
    const { dateFn } = this.options;
    const date = dateFn ? dateFn() : null;

    return [
      `/**`,
      ` * ${this.signature()}`,
      date ? ` * Generated ${date}` : null,
      ` *`,
      ` * Storybook stories for design tokens`,
      ` * This file is generated — do not edit manually`,
      ` */`,
    ]
      .filter(Boolean)
      .join(EOL);
  }

  override footer(): string | null {
    return null;
  }

  generateToken(_: Token): string {
    return '';
  }

  // A group's kind is read off its live values and kept as each token's
  // `preview`: once stringified, a `LinearGradient` is only a string.
  override prepareTokens(tokens: Token[], plugins: Plugin[]): Token[] {
    const live = this.applyPluginPipeline(flattenLinkedModes(tokens), plugins);
    const kinds = new Map(
      [...groupTokens(live)].map(([type, members]) => [type, resolveGroupPreviewKind(members)]),
    );

    return live.map(t => ({ ...this.stringifyValues(t), preview: kinds.get(t.type)! }));
  }

  // The sibling whose runtime file the stories import, and that file.
  private runtimeSibling(): { generator: TypeScript | JavaScript; file: string } | null {
    // Prefer TypeScript meta siblings over plain JavaScript siblings: the
    // meta owns more of the consumer surface (.mjs + .d.mts pair) and a user
    // who constructed both almost certainly intends the meta to be the
    // canonical import target.
    const meta = this.siblings.find((g): g is TypeScript => g instanceof TypeScript);
    const runtime = meta?.filenames().find(f => /\.(mjs|cjs)$/.test(f));

    if (meta && runtime) {
      return { generator: meta, file: runtime };
    }

    const js = this.siblings.find((g): g is JavaScript => g instanceof JavaScript);

    return js ? { generator: js, file: js.file } : null;
  }

  // The stories index `tokens` by the keys of the module they import, so those
  // keys are the sibling runtime generator's to name. With an `importPath` the
  // author points at a module of their own and names its keys here.
  private keyTransformer(tokens: Token[] = []): (name: string) => string {
    this.assertKeysAgree(tokens);

    const own = this.options.nameTransformer!;
    const sibling = this.options.importPath ? null : this.runtimeSibling();

    return sibling?.generator.options.nameTransformer ?? own;
  }

  // A `nameTransformer` passed to Storybook that disagrees with the module
  // the stories import: neither is the obvious winner, so say so.
  private assertKeysAgree(tokens: Token[]): void {
    const own = this.ownNameTransformer;
    const sibling = this.options.importPath ? null : this.runtimeSibling();
    const theirs = sibling?.generator.options.nameTransformer;

    if (!own || !sibling || !theirs) {
      return;
    }

    const clash = tokens.find(({ name }) => own(name) !== theirs(name));

    if (clash) {
      throw new Error(
        `Storybook: the \`nameTransformer\` passed to Storybook names token "${clash.name}" ` +
          `${JSON.stringify(own(clash.name))}, but ${sibling.file} (the module the stories ` +
          `import) exports it as ${JSON.stringify(theirs(clash.name))}. Remove Storybook's ` +
          `\`nameTransformer\` to use the keys of ${sibling.file}, or pass the same ` +
          `\`nameTransformer\` to both generators.`,
      );
    }
  }

  private detectImportSource(): string {
    if (this.options.importPath) {
      return this.options.importPath;
    }

    const sibling = this.runtimeSibling();

    if (sibling) {
      return `./${sibling.file}`;
    }

    throw new Error(
      'Storybook: the generated stories file needs to import a runtime token module, ' +
        'but no `JavaScript` / `TypeScript` sibling generator was found in the same Teikn, ' +
        'and no `importPath` option was provided. Either add a runtime generator ' +
        '(e.g. `new JavaScript()` or `new TypeScript()`) to the same Teikn, or pass ' +
        "`new Storybook({ importPath: '...' })` pointing at where the tokens are built.",
    );
  }

  private isTypeScript(): boolean {
    return /\.tsx?$/.test(this.options.ext);
  }

  // oxlint-disable-next-line class-methods-use-this
  protected override typeIdentifiers(
    tokens: Token[],
  ): { name: string; type: string; problem?: string | null }[] {
    return [...groupTokens(tokens).keys()].map(type => ({ name: toStoryName(type), type }));
  }

  combinator(tokens: Token[]): string {
    const { storyTitle, darkMode } = this.options;
    const nameTransformer = this.keyTransformer(tokens);
    const ts = this.isTypeScript();
    const groups = groupTokens(tokens);
    const hasModes = tokens.some(t => t.modes && Object.keys(t.modes).length > 0);

    // Collect needed component imports
    const componentImports = new Set<string>(['TokenStory']);

    for (const typeTokens of groups.values()) {
      const mapping = classifyGroup(typeTokens);
      componentImports.add(mapping.component);

      if (mapping.layout === 'grid') {
        componentImports.add('TokenGrid');
      }

      if (mapping.layout === 'list') {
        componentImports.add('TokenList');
      }
    }

    if (hasModes) {
      componentImports.add('ModeTable');
    }

    const importSource = this.detectImportSource();
    const lines: string[] = [];
    // With no tokens there are no stories, so nothing would use these.
    const hasStories = groups.size > 0;

    // Imports
    if (ts) {
      lines.push(
        `import type { ${hasStories ? 'Meta, StoryObj' : 'Meta'} } from '@storybook/react';`,
      );
    }

    lines.push(
      ...(hasStories
        ? [
            `import { tokens } from ${JSON.stringify(importSource)};`,
            `import { ${[...componentImports].toSorted().join(', ')} } from 'teikn/storybook';`,
          ]
        : []),
      '',
    );

    // Key arrays per type
    for (const [type, typeTokens] of groups) {
      const varName = toKeysVarName(type);
      const keys = typeTokens.map(t => quoteString(nameTransformer(t.name))).join(', ');
      lines.push(`const ${varName} = [${keys}]${ts ? ' as const' : ''};`);
    }

    lines.push('');

    // Modes data
    if (hasModes) {
      lines.push(`const modesData${ts ? ': Record<string, Record<string, unknown>>' : ''} = {`);

      for (const token of tokens) {
        if (!token.modes || Object.keys(token.modes).length === 0) {
          continue;
        }

        const key = nameTransformer(token.name);
        // Preserve composite mode values as JSON objects; `String(val)`
        // would collapse them to "[object Object]". Scalars round-trip
        // through JSON.stringify unchanged (strings get quoted).
        const modeEntries = Object.entries(token.modes)
          .map(([mode, val]) => `    ${quoteString(mode)}: ${JSON.stringify(val)}`)
          .join(`,${EOL}`);
        lines.push(`  ${quoteString(key)}: {`);
        lines.push(modeEntries);
        lines.push(`  },`);
      }

      lines.push(`};`);
      lines.push('');
    }

    // Meta
    lines.push(`const meta = {`);
    lines.push(`  title: ${JSON.stringify(storyTitle)},`);
    lines.push(`  tags: ['autodocs'],`);
    lines.push(`  parameters: { layout: 'fullscreen' },`);
    lines.push(`}${ts ? ' satisfies Meta' : ''};`);
    lines.push(`export default meta;`);

    if (ts && hasStories) {
      lines.push(`type Story = StoryObj<typeof meta>;`);
    }

    lines.push('');

    // Stories — one per token type
    const storyType = ts ? ': Story' : '';

    for (const [type, typeTokens] of groups) {
      const storyName = toStoryName(type);
      const keysVarName = toKeysVarName(type);
      const mapping = classifyGroup(typeTokens);
      const typeModes =
        hasModes && typeTokens.some(t => t.modes && Object.keys(t.modes).length > 0);

      lines.push(`export const ${storyName}${storyType} = {`);
      lines.push(`  render: () => (`);
      lines.push(`    ${darkMode ? `<TokenStory>` : `<TokenStory colorScheme="light">`}`);
      lines.push(...buildRenderBody(mapping, keysVarName, ts));

      if (typeModes) {
        lines.push(`        <ModeTable tokenKeys={${keysVarName}} modesData={modesData} />`);
      }

      lines.push(`    </TokenStory>`);
      lines.push(`  ),`);
      lines.push(`};`);
      lines.push('');
    }

    return lines.join(EOL).trimEnd();
  }
}
