/**
 * Typed view of the parts of a save we understand.
 *
 * Every field carries the name it was decoded from (the save stores only
 * hashes); see docs/save-fields.md for the evidence behind each meaning.
 */
import {
  child, children, hashKey, keyOf, nameOf, parseContainer, rawItems, value, values,
  type Container, type SaveNode, type SaveValue,
} from './container';

export interface Stat {
  name: string;
  raw: number;
  value: number | null;
  /** Meaning is inferred, not proven; the UI labels these. */
  guess?: boolean;
}

export interface SeasonEvent {
  index: number;
  position: number;
  score: number;
  time: number;
  played: boolean;
  shownUnlockedAnim: boolean;
}

export interface SeasonEpisode {
  index: number;
  events: SeasonEvent[];
  stats: Stat[];
  playOrder: number;
  playedComingUpMovie: boolean;
  playedEvents: number;
  stars: number;
}

export interface LeaderboardRow {
  playerIndex: number;
  points: number;
}

export interface QuickPlayEntry {
  name: string;
  /** `newQuickPlayTracks` / `newQuickPlayGameModes` flag. */
  flagged: boolean;
}

export interface PlayedModes {
  player: number;
  modes: { name: string; played: boolean }[];
}

export interface SeasonInfo {
  version: number | null;
  currentEpisode: number | null;
  lastPositions: number[];
  dcb: { race: number; chopper: number; nemesis: number; timeTrial: number };
  progFlags: { name: string; value: boolean }[];
  quickPlayTracks: QuickPlayEntry[];
  quickPlayGameModes: QuickPlayEntry[];
  episodes: SeasonEpisode[];
  completedEvents: number;
  totalEvents: number;
  championship: {
    leaderboard: LeaderboardRow[];
    oldLeaderboard: LeaderboardRow[];
    tableBytes: number;
    /**
     * `championshipTable`: for each of the eight players, one 16-bit result per episode
     * (`null` while unset, stored as 0xFFFF). A set value is the finishing place counted
     * from 0, so the race gives `8 - value` championship points (matched against the
     * leaderboard of one played save).
     */
    table: ChampionshipRow[];
  };
  playedGameModes: PlayedModes[];
}

export interface ChampionshipRow {
  player: number;
  /** Indexed by episode (0..11); `null` when the game has not stored a result. */
  episodes: (number | null)[];
}

export interface TrackRecord {
  key: number;
  name: string | null;
  /**
   * The 32-bit word after the key; zero until a record is set. For an `RS` record it is
   * 100000000 minus the best time in hundredths of a second, or for a points event the best
   * score itself; what an `LH` record holds is not known.
   */
  value: number;
}

export interface ControlBinding {
  /** Keyboard key as a Windows virtual-key code (US layout position); 0 = unbound. */
  input: number;
  /** Joypad button or axis number, despite the name. */
  device: number;
  /** Joypad input kind: 0 button, 1 axis, 2 D-pad, 3 none. */
  type: number;
  /** D-pad angle in degrees. */
  value: number;
  /** Action id: 42 throttle, 43 brake, 44/45 left/right, 65/66 powerplays, 56-59 look, 50 camera, 52 replay. */
  action: number;
}

export interface ControlConfig {
  index: number;
  bindings: ControlBinding[];
}

export interface ParsedSave {
  version: [number, number];
  container: Container;
  settings: {
    fileVersion: number | null;
    version: number | null;
    audioVolume: number | null;
    musicVolume: number | null;
    brightness: number | null;
    controlVariation: string | null;
    vibrationEnabled: boolean | null;
    splitScreenVertically: boolean | null;
    optionVersionNumber: number | null;
    difficulty: number | null;
    gfxQuality: number | null;
  };
  season: SeasonInfo;
  stats: {
    total: Stat[];
    best: Stat[];
    tutorial: { name: string; shown: boolean }[];
    hasPlayedTutorial: boolean | null;
    takedowns: number | null;
    hudSlowMoFlags: number | null;
    /**
     * 32 units of eight 32-bit counters, each introduced by a `TakedownsTriggered` key, stored
     * between `NumTakedownsTrigged` and `HudSlowMoFlags`. Layout verified on a fresh profile
     * (all zero); what each counter counts is not known.
     */
    takedownTable: number[][];
  };
  garage: { favouriteVehicles: (string | null)[]; cars: { name: string | null; hash: number; palette: number }[] };
  unlockables: { flags: { name: string; unlocked: boolean }[]; unlocked: number };
  online: {
    version: number | null;
    raceForm: number | null;
    raceFormGuide: number | null;
    raceStartedMarker: boolean | null;
    numDisconnects: number | null;
    /** Never the value itself: the blob holds account credentials. */
    loginPresent: boolean;
    passwordPresent: boolean;
  };
  controls: {
    version: number | null;
    controlsVersion: number | null;
    maxElements: number | null;
    elements: number | null;
    controllersMap: number | null;
    blobBytes: number;
    configs: ControlConfig[];
  };
  decals: { hasPureSave: boolean | null };
  quickRace: { version: number | null; reminders: Stat[]; bytes: number };
  /**
   * `Version`, then fixed 12-byte records (a key and 8 bytes). A fresh profile has 200, all zero.
   * Empty when the block does not have that shape.
   */
  trackRecords: { version: number | null; lh0: number | null; bytes: number; records: TrackRecord[] };
  /** Byte ranges holding credentials, for masking in any shareable output. */
  sensitive: { start: number; end: number }[];
  coverage: number;
  rawBytes: number;
}

const SETTINGS = keyOf('Settings');
const SEASON = keyOf('SeasonMode');
const GAME_PROGRESSION = keyOf('GameProgression');
const GARAGE = keyOf('Garage');
const UNLOCKABLES = keyOf('Unlockables');
const DLC = keyOf('DLC');
const ONLINE = keyOf('Online');
const CONTROLS = keyOf('Controls');
const DECALS = keyOf('Decals');
const QUICK_RACE = keyOf('QuickRace');
const TRACK_RECORDS = keyOf('TrackRecords');
const TOTAL = keyOf('Total');
const BEST = keyOf('Best');
const CHAMPIONSHIP = keyOf('championship');
const CHAMPIONSHIP_TABLE = keyOf('championshipTable');
const LEADERBOARD = keyOf('leaderboard');
const OLD_LEADERBOARD = keyOf('oldLeaderboard');
const RV_DATA = keyOf('RVData');
const RV_LOGIN = keyOf('RVLogin');
const RV_PASSWORD = keyOf('RVPassword');

function num(v: SaveValue | undefined): number | null {
  return v && typeof v.value === 'number' ? v.value : null;
}

function bool(v: SaveValue | undefined): boolean | null {
  return v && typeof v.value === 'boolean' ? v.value : null;
}

function str(v: SaveValue | undefined): string | null {
  return v && typeof v.value === 'string' ? v.value : null;
}

function member(n: SaveNode | undefined, name: string): SaveValue | undefined {
  return n ? value(n, keyOf(name)) : undefined;
}

function memberInt(n: SaveNode | undefined, name: string): number | null {
  return num(member(n, name));
}

/** Interpret a stored 32-bit member as a signed int. */
function s32(n: number | null): number | null {
  return n === null ? null : n | 0;
}

/** Total/Best stats store value + 1e9; 999999999 and 65535 mean "not set". */
export function decodeStat(raw: number): number | null {
  if (raw === 0x3b9ac9ff || raw === 0xffff) return null;
  return raw >= 1_000_000_000 ? raw - 1_000_000_000 : raw;
}

/**
 * `DistanceDriven` is the one stat with an extra bit: the file stores
 * `0x80000000 | value`, while the game's own serialiser logs the plain value
 * (confirmed at run time).
 */
function statEntry(v: SaveValue): Stat {
  const raw = v.value as number;
  const name = v.name ?? `#${v.key.toString(16)}`;
  if (name === 'DistanceDriven' && raw >= 0x80000000) {
    return { name, raw, value: raw & 0x7fffffff };
  }
  return { name, raw, value: decodeStat(raw) };
}

/**
 * Per-episode stats are plain counters, but RivalsWrecked packs its count in
 * the low 16 bits (65585 -> 49), with 0xffff meaning "not set".
 */
function episodeStatEntry(v: SaveValue): Stat {
  const raw = v.value as number;
  const name = v.name ?? `#${v.key.toString(16)}`;
  if (name === 'RivalsWrecked') {
    const value = raw & 0xffff;
    return { name, raw, value: value === 0xffff ? null : value, guess: true };
  }
  return { name, raw, value: raw === 0xffff ? null : raw };
}

function statTable(n: SaveNode | undefined, entry: (v: SaveValue) => Stat): Stat[] {
  if (!n) return [];
  return values(n).map(entry);
}

function season(root: SaveNode, payload: Uint8Array): SeasonInfo {
  const s = child(root, SEASON);
  const episodes: SeasonEpisode[] = [];
  for (const node of s ? children(s) : []) {
    const m = /^Episode(\d+)$/.exec(node.name ?? '');
    if (!m) continue;
    const statsNode = children(node).find((c) => c.name === 'Episode');
    const events: SeasonEvent[] = [];
    for (const ev of children(node)) {
      const em = /^Event(\d+)$/.exec(ev.name ?? '');
      if (!em) continue;
      const time = num(value(ev, keyOf('Time'))) ?? 0.1;
      events.push({
        index: Number(em[1]),
        position: s32(num(value(ev, keyOf('Position')))) ?? 0,
        score: s32(num(value(ev, keyOf('Score')))) ?? 0,
        time,
        // Unplayed events are -1; any positive time counts as played.  Unlockers
        // write 0.1 as a 1st-place time, so it must not be treated as a sentinel.
        played: time > 0,
        shownUnlockedAnim: bool(value(ev, keyOf('ShownUnlockedAnim'))) ?? false,
      });
    }
    const played = events.filter((e) => e.played).length;
    episodes.push({
      index: Number(m[1]),
      events,
      stats: statTable(statsNode, episodeStatEntry),
      playOrder: s32(memberInt(node, 'PlayOrder')) ?? 0,
      playedComingUpMovie: bool(member(node, 'PlayedComingUpMovie')) ?? false,
      playedEvents: played,
      // The game awards stars per completed event; episodes are 6 events.
      stars: played,
    });
  }
  episodes.sort((a, b) => a.index - b.index);

  const progFlagsNode = s ? child(s, keyOf('progFlags')) : undefined;
  const tracksNode = s ? child(s, keyOf('newQuickPlayTracks')) : undefined;
  const modesNode = s ? child(s, keyOf('newQuickPlayGameModes')) : undefined;
  const playedModesNode = s ? child(s, keyOf('playedGameModesStr')) : undefined;

  const ch = s ? child(s, CHAMPIONSHIP) : undefined;
  const table = ch ? child(ch, CHAMPIONSHIP_TABLE) : undefined;
  const board = ch ? child(ch, LEADERBOARD) : undefined;
  const oldBoard = ch ? child(ch, OLD_LEADERBOARD) : undefined;

  const rows = (n: SaveNode | undefined): LeaderboardRow[] =>
    n ? children(n).map((c) => ({
      playerIndex: memberInt(c, 'playerIndex') ?? 0,
      points: memberInt(c, 'championshipPoints') ?? 0,
    })).sort((a, b) => a.playerIndex - b.playerIndex) : [];

  const lastPositions = s
    ? [0, 1, 2, 3, 4].map((i) => s32(memberInt(s, `mLastEventsFinishingPositions[${i}]`)) ?? 0)
    : [];

  const list = (n: SaveNode | undefined): QuickPlayEntry[] =>
    n ? values(n).map((v) => ({ name: v.name ?? `#${v.key.toString(16)}`, flagged: v.value === true })) : [];

  const playedModes: PlayedModes[] = playedModesNode
    ? children(playedModesNode).map((n) => {
      const m = /^(\d+)PLAYER$/.exec(n.name ?? '');
      return {
        player: m ? Number(m[1]) : -1,
        modes: values(n).map((v) => ({ name: v.name ?? `#${v.key.toString(16)}`, played: v.value === true })),
      };
    })
    : [];

  return {
    version: s ? memberInt(s, 'Version') : null,
    currentEpisode: s ? memberInt(s, 'CurrentEpisode') : null,
    lastPositions,
    dcb: {
      race: s ? memberInt(s, 'RaceDCB') ?? 0 : 0,
      chopper: s ? memberInt(s, 'ChopperDCB') ?? 0 : 0,
      nemesis: s ? memberInt(s, 'NemesisDCB') ?? 0 : 0,
      timeTrial: s ? memberInt(s, 'TimeTrialDCB') ?? 0 : 0,
    },
    progFlags: progFlagsNode
      ? values(progFlagsNode).map((v) => ({ name: v.name ?? `#${v.key.toString(16)}`, value: v.value === true }))
      : [],
    quickPlayTracks: list(tracksNode),
    quickPlayGameModes: list(modesNode),
    episodes,
    completedEvents: episodes.reduce((a, e) => a + e.playedEvents, 0),
    totalEvents: episodes.reduce((a, e) => a + e.events.length, 0),
    championship: {
      leaderboard: rows(board),
      oldLeaderboard: rows(oldBoard),
      tableBytes: table ? table.items.reduce((a, i) => a + i.size, 0) : 0,
      table: championshipTable(payload, table),
    },
    playedGameModes: playedModes,
  };
}

/** Keyboard VK codes -> the name printed on the key. */
const VK: Record<number, string> = {
  0x08: 'Backspace', 0x09: 'Tab', 0x0d: 'Enter', 0x10: 'Shift', 0x11: 'Ctrl', 0x12: 'Alt',
  0x13: 'Pause', 0x14: 'Caps Lock', 0x1b: 'Esc', 0x20: 'Space', 0x21: 'Page Up',
  0x22: 'Page Down', 0x23: 'End', 0x24: 'Home', 0x25: 'Left', 0x26: 'Up', 0x27: 'Right',
  0x28: 'Down', 0x2c: 'Print Screen', 0x2d: 'Insert', 0x2e: 'Delete',
  0x30: '0', 0x31: '1', 0x32: '2', 0x33: '3', 0x34: '4', 0x35: '5', 0x36: '6', 0x37: '7',
  0x38: '8', 0x39: '9', 0xba: ';', 0xbb: '=', 0xbc: ',', 0xbd: '-', 0xbe: '.', 0xbf: '/',
  0xc0: '`', 0xdb: '[', 0xdc: '\\', 0xdd: ']', 0xde: "'",
};
for (let i = 0; i < 26; i++) VK[0x41 + i] = String.fromCharCode(65 + i);
for (let i = 1; i <= 12; i++) VK[0x6f + i] = `F${i}`;

export function keyLabel(code: number): string {
  return VK[code] ?? `0x${code.toString(16).padStart(2, '0')}`;
}

const CONTROL_STRIDE = 0x584;
const CONTROL_RECORDS = 69;

/**
 * Best-effort decode of the controller map.  `MaxElements`/`Elements` say 32
 * slots, but only the configs that were actually written by the game contain
 * bindings; the rest of the block is untouched memory (stack garbage), so a
 * block is only accepted while its records stay in a plausible range.
 */
function controlConfigs(blob: Uint8Array): ControlConfig[] {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const read32 = (o: number) => view.getUint32(o, true);
  const configs: ControlConfig[] = [];
  for (let blk = 0; blk * CONTROL_STRIDE < blob.length; blk++) {
    const start = blk * CONTROL_STRIDE;
    const bindings: ControlBinding[] = [];
    for (let i = 0; i < CONTROL_RECORDS; i++) {
      const o = start + i * 20;
      if (o + 20 > blob.length) break;
      const b = {
        input: read32(o), device: read32(o + 4), type: read32(o + 8),
        value: read32(o + 12), action: read32(o + 16),
      };
      if (!b.input && !b.device && !b.type && !b.value && !b.action) break;
      if (b.input > 0xffff || b.device > 0xff || b.type > 0xff || b.value > 0xffff || b.action > 0xffff) break;
      bindings.push(b);
    }
    if (bindings.length < 5) break;
    configs.push({ index: configs.length, bindings });
  }
  return configs;
}

function controls(root: SaveNode): ParsedSave['controls'] {
  const outer = child(root, CONTROLS);
  const node = (outer ? child(outer, CONTROLS) : undefined) ?? outer;
  let blob: Uint8Array = new Uint8Array();
  if (node) for (const r of rawItems(node)) if (r.data.length > blob.length) blob = r.data;
  return {
    version: outer ? memberInt(outer, 'Version') : null,
    controlsVersion: node ? memberInt(node, 'ControlsVersionNumber') : null,
    maxElements: node ? memberInt(node, 'MaxElements') : null,
    elements: node ? memberInt(node, 'Elements') : null,
    controllersMap: node ? memberInt(node, 'ControllersMap') : null,
    blobBytes: blob.length,
    configs: blob.length ? controlConfigs(blob) : [],
  };
}

function gearBox(node: SaveNode): ParsedSave['garage'] {
  const cars: ParsedSave['garage']['cars'] = [];
  const favouriteVehicles: (string | null)[] = [];
  for (const it of node.items) {
    if (it.type === 'node') {
      cars.push({ name: it.name, hash: it.key, palette: memberInt(it, 'PaletteIndex') ?? 0 });
    } else if (it.type === 'value') {
      const m = /^FavouriteVehicle(\d+)$/.exec(it.name ?? '');
      if (!m) continue;
      const v = typeof it.value === 'number' ? it.value : 0;
      favouriteVehicles[Number(m[1])] = v ? (nameOf(v) ?? `#${v.toString(16)}`) : null;
    }
  }
  return { cars, favouriteVehicles };
}

const u32le = (p: Uint8Array, o: number): number =>
  (p[o] | (p[o + 1] << 8) | (p[o + 2] << 16) | (p[o + 3] << 24)) >>> 0;

/** Bytes between a node's header (marker + key) and its closing marker. */
function body(p: Uint8Array, n: SaveNode): [number, number] {
  return [n.offset + 8, n.offset + n.size - 4];
}

const EPISODE_KEYS = new Map<number, number>();
for (let i = 0; i < 12; i++) EPISODE_KEYS.set(hashKey(`episode${i}`), i);

/** One 16-bit result per episode, each introduced by that episode's key (6 bytes a record). */
function championshipTable(p: Uint8Array, table: SaveNode | undefined): ChampionshipRow[] {
  if (!table) return [];
  const rows: ChampionshipRow[] = [];
  for (const node of children(table)) {
    const m = /^player(\d+)$/.exec(node.name ?? '');
    if (!m) continue;
    const [a, b] = body(p, node);
    if ((b - a) % 6 !== 0) continue;
    const episodes: (number | null)[] = Array(12).fill(null);
    let ok = true;
    for (let o = a; o < b; o += 6) {
      const episode = EPISODE_KEYS.get(u32le(p, o));
      if (episode === undefined) {
        ok = false;
        break;
      }
      const v = p[o + 4] | (p[o + 5] << 8);
      episodes[episode] = v === 0xffff ? null : v;
    }
    if (ok) rows.push({ player: Number(m[1]), episodes });
  }
  return rows.sort((x, y) => x.player - y.player);
}

const TAKEDOWN_UNIT = 36; // key + eight 32-bit counters

/** The counters that follow `NumTakedownsTrigged`, as long as the unit key repeats. */
function takedownTable(p: Uint8Array, gp: SaveNode | undefined): number[][] {
  const anchor = gp ? value(gp, keyOf('NumTakedownsTrigged')) : undefined;
  if (!gp || !anchor) return [];
  const key = keyOf('TakedownsTriggered');
  const end = gp.offset + gp.size - 4;
  const rows: number[][] = [];
  for (let o = anchor.offset + anchor.size; o + TAKEDOWN_UNIT <= end && u32le(p, o) === key; o += TAKEDOWN_UNIT) {
    rows.push(Array.from({ length: 8 }, (_, i) => u32le(p, o + 4 + i * 4)));
  }
  return rows;
}

/**
 * Records are a key and a 32-bit word, followed in most cases by a zero word. The odd
 * records (`RSn`) always have it; the even ones (`LHn`) only while their value is zero.
 */
function trackRecords(p: Uint8Array, node: SaveNode | undefined): TrackRecord[] {
  const version = node ? value(node, keyOf('Version')) : undefined;
  if (!node || !version || version.offset !== node.offset + 8) return [];
  const b = node.offset + node.size - 4;
  const out: TrackRecord[] = [];
  let o = version.offset + version.size;
  while (o + 8 <= b) {
    const key = u32le(p, o);
    out.push({ key, name: nameOf(key), value: u32le(p, o + 4) });
    o += 8;
    if (o + 4 <= b && u32le(p, o) === 0) o += 4;
  }
  return o === b ? out : [];
}

export function parseSave(payload: Uint8Array): ParsedSave {
  const container = parseContainer(payload);
  const root = container.root;

  const settingsOuter = child(root, SETTINGS);
  const settingsNode = (settingsOuter ? child(settingsOuter, SETTINGS) : undefined) ?? settingsOuter;
  const settings = {
    fileVersion: memberInt(root, 'FileVersion'),
    version: settingsOuter ? memberInt(settingsOuter, 'Version') : null,
    audioVolume: memberInt(settingsNode, 'AudioVolume'),
    musicVolume: memberInt(settingsNode, 'MusicVolume'),
    brightness: memberInt(settingsNode, 'Brightness'),
    controlVariation: str(member(settingsNode, 'Control Variation')),
    vibrationEnabled: bool(member(settingsNode, 'VibrationEnabled')),
    splitScreenVertically: bool(member(settingsNode, 'SplitScreenVertically')),
    optionVersionNumber: memberInt(settingsNode, 'OptionVersionNumber'),
    difficulty: memberInt(settingsNode, 'Difficulty'),
    gfxQuality: memberInt(settingsNode, 'GfxQuality'),
  };

  const gp = child(root, GAME_PROGRESSION);
  const garageNode = child(root, GARAGE);
  const garage = garageNode ? gearBox(garageNode) : { cars: [], favouriteVehicles: [] };

  const unlockNode = child(root, UNLOCKABLES);
  const dlc = unlockNode ? child(unlockNode, DLC) : undefined;
  const flags = dlc
    ? values(dlc).map((v) => ({ name: v.name ?? `#${v.key.toString(16)}`, unlocked: v.value === true }))
    : [];

  const onlineNode = child(root, ONLINE);
  const rv = onlineNode ? child(onlineNode, RV_DATA) : undefined;
  const loginPresent = rv ? (str(value(rv, RV_LOGIN)) ?? '').length > 0 : false;
  const passwordPresent = rv ? (str(value(rv, RV_PASSWORD)) ?? '').length > 0 : false;
  const sensitive: { start: number; end: number }[] = [];
  if (rv) {
    for (const key of [RV_LOGIN, RV_PASSWORD]) {
      const v = value(rv, key);
      if (!v) continue;
      sensitive.push({ start: v.offset + 4, end: v.offset + v.size });
      // Redact in place so the parsed tree can never leak the credentials,
      // even if something serialises it later.
      v.value = '';
    }
  }

  const quick = child(root, QUICK_RACE);
  const records = child(root, TRACK_RECORDS);
  const decalsNode = child(root, DECALS);

  const tutorial = gp
    ? values(gp)
      .filter((v) => /^Shown.*TutorialVid/.test(v.name ?? ''))
      .map((v) => ({ name: v.name!, shown: v.value === true }))
    : [];

  const takedownsRaw = gp ? memberInt(gp, 'NumTakedownsTrigged') : null;

  return {
    version: container.version,
    container,
    settings,
    season: season(root, payload),
    stats: {
      total: statTable(gp ? child(gp, TOTAL) : undefined, statEntry),
      best: statTable(gp ? child(gp, BEST) : undefined, statEntry),
      tutorial,
      hasPlayedTutorial: gp ? bool(member(gp, 'HasPlayedTutorial')) : null,
      takedowns: takedownsRaw === null ? null : decodeStat(takedownsRaw),
      hudSlowMoFlags: gp ? memberInt(gp, 'HudSlowMoFlags') : null,
      takedownTable: takedownTable(payload, gp),
    },
    garage,
    unlockables: { flags, unlocked: flags.filter((f) => f.unlocked).length },
    online: {
      version: onlineNode ? memberInt(onlineNode, 'Version') : null,
      raceForm: onlineNode ? memberInt(onlineNode, 'RaceForm') : null,
      raceFormGuide: onlineNode ? memberInt(onlineNode, 'RaceFormGuide') : null,
      raceStartedMarker: onlineNode ? bool(member(onlineNode, 'RaceStartedMarker')) : null,
      numDisconnects: onlineNode ? memberInt(onlineNode, 'NumDisconnects') : null,
      loginPresent,
      passwordPresent,
    },
    controls: controls(root),
    decals: { hasPureSave: decalsNode ? bool(member(decalsNode, 'HasPureSave')) : null },
    quickRace: {
      version: quick ? memberInt(quick, 'Version') : null,
      reminders: quick
        ? values(quick)
          .filter((v) => /^reminder\d+$/.test(v.name ?? ''))
          .map((v) => ({ name: v.name!, raw: v.value as number, value: s32(v.value as number) ?? 0 }))
        : [],
      bytes: quick ? quick.items.reduce((a, i) => a + i.size, 0) : 0,
    },
    trackRecords: {
      version: records ? memberInt(records, 'Version') : null,
      lh0: records ? memberInt(records, 'LH0') : null,
      bytes: records ? records.items.reduce((a, i) => a + i.size, 0) : 0,
      records: trackRecords(payload, records),
    },
    sensitive,
    coverage: container.coverage,
    rawBytes: container.rawBytes,
  };
}

/** Names of the save's sections, for the advanced view. */
export function sectionNames(parsed: ParsedSave): string[] {
  const out: string[] = [];
  const walk = (n: SaveNode) => {
    if (n.name) out.push(n.name);
    for (const it of n.items) if (it.type === 'node') walk(it);
  };
  walk(parsed.container.root);
  return out;
}
