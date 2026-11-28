import { camelCase, kebabCase } from '../string-utils.js';
import type { ModeValues, Token } from '../Token.js';
import { Plugin } from './Plugin.js';

type NameConvention = 'camelCase' | 'kebab-case' | 'snake_case' | 'PascalCase' | 'SCREAMING_SNAKE';

export type NameConventionPluginOptions = { convention: NameConvention };

// Split a name into word segments, handling camel, kebab, snake, and mixed
const toWords = (str: string): string[] =>
  str
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1_$2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(w => w.toLowerCase());

const upperFirst = (str: string): string => str.slice(0, 1).toUpperCase() + str.slice(1);

const converters: Record<NameConvention, (name: string) => string> = {
  camelCase: s => camelCase(s),
  'kebab-case': s => kebabCase(s),
  snake_case: s => toWords(s).join('_'),
  PascalCase: s =>
    toWords(s)
      .map(w => upperFirst(w))
      .join(''),
  SCREAMING_SNAKE: s =>
    toWords(s)
      .map(w => w.toUpperCase())
      .join('_'),
};

export class NameConventionPlugin extends Plugin<NameConventionPluginOptions> {
  tokenType: RegExp = /.*/;
  outputType: RegExp = /.*/;

  override readonly runAfter: string[] = ['PrefixTypePlugin', 'StripTypePrefixPlugin'];

  constructor(options: NameConventionPluginOptions) {
    super(options);

    const convention = options?.convention;

    if (typeof convention !== 'string' || !Object.hasOwn(converters, convention)) {
      throw new Error(
        `NameConventionPlugin: \`convention\` must be one of ${Object.keys(converters).join(', ')}, ` +
          `got ${JSON.stringify(convention)}`,
      );
    }
  }

  override transform(token: Token): Token {
    const { convention } = this.options;
    const convert = converters[convention];

    // `link` (a linked ref's target name) is remapped centrally by the
    // ref-aware generators after the plugin pipeline, so it is left untouched
    // here.
    const result: Token = { ...token, name: convert(token.name) };

    if (token.modes) {
      const convertedModes: ModeValues = {};

      for (const [key, value] of Object.entries(token.modes)) {
        const converted = convert(key);
        const clash = Object.keys(token.modes).find(k => k !== key && convert(k) === converted);

        if (clash !== undefined && Object.hasOwn(convertedModes, converted)) {
          throw new Error(
            `Token "${token.name}": modes "${clash}" and "${key}" both become "${converted}" under ${convention}`,
          );
        }

        convertedModes[converted] = value;
      }

      result.modes = convertedModes;
    }

    return result;
  }
}
