/**
 * An editable copy of a save's container.
 *
 * Every item keeps the bytes it was read from, so a tree that was not edited writes back
 * byte for byte, whatever the parser could or could not decode. Editing a value replaces
 * only that item's bytes; sections that grow or shrink (a longer name, say) need no fix-ups
 * because nothing in the container stores an offset.
 */
import { MAGIC, END, hashKey, keyOf, nameOf, parseContainer, type SaveItem, type SaveNode } from './container';
import type { Kind } from './names';

export interface Leaf {
  type: 'leaf';
  key: number;
  kind: Kind;
  /** The whole item: the 4-byte key followed by the value. */
  bytes: Uint8Array;
}

export interface Raw {
  type: 'raw';
  bytes: Uint8Array;
}

export interface Branch {
  type: 'branch';
  key: number;
  items: Item[];
}

export type Item = Leaf | Raw | Branch;

export interface Tree {
  version: [number, number];
  root: Branch;
}

export type Value = number | boolean | string;

const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

function copy(payload: Uint8Array, item: SaveItem): Item {
  if (item.type === 'node') return { type: 'branch', key: item.key, items: item.items.map((i) => copy(payload, i)) };
  if (item.type === 'raw') return { type: 'raw', bytes: payload.slice(item.offset, item.offset + item.size) };
  return { type: 'leaf', key: item.key, kind: item.kind, bytes: payload.slice(item.offset, item.offset + item.size) };
}

export function readTree(payload: Uint8Array): Tree {
  const c = parseContainer(payload);
  return { version: c.version, root: copy(payload, c.root) as Branch };
}

function sizeOf(item: Item): number {
  if (item.type === 'branch') return 12 + item.items.reduce((n, i) => n + sizeOf(i), 0);
  return item.bytes.length;
}

export function writeTree(tree: Tree): Uint8Array {
  const out = new Uint8Array(4 + sizeOf(tree.root));
  const v = view(out);
  v.setUint16(0, tree.version[0], true);
  v.setUint16(2, tree.version[1], true);
  let at = 4;
  const put = (item: Item): void => {
    if (item.type === 'branch') {
      v.setUint32(at, MAGIC, true);
      v.setUint32(at + 4, item.key, true);
      at += 8;
      for (const i of item.items) put(i);
      v.setUint32(at, END, true);
      at += 4;
    } else {
      out.set(item.bytes, at);
      at += item.bytes.length;
    }
  };
  put(tree.root);
  return out;
}

/** The value of a leaf, read from its bytes. */
export function leafValue(leaf: Leaf): Value {
  const b = leaf.bytes;
  const v = view(b);
  switch (leaf.kind) {
    case 'bool': return b[4] === 1;
    case 'int': return v.getUint32(4, true);
    case 'float': return v.getFloat32(4, true);
    case 'double': return v.getFloat64(4, true);
    case 'string': {
      const len = v.getUint16(4, true);
      return String.fromCharCode(...b.subarray(6, 6 + len));
    }
  }
}

/** The bytes of a leaf of this kind holding `value`. */
export function encodeLeaf(key: number, kind: Kind, value: Value): Uint8Array {
  const name = nameOf(key) ?? `#${key.toString(16)}`;
  const fail = (what: string): never => { throw new Error(`${name} takes ${what}, got ${JSON.stringify(value)}`); };
  let out: Uint8Array;
  if (kind === 'bool') {
    if (typeof value !== 'boolean') fail('true or false');
    out = new Uint8Array(5);
    out[4] = value ? 1 : 0;
  } else if (kind === 'int') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < -0x80000000 || value > 0xffffffff) fail('a 32-bit integer');
    out = new Uint8Array(8);
    view(out).setUint32(4, (value as number) >>> 0, true);
  } else if (kind === 'float') {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('a finite number');
    out = new Uint8Array(8);
    view(out).setFloat32(4, value as number, true);
  } else if (kind === 'double') {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('a finite number');
    out = new Uint8Array(12);
    view(out).setFloat64(4, value as number, true);
  } else {
    if (typeof value !== 'string' || value.length > 0xffff || !/^[\x20-\x7e]*$/.test(value)) fail('printable ASCII text');
    const s = value as string;
    out = new Uint8Array(6 + s.length);
    view(out).setUint16(4, s.length, true);
    for (let i = 0; i < s.length; i++) out[6 + i] = s.charCodeAt(i);
  }
  view(out).setUint32(0, key, true);
  return out;
}

/** The key a path segment names: a known member name, or `#` and the key in hex. */
export function segmentKey(name: string): number {
  if (name.startsWith('#')) return parseInt(name.slice(1), 16) >>> 0;
  return keyOf(name) || hashKey(name);
}

export const segmentName = (key: number): string => nameOf(key) ?? `#${key.toString(16)}`;

/** `Name` or `Name@n`: the n-th (from 0) member with that name. */
export function parseSegment(seg: string): { key: number; index: number } {
  const m = /^(.*?)(?:@(\d+))?$/.exec(seg)!;
  return { key: segmentKey(m[1]), index: m[2] ? Number(m[2]) : 0 };
}

export function nth<T extends Item>(items: Item[], key: number, index: number, type: T['type']): T | undefined {
  let n = 0;
  for (const i of items) {
    if (i.type === type && (i as Leaf | Branch).key === key && n++ === index) return i as T;
  }
  return undefined;
}

