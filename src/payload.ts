import { crypt } from './cipher';
import { detect } from './detect';
import * as reloaded from './reloaded';
import type { DecodedSave, Variant } from './save';

/** Decrypt any supported save to its plain payload. */
export function decodeSave(file: Uint8Array): DecodedSave {
  const variant = detect(file);
  if (variant === 'retail') return { variant, payload: crypt(file) };
  if (variant === 'reloaded') return reloaded.decode(file);
  return { variant, payload: file };
}

/**
 * Re-encrypt an edited payload in the given variant.  Reloaded has no encoder
 * (it is decode-only everywhere else too), so an edited Reloaded save is
 * written back as a retail save; the container itself is identical.
 */
export function encodePayload(variant: Variant, payload: Uint8Array): Uint8Array {
  if (variant === 'revised') return payload.slice();
  return crypt(payload);
}

/** What an edited payload is actually written as. */
export function outputVariant(variant: Variant): Variant {
  return variant === 'reloaded' ? 'retail' : variant;
}
