import { buildKeyAliasIndex, resolveKey, tokenKey } from '../token-keys.js';
import type { ModeValues, Token } from '../Token.js';
import type { AuditIssue } from './Plugin.js';

type ModeView = { mode: string | undefined; tokens: Token[] };

/** A finding, and the tokens of the view it was measured from. */
export type ModeFinding = AuditIssue & { reads: readonly Token[] };

type ViewAudit = (args: { view: Token[]; changed: (token: Token) => boolean }) => ModeFinding[];

// A linked reference stays an alias of its target in every mode, so it holds
// no mode values of its own. To be judged it needs the target's.
const withLinkedModes = (tokens: Token[]): Token[] => {
  if (!tokens.some(token => token.link !== undefined)) {
    return tokens;
  }

  const byName = new Map(tokens.map(token => [token.name, token]));
  const byKey = new Map(tokens.map(token => [tokenKey(token), token]));
  const keys = buildKeyAliasIndex([...byKey.keys()]);
  // `link` is the target's emitted name once names are final, its key before.
  const targetOf = (link: string): Token | undefined => {
    const resolved = resolveKey(link, keys);

    return byName.get(link) ?? (resolved.status === 'ok' ? byKey.get(resolved.key) : undefined);
  };

  const modesOf = ({ token, seen }: { token: Token; seen: Set<Token> }): ModeValues | undefined => {
    const target = token.link === undefined ? undefined : targetOf(token.link);

    if (!target || seen.has(target)) {
      return token.modes;
    }

    const inherited = modesOf({ token: target, seen: new Set([...seen, target]) });

    return inherited ? { ...inherited, ...token.modes } : token.modes;
  };

  return tokens.map(token => {
    const modes =
      token.link === undefined ? token.modes : modesOf({ token, seen: new Set([token]) });

    return modes === token.modes || modes === undefined ? token : { ...token, modes };
  });
};

// A token as a mode shows it: itself where the mode leaves its value alone.
const inMode = ({ token, mode }: { token: Token; mode: string }): Token => {
  const value = token.modes && Object.hasOwn(token.modes, mode) ? token.modes[mode]! : token.value;

  return value === token.value || String(value) === String(token.value)
    ? token
    : { ...token, value };
};

/**
 * One view of the tokens per mode: the default, then each mode any token
 * defines. A token whose value a mode leaves as it is, is the same token object
 * in that mode's view, so a view's own tokens are the ones the mode changes.
 */
export const modeViews = (tokens: Token[]): ModeView[] => {
  const linked = withLinkedModes(tokens);
  const names = [...new Set(linked.flatMap(t => Object.keys(t.modes ?? {})))];

  return [
    { mode: undefined, tokens: linked },
    ...names.map(mode => ({ mode, tokens: linked.map(token => inMode({ token, mode })) })),
  ];
};

const issueOf = ({ reads: _, ...issue }: ModeFinding): AuditIssue => issue;

/**
 * Run an audit over the default values and over each mode. In a mode, a finding
 * counts when it was measured from a token the mode changes, and is labeled the
 * way validation labels one. `changed` lets an audit skip the measuring too.
 */
export const auditModes = ({
  tokens,
  audit,
}: {
  tokens: Token[];
  audit: ViewAudit;
}): AuditIssue[] => {
  const [base, ...modes] = modeViews(tokens);
  const defaults = new Set(base!.tokens);
  const changed = (token: Token): boolean => !defaults.has(token);

  return [
    ...audit({ view: base!.tokens, changed: () => true }).map(issueOf),
    ...modes.flatMap(({ mode, tokens: view }) =>
      audit({ view, changed })
        .filter(({ reads }) => reads.some(changed))
        .map(found => ({ ...issueOf(found), message: `[mode "${mode}"] ${found.message}` })),
    ),
  ];
};
