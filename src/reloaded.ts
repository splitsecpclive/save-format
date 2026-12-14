import { xorStream } from './cipher';
import { looksLikeContainer } from './retail';
import type { DecodedSave } from './save';

// Reloaded (cracked release) saves use the same container as retail, XOR'd with a different key.
// This module is DECODE-ONLY on purpose: nothing in the app can write the Reloaded format.
const RELOADED_KEY = Uint8Array.from([0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c]);

export function looksReloaded(file: Uint8Array): boolean {
  return looksLikeContainer(xorStream(file, RELOADED_KEY));
}

export function decode(file: Uint8Array): DecodedSave {
  const payload = xorStream(file, RELOADED_KEY);
  if (!looksLikeContainer(payload)) throw new Error('Not a valid Reloaded save');
  return { variant: 'reloaded', payload };
}
