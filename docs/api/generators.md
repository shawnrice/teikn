# Generators

Generators produce output files from your tokens. Each targets a different format. Pass them to
`Teikn`:

```typescript
const writer = new Teikn({
  outDir: './dist',
  generators: [
    new Teikn.generators.CssVars(),
    new Teikn.generators.Scss({ groups: true }),
    new Teikn.generators.ScssVars({ filename: 'variables' }),
    new Teikn.generators.Json(),
    new Teikn.generators.TypeScript({ groups: true }),
    new Teikn.generators.Html(),
    new Teikn.generators.Storybook(),
    new Teikn.generators.Dtcg(),
  ],
});
```

Two generators cannot write the same file. `Scss` and `ScssVars` both default to `tokens.scss`, so
one of them needs a `filename`; `TypeScript` already emits what `JavaScript` does.

| Generator                  | Extension         | Description                                                                                   |
| -------------------------- | ----------------- | --------------------------------------------------------------------------------------------- |
| **CssVars**                | `.css`            | CSS custom properties (`--token-name`) with optional media query mode support                 |
| **Scss**                   | `.scss`           | SCSS map with `get-token()` function and optional typed group accessors                       |
| **ScssVars**               | `.scss`           | SCSS variables (`$token-name`) with mode support                                              |
| **Json**                   | `.json`           | Plain JSON object                                                                             |
| **JavaScript**             | `.mjs` / `.cjs`   | ES module (default) or CommonJS via `module: 'cjs'`; optional typed group accessors           |
| **TypeScript**             | `.mjs` + `.d.mts` | Meta generator: emits both runtime (`JavaScript`) and declarations (`TypeScriptDeclarations`) |
| **TypeScriptDeclarations** | `.d.mts`          | TypeScript type declarations only (use directly to skip runtime emission)                     |
| **Html**                   | `.html`           | Visual documentation page with color swatches, font samples, spacing bars, and more           |
| **Storybook**              | `.stories.tsx`    | React Storybook stories with interactive visual components                                    |
| **Dtcg**                   | `.tokens.json`    | W3C Design Token Community Group format for tool interoperability                             |

## Common Options

All generators accept:

| Option     | Default    | Description                                                                                                    |
| ---------- | ---------- | -------------------------------------------------------------------------------------------------------------- |
| `ext`      | varies     | Output file extension                                                                                          |
| `filename` | `'tokens'` | Output filename (without extension)                                                                            |
| `groups`   | `false`    | Generate typed group accessor functions (`Scss`, `ScssVars`, `JavaScript`, `TypeScript`; `CssVars` rejects it) |

Each generator spells names its own way: `CssVars`, `Scss`, `ScssVars` and `Html` in kebab-case
(`color-brand-primary`), `JavaScript`, `TypeScript`, `Json` and `Storybook` in camelCase
(`colorBrandPrimary`). To spell them differently, pass the generator a `nameTransformer`:

```typescript
// "color_brand_primary"
new Teikn.generators.Json({ nameTransformer: name => name.replaceAll('-', '_') });
// Names as the tokens carry them, so a NameConventionPlugin's convention shows:
new Teikn.generators.CssVars({ nameTransformer: name => name });
```

`CssVars`, `Scss` and `ScssVars` also take a `prefix` (a string or a list of segments) that
namespaces every name they write, joined with `separator` (default `'-'`):
`new CssVars({ prefix: 'acme' })` writes `--acme-color-primary`.

`TypeScript` and `TypeScriptDeclarations` reject `ext`: their extensions follow `module` (`.mjs` +
`.d.mts`, or `.cjs` + `.d.cts`). `JavaScript`, `TypeScript` and `TypeScriptDeclarations` also reject
a `filename` that already ends in a JS or TS extension (`tokens.mjs`); pass the base name.

## Generator-Specific Options

**CssVars**: `useMediaQuery?: boolean`, `modeSelectors?: Record<string, string>`,
`layer?: string | { name: string; statement?: boolean }` (wraps the properties in
`@layer <name> { … }`; `statement: true` also writes a leading `@layer <name>;`)

**Storybook**:

| Option            | Default                   | Description                                                                                                                                   |
| ----------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `importPath`      | the sibling runtime file  | Module the stories import `tokens` from. Without it, a `TypeScript` or `JavaScript` generator must be in the same `Teikn`.                    |
| `storyTitle`      | `'Design Tokens'`         | Title of the stories in the Storybook sidebar                                                                                                 |
| `darkMode`        | `true`                    | Emit the dark variant of the story chrome; `false` renders the light palette only                                                             |
| `nameTransformer` | the sibling's, else camel | Names the keys the stories read from `tokens`. Only needed with `importPath`; one that disagrees with the sibling runtime generator's throws. |
| `dateFn`          | none                      | Returns the date string for the file header                                                                                                   |

**Dtcg**: `hierarchical?: boolean` (default: true), `separator?: string` (default: `'.'`)

## Previews in Html and Storybook

The `Html` and `Storybook` generators pick how to picture a group from its type name: `color` gets
swatches, `spacing` gets bars, `shadow` gets shadow boxes. The name is matched without regard to
case, separators or a plural, so `Font Size`, `font_size`, `fontSize` and `font-sizes` are all
`fontSize`. A type the generators do not recognize is listed in a plain table, unless its values are
all instances of one value class that has a preview of its own (a `LinearGradient` under
`background` is drawn as a gradient).

To choose the preview yourself, pass the object form of a builder's first argument. `preview` only
affects the `Html` and `Storybook` output, and always wins over the type name:

```typescript
import { BoxShadow, Teikn, group } from 'teikn';

const elevation = group(
  { type: 'elevation', preview: 'shadow' },
  { low: new BoxShadow(0, 1, 2, 0, '#0003'), high: new BoxShadow(0, 8, 24, 0, '#0003') },
);
// Recognized as a border radius by name, listed as a plain table instead.
const radius = group({ type: 'radius', preview: 'table' }, { sm: '2px', md: '4px' });

const docs = new Teikn({
  generators: [
    new Teikn.generators.Html(),
    new Teikn.generators.TypeScript(),
    new Teikn.generators.Storybook(),
  ],
}).generateToStrings([...elevation, ...radius]);
```

`group()`, `scale()` and `composite()` all take the object form. The preview kinds (`PreviewKind`)
are:

`color`, `typography`, `fontSize`, `fontFamily`, `fontWeight`, `letterSpacing`, `lineHeight`,
`borderWidth`, `borderStyle`, `borderRadius`, `border`, `shadow`, `duration`, `timing`, `spacing`,
`gradient`, `opacity`, `breakpoint`, `size`, `aspectRatio`, `zLayer`, `transition`, `table`.

## TypeScript / JavaScript output

The `TypeScript` meta generator emits a runtime `.mjs` and a companion `.d.mts` from a single
construction:

```typescript
generators: [
  new Teikn.generators.TypeScript(),                    // → tokens.mjs + tokens.d.mts
  // new Teikn.generators.TypeScript({ module: 'cjs' }), // → tokens.cjs + tokens.d.cts
  // new Teikn.generators.JavaScript(),                  // runtime only, no types
  // new Teikn.generators.TypeScriptDeclarations(),      // types only, no runtime
],
```

The generated declarations use literal types by default — `tokens.colorPrimary` is typed as the
literal `'rgb(0 102 204)'`, not `string`. This enables exhaustive unions like
`type TokenColor = typeof tokens[keyof typeof tokens]`. Pass `loose: true` if you need widened
primitive types.

## Which generators emit references?

Generators that support references automatically emit `var()`, `$variable`, or `{alias}` when they
detect composed values (see [Composition recipes](../recipes/composition.md)). Other generators
inline values.

| Generator            | Reference format | Ordering                                               |
| -------------------- | ---------------- | ------------------------------------------------------ |
| CssVars              | `var(--name)`    | Declaration order doesn't matter (CSS resolves lazily) |
| ScssVars             | `$name`          | Topologically sorted (SCSS resolves at compile time)   |
| Dtcg                 | `"{name}"`       | Aliases are a DTCG-native concept                      |
| JS, JSON, Html, etc. | Inline values    | No reference mechanism in these formats                |
