import { EOL } from 'node:os';

import { camelCase, deriveShortName } from '../string-utils.js';
import type { Token } from '../Token.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator } from './Generator.js';
import type { JavaScriptModule } from './JavaScript.js';
import { assertBaseFilename, jsDocLines, unusableExportName } from './js-emit.js';
import { quoteKey, quoteString } from './value-serializers.js';

/**
 * Produce a TypeScript type annotation for a token value. Narrow by
 * default (literal types like `"#0066cc"`, `16`, `true`); widened to
 * the primitive type family (`string`, `number`, `boolean`) when
 * `loose` is true.
 */
const annotate = (value: unknown, loose: boolean): string => {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    const items = value.map(v => annotate(v, loose));

    if (!loose) {
      return `readonly [${items.join(', ')}]`;
    }

    const union = [...new Set(items)];

    const element = union.join(' | ') || 'never';

    return `readonly ${/^\w+$/.test(element) ? element : `(${element})`}[]`;
  }

  if (typeof value === 'object') {
    const fields = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `readonly ${quoteKey(k)}: ${annotate(v, loose)}`)
      .join('; ');

    return `{ ${fields} }`;
  }

  if (loose) {
    return typeof value;
  }

  if (typeof value === 'string') {
    return quoteString(value);
  }

  // `NaN` and `Infinity` are values, not types.
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return 'number';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return typeof value;
};

// The runtime module holds an object as its JSON (`maybeQuote`), so type that:
// a nested first-class value is its printed string, an array a tuple.
const toTypeAnnotation = (value: unknown, loose: boolean): string => {
  if (typeof value !== 'object' || value === null) {
    return annotate(value, loose);
  }

  // oxlint-disable-next-line unicorn/prefer-structured-clone -- `toJSON` must run, as it does at runtime
  return annotate(JSON.parse(JSON.stringify(value)), loose);
};

const defaultOptions = { ext: 'd.mts', nameTransformer: camelCase };

export type TypeScriptDeclarationsOpts = {
  dateFn?: () => string | null;
  nameTransformer?: (name: string) => string;
  /**
   * When true, emit widened types (`string`, `number`, `boolean`) instead
   * of literal types. Default: `false`.
   *
   * Narrow literal types enable exhaustive unions like
   * `type TokenColor = typeof tokens[keyof typeof tokens]`.
   */
  loose?: boolean;
  /**
   * Pair the declarations file with a runtime module format, as `JavaScript`
   * does: `"esm"` emits `.d.mts` for the `.mjs` runtime and `"cjs"` emits
   * `.d.cts` for `.cjs`, the pairing Node's strict ESM/CJS resolvers
   * (`moduleResolution: "node16" | "bundler"`) require. Default: `"esm"`.
   */
  module?: JavaScriptModule;
} & GeneratorOptions;

/**
 * Emit TypeScript ambient declarations (`.d.mts` / `.d.cts`) for tokens. Pair with
 * `JavaScript` for runtime output, or use the `TypeScript` meta
 * generator to produce both at once from a single construction.
 */
export class TypeScriptDeclarations extends Generator<TypeScriptDeclarationsOpts> {
  constructor(options: Partial<TypeScriptDeclarationsOpts> = {}) {
    const moduleKind = options.module ?? 'esm';

    if (moduleKind !== 'esm' && moduleKind !== 'cjs') {
      throw new Error(
        `TypeScriptDeclarations: invalid \`module\` value ${JSON.stringify(moduleKind)}. ` +
          `Expected "esm" or "cjs".`,
      );
    }

    // The extension follows `module`; reject rather than silently ignore.
    if (options.ext !== undefined) {
      throw new Error(
        'TypeScriptDeclarations does not accept an `ext` option. ' +
          'Use `module` to choose `.d.mts` (esm) or `.d.cts` (cjs).',
      );
    }

    assertBaseFilename({ generator: 'TypeScriptDeclarations', filename: options.filename });

    const ext = { cjs: 'd.cts', esm: 'd.mts' }[options.module ?? 'esm'];
    // An explicit `nameTransformer: undefined` must not replace the default.
    const { nameTransformer = defaultOptions.nameTransformer } = options;
    super({ ...defaultOptions, ...options, nameTransformer, ext });
  }

  override describe(): GeneratorInfo {
    const jsExt = { cjs: 'cjs', esm: 'mjs' }[this.options.module ?? 'esm'];
    const path = `./${this.options.filename ?? 'tokens'}.${jsExt}`;
    const groupUsage = this.options.groups
      ? `\n\n// Or use typed group accessors\nimport { color } from '${path}';\ncolor('primary') // compile-time checked`
      : '';

    return {
      format: 'TypeScript Declarations',
      usage: `import { tokens } from '${path}';\n\n// Pair with JavaScript runtime output, or use the TypeScript meta generator${groupUsage}`,
    };
  }

  override tokenUsage(token: Token): string | null {
    const { nameTransformer, groups } = this.options;

    if (groups) {
      const shortName = deriveShortName(token.name, token.type);
      const groupName = camelCase(token.type);

      return `${groupName}('${shortName}')`;
    }

    return `tokens.${nameTransformer!(token.name)}`;
  }

  override header(): string {
    return [this.commentHeader(), EOL, `/**`, ` * Design tokens`, ` */`].join(EOL);
  }

  generateToken(token: Token): string {
    const { nameTransformer, loose } = this.options;
    const key = quoteKey(nameTransformer!(token.name));
    const typeAnnotation = toTypeAnnotation(token.value, loose || false);
    const deprecationTag = token.deprecated
      ? `   *  @deprecated${token.replacement ? ` use \`${nameTransformer!(token.replacement)}\` instead` : ''}`
      : null;

    return [
      `  /**`,
      ...(token.usage ? jsDocLines(token.usage) : []),
      ...jsDocLines(`Type: ${token.type}`),
      deprecationTag,
      `   */`,
      `  readonly ${key}: ${typeAnnotation};`,
    ]
      .filter(Boolean)
      .join(EOL);
  }

  // `TokenNames` is keyed by type whether or not `groups` is on.
  protected override typeIdentifiers(
    tokens: Token[],
  ): { name: string; type: string; problem?: string | null }[] {
    const accessor = this.options.groups ? unusableExportName : () => null;

    return this.tokenGroups(tokens).map(({ groupName: name, type }) => ({
      name,
      type,
      problem:
        name === 'all'
          ? 'is the `TokenNames.All` key, reserved for the union of every group'
          : accessor(name),
    }));
  }

  combinator(tokens: Token[]): string {
    const values = tokens.map(t => this.generateToken(t));
    const parts = ['export declare const tokens: {', values.join(EOL), '};'];

    const groups = this.tokenGroups(tokens);

    if (groups.length > 0) {
      const { nameTransformer } = this.options;
      const fields = groups.map(({ groupName, entries }) => {
        const names = entries
          .map(({ token }) => quoteString(nameTransformer!(token.name)))
          .join(' | ');
        const typeName = groupName.charAt(0).toUpperCase() + groupName.slice(1);

        return `  ${quoteKey(typeName)}: ${names};`;
      });
      const allUnion = groups
        .map(
          ({ groupName }) =>
            `TokenNames[${quoteString(groupName.charAt(0).toUpperCase() + groupName.slice(1))}]`,
        )
        .join(' | ');
      fields.push(`  All: ${allUnion};`);
      parts.push('', `export type TokenNames = {`, ...fields, `};`);
    }

    if (this.options.groups) {
      const groupDecls = groups.map(({ groupName, entries }) => {
        const union = entries.map(({ shortName }) => quoteString(shortName)).join(' | ');
        // The accessor does a runtime lookup, so the return can't be narrowed
        // to a specific value per name — widen to the primitive type(s)
        // (`string`, `number`, or a union for a mixed group) rather than emit a
        // large, non-narrowing literal union. Precise literals stay available
        // on the `tokens` object for static access. `toTypeAnnotation(_, true)`
        // forces the widened form regardless of the generator's `loose` option.
        const returnType = [
          ...new Set(entries.map(({ token }) => toTypeAnnotation(token.value, true))),
        ].join(' | ');

        return `export declare const ${groupName}: (name: ${union}) => ${returnType};`;
      });
      parts.push('', ...groupDecls);
    }

    // Mode overrides are partial, so every key is optional; the value types are
    // the mode's own (not the base token's).
    const modeMap = this.buildModeMap(
      tokens,
      (key, val) =>
        `    readonly ${quoteKey(key)}?: ${toTypeAnnotation(val, this.options.loose || false)};`,
    );

    if (modeMap.size > 0) {
      const modeEntries = [...modeMap.entries()].flatMap(([mode, entries]) => [
        `  readonly ${quoteKey(mode)}: {`,
        ...entries,
        `  };`,
      ]);
      parts.push('', `export declare const modes: {`, ...modeEntries, `};`);
    }

    return parts.join(EOL);
  }

  override footer(): string {
    return `export default tokens;`;
  }
}
