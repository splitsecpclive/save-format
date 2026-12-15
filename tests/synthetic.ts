/**
 * Saves built in code, so no test needs a real player's file.
 *
 * Every one starts from the library's new profile (online login "Player") and sets
 * placeholder credentials only. `tests/builder.test.ts` checks that no profile here holds
 * anything that looks like a real login.
 */
import { SaveBuilder } from '../src/builder';
import { xorStream } from '../src/cipher';
import type { Variant } from '../src/save';

export const PLACEHOLDER_LOGIN = 'Placeholder';
export const PLACEHOLDER_PASSWORD = 'placeholder1';

/** The Reloaded cipher. The library only reads it, so writing it lives in the tests. */
const RELOADED_KEY = Uint8Array.from([
  0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c, 0x2a, 0x91, 0x24, 0x4c,
]);
export const toReloaded = (payload: Uint8Array): Uint8Array => xorStream(payload, RELOADED_KEY);

/** A career in progress: some wins, a lost elite race, a championship table, records, decals. */
export function played(variant: Variant = 'retail'): SaveBuilder {
  const b = SaveBuilder.fresh(variant)
    .defaultControls()
    .onlineLogin(PLACEHOLDER_LOGIN)
    .onlinePassword(PLACEHOLDER_PASSWORD)
    .set('Online/RaceForm', 12)
    .set('Online/RaceFormGuide', 3)
    .set('SeasonMode/CurrentEpisode', 2)
    .episode(0, { playOrder: 0, playedComingUpMovie: true })
    .episode(1, { playOrder: 1, playedComingUpMovie: true })
    .episode(2, { playOrder: 2, playedComingUpMovie: true })
    .lastPositions([2, 0, 0, 1, 0])
    .difficulty({ race: 4, chopper: 2, nemesis: 3, timeTrial: 1 })
    .championship({
      leaderboard: [{ playerIndex: 0, points: 28 }, { playerIndex: 1, points: 21 }],
      oldLeaderboard: [{ playerIndex: 0, points: 21 }, { playerIndex: 1, points: 18 }],
      table: Array.from({ length: 8 }, (_, p) => Array.from({ length: 12 }, (_, e) => (e < 3 ? (p + e) % 8 : null))),
    })
    .stat('Total', 'Crashes', 1_000_000_042)
    .stat('Best', 'Crashes', 1_000_000_007)
    .takedowns(17)
    .setDecals([1, 2, 3, 47])
    .setRecords([
      { slot: 0, id: 0x5a17c0de, best: 99_989_300 },
      { slot: 1, id: 0x0b5e55ed, best: 16_805 },
      { slot: 2, id: 0x3a1e5eed, best: 0 },
    ])
    .favouriteVehicle(1, 'Musclecar_01');
  for (let e = 0; e < 3; e++) {
    for (let k = 0; k < 4; k++) b.event(e, k, { position: k === 3 ? 2 : 0, score: 0, time: 90 + k, shownUnlockedAnim: true });
  }
  b.event(2, 4, { position: 5, score: 0, time: 82.18 });
  b.event(1, 5, { position: 0, score: 16805, time: 45 });
  const bindings = b.bindings(0).map((x, i) => (i === 0 ? { ...x, input: 0x57 } : x));
  b.setBindings(0, bindings);
  return b;
}

/** Everything unlocked: the whole story, quick play, extras. */
export function unlocked(variant: Variant = 'retail'): SaveBuilder {
  return played(variant).unlock({ story: true, quickPlay: true, extras: true });
}

/** Nothing played at all. */
export const fresh = (variant: Variant = 'retail'): SaveBuilder => SaveBuilder.fresh(variant);

/** Every synthetic profile, as the files the game would hold. */
export function allFiles(): { name: string; variant: Variant; file: Uint8Array; payload: Uint8Array; builder: SaveBuilder }[] {
  const out: ReturnType<typeof allFiles> = [];
  const add = (name: string, variant: Variant, b: SaveBuilder, file = b.build()) =>
    out.push({ name, variant, file, payload: b.payload(), builder: b });
  add('fresh retail', 'retail', fresh());
  add('fresh revised', 'revised', fresh('revised'));
  add('played retail', 'retail', played());
  add('played revised', 'revised', played('revised'));
  add('unlocked retail', 'retail', unlocked());
  add('unlocked revised', 'revised', unlocked('revised'));
  const r = played();
  add('played reloaded', 'reloaded', r, toReloaded(r.payload()));
  return out;
}
