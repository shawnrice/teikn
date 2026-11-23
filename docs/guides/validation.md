# Validation

Validate tokens before generation to catch common issues.

`writer.validate(tokens)` (`Teikn#validate`) checks the tokens as that `Teikn` instance will
generate them: its themes are applied as modes and its expand plugins have added their tokens. Use
it to gate a build.

```typescript
import { PalettePlugin, Teikn, group, theme } from 'teikn';

// `brand-600` does not exist until PalettePlugin generates the ramp.
const colors = group('color', { brand: '#3366cc', hover: '{brand-600}' });
const dark = theme('dark', colors, { brand: '#cc6633' });

const writer = new Teikn({
  generators: [new Teikn.generators.CssVars()],
  plugins: [new PalettePlugin({ steps: [500, 600] })],
  themes: [dark],
});

const result = writer.validate(colors);
// result.valid: boolean
// result.issues: { severity: 'error' | 'warning', token: string, message: string }[]

if (!result.valid) {
  for (const issue of result.issues) {
    console.error(`[${issue.severity}] ${issue.token}: ${issue.message}`);
  }
  process.exit(1);
}
```

`writer.transform(tokens)` and `writer.generateToStrings(tokens)` run the same check and throw when
it finds an error (pass `validate: false` to `Teikn` to skip it), so calling `writer.validate()`
yourself is for reporting warnings, or for checking without generating. The CLI equivalent is
`teikn validate` (see [CLI](./cli.md)).

## The standalone `validate()`

`validate(tokens)` checks a token array exactly as given. It knows nothing about a `Teikn` instance,
so it does not see theme overrides or the tokens an expand plugin would add, and it reports a
reference to a generated token as unresolved:

```typescript
import { validate } from 'teikn';

validate(colors).issues;
// [{ severity: 'error', token: 'hover', message: 'Unresolved reference: {brand-600}' }]
```

Use it for a token set that needs no plugins or themes.

## What is checked

Both check for:

- Missing required fields
- Duplicate names
- Unparseable colors
- Invalid references
- Circular references
- Composite token shape validation

Mode values are checked too. With `writer.validate()` that includes every theme passed to `Teikn`,
so a bad override or a circular reference introduced by a theme is caught.

For accessibility checks (contrast, minimum font size, touch targets, perceptual distance), see the
audit plugins in [Plugins](../api/plugins.md#audit-plugins-accessibility). Those report issues
without modifying tokens, the same shape `validate()` returns.
