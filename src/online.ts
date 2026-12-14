/**
 * Editing helpers for the Online block: account credentials, Race Form.
 *
 * Payloads are the decrypted save container (see payload.ts: decodeSave).
 * Every edit re-encodes nothing: only the affected string or int changes.
 * Credentials are never logged or returned by these helpers; to carry them
 * over from one save to another use copyOnlineCredentials, which takes the
 * source payload directly.
 */
import {
  child, keyOf, parseContainer, value, type SaveNode, type SaveValue,
} from './container';

/** The game's password field takes at most 16 characters; account names do too. */
export const MAX_CREDENTIAL_LENGTH = 16;

const LOGIN = /^[\x20-\x7e]{1,16}$/;
const PASSWORD = /^[\x21-\x7e]{1,16}$/;

export interface OnlineCredentials {
  login: string;
  password: string;
}

export function validateOnlineLogin(login: string): string | null {
  if (!login.length) return 'Enter an account name.';
  if (login.length > MAX_CREDENTIAL_LENGTH) return `Use at most ${MAX_CREDENTIAL_LENGTH} characters.`;
  if (!LOGIN.test(login)) return 'Use printable ASCII characters only.';
  return null;
}

export function validateOnlinePassword(password: string): string | null {
  if (!password.length) return 'Enter a password.';
  if (password.length > MAX_CREDENTIAL_LENGTH) return `Use at most ${MAX_CREDENTIAL_LENGTH} characters.`;
  if (!PASSWORD.test(password)) return 'Use printable ASCII characters without spaces.';
  return null;
}

function rvData(payload: Uint8Array): SaveNode | undefined {
  const root = parseContainer(payload).root;
  const online = child(root, keyOf('Online'));
  return online ? child(online, keyOf('RVData')) : undefined;
}

function encodeString(s: string): Uint8Array {
  const out = new Uint8Array(2 + s.length);
  out[0] = s.length & 0xff;
  out[1] = s.length >> 8;
  for (let i = 0; i < s.length; i++) out[2 + i] = s.charCodeAt(i);
  return out;
}

function replaceStrings(payload: Uint8Array, changes: { value: SaveValue; text: string }[]): Uint8Array {
  const ordered = [...changes].sort((a, b) => b.value.offset - a.value.offset);
  let out = payload;
  for (const { value: v, text } of ordered) {
    if (v.kind !== 'string') throw new Error(`Field ${v.name ?? '?'} is not a string`);
    const encoded = encodeString(text);
    // v.offset points at the 4-byte key; the string is u16 length + bytes.
    const start = v.offset + 4;
    const end = v.offset + v.size;
    const next = new Uint8Array(out.length - (end - start) + encoded.length);
    next.set(out.subarray(0, start), 0);
    next.set(encoded, start);
    next.set(out.subarray(end), start + encoded.length);
    out = next;
  }
  return out;
}

/**
 * Replace the saved online login and password. Their lengths may change (up to
 * 16 characters each); everything else in the payload is copied verbatim.
 */
export function setOnlineCredentials(payload: Uint8Array, credentials: OnlineCredentials): Uint8Array {
  const loginError = validateOnlineLogin(credentials.login);
  if (loginError) throw new Error(loginError);
  const passwordError = validateOnlinePassword(credentials.password);
  if (passwordError) throw new Error(passwordError);
  const rv = rvData(payload);
  const login = rv ? value(rv, keyOf('RVLogin')) : undefined;
  const password = rv ? value(rv, keyOf('RVPassword')) : undefined;
  if (!login || !password) throw new Error('This save has no Online/RVData credential block.');
  return replaceStrings(payload, [
    { value: login, text: credentials.login },
    { value: password, text: credentials.password },
  ]);
}

/**
 * Copy the online credentials from one save payload into another without
 * exposing them to the caller. The source save's settings, progress and
 * profile name are ignored.
 */
export function copyOnlineCredentials(payload: Uint8Array, sourcePayload: Uint8Array): Uint8Array {
  const sourceRv = rvData(sourcePayload);
  const sourceLogin = sourceRv ? value(sourceRv, keyOf('RVLogin')) : undefined;
  const sourcePassword = sourceRv ? value(sourceRv, keyOf('RVPassword')) : undefined;
  if (!sourceLogin || !sourcePassword || sourceLogin.kind !== 'string' || sourcePassword.kind !== 'string') {
    throw new Error('The uploaded save has no online credentials to copy.');
  }
  const login = String(sourceLogin.value);
  const password = String(sourcePassword.value);
  if (!login.length) throw new Error('The uploaded save has no online login to copy.');
  if (login.length > MAX_CREDENTIAL_LENGTH || password.length > MAX_CREDENTIAL_LENGTH) {
    throw new Error(`Online credentials can be at most ${MAX_CREDENTIAL_LENGTH} characters.`);
  }
  const targetRv = rvData(payload);
  const targetLogin = targetRv ? value(targetRv, keyOf('RVLogin')) : undefined;
  const targetPassword = targetRv ? value(targetRv, keyOf('RVPassword')) : undefined;
  if (!targetLogin || !targetPassword) throw new Error('This save has no Online/RVData credential block.');
  return replaceStrings(payload, [
    { value: targetLogin, text: login },
    { value: targetPassword, text: password },
  ]);
}

/**
 * Set Online/RaceForm (and optionally RaceFormGuide) in place. The field is an
 * int; no values are validated here because the game's valid range is not known
 * yet (all samples carry 99 and guide 1).
 */
export function setOnlineRaceForm(payload: Uint8Array, raceForm: number, raceFormGuide?: number): Uint8Array {
  if (!Number.isInteger(raceForm) || raceForm < 0 || raceForm > 0x7fffffff) {
    throw new Error('Race form must be a non-negative 32-bit integer.');
  }
  if (raceFormGuide !== undefined && (!Number.isInteger(raceFormGuide) || raceFormGuide < 0 || raceFormGuide > 0x7fffffff)) {
    throw new Error('Race form guide must be a non-negative 32-bit integer.');
  }
  const root = parseContainer(payload).root;
  const online = child(root, keyOf('Online'));
  if (!online) throw new Error('This save has no Online block.');
  const form = value(online, keyOf('RaceForm'));
  const guide = raceFormGuide === undefined ? undefined : value(online, keyOf('RaceFormGuide'));
  if (!form || (!guide && raceFormGuide !== undefined)) throw new Error('This save has no RaceForm fields.');
  const out = payload.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(form.offset + 4, raceForm >>> 0, true);
  if (guide) view.setUint32(guide.offset + 4, (raceFormGuide as number) >>> 0, true);
  return out;
}
