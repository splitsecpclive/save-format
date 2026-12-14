import { detect } from './detect';
import * as retail from './retail';
import * as reloaded from './reloaded';
import * as revised from './revised';
import type { Variant } from './save';

/** Allowed conversions. Reloaded is only ever a source, never a target. */
export const TRANSITIONS: ReadonlyArray<readonly [Variant, Variant]> = [
  ['retail', 'revised'],
  ['revised', 'retail'],
  ['reloaded', 'retail'],
];

/** Variants with a codec. Reloaded can only be decoded (it is never a target, see TRANSITIONS). */
const IMPLEMENTED = new Set<Variant>(['retail', 'revised', 'reloaded']);

export function actionsFor(v: Variant): Variant[] {
  return TRANSITIONS.filter(([from, to]) => from === v && IMPLEMENTED.has(to) && IMPLEMENTED.has(from)).map(
    ([, to]) => to,
  );
}

export function convert(file: Uint8Array, to: Variant): Uint8Array {
  const from = detect(file);
  if (!actionsFor(from).includes(to)) throw new Error(`Conversion ${from} → ${to} is not available`);
  const save = from === 'retail' ? retail.decode(file) : from === 'reloaded' ? reloaded.decode(file) : revised.decode(file);
  if (to === 'retail') return retail.encode(save);
  if (to === 'revised') return revised.encode(save);
  throw new Error(`Writing ${to} saves is not supported`);
}
