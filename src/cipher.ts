// Container cipher: plain[i] = cipher[i] ^ (i & 0xff) ^ key[i & 15].
// Retail's key is a constant in the Steam SplitSecond.exe.
export const RETAIL_KEY = Uint8Array.from([
  0xe8, 0x96, 0xd4, 0xe1, 0xbd, 0xfc, 0x0e, 0x37, 0x4a, 0x75, 0x83, 0x11, 0x54, 0xa2, 0x54, 0xf6,
]);

/** XOR stream with a 16-byte key; symmetric. Internal: callers use the per-variant modules. */
export function xorStream(data: Uint8Array, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ (i & 0xff) ^ key[i & 15];
  return out;
}

/** Retail encrypt/decrypt. */
export function crypt(data: Uint8Array): Uint8Array {
  return xorStream(data, RETAIL_KEY);
}
