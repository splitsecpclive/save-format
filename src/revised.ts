import { looksLikeContainer } from './retail';
import type { DecodedSave } from './save';

/** Revised: the same container, stored unencrypted. */
export function decode(file: Uint8Array): DecodedSave {
  if (!looksLikeContainer(file)) throw new Error('Not a valid Revised save');
  return { variant: 'revised', payload: file.slice() };
}

export function encode(save: DecodedSave): Uint8Array {
  return save.payload.slice();
}
