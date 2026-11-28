#!/usr/bin/env node
import { spawn as spawnProcess } from 'node:child_process';
import * as fs from 'node:fs';
import { EOL } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

// Get package.json dynamically
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packagePath = path.resolve(__dirname, '../package.json');
const { version } = JSON.parse(fs.readFileSync(packagePath, 'utf8'));

import type { AuditIssue, Plugin } from './Plugins/Plugin.js';
import { Teikn } from './Teikn.js';

const SUPPORTED_EXTENSIONS = new Set(['.ts', '.js', '.mjs', '.cjs', '.json']);
const CONFIG_FILES = ['teikn.config.ts', 'teikn.config.js', '.teiknrc.js'];

const VALUE_FLAGS = new Set(['--outdir', '--generators', '--plugins', '--config']);
const BOOLEAN_FLAGS = new Set(['--watch', '-w', '--dry-run', '--help', '-h']);

const processArgv = () => {
  const caller = [process.argv[0], process.argv[1]];
  // Fold `--flag value` into `--flag=value` so both spellings parse the same.
  const rawArgs = process.argv.slice(2).reduce<string[]>((acc, arg) => {
    const prev = acc.at(-1) ?? '';

    return VALUE_FLAGS.has(prev.toLowerCase()) && !arg.startsWith('-')
      ? [...acc.slice(0, -1), `${prev}=${arg}`]
      : [...acc, arg];
  }, []);
  const positional = rawArgs.filter(a => !a.startsWith('-'));
  const flags = rawArgs.filter(a => a.startsWith('-'));
  const command = positional[0] ?? '';
  const args = [...positional.slice(1), ...flags];

  return { caller, command, args, flags, positional: positional.slice(1) };
};

const { caller, command, args, flags, positional } = processArgv();

const flagName = (flag: string) => (flag.split('=')[0] ?? '').toLowerCase();

const givenFlags = (names: string[]) => flags.filter(flag => names.includes(flagName(flag)));

for (const [i, flag] of flags.entries()) {
  const [name = ''] = flag.split('=');
  const takesValue = VALUE_FLAGS.has(name.toLowerCase());

  if (takesValue && flags.findIndex(other => flagName(other) === flagName(flag)) !== i) {
    console.error(`${name} was given more than once`);
    process.exit(2);
  }

  // `--plugins=` is the one empty value with a meaning: run no plugins.
  if (takesValue && (flag.endsWith('=') ? flagName(flag) !== '--plugins' : !flag.includes('='))) {
    console.error(`${name} needs a value: ${name}=<value>`);
    process.exit(2);
  }

  if (BOOLEAN_FLAGS.has(name.toLowerCase()) && flag.includes('=')) {
    console.error(`${name} takes no value`);
    process.exit(2);
  }

  if (!takesValue && !BOOLEAN_FLAGS.has(flag.toLowerCase())) {
    console.error(`Unknown flag: ${name}`);
    console.error('Valid flags: --outDir, --generators, --plugins, --config, --watch, --dry-run');
    process.exit(2);
  }
}

const hasFlag = (name: string, short?: string) =>
  args
    .map(a => a.toLowerCase())
    .some(a => a === `--${name}` || (short ? a === `-${short}` : false));

const signature = () => `Teikn v${version}`;

const banner = () => {
  console.log([signature(), '='.repeat(signature().length), ''].join(EOL));
};

const help = () => {
  banner();

  console.log('Teikn helps you generate consistent design tokens in multiple formats.');
  console.log();

  console.log('Commands:');
  console.log('*', 'help', 'prints this message');
  console.log('*', 'version', 'prints the version');
  console.log('*', 'list', 'generators|plugins', 'lists generators or plugins available');
  console.log('*', 'validate', 'path/to/tokens.{ts,js}', 'validate tokens for errors');
  console.log(
    '*',
    caller.join(' '),
    'path/to/tokens.ts --outDir=path/to/out --generators="Scss,Json,JavaScript,CssVars,Html" --plugins="ColorTransformPlugin,RemUnitPlugin"',
  );
  console.log();

  console.log('Flags:');
  console.log('  --outDir=<path>      Directory to write to (default: ./dist)');
  console.log('  --generators=<list>  Comma-separated generator names (see `list generators`)');
  console.log('  --plugins=<list>     Comma-separated plugin names (see `list plugins`)');
  console.log('  --watch, -w      Watch input file for changes and regenerate');
  console.log('  --dry-run        Show what would be generated without writing files');
  console.log('  --config=<path>  Path to config file');
};

const list = (type = '') => {
  switch (type.toLowerCase()) {
    case 'generators':
      banner();
      console.log('Available Generators:');
      console.log(
        Object.keys(Teikn.generators)
          .map(x => `  * ${x}`)
          .join(EOL),
      );
      console.log();
      process.exit(0);
      break;
    case 'plugins':
      banner();
      console.log('Available Plugins:');
      console.log(
        Object.keys(Teikn.plugins)
          // Teikn rejects it: type prefixing is built in.
          .filter(x => x !== 'PrefixTypePlugin')
          .map(x => `  * ${x}`)
          .join(EOL),
      );
      console.log();
      process.exit(0);
      break;
    default:
      console.error('Usage:', processArgv().caller.join(' '), 'list', 'generators | plugins');
      process.exit(2);
  }
};

const getPathTo = (str: string) => path.resolve(process.cwd(), str);

const validateTokens = async () => {
  const configPath = positional[0] ? null : resolveConfigPath();
  const [clash] = givenFlags([configPath ? '--plugins' : '--config']);

  if (!positional[0] && !configPath) {
    console.error('Usage:', caller.join(' '), 'validate path/to/tokens.{ts,js}');
    process.exit(2);
  }

  if (clash) {
    const other = configPath ? 'a config file' : 'a token path';
    console.error(
      `${clash.split('=')[0]} cannot be combined with ${other}; pass one or the other.`,
    );
    process.exit(2);
  }

  try {
    // The plugins and themes a run would use: a config's, or file mode's flags and exports.
    const config = configPath ? await loadConfig(configPath) : {};
    const input = positional[0] ?? config.input ?? './tokens.ts';
    const tokenPath = getPathTo(input);

    if (!fs.existsSync(tokenPath)) {
      console.error(`File not found: ${input}`);
      process.exit(1);
    }

    const mod = await loadModuleFromPath(tokenPath);
    const tokens = extractTokens(mod);
    const themes = config.themes ?? extractThemes(mod);
    const plugins = configPath
      ? resolveFromConfig([], config.plugins ?? []).plugins
      : getPlugins().map(createPlugin);

    banner();
    console.log(`Validating tokens from ${tokenPath}...`);
    console.log();

    // Themes become modes inside Teikn, so validate through it to cover the overrides.
    const result = new Teikn({ generators: [], plugins, themes }).validate(tokens);

    if (result.issues.length === 0) {
      console.log('No issues found. All tokens are valid.');
      process.exit(0);
    }

    const errors = result.issues.filter(i => i.severity === 'error');
    const warnings = result.issues.filter(i => i.severity === 'warning');

    if (errors.length > 0) {
      console.log(`Errors (${errors.length}):`);
      errors.forEach(i => console.log(`  [ERROR] ${i.token}: ${i.message}`));
      console.log();
    }

    if (warnings.length > 0) {
      console.log(`Warnings (${warnings.length}):`);
      warnings.forEach(i => console.log(`  [WARN]  ${i.token}: ${i.message}`));
      console.log();
    }

    process.exit(result.valid ? 0 : 1);
  } catch (error) {
    console.error('Error validating tokens:', error);
    process.exit(1);
  }
};

const commands = { help, list, validate: validateTokens, version: () => console.log(signature()) };

const usage = () => {
  banner();
  console.log(
    'Usage:',
    caller.join(' '),
    'path/to/tokens.ts --outDir=path/to/out --generators="Scss,Json,JavaScript" --plugins="ColorTransformPlugin,RemUnitPlugin"',
  );
  process.exit(2);
};

const unquote = (str: string) => {
  const first = str.slice(0, 1);
  const last = str.slice(-1);

  if (first === last && (first === '"' || first === "'")) {
    return str.slice(1, -1);
  }

  return str;
};

const parseArgFlag = (argName: string, defaultValue = '') => {
  const flag = `--${argName.toLowerCase()}=`;
  const rawArg = args.find(x => x.toLowerCase().startsWith(flag)) || `${flag}${defaultValue}`;

  return unquote(rawArg.slice(flag.length));
};

const getDir = () => parseArgFlag('outdir', './');

const isSupportedFile = (filePath: string) =>
  SUPPORTED_EXTENSIONS.has(path.extname(filePath).toLowerCase());

const loadModuleFromPath = async (tokenPath: string) => {
  try {
    if (path.extname(tokenPath).toLowerCase() === '.json') {
      const raw = await fs.promises.readFile(tokenPath, 'utf8');

      return JSON.parse(raw);
    }

    return await import(tokenPath);
  } catch (error) {
    console.error(`Error loading tokens from ${tokenPath}:`, error);
    process.exit(1);
  }
};

const extractTokens = (mod: any) => {
  const tokens = [mod?.default, mod?.default?.tokens, mod?.default?.default, mod, mod?.tokens].find(
    Array.isArray,
  );

  if (!tokens) {
    console.error(
      'Could not find tokens in module. Export an array of tokens as the default export, ' +
        'or as a named `tokens` export.',
    );
    process.exit(1);
  }

  return tokens;
};

const extractThemes = (mod: any) => mod.themes ?? mod.default?.themes ?? [];

const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

const resolveConfigPath = () => {
  const configFlag = parseArgFlag('config');

  if (configFlag) {
    const configPath = getPathTo(configFlag);

    if (!fs.existsSync(configPath)) {
      console.error(`Config file not found: ${configPath}`);
      process.exit(1);
    }

    return configPath;
  }

  return CONFIG_FILES.map(name => getPathTo(name)).find(p => fs.existsSync(p)) ?? null;
};

// Resolve a comma-separated flag against a registry. Unknown names are an
// error; `fallback` applies only when the flag is absent.
const pickByFlag = <T>(flag: string, registry: Record<string, T>, fallback: T[]): T[] => {
  const requested = parseArgFlag(flag)
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);

  if (requested.length === 0) {
    return args.some(a => a.toLowerCase().startsWith(`--${flag}=`)) ? [] : fallback;
  }

  const byName = new Map(
    Object.entries(registry).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const unknown = requested.filter(name => !byName.has(name.toLowerCase()));

  if (unknown.length > 0) {
    console.error(`Unknown --${flag}: ${unknown.join(', ')}`);
    // Teikn rejects PrefixTypePlugin: type prefixing is built in.
    const valid = Object.keys(registry).filter(name => name !== 'PrefixTypePlugin');
    console.error(`Valid ${flag}: ${valid.join(', ')}`);
    process.exit(1);
  }

  return [...new Set(requested.map(name => byName.get(name.toLowerCase())!))];
};

const getGenerators = () => pickByFlag('generators', Teikn.generators, [Teikn.generators.Json]);

const getPlugins = () => pickByFlag('plugins', Teikn.plugins, [Teikn.plugins.ColorTransformPlugin]);

// These need options, which a name on the command line cannot carry.
const NEEDS_OPTIONS = new Set<unknown>([
  Teikn.plugins.ContrastValidatorPlugin,
  Teikn.plugins.DeprecationPlugin,
  Teikn.plugins.NameConventionPlugin,
]);

const createPlugin = (P: unknown): Plugin => {
  const PluginClass = P as new (opts: Record<string, unknown>) => Plugin;

  if (NEEDS_OPTIONS.has(P)) {
    console.error(
      `${PluginClass.name} needs options, so it cannot be used by name. ` +
        `Configure it in a config file (teikn.config.ts): plugins: [new ${PluginClass.name}({ ... })]`,
    );
    process.exit(1);
  }

  return new PluginClass({});
};

const logAuditIssues = (issues: AuditIssue[]) => {
  const severityPrefix: Record<string, string> = { error: 'ERROR', warning: 'WARN', info: 'INFO' };

  for (const issue of issues) {
    console.warn(`[${severityPrefix[issue.severity]}] ${issue.token}: ${issue.message}`);
  }
};

const dryRun = (writer: Teikn, tokens: any) => {
  const files = writer.generateToStrings(tokens);
  logAuditIssues(writer.audit(tokens));
  console.log();
  console.log('[teikn] Dry run — no files written');

  for (const [file, content] of files) {
    const size = formatSize(Buffer.byteLength(content, 'utf8'));
    console.log(`  ${file.padEnd(20)} ${size}`);
  }

  process.exit(0);
};

// Spawns a fresh subprocess on each file change so the module cache is clean.
const startWatch = (inputPath: string) => {
  console.log('[teikn] Watching for changes...');
  const rerunArgs = process.argv.slice(2).filter(a => !['--watch', '-w'].includes(a.toLowerCase()));
  let timeout: ReturnType<typeof setTimeout> | null = null;

  const watcher = fs.watch(inputPath, () => {
    if (timeout) {
      clearTimeout(timeout);
    }

    timeout = setTimeout(() => {
      const start = performance.now();
      const child = spawnProcess(process.execPath, [process.argv[1]!, ...rerunArgs], {
        stdio: 'inherit',
      });
      child.on('close', code => {
        if (code === 0) {
          console.log(`[teikn] Regenerated (${Math.round(performance.now() - start)}ms)`);
        } else {
          console.error(`[teikn] Regeneration failed (exit code ${code})`);
        }
      });
    }, 100);
  });

  process.on('SIGINT', () => {
    watcher.close();
    console.log('\n[teikn] Stopped watching.');
    process.exit(0);
  });
};

const logTransformResult = (result: Awaited<ReturnType<Teikn['transform']>>) => {
  logAuditIssues(result.auditIssues);

  for (const file of result.files) {
    console.log(`Wrote ${file.path}`);
  }

  for (const err of result.errors) {
    console.error(`Error writing ${err.path}`);
  }

  if (result.errors.length > 0) {
    process.exit(1);
  }
};

// With --watch, a build that fails is waited on: the next save may fix it.
const failed = ({ error, watch }: { error: unknown; watch: string | null }): void => {
  console.error('Error generating tokens:', error);

  if (watch === null || !hasFlag('watch', 'w') || !fs.existsSync(watch)) {
    process.exit(1);
  }

  startWatch(watch);
};

const generateTokens = async () => {
  const tokenPath = getPathTo(command);

  try {
    const mod = await loadModuleFromPath(tokenPath);
    const tokens = extractTokens(mod);
    const themes = extractThemes(mod);
    const outDir = getPathTo(getDir());
    const generators = getGenerators();
    const plugins = getPlugins();

    const writer = new Teikn({
      plugins: plugins.map(createPlugin),
      generators: generators.map(Generator => new Generator()),
      themes,
      outDir,
    });

    banner();
    console.log('Using generators:', generators.map(f => f.name).join(', '));
    console.log('Using plugins:', plugins.map(f => f.name).join(', ') || '(none)');

    if (hasFlag('dry-run')) {
      dryRun(writer, tokens);

      return;
    }

    console.log(`Writing tokens to directory: ${outDir}`);
    const result = await writer.transform(tokens);
    logTransformResult(result);
    console.log('Tokens generated successfully!');

    if (hasFlag('watch', 'w')) {
      startWatch(tokenPath);
    }
  } catch (error) {
    failed({ error, watch: tokenPath });
  }
};

const resolveFromConfig = (configGenerators: unknown[], configPlugins: unknown[]) => {
  const generators = configGenerators.length
    ? configGenerators.map(g => {
        if (typeof g === 'string') {
          const entry = Object.entries(Teikn.generators).find(
            ([k]) => k.toLowerCase() === g.toLowerCase(),
          );

          if (!entry) {
            console.error(`Unknown generator: ${g}`);
            process.exit(1);
          }

          return new entry![1]();
        }

        return g as InstanceType<typeof Teikn.Generator>;
      })
    : [new Teikn.generators.Json()];

  const plugins = configPlugins.length
    ? configPlugins.map(p => {
        if (typeof p === 'string') {
          const entry = Object.entries(Teikn.plugins).find(
            ([k]) => k.toLowerCase() === p.toLowerCase(),
          );

          if (!entry) {
            console.error(`Unknown plugin: ${p}`);
            process.exit(1);
          }

          return createPlugin(entry![1]);
        }

        return p as InstanceType<typeof Teikn.Plugin>;
      })
    : [];

  return { generators, plugins };
};

const loadConfig = async (configPath: string) => {
  try {
    const configModule = await import(configPath);
    const config = configModule.default ?? configModule;
    const known = ['input', 'outDir', 'generators', 'plugins', 'themes'];
    const typo = configModule.default
      ? Object.keys(config).find(key => !known.includes(key))
      : undefined;

    if (typo !== undefined) {
      console.error(`Config has an unknown key \`${typo}\`. Known keys: ${known.join(', ')}.`);
      process.exit(1);
    }

    const lists = ['generators', 'plugins', 'themes'].map(key => [key, config[key] ?? []]);
    const bad = lists.find(
      ([key, items]) =>
        !Array.isArray(items) || (key !== 'themes' && items.some(x => typeof x === 'function')),
    );

    if (bad) {
      const of = bad[0] === 'themes' ? '' : ' of names or instances (`new X()`, not the class)';
      console.error(`Config \`${bad[0]}\` must be an array${of}.`);
      process.exit(1);
    }

    return config;
  } catch (error) {
    console.error('Error loading config:', error);
    process.exit(1);
  }
};

const runFromConfig = async (configPath: string) => {
  const config = await loadConfig(configPath);
  const inputPath = getPathTo(config.input ?? './tokens.ts');

  try {
    const outDir = getPathTo(config.outDir ?? './dist');

    if (!fs.existsSync(inputPath)) {
      console.error(`Input file not found: ${inputPath}`);
      process.exit(1);
    }

    const { generators, plugins } = resolveFromConfig(
      config.generators ?? [],
      config.plugins ?? [],
    );

    const mod = await loadModuleFromPath(inputPath);
    const tokens = extractTokens(mod);
    const themes = config.themes ?? extractThemes(mod);
    const writer = new Teikn({ plugins, generators, themes, outDir });

    banner();
    console.log(`Config: ${path.relative(process.cwd(), configPath)}`);
    console.log('Using generators:', writer.generators.map(g => g.constructor.name).join(', '));

    if (writer.plugins.length) {
      console.log('Using plugins:', writer.plugins.map(p => p.constructor.name).join(', '));
    }

    if (hasFlag('dry-run')) {
      dryRun(writer, tokens);

      return;
    }

    console.log(`Writing tokens to directory: ${outDir}`);
    const result = await writer.transform(tokens);
    logTransformResult(result);
    console.log('Tokens generated successfully!');

    if (hasFlag('watch', 'w')) {
      startWatch(inputPath);
    }
  } catch (error) {
    failed({ error, watch: inputPath });
  }
};

const main = async () => {
  if (hasFlag('help', 'h')) {
    help();
    process.exit(0);
  }

  const extra = positional.slice(command === 'list' || command === 'validate' ? 1 : 0);

  if (extra.length > 0) {
    console.error(`Unexpected argument: ${extra.join(' ')}`);
    process.exit(2);
  }

  // `validate` reads the plugins and config a run would use; nothing else takes a flag.
  const inert = flags.filter(
    flag => command !== 'validate' || !['--plugins', '--config'].includes(flagName(flag)),
  );

  if (Object.hasOwn(commands, command) && inert.length > 0) {
    console.error(`${inert[0]!.split('=')[0]} has no effect on \`${command}\`; remove it.`);
    process.exit(2);
  }

  if (Object.hasOwn(commands, command)) {
    commands[command as keyof typeof commands](...args);
  } else if (command && fs.existsSync(command) && isSupportedFile(command)) {
    if (givenFlags(['--config']).length > 0) {
      console.error('--config cannot be combined with a token path; pass one or the other.');
      process.exit(2);
    }

    await generateTokens();
  } else if (command) {
    console.error(`File not found or unsupported extension: ${command}`);
    console.error('Supported extensions: .ts, .js, .mjs, .cjs, .json');
    process.exit(1);
  } else {
    const configPath = resolveConfigPath();

    const ignored = givenFlags(['--outdir', '--generators', '--plugins']);

    if (configPath && ignored.length > 0) {
      const names = ignored.map(flag => flag.split('=')[0]).join(', ');
      console.error(`${names} cannot be combined with a config file; set it in ${configPath}.`);
      process.exit(2);
    }

    if (configPath) {
      await runFromConfig(configPath);
    } else {
      usage();
    }
  }
};

// Use top-level await to handle the async entry point
main().catch(error => {
  console.error('Unexpected error:', error);
  process.exit(1);
});
