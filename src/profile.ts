import { crypt } from './cipher';
import { detect } from './detect';

/**
 * The game takes the profile name from the file name (`filenameForProfile`), not from the
 * payload (verified in game: a file named for one profile holding a different login is listed
 * under the file name). What this module edits is the online login, stored once in the payload
 * as `20 e5 a1 <u16 LE length> <ASCII name>`: the tail of the `RVLogin` key, then its string. It
 * is directly followed by the next record (nothing after it holds an offset, so the file can
 * grow or shrink). The names `readProfileName`/`renameProfile` are kept for compatibility.
 */
const ANCHOR = [0x20, 0xe5, 0xa1];
export const MAX_PROFILE_LENGTH = 32;

interface Field {
  lenAt: number;
  nameAt: number;
  length: number;
}

function find(p: Uint8Array): Field {
  const hits: Field[] = [];
  for (let i = 0; i + 5 <= p.length; i++) {
    if (p[i] !== ANCHOR[0] || p[i + 1] !== ANCHOR[1] || p[i + 2] !== ANCHOR[2]) continue;
    const length = p[i + 3] | (p[i + 4] << 8);
    const nameAt = i + 5;
    if (length < 1 || length > MAX_PROFILE_LENGTH || nameAt + length > p.length) continue;
    let ok = true;
    for (let k = 0; k < length; k++) if (p[nameAt + k] < 0x21 || p[nameAt + k] > 0x7e) ok = false;
    if (ok) hits.push({ lenAt: i + 3, nameAt, length });
  }
  if (hits.length !== 1) throw new Error(`Profile name field not found (${hits.length} candidates)`);
  return hits[0];
}

const plain = (file: Uint8Array) => (detect(file) === 'retail' ? crypt(file) : file);

export function readProfileName(file: Uint8Array): string {
  const p = plain(file);
  const f = find(p);
  return String.fromCharCode(...p.subarray(f.nameAt, f.nameAt + f.length));
}

export function validateProfileName(name: string): string | null {
  if (!/^[\x21-\x7e]+$/.test(name)) return 'Use printable ASCII without spaces.';
  if (name.length > MAX_PROFILE_LENGTH) return `At most ${MAX_PROFILE_LENGTH} characters.`;
  return null;
}

/** Rewrite the stored online login. Same variant out as in; only that field (and its length) changes. */
export function renameProfile(file: Uint8Array, name: string): Uint8Array {
  const bad = validateProfileName(name);
  if (bad) throw new Error(bad);
  const variant = detect(file);
  const p = variant === 'retail' ? crypt(file) : file;
  const f = find(p);
  const out = new Uint8Array(p.length - f.length + name.length);
  out.set(p.subarray(0, f.nameAt), 0);
  out[f.lenAt] = name.length & 0xff;
  out[f.lenAt + 1] = name.length >> 8;
  for (let k = 0; k < name.length; k++) out[f.nameAt + k] = name.charCodeAt(k);
  out.set(p.subarray(f.nameAt + f.length), f.nameAt + name.length);
  return variant === 'retail' ? crypt(out) : out;
}
