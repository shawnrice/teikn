# Changelog

## Unreleased

### Added

- **String values are parsed into real values before plugins and generators see them.** A token
  written as `'0 8px 16px #000'` is a `BoxShadow` inside the pipeline, so value plugins, audits and
  every generator treat it like one built with the class. It still prints exactly as written until
  something changes it. This applies to the type names teikn knows (`color`, `spacing`, `shadow`,
  `border`, `transition`, `typography` and the like), and to the fields of a plain composite of
  those types; a value under any other type name is kept as written.
- **`PalettePlugin` ramps follow theme overrides and token modes.** A themed or moded seed
  regenerates the whole ramp per mode, and a seed may be a `{reference}` to a color.
- **Parsers accept more of CSS.** Color strings take the CSS Color 4 forms (space-separated, slash
  alpha, `none`, hue units), `Dimension` and `Duration` take any CSS number (`.5rem`, `1e3px`), and
  gradients take two-position stops and a radial shape, size and position.
- **DTCG import keeps a color's `colorSpace`**, along with `$root` tokens, unknown `$extensions` and
  group descriptions.
- **`Color#withFormat(format)`** returns a copy that prints in that format by default, which is how
  `ColorTransformPlugin({ type: 'hex' })` now reaches colors inside shadows, borders and gradients.
- **`Typography` accepts the DTCG weight keywords** (`thin` … `ultra-black`). CSS gets the number;
  DTCG keeps the keyword and a `fontFamily` array.
- **`Teikn#validate(tokens)`** validates with the instance's themes applied and its expand plugins
  run. `teikn validate` uses it, and takes `--plugins` or a config file.
- **Audits judge every mode.** Contrast, perceptual distance, minimum font size and touch target
  findings in a theme or mode are reported with a `[mode "dark"]` prefix, comparing pairs within the
  same mode.
- **`ClampPlugin` `base` option** for a root font size other than 16px.
- **`validate` warns** about a `font-weight` string that is not a number or a known keyword, and
  about a font stack quoted into a single family name.
- **Html lists each token's mode values** in its table row, and the `preview` hint and Storybook
  options are documented.

### Removed

- **`ScssQuoteValuePlugin`.** Scss and ScssVars output is correct without it, and it stripped the
  quotes font names need. It is no longer a CLI default.
- **The hex alpha-loss audit** in `ColorTransformPlugin` and `PalettePlugin`: hex now carries alpha.

### Changed

- **References are resolved per mode.** A token inherits the modes of the token it references; a
  linked ref (`ref(name, { link: true })`) inherits none and stays a live alias.
- **`ReducedMotionPlugin` and `ColorBlindnessPlugin` derive their tokens per mode.**
- **`PalettePlugin` passes through a color that aliases a generated step** (`text = {brand-950}`)
  instead of throwing.
- **`lab()` and `lch()` use a D50 white point**, as CSS Color 4 defines them, so every sRGB↔lab/lch
  value changes to match browsers. Conversions among lab/lch/xyz/oklab/oklch no longer pass through
  sRGB.
- **Malformed color strings and value shorthands throw** instead of building the wrong value
  (`rgb(123)` used to parse as `rgb(1, 2, 3)`; `'0.5rem 4px 8px red'` as an all-`rem` shadow).
- **HSL output prints two decimals**, and `LinearGradient` emits diagonal angles as `Ndeg` rather
  than corner keywords.
- **Two tokens that emit the same name throw**, in the generators, `validate` and `serializeDtcg`.
- **Plugins run before values are stringified in every generator**, so value plugins reach colors
  nested in composites everywhere, not only in CssVars and ScssVars.
- **The `TypeScript` generator emits `tokens.d.mts` in ESM mode**, and Scss `$modes` keys carry the
  `prefix`.
- **Audits run on reference-resolved tokens** and report warnings. `ClampPlugin` throws on a pair it
  cannot build, and the CLI exits 1 on an unknown `--generators` or `--plugins` name.
- **DTCG `$type` is derived from the value**, with the teikn type name kept in
  `$extensions.teikn.type`. A value the type cannot hold (a gradient with a `px` stop, an array
  under a scalar type, a plain composite with a missing or foreign field) is written without a
  `$type`, not thrown.
- **Colors print in CSS Color 4 syntax:** `rgb(70 130 180)`, `rgb(0 0 0 / 0.12)`,
  `hsl(120 100% 50%)`, `lab(50 20 -30)`. Every format carries a translucent color's alpha, hex as
  `#rrggbbaa`; `rgba` and `hsla` remain as the legacy comma spellings. Both spellings are read.
- **Font stacks are parsed into family names and printed per target.** DTCG gets an array of
  unquoted names; CSS gets a comma-separated list that quotes a name only when it must
  (`"Source Sans 3"`), whether the stack was written as a string or a list. In `group()`, a list
  under a font-family type is the stack (`body: ['Inter', 'sans-serif']`), not a value and its
  usage.
- **`LinearGradient.reverse()` mirrors the stops and keeps the direction**, so the colors swap ends.
  It used to flip both, which rendered the same gradient.
- **`TypeScriptDeclarations` defaults to `tokens.d.mts`**, pairing with `JavaScript`'s `tokens.mjs`.
  Plain `.d.ts` is no longer emitted.
- **`parseDtcg` keeps a top-level group that is not the token's type in the name:** `spacing.sm` of
  type `dimension` is `spacing-sm`, so it no longer collides with `radius.sm`.
- **`parseDtcg` throws on values teikn cannot hold**, naming the token: malformed dimensions and
  durations, empty lists, sRGB components outside 0–1, `$ref` in a mode.
- **A shadow's unit is written to DTCG as it is** (`em` included), like a dimension or border width.
- **A `font-weight` keyword CSS cannot read is emitted as its number** (`semi-bold` → `600`),
  through references and in plain typography composites too. DTCG keeps the keyword.
- **`ScssVars` applies the name transformer**, as `Scss` and `CssVars` do: `textPrimary` is
  `$color-text-primary`, where it was `$color-textPrimary`. Pass `nameTransformer: s => s` to keep
  names as written, for instance under `NameConventionPlugin`.
- **A plain typography composite prints as the `font` shorthand** in CSS and Sass
  (`400 1rem/1.5 "Roboto Condensed", sans-serif`) whatever order its fields are written in. A
  composite of another type that merely has those fields is left as its fields. `letterSpacing` is
  not part of the shorthand, as with `Typography`.
- **`letterSpacing: 'normal'` is written to DTCG as `0px`**, so the typography keeps its `$type`.
- **A percentage is written to DTCG as a plain string** (`"50%"`) with no `$type`: it is neither a
  DTCG dimension nor a number.
- **`group()` and `scale()` reject an unknown key beside `value`**, as `composite()` does.
- **Storybook takes its token keys from the runtime generator beside it**, and throws when its own
  `nameTransformer` disagrees.
- **Type names classify by their singular, kebab-cased form** (`colors`, `Font Size`, `radii`), and
  a first-class value under an unrecognized type is previewed by its class.
- **The CLI rejects flags and arguments it would ignore**, including any flag on `list`, any flag on
  `validate` other than `--plugins` and `--config`, and `--outDir`/`--generators`/`--plugins` beside
  a config file.
- **Bad options and values throw up front** in `ClampPlugin`, `MinFontSizePlugin`,
  `TouchTargetPlugin`, `AlphaMultiplyPlugin`, `PerceptualDistancePlugin`, `Typography`, `BoxShadow`
  (unitless non-zero lengths), `Transition` (negative duration), gradient stops, `scale()`,
  `composite()` and `ref()`.
- **`JavaScript`, `TypeScript` and `TypeScriptDeclarations` reject a `filename` that already has an
  extension**, and the declarations generators reject `ext`.
- **`serializeDtcg` rejects `{`, `}` or a stray `.` in a token name** and a `NaN` or infinite value.
- **`Typography` keeps CSS it does not read:** a function (`clamp()`, `calc()`, `var()`), a
  font-size keyword, and a `normal`, length or percentage line height are kept as written.
- **A plain typography needs only `fontFamily` and `fontSize`**; `validate` no longer reports the
  optional fields as missing.
- **More DTCG values are written without a `$type`:** a token with a mode its type cannot hold, a
  composite holding a percentage, an alias to an untyped token, an object under a scalar type, a
  font family that is a function or CSS-wide keyword, and several transition or gradient layers
  (written as their CSS string).
- **`group()` accepts a token named like an array member** (`flat`, `fill`, `length`); it only gets
  no by-name shortcut on the returned array.
- **`theme()` refuses an override carrying `link` or `modes`**, and a `[value, usage]` pair as a
  mode value is a validation error.
- **`addStop()` places a percentage stop in order** instead of always last.
- **A number too small for four decimals keeps four significant digits** in CSS and Sass
  (`0.00001234`), where it used to print `0`.
- **`RemUnitPlugin` converts gradient stop positions** and rounds to six decimals.
- **With `--watch`, a first build that fails keeps watching**, and a config file with an unknown key
  is rejected.

### Fixed

- **A linked reference follows its target into a mode block.** CssVars declares the alias again in
  every mode that changes what it points at, so it holds when the mode is applied below the root.
- **Out-of-gamut `lab()`/`lch()`/`xyz()` colors are gamut-mapped into sRGB** by CSS Color 4 chroma
  reduction instead of a per-channel clip.
- **Color:** negative HSL hues, invalid hex from fractional RGB, alpha dropped by
  `toString('named')`, and hsl output that did not round-trip.
- **`PalettePlugin`:** `NaN` steps at the lightness extremes, and alpha drifting across an RGB ramp.
- **Value types:** `Transition`, `BoxShadow`, `CubicBezier` and gradient strings that misparsed or
  could not re-parse their own output, and float noise in arithmetic results.
- **Generators:** output that did not parse or compile for awkward token, mode and group names in
  JavaScript, the declarations, CssVars, Scss, ScssVars and Storybook.
- **Plugins:** `ContrastValidatorPlugin`, `MinFontSizePlugin`, `DeprecationPlugin` and `ClampPlugin`
  silently matched nothing for names the docs use; `ColorTransformPlugin` threw on `currentColor`.
  Two plugins that each run after a base class they share were reported as a cycle.
- **Html:** a gradient under a color type lost its card, and mode values in the table were
  re-spelled. Usage snippets named a Sass namespace and variable that did not exist, and wrote
  `tokens.spacing-2xl` for a key that needs brackets.
- **Grouped accessors keep short names under `NameConventionPlugin`** in snake_case, SCREAMING_SNAKE
  and PascalCase (`brand_primary`, not `color_brand_primary`).
- **`onColor()` judges a translucent candidate as it renders over the background.**
- **DTCG:** shadows, gradient stops, aliases and custom separators now survive a round trip.
- **Audits:** `PerceptualDistancePlugin` and `ContrastValidatorPlugin` measure translucent colors as
  they render; color-blindness simulation no longer brightens red for protanopes.
- **`ColorTransformPlugin`** keeps a gradient's direction as authored (`to top right` became
  `45deg`), reaches a `Color` in a plain composite, and gives nested and standalone colors the same
  DTCG value.
- **`ReducedMotionPlugin`** no longer makes reduced transitions alias a reduced timing token.
- **`RemUnitPlugin`** converts lengths inside `Typography`, `Border` and `BoxShadow`.
- **Declarations** type an array or first-class value inside a plain composite as its literal.
- **`runAfter`** is honored for a subclass of the named plugin, and `theme()` unwraps a `ref()`
  override.
- **Storybook and Html:** stories with object, list or non-string values render and type-check, and
  Html previews plain composites and translucent colors correctly.
- **`lab()` and `lch()` were printed with commas**, which CSS does not accept.
- **`ReducedMotionPlugin`** honors `zeroDuration: false` and never lengthens a duration.
- **`scale()`** applies its transform to tuple and object entries.

## 2.0.0-rc.1

### Removed

- **`PerceptualDistancePlugin` `groups` option.** Use `sets` instead. `groups` was a deprecated
  alias since beta.8 and never shipped in a stable release.

### Fixed

- Published packages no longer include test artifacts — the API-surface snapshots (JSR) and compiled
  test fixtures (npm) are excluded.

## 2.0.0-beta.10

### Added

- **`Transition` and `TransitionList` support per-field references.** A `{token}` reference in a
  transition's `duration`, `timingFunction`, or `delay` is now resolved per-field before generation
  (like `Border`, `Typography`, and `BoxShadow`) instead of being rejected, so a shared duration or
  easing token used inside a transition emits `var(--…)`/`$…` and round-trips as a DTCG alias. The
  `duration`/`timingFunction`/`delay` getters may return the `{ref}` string until it is resolved; a
  whole-value reference passed to the constructor is still rejected.

### Fixed

- **DTCG serialization of `line-height` and font-relative dimensions round-trips.** Unitless
  `line-height` serializes as a `number` (it was emitted as a `dimension` the parser could not read
  back), and `em`/`%` dimensions serialize as a structured `{ value, unit }` instead of a bare
  string.

### Changed

- **`DtcgGenerator` renamed to `Dtcg`.** The class name now matches its `Teikn.generators.Dtcg` key
  and every other generator. Change any direct `import { DtcgGenerator }` to `import { Dtcg }`; the
  `Teikn.generators.Dtcg` accessor is unchanged.
- **Removed the `isXxxType` type-classifier predicates** (`isShadowType`, `isBorderRadiusType`, and
  the rest). They duplicated the internal `previewRules` table and had no callers. `isColorType` is
  kept.

## 2.0.0-beta.9

### Added

- **`PalettePlugin` `space` option** — keep a generated ramp in a chosen color space instead of
  always RGB. Default `'auto'` preserves the base color's authored space (an `oklch` base yields an
  `oklch` ramp with even lightness; hex/rgb bases are unchanged); pass `'oklch'`/`'lch'`/`'hsl'`/…
  to force one. Adds a `Color#space` getter for the native (authored) space.

### Fixed

- Out-of-sRGB `lab()`/`lch()`/`xyz()` colors no longer serialize to an invalid, un-parseable hex
  (`XYZToRGB` now gamut-clamps); non-finite `Color` components are rejected instead of `#NaN0000`.
- `Scss` maps compile when a composite value contains commas (typography, multi-layer
  shadows/gradients, font stacks) — such values are now parenthesized.
- Generated JS/TS object keys are escaped, so a mode named `it's dark` no longer breaks the output.
- Numbers emit as plain decimals, never scientific notation (`1e-7` is not valid CSS).
- DTCG aliases use the hierarchical path (`{color.primary}`, not `{color-primary}`) under a
  group-reconstructing `separator`, and a name/group collision now throws instead of silently
  dropping a token.
- Linked refs (`ref(name, { link: true })`) keep pointing at the right target under name-mangling
  plugins (e.g. a cross-group alias under `StripTypePrefixPlugin`).
- `camelCase`/`kebabCase` keep non-ASCII letters — `café` no longer becomes `caf`, and distinct
  names no longer collide.
- The `indigo` and `indianred` named colors parse (their keys had a stray trailing space).
- `Transition` keeps a negative delay instead of misreading it as the `property`.
- `BoxShadow` preserves `rem`/`em` units instead of silently emitting `px` (numeric input is px).
- `Border` accepts space-separated color functions like `rgb(255 0 0)`.
- Hue setters (`Color.setHue`, `hsl`/`lch`/`oklch` `.hue`) wrap out-of-range values instead of
  clamping.
- A plugin whose `tokenType` is a global-flag `RegExp` now matches every token, not every other one.
- `ensureDirectory` surfaces the real error instead of `undefined`; the CLI no longer treats
  `Object.prototype` names as subcommands; `pad0(-5)` no longer returns `0-5`.

## 2.0.0-beta.8

### Added

- **`ref(name, { link: true })` emits a live alias instead of flattening.** By default a top-level
  `ref()` is baked into its resolved value; passing `{ link: true }` makes reference-aware
  generators emit an alias to the target — `var(--…)` in CssVars, `$…` in ScssVars, and a DTCG
  `{token}` alias in Dtcg — so a runtime override of the target flows through (the "styling hooks"
  pattern, and small theme layers that move a shared ramp tier). Value formats (Json, JavaScript,
  TypeScript) still flatten. Aliasing is orthogonal to auditing: `resolveReferences()` continues to
  yield the concrete value, and a linked reference to a missing token is still a build-time
  validation error. The second argument to `ref()` now accepts either a usage string (unchanged) or
  an options object `{ usage?, link? }`.

### Changed

- **`PerceptualDistancePlugin` no longer manufactures author intent.** It previously compared every
  color pair within each `token.group` and warned below a ΔE threshold by default, flagging ramp
  steps and aliases that are _meant_ to be close. It now takes intent explicitly — mirroring
  `ContrastValidatorPlugin`'s `pairs`:
  - `sets: [[…]]` — declare peer sets that must be mutually distinguishable; the plugin measures
    within each and ignores everything else. (Recommended.)
  - `all: true` — opt in to the old all-pairs gating explicitly.
  - `report: true` — emit the pairwise ΔE as non-gating `info` findings (most-similar first), with
    no pass/fail.
  - With none of these, the plugin compares nothing and emits a single advisory instead of gating.

  The old `groups` option is still honored as a deprecated alias for `sets`. The implicit
  auto-grouping by `token.group` has been removed.

## 2.0.0-beta.7

### Changed

- **BREAKING: `Color.toString()` now serializes in the color's authored space, not `rgb`.**
  Previously, calling `toString()` with no format argument always emitted `rgb()`/`rgba()`,
  discarding the space a color was authored in. It now serializes in the color's native space — so a
  color created from `oklch(…)` round-trips as `oklch(…)`, one from `hsl(…)` stays `hsl(…)`, and
  hex/rgb/named colors stay `rgb(…)` (hex, named, and numeric input all parse into the `rgb` space).
  Reading the native space is a cache hit with no conversion, so this is lossless apart from decimal
  rounding — it avoids the previous round trip through 8-bit, gamut-clipped `rgb`. This also fixes
  **box-shadow colors**, whose serializer calls the formatless `toString()`: an oklch-authored
  shadow color now emits oklch instead of rgb.

  To restore the old behavior, pass an explicit format: `color.toString('rgb')`, or normalize whole
  token sets with `ColorTransformPlugin({ type: 'rgb' })`. A new `'native'` value of `ColorFormat`
  names this behavior explicitly (`toString('native')` === `toString()`). Note that color operations
  return a color in their working space (e.g. `lighten`/`setHue` work in HSL), so their formatless
  output is now `hsl(…)` — pass an explicit format if you need a specific space.

### Added

- **`ColorTransformPlugin` now normalizes colors nested inside composite tokens**, not just
  standalone `color` tokens. A box shadow, border, or gradient stop is re-based into the configured
  space along with the color tokens, so `ColorTransformPlugin({ type: 'oklch' })` no longer leaves a
  shadow's color as `rgb` while the color tokens become `oklch`. Nested colors are re-based into the
  target color space; note that purely-notational formats (`hex`, `hex3`, `named`, `xkcd`, and the
  forced-alpha `rgba`/`hsla`/… variants on opaque colors) have no native space of their own, so a
  nested color under those renders in the canonical notation of the underlying space (e.g. `hex` →
  `rgb(…)`), while a standalone `color` token still emits the exact requested notation.

- **`BoxShadow` (and multi-layer `BoxShadowList`) accept a per-field `{ref}` color** instead of
  throwing, mirroring `Border` / `Typography`.
  `new BoxShadow({ offsetY: 2, blur: 8, color: '{color.ink}' })` (or the shorthand
  `"0 2px 8px {color.ink}"`) now holds the reference and resolves it per-field: in CSS it emits
  `var(--color-ink)`, and in DTCG it emits the `{color.ink}` alias. Both `BoxShadow` and
  `BoxShadowList` implement the `RefFields` protocol, so `BoxShadow.color` is now typed
  `Color | string` and a `{ref}` inside any layer of a stacked shadow resolves too.

- **Gradient stops accept per-field `{ref}` colors.** `LinearGradient`, `RadialGradient`, and
  `GradientList` implement the `RefFields` protocol, so a stop can reference a color token —
  `new LinearGradient(180, [['{color.brand}', '0%'], ['#000', '100%']])` no longer throws. A
  referenced stop resolves per-field: `var(--color-brand)` in CSS and a `{color.brand}` alias in
  DTCG, with `validate()` flagging unresolved stop refs (as `field "stops.color"`).
  `GradientStop.color` is now typed `Color | string`. As part of this, `resolveReferences` /
  `validate` now recurse into arrays, so refs buried inside any array-shaped composite field resolve
  and validate.

## 2.0.0-beta.6

### Added

- **Oklab and Oklch color spaces.** `Color` now speaks Björn Ottosson's perceptual space and its
  authoring-friendly polar form as first-class spaces, alongside RGB/HSL/XYZ/LAB/LCH. Construct with
  `Color.fromOklab(L, a, b)` / `Color.fromOklch(L, C, h)` (or tuples), read with `asOklab(A)` /
  `asOklch(A)`, and parse/serialize CSS syntax — `oklab(L a b)` and `oklch(L C h)`, with `%`
  lightness, `/ alpha`, and space or comma separators all accepted. Conversion runs through linear
  sRGB (not XYZ). New operation namespaces mirror the existing ones: `color.oklab` exposes
  `lightness`/`a`/`b`, the CSS-accurate linear `mix`, and `lighten`/`darken`; `color.oklch` exposes
  `lightness`/`chroma`/`hue`, `rotateHue`, `lighten`/`darken`, `saturate`/`desaturate`, and
  `complement` — holding L constant while rotating hue makes even-lightness palettes pleasant to
  generate.
- **Gamut mapping on sRGB emit.** When an Oklab/Oklch color falls outside the sRGB gamut, converting
  it back to `rgb`/`hex` no longer clips per channel. It applies CSS Color 4 gamut mapping — holding
  L and h while binary-searching a reduced chroma, with a clip + Oklab ΔE (JND ≈ 0.02) fallback — so
  saturated out-of-gamut inputs land on a faithful displayable color instead of an over-saturated,
  lightness-distorted one. In-gamut colors are unaffected.
- **`teikn/color` subpath export.** `import { Color } from "teikn/color"` pulls in just the color
  toolkit, with an import graph that reaches no generators and no `node:*` builtins — so it
  tree-shakes clean and bundles for the browser without Node shims. (The main `teikn` barrel still
  transitively imports `node:os`/`node:fs` via the generators.)
- **`buildPlatforms` helper.** Generate a separate flat artifact set per platform (web, iOS,
  Android, Typst, …) from one shared base plus small per-platform deltas:
  `buildPlatforms({ base, platforms: { web: null, mobile }, generators: (platform) => […], outDir })`.
  Each delta is collapsed into the base at build time via `composeTokenSets` — flat values, no
  `modes` block or `[data-theme]` selector — which suits a different _renderer_ (iOS, Typst) rather
  than a runtime theme toggle. `generators` (and optional `plugins`/`themes`) is a per-platform
  factory, not an array, so each `Teikn` build gets fresh, correctly-wired generator instances and a
  platform can emit an entirely different generator set. Runs sequentially and returns
  `Map<platform, TransformResult>`.

## 2.0.0-beta.5

### Added

- **`Typography` and `Border` value types.** The two remaining DTCG composite types are now
  first-class. Construct them from objects —
  `new Typography({ fontFamily, fontSize, fontWeight, lineHeight, letterSpacing })` and
  `new Border({ width, style, color })` — or parse a `Border` from the CSS shorthand
  (`new Border("1px solid #e0e0e0")`). They serialize to the CSS `font` / `border` shorthands, emit
  structured `$value` objects in the `Dtcg` generator, and get dedicated swatches in the `Html` and
  `Storybook` docs.
- **Per-field references inside composite wrappers.** Any field of a `Typography` or `Border` may be
  a `{token}` reference — e.g.
  `new Border({ width: dp(1), style: "solid", color: "{color.line}" })`. Fields are resolved
  individually (circular references included) and emit `var(--…)` (CSS/SCSS) or `{alias}` (DTCG)
  just like a shared composite value. A whole-value reference is still the token value itself, not a
  wrapper.
- **`layer` option on `CssVars`.** Wrap the emitted custom properties in a named CSS cascade layer —
  `new CssVars({ layer: "tokens" })` produces `@layer tokens { :root { … } }`. Because an unlayered
  declaration always beats a layered one regardless of source order, downstream consumers can
  re-skin with a plain `:root { --color-accent: … }` that reliably wins — no `!important`, no
  specificity games, no import-order juggling. The wrapper covers the base `:root` block and every
  mode/theme block, nesting `@media` at-rules one level deeper inside the layer. The object form
  `{ name, statement: true }` also emits a leading `@layer tokens;` statement so the layer's cascade
  position is fixed even when the sheet is imported late. Default off (unlayered, unchanged). Not
  added to `ScssVars`: SCSS variables are compile-time and never reach the cascade, so a layer would
  be meaningless there.

## 2.0.0-beta.4

### Fixed

- **Group accessor guard.** The generated `groups: true` accessors checked `name in _group`, which
  walks the prototype chain — `color("toString")` and the like slipped past the guard and returned
  an inherited function instead of throwing. Now uses `Object.prototype.hasOwnProperty.call(...)`
  (spelled out rather than `Object.hasOwn`, since the output may run on pre-ES2022 runtimes).
- **Declaration return types.** `.d.ts` group accessors were all typed `=> string`, even for numeric
  groups (`z-index`, `font-weight`). They now return the actual primitive (`number`, `string`, or a
  union for mixed groups).

### Changed

- **Generated output style.** Accessor functions are now braced (lint-clean, consistent with the
  rest of the codebase), and generated string literals are single-quoted so font stacks like
  `"Times New Roman", serif` are no longer emitted with escaped quotes.

## 2.0.0-beta.3

### Added

- **Documentation `preview` hint.** Pass `group({ type, preview }, …)` (also on `scale`/`composite`)
  to override how a token is visualized in the `Storybook` and `Html` generators — e.g.
  `{ type: "elevation", preview: "shadow" }`. It's presentational only and never affects
  CSS/SCSS/JS/DTCG output; when omitted, the kind is inferred from `type` as before.

### Fixed

- **Storybook dark mode.** The theme wrapper now paints its own background/color, so cards no longer
  float on a white canvas. Added a `darkMode` option to opt out of the dark chrome entirely.
- **Shadow swatches in dark mode.** Box-shadows now render on a light stage so the semi-transparent
  shadow stays visible.
- **`border-width`, `border-style`, and bare `radius` tokens.** These rendered as a plain table;
  they now get proper visual samples.
- **`Html` crash with no `dateFn`.** `header()` no longer assumes the optional `dateFn` is present.

### Changed

- **Single source of truth for token-type classification.** The per-generator regex ladders are
  replaced by `classifyTokenType` + `resolvePreviewKind`; behavior is unchanged for existing token
  sets.

## 2.0.0-beta.2

### Fixed

- **Color alpha precision.** Alpha channel now rounds to 4 decimal places in all color format
  serializers (rgba, hsla, lab, lch).
- **Noisy `runAfter` warnings removed.** Missing targets are silently skipped — they're ordering
  hints, not requirements.

## 2.0.0-beta.1

### Fixed

- **Generated SCSS passes Stylelint.** Blank line before `@return`, dropped `@if` parens, number
  precision capped at 4, final newline on all files.
- **Dropped wall-clock date from generated headers.** No more spurious diffs on every CI run.
  `dateFn` still available as an opt-in.

## 2.0.0-beta.0

### Changed

- **`filenames()` is a hard contract.** Generators that emit or omit files not matching their
  declaration now throw.
- **Dot forbidden in token name/group.** Duplicate qualified keys are errors.
- **Reject `{ref}` strings inside first-class value wrappers.**
- **Plugin errors include plugin name + token name.**
- **`sortPlugins` warns on unknown `runAfter` targets.**

### Fixed

- **`Scss` honors its `prefix` option** (was typed but unread).
- **`.d.cts` declarations emitted for `module: "cjs"`.**
- **Path separators rejected in `filename`** — was silently writing outside outDir.

### Added

- **`DeprecationPlugin`** shows `@deprecated` JSDoc in JS/TS output.
- ~170 new tests including a seeded fuzzer over the token graph.

## 2.0.0-alpha.14

### Added

- **`prefix` and `separator` options on `CssVars`, `Scss`, and `ScssVars`.** Namespaces global
  symbols to prevent collisions when teikn-generated output coexists with other CSS/SCSS that owns
  the same global namespace. Accepts a single segment or an array (stacked left-to-right outermost):

  ```ts
  new CssVars({ prefix: 'company' });
  // --company-color-primary: ...

  new ScssVars({ prefix: ['company', 'abc'], separator: '_' });
  // $company_abc_color-primary: ...
  ```

  Each segment runs through the generator's `nameTransformer`, so authoring style is style-agnostic
  (`prefix: "myCompany"` yields `--my-company-…` under the default `kebabCase`). References between
  tokens (e.g. a `Transition` referencing a `Duration` token) pick up the prefix automatically — the
  prefix is composed at emit time, not baked into `token.name`. Group accessors (`color('primary')`)
  keep using authored short-names; the underlying lookup resolves to the prefixed variable.

  `JavaScript`, `Json`, `Dtcg`, and `TypeScriptDeclarations` do not accept the option — they have
  their own namespace mechanisms (module scope, JSON keys, ambient declarations) and don't need it.

### Changed

- **`ScssVars` mode separator now follows the `separator` option.** Previously hardcoded as `--`
  (e.g. `$color-surface--dark`). Now uses the same separator as the prefix join, defaulting to `-`
  (`$color-surface-dark`). This is a breaking change to the SCSS variables output; consumers reading
  mode variables by name need to update references. The double-hyphen pattern was a visual
  disambiguation borrowed from CSS custom-property syntax, but it had no semantic value in SCSS and
  produced inconsistency once the `separator` option arrived.

### Fixed

- **Node ESM resolution.** The published `lib/` is `"type": "module"` but TypeScript was emitting
  extensionless relative imports (`export * from './src/Teikn'`), which Node's strict ESM resolver
  rejects with `ERR_MODULE_NOT_FOUND`. Bun resolves them silently, so the issue only surfaced under
  Node. All 126 affected source files now use explicit `.js` extensions on relative imports, and
  `tsconfig.json` switched to `"module": "nodenext"` to enforce this going forward.

- **`group()` builder corrupted the result array on numeric token names.**
  `Object.defineProperty(arr, "0", { value })` writes through to the array index slot, overwriting
  the token wrapper at index 0 with the raw value and breaking iteration on the next `for…of` step.
  Numeric-string names now skip the by-name property shortcut; the array contents themselves are
  unaffected. Access values by `result.find(t => t.name === "0")` for numerically-named tokens.

- **`Json.describe()` documented import is valid Node ESM.** Now emits
  `import tokens from './tokens.json' with { type: 'json' };` instead of the extension-less form
  Node rejects.

- **`TypeScriptDeclarations.describe()` documented import paths use the `.js` extension** so the
  displayed example resolves correctly under Node ESM consumers.

- **Typo in the SCSS generator file header** (`commited` → `committed`).

## 2.0.0-alpha.13

### Fixed

- **SCSS output no longer emits deprecated global map functions.** `Scss` and `ScssVars` previously
  emitted `map-get`, `map-has-key`, and `map-keys`, which Dart Sass 2.x warns about and Dart Sass
  3.0 removes. Output now loads the `sass:map` module with `@use "sass:map";` and calls the
  namespaced `map.get` / `map.has-key` / `map.keys` forms. The `@use` directive is emitted only when
  the output actually uses map functions (`Scss` always; `ScssVars` only with `groups: true`).

### Compatibility

- Generated SCSS requires **Dart Sass 1.23+** (Oct 2019), which covers current `sass`,
  `sass-embedded`, and modern `sass-loader` setups. Projects still on LibSass / `node-sass` (EOL
  since Oct 2020) will not parse `@use "sass:map"` — they need to migrate to Dart Sass.

## 2.0.0-alpha.12

### Fixed

- **`NameConventionPlugin` rename now reaches references inside composed values.** `ScssVars` and
  `CssVars` previously built their reference map from pre-plugin token names, so a token like
  `easeOut` referenced inside a `Transition` would emit as `$easeOut` while the variable definition
  correctly emitted as `$ease-out` (kebab-case plugin) — broken cross-reference. Both generators now
  build the reference map from post-plugin tokens so references always match their definitions.

## 2.0.0-alpha.11

### Breaking Changes

- **`EsModule` generator removed.** Use `JavaScript` instead, which now defaults to ESM. For
  CommonJS output, pass `module: "cjs"`.
- **`JavaScript` generator defaults to ESM (`.mjs`).** The previous CJS-default behavior is still
  available via `new JavaScript({ module: "cjs" })`, which emits `.cjs`. Consumers who relied on the
  old `.js` default need to either accept `.mjs` or override `ext` explicitly.
- **`TypeScript` generator is now a meta-generator that emits both runtime and declarations.** The
  previous declarations-only behavior moved to a new `TypeScriptDeclarations` generator. Users
  constructing `new TypeScript()` previously got a single `.d.ts`; now they get a `.mjs` runtime
  _and_ a `.d.ts` from a single construction, which is what the name suggests. To restore the old
  declarations-only output, switch to `new TypeScriptDeclarations()`.
- **`TypeScriptDeclarations` emits literal types by default.** Values become their literal type
  (`readonly primary: "#0066cc"` instead of `primary: string`). This enables exhaustive unions like
  `type TokenColor = typeof tokens[keyof typeof tokens]`. To restore the old widened-primitive
  output, pass `loose: true`.
- **`TypeScriptDeclarations` emits `export declare const` with `readonly` fields.** The previous
  `export const tokens: {...}` ambient form is replaced with the explicit `export declare const`,
  and every field carries `readonly` (top-level tokens, composite fields, modes map). Consumers
  reading the `.d.ts` directly may need to adapt; type-level consumers are unaffected.
- **`composeTokenSetsAsModes` throws when a mode set introduces tokens missing from the base.**
  Previously these were added silently with `value: undefined`, producing a landmine for every
  downstream generator. The new error message is
  `composeTokenSetsAsModes(): missing base token "X" for mode "Y"`.
- **`composeTokenSets` and `composeTokenSetsAsModes` key tokens by qualified name (`group.name`).**
  Two grouped tokens with the same short name in different groups (e.g. `color.primary` and
  `size.primary`) now coexist instead of silently collapsing last-wins. Override matching in
  `composeTokenSets` and mode matching in `composeTokenSetsAsModes` both use qualified keys; the
  latter's missing-base error message now reports the qualified name.
- **`TypeScript` meta generator throws if given an `ext` option.** The meta emits `.mjs`/`.cjs`
  (from `module`) plus `.d.ts`; an `ext` option has no meaningful target and previously was silently
  ignored. Use `module` to switch the runtime extension, or construct `JavaScript` /
  `TypeScriptDeclarations` directly for per-file `ext` control.
- **`ThemeLayer.tokenNames` now stores qualified names** (e.g. `color.background` instead of
  `background`) when tokens live inside a group. Code that inspected `tokenNames` directly may need
  to adapt; code that only passes the `ThemeLayer` through the rest of the pipeline is unaffected.

### Added

- **Multi-file generator emission.** Generators may now emit more than one output file from a single
  construction via the new `generateFiles()` contract on the `Generator` base class. Existing
  single-file generators keep their current behavior through the default implementation; only the
  new `TypeScript` meta-generator opts into multiple files.
- **`TypeScript` meta-generator.** A single construction produces both a `JavaScript` runtime and a
  `TypeScriptDeclarations` output, wired with matching filenames and name transforms:

  ```ts
  new Teikn.generators.TypeScript({ filename: 'tokens' });
  // → tokens.mjs + tokens.d.ts

  new Teikn.generators.TypeScript({ module: 'cjs' });
  // → tokens.cjs + tokens.d.ts

  new Teikn.generators.TypeScript({ loose: true });
  // → tokens.mjs + tokens.d.ts (widened primitive types)
  ```

  Users who want runtime-only construct `JavaScript` directly; users who want declarations-only
  construct `TypeScriptDeclarations` directly.

- **`JavaScript.module` option.** `"esm"` (default, emits `.mjs` with `export const` /
  `export default`) or `"cjs"` (emits `.cjs` with `module.exports`). File extension derives from the
  module system but remains overrideable via `ext`.
- **`TypeScriptDeclarations.loose` option.** Restores widened primitive types (`string`, `number`,
  `boolean`) for consumers who need them. Default is `false` — literal narrow types.
- **Group-aware reference resolution.** `{primary}` resolves to `color.primary` when a token's bare
  name is unambiguous across groups. When ambiguous, you can disambiguate by writing the qualified
  reference: `{color.primary}` resolves directly to that token regardless of how many other groups
  share the bare name. Ambiguous bare references still throw with a diagnostic listing the
  candidates (e.g. `Ambiguous token reference: {primary} matches color.primary, size.primary`).
  Works in `resolveReferences`, `validate`, `theme(...)` overrides, and internal theme application.
  The `theme()` `overrides` map also accepts qualified keys (`{ "color.primary": "#3399ff" }`) for
  the same disambiguation reason.
- **`KeyAliasIndex` type exported from `token-keys.ts`.** Previously consumers had to use
  `ReturnType<typeof buildKeyAliasIndex>`; the named type is now part of the public surface for
  anyone writing custom resolvers.
- **DTCG `$extensions.mode` parsing.** `parseDtcg` now reads mode variants from `$extensions.mode`
  and converts each entry into a Teikn mode value, preserving aliases verbatim. Lets DTCG documents
  with theme-mode variants round-trip into Teikn without manual mode reconstruction.

### Fixed

- **`JavaScript` and `TypeScriptDeclarations` quote transformed token keys that are not valid
  identifiers.** A kebab-case `nameTransformer` (e.g. converting `colorPrimary` → `color-primary`)
  previously produced invalid JS/TS output like `color-primary: "#fff",`. The generators now
  single-quote any key that is not a valid identifier. Originally shipped across the pre-rename
  generators (`EsModule`, old CJS `JavaScript`, old `TypeScript`); carried through to the
  merged/renamed classes.
- **Storybook detects a `TypeScript` meta sibling for import-path resolution.** Previously only
  `instanceof JavaScript` was checked, so a pipeline of `[Storybook, TypeScript]` always fell back
  to `./tokens` even when the meta's filename was customized. Storybook now reads the runtime base
  from the meta's `filenames()` list.
- **`TypeScriptDeclarations` emits `null` for null values** instead of `object` (which is what
  `typeof null` returns). Edge case — null isn't a valid `TokenValue` — but the previous output was
  misleading.

## 2.0.0-alpha.10

### Breaking Changes

- **`Duration.amount` and `Dimension.amount` renamed to `.value`.** The getter name now matches the
  `{ value, unit }` field names on the new object constructors, eliminating the naming
  inconsistency.
- **`Transition` getters return `Duration` instances.** `duration` and `delay` getters previously
  returned strings; they now return `Duration` objects. The constructor and setters still accept
  `Duration | string` (backward compatible), but downstream code reading the getters must call
  `.toString()` or use the `Duration` API directly.

### Added

- **Consistent value-type API across `Color`, `Duration`, `Dimension`, `CubicBezier`,
  `LinearGradient`, `RadialGradient`, `BoxShadow`, `Transition`.** Every first-class value now
  supports the same surface: `new T(positional)`, `new T({ named })`, `new T("css")`, and
  `T.from(T | Options | string)`. List types (`BoxShadowList`, `TransitionList`, `GradientList`)
  gained `from()` helpers.
- **`Transition` math operations.** `scale(k)` uniformly dilates duration and delay, `shift(Δ)`
  offsets the delay (useful for staggered entry), `reverse()` reverses the easing curve, and
  `totalTime` returns `duration + delay`. Transitions now store `Duration` objects internally so
  these operations are exact, not string-reparsed.
- **Named value access on `group()`.** `group()` still returns a `Token[]`, but the returned array
  now carries non-enumerable properties for each token's value, letting higher-level value types
  reference values from other groups by identity:
  ```ts
  const durations = group('duration', { fast: new Duration(100, 'ms') });
  const easings = group('timing', { standard: CubicBezier.standard });
  const transitions = group('transition', {
    fade: new Transition(durations.fast, easings.standard),
  });
  ```
  The hidden properties don't appear in `Object.keys`, `for...in`, `JSON.stringify`, or array spread
  — iteration still sees only the token array.
- **Composed token values emit references in generator output.** When a `Transition` or `BoxShadow`
  component matches another token by identity, the CssVars, ScssVars, and DTCG generators now emit
  references instead of inlining the value:
  ```css
  --transition-fade: var(--duration-fast) var(--timing-standard);
  ```
  ```scss
  $transition-fade: $duration-fast $timing-standard;
  ```
  ```json
  "transition-fade": {
    "$value": { "duration": "{fast}", "timingFunction": "{standard}" }
  }
  ```
  The ScssVars generator topologically sorts output so referenced tokens are declared before the
  tokens that reference them — SCSS variables resolve at compile time, so order matters.
- **Documentation rework.** Added `docs/getting-started.md` (five-step guide), `docs/concepts.md`
  (mental model), `docs/api/values.md` and `docs/api/builders.md` (API reference), and
  `docs/recipes/composition.md` (shadow derivation, transition math, staggered animations,
  reduced-motion recipes). The old `docs/quick-start.md` is removed — superseded by the new
  structure.

### Fixed

- **`group()` rejects `Array.prototype`-colliding names.** Naming a token `length`, `push`, `map`,
  etc. now throws instead of silently shadowing an array method on the returned `Token[]`.
- **Runtime guard on `Duration`/`Dimension` with missing unit.** Calling `new Duration(100)` or
  `new Dimension(16)` from JavaScript (where TypeScript's required-unit check doesn't apply) now
  throws instead of producing a nonsensical `"100undefined"` string.
- **DTCG serialization no longer double-aliases transition components.** `transitionToDtcg`
  previously re-wrapped already-resolved references; now it binds each component to a local variable
  before deciding whether to emit an alias.

## 2.0.0-alpha.9

### Fixed

- **`modeSelectors` no longer produces invalid CSS for at-rules** (#29). Passing a `@media` or
  `@supports` query as a `modeSelectors` value now automatically wraps variables in `:root` inside
  the at-rule block. Previously, variables were placed directly inside the at-rule with no selector,
  producing CSS that browsers silently ignored.

### Added

- **`ModeSelector` object form** for `modeSelectors` values. Use
  `{ atRule: "@media ...", selector: ".app" }` to control both the at-rule wrapper and the inner
  selector. The `selector` field defaults to `:root`.

## 2.0.0-alpha.8

### Breaking Changes

- **`Plugin.toJSON()` renamed to `Plugin.transform()`.** Custom plugins must rename their `toJSON`
  method to `transform`. The `toJSON` name was misleading — it transforms tokens, not JSON.
- **`Generator.convertColorToString()` renamed to `stringifyValues()`.** Custom generators
  overriding this method must update the name.
- **`Dimension.value` and `Duration.value` renamed to `.amount`.** These getters collided with the
  token config `{ value: ... }` shape, causing silent destructuring bugs. Use `.amount` to access
  the numeric value.
- **`isFirstClassValue()` now uses a brand check instead of `instanceof`.** Custom first-class value
  types must add `readonly __teikn_fcv__: true = true` to opt in. The old `instanceof` chain is
  removed.
- **`Token.value` type tightened from `any` to `TokenValue | CompositeValue`.** Code passing
  arbitrary values may need type assertions.
- **`Plugin.transform()` is no longer abstract.** The base class provides a default no-op.
  Audit-only plugins no longer need to override it.
- **`PerceptualDistancePlugin` now auto-groups by `token.group`** instead of comparing all color
  tokens globally. Pass `groups` option for manual control.
- **`TouchTargetPlugin` no longer checks `"icon"` type by default.** Opt in with
  `types: ["size", "touch-target", "icon"]`.

### Added

- **`Color.saturate(amount)`** — increase saturation by percentage points.
- **`Color.desaturate(amount)`** — decrease saturation.
- **`Color.grayscale()`** — fully desaturate.
- **`Color.isLight()`** / **`Color.isDark()`** — luminance-based light/dark check.
- **`TokenNames` compound type** in TypeScript generator output. Provides per-group token name
  unions (`TokenNames['Color']`, `TokenNames['Spacing']`) and a combined `TokenNames['All']` for
  type-safe CSS variable helpers.
- **Builder input validation** — `dp()`, `dim()`, `dur()` reject `NaN`/`Infinity`. `dim()`/`dur()`
  validate units against known CSS unit sets. `group()`/`scale()` validate input types.
  `composite()` detects nested objects. `ref()` rejects empty strings.
- **`Teikn` constructor detects duplicate generator filenames** and throws with a helpful message.
- **Automatic validation** — `transform()` and `generateToStrings()` run `validate()` by default.
  Opt out with `validate: false`.
- **`ColorTransformPlugin` audit** warns when hex output drops alpha channel.

### Changed

- **`onColor()` uses WCAG contrast ratio** instead of a luminance > 0.5 threshold. Picks whichever
  of dark/light text gives better contrast, fixing incorrect text color for mid-lightness
  backgrounds (teal, yellow, orange).
- **`ColorTransformPlugin` skips ref() strings** instead of crashing with
  `"Invalid color constructor arguments"`.

### Fixed

- **`isTokenInputObject` unwrapping Dimension/Duration** — `Dimension` has a `.value` getter, so
  `'value' in dimension` was `true`, causing builders to destructure `dp(16)` into the bare number
  `1` instead of preserving the Dimension object. Root cause of unitless spacing output.
- **CssVars mode values bypassing `cssValue()`** — mode values used template literal `${val}`
  directly instead of the serializer function.
- **`RemUnitPlugin` replacing Color/CubicBezier/BoxShadow with `{}`** in composite tokens —
  `Object.values()` on private-field objects returns `[]`.
- **DTCG generator bypassing plugin topological sort and mode plugin application** — `prepareTokens`
  override was a simplified copy that skipped `sortPlugins()` and `applyPlugin()`.
- **`applyPlugin` building synthetic mode tokens from original** instead of transformed token —
  plugins that rename tokens now see consistent names in mode processing.
- **`maybeQuote` not escaping** single quotes, backslashes, and newlines in generated JS/MJS output.
- **TypeScript generator emitting `object`** for composite token types — now produces proper inline
  shape types.
- **DTCG `describe()` using "Dtcg"** instead of "DTCG" for the acronym.
- **Double validation** in `transform()` — removed redundant `validate()` call.
- **README API mismatches** — `lighten`/`darken` use 0–1 range (not 0–100), `rotate` → `rotateHue`,
  `contrast` → `contrastRatio`.
- **CLI help text recommending deprecated `PrefixTypePlugin`.**

### Internal

- Value serializers (`cssValue`, `maybeQuote`, `quoteKey`) extracted to shared
  `value-serializers.ts` — was duplicated across 5 generator files.
- `commentHeader()` and `buildModeMap()` extracted to Generator base class — was duplicated across 5
  generators.
- Shared `testOpts` fixture replaces 40+ inline `{ dateFn, version }` objects.
- Removed stale files: `__mocks__/fs.ts`, `.husky/`, `prettier.config.js`.
- npm package trimmed from 293 → 148 files (excluded sourcemaps and tsbuildinfo).
- Test coverage: 1137 → 1513 tests (+376) across 14 new test files covering generators, builders,
  plugins, CLI, integration, round-trip, misuse patterns, error experience, and output validation.

## 2.0.0-alpha.7

### Breaking Changes

- **`transform()` now returns `TransformResult` instead of `void`.** Callers that awaited
  `transform()` for side effects only are unaffected, but the method no longer logs to
  stdout/stderr. Use the returned `auditIssues`, `files`, and `errors` arrays for programmatic
  access.
- **`CSSVars({ groups: true })` now throws** instead of silently ignoring the option. CSS has no
  function syntax — use Scss or ScssVars instead.
- **`PrefixTypePlugin` in Teikn plugins now throws** instead of being silently filtered. Remove it
  from your plugins array; type prefixing is built in.
- **Public API names were normalized for casing consistency.** Acronym-heavy names were converted to
  mixed-case forms across generators, plugins, and Dtcg helpers. Examples: `CSSVars` → `CssVars`,
  `ESModule` → `EsModule`, `HTML` → `Html`, `DTCGGenerator` → `DtcgGenerator`,
  `SCSSQuoteValuePlugin` → `ScssQuoteValuePlugin`, `parseDTCG` → `parseDtcg`, and `serializeDTCG` →
  `serializeDtcg`. Related exports, registry keys, file names, and `DTCG*` helper types/constants
  were updated to match.
- **Storybook generator supports JSX output.** Pass `ext: "stories.jsx"` for JavaScript projects.
  Default remains `stories.tsx`.

### Added

- **`teikn/storybook` subpath export** — ships themed React components (`Swatch`, `SpacingBar`,
  `ShadowBox`, `ModeTable`, etc.) for Storybook token visualization. Components use CSS custom
  properties and respond to Storybook dark mode automatically.
- **`TransformResult` type** — returned by `transform()`, contains `auditIssues`, `files` (paths +
  sizes), and `errors`.

### Changed

- **Storybook generator refactored** — generated stories import from `teikn/storybook` instead of
  inlining ~400 lines of component code. Generated files are ~60% smaller. All stories wrapped in
  `TokenStory` for theme support.
- **Breakpoint bar visualization** — uses DOM measurement for accurate widths across all CSS units.
  Dynamic values (max, calc, clamp) show a live "(Npx at current viewport)" annotation that updates
  on resize.

### Fixed

- **Empty gradient stops** now throw instead of producing invalid CSS.
- **Watch mode file handle leak** — watcher is now closed on SIGINT.
- **Storybook string injection** — `storyTitle` and `importPath` are properly escaped with
  `JSON.stringify`.
- **CLI `extractTokens`** gives a clear error when the module doesn't export tokens, instead of a
  cryptic TypeError downstream.
- **Empty string values** trigger a validation warning.

## 2.0.0-alpha.5

### Breaking Changes

- **`NameConventionPlugin` now transforms mode keys.** Mode keys like `high-contrast` are renamed to
  match the convention (e.g. `highContrast` with camelCase). Previously only the token name was
  transformed.

### Added

- **Plugin ordering via `runAfter` declarations.** Plugins can declare dependencies on other plugins
  by class name. The pipeline topologically sorts plugins before applying them, so input order no
  longer matters. Official plugins declare their ordering constraints automatically.
- **Injectable `version` on generators.** Pass `version: "test"` to any generator to stabilize
  snapshot output across version bumps.

### Fixed

- **Mode values now go through the full plugin pipeline.** Previously, plugins like
  `ColorTransformPlugin` and `RemUnitPlugin` only transformed `token.value`, silently skipping mode
  values. All plugins now transform mode values identically to base values.
- **First-class values in modes are now stringified.** `convertColorToString()` now processes mode
  values, preventing object instances from reaching generator output.
- **Circular references in modes are now detected by `validate()`.** A token with
  `modes: { dark: '{self}' }` previously passed validation but threw at resolve time. Now caught
  during validation.
- **`applyPlugin` respects plugin-renamed mode keys.** Plugins that rename mode keys (like
  `NameConventionPlugin`) no longer have their changes overwritten by the pipeline.

## 2.0.0-alpha.4

### Breaking Changes

- **Token names are now prefixed with their type by default.** Previously, a token defined as
  `group('color', { primary: '#0066cc' })` produced the name `primary`. It now produces
  `color-primary` (formatted by each generator's name convention: `colorPrimary` in JS/JSON,
  `color-primary` in CSS/SCSS, etc.).

  This prevents silent collisions when multiple groups share keys like `sm`, `md`, `lg`.

  To opt out, add `StripTypePrefixPlugin` to your plugins:

  ```ts
  new Teikn({ plugins: [new Teikn.plugins.StripTypePrefixPlugin()] });
  ```

- **`PrefixTypePlugin` is no longer needed when using `Teikn`.** Type prefixing is now built into
  the core pipeline. If you had `PrefixTypePlugin` in your plugins array, remove it — it will be
  filtered out with a warning to prevent double-prefixed names. `PrefixTypePlugin` still exists for
  direct generator usage outside of `Teikn`.

### Added

- `StripTypePrefixPlugin` — opt-out plugin that removes the type prefix from token names for users
  whose names are already globally unique.

### Fixed

- `deriveShortName` no longer false-positives on names that happen to extend the type string (e.g. a
  token named `colors` with type `color` was incorrectly shortened to `s`).

## 2.0.0-alpha.3

### Fixed

- Fix JSR publishing: add explicit exports map and publish.include/exclude to `jsr.json`.
- Fix GitHub Packages publishing: rewrite package name to `@shawnrice/teikn` in CI.
- Add `import type` for generator option types to satisfy JSR's slow-type checker.

## 2.0.0-alpha.2

### Fixed

- Fix publish workflow: add OIDC permissions, JSR provenance, and dist tag derivation.
- Add `src/version.ts` so generated output embeds the correct version string.

## 2.0.0-alpha.1

This is a ground-up rewrite of teikn for v2.

### Breaking Changes

- **`Color.mix()`** now uses premultiplied alpha interpolation per the CSS `color-mix` spec. Alpha
  channels are no longer rounded to 0 or 1.
- **`BoxShadow`**: replaced individual `setX()` methods with `.with({ offsetX, ... })` immutable
  update API.
- **`Color.toString()`** respects the requested format literally — `'rgb'` always returns `rgb()`,
  `'rgba'` always returns `rgba()`, regardless of opacity.
- **All default exports removed.** Use named exports throughout.

### Added

- **Generators**: SCSS map, SCSS variables, CSS custom properties, ES module, CommonJS, TypeScript
  declarations, JSON, DTCG, HTML documentation, Storybook.
- **Token builders**: `group()`, `scale()`, `composite()`, `theme()`, `onColors()`, `ref()` for
  cross-references, `dp()` for density-independent pixels.
- **First-class value types**: `Color`, `BoxShadow`, `CubicBezier`, `LinearGradient`,
  `RadialGradient`, `Transition`.
- **Color science**: CIEDE2000 `deltaE()`, color blindness simulation (protanopia, deuteranopia,
  tritanopia + anomaly variants), recursive octree spatial index.
- **12 plugins**:
  - Transform: `ColorTransformPlugin`, `RemUnitPlugin`, `AlphaMultiplyPlugin`,
    `NameConventionPlugin`, `DeprecationPlugin`, `PrefixTypePlugin`, `SCSSQuoteValuePlugin`.
  - Expand: `PalettePlugin`, `ReducedMotionPlugin`, `ClampPlugin`, `ColorBlindnessPlugin`.
  - Audit: `ContrastValidatorPlugin`, `MinFontSizePlugin`, `TouchTargetPlugin`,
    `PerceptualDistancePlugin`.
- **`Teikn` orchestrator**: `expand()` and `audit()` run automatically in the pipeline. Themes are
  applied via `theme()` builder and `themes` option.
- **`validate()`** function for token validation.
- **CLI** for generating tokens from the command line.
- **Tooling**: replaced eslint + prettier with oxlint (153 rules) + oxfmt. CI tests on Bun + Node
  20/22/24. Vitest aliases `bun:test` for Node compat.

### Fixed

- `BoxShadow` duplicate identifier (method + getter conflict on `offsetX`).
- Hex regex now rejects 5/7-char strings, accepts 4/8-char (CSS4 hex alpha).
- HSL hue now wraps (`361 → 1`, `-90 → 270`) instead of rejecting out-of-range.
- XYZ validator epsilon widened to handle float drift from conversions.
