export type Variant = 'retail' | 'revised' | 'reloaded';

export interface DecodedSave {
  variant: Variant;
  /** Decrypted payload, starting with the version word and the 0xCDAB0DF0 magic. */
  payload: Uint8Array;
}

export const MAGIC = 0xcdab0df0;
export const TRAILER = 0xbadcadde; // bytes de ad dc ba, repeated 3 times at the end
