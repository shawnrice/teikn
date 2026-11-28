# Teikn API Example

A minimal end-to-end example of using Teikn as a JS library.

## Files

- `raw-tokens.js` / `raw-tokens.ts` — define tokens using teikn's builders (`group`, `theme`,
  `Color`, etc.)
- `example-usage.js` / `example-usage.ts` — wire up generators, plugins, and themes, validate, then
  call `transform()`

The files here import teikn from this repository (`../index` in the `.ts` files, the built
`../lib/index.js` in the `.js` files). In your own project, import from `'teikn'` as the snippets
below do.

## Defining tokens

Tokens are organized into groups. Each group entry can be a value, a `[value, usage]` tuple, a value
class (`Color`, `Dimension`, etc.), or a `ref()` to another token:

```js
import { Color, group, ref, theme, tokens } from 'teikn';

const colors = group('color', {
  primary: [new Color('steelblue'), 'Primary branding color'],
  link: ref('primary'),
  surface: '#ffffff',
});

const darkColors = theme('dark', colors, { surface: '#1a1a1a' });

export const allTokens = tokens(colors);
export const themes = [darkColors];
```

## Generating output

```js
import { Teikn } from 'teikn';

import { allTokens, themes } from './raw-tokens.js';

const writer = new Teikn({
  generators: [
    new Teikn.generators.Json(),
    new Teikn.generators.TypeScript(), // emits tokens.mjs + tokens.d.mts
    new Teikn.generators.Scss(),
    new Teikn.generators.CssVars(),
  ],
  themes,
  outDir: './dist',
});

await writer.transform(allTokens);
```

## Running

```bash
bun example-usage.ts   # canonical

# The JS variant imports the built library, so build it first.
(cd .. && bun run build)
bun example-usage.js   # or: node example-usage.js
```

They write to `./dist/` (`.ts`) and `./dist-js/` (`.js`) respectively, so they don't clobber each
other.
