import { kebabCase } from './string-utils.js';
import type { Token, ValueKind } from './Token.js';

// What a token of a given type name holds. A type teikn does not know is given
// a kind by its author (`group({ type: 'elevation', kind: 'shadow' }, …)`).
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
]);

/** The kind a type name implies, or undefined for a name teikn does not know. */
export const kindOfType = (type: string): ValueKind | undefined => kindByType.get(kebabCase(type));

/** A token's kind: the one its author gave it, else the one its type implies. */
export const kindOf = ({ kind, type }: Pick<Token, 'kind' | 'type'>): ValueKind | undefined =>
  kind ?? (typeof type === 'string' ? kindOfType(type) : undefined);
