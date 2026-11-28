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
  // `[^;]` lets an import that spans lines go too.
  const body = parts.join('\n').replace(/^import [^;]* from 'teikn';\n/gm, '');

  // A `teikn` import left in would run the sample against whatever package
  // the runtime resolves that name to, not this source tree.
  if (/from 'teikn/.test(body)) {
    throw new Error(`runExample: a 'teikn' import was left in the example:\n${body}`);
  }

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

const CLI = path.resolve(ROOT, 'src/cli.ts');

// Lines of `text` that declare a CSS custom property or a SCSS variable.
const declarations = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(line => /^(--|\$)[\w-]+: /.test(line));

const shownIn = ({ file, lang }: { file: string; lang: string }) =>
  blocks({ file, lang }).flatMap(declarations);

// Appended to an example: prints every file `generators` produce for `tokens`.
const emit = ({ tokens, generators, rest = '' }: Record<string, string>) =>
  `for (const out of new Teikn({ generators: [${generators}]${rest} }).generateToStrings(${tokens}).values()) { console.log(out); }`;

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

    const generated = declarations(
      fs.readFileSync(path.join(dir, 'dist/tokens/tokens.css'), 'utf8'),
    );
    const shown = shownIn({ file, lang: 'css' });

    expect(shown.length).toBeGreaterThan(0);
    expect(generated).toEqual(expect.arrayContaining(shown));
  });

  test('getting-started.md, api/generators.md: the literal type named is the one emitted', () => {
    const steps = blocks({ file: 'docs/getting-started.md', lang: 'typescript' }).filter(
      code => !code.startsWith('generators:'),
    );
    const { stdout } = runExample({
      names: ['Color', 'Teikn', 'composite', 'dp', 'group', 'scale', 'theme', 'tokens'],
      parts: [
        ...steps,
        emit({ tokens: 'allTokens', generators: 'new Teikn.generators.TypeScriptDeclarations()' }),
      ],
    });

    for (const file of ['docs/getting-started.md', 'docs/api/generators.md']) {
      const claim = read(file).match(/`tokens\.(\w+)` is typed as the\s+literal\s+`([^`]+)`/);

      expect(claim).not.toBeNull();
      expect(stdout).toContain(`readonly ${claim![1]}: ${claim![2]};`);
    }
  });

  test('guides/validation.md: writer.validate() passes what validate() alone rejects', () => {
    const file = 'docs/guides/validation.md';
    const standalone = block({ file, marker: 'validate(colors).issues' });
    const quoted = standalone.match(/^\/\/ (\[.+\])$/m);
    const { stdout, stderr, code } = runExample({
      names: ['PalettePlugin', 'Teikn', 'group', 'theme', 'validate'],
      parts: [
        block({ file, marker: 'writer.validate(colors)' }),
        'console.log(JSON.stringify(result));',
        standalone,
        'console.log(JSON.stringify(validate(colors).issues));',
        'writer.generateToStrings(colors);',
      ],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout.trim().split('\n')).toEqual([
      '{"valid":true,"issues":[]}',
      JSON.stringify(new Function(`return ${quoted![1]}`)()),
    ]);
  });

  test('api/plugins.md: expand plugins passed to Teikn generate themed tokens', () => {
    const file = 'docs/api/plugins.md';
    const { dir, stderr, code } = runExample({
      names: [
        'ClampPlugin',
        'ColorBlindnessPlugin',
        'PalettePlugin',
        'ReducedMotionPlugin',
        'Teikn',
        'group',
        'theme',
        'tokens',
      ],
      parts: [
        `const colors = group('color', { primary: '#3366cc', hover: '{primary-700}' });`,
        `const dark = theme('dark', colors, { primary: '#cc6633' });`,
        `const spacing = group('spacing', { sm: '8px' });`,
        `const fontSizes = group('fontSize', { 100: '12px', 700: '32px' });`,
        block({ file, marker: 'plugins: [palette, motion, clamp, cbSim]' }),
      ],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);

    const [, themed = ''] = fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8').split('[data-');

    expect(themed).toContain('--color-primary-700:');
    expect(themed).toContain('--color-hover:');
    expect(read(file)).not.toContain('.expand(allTokens)');
  });

  test('api/plugins.md: the custom transform receives a Color and prints what the page shows', () => {
    const code = block({ file: 'docs/api/plugins.md', marker: 'class DarkenPlugin' });
    const { stdout, stderr } = runExample({
      names: ['Color', 'Teikn', 'group', 'type Token'],
      parts: [code, 'console.log([...css.values()][0]);'],
    });
    const shown = declarations(code.replace(/^\/\/ /gm, ''));

    expect(stderr).toBe('');
    expect(shown.length).toBe(2);
    expect(declarations(stdout)).toEqual(shown);
  });

  test('concepts.md: the CSS and SCSS shown are what the examples generate', () => {
    const file = 'docs/concepts.md';
    const all = 'tokens(durations, easings, transitions, colors)';
    const { stdout, stderr } = runExample({
      names: [
        'Color',
        'CubicBezier',
        'Duration',
        'Teikn',
        'Transition',
        'group',
        'theme',
        'tokens',
      ],
      parts: [
        block({ file, marker: "const durations = group('duration'" }),
        block({ file, marker: "const easings = group('timing'" }),
        block({ file, marker: "const dark = theme('dark'" }),
        emit({
          tokens: all,
          generators: 'new Teikn.generators.CssVars()',
          rest: ', themes: [dark]',
        }),
        emit({
          tokens: all,
          generators: 'new Teikn.generators.ScssVars()',
          rest: ', themes: [dark]',
        }),
      ],
    });
    const shown = [...shownIn({ file, lang: 'css' }), ...shownIn({ file, lang: 'scss' })];

    expect(stderr).toBe('');
    expect(shown.length).toBeGreaterThan(8);
    expect(declarations(stdout)).toEqual(expect.arrayContaining(shown));
    expect(read(file)).not.toContain('after_ stringification');
  });

  test('recipes/composition.md: the CSS and the stagger delays shown are what the code produces', () => {
    const file = 'docs/recipes/composition.md';
    const stagger = block({ file, marker: 'const staggered =' });
    const delays = [...stagger.matchAll(/^\/\/ (\S+) → (\S+)$/gm)];
    const { stdout, stderr } = runExample({
      names: [
        'BoxShadow',
        'BoxShadowList',
        'Color',
        'CubicBezier',
        'Duration',
        'Teikn',
        'Transition',
      ].concat(['group', 'tokens']),
      parts: [
        block({ file, marker: '// Primitive tokens' }).replace(
          /^import \{[^}]*\} from 'teikn';\n/,
          '',
        ),
        block({ file, marker: 'sm: new BoxShadow({ offsetY: 1' }),
        emit({
          tokens: 'tokens(durations, easings, transitions, colors, shadows)',
          generators: 'new Teikn.generators.CssVars()',
        }),
        `{ ${stagger}\n${delays.map(m => `console.log('delay ' + String(${m[1]}));`).join('\n')} }`,
      ],
    });
    const shown = shownIn({ file, lang: 'css' });

    expect(stderr).toBe('');
    expect(shown.length).toBe(11);
    expect(declarations(stdout)).toEqual(expect.arrayContaining(shown));
    expect(delays.length).toBe(3);
    expect(stdout.match(/^delay .+$/gm)).toEqual(delays.map(m => `delay ${m[2]}`));

    const names = new Set(declarations(stdout).map(line => line.split(':')[0]!));
    const cited = [...read(file).matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]!);

    expect(cited.filter(name => name !== '--name' && !names.has(name))).toEqual([]);
  });

  test('api/builders.md: the link table and prose name the variables that are emitted', () => {
    const file = 'docs/api/builders.md';
    const linked = block({ file, marker: "ref('neutral50', { link: true })" });
    const generators =
      'new Teikn.generators.CssVars(), new Teikn.generators.ScssVars({ filename: "v" })';
    const run = (code: string) =>
      runExample({
        names: ['Teikn', 'group', 'ref'],
        parts: [code, emit({ tokens: 'colors', generators })],
      }).stdout;
    const outputs = [run(linked.replace(', { link: true }', '')), run(linked)];
    const rows = read(file)
      .split('\n')
      .filter(line => /^\| (CssVars|ScssVars) /.test(line))
      .map(line => [...line.matchAll(/`([^`]+)`/g)].map(m => m[1]!));

    expect(rows.map(row => row.length)).toEqual([2, 2]);

    for (const row of rows) {
      row.forEach((cell, i) => expect(outputs[i]).toContain(cell));
    }

    const cited = [...read(file).matchAll(/`(--color-neutral[\w-]*)`/g)].map(m => m[1]!);

    expect(cited.length).toBeGreaterThan(0);
    expect(cited.filter(name => !outputs[1]!.includes(`${name}:`))).toEqual([]);
  });

  test('guides/cli.md: the config sample runs under each discovery name, and every flag listed parses', () => {
    const file = 'docs/guides/cli.md';
    const config = block({ file, marker: 'export default {' }).replace("'teikn'", `'${INDEX}'`);
    const discovery = [...new Set(read(file).match(/`(teikn\.config|\.teiknrc)\.\w+`/g))].map(
      name => name.slice(1, -1),
    );
    const cli = ({ cwd, args }: { cwd: string; args: string[] }) =>
      spawnSync('bun', ['run', CLI, ...args], { cwd, encoding: 'utf8' });

    expect(discovery).toEqual(['teikn.config.ts', 'teikn.config.js', '.teiknrc.js']);

    for (const name of discovery) {
      const cwd = fs.mkdtempSync(path.join(tmpDir, 'cli-'));

      fs.writeFileSync(path.join(cwd, name), config);
      fs.writeFileSync(
        path.join(cwd, 'tokens.ts'),
        `import { group } from '${INDEX}';\nexport default group('color', { brand: '#3366cc', hover: '{brand-600}' });\n`,
      );

      const result = cli({ cwd, args: [] });

      expect(result.stderr).toBe('');
      expect(result.stdout).toContain(`Config: ${name}`);
      expect(fs.readdirSync(path.join(cwd, 'dist')).toSorted()).toEqual([
        'tokens.css',
        'variables.scss',
      ]);
      expect(cli({ cwd, args: ['validate'] }).stdout).toContain('No issues found');
    }

    const flags = [...new Set(read(file).match(/(?<![\w-])--?[a-zA-Z][\w-]*/g))];
    const unknown = flags.filter(flag =>
      cli({ cwd: tmpDir, args: [flag] }).stderr.includes('Unknown flag'),
    );

    expect(flags).toEqual(expect.arrayContaining(['--config', '--outDir', '--watch', '-w', '-h']));
    expect(unknown).toEqual([]);
  });
});

describe('example/', () => {
  test('package.json points at files the example generates', () => {
    const pkg = JSON.parse(read('example/package.json'));
    const emitted = new Teikn.generators.TypeScript().filenames().map(name => `dist/${name}`);

    expect(pkg.module).toBeUndefined();
    expect(pkg.typings).toBeUndefined();
    expect(emitted).toEqual([pkg.main, pkg.types]);

    for (const script of Object.values<string>(pkg.scripts)) {
      const [bin, target] = script.split(' ');

      expect(bin === 'node' && target!.endsWith('.ts')).toBe(false);
    }
  });

  test('README.md: the snippets generate', () => {
    const [define, generate] = blocks({ file: 'example/README.md', lang: 'js' });
    const { dir, stderr, code } = runExample({
      names: ['Color', 'Teikn', 'group', 'ref', 'theme', 'tokens'],
      parts: [define!.replace(/^export /gm, ''), generate!.replace(/^import .*\n/gm, '')],
    });

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(fs.readdirSync(path.join(dir, 'dist')).toSorted()).toEqual(
      ['tokens.css', 'tokens.d.mts', 'tokens.json', 'tokens.mjs', 'tokens.scss'].toSorted(),
    );
  });
});

describe('docs: generator output filenames', () => {
  const files = [
    'README.md',
    'docs/api/generators.md',
    'docs/concepts.md',
    'docs/getting-started.md',
    'example/README.md',
    'example/example-usage.js',
    'example/example-usage.ts',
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
