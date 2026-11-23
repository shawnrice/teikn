import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Teikn } from './Teikn.js';

// Runs the examples in README.md and docs/ so they cannot drift from the code.

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.resolve(ROOT, 'index.ts');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teikn-docs-'));

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const blocks = ({ file, lang }: { file: string; lang: string }) =>
  [...read(file).matchAll(/```(\w+)\n([\s\S]*?)```/g)].filter(m => m[1] === lang).map(m => m[2]!);

const block = ({ file, marker }: { file: string; marker: string }) => {
  const found = blocks({ file, lang: 'typescript' }).find(code => code.includes(marker));

  if (found === undefined) {
    throw new Error(`No typescript block in ${file} contains ${marker}`);
  }

  return found;
};

// The page's own `teikn` imports are replaced by one import of `names` from the source tree.
const runExample = ({ names, parts }: { names: string[]; parts: string[] }) => {
  const dir = fs.mkdtempSync(path.join(tmpDir, 'run-'));
  const body = parts.join('\n').replace(/^import .* from 'teikn';\n/gm, '');

  fs.writeFileSync(
    path.join(dir, 'example.ts'),
    `import { ${names.join(', ')} } from '${INDEX}';\n${body}`,
  );

  const result = spawnSync('bun', ['run', 'example.ts'], { cwd: dir, encoding: 'utf8' });

  return { dir, stdout: result.stdout, stderr: result.stderr, code: result.status };
};

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('docs: examples run', () => {
  test('api/generators.md: the opening example constructs', () => {
    const file = 'docs/api/generators.md';
    const { stderr, code } = runExample({
      names: ['Teikn'],
      parts: [block({ file, marker: 'new Teikn.generators.Dtcg()' })],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
  });

  test('api/generators.md: the preview example draws what the page says', () => {
    const file = 'docs/api/generators.md';
    const { stdout, stderr, code } = runExample({
      names: ['BoxShadow', 'Teikn', 'group'],
      parts: [
        block({ file, marker: "preview: 'shadow'" }),
        `console.log(docs.get('tokens.html').split('class="shadow-card"').length - 1);`,
        `console.log(docs.get('tokens.html').includes('class="radius-card"'));`,
        `console.log(docs.get('tokens.stories.tsx').includes('<ShadowBox'));`,
        `console.log(docs.get('tokens.stories.tsx').includes('<RadiusBox'));`,
      ],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout.trim().split('\n')).toEqual(['2', 'false', 'true', 'false']);
  });

  test('api/generators.md: lists every PreviewKind and every Storybook option', () => {
    const page = read('docs/api/generators.md');
    const names = ({ source, type }: { source: string; type: string }): string =>
      read(source).match(new RegExp(`export type ${type} =(.*?)(?:;\\n\\n|\\n} &)`, 's'))![1]!;
    const kinds = [...names({ source: 'src/Token.ts', type: 'PreviewKind' }).matchAll(/'(\w+)'/g)];
    const options = [
      ...names({ source: 'src/Generators/Storybook.ts', type: 'StorybookOpts' }).matchAll(
        /^ {2}(\w+)\?:/gm,
      ),
    ];
    const listed = page.match(/The preview kinds[^:]*:\n\n([^#]*?)\n\n/s)![1]!;

    expect(kinds.length).toBeGreaterThan(20);
    expect([...listed.matchAll(/`(\w+)`/g)].map(m => m[1])).toEqual(kinds.map(m => m[1]));
    expect(options.map(m => m[1]).toSorted()).toEqual(
      ['darkMode', 'dateFn', 'importPath', 'nameTransformer', 'storyTitle'].toSorted(),
    );

    for (const [, option] of options) {
      expect(page).toMatch(new RegExp(`^\\| \`${option}\` `, 'm'));
    }
  });

  test('guides/dtcg.md: parsed tokens generate', () => {
    const document = {
      color: {
        $type: 'color',
        brand: { primary: { $value: '#0066cc' } },
        link: { $value: '{color.brand.primary}' },
      },
    };
    const { stderr, code } = runExample({
      names: ['Teikn', 'parseDtcg', 'serializeDtcg'],
      parts: [
        `const dtcgDocument = ${JSON.stringify(document)};`,
        block({ file: 'docs/guides/dtcg.md', marker: 'parseDtcg(' }),
        'new Teikn({}).generateToStrings(tokens);',
      ],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
  });

  test('api/builders.md: the theme() examples match the groups the page defines', () => {
    const file = 'docs/api/builders.md';
    const names = ['Color', 'CssVars', 'Teikn', 'dp', 'group', 'scale', 'theme', 'tokens'];
    const groups = [
      block({ file, marker: "const colors = group('color'" }),
      block({ file, marker: "const spacing = scale('spacing'" }),
    ];
    const dark = block({ file, marker: "const dark = theme('dark', colors" });
    const examples = [
      [dark, block({ file, marker: "theme('high-contrast'" })],
      [block({ file, marker: 'const allTokens = tokens(colors, spacing)' })],
      [dark, block({ file, marker: "theme('dense'" })],
    ];

    for (const parts of examples) {
      const { stderr, code } = runExample({ names, parts: [...groups, ...parts] });
      expect(stderr).toBe('');
      expect(code).toBe(0);
    }
  });

  test('concepts.md: the theme() example runs', () => {
    const file = 'docs/concepts.md';
    const { stderr, code } = runExample({
      names: ['Color', 'group', 'theme'],
      parts: [
        block({ file, marker: "const dark = theme('dark'" }),
        block({ file, marker: "theme('high-contrast'" }),
      ],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
  });

  test('concepts.md: the Dimension results in comments are what the calls return', () => {
    const code = block({ file: 'docs/concepts.md', marker: 'spacing.toPx()' });
    const annotated = [
      ...code.matchAll(/^(?:const \w+ = )?(.+); \/\/ Dimension\((\S+), '(\w+)'\)$/gm),
    ];
    const { stdout } = runExample({
      names: ['Color', 'dp'],
      parts: [code, ...annotated.map(m => `console.log(String(${m[1]}));`)],
    });

    expect(annotated.length).toBeGreaterThan(0);
    expect(stdout.trim().split('\n')).toEqual(annotated.map(m => `${m[2]}${m[3]}`));
  });

  test('getting-started.md: the walk-through produces the CSS the page shows', () => {
    const file = 'docs/getting-started.md';
    const steps = blocks({ file, lang: 'typescript' }).filter(
      code => !code.startsWith('generators:'),
    );
    const names = ['Color', 'Teikn', 'composite', 'dp', 'group', 'scale', 'theme', 'tokens'];
    const { dir, stderr, code } = runExample({ names: [...names, 'validate'], parts: steps });

    expect(stderr).toBe('');
    expect(code).toBe(0);

    const declarations = (css: string) =>
      css
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.startsWith('--'));
    const generated = declarations(
      fs.readFileSync(path.join(dir, 'dist/tokens/tokens.css'), 'utf8'),
    );
    const documented = blocks({ file, lang: 'css' }).flatMap(declarations);

    expect(documented.length).toBeGreaterThan(0);
    expect(generated).toEqual(expect.arrayContaining(documented));
  });
});

describe('docs: generator output filenames', () => {
  const files = [
    'README.md',
    'docs/api/generators.md',
    'docs/concepts.md',
    'docs/getting-started.md',
  ];
  const lines = files.flatMap(file => read(file).split('\n'));
  const generators = Teikn.generators as unknown as Record<
    string,
    new (opts?: Record<string, unknown>) => { filenames: () => string[] }
  >;

  test('a table row lists only extensions the generator emits', () => {
    const rows = lines
      .map(line => line.match(/^\| (?:\*\*|`)(\w+)(?:\*\*|`)\s*\|([^|]+)\|/))
      .filter(row => row !== null && Object.hasOwn(generators, row[1]!));

    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      const Generator = generators[row![1]!]!;
      const emitted = [new Generator(), new Generator({ module: 'cjs' })].flatMap(g =>
        g.filenames(),
      );
      const documented = [...row![2]!.matchAll(/`\*?([^`]+)`/g)].map(m => m[1]!);
      const wrong = documented.filter(ext => !emitted.some(name => name.endsWith(ext)));

      expect({ generator: row![1], wrong }).toEqual({ generator: row![1], wrong: [] });
    }
  });

  test('a `// → a + b` comment names the files the constructor emits', () => {
    const comments = lines
      .map(line =>
        line.match(/new Teikn\.generators\.(\w+)\((?:\{ module: '(\w+)' \})?\),?\s*\/\/ → (.+)$/),
      )
      .filter(m => m !== null);

    expect(comments.length).toBeGreaterThan(0);

    for (const m of comments) {
      const generator = new generators[m![1]!]!(m![2] ? { module: m![2] } : {});
      expect(m![3]!.split(' + ')).toEqual(generator.filenames());
    }
  });

  test('generators.md names exactly the generators that reject `ext`', () => {
    const sentence = read('docs/api/generators.md').match(/^(.+) reject `ext`/m)![1]!;
    const documented = new Set([...sentence.matchAll(/`(\w+)`/g)].map(m => m[1]!));

    expect(documented.size).toBeGreaterThan(0);

    for (const [name, Generator] of Object.entries(generators)) {
      const build = () => new Generator({ ext: 'x' });

      if (documented.has(name)) {
        expect(build).toThrow('does not accept an `ext` option');
      } else {
        expect(build).not.toThrow();
      }
    }
  });

  test('prose pairs each runtime extension with its own declaration extension', () => {
    const mispaired = lines.filter(line => /\.[mc]js\b/.test(line) && /\.d\.ts\b/.test(line));

    expect(mispaired).toEqual([]);
  });
});
