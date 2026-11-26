import { EOL } from 'node:os';

import { camelCase, deriveShortName } from '../string-utils.js';
import type { Token } from '../Token.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator } from './Generator.js';
import {
  assertBaseFilename,
  jsDocLines,
  objectKey,
  propertyAccess,
  unusableExportName,
} from './js-emit.js';
import { maybeQuote } from './value-serializers.js';

export type JavaScriptModule = 'esm' | 'cjs';

export type JavaScriptOpts = {
  dateFn?: () => string | null;
  nameTransformer?: (name: string) => string;
  /**
   * Module system for the emitted runtime.
   *
   * - `"esm"` (default) → `export const tokens = {...}` with `.mjs` extension
   * - `"cjs"` → `module.exports = { tokens, ... }` with `.cjs` extension
   */
  module?: JavaScriptModule;
} & GeneratorOptions;

const defaultExt = (module: JavaScriptModule): string => (module === 'cjs' ? 'cjs' : 'mjs');

/**
 * Emit tokens as a JavaScript module. Defaults to ESM (`.mjs`); pass
 * `module: "cjs"` for CommonJS (`.cjs`).
 */
export class JavaScript extends Generator<JavaScriptOpts> {
  constructor(options: Partial<JavaScriptOpts> = {}) {
    const moduleKind = options.module ?? 'esm';

    if (moduleKind !== 'esm' && moduleKind !== 'cjs') {
      throw new Error(
        `JavaScript: invalid \`module\` value ${JSON.stringify(moduleKind)}. ` +
          `Expected "esm" or "cjs".`,
      );
    }

    assertBaseFilename({ generator: 'JavaScript', filename: options.filename });

    super({
      module: moduleKind,
      ext: defaultExt(moduleKind),
      ...options,
      // After the spread: an explicit `nameTransformer: undefined` must not replace the default.
      nameTransformer: options.nameTransformer ?? camelCase,
    });
  }

  override describe(): GeneratorInfo {
    const { module: moduleKind } = this.options;
    const isCjs = moduleKind === 'cjs';
    const importStmt = isCjs
      ? `const { tokens } = require('./${this.file}');`
      : `import { tokens } from './${this.file}';`;
    const base = `${importStmt}\n\ntokens.tokenName`;
    const groupImport = isCjs
      ? `const { color } = require('./${this.file}');`
      : `import { color } from './${this.file}';`;
    const groupUsage = this.options.groups
      ? `\n\n// Or use typed group accessors\n${groupImport}\ncolor('primary')`
      : '';

    return { format: isCjs ? 'CommonJS' : 'ES Module', usage: base + groupUsage };
  }

  override tokenUsage(token: Token): string | null {
    const { nameTransformer, groups } = this.options;

    if (groups) {
      const shortName = deriveShortName(token.name, token.type);
      const groupName = camelCase(token.type);

      return `${groupName}('${shortName}')`;
    }

    return `tokens${propertyAccess(nameTransformer!(token.name))}`;
  }

  override header(): string {
    return this.commentHeader();
  }

  generateToken(token: Token): string {
    const { nameTransformer } = this.options;
    const key = objectKey(nameTransformer!(token.name));
    const deprecationTag = token.deprecated
      ? `   *  @deprecated${token.replacement ? ` use \`${nameTransformer!(token.replacement)}\` instead` : ''}`
      : null;

    return [
      `  /**`,
      ...(token.usage ? jsDocLines(token.usage) : []),
      ...jsDocLines(`Type: ${token.type}`),
      deprecationTag,
      `   */`,
      `  ${key}: ${maybeQuote(token.value)},`,
    ]
      .filter(Boolean)
      .join(EOL);
  }

  protected override typeIdentifiers(
    tokens: Token[],
  ): { name: string; type: string; problem?: string | null }[] {
    return super
      .typeIdentifiers(tokens)
      .map(({ name, type }) => ({ name, type, problem: unusableExportName(name) }));
  }

  combinator(tokens: Token[]): string {
    const { nameTransformer, groups, module: moduleKind } = this.options;
    const isCjs = moduleKind === 'cjs';
    const decl = isCjs ? 'const' : 'export const';

    const values = tokens.map(t => this.generateToken(t));
    const parts = [`${decl} tokens = {`, values.join(EOL), '};'];

    const exportNames = ['tokens'];

    if (groups) {
      const groupBlocks = this.tokenGroups(tokens).map(({ groupName, entries }) => {
        exportNames.push(groupName);
        const mapEntries = entries
          .map(
            ({ shortName, token }) =>
              `  ${objectKey(shortName)}: tokens${propertyAccess(nameTransformer!(token.name))},`,
          )
          .join(EOL);

        return [
          `const _${groupName} = {`,
          mapEntries,
          `};`,
          `${decl} ${groupName} = (name) => {`,
          // `hasOwnProperty.call` (not `name in`) so inherited keys like
          // "toString"/"constructor" don't sneak past the guard. Spelled out
          // rather than `Object.hasOwn` (ES2022) because this runs in the
          // consumer's environment, which may predate it. Braces match the
          // project's control-flow style and keep the output lint-clean.
          `  if (!Object.prototype.hasOwnProperty.call(_${groupName}, name)) {`,
          `    throw new Error(\`Unknown ${groupName} token: \${name}\`);`,
          `  }`,
          `  return _${groupName}[name];`,
          `};`,
        ].join(EOL);
      });
      parts.push('', ...groupBlocks);
    }

    const modeMap = this.buildModeMap(
      tokens,
      (key, val) => `    ${objectKey(key)}: ${maybeQuote(val)},`,
    );

    if (modeMap.size > 0) {
      const modeEntries = [...modeMap.entries()].map(([mode, entries]) =>
        [`  ${objectKey(mode)}: {`, ...entries, `  },`].join(EOL),
      );
      parts.push('', `${decl} modes = {`, ...modeEntries, `};`);
      exportNames.push('modes');
    }

    if (isCjs) {
      const exportsStr = exportNames.map(n => `${n}: ${n}`).join(', ');
      parts.push('', `module.exports = { ${exportsStr}, default: tokens };`);
    } else {
      parts.push('', `export default tokens;`);
    }

    return parts.join(EOL);
  }
}
