import { kebabCase } from './string-utils.js';
import type { PreviewKind, Token } from './Token.js';
import { Border } from './TokenTypes/Border.js';
import { BoxShadow, BoxShadowList } from './TokenTypes/BoxShadow.js';
import { Color } from './TokenTypes/Color/index.js';
import { CubicBezier } from './TokenTypes/CubicBezier.js';
import { GradientList, LinearGradient, RadialGradient } from './TokenTypes/Gradient.js';
import { Transition } from './TokenTypes/Transition.js';
import { Typography } from './TokenTypes/Typography.js';

// ─── First-class value brand ─────────────────────────────────────
// Every first-class value type class carries a `__teikn_fcv__`
// property so we can detect them without importing every class.

// ─── First-class value check ─────────────────────────────────────
// Shared by resolve.ts and validate.ts to prevent composite
// destructuring of private-field objects into `{}`.

export const isFirstClassValue = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && '__teikn_fcv__' in (value as object);

// ─── Token type classifiers ──────────────────────────────────────
// Duplicated in HTML.ts and Storybook.ts — centralized here so
// those generators (and future ones) can import from one place.

export const isColorType = (type: string): boolean => type === 'color';

// ─── Type → preview-kind classification ──────────────────────
// The single, ordered source of truth for turning a token's `type` string
// into a visualization kind. First match wins, so SPECIFIC patterns must
// precede BROAD ones (e.g. letter-spacing before spacing, the border-* trio
// before bare border). Centralizing the priority here means the doc
// generators no longer each re-encode (and drift on) the ordering.
//
// Rules are tested against the kebab-cased type name (`Font Size`,
// `font_size` and `fontSize` are all `font-size`) and its singular forms, so
// no rule spells out case, separators or plurals. `color` and `opacity` match
// a trailing word and must stay ahead of `shadow`, so `shadow-color` is a
// color and `shadow-opacity` an opacity.

const previewRules: ReadonlyArray<readonly [PreviewKind, RegExp]> = [
  ['color', /(?:^|-)color$/],
  ['opacity', /(?:^|-)opacity$/],
  ['typography', /^typography$/],
  ['fontSize', /font-?size/],
  ['fontFamily', /font-?family/],
  ['fontWeight', /font-?weight/],
  ['letterSpacing', /letter-?spacing/],
  ['lineHeight', /line-?height/],
  ['borderWidth', /border-?width/],
  ['borderStyle', /border-?style/],
  ['borderRadius', /(?:border-?)?radi(?:us|i)/],
  ['border', /^border$/],
  ['shadow', /shadow/],
  ['duration', /duration/],
  ['timing', /timing|easing|^cubic-?bezier$/],
  ['spacing', /spacing|gap/],
  ['gradient', /gradient/],
  ['breakpoint', /breakpoint/],
  ['size', /^size$/],
  ['aspectRatio', /aspect-?ratio/],
  ['zLayer', /z-?(layer|index)/],
  ['transition', /^transition$/],
];

// `sizes` → `size`, `opacities` → `opacity`, `boxes` → `box`.
const singularForms = (name: string): string[] => [
  name,
  name.replace(/ies$/, 'y'),
  name.replace(/es$/, ''),
  name.replace(/s$/, ''),
];

/**
 * Infer a {@link PreviewKind} from a token's `type` string. Falls back to
 * `"table"` (a generic name/value table) when nothing matches.
 */
export const classifyTokenType = (type: string): PreviewKind => {
  const forms = singularForms(kebabCase(type));

  return previewRules.find(([, re]) => forms.some(form => re.test(form)))?.[0] ?? 'table';
};

// The preview kind a first-class value's class stands for. Read off the
// instance's declared class, never guessed from a value's shape.
type AnyClass = abstract new (...args: never[]) => unknown;

// The preview a kind stands for, where the kind is not a class of its own.
const kindPreviews: ReadonlyMap<string | undefined, PreviewKind> = new Map([
  ['fontFamily', 'fontFamily'],
  ['fontWeight', 'fontWeight'],
  ['duration', 'duration'],
  ['easing', 'timing'],
]);

// Built on first use: the value classes import this module in turn, so they
// are not yet defined while it loads.
const classKinds = (): ReadonlyArray<readonly [PreviewKind, readonly AnyClass[]]> => [
  ['gradient', [LinearGradient, RadialGradient, GradientList]],
  ['shadow', [BoxShadow, BoxShadowList]],
  ['color', [Color]],
  ['timing', [CubicBezier]],
  ['transition', [Transition]],
  ['typography', [Typography]],
  ['border', [Border]],
];

const classPreviewKind = (value: unknown): PreviewKind | null =>
  classKinds().find(([, classes]) => classes.some(cls => value instanceof cls))?.[0] ?? null;

/**
 * Resolve how a token should be pictured: an explicit `preview` hint wins,
 * otherwise infer from `type`. This is the entry point the doc generators use.
 *
 * A type name that says nothing (`table`) defers to the class of a
 * first-class value: a `LinearGradient` under `background` is a gradient.
 */
export const resolvePreviewKind = (
  token: Pick<Token, 'type' | 'preview'> & Partial<Pick<Token, 'value' | 'kind'>>,
): PreviewKind => {
  if (token.preview) {
    return token.preview;
  }

  const kind = classifyTokenType(token.type);

  if (kind !== 'table') {
    return kind;
  }

  // A type name that says nothing: the author's kind, then the value's class.
  return kindPreviews.get(token.kind) ?? classPreviewKind(token.value) ?? kind;
};

/**
 * The one kind a whole group is pictured as, for generators that draw a group
 * with a single component: the kind its tokens share, or, when they differ,
 * what the first token's hint or type name says.
 */
export const resolveGroupPreviewKind = (tokens: Token[]): PreviewKind => {
  const [first] = tokens;
  const kinds = new Set(tokens.map(resolvePreviewKind));

  if (!first) {
    return 'table';
  }

  return kinds.size === 1
    ? resolvePreviewKind(first)
    : (first.preview ?? classifyTokenType(first.type));
};

// ─── Shared helpers ──────────────────────────────────────────

export const groupTokens = (tokens: Token[]): Map<string, Token[]> =>
  tokens.reduce((groups, token) => {
    const existing = groups.get(token.type) ?? [];

    return groups.set(token.type, [...existing, token]);
  }, new Map<string, Token[]>());
