import { parseCssString } from './dtcg/values.js';
import { kindOf } from './kinds.js';
import type { CompositeValue, ModeValues, Token, TokenValue, ValueKind } from './Token.js';
import { withAuthoredText } from './TokenTypes/authored.js';
import { isRefString } from './TokenTypes/ref-guard.js';

// The parser for each kind, by the name the string parsers go by.
const parserName: Partial<Record<ValueKind, string>> = {
  color: 'color',
  dimension: 'dimension',
  duration: 'duration',
  easing: 'cubicBezier',
  border: 'border',
  shadow: 'shadow',
  gradient: 'gradient',
  transition: 'transition',
};

type Value = TokenValue | CompositeValue;

/**
 * A string as the value its kind says it is. The value prints as the author
 * wrote it until something changes it; a string holding a `{reference}` has no
 * spelling of its own to keep. A string the kind cannot read is returned as it
 * is, as is anything that is not a string.
 */
const parsed = ({ kind, value }: { kind: ValueKind; value: Value }): Value => {
  if (typeof value !== 'string') {
    return value;
  }

  const text: string = value;
  const result = isRefString(text) ? null : parseCssString(text, parserName[kind]);

  if (result === null || typeof result !== 'object') {
    return value;
  }

  return (text.includes('{') ? result : withAuthoredText({ value: result, text })) as Value;
};

const normalizeToken = (token: Token): Token => {
  const kind = kindOf(token);

  if (kind === undefined) {
    return token;
  }

  const value = parsed({ kind, value: token.value });
  const modes = Object.entries(token.modes ?? {}).map(
    ([mode, modeValue]) => [mode, parsed({ kind, value: modeValue })] as const,
  );
  const changed =
    value !== token.value || modes.some(([mode, modeValue]) => modeValue !== token.modes![mode]);

  if (!changed) {
    return token;
  }

  return {
    ...token,
    value,
    ...(token.modes ? { modes: Object.fromEntries(modes) as ModeValues } : {}),
  };
};

/**
 * Turn every string value into the value its token's kind says it is, in
 * values and in modes, so everything downstream works on one representation.
 */
export const normalizeTokens = (tokens: Token[]): Token[] => tokens.map(normalizeToken);
