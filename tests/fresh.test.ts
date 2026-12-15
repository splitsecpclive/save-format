// A real retail profile written by the game (tests/fixtures/fresh.sav, supplied by the project
// maintainer on 2026-12-15). It is lightly used, not new: the maintainer had changed the volumes,
// played the tutorial, picked a favourite car and rebound the keys (checked against a brand-new
// Steam profile, tests/fixtures/new-profile.sav). Everything asserted here was read off that file,
// so these tests are a record of what a profile contains. Values that only a played profile can
// explain are noted as such in docs/save-fields.md, not asserted here.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeSave, encodePayload } from '../src/payload';
import { detect, filenameForProfile, profileFromFilename } from '../src/detect';
import { convert } from '../src/convert';
import { crypt } from '../src/cipher';
import { parseSave } from '../src/model';
import {
  child, children, hashKey, keyOf, parseContainer, value, values, MAGIC_TRAILER_FOR_TESTS,
} from './helpers';
import { applyUnlocks } from '../src/patch';
import { readProfileName, renameProfile } from '../src/profile';
import {
  copyOnlineCredentials, setOnlineCredentials, setOnlineRaceForm,
} from '../src/online';
import { inspect } from '../src/inspect';

const file = new Uint8Array(readFileSync(new URL('./fixtures/fresh.sav', import.meta.url)));
const { payload } = decodeSave(file);
const save = parseSave(payload);
const root = parseContainer(payload).root;

const u32 = (p: Uint8Array, o: number) => new DataView(p.buffer, p.byteOffset, p.byteLength).getUint32(o, true);

describe('container', () => {
  it('is a retail save of 57 543 bytes', () => {
    expect(detect(file)).toBe('retail');
    expect(file.length).toBe(57_543);
    expect(payload.length).toBe(57_543);
  });

  it('round-trips byte for byte', () => {
    expect(crypt(payload)).toEqual(file);
    expect(encodePayload('retail', payload)).toEqual(file);
  });

  it('is the same container as Revised, which stores it unencrypted', () => {
    const revised = convert(file, 'revised');
    expect(revised).toEqual(payload);
    expect(detect(revised)).toBe('revised');
    expect(convert(revised, 'retail')).toEqual(file);
  });

  it('starts with the version words 4 and 3, then the section marker', () => {
    expect(save.version).toEqual([4, 3]);
    expect(u32(payload, 0)).toBe(0x00030004);
    expect(root.name).toBe('Root');
    expect(root.offset).toBe(4);
  });

  it('is one tree: Root spans the whole payload and every section is paired', () => {
    expect(root.offset + root.size).toBe(payload.length);
    expect(save.container.nodes).toBe(232);
  });

  it('has the three closing markers because Root, Controls and its inner Controls close together', () => {
    for (let k = 1; k <= 3; k++) expect(u32(payload, payload.length - 4 * k)).toBe(MAGIC_TRAILER_FOR_TESTS);
    // The fourth from the end is raw controller data, not a marker.
    expect(u32(payload, payload.length - 16)).not.toBe(MAGIC_TRAILER_FOR_TESTS);
    const controls = child(root, keyOf('Controls'))!;
    const inner = child(controls, keyOf('Controls'))!;
    expect(inner.offset + inner.size).toBe(payload.length - 8);
    expect(controls.offset + controls.size).toBe(payload.length - 4);
  });

  it('is decoded almost completely: only the controller blob is raw', () => {
    expect(save.coverage).toBeGreaterThan(0.999);
    const raws: string[] = [];
    const walk = (n: typeof root, path: string) => {
      for (const it of n.items) {
        if (it.type === 'raw') raws.push(`${path}:${it.size}`);
        else if (it.type === 'node') walk(it, `${path}/${it.name}`);
      }
    };
    walk(root, '');
    const nonTable = raws.filter((r) => !r.includes('/championshipTable/'));
    expect(nonTable).toEqual(['/Controls/Controls:45180']);
    expect(raws.length - nonTable.length).toBe(8); // one 72-byte block per championship player
  });

  it('lists its top-level sections in the order the game writes them', () => {
    expect(children(root).map((n) => n.name)).toEqual([
      'Settings', 'QuickRace', 'GameProgression', 'SeasonMode', 'Unlockables', 'Garage', 'Online',
      'TrackRecords', 'Decals', 'Controls',
    ]);
    expect(save.settings.fileVersion).toBe(1);
  });
});

describe('profile name and credentials', () => {
  it('is WentTheFox, and the profile name is the saved login (RVLogin)', () => {
    expect(readProfileName(file)).toBe('WentTheFox');
    const rv = child(child(root, keyOf('Online'))!, keyOf('RVData'))!;
    expect(value(rv, keyOf('RVLogin'))!.value).toBe('WentTheFox');
    expect(value(rv, keyOf('RVPassword'))!.value).toBe('');
    expect(save.online.loginPresent).toBe(true);
    expect(save.online.passwordPresent).toBe(false);
  });

  it('is found by the filename the game uses', () => {
    expect(filenameForProfile('WentTheFox')).toBe('_57656e74546865466f78.sav');
    expect(profileFromFilename('_57656e74546865466f78.sav')).toBe('WentTheFox');
  });

  it('is found through the RVLogin key: the profile-name anchor is its last three bytes', () => {
    expect(keyOf('RVLogin')).toBe(0xa1e520fc);
  });

  it('renaming the profile and setting the login are the same edit', () => {
    const renamed = decodeSave(renameProfile(file, 'Other')).payload;
    const set = setOnlineCredentials(payload, { login: 'Other', password: '' + 'x' });
    // Renaming leaves the (empty) password; the set call adds one character.
    expect(renamed.length).toBe(payload.length - 'WentTheFox'.length + 'Other'.length);
    expect(set.length).toBe(renamed.length + 1);
    expect(readProfileName(encodePayload('retail', renamed))).toBe('Other');
  });

  it('sets credentials of every length the game allows without disturbing the rest', () => {
    for (const [login, password] of [['a', 'b'], ['L'.repeat(16), 'P'.repeat(16)]] as const) {
      const edited = setOnlineCredentials(payload, { login, password });
      expect(edited.length).toBe(payload.length + login.length - 'WentTheFox'.length + password.length);
      const after = parseSave(edited);
      expect(after.container.nodes).toBe(232);
      expect(after.season).toEqual(save.season);
      expect(after.controls).toEqual(save.controls);
      expect(after.trackRecords.records).toEqual(save.trackRecords.records);
      expect(after.online.passwordPresent).toBe(true);
    }
  });

  it('copies credentials from one save to another', () => {
    const source = setOnlineCredentials(payload, { login: 'Source', password: 'secret' });
    const copied = copyOnlineCredentials(payload, source);
    const rv = child(child(parseContainer(copied).root, keyOf('Online'))!, keyOf('RVData'))!;
    expect(value(rv, keyOf('RVLogin'))!.value).toBe('Source');
    expect(value(rv, keyOf('RVPassword'))!.value).toBe('secret');
  });

  it('hides the credentials from the typed model and the inspector', () => {
    const edited = setOnlineCredentials(payload, { login: 'Visible1', password: 'Hidden-pw' });
    const parsed = parseSave(edited);
    expect(JSON.stringify(parsed.online)).not.toContain('Hidden-pw');
    const text = inspect(encodePayload('revised', edited), 4, parsed.sensitive).strings.map((s) => s.text).join('|');
    expect(text).not.toContain('Hidden-pw');
    expect(text).not.toContain('Visible1');
  });

  it('keeps Online/RaceForm at 99 and the guide at 1, and sets them in place', () => {
    expect(save.online.raceForm).toBe(99);
    expect(save.online.raceFormGuide).toBe(1);
    const edited = parseSave(setOnlineRaceForm(payload, 7, 2));
    expect(edited.online.raceForm).toBe(7);
    expect(edited.online.raceFormGuide).toBe(2);
  });
});

describe('what the game writes for a new profile: settings and counters', () => {
  it('settings', () => {
    expect(save.settings).toMatchObject({
      version: 1,
      audioVolume: 1,
      brightness: 0.5,
      controlVariation: 'Controller Config A',
      vibrationEnabled: true,
      splitScreenVertically: true,
      optionVersionNumber: 1,
      difficulty: 1,
      gfxQuality: 2,
    });
    expect(save.settings.musicVolume).toBeCloseTo(0.85, 5);
  });

  it('quick race reminders', () => {
    expect(save.quickRace.version).toBeCloseTo(1.7, 5);
    expect(save.quickRace.reminders.map((r) => r.value)).toEqual([
      3, 3, 3, 3, 2, 2, 1, 10_000_000, 10_000_000, 1, 1, 1, 1, 10_000_000, 3,
    ]);
  });

  it('career stats are all zero, in both Total and Best', () => {
    expect(save.stats.total).toHaveLength(25);
    expect(save.stats.best).toHaveLength(25);
    expect(save.stats.total.map((s) => s.name)).toEqual(save.stats.best.map((s) => s.name));
    for (const s of [...save.stats.total, ...save.stats.best]) expect([s.name, s.raw, s.value]).toEqual([s.name, 0, 0]);
    expect(save.stats.takedowns).toBe(0);
    expect(save.stats.hudSlowMoFlags).toBe(0);
  });

  it('shows every tutorial video except the season-mode one, and has played the tutorial', () => {
    expect(save.stats.tutorial.map((t) => [t.name, t.shown])).toEqual([
      ['ShownSeasonModeTutorialVideo', false],
      ['ShownHelicopterRevengeTutorialVideo', true],
      ['ShownHelicopterSurvivalTutorialVideo', true],
      ['ShownDemolitionTutorialVideo', true],
      ['ShownEliminationTutorialVideo', true],
      ['ShownNemesisTutorialVide', true],
      ['ShownTimeTrialTutorialVideo', true],
    ]);
    expect(save.stats.hasPlayedTutorial).toBe(true);
  });

  it('has a 32-unit takedown table of eight counters each, all zero', () => {
    expect(save.stats.takedownTable).toHaveLength(32);
    for (const row of save.stats.takedownTable) expect(row).toEqual(Array(8).fill(0));
    // Directly after NumTakedownsTrigged, 32 x (key + 8 words) = 1152 bytes, ending at HudSlowMoFlags.
    const gp = child(root, keyOf('GameProgression'))!;
    const first = value(gp, keyOf('NumTakedownsTrigged'))!;
    const hud = value(gp, keyOf('HudSlowMoFlags'))!;
    expect(hud.offset - (first.offset + first.size)).toBe(32 * 36);
    expect(u32(payload, first.offset + first.size)).toBe(keyOf('TakedownsTriggered'));
  });
});

describe('season mode for a new profile', () => {
  const season = save.season;

  it('is version 1.04, on episode 0, with no difficulty modifiers', () => {
    expect(season.version).toBeCloseTo(1.04, 5);
    expect(season.currentEpisode).toBe(0);
    expect(season.dcb).toEqual({ race: 0, chopper: 0, nemesis: 0, timeTrial: 0 });
  });

  it('has no recent finishing positions: five unset slots stored as -1', () => {
    expect(season.lastPositions).toEqual([-1, -1, -1, -1, -1]);
  });

  it('has 12 episodes of 6 events and none played', () => {
    expect(season.episodes).toHaveLength(12);
    expect(season.totalEvents).toBe(72);
    expect(season.completedEvents).toBe(0);
    for (const episode of season.episodes) {
      expect(episode.events.map((e) => e.index)).toEqual([0, 1, 2, 3, 4, 5]);
      for (const e of episode.events) {
        expect([e.position, e.score, e.time, e.played]).toEqual([-1, -1, -1, false]);
      }
    }
  });

  it('shows the unlock animation for the four qualifiers only, in every episode', () => {
    for (const episode of season.episodes) {
      expect(episode.events.map((e) => e.shownUnlockedAnim)).toEqual([true, true, true, true, false, false]);
    }
  });

  it('has only episode 0 started: play order 0 and its coming-up movie seen; others are -1', () => {
    expect(season.episodes.map((e) => e.playOrder)).toEqual([0, ...Array(11).fill(-1)]);
    expect(season.episodes.map((e) => e.playedComingUpMovie)).toEqual([true, ...Array(11).fill(false)]);
  });

  it('has zero counters for every episode', () => {
    for (const episode of season.episodes) {
      expect(episode.stats.map((s) => s.name)).toEqual([
        'PowerplaysTriggered', 'Crashes', 'RouteChangersTriggered', 'DistanceDriven', 'NearMisses',
        'AirTime', 'RivalsWrecked',
      ]);
      expect(episode.stats.every((s) => s.raw === 0)).toBe(true);
    }
  });

  it('has every quick-play flag off, for 19 tracks, 25 modes and the two progress flags', () => {
    expect(season.progFlags.map((f) => [f.name, f.value])).toEqual([
      ['ESPF_UNLOCKED_QUICK_PLAY_TRACK', false],
      ['ESPF_UNLOCKED_QUICK_PLAY_GAME_MODE', false],
    ]);
    expect(season.quickPlayTracks).toHaveLength(19);
    expect(season.quickPlayGameModes).toHaveLength(25);
    expect([...season.quickPlayTracks, ...season.quickPlayGameModes].every((f) => !f.flagged)).toBe(true);
  });

  it('has played no mode with any number of players', () => {
    expect(season.playedGameModes.length).toBeGreaterThan(0);
    for (const group of season.playedGameModes) {
      expect(group.modes).toHaveLength(25);
      expect(group.modes.every((m) => !m.played)).toBe(true);
    }
    expect(season.playedGameModes.map((g) => g.player)).toEqual(season.playedGameModes.map((_, i) => i));
  });

  it('has eight leaderboard rows and eight old ones, rows named index0..7, all on zero points', () => {
    for (const board of [season.championship.leaderboard, season.championship.oldLeaderboard]) {
      expect(board).toEqual(Array.from({ length: 8 }, (_, i) => ({ playerIndex: i, points: 0 })));
    }
    const championship = child(child(root, keyOf('SeasonMode'))!, keyOf('championship'))!;
    const rows = children(child(championship, keyOf('leaderboard'))!);
    expect(rows.map((r) => r.name)).toEqual(Array.from({ length: 8 }, (_, i) => `index${i}`));
  });

  it('has a championship table of eight players with an unset result for each of 12 episodes', () => {
    expect(season.championship.table).toHaveLength(8);
    expect(season.championship.table.map((r) => r.player)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const row of season.championship.table) expect(row.episodes).toEqual(Array(12).fill(null));
    expect(season.championship.tableBytes).toBe(8 * (8 + 72 + 4));
  });

  it('stores each championship result as the episode key and a 16-bit value, 0xFFFF when unset', () => {
    const table = child(child(child(root, keyOf('SeasonMode'))!, keyOf('championship'))!, keyOf('championshipTable'))!;
    const player = children(table)[0];
    const start = player.offset + 8;
    for (let i = 0; i < 12; i++) {
      expect(u32(payload, start + i * 6)).toBe(hashKey(`episode${i}`));
      expect(payload[start + i * 6 + 4] | (payload[start + i * 6 + 5] << 8)).toBe(0xffff);
    }
    expect(player.size).toBe(8 + 72 + 4);
  });
});

describe('unlockables and garage for a new profile', () => {
  it('has all 16 DLC flags off', () => {
    expect(save.unlockables.flags.map((f) => f.name)).toEqual(
      Array.from({ length: 16 }, (_, i) => `Unlock${String(i).padStart(2, '0')}`),
    );
    expect(save.unlockables.unlocked).toBe(0);
  });

  it('has all 84 car nodes already, on the default paint, with Musclecar_01 as the favourite', () => {
    expect(save.garage.cars).toHaveLength(84);
    expect(save.garage.cars.every((c) => c.palette === 0)).toBe(true);
    expect(save.garage.cars.every((c) => c.name !== null)).toBe(true);
    expect(save.garage.favouriteVehicles).toEqual(['Musclecar_01', null, null]);
  });

  it('holds no per-car unlock flag: a car node carries only PaletteIndex', () => {
    const garage = child(root, keyOf('Garage'))!;
    for (const car of children(garage)) {
      expect(values(car).map((v) => v.name)).toEqual(['PaletteIndex']);
    }
  });
});

describe('track records, decals and controls for a new profile', () => {
  it('track records are a version and 200 records, all zero and padded to twelve bytes', () => {
    expect(save.trackRecords.version).toBeCloseTo(1.08, 5);
    expect(save.trackRecords.records).toHaveLength(200);
    expect(save.trackRecords.records.every((r) => r.value === 0)).toBe(true);
    expect(save.trackRecords.bytes).toBe(8 + 200 * 12);
  });

  it('names a few record slots (LH0, LH2, LH4, RS0, RS8) and the keys are all distinct', () => {
    const records = save.trackRecords.records;
    const named = records.filter((r) => r.name).map((r) => r.name);
    expect(named).toEqual(['LH0', 'RS0', 'LH2', 'LH4', 'RS8']);
    expect(new Set(records.map((r) => r.key)).size).toBe(200);
    expect(save.trackRecords.lh0).toBe(0);
    // The LH slots are four records (48 bytes) apart, with RS0 just after LH0.
    const at = (name: string) => records.findIndex((r) => r.name === name);
    expect([at('LH0'), at('RS0'), at('LH2'), at('LH4'), at('RS8')]).toEqual([0, 1, 4, 8, 17]);
  });

  it('decals have no bitmap yet', () => {
    expect(save.decals.hasPureSave).toBe(false);
    const decals = child(root, keyOf('Decals'))!;
    expect(decals.items.every((i) => i.type === 'value')).toBe(true);
  });

  it('controls hold two default maps of 57 bindings in a 45 180-byte block', () => {
    expect(save.controls).toMatchObject({
      version: expect.closeTo(1.01, 5),
      controlsVersion: 1,
      maxElements: 32,
      elements: 32,
      controllersMap: 3,
      blobBytes: 45_180,
    });
    expect(save.controls.configs.map((c) => c.bindings.length)).toEqual([57, 57]);
    // Size counts four bytes more than the block holds, as stored (0xB080 = 32 x 0x584).
    const inner = child(child(root, keyOf('Controls'))!, keyOf('Controls'))!;
    expect(value(inner, keyOf('Size'))!.value).toBe(0xb080);
    expect(32 * 0x584).toBe(0xb080);
  });

  it('binds the arrow keys by heading: the value is the direction in degrees', () => {
    const keys = save.controls.configs[0].bindings.filter((b) => b.device === 0x80 && b.type === 2);
    const arrow = Object.fromEntries(keys.map((b) => [b.input, b.value]));
    expect(arrow).toMatchObject({ 38: 360, 40: 180, 37: 270, 39: 90 }); // Up, Down, Left, Right
    expect(save.controls.configs[0].bindings.slice(0, 4).map((b) => b.action)).toEqual([4, 5, 6, 10]);
  });
});

describe('unlocking a new profile', () => {
  const all = applyUnlocks(payload, { story: true, quickPlay: false, extras: true });
  const after = parseSave(all.payload);

  it('keeps the length and changes only the fields it names', () => {
    expect(all.payload.length).toBe(payload.length);
    const touched = new Uint8Array(payload.length);
    for (const e of all.edits) touched.fill(1, e.offset, e.offset + e.size);
    for (let i = 0; i < payload.length; i++) if (!touched[i]) expect(all.payload[i]).toBe(payload[i]);
  });

  it('completes the season: 72 events, 12 episodes, 72 x 50 = 3600 credits', () => {
    expect(after.season.completedEvents).toBe(72);
    expect(after.season.episodes.map((e) => e.playOrder)).toEqual([...Array(12).keys()]);
    expect(after.season.episodes.every((e) => e.playedComingUpMovie)).toBe(true);
    expect(after.season.episodes.flatMap((e) => e.events).every((e) => e.position === 0 && e.score === 0)).toBe(true);
    expect(after.season.completedEvents * 50).toBe(3600);
  });

  it('opens each Extra event: RivalsWrecked 30 in every episode, and the elite points', () => {
    for (const episode of after.season.episodes) {
      expect(episode.stats.find((s) => s.name === 'RivalsWrecked')!.value).toBe(30);
    }
    expect(after.season.championship.leaderboard.find((r) => r.playerIndex === 0)!.points).toBe(96);
  });

  it('turns on all 16 DLC flags and the tutorial flags', () => {
    expect(after.unlockables.unlocked).toBe(16);
    expect(after.stats.tutorial.every((t) => t.shown)).toBe(true);
  });

  it('leaves what it does not own alone', () => {
    expect(after.season.lastPositions).toEqual(save.season.lastPositions);
    expect(after.season.currentEpisode).toBe(save.season.currentEpisode);
    expect(after.stats.total).toEqual(save.stats.total);
    expect(after.stats.takedownTable).toEqual(save.stats.takedownTable);
    expect(after.season.championship.table).toEqual(save.season.championship.table);
    expect(after.trackRecords).toEqual(save.trackRecords);
    expect(after.controls).toEqual(save.controls);
    expect(after.garage).toEqual(save.garage);
    expect(after.season.quickPlayTracks).toEqual(save.season.quickPlayTracks);
  });

  it('is idempotent', () => {
    expect(applyUnlocks(all.payload, { story: true, quickPlay: false, extras: true }).payload).toEqual(all.payload);
  });

  it('leaves the quick-play block alone unless asked, which the retail game crashed on', () => {
    const quick = parseSave(applyUnlocks(payload, { story: false, quickPlay: true, extras: false }).payload);
    expect(quick.season.quickPlayTracks.every((t) => t.flagged)).toBe(true);
    expect(quick.season.completedEvents).toBe(0);
  });
});

describe('hashKey', () => {
  it('reproduces every key the game stores, including names the executable does not list', () => {
    for (const name of ['RVLogin', 'Root', 'SeasonMode', 'Time', 'Event0', 'episode10', 'LH0']) {
      expect(hashKey(name)).toBe(keyOf(name));
    }
    for (let i = 0; i < 12; i++) expect(keyOf(`episode${i}`) === 0 || keyOf(`episode${i}`) === hashKey(`episode${i}`)).toBe(true);
  });

  it('derives every section key in the profile from its name', () => {
    const walk = (n: typeof root) => {
      for (const it of n.items) {
        if (it.type !== 'node' && it.type !== 'value') continue;
        if (it.name) expect(hashKey(it.name)).toBe(it.key);
        if (it.type === 'node') walk(it);
      }
    };
    walk(root);
  });
});
