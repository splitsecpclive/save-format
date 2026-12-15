export type Variant = 'retail' | 'revised' | 'reloaded';

export interface DecodedSave {
  variant: Variant;
  /** Decrypted payload, starting with the version word and the 0xCDAB0DF0 magic. */
  payload: Uint8Array;
}

export const MAGIC = 0xcdab0df0;
export const TRAILER = 0xbadcadde; // bytes de ad dc ba: a section's closing marker. A file ends in three
// of them only because Root, Controls and the inner Controls close together (Controls is last).
