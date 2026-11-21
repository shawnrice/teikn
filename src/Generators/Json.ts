import { camelCase } from '../string-utils.js';
import type { Token } from '../Token.js';
import type { GeneratorInfo, GeneratorOptions } from './Generator.js';
import { Generator } from './Generator.js';

const defaultOptions = { ext: 'json', nameTransformer: camelCase };

export type JsonOpts = { nameTransformer?: (name: string) => string } & GeneratorOptions;

export class Json extends Generator<JsonOpts> {
  constructor(options = {}) {
    // An explicit `nameTransformer: undefined` must not replace the default.
    const { nameTransformer = defaultOptions.nameTransformer } = options as JsonOpts;
    const opts = Object.assign({}, defaultOptions, options, { nameTransformer });
    super(opts);
  }

  override describe(): GeneratorInfo {
    return {
      format: 'JSON',
      usage: `// Import as a module (Node ESM requires the import attribute)\nimport tokens from './${this.file}' with { type: 'json' };\n\n// Or fetch at runtime\nfetch('./${this.file}').then(r => r.json())`,
    };
  }

  generateToken(token: Token): Record<string, Omit<Token, 'name' | 'link'>> {
    const { nameTransformer } = this.options;
    // `link` is an output directive for reference-aware formats (CSS/SCSS/DTCG
    // aliases), not authored data. JSON is a flat value file, so drop it and
    // keep the resolved concrete `value`.
    const { name, link, ...values } = token;
    const key = nameTransformer!(name);

    return { [key]: values };
  }

  combinator(tokens: Token[]): string {
    // `fromEntries` defines own properties, so a token named `__proto__` is
    // kept instead of being swallowed by the prototype setter.
    const combined = Object.fromEntries(
      tokens.flatMap(token => Object.entries(this.generateToken(token))),
    );

    return JSON.stringify(combined, null, 2);
  }
}
