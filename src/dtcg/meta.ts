import type { Token } from '../Token.js';

// DTCG data teikn's Token has no field for, carried between `parseDtcg` and
// `serializeDtcg` so a document survives the round trip.

/**
 * Symbol key on a parsed token: its path in the document, and the token key it
 * had when parsed. The path is only trusted while that key is unchanged.
 * `type` is the type name the token's `$type` was read as, when that is where
 * its type came from. `recorded` marks a name read from `$extensions`, not from
 * the path; `folded` marks a name that includes the top-level group.
 */
export const sourceKey: unique symbol = Symbol.for('teikn.dtcg.source');

export type DtcgSource = {
  path: string[];
  key: string;
  type?: string;
  recorded?: true;
  folded?: true;
};

/** A token carrying the `$extensions` teikn does not itself understand. */
export type TokenWithExtensions = Token & {
  extensions?: Record<string, unknown>;
  [sourceKey]?: DtcgSource;
};

/** A group's own `$description` / `$extensions` / `$deprecated`. */
export type DtcgGroupMeta = Record<string, unknown>;

/** Non-enumerable key on a parsed token array: dotted group path → metadata. */
export const groupMetaKey: unique symbol = Symbol.for('teikn.dtcg.groups');

export type WithGroupMeta = { [groupMetaKey]?: Map<string, DtcgGroupMeta> };

/** `$extensions` key under which the original teikn type name is recorded. */
export const teiknExtension = 'teikn';

/**
 * A token's path without `$root`, which marks a group's own token and is not
 * part of its name. A path that is nothing else is kept.
 */
export const namedPath = (path: string[]): string[] => {
  const named = path.filter(segment => segment !== '$root');

  return named.length > 0 ? named : path;
};
