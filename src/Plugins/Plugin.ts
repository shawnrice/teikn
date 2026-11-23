import type { Token } from '../Token.js';

export type AuditIssue = { severity: 'error' | 'warning' | 'info'; token: string; message: string };

export abstract class Plugin<Options extends object = object> {
  abstract tokenType: string | RegExp;
  abstract outputType: string | RegExp;

  /**
   * Plugin class names that must run before this plugin.
   * Used for automatic topological sorting in the pipeline.
   */
  readonly runAfter: string[] = [];

  options: Options;

  constructor(options: Options = {} as Options) {
    this.options = options;
  }

  // oxlint-disable-next-line class-methods-use-this
  transform(token: Token): Token {
    return token;
  }

  /**
   * Set when `audit()` judges the value this plugin's `transform()` receives.
   * The audit is then given each token's value as the plugins ordered before
   * this one leave it, under the token's own name.
   */
  readonly auditsTransformedValues?: boolean;

  audit?(tokens: Token[]): AuditIssue[];
}

// The names of a plugin's class and of every class it extends, short of `Plugin`.
const classNames = (plugin: Plugin): string[] => {
  const names: string[] = [];

  for (
    let proto: object | null = Object.getPrototypeOf(plugin);
    proto && proto !== Plugin.prototype;
    proto = Object.getPrototypeOf(proto)
  ) {
    names.push(proto.constructor.name);
  }

  return names;
};

/**
 * Topologically sort plugins based on their `runAfter` declarations.
 * Plugins without dependencies preserve their relative input order.
 * Throws on cycles.
 */
export const sortPlugins = (plugins: Plugin[]): Plugin[] => {
  const nameMap = new Map<string, Plugin>();

  for (const p of plugins) {
    const { name } = p.constructor;

    // An anonymous class has no name to depend on or to collide with.
    if (name === '') {
      continue;
    }

    if (nameMap.has(name)) {
      throw new Error(
        `Duplicate plugin instance: two instances of \`${name}\` were passed. ` +
          `The runAfter / sort machinery keys by class name, so duplicates can't coexist. ` +
          `Merge their configuration into a single instance.`,
      );
    }

    nameMap.set(name, p);
  }

  const sorted: Plugin[] = [];
  const visited = new Set<Plugin>();
  const visiting = new Set<Plugin>();

  const visit = (plugin: Plugin): void => {
    const { name } = plugin.constructor;

    if (visited.has(plugin)) {
      return;
    }

    if (visiting.has(plugin)) {
      throw new Error(`Plugin dependency cycle detected involving: ${name}`);
    }

    visiting.add(plugin);

    for (const dep of plugin.runAfter) {
      // A subclass stands in for the class a `runAfter` names. A plugin is not
      // its own dependency by inheritance, only by naming itself.
      plugins
        .filter(p => (p === plugin ? name === dep : classNames(p).includes(dep)))
        .forEach(visit);
    }

    visiting.delete(plugin);
    visited.add(plugin);
    sorted.push(plugin);
  };

  for (const plugin of plugins) {
    visit(plugin);
  }

  return sorted;
};
