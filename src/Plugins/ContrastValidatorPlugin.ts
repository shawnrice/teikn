import { tokenKey } from '../token-keys.js';
import type { Token } from '../Token.js';
import { Color } from '../TokenTypes/Color/index.js';
import type { AuditIssue } from './Plugin.js';
import { Plugin } from './Plugin.js';
import { auditModes } from './token-modes.js';
import type { ModeFinding } from './token-modes.js';
import { findTokens } from './token-names.js';

export type ContrastValidatorPluginOptions = {
  pairs: { foreground: string; background: string; level?: 'AA' | 'AAA' }[];
  minRatio?: number;
};

const WCAG_THRESHOLDS: Record<'AA' | 'AAA', number> = { AA: 4.5, AAA: 7 };

// Prefer color tokens so `color.primary` wins over `spacing.primary`.
const findColorTokens = (tokens: Token[], name: string): Token[] => {
  const found = findTokens(tokens, name);
  const colors = found.filter(t => t.type === 'color');

  return colors.length > 0 ? colors : found;
};

const isName = (value: unknown): boolean => typeof value === 'string' && value !== '';

const ambiguous = (role: string, name: string, found: Token[]): AuditIssue => ({
  severity: 'warning',
  token: name,
  message: `${role} token "${name}" is ambiguous — matches ${found.map(t => tokenKey(t)).join(', ')}. Use a qualified name.`,
});

export class ContrastValidatorPlugin extends Plugin<ContrastValidatorPluginOptions> {
  tokenType: string = 'color';
  outputType: RegExp = /.*/;

  constructor(options: ContrastValidatorPluginOptions) {
    super(options);

    if (!Array.isArray(options?.pairs)) {
      throw new Error(
        'ContrastValidatorPlugin: `pairs` is required, e.g. ' +
          '{ pairs: [{ foreground: "text", background: "surface" }] }',
      );
    }

    const { pairs, minRatio } = options;

    for (const pair of pairs as unknown[]) {
      const { foreground, background, level } = (pair ?? {}) as Record<string, unknown>;

      if (!isName(foreground) || !isName(background)) {
        throw new Error(
          'ContrastValidatorPlugin: every entry of `pairs` needs a `foreground` and a ' +
            `\`background\` token name, got ${JSON.stringify(pair)}`,
        );
      }

      if (
        level !== undefined &&
        !(typeof level === 'string' && Object.hasOwn(WCAG_THRESHOLDS, level))
      ) {
        throw new Error(
          `ContrastValidatorPlugin: \`level\` must be "AA" or "AAA", got ${JSON.stringify(level)} ` +
            `for the pair "${String(foreground)}" on "${String(background)}"`,
        );
      }
    }

    // A contrast ratio runs from 1:1 to 21:1.
    if (minRatio !== undefined && !(typeof minRatio === 'number' && minRatio >= 1)) {
      throw new Error(
        `ContrastValidatorPlugin: \`minRatio\` must be a number of at least 1, got ${String(minRatio)}`,
      );
    }
  }

  override audit(tokens: Token[]): AuditIssue[] {
    const auditView = ({ view }: { view: Token[] }): ModeFinding[] => {
      const { pairs } = this.options;

      return pairs.flatMap(pair => {
        const fgFound = findColorTokens(view, pair.foreground);
        const bgFound = findColorTokens(view, pair.background);
        const measured = fgFound.length === 1 && bgFound.length === 1;
        const reads = measured ? [fgFound[0]!, bgFound[0]!] : [];

        return judge({ pair, fgFound, bgFound }).map(issue => ({ ...issue, reads }));
      });
    };

    const judge = ({
      pair: { foreground, background, level = 'AA' },
      fgFound,
      bgFound,
    }: {
      pair: ContrastValidatorPluginOptions['pairs'][number];
      fgFound: Token[];
      bgFound: Token[];
    }): AuditIssue[] => {
      const { minRatio } = this.options;
      const [fgToken] = fgFound;
      const [bgToken] = bgFound;

      if (!fgToken) {
        return [
          {
            severity: 'warning' as const,
            token: foreground,
            message: `Foreground token "${foreground}" not found`,
          },
        ];
      }

      if (!bgToken) {
        return [
          {
            severity: 'warning' as const,
            token: background,
            message: `Background token "${background}" not found`,
          },
        ];
      }

      if (fgFound.length > 1) {
        return [ambiguous('Foreground', foreground, fgFound)];
      }

      if (bgFound.length > 1) {
        return [ambiguous('Background', background, bgFound)];
      }

      const fgColor = Color.tryParse(fgToken.value);
      const bgColor = Color.tryParse(bgToken.value);

      if (!fgColor || !bgColor) {
        return [
          {
            severity: 'warning' as const,
            token: foreground,
            message: `Could not compute contrast between "${foreground}" and "${background}" — invalid color value`,
          },
        ];
      }

      // What sits behind a translucent background is unknown, so there is no
      // one color to measure against.
      if (bgColor.alpha < 1) {
        return [
          {
            severity: 'warning' as const,
            token: foreground,
            message: `Could not compute contrast between "${foreground}" and "${background}" — the background is translucent (alpha ${bgColor.alpha})`,
          },
        ];
      }

      // A translucent foreground is seen blended into the background.
      const seen = fgColor.alpha < 1 ? bgColor.mix(fgColor.setAlpha(1), fgColor.alpha) : fgColor;
      const ratio = seen.contrastRatio(bgColor);
      const threshold = minRatio ?? WCAG_THRESHOLDS[level];
      const rounded = Math.round(ratio * 100) / 100;
      const required = minRatio === undefined ? `WCAG ${level} threshold` : 'the required ratio';

      return ratio < threshold
        ? [
            {
              severity: 'warning' as const,
              token: foreground,
              message: `Contrast ratio ${rounded}:1 between "${foreground}" and "${background}" is below ${required} of ${threshold}:1`,
            },
          ]
        : [];
    };

    return auditModes({ tokens, audit: auditView });
  }
}
