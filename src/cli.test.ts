import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// ─── Helpers ─────────────────────────────────────────────────

const CLI = path.resolve(__dirname, 'cli.ts');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.resolve(ROOT, 'index.ts');

const spawnIn = ({ cwd, bin, args }: { cwd: string; bin: string; args: string[] }) => {
  const result = spawnSync(bin, args, {
    cwd,
    encoding: 'utf-8' as BufferEncoding,
    timeout: 30_000,
    env: { ...process.env, NO_COLOR: '1' },
  });

  return {
    stdout: result.stdout?.toString() ?? '',
    stderr: result.stderr?.toString() ?? '',
    code: result.status ?? 1,
  };
};

const run = (...args: string[]) => spawnIn({ cwd: ROOT, bin: 'bun', args: ['run', CLI, ...args] });

// ─── Built-in commands ───────────────────────────────────────

describe('cli: help', () => {
  test('prints usage info', () => {
    const { stdout, code } = run('help');
    expect(code).toBe(0);
    expect(stdout).toContain('Teikn');
    expect(stdout).toContain('Commands:');
    expect(stdout).toContain('Flags:');
  });

  test('--help and -h print the full help and exit 0', () => {
    for (const flag of ['--help', '-h']) {
      const { stdout, code } = run(flag);
      expect(code).toBe(0);
      expect(stdout).toContain('Commands:');
      expect(stdout).toContain('Flags:');
    }
  });
});

describe('cli: help only advertises commands that exist', () => {
  test('every advertised command is recognized', () => {
    const advertised = [...run('help').stdout.matchAll(/^\* ([a-z]+) /gm)]
      .map(m => m[1]!)
      .filter(name => name !== 'bun');

    expect(advertised).toEqual(['help', 'version', 'list', 'validate']);

    for (const name of advertised) {
      expect(run(name).stderr).not.toContain('File not found');
    }
  });
});

describe('cli: version', () => {
  test('prints version string', () => {
    const { stdout, code } = run('version');
    expect(code).toBe(0);
    expect(stdout).toMatch(/Teikn v\d+\.\d+\.\d+/);
  });
});

describe('cli: list', () => {
  test('list generators shows available generators', () => {
    const { stdout, code } = run('list', 'generators');
    expect(code).toBe(0);
    expect(stdout).toContain('Available Generators:');
    expect(stdout).toContain('CssVars');
    expect(stdout).toContain('Scss');
    expect(stdout).toContain('Json');
    expect(stdout).toContain('JavaScript');
  });

  test('list plugins shows available plugins', () => {
    const { stdout, code } = run('list', 'plugins');
    expect(code).toBe(0);
    expect(stdout).toContain('Available Plugins:');
    expect(stdout).toContain('ColorTransformPlugin');
    expect(stdout).toContain('NameConventionPlugin');
  });

  test('list without argument is a usage error', () => {
    const { stderr, code } = run('list');
    expect(code).toBe(2);
    expect(stderr).toContain('generators | plugins');
  });
});

// ─── Validation ──────────────────────────────────────────────

describe('cli: validate', () => {
  test('validates example tokens successfully', () => {
    const { stdout, code } = run('validate', 'example/raw-tokens.ts');
    expect(code).toBe(0);
    expect(stdout).toContain('No issues found');
  });

  test('exits with error for missing file', () => {
    const { stderr, code } = run('validate', 'nonexistent.ts');
    expect(code).toBe(1);
    expect(stderr).toContain('File not found: nonexistent.ts');
  });

  test.each([
    ['validate', 'example/raw-tokens.ts', '--outDir=out'],
    ['validate', 'example/raw-tokens.ts', '--generators=Json'],
    ['validate', 'example/raw-tokens.ts', '--watch'],
    ['validate', 'example/raw-tokens.ts', '--dry-run'],
    ['list', '--dry-run'],
  ])('%s rejects a flag it would ignore: %s %s', (...argv) => {
    const { stderr, code } = run(...argv);
    expect(code).toBe(2);
    expect(stderr).toContain(`${argv.at(-1)!.split('=')[0]} has no effect on \`${argv[0]}\``);
  });

  test('validate without a path is a usage error', () => {
    const { stderr, code } = run('validate');
    expect(code).toBe(2);
    expect(stderr).toContain('validate path/to/tokens');
  });
});

// ─── Token generation ────────────────────────────────────────

describe('cli: generate', () => {
  const tmpDir = path.join(os.tmpdir(), `teikn-cli-test-${Date.now()}`);

  beforeAll(() => {
    fs.mkdirSync(tmpDir, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('generates tokens from example file with default generator', () => {
    const outDir = path.join(tmpDir, 'default-gen');
    const { stdout, code } = run('example/raw-tokens.ts', `--outDir=${outDir}`);
    expect(code).toBe(0);
    expect(stdout).toContain('Tokens generated successfully!');

    // Default generator is Json
    const jsonFile = path.join(outDir, 'tokens.json');
    expect(fs.existsSync(jsonFile)).toBe(true);

    const json = JSON.parse(fs.readFileSync(jsonFile, 'utf-8'));
    expect(Object.keys(json).length).toBeGreaterThan(0);
  });

  test('generates with specific generators', () => {
    const outDir = path.join(tmpDir, 'multi-gen');
    const { stdout, code } = run(
      'example/raw-tokens.ts',
      `--outDir=${outDir}`,
      '--generators="CssVars,Json"',
    );
    expect(code).toBe(0);
    expect(stdout).toContain('Tokens generated successfully!');

    expect(fs.existsSync(path.join(outDir, 'tokens.css'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'tokens.json'))).toBe(true);
  });

  test('CSS output contains valid dimension values', () => {
    const outDir = path.join(tmpDir, 'css-check');
    run('example/raw-tokens.ts', `--outDir=${outDir}`, '--generators="CssVars"');
    const css = fs.readFileSync(path.join(outDir, 'tokens.css'), 'utf-8');

    expect(css).toContain(':root {');
    expect(css).not.toContain('[object Object]');
    // No empty CSS values
    expect(css).not.toMatch(/--[\w-]+:\s*;/);
  });

  test('JSON output has correct token structure', () => {
    const outDir = path.join(tmpDir, 'json-check');
    run('example/raw-tokens.ts', `--outDir=${outDir}`, '--generators="Json"');
    const json = JSON.parse(fs.readFileSync(path.join(outDir, 'tokens.json'), 'utf-8'));

    // Tokens should have value and type
    const firstKey = Object.keys(json)[0]!;
    expect(json[firstKey]).toHaveProperty('value');
    expect(json[firstKey]).toHaveProperty('type');

    // No values should be empty strings
    for (const [_key, token] of Object.entries(json) as [string, any][]) {
      expect(token.value).not.toBe('');

      if (typeof token.value === 'string') {
        expect(token.value).not.toBe('[object Object]');
      }
    }
  });

  test('--dry-run shows output without writing files', () => {
    const dryDir = path.join(tmpDir, 'dry');
    const { stdout, code } = run('example/raw-tokens.ts', `--outDir=${dryDir}`, '--dry-run');
    expect(code).toBe(0);
    expect(stdout).toContain('Dry run');
    expect(fs.existsSync(dryDir)).toBe(false);
  });
});

// ─── Error handling ──────────────────────────────────────────

describe('cli: error handling', () => {
  test('exits with error for unsupported file extension', () => {
    const { stderr, code } = run('tokens.xyz');
    expect(code).not.toBe(0);
    expect(stderr).toContain('unsupported');
  });

  test('exits with error for nonexistent file', () => {
    const { stderr: _stderr, code } = run('nonexistent-file.ts');
    expect(code).not.toBe(0);
  });

  test('no arguments shows usage', () => {
    const { stdout: _stdout, code } = run();
    expect(code).toBe(2);
  });
});

// ─── Flags, modes and module shapes ──────────────────────────

describe('cli: flags and module shapes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teikn-cli-flags-'));
  const write = (name: string, content: string) => {
    const file = path.join(tmpDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);

    return file;
  };

  const tokens = write(
    'tokens.ts',
    `import { group } from '${INDEX}';
export default group('fontSize', { tiny: '8px' });
`,
  );

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('config mode rejects --outDir, --generators and --plugins', () => {
    write('cfg/tokens.ts', `export { default } from '../tokens.ts';\n`);
    write(
      'cfg/teikn.config.ts',
      `export default { input: './tokens.ts', outDir: './out', generators: ['Json'] };\n`,
    );
    const cwd = path.join(tmpDir, 'cfg');

    for (const flag of ['--outDir=flagout', '--generators=CssVars', '--plugins=']) {
      const { stderr, code } = spawnIn({ cwd, bin: 'bun', args: ['run', CLI, flag] });
      expect(code).toBe(2);
      expect(stderr).toContain(flag.split('=')[0]!);
    }

    expect(fs.existsSync(path.join(cwd, 'out'))).toBe(false);
    expect(spawnIn({ cwd, bin: 'bun', args: ['run', CLI, '--dry-run'] }).code).toBe(0);
  });

  test('--config beside a token path is rejected', () => {
    const { stderr, code } = run(tokens, '--config=nope.ts', '--dry-run');
    expect(code).toBe(2);
    expect(stderr).toContain('--config');
  });

  test('a repeated value flag is rejected', () => {
    const { stderr, code } = run(tokens, '--generators=CssVars', '--generators=Json', '--dry-run');
    expect(code).toBe(2);
    expect(stderr).toContain('--generators');
  });

  test('an extra positional argument is rejected', () => {
    const { stderr, code } = run(tokens, 'example/raw-tokens.ts', '--dry-run');
    expect(code).toBe(2);
    expect(stderr).toContain('example/raw-tokens.ts');
  });

  test('a named `tokens` export wins over an unrelated default export', () => {
    const file = write(
      'named-with-default.ts',
      `import { group } from '${INDEX}';
export const tokens = group('color', { primary: '#0066cc' });
export default { name: 'my design system' };
`,
    );
    const { stdout, code } = run(file, '--dry-run');
    expect(code).toBe(0);
    expect(stdout).toContain('tokens.json');
  });

  test('list plugins omits PrefixTypePlugin, which Teikn rejects', () => {
    expect(run('list', 'plugins').stdout).not.toContain('PrefixTypePlugin');
  });

  test('--dry-run prints the audit warnings a real run prints', () => {
    const flags = ['--plugins=MinFontSizePlugin', `--outDir=${path.join(tmpDir, 'audit')}`];
    const warning = '[WARN] tiny: Font size 8px';

    expect(run(tokens, ...flags).stderr).toContain(warning);
    expect(run(tokens, ...flags, '--dry-run').stderr).toContain(warning);
  });

  test('validate applies the `themes` export', () => {
    const file = write(
      'theme-bad.ts',
      `import { group, theme } from '${INDEX}';
const colors = group('color', { primary: '#0066cc', surface: '#ffffff' });
export const themes = [theme('dark', colors, { surface: '{nope}' })];
export default colors;
`,
    );
    const { stdout, stderr, code } = run('validate', file);
    expect(code).toBe(1);
    expect(stdout).toContain('[ERROR] surface: [mode "dark"]');
    expect(stdout).toContain('{nope}');
    expect(stderr).not.toContain('Token validation failed');
  });

  describe('validate sees the plugins and themes generation uses', () => {
    const ramp = write(
      'ramp/tokens.ts',
      `import { group } from '${INDEX}';
export default group('color', { brand: '#36c', hover: '{brand-600}' });
`,
    );
    const cwd = path.dirname(ramp);
    const validate = (...args: string[]) =>
      spawnIn({ cwd, bin: 'bun', args: ['run', CLI, 'validate', ...args] });

    test('--plugins resolves a reference to a generated ramp step', () => {
      expect(validate('tokens.ts').stdout).toContain('Unresolved reference: {brand-600}');

      const { stdout, code } = validate('tokens.ts', '--plugins=PalettePlugin');
      expect(stdout).toContain('No issues found');
      expect(code).toBe(0);
      expect(run(ramp, '--plugins=PalettePlugin', '--dry-run').code).toBe(0);
    });

    test('--config and a discovered config supply input, plugins and themes', () => {
      write(
        'ramp/custom.config.ts',
        `import { PalettePlugin } from '${INDEX}';
export default { plugins: [new PalettePlugin({ steps: [600] })] };
`,
      );
      const explicit = validate('--config=custom.config.ts');
      expect(explicit.stdout).toContain('No issues found');
      expect(explicit.code).toBe(0);

      write(
        'ramp/teikn.config.ts',
        `import { group, theme } from '${INDEX}';
export default {
  input: './tokens.ts',
  plugins: ['PalettePlugin'],
  themes: [theme('dark', group('color', { brand: '#36c' }), { brand: '{nope}' })],
};
`,
      );
      const discovered = validate();
      expect(discovered.stdout).toContain('[ERROR] brand: [mode "dark"]');
      expect(discovered.stdout).not.toContain('{brand-600}');
      expect(discovered.code).toBe(1);
    });

    test('rejects --config beside a token path and --plugins beside a config', () => {
      for (const args of [
        ['tokens.ts', '--config=custom.config.ts'],
        ['--plugins=PalettePlugin'],
      ]) {
        const { stderr, code } = validate(...args);
        expect(code).toBe(2);
        expect(stderr).toContain('cannot be combined');
      }
    });
  });

  test('a config-mode generation failure is not reported as a config loading failure', () => {
    write('genfail/tokens.ts', `export default [{ name: 'a', type: 'color', value: '{nope}' }];\n`);
    write('genfail/teikn.config.ts', `export default { generators: ['Json'] };\n`);
    const cwd = path.join(tmpDir, 'genfail');
    const failed = spawnIn({ cwd, bin: 'bun', args: ['run', CLI] });

    expect(failed.code).toBe(1);
    expect(failed.stderr).toContain('Error generating tokens:');
    expect(failed.stderr).not.toContain('Error loading config');

    write('genfail/broken.config.ts', `throw new Error('boom');\n`);
    const broken = spawnIn({ cwd, bin: 'bun', args: ['run', CLI, '--config=broken.config.ts'] });

    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain('Error loading config:');
  });

  test.each([
    ['generators', `'Scss'`],
    ['plugins', `{}`],
    ['themes', `{}`],
    ['generators', `[Teikn.generators.Json]`],
    ['plugins', `[Teikn.plugins.PalettePlugin]`],
  ])('a config whose `%s` is %s is rejected by name, not with a TypeError', (key, value) => {
    write('shape/tokens.ts', `export { default } from '../tokens.ts';\n`);
    write(
      'shape/teikn.config.ts',
      `import { Teikn } from '${INDEX}';\nexport default { ${key}: ${value} };\n`,
    );
    const { stderr, code } = spawnIn({
      cwd: path.join(tmpDir, 'shape'),
      bin: 'bun',
      args: ['run', CLI, '--dry-run'],
    });

    expect(code).toBe(1);
    expect(stderr).toContain(`Config \`${key}\` must be an array`);
    expect(stderr).not.toContain('TypeError');
  });

  test.each(['--generators=', '--config=', '--outDir='])('%s (empty) needs a value', flag => {
    const { stderr, code } = run(...(flag === '--config=' ? [] : [tokens]), flag, '--dry-run');
    expect(code).toBe(2);
    expect(stderr).toContain(`${flag.slice(0, -1)} needs a value`);
  });

  test('a value given to a boolean flag is named as the problem', () => {
    const { stderr, code } = run(tokens, '--dry-run=true');
    expect(code).toBe(2);
    expect(stderr).toContain('--dry-run takes no value');
    expect(stderr).not.toContain('Unknown flag');
  });

  test('boolean flags are case-insensitive, as value flags are', () => {
    const { stdout, code } = run(tokens, '--GENERATORS=CssVars', '--Dry-Run');
    expect(code).toBe(0);
    expect(stdout).toContain('Dry run');
    expect(run('--HELP').stdout).toContain('Commands:');
  });

  test('help lists the version command', () => {
    expect(run('help').stdout).toContain('* version');
  });
});

// ─── Built CLI under node ────────────────────────────────────

describe('cli: built, under node', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teikn-cli-node-'));
  const lib = path.join(tmpDir, 'lib');

  beforeAll(() => {
    const tsc = path.join(ROOT, 'node_modules/.bin/tsc');
    const { stdout, code } = spawnIn({ cwd: ROOT, bin: tsc, args: ['--outDir', lib] });
    expect(stdout).toBe('');
    expect(code).toBe(0);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Value classes and `type-classifiers` import each other, so each must load
  // when it is the first module in.
  test.each([
    'src/TokenTypes/Typography.js',
    'src/TokenTypes/font-family.js',
    'src/TokenTypes/Gradient.js',
    'src/TokenTypes/Color/index.js',
    'src/type-classifiers.js',
    'src/validate.js',
    'index.js',
  ])('%s loads as the first module', entry => {
    const { stderr, code } = spawnIn({
      cwd: ROOT,
      bin: 'node',
      args: ['-e', `import(${JSON.stringify(path.join(lib, entry))})`],
    });
    expect(stderr).toBe('');
    expect(code).toBe(0);
  });

  test('validate loads a .json token file', () => {
    const file = path.join(tmpDir, 'tokens.json');
    fs.writeFileSync(file, JSON.stringify([{ name: 'primary', type: 'color', value: '#0066cc' }]));

    const { stdout, stderr, code } = spawnIn({
      cwd: ROOT,
      bin: 'node',
      args: [path.join(lib, 'src/cli.js'), 'validate', file],
    });
    expect(stderr).toBe('');
    expect(stdout).toContain('No issues found');
    expect(code).toBe(0);
  });
});

// ─── Packaging ───────────────────────────────────────────────

describe('package.json', () => {
  test('declares what teikn/storybook and generated stories import as optional peers', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

    for (const name of ['react', '@storybook/react']) {
      expect(pkg.peerDependencies?.[name]).toBeDefined();
      expect(pkg.peerDependenciesMeta?.[name]).toEqual({ optional: true });
    }

    expect(pkg.dependencies).toBeUndefined();
  });
});
