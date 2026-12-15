/**
 * Split/Second save format and processing library.
 *
 * Everything works on plain Uint8Array buffers and has no Node or DOM
 * dependencies, so it can run in the browser, a worker or Node.
 */
export { detect, filenameForProfile, profileFromFilename } from './detect';
export { decodeSave, encodePayload, outputVariant } from './payload';
export { parseContainer, child, children, hashKey, keyOf, nameOf, rawItems, value, values } from './container';
export type { Container, SaveItem, SaveNode, SaveRaw, SaveValue } from './container';
export { parseSave, sectionNames, decodeStat, keyLabel } from './model';
export type {
  ChampionshipRow, ControlBinding, ControlConfig, LeaderboardRow, ParsedSave, PlayedModes, QuickPlayEntry,
  SeasonEpisode, SeasonEvent, SeasonInfo, Stat, TrackRecord,
} from './model';
export { applyUnlocks } from './patch';
export type { SaveEdit, UnlockPlan, UnlockResult } from './patch';
export {
  MAX_PROFILE_LENGTH, readProfileName, renameProfile, validateProfileName,
} from './profile';
export {
  copyOnlineCredentials, MAX_CREDENTIAL_LENGTH, setOnlineCredentials, setOnlineRaceForm,
  validateOnlineLogin, validateOnlinePassword,
} from './online';
export type { OnlineCredentials } from './online';
export { inspect, summarize } from './inspect';
export type { ByteRange, Inspection } from './inspect';
export { actionsFor, convert, TRANSITIONS } from './convert';
export type { DecodedSave, Variant } from './save';
export { MAGIC, TRAILER } from './save';
export { RETAIL_KEY } from './cipher';
export { NAMES, KINDS } from './names';
export { SaveBuilder, buildSave, DECAL_COUNT, RECORD_SLOTS, PLAYERS, EPISODES, EVENTS } from './builder';
export type { ChampionshipData, EventResult, Field, LeaderboardEntry, RecordSlot } from './builder';
