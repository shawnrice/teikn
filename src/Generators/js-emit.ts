import { isValidIdentifier, quoteKey, quoteString } from './value-serializers.js';

// Words that cannot be a binding name in a (strict-mode) ES module.
const RESERVED = new Set(
  (
    'arguments await break case catch class const continue debugger default delete do else enum ' +
    'eval export extends false finally for function if implements import in instanceof interface ' +
    'let new null package private protected public return static super switch this throw true ' +
    'try typeof var void while with yield'
  ).split(' '),
);

// Names the emitted module already exports.
const OWN_EXPORTS = new Set(['tokens', 'modes']);

/** Why `name` cannot be an `export const` binding of the emitted module, or `null`. */
export const unusableExportName = (name: string): string | null => {
  // A binding may use any Unicode identifier (`größe`); `isValidIdentifier` is
  // the narrower ASCII test that decides whether an object key needs quotes.
  if (!/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(name)) {
    return 'is not a valid JavaScript identifier';
  }

  if (RESERVED.has(name)) {
    return 'is a reserved word';
  }

  // A namespace with a `then` export is a thenable, which `import()` calls.
  if (name === 'then') {
    return 'makes the module a thenable that `await import()` cannot resolve';
  }

  if (OWN_EXPORTS.has(name)) {
    return `collides with the module's own \`${name}\` export`;
  }

  return null;
};

/**
 * Object-literal key. `__proto__` must be a computed key: both `__proto__: v`
 * and `'__proto__': v` set the prototype instead of defining a property.
 */
export const objectKey = (name: string): string =>
  name === '__proto__' ? `['__proto__']` : quoteKey(name);

/** `.name` when `name` is an identifier, `['name']` otherwise. */
export const propertyAccess = (name: string): string =>
  isValidIdentifier(name) ? `.${name}` : `[${quoteString(name)}]`;

/** Free text as JSDoc body lines: one per source line, comment terminators neutralised. */
export const jsDocLines = (text: string): string[] =>
  text
    .replace(/\*\//g, '*\\/')
    .split(/\r?\n/)
    .map(line => `   *  ${line}`);

/** Throw when `filename` already ends in an extension this family emits (`a.mjs` → `a.mjs.d.mts`). */
export const assertBaseFilename = ({
  generator,
  filename,
}: {
  generator: string;
  filename: string | undefined;
}): void => {
  if (filename !== undefined && /\.[cm]?[jt]s$/i.test(filename)) {
    throw new Error(
      `${generator}: filename ${JSON.stringify(filename)} already has an extension. ` +
        `Pass the base name (e.g. "tokens"); the extension follows the \`module\` option.`,
    );
  }
};
