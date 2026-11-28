import type { Token } from '../Token.js';
import { Dimension } from '../TokenTypes/Dimension.js';
import type { AuditIssue } from './Plugin.js';
import { Plugin } from './Plugin.js';
import { auditModes } from './token-modes.js';
import type { ModeFinding } from './token-modes.js';

export type TouchTargetPluginOptions = { minPx?: number; basePx?: number; types?: string[] };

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

const DEFAULT_TYPES = ['size', 'touch-target'];

export class TouchTargetPlugin extends Plugin<TouchTargetPluginOptions> {
  tokenType: RegExp = /.*/;
  outputType: RegExp = /.*/;

  constructor(options: TouchTargetPluginOptions = {}) {
    super(options);

    const { minPx, basePx, types } = options;

    if (minPx !== undefined && !(isFiniteNumber(minPx) && minPx >= 0)) {
      throw new Error(
        `TouchTargetPlugin: \`minPx\` must be a non-negative number, got ${String(minPx)}`,
      );
    }

    if (basePx !== undefined && !(isFiniteNumber(basePx) && basePx > 0)) {
      throw new Error(
        `TouchTargetPlugin: \`basePx\` must be a positive number, got ${String(basePx)}`,
      );
    }

    if (types !== undefined && !(Array.isArray(types) && types.every(t => typeof t === 'string'))) {
      throw new Error(
        `TouchTargetPlugin: \`types\` must be an array of token types, got ${JSON.stringify(types)}`,
      );
    }
  }

  override audit(tokens: Token[]): AuditIssue[] {
    const auditView = ({ view }: { view: Token[] }): ModeFinding[] => {
      const { minPx = 44, basePx = 16, types = DEFAULT_TYPES } = this.options;
      const typeSet = new Set(types);

      return view
        .filter(t => typeSet.has(t.type))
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
                message: `Touch target size ${t.value} (${round2(px)}px) is below minimum of ${minPx}px`,
              },
            ];
          }

          return [];
        });
    };

    return auditModes({ tokens, audit: auditView });
  }
}
