# Plugins

Plugins transform, expand, and validate tokens before generation. Every plugin extends
`Teikn.Plugin` and has a `transform(token)` method for per-token transforms (the base class returns
the token unchanged). Two more methods are optional: `expand(tokens)` generates new tokens and
`audit(tokens)` reports issues.

All three kinds run inside the pipeline: pass the plugin to `new Teikn({ plugins })` and `Teikn`
calls `expand`, `transform` and `audit` at the right point (see
[the pipeline](../concepts.md#the-pipeline)).

## Transform Plugins

Pass transform plugins to `Teikn`; they run in a defined order (topologically sorted by their
`runAfter` declarations) once per generator, before values are stringified.

```typescript
const writer = new Teikn({
  plugins: [
    new Teikn.plugins.ColorTransformPlugin({ type: 'hsl' }),
    new Teikn.plugins.RemUnitPlugin({ base: 16, targetUnit: 'rem' }),
    new Teikn.plugins.AlphaMultiplyPlugin({ background: '#ffffff' }),
    // List DeprecationPlugin before NameConventionPlugin so it sees un-renamed names.
    new Teikn.plugins.DeprecationPlugin({ tokens: { oldPrimary: 'primary', legacySpacing: true } }),
    new Teikn.plugins.NameConventionPlugin({ convention: 'camelCase' }),
  ],
});
```

`DeprecationPlugin` keys match a token by its authored name (`oldPrimary`), its qualified key
(`color.oldPrimary`) or its prefixed output name (`color-oldPrimary`). A bare name marks every token
with that name; qualify it to target one group. A key that matches no token is reported as an
`warning` audit issue (see `Teikn.transform()`'s `auditIssues`, or call `writer.audit(tokens)`).

`ColorTransformPlugin` leaves the keywords `currentColor`, `inherit`, `initial`, `unset`, `revert`
and `revert-layer` untouched. Any other color string that cannot be parsed is also passed through
unchanged; `validate()` reports it as a warning.

| Plugin                    | Description                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **ColorTransformPlugin**  | Normalizes colors to a specific format (`hex`, `rgb`, `hsl`, `lab`, `lch`, `oklab`, `oklch`, `xyz`), including colors nested in shadows/borders/gradients                                                                                                          |
| **StripTypePrefixPlugin** | Opt out of the built-in type prefixing (e.g., keep `primary` as `primary` instead of `color-primary`)                                                                                                                                                              |
| **RemUnitPlugin**         | Converts px Dimensions to rem (or configurable unit). Options: `base` (default 16), `targetUnit` (default `'rem'`)                                                                                                                                                 |
| **AlphaMultiplyPlugin**   | Flattens semi-transparent colors against a background via alpha blending. Options: `background` (default `'#ffffff'`)                                                                                                                                              |
| **NameConventionPlugin**  | Renames tokens (`camelCase`, `kebab-case`, `snake_case`, `PascalCase`, `SCREAMING_SNAKE`) before the generators run. Each generator then applies its own spelling, so the convention shows in the output only of a generator given `nameTransformer: name => name` |
| **DeprecationPlugin**     | Marks tokens as deprecated with optional replacement references                                                                                                                                                                                                    |

### Writing a transform

`transform(token)` receives each token whose `type` matches the plugin's `tokenType`, _before_
stringification. `token.value` is what the author wrote with references already resolved: a value
instance such as `Color` or `Dimension`, or a plain string, number or object. `token.name` already
carries the type prefix (`color-primary`). Return a token, normally `{ ...token, value }` with a
value of the same kind; the generator stringifies it afterwards. `transform` is also called once per
mode with that mode's value, so theme overrides are transformed too.

```typescript
class DarkenPlugin extends Teikn.Plugin {
  tokenType = 'color';
  outputType = /.*/;

  transform(token: Token): Token {
    // A color written as a string arrives as a string; leave it alone.
    return token.value instanceof Color ? { ...token, value: token.value.shade(0.2) } : token;
  }
}

const colors = group('color', { primary: new Color('#0066cc'), border: 'currentColor' });
const css = new Teikn({
  generators: [new Teikn.generators.CssVars()],
  plugins: [new DarkenPlugin()],
}).generateToStrings(colors);
// --color-primary: rgb(0 82 163);
// --color-border: currentColor;
```

References between tokens follow a renamed token, so name transformations do not break them.

## Expand Plugins

These generate additional tokens from existing ones. Pass them to `Teikn` like any other plugin:
`expand(tokens)` runs after themes are applied and before validation, so a generated token can be
referenced (`'{primary-600}'`) and a ramp is recomputed for each theme that overrides its base
color.

```typescript
const palette = new PalettePlugin({ steps: [100, 300, 500, 700, 900] });
// Keep the ramp in a perceptual space. `space` defaults to 'auto' (the base
// color's authored space — an oklch base yields an oklch ramp; a hex/rgb base
// stays RGB). Pass a space to force it: 'oklch' | 'lch' | 'hsl' | 'rgb' | …
const perceptualPalette = new PalettePlugin({ space: 'oklch' });
const motion = new ReducedMotionPlugin({ prefix: 'reduced-' });
// `min`/`max` take a bare name ('100'), a qualified key ('fontSize.100') or the
// prefixed output name ('fontSize-100'). `output` is a bare name: it inherits
// the min token's type, so this emits `--font-size-fluid`.
const clamp = new ClampPlugin({
  pairs: [{ min: 'fontSize.100', max: 'fontSize.700', output: 'fluid' }],
});
const cbSim = new ColorBlindnessPlugin({ types: ['protanopia', 'deuteranopia'] });

const writer = new Teikn({
  generators: [new Teikn.generators.CssVars()],
  themes: [dark],
  plugins: [palette, motion, clamp, cbSim],
});

const allTokens = tokens(colors, spacing, fontSizes);
await writer.transform(allTokens);
```

Do not also call `plugin.expand(tokens)` yourself. Tokens expanded by hand miss the theme overrides
(the ramp is computed from the default value only), and passing already-expanded tokens to a `Teikn`
that has the same plugin fails with a duplicate-name error.

| Plugin                   | Description                                                                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PalettePlugin**        | Generates shade scales (50–950) from base color tokens. In a lightness space (`oklch`/`lch`/`hsl`) it holds hue+chroma and interpolates lightness; otherwise it tints/shades in RGB. Options: `space` (default `'auto'` — the base's authored space), `steps`, `lightEnd`, `darkEnd` |
| **ReducedMotionPlugin**  | Generates `prefers-reduced-motion` companion tokens: zeroed durations, linear easing. Options: `prefix`                                                                                                                                                                              |
| **ClampPlugin**          | Generates CSS `clamp()` fluid values from min/max token pairs. Options: `viewportMin`, `viewportMax` (must be greater than `viewportMin`), `base` (root font size in px, default `16`), `pairs`                                                                                      |
| **ColorBlindnessPlugin** | Generates companion tokens simulating color vision deficiencies (protanopia, deuteranopia, tritanopia)                                                                                                                                                                               |

`ClampPlugin` throws when a pair's `min` or `max` matches no token, matches more than one (a bare
name shared by two groups — qualify it), is not a length, or uses a unit that cannot be converted to
rem (`em`, `%`, viewport units). A `min`/`max` token that references another token is followed to
its value.

`ClampPlugin` writes `rem`, converting px at `base` (default `16`). It does not read
`RemUnitPlugin`'s setting: with `new RemUnitPlugin({ base: 10 })`, pass `base: 10` here too.

## Audit Plugins (Accessibility)

These validate tokens and report issues without modifying them. Call `audit(tokens)` to get a list
of issues. `Teikn.transform()` and `writer.audit(tokens)` resolve references first, so an alias
token is audited by the value it points at; calling a plugin's `audit()` yourself checks the tokens
exactly as given, so pass `Teikn.resolveReferences(tokens)` if they contain references.

```typescript
const contrastCheck = new ContrastValidatorPlugin({
  pairs: [
    { foreground: 'textPrimary', background: 'surface', level: 'AA' },
    // Qualify a name shared by several groups; a bare name prefers `color` tokens.
    { foreground: 'color.onPrimary', background: 'color.primary', level: 'AAA' },
  ],
});

const fontCheck = new MinFontSizePlugin({ minPx: 12 });
const touchCheck = new TouchTargetPlugin({ minPx: 44 });
// Declare which colors are meant to be told apart; the plugin measures within
// each set (ramps, aliases, and unrelated families are never compared).
const distanceCheck = new PerceptualDistancePlugin({
  sets: [['danger', 'success', 'warning', 'accent']],
  minDeltaE: 5.0,
});

const resolved = Teikn.resolveReferences(allTokens);
const issues = [
  ...contrastCheck.audit(resolved),
  ...fontCheck.audit(resolved),
  ...touchCheck.audit(resolved),
  ...distanceCheck.audit(resolved),
];

issues.forEach(i => console.warn(`[${i.severity}] ${i.token}: ${i.message}`));
```

| Plugin                       | Description                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ContrastValidatorPlugin**  | Validates WCAG contrast ratios (AA: 4.5:1, AAA: 7:1) between foreground/background color pairs. A pair name that is missing or matches several color tokens is reported as a warning                                                                                                                                                                                 |
| **MinFontSizePlugin**        | Warns when font-size tokens (type `fontSize`, `font-size` or `font_size`) fall below an accessibility minimum (default 12px)                                                                                                                                                                                                                                         |
| **TouchTargetPlugin**        | Warns when size/icon tokens are below minimum touch target size (default 44px per WCAG/Apple HIG)                                                                                                                                                                                                                                                                    |
| **PerceptualDistancePlugin** | Warns when colors in a declared peer `set` are too perceptually similar, using [CIEDE2000](https://en.wikipedia.org/wiki/Color_difference#CIEDE2000) (Delta E 2000). Takes intent explicitly (like `ContrastValidator`'s `pairs`): pass `sets` to gate, `all: true` to compare every pair, or `report: true` for a non-gating ΔE report. Default threshold: ΔE < 5.0 |

### Delta E 2000 Thresholds

| ΔE₀₀      | Meaning                                        |
| --------- | ---------------------------------------------- |
| < 1.0     | Imperceptible — no human can tell them apart   |
| 1.0 – 2.0 | Barely perceptible — trained eye only          |
| 2.0 – 3.5 | Noticeable — commercial acceptability limit    |
| 3.5 – 5.0 | Clearly different — but confusable from memory |
| > 5.0     | Safely distinct in any context                 |
