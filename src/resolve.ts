import type { KeyAliasIndex } from './token-keys.js';
import { ambiguousKeyMessage, buildKeyAliasIndex, resolveKey, tokenKey } from './token-keys.js';
import type { CompositeValue, ModeValues, Token, TokenValue } from './Token.js';
import { carryAuthoredText } from './TokenTypes/authored.js';
import { cssFontValue, isFontToken } from './TokenTypes/font-family.js';
import { hasRefFields } from './TokenTypes/ref-guard.js';
import { isFirstClassValue } from './type-classifiers.js';

const REF_PATTERN = /^\{([^}]+)\}$/;

const isRef = (value: unknown): value is string =>
  typeof value === 'string' && REF_PATTERN.test(value);

// Mode names are author-chosen, so read them as own properties only: a mode
// called `constructor` must not reach `Object.prototype`.
const ownMode = (modes: ModeValues | undefined, mode: string): unknown =>
  modes && Object.hasOwn(modes, mode) ? modes[mode] : undefined;

const isCompositeValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !isFirstClassValue(value);

// A first-class value with no fields of its own (Color, Dimension, Duration,
// CubicBezier): the kind a wrapper holds, and generators look up by identity.
const isLeafValue = (value: unknown): value is object =>
  isFirstClassValue(value) && !hasRefFields(value);

// Every leaf value class takes an instance of itself and returns an equal one.
const copyLeaf = (value: object): unknown =>
  carryAuthoredText({
    from: value,
    to: new (value.constructor as new (source: unknown) => unknown)(value),
  });

type ResolveArgs = {
  value: unknown;
  seen: Set<string>;
  currentName: string;
  mode?: string | undefined;
  /** Whether `value` sits inside a first-class wrapper (a field, a layer, a stop). */
  nested?: boolean | undefined;
};

type FollowArgs = { key: string; from: string; seen: Set<string>; mode: string | undefined };

type ResolveModesArgs = {
  modes: ModeValues | undefined;
  value: unknown;
  tokenName: string;
  modeNames: string[];
};

/**
 * Build a resolver closure bound to a specific token universe. The
 * returned `resolveValue` / `resolveModes` capture `tokenMap` and
 * `tokenKeys`, leaving callers with single-argument entry points.
 */
const createResolver = (tokenMap: Map<string, Token>, tokenKeys: KeyAliasIndex) => {
  // Counts references that took a token's mode value, so `resolveModes` can
  // tell whether a mode actually changed what a default value resolves to.
  let modeHits = 0;

  // Generators name a reference by the identity of the instance a wrapper
  // holds, so an instance must stand for exactly one token: the first one
  // authored with it. Any other token that resolves to it gets its own copy.
  const owners = new Map<unknown, string>();
  const copies = new Map<string, { source: unknown; copy: unknown }>();

  for (const [key, { value }] of tokenMap) {
    if (isLeafValue(value) && !owners.has(value)) {
      owners.set(value, key);
    }
  }

  const ownValue = (key: string, value: unknown): unknown => {
    const owner = owners.get(value);

    if (owner === undefined || owner === key) {
      return value;
    }

    const existing = copies.get(key);

    if (existing && existing.source === value) {
      return existing.copy;
    }

    const copy = copyLeaf(value as object);
    copies.set(key, { source: value, copy });

    return copy;
  };

  const resolveValue = ({ value, seen, currentName, mode, nested }: ResolveArgs): unknown => {
    // Arrays (e.g. gradient stops exposed via RefFields) are resolved
    // element-wise. Identity is preserved when nothing inside changed so the
    // caller's short-circuit can skip cloning literal-only values.
    if (Array.isArray(value)) {
      let changed = false;
      const resolved = value.map(item => {
        const next = resolveValue({ value: item, seen, currentName, mode, nested });

        if (next !== item) {
          changed = true;
        }

        return next;
      });

      return changed ? resolved : value;
    }

    if (isCompositeValue(value)) {
      // Use a null-prototype object so a field literally named `__proto__`
      // (possible from JSON-parsed input) is stored as a data property
      // rather than invoking the setter and changing the result's prototype.
      const resolved: Record<string, unknown> = Object.create(null);

      for (const [k, v] of Object.entries(value)) {
        resolved[k] = resolveValue({ value: v, seen, currentName, mode, nested });
      }

      return resolved;
    }

    // First-class composite wrappers (Typography, Border) may hold `{ref}`
    // strings in their fields. Resolve each field through the same recursion
    // (so the shared `seen` set still catches circular references) and rebuild
    // the wrapper from the resolved values.
    if (hasRefFields(value)) {
      const fields = value.__teikn_fields__();
      const resolved: Record<string, unknown> = {};

      for (const [k, v] of Object.entries(fields)) {
        resolved[k] = resolveValue({ value: v, seen, currentName, mode, nested: true });
      }

      try {
        return carryAuthoredText({ from: value, to: value.__teikn_fromFields__(resolved) });
      } catch (cause) {
        const refs = Object.entries(fields)
          .filter(([, v]) => isRef(v))
          .map(([k, v]) => `field "${k}" (${v})`);
        const where = refs.length > 0 ? refs.join(', ') : 'a field reference';
        const { message } = cause as Error;

        throw new Error(
          `Token "${currentName}": ${value.constructor.name} cannot use the value ${where} resolves to: ${message}`,
          { cause },
        );
      }
    }

    // A leaf a wrapper shares with a token refers to that token, as the
    // `{ref}` spelling does.
    const shared = nested ? owners.get(value) : undefined;

    if (shared !== undefined) {
      return follow({ key: shared, from: currentName, seen, mode });
    }

    if (!isRef(value)) {
      return value;
    }

    const refName = value.match(REF_PATTERN)![1]!;
    const resolved = resolveKey(refName, tokenKeys);

    switch (resolved.status) {
      case 'ambiguous':
        throw new Error(ambiguousKeyMessage(refName, resolved.candidates));
      case 'missing':
        throw new Error(`Unresolved reference: {${refName}} in token "${currentName}"`);
      case 'ok':
        return follow({ key: resolved.key, from: currentName, seen, mode });
    }
  };

  const follow = ({ key, from, seen, mode }: FollowArgs): unknown => {
    if (seen.has(key)) {
      // `seen` holds qualified keys; use `key` (also qualified)
      // rather than the user-provided `refName` so the chain is uniformly
      // reported (e.g. `color.a -> color.b -> color.a`, not mixing
      // qualified and bare segments).
      throw new Error(`Circular reference detected: ${[...seen, key].join(' -> ')}`);
    }

    // invariant: tokenKeys mirrors tokenMap
    const referenced = tokenMap.get(key)!;
    const next = new Set(seen);
    next.add(key);

    // With a `mode`, a referenced token contributes its value for that mode
    // (when it has one), so the chain is followed as that mode sees it.
    const modeValue = mode === undefined ? undefined : ownMode(referenced.modes, mode);
    const hits = modeHits;

    if (modeValue !== undefined) {
      modeHits += 1;
    }

    const resolved = resolveValue({
      value: modeValue ?? referenced.value,
      seen: next,
      currentName: tokenKey(referenced),
      mode,
    });
    // A font token may hold a form only a font token is written out from (the
    // `semi-bold` keyword, a list of family names); a token of any other type
    // that refers to it gets the value as CSS reads it.
    const value = isFontToken(tokenMap.get(from))
      ? resolved
      : cssFontValue({ type: referenced.type, kind: referenced.kind, value: resolved });

    // Untouched by the mode, this is the token's default value.
    return modeHits === hits ? ownValue(key, value) : value;
  };

  const resolveModes = ({
    modes = {},
    value,
    tokenName,
    modeNames,
  }: ResolveModesArgs): Record<string, unknown> | undefined => {
    const resolved: [string, unknown][] = [];
    let changed = false;

    for (const [mode, own] of Object.entries(modes)) {
      const next = resolveValue({
        value: own,
        seen: new Set([tokenName]),
        currentName: tokenName,
        mode,
      });
      resolved.push([mode, next]);

      if (next !== own) {
        changed = true;
      }
    }

    // A token with no value of its own for a mode inherits one when its default
    // value references a token that has it (`brand = {primary}` follows
    // primary's dark value).
    for (const mode of modeNames) {
      if (Object.hasOwn(modes, mode)) {
        continue;
      }

      const before = modeHits;
      const next = resolveValue({
        value,
        seen: new Set([tokenName]),
        currentName: tokenName,
        mode,
      });

      if (modeHits !== before) {
        resolved.push([mode, next]);
        changed = true;
      }
    }

    // Return undefined when nothing changed so the caller's identity
    // short-circuit can skip the shallow clone for literal-only modes.
    return changed ? Object.fromEntries(resolved) : undefined;
  };

  return { resolveValue, resolveModes, ownValue };
};

/** What a seed resolved to, or why it did not (a circular or dangling reference). */
export type SeedResolution =
  | { value: unknown; error?: undefined }
  | { value?: undefined; error: string };

/**
 * Build a single-value resolver bound to a token set: `(value, tokenName, mode?)
 * => { value } | { error }`. Follows `{ref}` references through the set and
 * reports a circular or dangling reference as `error` rather than throwing,
 * seeding the cycle guard with `tokenName`. With `mode`, each referenced token
 * contributes its value for that mode when it has one.
 *
 * Used by expand plugins to resolve a seed value (e.g. a palette base color)
 * to a concrete value before the full {@link resolveReferences} pass runs over
 * the whole set. The token-keys index is an internal detail kept off the
 * signature.
 */
export const createSeedResolver = (
  tokens: Token[],
): ((value: unknown, tokenName: string, mode?: string) => SeedResolution) => {
  const tokenMap = new Map<string, Token>();

  for (const token of tokens) {
    const key = tokenKey(token);

    if (key) {
      tokenMap.set(key, token);
    }
  }

  const { resolveValue } = createResolver(tokenMap, buildKeyAliasIndex([...tokenMap.keys()]));

  // The one place a failed resolution is caught: every caller wants to branch
  // on it, and the recursion and the value constructors beneath it throw.
  return (value, tokenName, mode) => {
    try {
      return {
        value: resolveValue({ value, seen: new Set([tokenName]), currentName: tokenName, mode }),
      };
    } catch (error) {
      return { error: (error as Error).message };
    }
  };
};

/**
 * Resolve all `{tokenName}` references in a token set.
 * References are looked up by token name (case-sensitive).
 * Circular references throw an error.
 */
export const resolveReferences = (tokens: Token[]): Token[] => {
  const tokenMap = new Map<string, Token>();

  for (const token of tokens) {
    const key = tokenKey(token);

    if (!key) {
      continue;
    }

    tokenMap.set(key, token);
  }

  const tokenKeys = buildKeyAliasIndex([...tokenMap.keys()]);
  const { resolveValue, resolveModes, ownValue } = createResolver(tokenMap, tokenKeys);
  const modeNames = [...new Set(tokens.flatMap(t => Object.keys(t.modes ?? {})))];

  return tokens.map(token => {
    const resolvedValue = ownValue(
      tokenKey(token),
      resolveValue({
        value: token.value,
        seen: new Set([tokenKey(token)]),
        currentName: tokenKey(token),
      }),
    );
    // A linked ref stays a live alias of its target in every mode, so it takes
    // no inherited mode values of its own. Generators that flatten the alias
    // give it the target's (`flattenLinkedModes`).
    const resolvedModes = resolveModes({
      modes: token.modes,
      value: token.value,
      tokenName: tokenKey(token),
      modeNames: token.link ? [] : modeNames,
    });

    if (resolvedValue === token.value && resolvedModes === undefined) {
      return token;
    }

    // Cast at the boundary: resolveValue / resolveModes internally work
    // in `unknown` for composite flexibility, but the Token contract is
    // `TokenValue | CompositeValue`. Verified by the surrounding pipeline
    // (validate runs before this) that the shapes conform.
    const result: Token = { ...token, value: resolvedValue as TokenValue | CompositeValue };

    if (resolvedModes) {
      result.modes = resolvedModes as ModeValues;
    }

    return result;
  });
};
