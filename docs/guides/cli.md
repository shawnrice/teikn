# CLI

The `teikn` CLI runs a token file (or a config file) through the generators and plugins and writes
the output.

```bash
# Run with a config file (teikn.config.ts, teikn.config.js, or .teiknrc.js)
teikn

# Run with a token file and flags
teikn path/to/tokens.ts \
  --outDir=./dist \
  --generators="Scss,Json,JavaScript,CssVars,Html" \
  --plugins="ColorTransformPlugin,ScssQuoteValuePlugin"

# Watch mode
teikn --watch

# Dry run (show output without writing)
teikn --dry-run

# Validate tokens (with the plugins a run would use)
teikn validate path/to/tokens.ts --plugins="PalettePlugin"
teikn validate                     # input, plugins and themes from the config file

# List available generators or plugins
teikn list generators
teikn list plugins
```

Generator and plugin names in `--generators` / `--plugins` match the class names documented in
[Generators](../api/generators.md) and [Plugins](../api/plugins.md).

## Flags

| Flag                   | Applies to               | Description                                                                                                           |
| ---------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `--outDir=<dir>`       | token-file run           | Directory to write to. Default: the current directory                                                                 |
| `--generators=<names>` | token-file run           | Comma-separated generator names. Default: `Json`                                                                      |
| `--plugins=<names>`    | token-file run, validate | Comma-separated plugin names. Default: the CLI's default plugins, printed as `Using plugins:`. `--plugins=` runs none |
| `--config=<path>`      | config run, validate     | Config file to use instead of a discovered one                                                                        |
| `--watch`, `-w`        | any run                  | Regenerate when the token file changes                                                                                |
| `--dry-run`            | any run                  | List the files that would be written, with sizes, and write nothing                                                   |
| `--help`, `-h`         |                          | Print the help                                                                                                        |

A value may follow `=` or a space (`--outDir ./dist`), and flag names are case-insensitive. A plugin
that needs options (`ContrastValidatorPlugin`, `DeprecationPlugin`, `NameConventionPlugin`) cannot
be named in `--plugins`; configure it in a config file.

`--outDir`, `--generators` and `--plugins` apply to a token-file run. With a config file, set them
in the config; passing them exits with an error, as does `--config` beside a token path, a flag
given twice, a value flag with no value, or an extra argument.

The token file exports its tokens as the default export or as a named `tokens` export, and may
export `themes` (an array of `theme()` layers) beside them. `.ts`, `.js`, `.mjs`, `.cjs` and `.json`
files are accepted.

## Config file

Run with no token path, `teikn` looks in the current directory for `teikn.config.ts`, then
`teikn.config.js`, then `.teiknrc.js`. `--config=<path>` names a file explicitly. The file's default
export is an object:

```typescript
// teikn.config.ts
import { Teikn } from 'teikn';

export default {
  input: './tokens.ts',
  outDir: './dist',
  generators: ['CssVars', new Teikn.generators.ScssVars({ filename: 'variables' })],
  plugins: [new Teikn.plugins.PalettePlugin({ steps: [500, 600] }), 'ColorTransformPlugin'],
};
```

| Key          | Default                          | Description                                                                         |
| ------------ | -------------------------------- | ----------------------------------------------------------------------------------- |
| `input`      | `./tokens.ts`                    | Token file, relative to the current directory                                       |
| `outDir`     | `./dist`                         | Directory to write to, relative to the current directory                            |
| `generators` | `['Json']`                       | Generator names, or instances when one needs options                                |
| `plugins`    | `[]`                             | Plugin names, or instances when one needs options                                   |
| `themes`     | the token file's `themes` export | An array of `theme()` layers; when set, the token file's `themes` export is ignored |

## validate

`teikn validate` reports what generation would reject, so it needs the same plugins and themes:
`teikn validate path/to/tokens.ts` takes `--plugins` and applies the file's `themes` export, and
`teikn validate` (or `teikn validate --config=<path>`) reads `input`, `plugins` and `themes` from
the config file. It prints each error and warning and exits 1 when there is an error.
