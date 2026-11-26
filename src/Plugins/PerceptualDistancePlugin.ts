import { tokenKey } from '../token-keys.js';
import type { Token } from '../Token.js';
import { extendedSRGBToXYZ, XYZToExtendedSRGB } from '../TokenTypes/Color/conversions.js';
import { Color } from '../TokenTypes/Color/index.js';
import type { AuditIssue } from './Plugin.js';
import { Plugin } from './Plugin.js';
import { auditModes } from './token-modes.js';
import type { ModeFinding } from './token-modes.js';
import { findTokens } from './token-names.js';

/**
 * "These two colors are too similar" is a judgment, and judgment needs intent:
 * it presumes the two colors are *meant* to be told apart. Ramps (adjacent steps
 * are supposed to be close), aliases (ΔE 0 by design), and unrelated families are
 * not mutually-distinguishable peers, and there is no reliable way to infer which
 * tokens are peers from their names or structure without baking one house style
 * into a general tool.
 *
 * So this plugin takes the intent as input — the same model as
 * `ContrastValidatorPlugin`, which never guesses foreground vs. background but is
 * handed the pairs. Declare the peer `sets` that must be mutually distinguishable
 * and it measures within each. Measurement itself is always fair game, so a
 * non-gating `report` mode is available too. Nothing is compared by default.
 */
export type PerceptualDistancePluginOptions = {
  /** Minimum acceptable ΔE00 between two tokens in a peer set. Default: 5.0 */
  minDeltaE?: number;
  /**
   * Peer sets: each inner array lists token names that must be mutually
   * distinguishable. The plugin measures every pair *within* each set and warns
   * when ΔE00 falls below `minDeltaE`. Tokens not in any set are ignored.
   */
  sets?: string[][];
  /**
   * Opt in to comparing *every* pair of color tokens and gating below
   * `minDeltaE`. This asserts that all color tokens are mutually-distinguishable
   * peers — usually false once ramps and aliases exist — so it is off by default
   * and must be requested explicitly.
   */
  all?: boolean;
  /**
   * Report mode: emit the pairwise ΔE00 as non-gating `info` findings
   * (worst/most-similar first) with no pass/fail. Measures within `sets`
   * when provided, otherwise across all color pairs. Takes precedence over
   * gating — use it to inspect the data and decide intent yourself.
   */
  report?: boolean;
};

const toColor = (t: Token): Color | null => Color.tryParse(t.value);

const backdrops = [new Color('#ffffff'), new Color('#000000')];

// `fg` over the opaque `bg`, blended in gamma-encoded sRGB as a browser does,
// but unclamped so a wide-gamut color is not flattened into the sRGB gamut.
const over = (fg: Color, bg: Color): Color => {
  const under = XYZToExtendedSRGB(bg.asXYZ());
  const [r, g, b] = XYZToExtendedSRGB(fg.asXYZ()).map(
    (v, i) => v * fg.alpha + under[i]! * (1 - fg.alpha),
  );

  return Color.fromXYZ(extendedSRGBToXYZ([r!, g!, b!]));
};

// A translucent color has no appearance of its own, so a pair is measured as
// it renders over white and over black, and is as distinct as the better case.
const distance = (a: Color, b: Color): number =>
  a.alpha >= 1 && b.alpha >= 1
    ? a.deltaE(b)
    : Math.max(...backdrops.map(bg => over(a, bg).deltaE(over(b, bg))));

type Measurement = { a: Token; b: Token; deltaE: number };

const round2 = (n: number): number => Math.round(n * 100) / 100;

type Changed = (token: Token) => boolean;

/**
 * Measure ΔE00 for every pair of the given tokens that holds a changed token,
 * skipping invalid colors. Each color is parsed once.
 */
const measurePairs = ({ peers, changed }: { peers: Token[]; changed: Changed }): Measurement[] => {
  const measurements: Measurement[] = [];
  const colors = peers.map(toColor);
  const moved = peers.map(changed);

  for (let i = 0; i < peers.length; i++) {
    for (let j = i + 1; j < peers.length; j++) {
      if (!moved[i] && !moved[j]) {
        continue;
      }

      const tA = peers[i]!;
      const tB = peers[j]!;

      const cA = colors[i];
      const cB = colors[j];

      if (!cA || !cB) {
        continue;
      }

      measurements.push({ a: tA, b: tB, deltaE: distance(cA, cB) });
    }
  }

  return measurements;
};

const isNames = (set: unknown): boolean =>
  Array.isArray(set) && set.every(name => typeof name === 'string');

// Why a declared name is not compared, or `null` when it is.
const nameIssue = ({ name, found }: { name: string; found: Token[] }): string | null => {
  if (found.length > 1) {
    return `"${name}" is ambiguous — matches ${found.map(t => tokenKey(t)).join(', ')}. Use a qualified name.`;
  }

  if (found.length === 0) {
    return `"${name}" matches no color token, so it is not compared`;
  }

  return toColor(found[0]!) ? null : `"${name}" is not a color value, so it is not compared`;
};

export class PerceptualDistancePlugin extends Plugin<PerceptualDistancePluginOptions> {
  tokenType: string = 'color';
  outputType: RegExp = /.*/;

  constructor(options: PerceptualDistancePluginOptions = {}) {
    super(options);

    const { sets, minDeltaE } = options;

    if (
      minDeltaE !== undefined &&
      !(typeof minDeltaE === 'number' && Number.isFinite(minDeltaE) && minDeltaE >= 0)
    ) {
      throw new Error(
        `PerceptualDistancePlugin: \`minDeltaE\` must be a non-negative number, got ${String(minDeltaE)}`,
      );
    }

    if (sets !== undefined && !(Array.isArray(sets) && sets.every(isNames))) {
      throw new Error(
        'PerceptualDistancePlugin: `sets` must be an array of arrays of token names, e.g. ' +
          `{ sets: [["primary", "danger"]] }, got ${JSON.stringify(sets)}`,
      );
    }
  }

  override audit(tokens: Token[]): AuditIssue[] {
    const auditView = ({ view, changed }: { view: Token[]; changed: Changed }): ModeFinding[] => {
      const { minDeltaE = 5.0, sets, all, report } = this.options;
      // No sets declared and an empty list are the same: nothing to measure within.
      const peerSets = sets?.length ? sets : undefined;

      const colorTokens = view.filter(t => t.type === 'color');

      // Each declared name must be exactly one color token; anything else is
      // reported instead of silently dropping out of the comparison.
      const lookups = (peerSets ?? []).map(names =>
        names.map(name => ({ name, found: findTokens(colorTokens, name) })),
      );
      // A token named two ways in one set is still one peer.
      const peerTokens = lookups.map(set => [
        ...new Set(set.flatMap(({ found }) => (found.length === 1 ? found : []))),
      ]);
      const nameIssues: ModeFinding[] = lookups.flat().flatMap(lookup => {
        const message = nameIssue(lookup);

        return message === null
          ? []
          : [
              {
                severity: 'warning' as const,
                token: lookup.name,
                message: `PerceptualDistancePlugin: ${message}`,
                reads: [],
              },
            ];
      });

      // Report mode: pure measurement, no judgment. Emit every measured pair as a
      // non-gating `info`, most-similar first, so the author (or a downstream
      // tool) can decide what counts as "too close".
      if (report) {
        const scope = peerSets ? peerTokens : [colorTokens];
        const measurements = scope
          .flatMap(peers => measurePairs({ peers, changed }))
          .toSorted((x, y) => x.deltaE - y.deltaE);

        return [
          ...nameIssues,
          ...measurements.map(({ a, b, deltaE }) => ({
            severity: 'info' as const,
            token: a.name,
            message: `ΔE = ${round2(deltaE)} between "${a.name}" and "${b.name}"`,
            reads: [a, b],
          })),
        ];
      }

      const gate = (measurements: Measurement[]): ModeFinding[] =>
        measurements
          .filter(({ deltaE }) => deltaE < minDeltaE)
          .map(({ a, b, deltaE }) => ({
            severity: 'warning' as const,
            token: a.name,
            message: `Colors "${a.name}" and "${b.name}" are very similar (ΔE = ${round2(deltaE)}), minimum is ${minDeltaE}`,
            reads: [a, b],
          }));

      // Declared peer sets — the recommended, intent-explicit mode.
      if (peerSets) {
        return [
          ...nameIssues,
          ...peerTokens.flatMap(peers => gate(measurePairs({ peers, changed }))),
        ];
      }

      // Explicit opt-in to all-pairs gating.
      if (all) {
        return gate(measurePairs({ peers: colorTokens, changed }));
      }

      // No intent declared → no judgment. Surface a single non-gating advisory so
      // the plugin isn't silently inert.
      return [
        {
          severity: 'info',
          token: '',
          reads: [],
          message:
            'PerceptualDistancePlugin compared no colors: declare peer `sets` to gate, ' +
            'pass `all: true` to compare every pair, or `report: true` for a non-gating ΔE report.',
        },
      ];
    };

    return auditModes({ tokens, audit: auditView });
  }
}
