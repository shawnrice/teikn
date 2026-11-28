import type { Token } from '../Token.js';
import { Color } from '../TokenTypes/Color/index.js';
import { flatten } from './color-format.js';
import { Plugin } from './Plugin.js';

export type AlphaMultiplyPluginOptions = { background?: string };

export class AlphaMultiplyPlugin extends Plugin<AlphaMultiplyPluginOptions> {
  tokenType: string = 'color';
  outputType: RegExp = /.*/;

  constructor(options: AlphaMultiplyPluginOptions = {}) {
    super(options);

    const { background } = options;

    if (background !== undefined && !Color.tryParse(background)) {
      throw new Error(
        `AlphaMultiplyPlugin: \`background\` must be a color, got ${JSON.stringify(background)}`,
      );
    }
  }

  override transform(token: Token): Token {
    const { background = '#ffffff' } = this.options;

    const fg = Color.tryParse(token.value);

    if (!fg || fg.alpha >= 1) {
      return token;
    }

    return { ...token, value: flatten(fg, new Color(background)).toString() };
  }
}
