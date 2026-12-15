import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SaveBuilder, buildSave } from '../src/builder';
import { parseSave } from '../src/model';
import { hashKey } from '../src/container';


const read = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

describe('building a save from nothing', () => {
  it('reproduces a brand-new Steam profile byte for byte, apart from the online login', () => {
    const real = read('new-profile.sav');
    expect(SaveBuilder.fresh('retail').onlineLogin('CleanTest').build()).toEqual(real);
    expect(SaveBuilder.fresh('retail').build().length).toBe(real.length - 3);
  });

  it('reproduces the profile the game writes after the Controls screen was opened', () => {
    const real = read('new-profile-controls.sav');
    const b = SaveBuilder.fresh('retail').onlineLogin('CleanTest').set('GameProgression/HasPlayedTutorial', true).defaultControls();
    expect(b.build()).toEqual(real);
    expect(b.bindings(0)).toHaveLength(57);
    expect(b.bindings(1)).toHaveLength(57);
  });

  it('starts with no bindings stored, as the game does', () => {
    const b = SaveBuilder.fresh();
    expect(b.bindings(0)).toEqual([]);
    expect(parseSave(b.payload()).controls.configs).toEqual([]);
  });

  it('writes revised as the plain payload and refuses to write Reloaded', () => {
    const b = SaveBuilder.fresh();
    expect(b.build('revised')).toEqual(b.payload());
    expect(() => b.build('reloaded')).toThrow(/never written/);
    expect(SaveBuilder.fresh('reloaded').variant).toBe('retail');
  });

  it('keeps the online login apart from the file name and checks it', () => {
    expect(SaveBuilder.fresh().onlineLogin()).toBe('Player');
    expect(parseSave(SaveBuilder.fresh().onlineLogin('Ab').payload()).online.loginPresent).toBe(true);
    expect(() => SaveBuilder.fresh().onlineLogin('')).toThrow();
    expect(buildSave({ onlineLogin: 'Tester' }).length).toBeGreaterThan(0);
  });
});

const events = (b: SaveBuilder) => parseSave(b.payload()).season.episodes;

describe('what the builder writes is what the parser reads', () => {
  it('season events, episodes, difficulty and recent places', () => {
    const b = SaveBuilder.fresh()
      .event(3, 2, { position: 0, score: 0, time: 91.5, shownUnlockedAnim: true })
      .event(3, 3, { position: 2 })
      .episode(3, { playOrder: 2, playedComingUpMovie: true })
      .lastPositions([2, 0, -1])
      .difficulty({ race: 7, chopper: 3 });
    const p = parseSave(b.payload());
    const e = p.season.episodes[3];
    expect(e.events[2]).toMatchObject({ position: 0, score: 0, time: 91.5, played: true });
    expect(e.events[3].position).toBe(2);
    expect(e.playOrder).toBe(2);
    expect(p.season.lastPositions.slice(0, 3)).toEqual([2, 0, -1]); // the parser reads these as signed
    expect(p.season.dcb).toMatchObject({ race: 7, chopper: 3 });
    expect(events(SaveBuilder.fresh())[3].events[2].played).toBe(false);
  });

  it('refuses places that do not exist', () => {
    expect(() => SaveBuilder.fresh().event(12, 0, {})).toThrow(/No episode 12/);
    expect(() => SaveBuilder.fresh().event(0, 6, {})).toThrow(/No event 6/);
    expect(() => SaveBuilder.fresh().set('SeasonMode/Nope', 1)).toThrow(/No field/);
    expect(() => SaveBuilder.fresh().lastPositions([0, 0, 0, 0, 0, 0])).toThrow(/last five/);
  });

  it('championship standings and table', () => {
    const table = Array.from({ length: 8 }, (_, p) => Array.from({ length: 12 }, (_, e) => (e < 5 ? (p + e) % 8 : null)));
    const b = SaveBuilder.fresh().championship({
      leaderboard: [{ playerIndex: 0, points: 28 }, { playerIndex: 1, points: 21 }],
      oldLeaderboard: [{ playerIndex: 0, points: 20 }],
      table,
    });
    const c = parseSave(b.payload()).season.championship;
    expect(c.leaderboard.slice(0, 2)).toEqual([{ playerIndex: 0, points: 28 }, { playerIndex: 1, points: 21 }]);
    expect(c.oldLeaderboard[0]).toEqual({ playerIndex: 0, points: 20 });
    expect(c.table.map((r) => r.episodes)).toEqual(table);
    expect(() => SaveBuilder.fresh().championship({ table: [[70000]] })).toThrow(/Bad place/);
  });

  it('stats, takedown counters and decals', () => {
    const rows = Array.from({ length: 16 }, (_, r) => Array.from({ length: 8 }, (_, c) => r * 8 + c));
    const have = parseSave(SaveBuilder.fresh().payload()).stats.takedownTable.length;
    expect(have).toBeGreaterThan(0);
    const table = Array.from({ length: have }, (_, r) => rows[r % 16]);
    const b = SaveBuilder.fresh().stat('Total', 'Crashes', 1_000_000_007).takedowns(5, table).setDecals([1, 47, 48]);
    const p = parseSave(b.payload());
    expect(p.stats.total.find((s) => s.name === 'Crashes')?.value).toBe(7);
    expect(p.stats.takedowns).toBe(5);
    expect(p.stats.takedownTable).toEqual(table);
    expect(b.decals()).toEqual([1, 47, 48]);
    expect(() => SaveBuilder.fresh().setDecals([49])).toThrow(/does not exist/);
    expect(() => SaveBuilder.fresh().takedowns(null, [[1, 2]])).toThrow(/rows of 8/);
  });

  it('track records, in any order, with the zero-word rule', () => {
    const slots = [
      { slot: 9, id: 0x1234, best: 99_989_300 },
      { slot: 0, id: 0xdeadbeef, best: 16805 },
      { slot: 40, id: 0, best: 5 },
    ];
    const b = SaveBuilder.fresh().setRecords(slots);
    expect(b.records()).toEqual([slots[1], slots[0], slots[2]]);
    const p = parseSave(b.payload());
    expect(p.trackRecords.records.length).toBeGreaterThan(0);
    expect(p.trackRecords.records.find((r) => r.key === hashKey('RS9'))?.value).toBe(99_989_300);
    expect(SaveBuilder.fresh().setRecords([]).payload()).toEqual(SaveBuilder.fresh().payload());
    expect(() => SaveBuilder.fresh().setRecords([{ slot: 100, id: 1, best: 1 }])).toThrow(/No record slot/);
    expect(() => SaveBuilder.fresh().setRecords([slots[0], slots[0]])).toThrow(/twice/);
  });

  it('control bindings', () => {
    const b = SaveBuilder.fresh().defaultControls();
    const set = b.bindings(0);
    expect(set.length).toBeGreaterThanOrEqual(5);
    set[0] = { ...set[0], input: 0x41 };
    b.setBindings(0, set);
    expect(parseSave(b.payload()).controls.configs[0].bindings[0].input).toBe(0x41);
    b.setBindings(0, set.slice(0, set.length - 1));
    expect(b.bindings(0).length).toBe(set.length - 1);
    expect(() => b.setBindings(40, set)).toThrow(/does not exist/);
    expect(() => b.setBindings(0, Array(70).fill(set[0]))).toThrow(/holds 69/);
  });

  it('cars, login and any field by path', () => {
    const b = SaveBuilder.fresh().favouriteVehicle(1, 'Musclecar_01').onlinePassword('pw').set('Settings/Settings/Difficulty', 2);
    expect(parseSave(b.payload()).garage.favouriteVehicles[1]).toBe('Musclecar_01');
    expect(b.get('Online/RVData/RVPassword')).toBe('pw');
    expect(b.get('Settings/Settings/Difficulty')).toBe(2);
    expect(b.fields().length).toBeGreaterThan(1000);
    expect(b.has('Garage/FavouriteVehicle0')).toBe(true);
  });

  it('unlocks, and clones that do not share edits', () => {
    const b = SaveBuilder.fresh().unlock({ story: true, quickPlay: true, extras: true });
    const p = parseSave(b.payload());
    expect(p.season.completedEvents).toBe(p.season.totalEvents);
    const c = b.clone().set('SeasonMode/CurrentEpisode', 5);
    expect(b.get('SeasonMode/CurrentEpisode')).not.toBe(5);
    expect(c.get('SeasonMode/CurrentEpisode')).toBe(5);
  });
});

describe('fixtures hold placeholders only', () => {
  it('every synthetic profile has a placeholder login and password', async () => {
    const { allFiles, PLACEHOLDER_LOGIN, PLACEHOLDER_PASSWORD } = await import('./synthetic');
    const files = allFiles();
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const f of files) {
      const b = SaveBuilder.fromPayload(f.payload);
      expect([ 'Player', PLACEHOLDER_LOGIN ]).toContain(b.onlineLogin());
      expect(['', PLACEHOLDER_PASSWORD]).toContain(b.get('Online/RVData/RVPassword'));
    }
  });

  it('no other string in a built save looks personal', () => {
    const allowed = new Set(['Controller Config A', 'Player', 'Placeholder', 'placeholder1', '']);
    const strings = SaveBuilder.fresh().fields().filter((f) => f.kind === 'string').map((f) => f.value);
    for (const s of strings) expect(allowed.has(s as string)).toBe(true);
  });
});
