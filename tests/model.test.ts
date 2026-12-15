import { describe, expect, it } from 'vitest';
import { decodeSave } from '../src/payload';
import { parseSave } from '../src/model';
import { inspect } from '../src/inspect';
import { fresh, played, PLACEHOLDER_LOGIN, PLACEHOLDER_PASSWORD, toReloaded, unlocked } from './synthetic';

describe('model: a career in progress', () => {
  const file = played().build();
  const { variant, payload } = decodeSave(file);
  const save = parseSave(payload);

  it('detects the container and decodes every section', () => {
    expect(variant).toBe('retail');
    expect(save.container.nodes).toBe(232);
    expect(save.coverage).toBeGreaterThan(0.99);
    expect(save.version).toEqual([4, 3]);
  });

  it('reads settings', () => {
    expect(save.settings.audioVolume).toBe(0.75);
    expect(save.settings.musicVolume).toBe(0.75);
    expect(save.settings.brightness).toBeCloseTo(0.5);
    expect(save.settings.controlVariation).toBe('Controller Config A');
    expect(save.settings.vibrationEnabled).toBe(true);
    expect(save.settings.splitScreenVertically).toBe(true);
  });

  it('reads season progress and episode results', () => {
    expect(save.season.episodes).toHaveLength(12);
    expect(save.season.totalEvents).toBe(72);
    expect(save.season.completedEvents).toBe(14);
    expect(save.season.currentEpisode).toBe(2);
    expect(save.season.episodes[1].playedEvents).toBe(5);
    expect(save.season.episodes[2].events[4]).toMatchObject({ position: 5, played: true });
    expect(save.season.episodes[2].events[4].time).toBeCloseTo(82.18, 2);
    expect(save.season.episodes[11].playedEvents).toBe(0);
    expect(save.season.lastPositions).toEqual([2, 0, 0, 1, 0]);
    expect(save.season.dcb).toEqual({ race: 4, chopper: 2, nemesis: 3, timeTrial: 1 });
  });

  it('reads the championship', () => {
    expect(save.season.championship.leaderboard[0]).toEqual({ playerIndex: 0, points: 28 });
    expect(save.season.championship.oldLeaderboard[1]).toEqual({ playerIndex: 1, points: 18 });
    expect(save.season.championship.table).toHaveLength(8);
    expect(save.season.championship.table[1].episodes.slice(0, 4)).toEqual([1, 2, 3, null]);
  });

  it('decodes the stats bias and unset markers', () => {
    const total = Object.fromEntries(save.stats.total.map((s) => [s.name, s.value]));
    expect(total.Crashes).toBe(42);
    expect(total.PowerplaysTriggered).toBe(0);
    expect(Object.fromEntries(save.stats.best.map((s) => [s.name, s.value])).Crashes).toBe(7);
    expect(save.stats.takedowns).toBe(17);
  });

  it('reads garage favourites and unlock flags', () => {
    expect(save.garage.cars).toHaveLength(84);
    expect(save.garage.cars.every((c) => c.name)).toBe(true);
    expect(save.garage.favouriteVehicles.slice(0, 2)).toEqual([null, 'Musclecar_01']);
    expect(save.unlockables.flags).toHaveLength(16);
  });

  it('reads the online block without exposing the credentials', () => {
    expect(save.online.loginPresent).toBe(true);
    expect(save.online.passwordPresent).toBe(true);
    expect(save.online.raceForm).toBe(12);
    expect(save.online.numDisconnects).toBe(0);
    expect(save.sensitive.length).toBe(2);

    const text = JSON.stringify(save.controls) + JSON.stringify(save.online) + JSON.stringify(save.sensitive);
    expect(text).not.toContain(PLACEHOLDER_LOGIN);
    expect(text).not.toContain(PLACEHOLDER_PASSWORD);
    const seen = inspect(file, 6, save.sensitive);
    for (const s of seen.strings) {
      for (const r of save.sensitive) {
        expect(s.offset >= r.end || s.offset + s.text.length <= r.start).toBe(true);
      }
    }
    expect(seen.maskedBytes).toBeGreaterThan(0);
  });

  it('reads the controller map and its bindings', () => {
    expect(save.controls.maxElements).toBe(32);
    expect(save.controls.controllersMap).toBe(3);
    expect(save.controls.configs).toHaveLength(2);
    expect(save.controls.configs[0].bindings).toHaveLength(57);
    expect(save.controls.configs[0].bindings[0]).toEqual({ input: 0x57, device: 128, type: 2, value: 360, action: 4 });
  });

  it('decodes the sections that used to be raw', () => {
    expect(save.quickRace.reminders).toHaveLength(15);
    expect(save.quickRace.reminders[0]).toMatchObject({ name: 'reminder0', value: 3 });
    expect(save.season.quickPlayTracks).toHaveLength(19);
    expect(save.season.quickPlayGameModes).toHaveLength(25);
    expect(save.season.quickPlayTracks.every((t) => !t.flagged)).toBe(true);
    expect(save.season.playedGameModes[0].modes).toHaveLength(25);
    expect(save.stats.tutorial).toHaveLength(7);
    expect(save.trackRecords.lh0).toBe(0x5a17c0de);
    expect(save.trackRecords.records.find((r) => r.name === 'RS0')?.value).toBe(99_989_300);
  });

  it('keeps undecoded sections rather than failing', () => {
    expect(save.quickRace.bytes).toBeGreaterThan(0);
    expect(save.trackRecords.bytes).toBeGreaterThan(0);
    expect(save.rawBytes).toBeGreaterThan(0);
  });
});

describe('model: a new profile', () => {
  const save = parseSave(fresh().payload());

  it('treats unplayed events as unplayed', () => {
    expect(save.season.completedEvents).toBe(0);
    expect(save.season.episodes[0].events[0].time).toBe(-1);
    expect(save.season.episodes[0].events[0].played).toBe(false);
    expect(save.season.lastPositions).toEqual([-1, -1, -1, -1, -1]);
  });

  it('has empty progress', () => {
    expect(save.trackRecords.lh0).toBe(0);
    expect(save.trackRecords.records.every((r) => r.value === 0)).toBe(true);
    expect(save.stats.takedowns).toBe(0);
    expect(save.stats.takedownTable.flat().every((n) => n === 0)).toBe(true);
    expect(save.online.passwordPresent).toBe(false);
  });
});

describe('model: a fully unlocked profile', () => {
  const save = parseSave(unlocked().payload());
  it('has every event, track, mode and extra', () => {
    expect(save.season.completedEvents).toBe(72);
    expect(save.season.quickPlayTracks.every((t) => t.flagged)).toBe(true);
    expect(save.season.quickPlayGameModes.every((m) => m.flagged)).toBe(true);
    expect(save.unlockables.unlocked).toBe(16);
    expect(save.stats.tutorial.every((t) => t.shown)).toBe(true);
  });
});

describe('model: a Reloaded save', () => {
  const payload = played().payload();
  const file = toReloaded(payload);
  it('is read as Reloaded and parses the same as retail', () => {
    const decoded = decodeSave(file);
    expect(decoded.variant).toBe('reloaded');
    expect(decoded.payload).toEqual(payload);
    const save = parseSave(decoded.payload);
    expect(save.container.nodes).toBe(232);
    expect(save.season.completedEvents).toBe(14);
  });
});
