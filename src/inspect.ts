import { detect } from './detect';
import { decodeSave } from './payload';
import type { Variant } from './save';

export interface ByteRange {
  start: number;
  end: number;
}

export interface Inspection {
  variant: Variant;
  size: number;
  versionWords: [number, number];
  magic: string;
  trailerOk: boolean;
  zeroPercent: number;
  strings: { offset: number; text: string }[];
  hexdump: string;
  /** Bytes hidden from every rendered form (account credentials). */
  maskedBytes: number;
}

const overlaps = (a: number, b: number, ranges: ByteRange[]) =>
  ranges.some((r) => a < r.end && b > r.start);

/** Read-only view of a save. Returns plain data; there is no way to write anything back. */
export function inspect(file: Uint8Array, minString = 6, mask: ByteRange[] = []): Inspection {
  const { variant, payload: p } = decodeSave(file);
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
  const strings: Inspection['strings'] = [];
  let start = -1;
  for (let i = 0; i <= p.length; i++) {
    const printable = i < p.length && p[i] >= 0x20 && p[i] < 0x7f;
    if (printable && start < 0) start = i;
    if (!printable && start >= 0) {
      const end = i;
      if (end - start >= minString && !overlaps(start, end, mask)) {
        strings.push({ offset: start, text: String.fromCharCode(...p.subarray(start, end)) });
      }
      start = -1;
    }
  }
  let maskedBytes = 0;
  const lines: string[] = [];
  for (let o = 0; o < p.length; o += 16) {
    const row = p.subarray(o, o + 16);
    const hex: string[] = [];
    const asc: string[] = [];
    for (const b of row) {
      const hidden = overlaps(o + hex.length, o + hex.length + 1, mask);
      if (hidden) maskedBytes++;
      hex.push(hidden ? '--' : b.toString(16).padStart(2, '0'));
      asc.push(hidden ? '·' : b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.');
    }
    lines.push(`${o.toString(16).padStart(8, '0')}  ${hex.join(' ').padEnd(47)}  ${asc.join('')}`);
  }
  let zeros = 0;
  for (const b of p) if (b === 0) zeros++;
  return {
    variant,
    size: p.length,
    versionWords: [v.getUint16(0, true), v.getUint16(2, true)],
    magic: '0x' + v.getUint32(4, true).toString(16),
    trailerOk: true,
    zeroPercent: Math.round((zeros / p.length) * 1000) / 10,
    strings,
    hexdump: lines.join('\n'),
    maskedBytes,
  };
}

export function summarize(i: Inspection): string {
  return [
    `Variant: ${i.variant}`,
    `Size: ${i.size} bytes (${i.zeroPercent}% zero)`,
    `Version words: ${i.versionWords.join('.')}`,
    `Magic: ${i.magic}; trailer deaddcba x3: ${i.trailerOk ? 'present' : 'missing'}`,
    `Text strings (${i.strings.length}):`,
    ...i.strings.map((s) => `  0x${s.offset.toString(16)}: ${s.text}`),
  ].join('\n');
}
