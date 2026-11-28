// A value parsed from an author's string remembers that string, and prints it
// for as long as the value is the one that was parsed. Anything that makes a
// new value (a plugin, a method, a resolved reference) starts without one, so
// it prints in the value's own spelling.

const authored = new WeakMap<object, string>();

/** The string `value` was parsed from, if it still stands for it. */
export const authoredText = (value: object): string | undefined => authored.get(value);

/** Record the string `value` was parsed from. Returns `value`. */
export const withAuthoredText = <T extends object>({
  value,
  text,
}: {
  value: T;
  text: string;
}): T => {
  authored.set(value, text);

  return value;
};

/** Hand `from`'s authored string to `to`, an equal copy of it. Returns `to`. */
export const carryAuthoredText = <T>({ from, to }: { from: unknown; to: T }): T => {
  const text = typeof from === 'object' && from !== null ? authored.get(from) : undefined;

  if (text !== undefined && typeof to === 'object' && to !== null) {
    authored.set(to, text);
  }

  return to;
};
