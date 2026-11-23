import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

import { composite, dp, tokens as tokenSet } from '../builders.js';
import { testOpts } from '../fixtures/testOpts.js';
import { tokenSet1 } from '../fixtures/tokenSet1.js';
import { Teikn } from '../Teikn.js';
import type { Token } from '../Token.js';
import { Color } from '../TokenTypes/Color/index.js';
import { TypeScript } from './TypeScript.js';
import { TypeScriptDeclarations as Generator } from './TypeScriptDeclarations.js';

const fixedDate = () => 'Mon Jan 01 2024 12:00:00';

describe('TypeScriptDeclarations generator', () => {
  test('It matches the snapshot', () => {
    expect(new Generator(testOpts).generate(tokenSet1)).toMatchSnapshot();
  });

  test('it generates group type declarations when groups: true', () => {
    const tokens: Token[] = [
      { name: 'colorPrimary', type: 'color', value: 'aliceblue' },
      { name: 'colorSecondary', type: 'color', value: 'rgb(102 205 170)' },
      { name: 'spacingSm', type: 'spacing', value: '4px' },
    ];
    expect(new Generator({ ...testOpts, groups: true }).generate(tokens)).toMatchSnapshot();
  });

  test('group accessors widen their return to the primitive type', () => {
    const tokens: Token[] = [
      { name: 'zIndexModal', type: 'z-index', value: 400 },
      { name: 'zIndexToast', type: 'z-index', value: 500 },
      { name: 'colorPrimary', type: 'color', value: '#0066cc' },
    ];
    const out = new Generator({ ...testOpts, groups: true }).generate(tokens);
    // A numeric group returns `number` — not `string`, not a literal union.
    expect(out).toContain("export declare const zIndex: (name: 'modal' | 'toast') => number;");
    expect(out).not.toContain('=> 400');
    // A string group returns `string`.
    expect(out).toContain("export declare const color: (name: 'primary') => string;");
    // The tokens object still carries precise literals for static access.
    expect(out).toContain('readonly zIndexModal: 400;');
    expect(out).toContain("readonly colorPrimary: '#0066cc';");
  });

  test('describe includes group accessor usage when groups enabled', () => {
    const info = new Generator({ dateFn: fixedDate, groups: true }).describe();
    expect(info.format).toBe('TypeScript Declarations');
    expect(info.usage).toContain("color('primary')");
  });

  test('describe without groups does not include group accessor usage', () => {
    const info = new Generator({ dateFn: fixedDate }).describe();
    expect(info.format).toBe('TypeScript Declarations');
    expect(info.usage).not.toContain("color('primary')");
  });

  test('tokenUsage returns group accessor with groups', () => {
    const usage = new Generator({ groups: true }).tokenUsage({
      name: 'colorPrimary',
      type: 'color',
      value: '#ff0000',
    });
    expect(usage).toBe("color('primary')");
  });

  test('tokenUsage returns tokens.name without groups', () => {
    const usage = new Generator({}).tokenUsage({
      name: 'colorPrimary',
      type: 'color',
      value: '#ff0000',
    });
    expect(usage).toBe('tokens.colorPrimary');
  });

  test('combinator includes group declarations with groups', () => {
    const output = new Generator({ dateFn: fixedDate, groups: true }).generate([
      { name: 'primary', type: 'color', value: '#ff0000', group: 'color' },
    ]);
    expect(output).toContain('export declare const color:');
  });

  test('emits modes type when tokens have modes', () => {
    const tokens: Token[] = [
      { name: 'colorSurface', type: 'color', value: '#ffffff', modes: { dark: '#1a1a1a' } },
    ];
    const output = new Generator({ dateFn: fixedDate }).generate(tokens);
    expect(output).toContain('export declare const modes: {');
    expect(output).toContain('readonly dark: {');
    expect(output).toContain("readonly colorSurface?: '#1a1a1a';");
    expect(output).not.toContain('Partial<typeof tokens>');
  });

  test('omits modes type when no tokens have modes', () => {
    const tokens: Token[] = [{ name: 'colorSurface', type: 'color', value: '#ffffff' }];
    const output = new Generator({ dateFn: fixedDate }).generate(tokens);
    expect(output).not.toContain('modes');
  });

  test('quotes transformed keys that are not valid identifiers', () => {
    const output = new Generator({
      dateFn: fixedDate,
      nameTransformer: (name: string) => name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(),
    }).generate([{ name: 'colorPrimary', type: 'color', value: '#ffffff' }]);

    expect(output).toContain("'color-primary': '#ffffff'");
  });
});

describe('TypeScriptDeclarations: literal types (default)', () => {
  const gen = new Generator({ dateFn: fixedDate });

  test('string values become literal string types', () => {
    const output = gen.generate([{ name: 'primary', type: 'color', value: '#0066cc' }]);
    expect(output).toContain("readonly primary: '#0066cc';");
  });

  test('number values become literal number types', () => {
    const output = gen.generate([{ name: 'opacity', type: 'number', value: 0.5 }]);
    expect(output).toContain('readonly opacity: 0.5;');
  });

  test('boolean values become literal boolean types', () => {
    // `boolean` is not part of `TokenValue` (by design — design tokens are
    // strings/numbers/first-class value objects). The generator handles it
    // robustly anyway; cast to skip the type check for this edge case.
    const output = gen.generate([
      { name: 'enabled', type: 'boolean', value: true as unknown as string },
    ]);
    expect(output).toContain('readonly enabled: true;');
  });

  test('null values become the literal null type', () => {
    const output = gen.generate([{ name: 'empty', type: 'any', value: null as unknown as string }]);
    expect(output).toContain('readonly empty: null;');
    expect(output).not.toContain('readonly empty: object;');
  });

  test('composite fields carry readonly', () => {
    const output = gen.generate([
      { name: 'heading', type: 'typography', value: { fontFamily: 'Inter', fontSize: '16px' } },
    ]);
    expect(output).toContain("readonly fontFamily: 'Inter'");
    expect(output).toContain("readonly fontSize: '16px'");
  });

  test('top-level tokens declaration uses `export declare const` with readonly fields', () => {
    const output = gen.generate([{ name: 'primary', type: 'color', value: '#0066cc' }]);
    expect(output).toContain('export declare const tokens: {');
    expect(output).toContain("readonly primary: '#0066cc';");
  });
});

describe('TypeScriptDeclarations: loose mode', () => {
  const gen = new Generator({ dateFn: fixedDate, loose: true });

  test('string values widen to string', () => {
    const output = gen.generate([{ name: 'primary', type: 'color', value: '#0066cc' }]);
    expect(output).toContain('readonly primary: string;');
    expect(output).not.toContain('"#0066cc"');
  });

  test('number values widen to number', () => {
    const output = gen.generate([{ name: 'opacity', type: 'number', value: 0.5 }]);
    expect(output).toContain('readonly opacity: number;');
  });

  test('boolean values widen to boolean', () => {
    const output = gen.generate([{ name: 'enabled', type: 'boolean', value: true }]);
    expect(output).toContain('readonly enabled: boolean;');
  });

  test('composite fields also widen', () => {
    const output = gen.generate([
      { name: 'heading', type: 'typography', value: { fontFamily: 'Inter', fontSize: '16px' } },
    ]);
    expect(output).toContain('readonly fontFamily: string');
    expect(output).toContain('readonly fontSize: string');
  });
});

describe('a token type that would end the JSDoc comment', () => {
  test.each([
    ['a*/b', '   *  Type: a*\\/b\n   */'],
    ['a\nb', '   *  Type: a\n   *  b\n   */'],
    ['font-size', '   *  Type: font-size\n   */'],
  ])('%j is written inside the comment', (type, expected) => {
    const set: Token[] = [{ name: 'k', type, value: 'v' }];

    expect(new Generator(testOpts).generate(set)).toContain(expected);
  });
});

describe('a number with no literal type', () => {
  test.each([NaN, Infinity, -Infinity])('%p is declared as number', value => {
    const set: Token[] = [{ name: 'a', type: 'z', value, modes: { dark: value } }];
    const out = new Generator(testOpts).generate(set);

    expect(out).toContain('  readonly a: number;');
    expect(out).toContain('    readonly a?: number;');
    expect(out).not.toContain(String(value));
  });

  test('a finite number keeps its literal type', () => {
    const set: Token[] = [{ name: 'a', type: 'z', value: -1.5 }];

    expect(new Generator(testOpts).generate(set)).toContain('  readonly a: -1.5;');
  });
});

describe('group accessor names', () => {
  test('a type that is an identifier outside ASCII is accepted', () => {
    const set: Token[] = [{ name: 'größe-klein', type: 'größe', value: '4px' }];

    expect(new Generator({ ...testOpts, groups: true }).generate(set)).toContain(
      "export declare const größe: (name: 'klein') => string;",
    );
  });

  test('a type named `then` is rejected with groups', () => {
    const set: Token[] = [{ name: 'then-a', type: 'then', value: '1px' }];

    expect(() => new Generator({ ...testOpts, groups: true }).generate(set)).toThrow(
      'makes the module a thenable',
    );
  });
});

describe('usage snippet', () => {
  test.each([
    ['esm', './tokens.mjs'],
    ['cjs', './tokens.cjs'],
  ] as const)('a %s declaration file imports the module it declares', (module, path) => {
    const { usage } = new Generator({ module, groups: true }).describe();

    expect(usage).toContain(`import { tokens } from '${path}';`);
    expect(usage).toContain(`import { color } from '${path}';`);
    expect(usage).not.toContain('./tokens.js');
  });
});

describe('nested values in a plain composite (M14)', () => {
  const set = tokenSet(
    composite('typography', {
      body: {
        fontFamily: ['Inter', 'sans-serif'],
        fontSize: dp(16),
        color: new Color(0, 0, 0, 0.5),
        lineHeight: 1.5,
      },
    }),
  );
  const emit = (opts: { module?: 'esm' | 'cjs'; loose?: boolean }): Map<string, string> =>
    new Teikn({ generators: [new TypeScript({ ...testOpts, ...opts })] }).generateToStrings(set);

  test('an array field is a readonly tuple and a first-class field its printed literal', () => {
    const dts = emit({}).get('tokens.d.mts')!;

    expect(dts).toContain("readonly fontFamily: readonly ['Inter', 'sans-serif'];");
    expect(dts).toContain("readonly fontSize: '1rem';");
    expect(dts).toContain("readonly color: 'rgb(0 0 0 / 0.5)';");
    expect(dts).not.toContain('object');
  });

  test('loose widens them to readonly string[] and string', () => {
    const dts = emit({ loose: true }).get('tokens.d.mts')!;

    expect(dts).toContain('readonly fontFamily: readonly string[];');
    expect(dts).toContain('readonly fontSize: string;');
    expect(dts).not.toContain('object');
  });

  test.each(['esm', 'cjs'] as const)(
    'the %s declarations type-check against the runtime module',
    async module => {
      const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'teikn-m14-'));
      const jsFile = module === 'cjs' ? 'tokens.cjs' : 'tokens.mjs';
      const checkFile = module === 'cjs' ? 'check.cts' : 'check.mts';

      for (const [file, content] of emit({ module })) {
        fs.writeFileSync(nodePath.join(dir, file), content);
      }

      // The literal the module holds, taken from the emitted source itself.
      const literal = /typographyBody: (\{.*\}),/.exec(
        fs.readFileSync(nodePath.join(dir, jsFile), 'utf8'),
      )![1]!;
      const importLine =
        module === 'cjs'
          ? `import mod = require('./${jsFile}');\nconst { tokens } = mod;`
          : `import { tokens } from './${jsFile}';`;

      fs.writeFileSync(
        nodePath.join(dir, checkFile),
        [
          importLine,
          `const rt = ${literal} as const;`,
          `const a: (typeof tokens)['typographyBody'] = rt;`,
          `const b: typeof rt = tokens.typographyBody;`,
          'export { a, b };',
        ].join('\n'),
      );

      const { stdout, status } = spawnSync(
        fileURLToPath(new URL('../../node_modules/.bin/tsc', import.meta.url)),
        ['--noEmit', '--strict', '--module', 'node16', '--moduleResolution', 'node16'].concat([
          '--target',
          'es2022',
          '--types',
          '',
          '--pretty',
          'false',
          checkFile,
        ]),
        { cwd: dir },
      );
      fs.rmSync(dir, { recursive: true, force: true });

      expect(String(stdout)).toBe('');
      expect(status).toBe(0);
    },
    30_000,
  );
});

describe('option validation', () => {
  test('rejects `ext`, which the module format decides', () => {
    expect(() => new Generator({ ext: 'd.ts' } as never)).toThrow(
      'TypeScriptDeclarations does not accept an `ext` option',
    );
  });

  test('an invalid `module` is named as such', () => {
    expect(() => new Generator({ module: 'umd' } as never)).toThrow(
      'TypeScriptDeclarations: invalid `module` value "umd". Expected "esm" or "cjs".',
    );
  });

  test.each(['a.d.mts', 'a.d.ts', 'a.mjs', 'a.js'])(
    'rejects the filename %s, which already has an extension',
    filename => {
      expect(() => new Generator({ filename })).toThrow(
        `TypeScriptDeclarations: filename "${filename}" already has an extension. Pass the base name`,
      );
    },
  );

  test('a dotted base name is still accepted', () => {
    expect(new Generator({ filename: 'design.tokens' }).file).toBe('design.tokens.d.mts');
  });
});
