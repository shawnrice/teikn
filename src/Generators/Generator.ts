import { EOL } from 'node:os';

import type { Plugin } from '../Plugins/index.js';
import { sortPlugins } from '../Plugins/Plugin.js';
import { resolveReferences } from '../resolve.js';
import { camelCase, deriveShortName } from '../string-utils.js';
import { tokenKey } from '../token-keys.js';
import type { CompositeValue, ModeValues, Token, TokenValue } from '../Token.js';
import { cssFontWeight } from '../TokenTypes/font-weight.js';
import { isFirstClassValue } from '../type-classifiers.js';
import { matches } from '../utils.js';
import { version } from '../version.js';
import { flattenLinkedModes } from './value-serializers.js';

const runTransform = (plugin: Plugin, input: Token, contextTokenName: string): Token => {
  try {
    return plugin.transform(input);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);

    throw new Error(
      `Plugin \`${plugin.constructor.name}\` threw while processing token \`${contextTokenName}\`: ${msg}`,
      { cause: e },
    );
  }
};

// Teikn prefixes names with `type-`; strip it to recover the authored `group.name`.
const sourceKey = (token: Token): string => {
  const prefix = `${token.type}-`;
  const name = token.name.startsWith(prefix) ? token.name.slice(prefix.length) : token.name;

  return tokenKey({ ...token, name });
};

export const applyPlugin = (plugin: Plugin, token: Token): Token => {
  const transformed = runTransform(plugin, token, token.name);

  if (!transformed || typeof transformed !== 'object' || !transformed.name || !transformed.type) {
    throw new Error(
      `Plugin \`${plugin.constructor.name}\` returned a malformed token ` +
        `for "${token.name}": result must have \`name\` and \`type\`. ` +
        `Check the plugin's transform() return value.`,
    );
  }

  if (!token.modes) {
    return transformed;
  }

  // Use transformed.modes for keys (plugin may have renamed them)
  // but run each mode value through the plugin for value transforms
  const sourceModes = transformed.modes ?? token.modes;
  const transformedModes: ModeValues = {};

  for (const [mode, modeVal] of Object.entries(sourceModes)) {
    const { modes: _, ...rest } = transformed;
    const syntheticToken = { ...rest, value: modeVal };
    transformedModes[mode] = runTransform(plugin, syntheticToken, token.name).value;
  }

  return { ...transformed, modes: transformedModes };
};

export type GeneratorOptions = {
  /**
   * The extension for the file
   *
   * (this is usually set when the Generator is extended)
   */
  ext: string;
  /**
   * The basename for the file
   *
   * default: `tokens`
   */
  filename?: string;
  /**
   * When true, emit typed getter functions grouped by token type
   */
  groups?: boolean;
  /**
   * Override the version string in the generated file header.
   * Useful for tests to avoid snapshot churn on version bumps.
   */
  version?: string;
};

export type RequiredGeneratorOptions = { ext: string };

export type RequiredGeneratorOptionNames = keyof RequiredGeneratorOptions;

export type GeneratorInfo = { format: string; usage: string };

export abstract class Generator<Opts extends GeneratorOptions = GeneratorOptions> {
  options: Opts;

  #siblings: Generator[] = [];

  constructor(opts: Opts) {
    this.options = opts;
    this.validateOptions();

    this.signature = this.signature.bind(this);
  }

  get siblings(): Generator[] {
    return this.#siblings;
  }

  set siblings(generators: Generator[]) {
    this.#siblings = generators;
  }

  describe(): GeneratorInfo | null {
    return null;
  }

  signature(): string {
    return `Teikn v${this.options.version ?? version}`;
  }

  stringifyValues(token: Token): Token {
    const { value, modes } = token;
    // A standalone font-weight token may hold a DTCG keyword CSS cannot read.
    const isWeight = /^font[-_]?weight$/i.test(token.type);
    const convert = (val: TokenValue | CompositeValue): TokenValue | CompositeValue => {
      if (isFirstClassValue(val)) {
        return this.stringifyTokenValue(val as TokenValue);
      }

      return (isWeight ? cssFontWeight(val) : undefined) ?? val;
    };
    const convertedValue = convert(value);

    if (!modes) {
      return convertedValue === value ? token : { ...token, value: convertedValue };
    }

    const convertedModes: ModeValues = Object.fromEntries(
      Object.entries(modes).map(([mode, modeVal]) => [mode, convert(modeVal)]),
    );
    const modesChanged = Object.entries(modes).some(([mode, val]) => convertedModes[mode] !== val);

    if (convertedValue === value && !modesChanged) {
      return token;
    }

    return { ...token, value: convertedValue, modes: modesChanged ? convertedModes : modes };
  }

  stringifyValue(token: Token): Token {
    return this.stringifyValues(token);
  }

  validateOptions(): void {
    const required: RequiredGeneratorOptions = { ext: 'string' };

    const errors: string[] = [];

    for (const key in required) {
      const type = typeof this.options[key as RequiredGeneratorOptionNames];
      const expected = required[key as RequiredGeneratorOptionNames];

      if (type !== expected) {
        errors.push(`Error: received option ${key} of type ${type}; expected ${expected}.`);
      }
    }

    const { filename } = this.options;

    if (typeof filename === 'string' && /[\\/]|(^|\/)\.\.($|\/)/.test(filename)) {
      errors.push(
        `Error: filename "${filename}" must not contain path separators (\`/\`, \`\\\`) or \`..\` segments. ` +
          `Use the \`outDir\` option to control the output directory.`,
      );
    }

    if (errors.length) {
      throw new Error(errors.join(EOL));
    }
  }

  get file(): string {
    const { ext, filename = 'tokens' } = this.options;

    if (filename.endsWith(`.${ext}`)) {
      return filename;
    }

    return `${filename}.${ext}`;
  }

  header(): string | null {
    return null;
  }

  protected commentHeader(style: 'jsdoc' | 'scss' = 'jsdoc'): string {
    const { dateFn } = this.options as GeneratorOptions & { dateFn?: () => string | null };
    const date = dateFn ? dateFn() : null;

    if (style === 'scss') {
      return [
        `///`,
        `/// ${this.signature()}`,
        date ? `/// Generated ${date}` : null,
        `///`,
        `/// This file is generated and should be committed to source control`,
        `///`,
        EOL,
      ]
        .filter(Boolean)
        .join(EOL);
    }

    return [
      `/**`,
      ` * ${this.signature()}`,
      date ? ` * Generated ${date}` : null,
      ` *`,
      ` * This file is generated and should be committed to source control`,
      ` */`,
    ]
      .filter(Boolean)
      .join(EOL);
  }

  protected buildModeMap(
    tokens: Token[],
    formatter: (key: string, val: unknown, mode: string, token: Token) => string,
  ): Map<string, string[]> {
    const { nameTransformer } = this.options as GeneratorOptions & {
      nameTransformer?: (name: string) => string;
    };
    const modeMap = new Map<string, string[]>();

    for (const token of tokens) {
      if (!token.modes) {
        continue;
      }

      const key = nameTransformer?.(token.name) ?? token.name;

      for (const [mode, val] of Object.entries(token.modes)) {
        if (!modeMap.has(mode)) {
          modeMap.set(mode, []);
        }

        modeMap.get(mode)!.push(formatter(key, val, mode, token));
      }
    }

    return modeMap;
  }

  footer(): string | null {
    return null;
  }

  /**
   * Build a map from value object identity → token name.
   * Used by reference-aware generators (CssVars, ScssVars) to emit
   * references instead of inlining values.
   */
  // oxlint-disable-next-line class-methods-use-this
  protected buildReferenceMap(tokens: Token[]): Map<unknown, string> {
    const map = new Map<unknown, string>();

    for (const token of tokens) {
      if (typeof token.value === 'object' && token.value !== null && !map.has(token.value)) {
        map.set(token.value, token.name);
      }
    }

    return map;
  }

  /**
   * Stringify a single token value. Override in subclasses to add
   * reference resolution or other value transforms.
   */
  // oxlint-disable-next-line class-methods-use-this
  protected stringifyTokenValue(value: TokenValue): string {
    return String(value);
  }

  /**
   * Rewrite each linked ref's `link` (a target token's *pre*-plugin emitted
   * name) to the target's *post*-plugin name, using the positional
   * correspondence between the pipeline's input and output tokens.
   *
   * Name-mangling plugins (NameConventionPlugin, StripTypePrefixPlugin) rename
   * tokens, so a `link` captured before the pipeline would otherwise dangle.
   * Resolving it here — after the plugin pipeline, per generator — is robust to
   * any rename and to cross-type links, and works for primitive-valued targets
   * that the identity refMap can't cover. No-op when nothing is linked.
   */
  // oxlint-disable-next-line class-methods-use-this
  protected remapLinks(input: Token[], transformed: Token[]): Token[] {
    if (!transformed.some(t => t.link)) {
      return transformed;
    }

    const rename = new Map<string, string>();

    for (let i = 0; i < input.length; i++) {
      const before = input[i]?.name;
      const after = transformed[i]?.name;

      if (before !== undefined && after !== undefined) {
        rename.set(before, after);
      }
    }

    return transformed.map(token =>
      token.link && rename.has(token.link) ? { ...token, link: rename.get(token.link)! } : token,
    );
  }

  /**
   * Run the plugin pipeline (filter by tokenType/outputType, apply transform)
   * without doing any value stringification. Ref-aware generators call this
   * before building their refMap so the map captures post-plugin names.
   */
  protected applyPluginPipeline(tokens: Token[], plugins: Plugin[]): Token[] {
    const sorted = sortPlugins(plugins);

    const transformed = tokens.map(token =>
      sorted.reduce((acc, plugin) => {
        if (!matches(plugin.tokenType, token.type)) {
          return acc;
        }

        if (!matches(plugin.outputType, this.options.ext)) {
          return acc;
        }

        return applyPlugin(plugin, acc);
      }, token),
    );

    this.#assertUniqueNames(tokens, transformed);

    return transformed;
  }

  // Two tokens that emit the same name silently overwrite each other (or
  // produce invalid output), so fail loudly once plugins have settled names.
  #assertUniqueNames(input: Token[], transformed: Token[]): void {
    const { nameTransformer, groups } = this.options as GeneratorOptions & {
      nameTransformer?: (name: string) => string;
    };
    const seen = new Map<string, string>();

    transformed.forEach((token, i) => {
      // Without `groups`, tokenUsage() is the generator's exact emitted symbol
      // (prefix included); otherwise fall back to the transformed flat name.
      const emitted =
        (!groups && this.tokenUsage(token)) || (nameTransformer?.(token.name) ?? token.name);
      const source = sourceKey(input[i] ?? token);
      const prior = seen.get(emitted);

      if (prior !== undefined) {
        throw new Error(
          `Generator \`${this.constructor.name}\` emits the name \`${emitted}\` for two different tokens: ` +
            `\`${prior}\` and \`${source}\`. Rename one of them so their emitted names differ.`,
        );
      }

      seen.set(emitted, source);
    });

    const types = new Map<string, string>();

    for (const { name, type, problem } of this.typeIdentifiers(transformed)) {
      const prior = types.get(name);
      const reason =
        problem ??
        (prior === undefined ? null : `token type ${JSON.stringify(prior)} already uses`);

      if (reason) {
        throw new Error(
          `${this.constructor.name}: token type ${JSON.stringify(type)} produces the name ` +
            `\`${name}\`, which ${reason}. Rename the type.`,
        );
      }

      types.set(name, type);
    }

    // A group accessor is keyed by short name, which a name-changing plugin can
    // make the same for two tokens of one type.
    for (const { type, entries } of groups ? this.tokenGroups(transformed) : []) {
      const short = new Map<string, string>();

      for (const { shortName, token } of entries) {
        const prior = short.get(shortName);

        if (prior !== undefined) {
          throw new Error(
            `Generator \`${this.constructor.name}\`: tokens \`${prior}\` and \`${token.name}\` are both ` +
              `\`${shortName}\` in the ${JSON.stringify(type)} group accessor. Rename one of them.`,
          );
        }

        short.set(shortName, token.name);
      }
    }
  }

  /**
   * The identifier this generator emits for each token type (a group accessor,
   * a story export), with the `problem` that makes one unusable (`is a reserved
   * word`). Checked before any output; no two types may share an identifier.
   */
  protected typeIdentifiers(
    tokens: Token[],
  ): { name: string; type: string; problem?: string | null }[] {
    return this.options.groups
      ? this.tokenGroups(tokens).map(({ groupName, type }) => ({ name: groupName, type }))
      : [];
  }

  prepareTokens(tokens: Token[], plugins: Plugin[]): Token[] {
    // Plugins run on live instances (as in CssVars/ScssVars) so value
    // transforms reach colors nested in shadows, borders and gradients.
    return this.applyPluginPipeline(flattenLinkedModes(tokens), plugins).map(t =>
      this.stringifyValues(t),
    );
  }

  protected tokenGroups(
    tokens: Token[],
  ): { groupName: string; type: string; entries: { shortName: string; token: Token }[] }[] {
    const map = new Map<string, { shortName: string; token: Token }[]>();

    for (const token of tokens) {
      const existing = map.get(token.type) ?? [];
      map.set(token.type, [
        ...existing,
        { shortName: deriveShortName(token.name, token.type), token },
      ]);
    }

    return [...map.entries()].map(([type, entries]) => ({
      groupName: camelCase(type),
      type,
      entries,
    }));
  }

  tokenUsage(_: Token): string | null {
    return null;
  }

  abstract generateToken(_: Token): any;

  abstract combinator(_: Token[]): string;

  /**
   * @internal Use {@link Teikn.generateToStrings} (or {@link Teikn.transform})
   * instead. Calling `generate` directly is supported for testing but is not
   * part of the stable public API; behavior may change between versions.
   *
   * Resolves references defensively so plugins always see materialized values,
   * regardless of whether the caller pre-resolved.
   * `resolveReferences` is idempotent on already-resolved tokens, so calling
   * this from inside `Teikn.generateToStrings` (which also resolves) is safe.
   */
  generate(tokens: Token[], plugins: Plugin[] = []): string {
    const resolved = resolveReferences(tokens);

    return (
      [this.header(), this.combinator(this.prepareTokens(resolved, plugins)), this.footer()]
        .filter(Boolean)
        .join(EOL)
        .trim() + EOL
    );
  }

  /**
   * The set of filenames this generator will emit. Single-file generators
   * return [this.file]; multi-file generators (e.g. TypeScript meta)
   * override to list every file they produce.
   *
   * Called at Teikn construction time for duplicate-filename detection,
   * so it must not depend on tokens.
   */
  filenames(): string[] {
    return [this.file];
  }

  /**
   * @internal Use {@link Teikn.generateToStrings} instead. Produces the full
   * set of generated files keyed by filename. Default impl emits a single
   * file at {@link file} with the output of {@link generate}. Multi-file
   * generators (TypeScript meta) override.
   */
  generateFiles(tokens: Token[], plugins: Plugin[] = []): Map<string, string> {
    return new Map([[this.file, this.generate(tokens, plugins)]]);
  }
}
