import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSave, encodePayload } from '../src/payload';
import { parseSave } from '../src/model';
import { applyUnlocks, type UnlockPlan } from '../src/patch';

const root = resolve(__dirname, '..');
const sample = resolve(root, 'research/samples/retail_WentTheFox.sav');
const have = existsSync(sample);
const ALL: UnlockPlan = { story: true, quickPlay: true, extras: true };

describe.skipIf(!have)('patch', () => {
  const file = have ? new Uint8Array(readFileSync(sample)) : new Uint8Array();
  const original = have
    ? decodeSave(file)
    : { variant: 'retail' as const, payload: new Uint8Array() };
  const result = have
    ? applyUnlocks(original.payload, ALL)
    : { payload: new Uint8Array(), edits: [] as { offset: number; size: number }[] };
  const save = have ? parseSave(result.payload) : ({} as ReturnType<typeof parseSave>);

  it('completes all 72 events', () => {
    const events = save.season.episodes.flatMap((e) => e.events);
    expect(events).toHaveLength(72);
    expect(events.every((e) => e.played)).toBe(true);
    expect(events.every((e) => e.position === 0)).toBe(true);
    expect(save.season.completedEvents).toBe(72);
  });

  it('unlocks every episode and the bonus events', () => {
    expect(save.season.episodes.map((e) => e.playOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(save.season.episodes.every((e) => e.playedComingUpMovie)).toBe(true);
    for (const episode of save.season.episodes) {
      expect(episode.stats.find((s) => s.name === 'RivalsWrecked')?.value).toBe(30);
    }
    const player = save.season.championship.leaderboard.find((r) => r.playerIndex === 0);
    expect(player?.points).toBe(96);
    const before = parseSave(original.payload);
    expect(save.season.currentEpisode).toBe(before.season.currentEpisode);
    expect(save.season.lastPositions).toEqual(before.season.lastPositions);
    expect(save.season.episodes.flatMap((e) => e.events).map((e) => e.shownUnlockedAnim))
      .toEqual(before.season.episodes.flatMap((e) => e.events).map((e) => e.shownUnlockedAnim));
  });

  it('unlocks quick play and the extras', () => {
    expect(save.season.progFlags.every((f) => f.value)).toBe(true);
    expect(save.season.quickPlayTracks.every((t) => t.flagged)).toBe(true);
    expect(save.season.quickPlayGameModes.every((m) => m.flagged)).toBe(true);
    expect(save.season.playedGameModes.every((p) => p.modes.every((m) => m.played))).toBe(true);
    expect(save.stats.tutorial.every((t) => t.shown)).toBe(true);
    expect(save.stats.hasPlayedTutorial).toBe(true);
    expect(save.unlockables.unlocked).toBe(save.unlockables.flags.length);
    expect(save.unlockables.unlocked).toBe(16);
  });

  it('changes nothing outside the fields it edits', () => {
    const edited = new Uint8Array(result.payload.length);
    for (const edit of result.edits) edited.fill(1, edit.offset, edit.offset + edit.size);
    for (let i = 0; i < result.payload.length; i++) {
      if (!edited[i]) expect(result.payload[i]).toBe(original.payload[i]);
    }
    expect(result.payload.length).toBe(original.payload.length);
    expect(result.edits.length).toBeGreaterThan(200);
  });

  it('leaves credentials, garage paints and stats untouched', () => {
    const before = parseSave(original.payload);
    const after = save;
    expect(after.online.loginPresent).toBe(before.online.loginPresent);
    expect(after.online.passwordPresent).toBe(before.online.passwordPresent);
    expect(after.garage.cars.map((c) => c.palette)).toEqual(before.garage.cars.map((c) => c.palette));
    expect(after.stats.total).toEqual(before.stats.total);
    expect(after.stats.best).toEqual(before.stats.best);
    for (const s of after.sensitive) {
      for (const edit of result.edits) {
        const overlaps = edit.offset < s.end && s.start < edit.offset + edit.size;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('round-trips through the retail cipher', () => {
    const encoded = encodePayload(original.variant, result.payload);
    expect(encoded.length).toBe(file.length);
    const again = decodeSave(encoded);
    expect(again.variant).toBe('retail');
    expect(again.payload).toEqual(result.payload);
    expect(parseSave(again.payload).season.completedEvents).toBe(72);
  });

  it('only edits what the plan selects', () => {
    const before = parseSave(original.payload);
    const storyOnly = applyUnlocks(original.payload, { story: true, quickPlay: false, extras: false });
    const parsed = parseSave(storyOnly.payload);
    expect(parsed.season.completedEvents).toBe(72);
    expect(parsed.season.quickPlayTracks.some((t) => t.flagged)).toBe(false);
    expect(parsed.unlockables.unlocked).toBe(0);
    expect(parsed.stats.hasPlayedTutorial).toBe(before.stats.hasPlayedTutorial);
    expect(parsed.stats.tutorial).toEqual(before.stats.tutorial);
  });
});
