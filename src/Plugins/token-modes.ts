import type { Token } from '../Token.js';
import type { AuditIssue } from './Plugin.js';

type ModeView = { mode: string | undefined; tokens: Token[] };

/**
 * One view of the tokens per mode: the default, then each mode any token
 * defines. A token with no value for a mode contributes its default value.
 */
export const modeViews = (tokens: Token[]): ModeView[] => {
  const names = [...new Set(tokens.flatMap(t => Object.keys(t.modes ?? {})))];

  return [
    { mode: undefined, tokens },
    ...names.map(mode => ({
      mode,
      tokens: tokens.map(t =>
        t.modes && Object.hasOwn(t.modes, mode) ? { ...t, value: t.modes[mode]! } : t,
      ),
    })),
  ];
};

const issueKey = ({ severity, token, message }: AuditIssue): string =>
  JSON.stringify([severity, token, message]);

/**
 * Run an audit over the default values and over each mode. A mode finding is
 * labeled the way validation labels one; a finding the default already has is
 * not repeated.
 */
export const auditModes = ({
  tokens,
  audit,
}: {
  tokens: Token[];
  audit: (view: Token[]) => AuditIssue[];
}): AuditIssue[] => {
  const [base, ...modes] = modeViews(tokens);
  const defaults = audit(base!.tokens);
  const seen = new Set(defaults.map(issueKey));

  return [
    ...defaults,
    ...modes.flatMap(({ mode, tokens: view }) =>
      audit(view)
        .filter(found => !seen.has(issueKey(found)))
        .map(found => ({ ...found, message: `[mode "${mode}"] ${found.message}` })),
    ),
  ];
};
