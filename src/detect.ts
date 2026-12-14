import { crypt } from './cipher';
import { looksLikeContainer } from './retail';
import { looksReloaded } from './reloaded';
import type { Variant } from './save';

export function detect(file: Uint8Array): Variant {
  if (looksLikeContainer(file)) return 'revised';
  if (looksLikeContainer(crypt(file))) return 'retail';
  if (looksReloaded(file)) return 'reloaded';
  throw new Error('Unrecognised save: not a retail, Revised or Reloaded save.');
}

/** Profile name from the filename `_<hex(name)>.sav`, or null. */
export function profileFromFilename(name: string): string | null {
  const m = /^_([0-9a-f]+)\.sav$/i.exec(name);
  if (!m || m[1].length % 2) return null;
  const bytes = m[1].match(/../g)!.map((h) => parseInt(h, 16));
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

export function filenameForProfile(profile: string): string {
  const hex = [...new TextEncoder().encode(profile)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `_${hex}.sav`;
}
