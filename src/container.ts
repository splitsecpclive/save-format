/**
 * Tolerant parser for the decrypted Split/Second save payload.
 *
 * The payload is an Oats::cSerialiseBIN stream:
 *
 *   node  := u32 MAGIC, u32 key, item*, u32 END
 *   item  := node | u32 key, value
 *   value := bool (u8) | int/float (u32) | double (u64) | string (u16 len + bytes)
 *
 * `key` is crc32(name) ^ 0xffffffff (see `scripts/extract_names.py`); the file
 * stores no type tags, so a member's type has to come from the name.  Anything
 * that cannot be decoded is kept verbatim as a raw region, so the parser never
 * throws on a save from a slightly different build.
 */
import { KINDS, KNOWN_KEYS, NAMES, type Kind } from './names';

export const MAGIC = 0xcdab0df0;
export const END = 0xbadcadde;

export interface SaveValue {
  type: 'value';
  key: number;
  name: string | null;
  kind: Kind;
  offset: number;
  size: number;
  value: number | boolean | string;
}

export interface SaveRaw {
  type: 'raw';
  offset: number;
  size: number;
  /** The bytes themselves, so callers can decode containers by hand. */
  data: Uint8Array;
}

export interface SaveNode {
  type: 'node';
  key: number;
  name: string | null;
  offset: number;
  size: number;
  items: SaveItem[];
}

export type SaveItem = SaveNode | SaveValue | SaveRaw;

export interface Container {
  version: [number, number];
  root: SaveNode;
  /** Payload bytes covered by nodes or decoded values (0..1). */
  coverage: number;
  rawBytes: number;
  nodes: number;
}

function u16(d: Uint8Array, o: number): number {
  return d[o] | (d[o + 1] << 8);
}

function u32(d: Uint8Array, o: number): number {
  return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
}

function f32(d: Uint8Array, o: number): number {
  return new DataView(d.buffer, d.byteOffset + o, 4).getFloat32(0, true);
}

function f64(d: Uint8Array, o: number): number {
  return new DataView(d.buffer, d.byteOffset + o, 8).getFloat64(0, true);
}

export function nameOf(key: number): string | null {
  return NAMES[key] || EXTRA.get(key) || null;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * The key the game stores for a member name: the reflected CRC-32 register (init 0xffffffff,
 * polynomial 0xedb88320) with no final inversion, i.e. `~crc32(name)` against a standard CRC-32. Unlike `keyOf` this needs no table entry, so it works for names the game
 * executable does not spell out (the championship table's `episode0`..`episode9`: verified
 * against a fresh profile, where all twelve episode keys match).
 */
export function hashKey(name: string): number {
  let c = 0xffffffff;
  for (let i = 0; i < name.length; i++) c = CRC_TABLE[(c ^ name.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  return c >>> 0; // the register as it stands: the complement of the standard CRC-32
}

/**
 * Cars only Revised has. The retail executable the name table is generated from does not spell
 * them out; each was found by hashing candidate names against a Revised save.
 */
const EXTRA_NAMES = [
  'Musclecar_17', 'Musclecar_18', 'Musclecar_19',
  'Supercar_17', 'Supercar_18', 'Supercar_19', 'Supercar_20',
  'Truck_09',
  'Unique_21', 'Unique_22', 'Unique_23',
];
const EXTRA = new Map(EXTRA_NAMES.map((n) => [hashKey(n), n]));

const BY_NAME = new Map<string, number>();
for (const [k, v] of Object.entries(NAMES)) if (v) BY_NAME.set(v, Number(k));
for (const [k, v] of EXTRA) BY_NAME.set(v, k);

export function keyOf(name: string): number {
  return BY_NAME.get(name) ?? 0;
}

function stringAt(d: Uint8Array, o: number, end: number): { end: number; value: string } | null {
  if (o + 2 > end) return null;
  const len = u16(d, o);
  if (len > 4096 || o + 2 + len > end) return null;
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = d[o + 2 + i];
    if (c < 0x20 || c > 0x7e) return null;
    s += String.fromCharCode(c);
  }
  return { end: o + 2 + len, value: s };
}

interface Candidate {
  kind: Kind;
  end: number;
  value: number | boolean | string;
}

/** Every way the value at `o` could be read, most likely first. */
function candidates(d: Uint8Array, o: number, end: number, key: number): Candidate[] {
  const known = KINDS[key];
  const out: Candidate[] = [];
  const push = (kind: Kind) => {
    if (known && known !== kind) return;
    if (kind === 'bool') {
      if (o + 5 <= end && d[o + 4] <= 1) out.push({ kind, end: o + 5, value: d[o + 4] === 1 });
    } else if (kind === 'int') {
      if (o + 8 <= end) out.push({ kind, end: o + 8, value: u32(d, o + 4) });
    } else if (kind === 'float') {
      if (o + 8 <= end) out.push({ kind, end: o + 8, value: f32(d, o + 4) });
    } else if (kind === 'string') {
      const s = stringAt(d, o + 4, end);
      if (s) out.push({ kind, end: s.end, value: s.value });
    } else if (kind === 'double') {
      if (o + 12 <= end) out.push({ kind, end: o + 12, value: f64(d, o + 4) });
    }
  };
  if (known) push(known);
  else {
    push('int');
    push('bool');
    push('string');
    push('double');
  }
  return out;
}

/** A key we are willing to see in a decoded member list. */
function keyAllowed(key: number): boolean {
  return KNOWN_KEYS.has(key);
}

class Builder {
  d: Uint8Array;
  match = new Map<number, number>();
  nodes = 0;
  rawBytes = 0;
  unknownBytes = 0;

  constructor(d: Uint8Array) {
    this.d = d;
  }

  /**
   * Pair every section marker with its end marker.  The stream is well nested;
   * a marker that cannot be paired is treated as data rather than an error so a
   * damaged or newer save still decodes as far as it can.
   */
  pair(): void {
    const stack: number[] = [];
    for (let i = 0; i + 4 <= this.d.length; i++) {
      const w = u32(this.d, i);
      if (w === MAGIC) stack.push(i);
      else if (w === END && stack.length) this.match.set(stack.pop()!, i);
    }
  }

  node(o: number): SaveNode {
    const close = this.match.get(o);
    if (close === undefined) throw new Error(`unmatched section at 0x${o.toString(16)}`);
    this.nodes++;
    const key = u32(this.d, o + 4);
    const n: SaveNode = {
      type: 'node', key, name: nameOf(key), offset: o, size: close + 4 - o, items: [],
    };
    this.fill(n, o + 8, close);
    return n;
  }

  fill(n: SaveNode, a: number, b: number): void {
    const d = this.d;
    let pos = a;
    let region = a;
    while (pos < b) {
      if (u32(d, pos) === MAGIC && this.match.has(pos)) {
        if (region < pos) this.solve(n, region, pos);
        const child = this.node(pos);
        n.items.push(child);
        pos = child.offset + child.size;
        region = pos;
      } else {
        pos++;
      }
    }
    if (region < b) this.solve(n, region, b);
  }

  /** Decode a non-node region, preferring an exact cover, then a flag list. */
  solve(n: SaveNode, a: number, b: number): void {
    const exact = this.exact(a, b);
    if (exact) return void n.items.push(...exact);

    const flags = this.flagList(a, b);
    if (flags) return void n.items.push(...flags);

    const { items, consumed } = this.prefix(a, b);
    n.items.push(...items);
    if (consumed < b) this.raw(n, a + consumed, b);
  }

  raw(n: SaveNode, a: number, b: number): void {
    const data = this.d.subarray(a, b);
    n.items.push({ type: 'raw', offset: a, size: b - a, data });
    this.rawBytes += b - a;
    // Bytes kept verbatim inside a named section are still located and can be
    // read by the section decoders; only data in unnamed sections is unknown.
    if (!n.name) this.unknownBytes += b - a;
  }

  value(key: number, c: Candidate, o: number): SaveValue {
    return {
      type: 'value', key, name: nameOf(key), kind: c.kind,
      offset: o, size: c.end - o, value: c.value,
    };
  }

  /** Find a parse that covers [a,b) exactly using only known members. */
  exact(a: number, b: number): SaveValue[] | null {
    const d = this.d;
    const out: SaveValue[] = [];
    const failed = new Set<number>();
    const dfs = (o: number): boolean => {
      if (o === b) return true;
      if (o > b || failed.has(o)) return false;
      const key = u32(d, o);
      if (out.length && !keyAllowed(key)) return false;
      for (const c of candidates(d, o, b, key)) {
        out.push(this.value(key, c, o));
        if (dfs(c.end)) return true;
        out.pop();
      }
      failed.add(o);
      return false;
    };
    return dfs(a) ? out : null;
  }

  /**
   * A region made only of (u32 key, u8 0/1) pairs with data-file names (tracks,
   * game modes, unlock flags).  Names are unknown, so the pairs are only
   * meaningful as a count of set flags.
   */
  flagList(a: number, b: number): SaveValue[] | null {
    const len = b - a;
    if (len < 5 || len % 5 !== 0) return null;
    const d = this.d;
    const out: SaveValue[] = [];
    for (let o = a; o < b; o += 5) {
      const key = u32(d, o);
      const v = d[o + 4];
      if (v > 1 || key === 0) return null;
      out.push({ type: 'value', key, name: nameOf(key), kind: 'bool', offset: o, size: 5, value: v === 1 });
    }
    return out;
  }

  /** Decode as many known members from the front as possible. */
  prefix(a: number, b: number): { items: SaveValue[]; consumed: number } {
    const d = this.d;
    const items: SaveValue[] = [];
    let o = a;
    while (o < b) {
      const key = u32(d, o);
      if (!keyAllowed(key)) break;
      const c = candidates(d, o, b, key)[0];
      if (!c) break;
      items.push(this.value(key, c, o));
      o = c.end;
    }
    return { items, consumed: o - a };
  }
}

export function parseContainer(p: Uint8Array): Container {
  if (p.length < 8) throw new Error('save payload is too small');
  if (u32(p, 4) !== MAGIC) throw new Error('save payload has no section marker');
  const b = new Builder(p);
  b.pair();
  const root = b.node(4);
  return {
    version: [u16(p, 0), u16(p, 2)],
    root,
    coverage: p.length ? Math.max(0, (root.size - b.unknownBytes) / p.length) : 0,
    rawBytes: b.rawBytes,
    nodes: b.nodes,
  };
}

/** Flatten a node tree into its decoded value items. */
export function allValues(n: SaveNode, out: SaveValue[] = []): SaveValue[] {
  for (const it of n.items) {
    if (it.type === 'value') out.push(it);
    else if (it.type === 'node') allValues(it, out);
  }
  return out;
}

export function child(n: SaveNode, key: number): SaveNode | undefined {
  return n.items.find((i): i is SaveNode => i.type === 'node' && i.key === key);
}

export function children(n: SaveNode): SaveNode[] {
  return n.items.filter((i): i is SaveNode => i.type === 'node');
}

export function rawItems(n: SaveNode): SaveRaw[] {
  return n.items.filter((i): i is SaveRaw => i.type === 'raw');
}

export function value(n: SaveNode, key: number): SaveValue | undefined {
  return n.items.find((i): i is SaveValue => i.type === 'value' && i.key === key);
}

export function values(n: SaveNode): SaveValue[] {
  return n.items.filter((i): i is SaveValue => i.type === 'value');
}
