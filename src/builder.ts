/**
 * Build a save from data, with every field exposed.
 *
 * `SaveBuilder.fresh()` starts from a new profile as the game first writes it and
 * `SaveBuilder.fromFile()` from an existing save. Any field can be read or written by its path
 * (`SeasonMode/Episode0/Event0/Position`), and the blocks the game packs into raw bytes
 * (control bindings, decals, track records, the championship table, takedown counters) have
 * typed accessors. `build()` writes the file for any variant.
 *
 * The builder never guesses: a field that is not in the profile is an error, and values are
 * checked against the field's type. Whatever is not set keeps the new profile's bytes.
 */
import { hashKey, keyOf, nameOf } from './container';
import { detect } from './detect';
import { applyUnlocks, type UnlockPlan } from './patch';
import { decodeSave, encodePayload } from './payload';
import { validateOnlineLogin } from './online';
import { parseSave, type ControlBinding } from './model';
import type { Variant } from './save';
import { DEFAULT_CONTROLS_BASE64, TEMPLATE_BASE64 } from './template';
import {
  encodeLeaf, leafValue, nth, parseSegment, readTree, segmentKey, segmentName, writeTree,
  type Branch, type Item, type Leaf, type Raw, type Tree, type Value,
} from './tree';
import type { Kind } from './names';

/** One field of the save: where it is, how it is stored, and what it holds. */
export interface Field {
  path: string;
  kind: Kind;
  value: Value;
}

export interface EventResult {
  /** The place, counted from 0. Unplayed events hold 4294967295 (-1 is accepted and stored as that). */
  position: number;
  /** Points in a Survival or Air Strike event; 0 in races; 4294967295 while unplayed. */
  score: number;
  /** Seconds, as a float; -1 while unplayed. What the game keeps here is not fully understood. */
  time: number;
  shownUnlockedAnim: boolean;
}

export interface LeaderboardEntry {
  playerIndex: number;
  points: number;
}

export interface ChampionshipData {
  leaderboard?: LeaderboardEntry[];
  oldLeaderboard?: LeaderboardEntry[];
  /** `table[player][episode]`: the place counted from 0, or null while unset. */
  table?: (number | null)[][];
}

/** One slot of the track records: the `LH` id and the `RS` best result. */
export interface RecordSlot {
  slot: number;
  /** The `LH` word: an id of the track and mode, probably. 0 while unused. */
  id: number;
  /** The `RS` word: 100000000 minus hundredths of a second for a time, a score as it is. */
  best: number;
}

export const DECAL_COUNT = 48;
export const RECORD_SLOTS = 100;
export const PLAYERS = 8;
export const EPISODES = 12;
export const EVENTS = 6;

const CONTROL_STRIDE = 0x584;
const CONTROL_RECORDS = 69;
const TAKEDOWN_UNIT = 36;

const decode64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

function concat(items: Item[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const walk = (i: Item): void => {
    if (i.type === 'branch') throw new Error('Unexpected section inside a packed block');
    parts.push(i.bytes);
  };
  items.forEach(walk);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const raw = (bytes: Uint8Array): Raw => ({ type: 'raw', bytes });

export class SaveBuilder {
  private constructor(private tree: Tree, public variant: Variant) {}

  /**
   * A new profile exactly as the game first writes it, with the online login "Player". It stores
   * no key bindings yet: the game writes those once the Controls screen has been opened, which
   * `defaultControls()` does for you.
   */
  static fresh(variant: Variant = 'retail'): SaveBuilder {
    return new SaveBuilder(readTree(decode64(TEMPLATE_BASE64)), variant === 'reloaded' ? 'retail' : variant);
  }

  /** Start from an existing save of any variant. */
  static fromFile(file: Uint8Array): SaveBuilder {
    const decoded = decodeSave(file);
    return new SaveBuilder(readTree(decoded.payload), decoded.variant === 'reloaded' ? 'retail' : decoded.variant);
  }

  /** Start from a decrypted payload. */
  static fromPayload(payload: Uint8Array, variant: Variant = 'revised'): SaveBuilder {
    return new SaveBuilder(readTree(payload), variant);
  }

  clone(): SaveBuilder {
    return SaveBuilder.fromPayload(this.payload(), this.variant);
  }

  // --- output ------------------------------------------------------------------------------

  /** The decrypted payload. */
  payload(): Uint8Array {
    return writeTree(this.tree);
  }

  /** The save file for a variant (this builder's own when omitted). Reloaded is never written. */
  build(variant: Variant = this.variant): Uint8Array {
    if (variant === 'reloaded') throw new Error('Reloaded saves are never written; build retail instead.');
    return encodePayload(variant, this.payload());
  }

  // --- any field, by path --------------------------------------------------------------------

  private findBranch(segments: string[]): Branch | undefined {
    let at: Branch = this.tree.root;
    for (const seg of segments) {
      const { key, index } = parseSegment(seg);
      const next = nth<Branch>(at.items, key, index, 'branch');
      if (!next) return undefined;
      at = next;
    }
    return at;
  }

  private findLeaf(path: string): Leaf | undefined {
    const segments = path.split('/').filter(Boolean);
    const last = segments.pop();
    if (!last) return undefined;
    const parent = this.findBranch(segments);
    if (!parent) return undefined;
    const { key, index } = parseSegment(last);
    return nth<Leaf>(parent.items, key, index, 'leaf');
  }

  has(path: string): boolean {
    return this.findLeaf(path) !== undefined;
  }

  get(path: string): Value | undefined {
    const leaf = this.findLeaf(path);
    return leaf ? leafValue(leaf) : undefined;
  }

  /** Set a field. The path must exist in the profile, and the value must fit the field's type. */
  set(path: string, value: Value): this {
    const leaf = this.findLeaf(path);
    if (!leaf) throw new Error(`No field at ${path}`);
    leaf.bytes = encodeLeaf(leaf.key, leaf.kind, value);
    return this;
  }

  /** Every field with a plain value, in file order. Packed blocks have their own accessors. */
  fields(): Field[] {
    const out: Field[] = [];
    const walk = (b: Branch, prefix: string): void => {
      const seen = new Map<number, number>();
      for (const i of b.items) {
        if (i.type === 'raw') continue;
        const n = seen.get(i.key) ?? 0;
        seen.set(i.key, n + 1);
        const path = `${prefix}${segmentName(i.key)}${n ? `@${n}` : ''}`;
        if (i.type === 'branch') walk(i, `${path}/`);
        else out.push({ path, kind: i.kind, value: leafValue(i) });
      }
    };
    walk(this.tree.root, '');
    return out;
  }

  // --- profile and online --------------------------------------------------------------------

  private loginLeaf(): Leaf {
    const online = this.findBranch(['Online', 'RVData']);
    const leaf = online?.items.find((i): i is Leaf => i.type === 'leaf' && i.key === keyOf('RVLogin'));
    if (!leaf) throw new Error('This save has no online login field');
    return leaf;
  }

  /**
   * The online account name stored in the file. It is not the profile name: the game takes
   * that from the file name (see `filenameForProfile`), and the two need not match.
   */
  onlineLogin(): string;
  onlineLogin(login: string): this;
  onlineLogin(login?: string): string | this {
    const leaf = this.loginLeaf();
    if (login === undefined) return leafValue(leaf) as string;
    const bad = validateOnlineLogin(login);
    if (bad) throw new Error(bad);
    leaf.bytes = encodeLeaf(leaf.key, 'string', login);
    return this;
  }

  /** The online password; empty until one is set. */
  onlinePassword(password: string): this {
    return this.set('Online/RVData/RVPassword', password);
  }

  // --- season --------------------------------------------------------------------------------

  /** Set the result of one event (episode 0..11, event 0..5); omitted parts are kept. */
  event(episode: number, event: number, result: Partial<EventResult>): this {
    this.range('episode', episode, EPISODES);
    this.range('event', event, EVENTS);
    const base = `SeasonMode/Episode${episode}/Event${event}`;
    if (result.position !== undefined) this.set(`${base}/Position`, result.position);
    if (result.score !== undefined) this.set(`${base}/Score`, result.score);
    if (result.time !== undefined) this.set(`${base}/Time`, result.time);
    if (result.shownUnlockedAnim !== undefined) this.set(`${base}/ShownUnlockedAnim`, result.shownUnlockedAnim);
    return this;
  }

  /** The order the episode was played in (-1 while unplayed) and whether its intro was watched. */
  episode(episode: number, info: { playOrder?: number; playedComingUpMovie?: boolean }): this {
    this.range('episode', episode, EPISODES);
    if (info.playOrder !== undefined) this.set(`SeasonMode/Episode${episode}/PlayOrder`, info.playOrder);
    if (info.playedComingUpMovie !== undefined) {
      this.set(`SeasonMode/Episode${episode}/PlayedComingUpMovie`, info.playedComingUpMovie);
    }
    return this;
  }

  /** The finishing places of the last five events, newest first, counted from 0 (-1 for none). */
  lastPositions(places: number[]): this {
    if (places.length > 5) throw new Error('Only the last five events are kept');
    places.forEach((p, i) => this.set(`SeasonMode/mLastEventsFinishingPositions[${i}]`, p));
    return this;
  }

  /** The per-mode difficulty values the game adjusts as you win and lose. */
  difficulty(d: { race?: number; chopper?: number; nemesis?: number; timeTrial?: number }): this {
    if (d.race !== undefined) this.set('SeasonMode/RaceDCB', d.race);
    if (d.chopper !== undefined) this.set('SeasonMode/ChopperDCB', d.chopper);
    if (d.nemesis !== undefined) this.set('SeasonMode/NemesisDCB', d.nemesis);
    if (d.timeTrial !== undefined) this.set('SeasonMode/TimeTrialDCB', d.timeTrial);
    return this;
  }

  championship(data: ChampionshipData): this {
    for (const [board, rows] of [['leaderboard', data.leaderboard], ['oldLeaderboard', data.oldLeaderboard]] as const) {
      if (!rows) continue;
      if (rows.length > PLAYERS) throw new Error(`A leaderboard has ${PLAYERS} rows`);
      rows.forEach((r, i) => {
        this.set(`SeasonMode/championship/${board}/index${i}/playerIndex`, r.playerIndex);
        this.set(`SeasonMode/championship/${board}/index${i}/championshipPoints`, r.points);
      });
    }
    if (data.table) {
      data.table.forEach((row, player) => {
        this.range('player', player, PLAYERS);
        const holder = this.findBranch(['SeasonMode', 'championship', 'championshipTable', `player${player}`]);
        if (!holder) throw new Error(`No championship table row for player ${player}`);
        const bytes = new Uint8Array(EPISODES * 6);
        const v = view(bytes);
        for (let e = 0; e < EPISODES; e++) {
          v.setUint32(e * 6, hashKey(`episode${e}`), true);
          const place = row[e] ?? null;
          if (place !== null && (!Number.isInteger(place) || place < 0 || place > 0xfffe)) throw new Error(`Bad place ${place}`);
          v.setUint16(e * 6 + 4, place === null ? 0xffff : place, true);
        }
        holder.items = [raw(bytes)];
      });
    }
    return this;
  }

  // --- stats ---------------------------------------------------------------------------------

  /** A lifetime total or best, as stored (a plain counter). */
  stat(section: 'Total' | 'Best', name: string, stored: number): this {
    return this.set(`GameProgression/${section}/${name}`, stored);
  }

  /** The counters that follow `NumTakedownsTrigged`: 32 rows of 8. */
  takedowns(count: number | null, table?: number[][]): this {
    const gp = this.findBranch(['GameProgression']);
    if (!gp) throw new Error('No GameProgression section');
    if (count !== null) this.set('GameProgression/NumTakedownsTrigged', count);
    if (!table) return this;
    const from = gp.items.findIndex((i) => i.type === 'leaf' && i.key === keyOf('NumTakedownsTrigged'));
    const hud = gp.items.findIndex((i) => i.type === 'leaf' && i.key === keyOf('HudSlowMoFlags'));
    // Older saves have the table as one raw region and nothing after it.
    const to = hud < 0 ? gp.items.length : hud;
    if (from < 0 || to < from) throw new Error('The takedown table is not where it is expected');
    const old = concat(gp.items.slice(from + 1, to));
    const v = view(old);
    const unitKey = keyOf('TakedownsTriggered');
    // The table is as many units (a key and eight counters) as repeat the key. Anything after
    // the last unit is not part of it and stays as it was.
    let units = 0;
    while ((units + 1) * TAKEDOWN_UNIT <= old.length && v.getUint32(units * TAKEDOWN_UNIT, true) === unitKey) units++;
    if (table.length !== units || table.some((r) => r.length !== 8)) throw new Error(`The takedown table is ${units} rows of 8`);
    const bytes = old.slice();
    const w = view(bytes);
    table.forEach((row, r) => row.forEach((n, c) => w.setUint32(r * TAKEDOWN_UNIT + 4 + c * 4, n >>> 0, true)));
    gp.items.splice(from + 1, to - from - 1, raw(bytes));
    return this;
  }

  // --- track records -------------------------------------------------------------------------

  private recordsBranch(): Branch {
    const b = this.findBranch(['TrackRecords']);
    if (!b) throw new Error('No TrackRecords section');
    return b;
  }

  /** The filled slots (a slot with no id and no result is left out). */
  records(): RecordSlot[] {
    const bytes = concat(this.recordsBranch().items.slice(1));
    const v = view(bytes);
    const lh = new Map(Array.from({ length: RECORD_SLOTS }, (_, n) => [hashKey(`LH${n}`), n]));
    const rs = new Map(Array.from({ length: RECORD_SLOTS }, (_, n) => [hashKey(`RS${n}`), n]));
    const slots = new Map<number, RecordSlot>();
    const slot = (n: number): RecordSlot => slots.get(n) ?? slots.set(n, { slot: n, id: 0, best: 0 }).get(n)!;
    for (let o = 0; o + 8 <= bytes.length;) {
      const key = v.getUint32(o, true);
      const word = v.getUint32(o + 4, true);
      o += 8;
      if (lh.has(key)) slot(lh.get(key)!).id = word;
      else if (rs.has(key)) slot(rs.get(key)!).best = word;
      else throw new Error(`Unknown track record key ${key.toString(16)}`);
      if (o + 4 <= bytes.length && v.getUint32(o, true) === 0) o += 4;
    }
    return [...slots.values()].filter((s) => s.id || s.best).sort((a, b) => a.slot - b.slot);
  }

  /** Replace the track records with these slots (all others empty). */
  setRecords(slots: RecordSlot[]): this {
    const branch = this.recordsBranch();
    const byNumber = new Map<number, RecordSlot>();
    for (const s of slots) {
      this.range('record slot', s.slot, RECORD_SLOTS);
      if (byNumber.has(s.slot)) throw new Error(`Record slot ${s.slot} given twice`);
      byNumber.set(s.slot, s);
    }
    const parts: number[] = [];
    const word = (n: number): void => { parts.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff); };
    // An LH word is followed by a zero word only while it is zero; an RS word always is.
    for (let n = 0; n < RECORD_SLOTS; n++) {
      const s = byNumber.get(n);
      word(hashKey(`LH${n}`));
      word((s?.id ?? 0) >>> 0);
      if (!s?.id) word(0);
      word(hashKey(`RS${n}`));
      word((s?.best ?? 0) >>> 0);
      word(0);
    }
    branch.items = [branch.items[0], raw(Uint8Array.from(parts))];
    return this;
  }

  // --- decals and controls -------------------------------------------------------------------

  private decalBlock(): { branch: Branch; bytes: Uint8Array } {
    const branch = this.findBranch(['Controls', 'DecalAnchoviesPC']);
    if (!branch) throw new Error('No DecalAnchoviesPC section');
    return { branch, bytes: concat(branch.items) };
  }

  /** The decals (1..48) marked as earned. */
  decals(): number[] {
    const { bytes } = this.decalBlock();
    return Array.from({ length: DECAL_COUNT }, (_, i) => i + 1).filter((n) => bytes[4 + n] === 1);
  }

  /**
   * Mark exactly these decals (1..48) as earned. The game honours 1..46 only: no real save has
   * 47 or 48 set (even fully unlocked ones), and the Steam game cleared 47 on its next write
   * (verified: it changed that one byte of a built save and nothing else). It seems to work those
   * two out itself ("Have We Met Before?" needs a Pure save).
   */
  setDecals(numbers: number[]): this {
    const { branch, bytes } = this.decalBlock();
    const out = bytes.slice();
    for (let n = 1; n <= DECAL_COUNT; n++) out[4 + n] = 0;
    for (const n of numbers) {
      if (!Number.isInteger(n) || n < 1 || n > DECAL_COUNT) throw new Error(`Decal ${n} does not exist (1..${DECAL_COUNT})`);
      out[4 + n] = 1;
    }
    branch.items = [raw(out)];
    return this;
  }

  private controlBlob(): Raw {
    const inner = this.findBranch(['Controls', 'Controls']);
    const blob = inner?.items.filter((i): i is Raw => i.type === 'raw').sort((a, b) => b.bytes.length - a.bytes.length)[0];
    if (!blob) throw new Error('No control bindings block');
    return blob;
  }

  /**
   * What the game stores once the Controls screen has been opened and left without changes:
   * its two default control sets (keyboard page 0 on the arrow keys, page 1 on W, A, S, D, each
   * with the joypad defaults) and `ControllersMap` 3. Bytes taken from a real Steam profile.
   */
  defaultControls(): this {
    const blob = this.controlBlob();
    const defaults = decode64(DEFAULT_CONTROLS_BASE64);
    const out = blob.bytes.slice();
    out.set(defaults, 0);
    blob.bytes = out;
    return this.set('Controls/Controls/ControllersMap', 3);
  }

  /** The bindings of control set `index`, as stored. */
  bindings(index: number): ControlBinding[] {
    return parseSave(this.payload()).controls.configs[index]?.bindings ?? [];
  }

  /**
   * Write control set `index` (0..31). Bindings the set had beyond the ones given are cleared;
   * the game leaves other bytes in the block as they were, and so does this.
   */
  setBindings(index: number, bindings: ControlBinding[]): this {
    const blob = this.controlBlob();
    if (!Number.isInteger(index) || index < 0 || (index + 1) * CONTROL_STRIDE > blob.bytes.length) {
      throw new Error(`Control set ${index} does not exist`);
    }
    if (bindings.length > CONTROL_RECORDS) throw new Error(`A control set holds ${CONTROL_RECORDS} bindings`);
    const had = this.bindings(index).length;
    const out = blob.bytes.slice();
    const v = view(out);
    for (let i = 0; i < Math.max(had, bindings.length); i++) {
      const b = bindings[i] ?? { input: 0, device: 0, type: 0, value: 0, action: 0 };
      const o = index * CONTROL_STRIDE + i * 20;
      v.setUint32(o, b.input >>> 0, true);
      v.setUint32(o + 4, b.device >>> 0, true);
      v.setUint32(o + 8, b.type >>> 0, true);
      v.setUint32(o + 12, b.value >>> 0, true);
      v.setUint32(o + 16, b.action >>> 0, true);
    }
    blob.bytes = out;
    return this;
  }

  // --- cars and unlocks ----------------------------------------------------------------------

  /** Set favourite vehicle slot `slot` to a car (`Musclecar_01`) or clear it with null. */
  favouriteVehicle(slot: number, car: string | null): this {
    return this.set(`Garage/FavouriteVehicle${slot}`, car === null ? 0 : segmentKey(car));
  }

  /** Apply the same unlocks the save converter offers: the whole story, quick play and extras. */
  unlock(plan: UnlockPlan): this {
    this.tree = readTree(applyUnlocks(this.payload(), plan).payload);
    return this;
  }

  private range(what: string, n: number, count: number): void {
    if (!Number.isInteger(n) || n < 0 || n >= count) throw new Error(`No ${what} ${n} (0..${count - 1})`);
  }
}

/** Build a save in one go: a new profile, ready to write. The file name is up to the caller. */
export function buildSave(options: { onlineLogin?: string; variant?: Variant } = {}): Uint8Array {
  const b = SaveBuilder.fresh(options.variant);
  if (options.onlineLogin !== undefined) b.onlineLogin(options.onlineLogin);
  return b.build();
}

export { detect, nameOf };
