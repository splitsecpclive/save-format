import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSave } from '../src/payload';
import { encodeLeaf, leafValue, readTree, writeTree, type Leaf } from '../src/tree';
import { hashKey } from '../src/container';

const fresh = decodeSave(new Uint8Array(readFileSync(new URL('./fixtures/fresh.sav', import.meta.url)))).payload;

describe('editable tree', () => {
  it('writes an untouched save back byte for byte', () => {
    expect(writeTree(readTree(fresh))).toEqual(fresh);
  });

  it('encodes each kind of value the way the game does', () => {
    const k = hashKey('Anything');
    expect([...encodeLeaf(k, 'bool', true).subarray(4)]).toEqual([1]);
    expect([...encodeLeaf(k, 'int', 258).subarray(4)]).toEqual([2, 1, 0, 0]);
    expect([...encodeLeaf(k, 'int', -1).subarray(4)]).toEqual([255, 255, 255, 255]);
    expect([...encodeLeaf(k, 'float', 1).subarray(4)]).toEqual([0, 0, 128, 63]);
    expect(encodeLeaf(k, 'double', 1).length).toBe(12);
    expect([...encodeLeaf(k, 'string', 'ab').subarray(4)]).toEqual([2, 0, 97, 98]);
    for (const [kind, v] of [['bool', true], ['int', 70000], ['float', 0.5], ['double', 2.25], ['string', 'PC']] as const) {
      const leaf: Leaf = { type: 'leaf', key: k, kind, bytes: encodeLeaf(k, kind, v) };
      expect(leafValue(leaf)).toBe(v);
    }
  });

  it('rejects values a field cannot hold', () => {
    const k = hashKey('Anything');
    expect(() => encodeLeaf(k, 'bool', 1)).toThrow(/true or false/);
    expect(() => encodeLeaf(k, 'int', 1.5)).toThrow(/32-bit integer/);
    expect(() => encodeLeaf(k, 'int', 2 ** 32)).toThrow(/32-bit integer/);
    expect(() => encodeLeaf(k, 'string', 'é')).toThrow(/printable ASCII/);
    expect(() => encodeLeaf(k, 'float', Infinity)).toThrow(/finite/);
  });
});
