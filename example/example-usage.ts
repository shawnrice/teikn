import * as path from 'node:path';

import { Teikn } from '../index';
import { allTokens, themes } from './raw-tokens';

// ─── Generate ────────────────────────────────────────────────

const writer = new Teikn({
  generators: [
    // Code outputs (TypeScript meta emits tokens.mjs + tokens.d.mts)
    new Teikn.generators.Json(),
    new Teikn.generators.TypeScript({ groups: true }),

    // Stylesheets
    new Teikn.generators.Scss({ groups: true }),
    new Teikn.generators.CssVars(),

    // Documentation
    new Teikn.generators.Html(),
    new Teikn.generators.Storybook(),

    // Interchange
    new Teikn.generators.Dtcg(),
  ],
  plugins: [
    new Teikn.plugins.ColorTransformPlugin({ type: 'rgba' }),
    new Teikn.plugins.ScssQuoteValuePlugin(),
  ],
  themes,
  outDir: path.resolve(import.meta.dirname!, 'dist'),
});

// ─── Validate first, with the themes and plugins applied ────

const result = writer.validate(allTokens);
if (!result.valid) {
  console.error('Token validation failed:');
  result.issues.forEach(i => console.error(`  [${i.severity}] ${i.token}: ${i.message}`));
  process.exit(1);
}

await writer.transform(allTokens);
