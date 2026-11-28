import { kindOf } from './kinds.js';
import { createSeedResolver } from './resolve.js';
import type { KeyAliasIndex } from './token-keys.js';
import { ambiguousKeyMessage, buildKeyAliasIndex, resolveKey, tokenKey } from './token-keys.js';
import type { CompositeValue, Token } from './Token.js';
import { Color } from './TokenTypes/Color/index.js';
import { inWeightRange, isFontWeightString } from './TokenTypes/font-weight.js';
import { hasRefFields } from './TokenTypes/ref-guard.js';
import { isFirstClassValue } from './type-classifiers.js';

export type ValidationSeverity = 'error' | 'warning';

export type ValidationIssue = { severity: ValidationSeverity; token: string; message: string };

export type ValidationResult = { valid: boolean; issues: ValidationIssue[] };

const REF_PATTERN = /^\{([^}]+)\}$/;

// A `{name}` that is only part of a string (`#{…}` is Sass interpolation).
const EMBEDDED_REF = /(?<!#)\{[^{}]+\}/;

// A whole value in one pair of quotes with a comma inside: a font stack
// quoted into a single family name.
const QUOTED_FONT_STACK = /^(["'])([^"']*,[^"']*)\1$/;

const isComposite = (v: unknown): v is CompositeValue =>
  typeof v === 'object' && v !== null && !isFirstClassValue(v) && !Array.isArray(v);

const isRef = (value: unknown): value is string =>
  typeof value === 'string' && REF_PATTERN.test(value);

const COLOR_TYPES = new Set(['color']);
const COMPOSITE_TYPES = new Set(['typography', 'border', 'shadow', 'transition', 'gradient']);

// What a typography cannot do without; weight, line height and letter spacing
// are optional, as they are in `Typography` and in the `font` shorthand.
const TYPOGRAPHY_FIELDS = new Set(['fontFamily', 'fontSize']);
const BORDER_FIELDS = new Set(['width', 'style', 'color']);
const SHADOW_FIELDS = new Set(['color', 'offsetX', 'offsetY', 'blur', 'spread']);
const TRANSITION_FIELDS = new Set(['duration', 'timingFunction']);

const validateCompositeShape = (type: string, value: CompositeValue): string | null => {
  const keys = new Set(Object.keys(value));
  const check = (expected: Set<string>, label: string) => {
    const missing = [...expected].filter(k => !keys.has(k));

    if (missing.length > 0) {
      return `${label} composite is missing fields: ${missing.join(', ')}`;
    }

    return null;
  };

  switch (type) {
    case 'typography':
      return check(TYPOGRAPHY_FIELDS, 'Typography');
    case 'border':
      return check(BORDER_FIELDS, 'Border');
    case 'shadow':
      return check(SHADOW_FIELDS, 'Shadow');
    case 'transition':
      return check(TRANSITION_FIELDS, 'Transition');
    default:
      return null;
  }
};

const checkRef = (
  refValue: string,
  tokenKeys: KeyAliasIndex,
  tokenName: string,
  missingDescription: string,
  labelPrefix: string,
  issue: (severity: ValidationSeverity, tokenName: string, message: string) => void,
): void => {
  const refName = refValue.match(REF_PATTERN)![1]!;
  const resolved = resolveKey(refName, tokenKeys);

  switch (resolved.status) {
    case 'ok':
      return;
    case 'missing':
      issue('error', tokenName, `${labelPrefix}${missingDescription}: {${refName}}`);

      return;
    case 'ambiguous':
      issue(
        'error',
        tokenName,
        `${labelPrefix}${ambiguousKeyMessage(refName, resolved.candidates)}`,
      );

      return;
  }
};

/** Applied to both `token.value` and each `token.modes[x]`. */
const validateValue = (
  value: unknown,
  token: Token,
  label: string,
  tokenKeys: KeyAliasIndex,
  issue: (severity: ValidationSeverity, tokenName: string, message: string) => void,
): void => {
  if (value === '') {
    issue('warning', token.name, `${label}Empty string value`);
  }

  if (
    COLOR_TYPES.has(token.type) &&
    typeof value === 'string' &&
    !isRef(value) &&
    !Color.tryParse(value)
  ) {
    issue('warning', token.name, `${label}Color value "${value}" could not be parsed`);
  }

  // A weight is the token's value, or the `fontWeight` of a plain typography.
  const ownWeight = kindOf(token) === 'fontWeight' ? value : undefined;
  const weight =
    kindOf(token) === 'typography' && isComposite(value)
      ? (value as Record<string, unknown>).fontWeight
      : ownWeight;
  const badWeight =
    typeof weight === 'number'
      ? !inWeightRange(weight)
      : typeof weight === 'string' && !isRef(weight) && !isFontWeightString(weight);

  if (badWeight) {
    issue(
      'warning',
      token.name,
      typeof weight === 'number'
        ? `${label}Font weight ${weight} is outside 1 to 1000; it is emitted as written`
        : `${label}Font weight "${weight}" is not a number or a keyword CSS or DTCG knows; it is emitted as written`,
    );
  }

  if (Array.isArray(value) && value.length === 0 && kindOf(token) === 'fontFamily') {
    issue('warning', token.name, `${label}Empty font stack`);
  }

  const stack =
    typeof value === 'string' && kindOf(token) === 'fontFamily'
      ? value.trim().match(QUOTED_FONT_STACK)?.[2]
      : undefined;

  if (stack !== undefined) {
    issue(
      'warning',
      token.name,
      `${label}Token "${token.name}" quotes a whole font stack, which makes it one family named ` +
        `"${stack}". Write it unquoted: ${stack}`,
    );
  }

  if (COMPOSITE_TYPES.has(token.type) && isComposite(value)) {
    const shapeError = validateCompositeShape(token.type, value as CompositeValue);

    if (shapeError) {
      issue('warning', token.name, `${label}${shapeError}`);
    }
  }

  // Walk the value the way `resolveReferences` does — arrays, nested plain
  // objects and wrapper fields — so every ref it would follow is checked here.
  // First-class wrappers (Typography, Border, BoxShadow, Gradient) carry their
  // fields behind private state; inspect them through the RefFields protocol so
  // per-field references get the same unresolved/ambiguous checks as plain
  // composites. Recurse into arrays and nested wrappers so refs buried inside a
  // gradient's stops (an array of `{ color, position }`) are still caught.
  const checkRefs = (field: string, fieldValue: unknown): void => {
    const at = (key: string): string => (field ? `${field}.${key}` : key);

    if (isRef(fieldValue)) {
      checkRef(
        fieldValue,
        tokenKeys,
        token.name,
        field ? `Unresolved reference in field "${field}"` : 'Unresolved reference',
        label,
        issue,
      );

      return;
    }

    const embedded = typeof fieldValue === 'string' ? fieldValue.match(EMBEDDED_REF) : null;

    if (embedded) {
      issue(
        'warning',
        token.name,
        `${label}Reference ${embedded[0]} ${field ? `in field "${field}" ` : ''}is part of a longer string ` +
          `and is not resolved. A reference must be the whole value.`,
      );

      return;
    }

    if (typeof fieldValue === 'number' && !Number.isFinite(fieldValue)) {
      issue(
        'warning',
        token.name,
        `${label}${field ? `Field "${field}"` : 'Value'} is ${fieldValue}, which CSS, Sass and JSON cannot represent`,
      );

      return;
    }

    if (Array.isArray(fieldValue)) {
      fieldValue.forEach(item => checkRefs(field, item));

      return;
    }

    if (hasRefFields(fieldValue)) {
      for (const [k, v] of Object.entries(fieldValue.__teikn_fields__())) {
        checkRefs(at(k), v);
      }

      return;
    }

    if (isComposite(fieldValue)) {
      for (const [k, v] of Object.entries(fieldValue as CompositeValue)) {
        checkRefs(at(k), v);
      }
    }
  };

  checkRefs('', value);
};

const validateModes = (
  token: Token,
  tokenKeys: KeyAliasIndex,
  issue: (severity: ValidationSeverity, tokenName: string, message: string) => void,
): void => {
  for (const [mode, modeValue] of Object.entries(token.modes ?? {})) {
    if (modeValue === undefined || modeValue === null) {
      issue('error', token.name, `[mode "${mode}"] Missing value`);
      continue;
    }

    if (Array.isArray(modeValue) && !Array.isArray(token.value) && kindOf(token) !== 'fontFamily') {
      issue(
        'error',
        token.name,
        `[mode "${mode}"] A mode takes a value, not a [value, usage] pair`,
      );
      continue;
    }

    validateValue(modeValue, token, `[mode "${mode}"] `, tokenKeys, issue);
  }
};

type CheckResolvesArgs = {
  tokens: Token[];
  modeNames: string[];
  issue: (severity: ValidationSeverity, tokenName: string, message: string) => void;
};

// A reference can exist and still not fit where it is used (a wrapper's color
// field pointing at a dimension). Only resolving shows that, and only once
// every reference is known to resolve.
const checkResolves = ({ tokens, modeNames, issue }: CheckResolvesArgs): void => {
  const resolve = createSeedResolver(tokens);

  for (const token of tokens) {
    for (const mode of [undefined, ...modeNames]) {
      const own =
        mode !== undefined && token.modes && Object.hasOwn(token.modes, mode)
          ? token.modes[mode]
          : undefined;

      const { error } = resolve(own ?? token.value, tokenKey(token), mode);

      if (error !== undefined) {
        issue('error', token.name, `${mode === undefined ? '' : `[mode "${mode}"] `}${error}`);
        break;
      }
    }
  }
};

/**
 * Validate a set of tokens for common issues.
 *
 * Checks:
 * - Required fields (name, value, type)
 * - Duplicate token names, and distinct tokens sharing a default output name (`type-name`)
 * - Color values are parseable
 * - References point to existing tokens
 * - No circular references
 * - Composite token shapes match expected fields
 * - A font stack quoted into a single family name (warning)
 * - Mode values pass the same checks as the main value
 *
 * @example
 * ```ts
 * const result = validate(myTokens);
 * if (!result.valid) {
 *   result.issues.forEach(i => console.error(`[${i.severity}] ${i.token}: ${i.message}`));
 * }
 * ```
 */
export const validate = (tokens: Token[]): ValidationResult => {
  const issues: ValidationIssue[] = [];
  const names = new Map<string, number>();
  const emitted = new Map<string, string>();
  const tokenMap = new Map<string, Token>();

  const issue = (severity: ValidationSeverity, token: string, message: string) => {
    issues.push({ severity, token, message });
  };

  // Build name index + check for required fields and duplicates
  for (const [i, token] of tokens.entries()) {
    const label = token.name || `[index ${i}]`;

    if (!token.name) {
      issue('error', label, 'Missing required field: name');
    }

    if (token.value === undefined || token.value === null) {
      issue('error', label, 'Missing required field: value');
    }

    if (!token.type) {
      issue('error', label, 'Missing required field: type');
    }

    if (token.name && typeof token.name !== 'string') {
      issue('error', String(label), `Token name must be a string, got ${typeof token.name}`);
      continue;
    }

    if (token.name?.includes('.')) {
      issue(
        'error',
        label,
        `Token name must not contain "." — the dot is reserved as the group/name separator. ` +
          `Rename the token, or split the path into \`group\` + \`name\`.`,
      );
    }

    if (token.group?.includes('.')) {
      issue(
        'error',
        label,
        `Token group "${token.group}" must not contain "." — the dot is reserved as the group/name separator.`,
      );
    }

    if (token.name) {
      const qualifiedName = tokenKey(token);
      const count = (names.get(qualifiedName) ?? 0) + 1;
      names.set(qualifiedName, count);

      if (count === 2) {
        issue(
          'error',
          token.name,
          `Duplicate qualified token name "${qualifiedName}" — two tokens resolve to the same key. ` +
            `The resolver picks one non-deterministically; rename one of the tokens.`,
        );
      }

      // Generators emit `type-name` by default, so two keys can share one output name.
      const outputName = `${token.type}-${token.name}`;
      const prior = emitted.get(outputName);

      if (prior === undefined) {
        emitted.set(outputName, qualifiedName);
      } else if (prior !== qualifiedName) {
        issue(
          'error',
          token.name,
          `Duplicate output name "${outputName}" — tokens "${prior}" and "${qualifiedName}" are both emitted under it. ` +
            `Rename one of the tokens or change its type.`,
        );
      }

      tokenMap.set(qualifiedName, token);
    }
  }

  const tokenKeys = buildKeyAliasIndex([...tokenMap.keys()]);

  // Validate values (main + modes)
  for (const token of tokens) {
    if (!token.name || token.value === undefined) {
      continue;
    }

    validateValue(token.value, token, '', tokenKeys, issue);

    validateModes(token, tokenKeys, issue);
  }

  // Walks refs (follow the chain) and composites (visit each field). With a
  // `mode`, a referenced token is followed through its value for that mode,
  // exactly as the resolver does, so only cycles the resolver would hit count.
  const checkCircularValue = (
    value: unknown,
    originName: string,
    visited: Set<string>,
    mode?: string,
  ): boolean => {
    if (Array.isArray(value)) {
      return value.some(item => checkCircularValue(item, originName, visited, mode));
    }

    if (isComposite(value)) {
      for (const fieldValue of Object.values(value as CompositeValue)) {
        if (checkCircularValue(fieldValue, originName, visited, mode)) {
          return true;
        }
      }

      return false;
    }

    if (hasRefFields(value)) {
      for (const fieldValue of Object.values(value.__teikn_fields__())) {
        if (checkCircularValue(fieldValue, originName, visited, mode)) {
          return true;
        }
      }

      return false;
    }

    if (!isRef(value)) {
      return false;
    }

    const refName = value.match(REF_PATTERN)![1]!;
    const resolved = resolveKey(refName, tokenKeys);

    if (resolved.status !== 'ok') {
      return false;
    }

    if (visited.has(resolved.key)) {
      issue('error', originName, `Circular reference: ${[...visited, refName].join(' -> ')}`);

      return true;
    }

    // invariant: tokenKeys mirrors tokenMap
    const referenced = tokenMap.get(resolved.key)!;
    const next = new Set(visited);
    next.add(resolved.key);

    const modeValue =
      mode !== undefined && referenced.modes && Object.hasOwn(referenced.modes, mode)
        ? referenced.modes[mode]
        : undefined;

    return checkCircularValue(modeValue ?? referenced.value, originName, next, mode);
  };

  const modeNames = [...new Set(tokens.flatMap(t => Object.keys(t.modes ?? {})))];

  for (const token of tokens) {
    if (!token.name) {
      continue;
    }

    const visited = new Set([tokenKey(token)]);

    if (checkCircularValue(token.value, token.name, visited)) {
      continue;
    }

    // One report per token: stop at the first mode whose chain cycles.
    for (const mode of modeNames) {
      const own = token.modes && Object.hasOwn(token.modes, mode) ? token.modes[mode] : undefined;

      if (checkCircularValue(own ?? token.value, token.name, visited, mode)) {
        break;
      }
    }
  }

  if (issues.every(i => i.severity !== 'error')) {
    checkResolves({ tokens, modeNames, issue });
  }

  return { valid: issues.filter(i => i.severity === 'error').length === 0, issues };
};
