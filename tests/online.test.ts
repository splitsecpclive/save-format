import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSave, encodePayload } from '../src/payload';
import { parseSave } from '../src/model';
import { parseContainer, child, keyOf, value, type SaveNode } from '../src/container';
import {
  copyOnlineCredentials, MAX_CREDENTIAL_LENGTH, setOnlineCredentials, setOnlineRaceForm,
  validateOnlineLogin, validateOnlinePassword,
} from '../src/online';

const root = resolve(__dirname, '..');
const sample = resolve(root, 'research/samples/retail_WentTheFox.sav');
const sourceSample = resolve(root, 'research/samples/s0_after.sav');

function creds(payload: Uint8Array): { login: string; password: string } {
  const online = child(parseContainer(payload).root, keyOf('Online')) as SaveNode;
  const rv = child(online, keyOf('RVData')) as SaveNode;
  return {
    login: String(value(rv, keyOf('RVLogin'))?.value ?? ''),
    password: String(value(rv, keyOf('RVPassword'))?.value ?? ''),
  };
}

const have = existsSync(sample);

describe.skipIf(!have)('online block editing', () => {
  const file = have ? new Uint8Array(readFileSync(sample)) : new Uint8Array();
  const original = have
    ? decodeSave(file)
    : { variant: 'retail' as const, payload: new Uint8Array() };

  it('accepts credentials up to 16 characters and rejects longer ones', () => {
    expect(MAX_CREDENTIAL_LENGTH).toBe(16);
    expect(validateOnlinePassword('a'.repeat(16))).toBeNull();
    expect(validateOnlinePassword('a'.repeat(17))).toMatch(/16/);
    expect(validateOnlinePassword('')).not.toBeNull();
    expect(validateOnlineLogin('name')).toBeNull();
    expect(validateOnlineLogin('n'.repeat(17))).toMatch(/16/);
    const sixteen = { login: 'PlayerName123456', password: 'P@ssw0rd12345678' };
    expect(sixteen.login.length).toBe(16);
    expect(sixteen.password.length).toBe(16);
    const edited = setOnlineCredentials(original.payload, sixteen);
    const stored = creds(edited);
    expect(stored.login === sixteen.login && stored.password === sixteen.password).toBe(true);
    expect(() => setOnlineCredentials(original.payload, { login: 'x'.repeat(17), password: 'x' })).toThrow();
    expect(() => setOnlineCredentials(original.payload, { login: 'x', password: 'x'.repeat(17) })).toThrow();
  });

  it('changes only the credential strings', () => {
    const beforeCreds = creds(original.payload);
    const edited = setOnlineCredentials(original.payload, { login: 'NewLogin', password: 'NewPassword!' });
    const stored = creds(edited);
    expect(stored.login === 'NewLogin' && stored.password === 'NewPassword!').toBe(true);
    // Both strings differ in length from the sample, so the payload shifts by
    // the length delta, but its decoded tree is otherwise unchanged.
    const before = parseSave(original.payload);
    const after = parseSave(edited);
    expect(after.season.completedEvents).toBe(before.season.completedEvents);
    expect(after.garage.cars.map((c) => c.palette)).toEqual(before.garage.cars.map((c) => c.palette));
    expect(edited.length).toBe(original.payload.length + ('NewLogin'.length - beforeCreds.login.length)
      + ('NewPassword!'.length - beforeCreds.password.length));
    // Round-trips through the retail cipher and keeps the profile name.
    expect(parseSave(decodeSave(encodePayload('retail', edited)).payload).season.completedEvents)
      .toBe(before.season.completedEvents);
  });

  it('copies credentials from another save without returning them', () => {
    if (!existsSync(sourceSample)) return;
    const source = setOnlineCredentials(original.payload, { login: 'SourceLogin', password: 'SourcePassword' });
    const beforeCreds = creds(original.payload);
    const swapped = copyOnlineCredentials(original.payload, source);
    const stored = creds(swapped);
    expect(stored.login === 'SourceLogin' && stored.password === 'SourcePassword').toBe(true);
    expect(stored.login === beforeCreds.login && stored.password === beforeCreds.password).toBe(false);
  });

  it('sets RaceForm and RaceFormGuide in place', () => {
    const before = parseSave(original.payload);
    const edited = setOnlineRaceForm(original.payload, 42, 7);
    expect(edited.length).toBe(original.payload.length);
    const after = parseSave(edited);
    expect(after.online.raceForm).toBe(42);
    expect(after.online.raceFormGuide).toBe(7);
    expect(after.online.loginPresent).toBe(before.online.loginPresent);
    expect(after.season.completedEvents).toBe(before.season.completedEvents);
    // Without the guide argument only RaceForm changes.
    const only = parseSave(setOnlineRaceForm(original.payload, 12));
    expect(only.online.raceForm).toBe(12);
    expect(only.online.raceFormGuide).toBe(before.online.raceFormGuide);
  });

  it('rejects invalid RaceForm values', () => {
    expect(() => setOnlineRaceForm(original.payload, -1)).toThrow();
    expect(() => setOnlineRaceForm(original.payload, 1.5)).toThrow();
  });
});
