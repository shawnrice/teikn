import { EOL } from 'node:os';

import { kebabCase } from '../string-utils.js';
import type { Token, TokenValue } from '../Token.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator } from './Generator.js';
import type { PrefixOptions } from './prefix-utils.js';
import { composeSymbol } from './prefix-utils.js';
import { assertCssValue, cssValue, stringifyWithRefs } from './value-serializers.js';

const defaultOptions = { ext: 'css', nameTransformer: kebabCase };

export type ModeSelector = string | { atRule: string; selector?: string };

/**
 * Wrap the emitted custom properties in a named CSS cascade layer.
 *
 * A bare string is the layer name; the object form additionally controls
 * whether a leading `@layer <name>;` statement is emitted before the block so
 * the layer's position in the cascade is established even if the sheet is
 * imported after other layered CSS.
 */
export type LayerOption = string | { name: string; statement?: boolean };

export type CssVarsOpts = {
  nameTransformer?: (name: string) => string;
  dateFn?: () => string | null;
  useMediaQuery?: boolean;
  modeSelectors?: Record<string, ModeSelector>;
  layer?: LayerOption;
} & GeneratorOptions &
  PrefixOptions;

const parseLayer = (
  layer: LayerOption | undefined,
): { name: string; statement: boolean } | null => {
  if (layer == null) {
    return null;
  }

  if (typeof layer === 'string') {
    return { name: layer, statement: false };
  }

  return { name: layer.name, statement: layer.statement ?? false };
};

// Escape for use inside a double-quoted CSS string.
const cssString = (val: string): string => val.replace(/["\\]/g, '\\$&').replace(/\r?\n/g, '\\a ');

const parseModeSelector = (
  raw: ModeSelector | undefined,
  mode: string,
): { atRule: string | null; selector: string } => {
  if (raw == null) {
    return { atRule: null, selector: `[data-theme="${cssString(mode)}"]` };
  }

  if (typeof raw === 'object') {
    return { atRule: raw.atRule, selector: raw.selector ?? ':root' };
  }

  if (raw.startsWith('@')) {
    return { atRule: raw, selector: ':root' };
  }

  return { atRule: null, selector: raw };
};

// Whether a token has a value of its own in a mode.
const sets = ({ token, mode }: { token: Token; mode: string }): boolean =>
  token.modes !== undefined && Object.hasOwn(token.modes, mode);

export class CssVars extends Generator<CssVarsOpts> {
  #refMap: Map<unknown, string> = new Map();

  // Emitted (post-plugin) mode key → authored mode key.
  #modeOrigin: Map<string, string> = new Map();

  constructor(options = {}) {
    // An explicit `nameTransformer: undefined` must not replace the default.
    const { nameTransformer = defaultOptions.nameTransformer } = options as CssVarsOpts;
    const opts = Object.assign({}, defaultOptions, options, { nameTransformer });
    super(opts);

    const { prefix, separator = '-' } = this.options;

    if ([prefix].flat().some(Boolean) && !/^[\w\u0080-\u{10ffff}-]*$/u.test(separator)) {
      throw new Error(
        `CssVars: separator ${JSON.stringify(separator)} cannot be written in a custom property name. ` +
          'Use letters, digits, `-` or `_`.',
      );
    }

    if (this.options.groups) {
      throw new Error(
        'CssVars does not support the `groups` option — CSS has no function syntax. Use Scss or ScssVars for grouped accessors.',
      );
    }
  }

  #ref(value: unknown): string | null {
    const name = this.#refMap.get(value);

    if (!name) {
      return null;
    }

    return `var(--${this.#emit(name)})`;
  }

  #emit(name: string): string {
    const { nameTransformer } = this.options;

    return composeSymbol(name, nameTransformer!, this.options);
  }

  protected override stringifyTokenValue(value: TokenValue): string {
    return stringifyWithRefs(value, v => this.#ref(v));
  }

  override prepareTokens(...args: Parameters<Generator['prepareTokens']>): Token[] {
    // Run plugins first so the refMap captures any name changes (e.g., from
    // NameConventionPlugin). Otherwise references inside composed values
    // (Transition, BoxShadow) point at the pre-rename names.
    const transformed = this.remapLinks(args[0], this.applyPluginPipeline(args[0], args[1]));
    this.#refMap = this.buildReferenceMap(transformed);
    this.#modeOrigin = new Map(
      transformed.flatMap((token, i) => {
        const before = Object.keys(args[0][i]?.modes ?? {});
        const after = Object.keys(token.modes ?? {});

        return before.length === after.length
          ? after.map((key, j): [string, string] => [key, before[j]!])
          : [];
      }),
    );

    return transformed.map(t => this.stringifyValues(t));
  }

  override describe(): GeneratorInfo {
    return {
      format: 'CSS Custom Properties',
      usage: `<link rel="stylesheet" href="./${this.file}">\n\n/* Then use variables anywhere in your CSS */\nvar(--token-name)`,
    };
  }

  override tokenUsage(token: Token): string | null {
    return `var(--${this.#emit(token.name)})`;
  }

  override header(): string {
    return this.commentHeader();
  }

  generateToken(token: Token): string {
    assertCssValue(token);
    const { usage, value, link } = token;
    const key = `--${this.#emit(token.name)}`;
    // A linked ref (`ref(name, { link: true })`) emits a live `var(--target)`
    // alias so a runtime override of the target flows through, instead of the
    // baked-in resolved value.
    const rhs = link ? `var(--${this.#emit(link)})` : cssValue(value);

    return [usage && `  /* ${usage.replace(/\*\//g, '* /')} */`, `  ${key}: ${rhs};`]
      .filter(Boolean)
      .join(EOL);
  }

  combinator(tokens: Token[]): string {
    const rootVars = tokens.map(token => this.generateToken(token));

    const modeMap = this.buildModeMap(tokens, (_key, val, _mode, token) => {
      return `  --${this.#emit(token.name)}: ${cssValue(val)};`;
    });

    // A property holding `var(--target)` is resolved where it is declared and
    // inherited as the result, so an alias declared only at the root keeps the
    // root's value under a mode applied lower in the tree. Each mode that
    // changes what an alias points at declares the alias again.
    const byName = new Map(tokens.map(token => [token.name, token]));
    const follows = ({
      token,
      mode,
      seen,
    }: {
      token: Token;
      mode: string;
      seen: Set<Token>;
    }): boolean => {
      const target = token.link === undefined ? undefined : byName.get(token.link);

      if (target === undefined || seen.has(target)) {
        return false;
      }

      return (
        sets({ token: target, mode }) ||
        follows({ token: target, mode, seen: new Set([...seen, target]) })
      );
    };

    for (const [mode, vars] of modeMap) {
      const aliases = tokens
        .filter(token => token.link !== undefined && !sets({ token, mode }))
        .filter(token => follows({ token, mode, seen: new Set([token]) }))
        .map(token => `  --${this.#emit(token.name)}: var(--${this.#emit(token.link!)});`);

      vars.push(...aliases);
    }

    const blocks = [`:root {`, rootVars.join(EOL), `}`];

    for (const [mode, vars] of modeMap) {
      const { useMediaQuery, modeSelectors } = this.options;
      // Plugins (NameConventionPlugin) may rename mode keys; `modeSelectors` is
      // keyed by the authored name, so fall back to it.
      const own = (key: string): ModeSelector | undefined =>
        modeSelectors && Object.hasOwn(modeSelectors, key) ? modeSelectors[key] : undefined;
      const raw = own(mode) ?? own(this.#modeOrigin.get(mode) ?? mode);
      const { atRule, selector } = parseModeSelector(raw, mode);

      if (atRule) {
        const indented = vars.map(v => `  ${v}`);
        blocks.push('', `${atRule} {`, `  ${selector} {`, indented.join(EOL), `  }`, `}`);
      } else {
        blocks.push('', `${selector} {`, vars.join(EOL), `}`);
      }

      if (useMediaQuery && mode === 'dark' && !atRule) {
        const indented = vars.map(v => `  ${v}`);
        blocks.push(
          '',
          `@media (prefers-color-scheme: dark) {`,
          `  :root {`,
          indented.join(EOL),
          `  }`,
          `}`,
        );
      }
    }

    const body = blocks.join(EOL);

    const layer = parseLayer(this.options.layer);

    if (!layer) {
      return body;
    }

    // Wrap the whole sheet — base `:root` plus every mode/theme block, including
    // `@media` at-rules, which simply nest one level deeper inside the layer.
    const indented = body
      .split(EOL)
      .map(line => (line.length > 0 ? `  ${line}` : line))
      .join(EOL);
    const block = `@layer ${layer.name} {${EOL}${indented}${EOL}}`;

    // An optional leading statement fixes the layer's cascade position up front,
    // independent of where this sheet lands in the consumer's import order.
    return layer.statement ? `@layer ${layer.name};${EOL}${EOL}${block}` : block;
  }
}
