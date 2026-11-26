import type { Token } from '../Token.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import type { AuditIssue } from './Plugin.js';
import { Plugin } from './Plugin.js';
import { auditModes } from './token-modes.js';
import type { ModeFinding } from './token-modes.js';

export type MinFontSizePluginOptions = { minPx?: number; basePx?: number };

const toPx = (value: unknown, basePx: number): number | null => {
  if (typeof value === 'number') {
    return value;
  }

  const dimension = Dimension.tryParse(value);

  // A unit with no fixed size (e.g. `vw`) has no px value.
  return dimension?.isConvertibleTo('px') ? dimension.toPx(basePx).value : null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export class MinFontSizePlugin extends Plugin<MinFontSizePluginOptions> {
  tokenType: RegExp = /font[-_]?size/i;
  outputType: RegExp = /.*/;

  constructor(options: MinFontSizePluginOptions = {}) {
    super(options);

    const { minPx, basePx } = options;

    if (minPx !== undefined && !(isFiniteNumber(minPx) && minPx >= 0)) {
      throw new Error(
        `MinFontSizePlugin: \`minPx\` must be a non-negative number, got ${String(minPx)}`,
      );
    }

    if (basePx !== undefined && !(isFiniteNumber(basePx) && basePx > 0)) {
      throw new Error(
        `MinFontSizePlugin: \`basePx\` must be a positive number, got ${String(basePx)}`,
      );
    }
  }

  override audit(tokens: Token[]): AuditIssue[] {
    const auditView = ({ view }: { view: Token[] }): ModeFinding[] => {
      const { minPx = 12, basePx = 16 } = this.options;

      return view
        .filter(t => this.tokenType.test(t.type))
        .flatMap(t => {
          const px = toPx(t.value, basePx);

          if (px === null) {
            return [];
          }

          if (px < minPx) {
            return [
              {
                severity: 'warning' as const,
                token: t.name,
                reads: [t],
                message: `Font size ${t.value} (${round2(px)}px) is below minimum of ${minPx}px`,
              },
            ];
          }

          return [];
        });
    };

    return auditModes({ tokens, audit: auditView });
  }
}
