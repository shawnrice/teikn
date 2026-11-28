import { kebabCase } from './string-utils.js';

/** What a value is: how teikn reads a string written under a type name it knows. */
export type ValueKind =
  | 'color'
  | 'dimension'
  | 'duration'
  | 'easing'
  | 'border'
  | 'shadow'
  | 'gradient'
  | 'transition'
  | 'typography'
  | 'fontFamily'
  | 'fontWeight';

// What a token of a given type name holds. A value under any other type name is
// kept as its author wrote it.
const kindByType: ReadonlyMap<string, ValueKind> = new Map([
  ['color', 'color'],
  ['dimension', 'dimension'],
  ['spacing', 'dimension'],
  ['size', 'dimension'],
  ['border-radius', 'dimension'],
  ['breakpoint', 'dimension'],
  ['font-size', 'dimension'],
  ['letter-spacing', 'dimension'],
  ['duration', 'duration'],
  ['timing', 'easing'],
  ['easing', 'easing'],
  ['cubic-bezier', 'easing'],
  ['border', 'border'],
  ['shadow', 'shadow'],
  ['gradient', 'gradient'],
  ['transition', 'transition'],
  ['typography', 'typography'],
]);

/** The kind of each field of a composite kind that holds a value of its own. */
export const fieldKinds: Partial<Record<ValueKind, Readonly<Record<string, ValueKind>>>> = {
  border: { width: 'dimension', color: 'color' },
  shadow: {
    offsetX: 'dimension',
    offsetY: 'dimension',
    blur: 'dimension',
    spread: 'dimension',
    color: 'color',
  },
  transition: { duration: 'duration', delay: 'duration', timingFunction: 'easing' },
  typography: { fontSize: 'dimension', letterSpacing: 'dimension' },
};

// The spellings of the two font types, as they have always been matched.
const FONT_FAMILY_TYPE = /^font[-_]?family$/i;
const FONT_WEIGHT_TYPE = /^font[-_]?weight$/i;

/** The kind a type name implies, or undefined for a name teikn does not know. */
export const kindOfType = (type: string): ValueKind | undefined => {
  if (FONT_FAMILY_TYPE.test(type)) {
    return 'fontFamily';
  }

  return FONT_WEIGHT_TYPE.test(type) ? 'fontWeight' : kindByType.get(kebabCase(type));
};

/** The kind of a token, from its type name. */
export const kindOf = ({ type }: { type: string }): ValueKind | undefined =>
  typeof type === 'string' ? kindOfType(type) : undefined;
