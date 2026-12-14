import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSave } from '../src/payload';
import { parseSave } from '../src/model';
import { inspect } from '../src/inspect';

const root = resolve(__dirname, '..');
const progressive = resolve(root, 'research/samples/_444a44617669643938.sav');
const haveProgressive = existsSync(progressive);

describe.skipIf(!haveProgressive)('model', () => {
  const file = haveProgressive ? new Uint8Array(readFileSync(progressive)) : new Uint8Array();
  const { variant, payload } = haveProgressive
    ? decodeSave(file)
    : { variant: 'retail' as const, payload: new Uint8Array() };
  const save = haveProgressive ? parseSave(payload) : ({} as ReturnType<typeof parseSave>);

  it('detects the container and decodes every section', () => {
    expect(variant).toBe('retail');
    expect(save.container.nodes).toBe(232);
    expect(save.coverage).toBeGreaterThan(0.99);
    expect(save.version).toEqual([4, 3]);
  });

  it('reads settings', () => {
    expect(save.settings.audioVolume).toBe(1);
    expect(save.settings.brightness).toBeCloseTo(0.5);
    expect(save.settings.controlVariation).toBe('Controller Config A');
    expect(save.settings.vibrationEnabled).toBe(true);
    expect(save.settings.splitScreenVertically).toBe(true);
  });

  it('reads season progress and episode results', () => {
    expect(save.season.episodes).toHaveLength(12);
    expect(save.season.totalEvents).toBe(72);
    expect(save.season.completedEvents).toBe(72);
    expect(save.season.currentEpisode).toBe(0);
    const last = save.season.episodes[11];
    expect(last.playedEvents).toBe(6);
    expect(last.events.find((e) => e.time > 1)?.time).toBeCloseTo(105.1987, 3);
    const wrecked = last.stats.find((s) => s.name === 'RivalsWrecked')!;
    expect(wrecked.raw).toBe(65585);
    expect(wrecked.value).toBe(49);
  });

  it('decodes the stats bias and unset markers', () => {
    const total = Object.fromEntries(save.stats.total.map((s) => [s.name, s.value]));
    expect(total.PowerplaysTriggered).toBe(35);
    expect(total.RivalsWrecked).toBe(49);
    expect(total.PlayTimeTotal).toBe(2982);
    expect(total.AirStrikeCombo).toBeNull();
    expect(save.stats.best.every((s) => s.value === null)).toBe(true);
  });

  it('reads garage favourites and unlock flags', () => {
    expect(save.garage.cars).toHaveLength(84);
    expect(save.garage.cars.every((c) => c.name)).toBe(true);
    expect(save.garage.favouriteVehicles[0]).toBe('Supercar_09');
    expect(save.unlockables.flags).toHaveLength(16);
    expect(save.unlockables.unlocked).toBe(16);
  });

  it('reads the online block without exposing the credentials', () => {
    expect(save.online.loginPresent).toBe(true);
    expect(save.online.passwordPresent).toBe(false);
    expect(save.online.numDisconnects).toBe(0);
    expect(save.sensitive.length).toBeGreaterThan(0);

    const text = JSON.stringify(save.controls) + JSON.stringify(save.online);
    expect(text).not.toContain('DJDav');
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
    expect(save.controls.configs[0].bindings[0]).toEqual({
      input: 38, device: 128, type: 2, value: 360, action: 4,
    });
  });

  it('decodes the sections that used to be raw', () => {
    expect(save.quickRace.reminders).toHaveLength(15);
    expect(save.quickRace.reminders[0]).toMatchObject({ name: 'reminder0', value: -24 });
    expect(save.season.quickPlayTracks).toHaveLength(19);
    expect(save.season.quickPlayGameModes).toHaveLength(25);
    expect(save.season.quickPlayTracks.every((t) => !t.flagged)).toBe(true);
    expect(save.season.playedGameModes[0].modes).toHaveLength(25);
    expect(save.stats.tutorial).toHaveLength(7);
    expect(save.stats.hasPlayedTutorial).toBe(false);
    expect(save.stats.takedowns).toBeNull();
    expect(save.trackRecords.lh0).not.toBeNull();
  });

  it('keeps undecoded sections rather than failing', () => {
    expect(save.quickRace.bytes).toBeGreaterThan(0);
    expect(save.trackRecords.bytes).toBeGreaterThan(0);
    expect(save.rawBytes).toBeGreaterThan(0);
  });
});

const freshSample = resolve(root, 'research/samples/_57656e74546865466f78.sav');
const haveFresh = existsSync(freshSample);

describe.skipIf(!haveFresh)('fresh save', () => {
  const file = haveFresh ? new Uint8Array(readFileSync(freshSample)) : new Uint8Array();
  const save = haveFresh ? parseSave(decodeSave(file).payload) : ({} as ReturnType<typeof parseSave>);

  it('reads a Reloaded save without a profile error', () => {
    expect(decodeSave(file).variant).toBe('reloaded');
    expect(save.container.nodes).toBe(232);
  });

  it('treats -1 event results as unplayed', () => {
    expect(save.season.completedEvents).toBe(0);
    expect(save.season.episodes[0].events[0].time).toBe(-1);
    expect(save.season.episodes[0].events[0].played).toBe(false);
  });

  it('reports no stored controller bindings', () => {
    expect(save.controls.configs).toHaveLength(0);
    expect(save.unlockables.unlocked).toBe(0);
  });
});

const runtimeSample = resolve(root, 'research/samples/s0_after.sav');
const haveRuntime = existsSync(runtimeSample);

describe.skipIf(!haveRuntime)('save captured from the live game', () => {
  const save = haveRuntime
    ? parseSave(decodeSave(new Uint8Array(readFileSync(runtimeSample))).payload)
    : ({} as ReturnType<typeof parseSave>);

  it('matches the values the game serialiser logged', () => {
    const total = Object.fromEntries(save.stats.total.map((s) => [s.name, s.value]));
    expect(total.DistanceDriven).toBe(103728);
    expect(save.stats.hudSlowMoFlags).toBe(65533);
    expect(save.stats.takedowns).toBe(0);
    expect(save.stats.hasPlayedTutorial).toBe(true);
    expect(save.trackRecords.lh0).toBe(1545159965);
    expect(save.settings.difficulty).toBe(1);
    expect(save.settings.gfxQuality).toBe(2);
  });

  it('matches the logged QuickRace reminders', () => {
    expect(save.quickRace.reminders.map((r) => r.value)).toEqual([
      -21, -1, -22, -38, 2, 2, 0, 10000000, 10000000, 1, 1, 1, 1, 10000000, 3,
    ]);
  });

  it('names every track, mode and car', () => {
    expect(save.season.quickPlayTracks.map((t) => t.name)).toContain('airport_test_03A');
    expect(save.season.quickPlayGameModes.map((m) => m.name)).toContain('TimeTrial');
    expect(save.season.playedGameModes[0].modes.find((m) => m.name === 'quickrace')?.played).toBe(true);
    expect(save.garage.cars.every((c) => c.name)).toBe(true);
  });
});
