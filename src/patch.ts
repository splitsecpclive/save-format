/**
 * In-place edits of decoded save values.
 *
 * Every decoded member records its offset in the payload, so a value can be
 * overwritten without re-serialising the file.  The payload keeps its length
 * and every byte we do not deliberately edit (including the opaque sections
 * and the account credentials) is copied through untouched.
 *
 * Everything here is a *guess about meaning*, not about layout: the field
 * names and widths are confirmed (see docs/save-fields.md), but which values a
 * completed career uses is inferred from the sample saves.  That is why the
 * editor only changes progress and unlock flags and leaves stats alone.
 */
import {
  child, children, keyOf, parseContainer, value, values,
  type SaveNode, type SaveValue,
} from './container';

export interface UnlockPlan {
  /** Win every season event and mark each episode as reached. */
  story: boolean;
  /** Set every quick-play track/mode flag and every played-mode bool. */
  quickPlay: boolean;
  /** Mark all tutorials as shown and set every DLC unlock flag. */
  extras: boolean;
}

export interface SaveEdit {
  /** Offset of the value bytes (just past the 4-byte key). */
  offset: number;
  size: number;
  kind: 'int' | 'float' | 'bool';
  value: number | boolean;
  /** Human-readable field name, for the report in the UI. */
  label: string;
}

export interface UnlockResult {
  payload: Uint8Array;
  edits: SaveEdit[];
}

const KIND_SIZE = { int: 4, float: 4, bool: 1 } as const;

class Edits {
  private readonly map = new Map<number, SaveEdit>();

  /** Record a write only when the parser typed the field the way we expect. */
  add(v: SaveValue | undefined, kind: SaveEdit['kind'], value: number | boolean, label: string): void {
    if (!v || v.kind !== kind) return;
    const offset = v.offset + 4;
    this.map.set(offset, { offset, size: KIND_SIZE[kind], kind, value, label });
  }

  get all(): SaveEdit[] {
    return [...this.map.values()].sort((a, b) => a.offset - b.offset);
  }
}

function member(n: SaveNode | undefined, name: string): SaveValue | undefined {
  return n ? value(n, keyOf(name)) : undefined;
}

function episodeNumber(n: SaveNode): number {
  const m = /^Episode(\d+)$/.exec(n.name ?? '');
  return m ? Number(m[1]) : -1;
}

function eventNumber(n: SaveNode): number {
  const m = /^Event(\d+)$/.exec(n.name ?? '');
  return m ? Number(m[1]) : -1;
}

/**
 * Winning time for an event.  Any positive float means "played"; unplayed
 * events are -1, and 0.1 is the instant-win time unlockers use.  The values
 * are only varied so the season screen does not show 72 identical times.
 */
function winningTime(episode: number, event: number): number {
  return 95.5 + ((episode * 6 + event) % 12) * 1.25;
}

const EXTRA_RIVALS = 30; // highest RivalsWrecked UnlockCriteria among the 12 Extra events
const ELITE_POINTS = 96; // highest ChampionshipPoints UnlockableEliteCars asks for

function num(v: SaveValue | undefined): number | null {
  return v && typeof v.value === 'number' ? v.value : null;
}

function completeStory(season: SaveNode | undefined, edits: Edits): void {
  if (!season) return;
  const episodes = children(season)
    .filter((n) => episodeNumber(n) >= 0)
    .sort((a, b) => episodeNumber(a) - episodeNumber(b));

  let order = 0;
  for (const episode of episodes) {
    for (const event of children(episode)) {
      const index = eventNumber(event);
      if (index < 0) continue;
      edits.add(value(event, keyOf('Time')), 'float',
        winningTime(episodeNumber(episode), index), 'Event time');
      // The one genuinely played event in the samples stores 0/0 here while
      // the older format uses -1 as its "not set" value, so 0 is the 1st place
      // (0-based) the game itself writes.
      edits.add(value(event, keyOf('Position')), 'int', 0, 'Event position');
      edits.add(value(event, keyOf('Score')), 'int', 0, 'Event score');
    }
    // Unlocking every episode in order is what the game's own trainer does;
    // without it only the current episode's championship points count.
    edits.add(member(episode, 'PlayOrder'), 'int', order, 'Episode play order');
    edits.add(member(episode, 'PlayedComingUpMovie'), 'bool', true, 'Coming-up movie');
    // The 5th event of each episode is an Extra event gated by that episode's
    // RivalsWrecked count (20, 25 or 30).  Without it the event stays locked
    // and its 50 credits never count towards the car thresholds.
    const statsNode = children(episode).find((c) => c.name === 'Episode');
    edits.add(statsNode ? value(statsNode, keyOf('RivalsWrecked')) : undefined,
      'int', EXTRA_RIVALS, 'Episode rivals wrecked');
    order++;
  }

  // Elite cars need championship points (36/64/80/96); the player is row 0.
  const championship = child(season, keyOf('championship'));
  const leaderboard = championship ? child(championship, keyOf('leaderboard')) : undefined;
  if (!leaderboard) return;
  for (const row of children(leaderboard)) {
    if (num(value(row, keyOf('playerIndex'))) !== 0) continue;
    edits.add(value(row, keyOf('championshipPoints')), 'int', ELITE_POINTS, 'Championship points');
  }
}

function unlockQuickPlay(season: SaveNode | undefined, edits: Edits): void {
  if (!season) return;
  const flagNodes = ['progFlags', 'newQuickPlayTracks', 'newQuickPlayGameModes'];
  for (const name of flagNodes) {
    const n = child(season, keyOf(name));
    if (!n) continue;
    for (const v of values(n)) edits.add(v, 'bool', true, v.name ?? name);
  }
  const played = child(season, keyOf('playedGameModesStr'));
  if (!played) return;
  for (const player of children(played)) {
    for (const v of values(player)) edits.add(v, 'bool', true, `${player.name ?? 'player'} ${v.name ?? 'mode'}`);
  }
}

function unlockExtras(root: SaveNode, edits: Edits): void {
  const progression = child(root, keyOf('GameProgression'));
  if (progression) {
    for (const v of values(progression)) {
      if (/^Shown.*TutorialVid/.test(v.name ?? '')) edits.add(v, 'bool', true, v.name!);
    }
    edits.add(member(progression, 'HasPlayedTutorial'), 'bool', true, 'HasPlayedTutorial');
  }

  const unlockables = child(root, keyOf('Unlockables'));
  const dlc = unlockables ? child(unlockables, keyOf('DLC')) : undefined;
  if (!dlc) return;
  for (const v of values(dlc)) edits.add(v, 'bool', true, v.name ?? 'DLC unlock');
}

/** Apply the plan to a decrypted payload and return a new, same-length payload. */
export function applyUnlocks(payload: Uint8Array, plan: UnlockPlan): UnlockResult {
  const container = parseContainer(payload);
  const season = child(container.root, keyOf('SeasonMode'));
  const edits = new Edits();

  if (plan.story) completeStory(season, edits);
  if (plan.quickPlay) unlockQuickPlay(season, edits);
  if (plan.extras) unlockExtras(container.root, edits);

  const out = payload.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (const edit of edits.all) {
    if (edit.kind === 'bool') view.setUint8(edit.offset, edit.value ? 1 : 0);
    else if (edit.kind === 'int') view.setUint32(edit.offset, edit.value as number, true);
    else view.setFloat32(edit.offset, edit.value as number, true);
  }
  return { payload: out, edits: edits.all };
}
