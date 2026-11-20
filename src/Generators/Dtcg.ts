import { serializeDtcg } from '../dtcg/index.js';
import type { TokenWithExtensions } from '../dtcg/meta.js';
import { teiknExtension } from '../dtcg/meta.js';
import type { Plugin } from '../Plugins/index.js';
import { sortPlugins } from '../Plugins/Plugin.js';
import { authoredNameKey } from '../token-keys.js';
import type { WithAuthoredName } from '../token-keys.js';
import type { Token } from '../Token.js';
import { matches } from '../utils.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator, applyPlugin } from './Generator.js';

const defaultOptions = { ext: 'tokens.json' };

// A token is emitted under its final name alone, with no group. When that is
// not the group and name it was authored with, they are recorded under
// `$extensions` so `parseDtcg` gives the token back.
const withIdentity = (
  source: WithAuthoredName,
  emitted: TokenWithExtensions,
): TokenWithExtensions => {
  const name = source[authoredNameKey] ?? source.name;

  if (!source.group && name === emitted.name) {
    return emitted;
  }

  const previous = emitted.extensions?.[teiknExtension];
  const own = previous !== null && typeof previous === 'object' ? previous : {};
  const identity = { ...own, ...(source.group ? { group: source.group } : {}), name };

  return { ...emitted, extensions: { ...emitted.extensions, [teiknExtension]: identity } };
};

export type DtcgOpts = {
  /** Use hierarchical grouping based on token names. Default: true */
  hierarchical?: boolean;
  /** Separator for reconstructing groups. Default: '.' */
  separator?: string;
} & GeneratorOptions;

export class Dtcg extends Generator<DtcgOpts> {
  constructor(options = {}) {
    super(Object.assign({}, defaultOptions, options));
  }

  override describe(): GeneratorInfo {
    return {
      format: 'DTCG',
      usage: `// W3C Design Token Community Group format\n// Import into Style Dictionary, Tokens Studio, or other DTCG-compatible tools`,
    };
  }

  override tokenUsage(_: Token): string | null {
    return null;
  }

  // DTCG skips stringifyValues() because it needs raw first-class values
  // (e.g., Dimension serializes as { value: 1, unit: "rem" }, not "1rem").
  // But it still uses sortPlugins + applyPlugin for correct ordering and mode handling.
  override prepareTokens(tokens: Token[], plugins: Plugin[]): Token[] {
    const sorted = sortPlugins(plugins);

    const transformed = tokens.map(token =>
      withIdentity(
        token,
        sorted.reduce((acc, plugin) => {
          if (!matches(plugin.tokenType, token.type)) {
            return acc;
          }

          if (!matches(plugin.outputType, this.options.ext)) {
            return acc;
          }

          return applyPlugin(plugin, acc);
        }, token),
      ),
    );

    // Rewrite linked-ref targets to their post-plugin names before serialize()
    // turns them into `{alias}` paths.
    return this.remapLinks(tokens, transformed);
  }

  generateToken(_: Token): string {
    return '';
  }

  combinator(tokens: Token[]): string {
    // Names reaching a generator are already type-prefixed (`color-primary`),
    // so the group must not be prepended to the path a second time.
    const named = tokens.map(({ group: _, ...token }) => token);
    const doc = serializeDtcg(named, {
      hierarchical: this.options.hierarchical ?? true,
      separator: this.options.separator ?? '.',
    });

    return JSON.stringify(doc, null, 2);
  }
}
