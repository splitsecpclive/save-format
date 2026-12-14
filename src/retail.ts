import { crypt } from './cipher';
import { MAGIC, type DecodedSave } from './save';

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** True when bytes have the container structure (header magic + 3x deaddcba trailer). */
export function looksLikeContainer(plain: Uint8Array): boolean {
  if (plain.length < 24) return false;
  const v = dv(plain);
  if (v.getUint32(4, true) !== MAGIC) return false;
  for (let k = 1; k <= 3; k++) if (v.getUint32(plain.length - 4 * k, true) !== 0xbadcadde) return false;
  return true;
}

/** Retail: the container XOR'd with the exe's constant key. */
export function decode(file: Uint8Array): DecodedSave {
  const payload = crypt(file);
  if (!looksLikeContainer(payload)) throw new Error('Not a valid retail save');
  return { variant: 'retail', payload };
}

export function encode(save: DecodedSave): Uint8Array {
  return crypt(save.payload);
}
