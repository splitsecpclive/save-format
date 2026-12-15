import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeSave } from '../src/payload';
import { parseSave } from '../src/model';
import { child, children, hashKey, keyOf, nameOf, parseContainer, value } from '../src/container';

const base = decodeSave(new Uint8Array(readFileSync(new URL('./fixtures/fresh.sav', import.meta.url)))).payload;
const copy = () => base.slice();
const view = (p: Uint8Array) => new DataView(p.buffer, p.byteOffset, p.byteLength);
const root = (p: Uint8Array) => parseContainer(p).root;

describe('hashKey', () => {
  it('is the complement of the standard CRC-32 (check value of "123456789" is 0xCBF43926)', () => {
    expect(hashKey('123456789')).toBe(~0xcbf43926 >>> 0);
  });

  it('gives the empty name the initial register', () => {
    expect(hashKey('')).toBe(0xffffffff);
  });

  it('is case sensitive', () => {
    expect(hashKey('Time')).not.toBe(hashKey('time'));
    expect(hashKey('episode1')).not.toBe(hashKey('Episode1'));
  });

  it('agrees with the generated name table for known members', () => {
    for (const name of ['Online', 'Garage', 'Unlockables', 'PaletteIndex', 'Musclecar_01']) {
      expect(hashKey(name)).toBe(keyOf(name));
    }
  });
});

describe('cars only Revised has', () => {
  it('are named both ways, with the keys a Revised save stores', () => {
    for (const [key, name] of [
      [0x71cda45d, 'Musclecar_17'],
      [0x63a7bacb, 'Supercar_19'],
      [0xbebf2a33, 'Truck_09'],
      [0x3288bed7, 'Unique_23'],
    ] as const) {
      expect(nameOf(key)).toBe(name);
      expect(keyOf(name)).toBe(key);
    }
  });
});

describe('championship table', () => {
  const tableOf = (p: Uint8Array) => {
    const season = child(root(p), keyOf('SeasonMode'))!;
    return child(child(season, keyOf('championship'))!, keyOf('championshipTable'))!;
  };

  it('reads a stored result and keeps the others unset', () => {
    const p = copy();
    const player = children(tableOf(p))[2];
    // episode 5, the sixth record of player2
    view(p).setUint16(player.offset + 8 + 5 * 6 + 4, 7, true);
    const row = parseSave(p).season.championship.table.find((r) => r.player === 2)!;
    expect(row.episodes[5]).toBe(7);
    expect(row.episodes.filter((v) => v !== null)).toHaveLength(1);
    expect(parseSave(p).season.championship.table.filter((r) => r.player !== 2).every((r) => r.episodes.every((v) => v === null))).toBe(true);
  });

  it('reads 0 as a real result, not as unset', () => {
    const p = copy();
    view(p).setUint16(children(tableOf(p))[0].offset + 8 + 4, 0, true);
    expect(parseSave(p).season.championship.table[0].episodes[0]).toBe(0);
  });

  it('places a result by the episode key, not by its position', () => {
    const p = copy();
    const player = children(tableOf(p))[0];
    const v = view(p);
    // swap the first two records' keys: episode 1 now comes first
    v.setUint32(player.offset + 8, hashKey('episode1'), true);
    v.setUint32(player.offset + 8 + 6, hashKey('episode0'), true);
    v.setUint16(player.offset + 8 + 4, 11, true);
    expect(parseSave(p).season.championship.table[0].episodes.slice(0, 2)).toEqual([null, 11]);
  });

  it('drops a player whose block holds a key that is not an episode', () => {
    const p = copy();
    view(p).setUint32(children(tableOf(p))[3].offset + 8, 0x12345678, true);
    const table = parseSave(p).season.championship.table;
    expect(table.map((r) => r.player)).toEqual([0, 1, 2, 4, 5, 6, 7]);
  });
});

describe('takedown table', () => {
  const anchor = (p: Uint8Array) => {
    const gp = child(root(p), keyOf('GameProgression'))!;
    const n = value(gp, keyOf('NumTakedownsTrigged'))!;
    return n.offset + n.size;
  };

  it('reads counters of a unit', () => {
    const p = copy();
    const at = anchor(p) + 3 * 36;
    for (let i = 0; i < 8; i++) view(p).setUint32(at + 4 + i * 4, i + 1, true);
    expect(parseSave(p).stats.takedownTable[3]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseSave(p).stats.takedownTable[2]).toEqual(Array(8).fill(0));
  });

  it('stops at the first unit that does not start with its key', () => {
    const p = copy();
    view(p).setUint32(anchor(p) + 5 * 36, 0, true);
    expect(parseSave(p).stats.takedownTable).toHaveLength(5);
  });

  it('is empty when the first unit is not there', () => {
    const p = copy();
    view(p).setUint32(anchor(p), 0xdeadbeef, true);
    expect(parseSave(p).stats.takedownTable).toEqual([]);
  });
});

describe('track records', () => {
  const lh2 = (p: Uint8Array) => child(root(p), keyOf('TrackRecords'))!.offset + 8 + 8 + 4 * 12;

  it('reads a set odd record, which keeps its padding word', () => {
    const p = copy();
    view(p).setUint32(lh2(p) + 12 + 4, 0x11223344, true); // the record after LH2
    const records = parseSave(p).trackRecords.records;
    expect(records).toHaveLength(200);
    expect(records[5].value).toBe(0x11223344);
  });

  it('reads a set LH record, which the game writes without the padding word', () => {
    const p = copy();
    const o = lh2(p);
    view(p).setUint32(o + 4, 0x11223344, true);
    const shorter = new Uint8Array(p.length - 4);
    shorter.set(p.subarray(0, o + 8));
    shorter.set(p.subarray(o + 12), o + 8);
    const records = parseSave(shorter).trackRecords.records;
    expect(records).toHaveLength(200);
    expect(records[4]).toEqual({ key: keyOf('LH2'), name: 'LH2', value: 0x11223344 });
    expect(records.map((r) => r.key)).toEqual(parseSave(base).trackRecords.records.map((r) => r.key));
  });

  it('keeps the record order of the file', () => {
    const records = parseSave(base).trackRecords.records;
    const tr = child(root(base), keyOf('TrackRecords'))!;
    records.forEach((r, i) => expect(view(base).getUint32(tr.offset + 16 + i * 12, true)).toBe(r.key));
  });

  it('is empty when the block does not start with its version', () => {
    const p = copy();
    const tr = child(root(p), keyOf('TrackRecords'))!;
    view(p).setUint32(tr.offset + 8, keyOf('LH0'), true); // the first member is no longer Version
    expect(parseSave(p).trackRecords.records).toEqual([]);
    expect(parseSave(p).trackRecords.version).toBeNull();
  });
});

describe('a save with the sections missing', () => {
  it('has no championship table, takedown table or track records without their sections', () => {
    // Re-read only the season: a payload made of nothing but the root, with no sections.
    const minimal = new Uint8Array(8 + 8 + 4 + 12);
    const v = view(minimal);
    v.setUint16(0, 4, true);
    v.setUint16(2, 3, true);
    v.setUint32(4, 0xcdab0df0, true);
    v.setUint32(8, keyOf('Root'), true);
    v.setUint32(12, 0xbadcadde, true);
    v.setUint32(16, 0xbadcadde, true);
    v.setUint32(20, 0xbadcadde, true);
    const parsed = parseSave(minimal);
    expect(parsed.season.championship.table).toEqual([]);
    expect(parsed.stats.takedownTable).toEqual([]);
    expect(parsed.trackRecords.records).toEqual([]);
  });
});
