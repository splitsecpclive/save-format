import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { detect } from '../src/detect';
import { readProfileName, renameProfile } from '../src/profile';
import { convert } from '../src/convert';

const sample = new URL('../research/samples/retail_WentTheFox.sav', import.meta.url);
describe.skipIf(!existsSync(sample))('rename profile', () => {
  const raw = () => new Uint8Array(readFileSync(sample));
  const name = () => readProfileName(raw());
  it('reads a plausible name', () => expect(name()).toMatch(/^[!-~]{1,32}$/));
  it('renaming to the same name is byte-exact', () => {
    expect(renameProfile(raw(), name())).toEqual(raw());
  });
  it('round-trips through a different length and keeps the variant', () => {
    const r = renameProfile(raw(), 'Other');
    expect(detect(r)).toBe('retail');
    expect(readProfileName(r)).toBe('Other');
    expect(r.length).toBe(raw().length - name().length + 'Other'.length);
    expect(renameProfile(r, name())).toEqual(raw());
  });
  it('works on Revised-format data too', () => {
    const rev = convert(raw(), 'revised');
    const r = renameProfile(rev, 'AMXTest');
    expect(detect(r)).toBe('revised');
    expect(readProfileName(r)).toBe('AMXTest');
  });
  it('rejects bad names', () => {
    expect(() => renameProfile(raw(), '')).toThrow();
    expect(() => renameProfile(raw(), 'a b')).toThrow();
    expect(() => renameProfile(raw(), 'x'.repeat(33))).toThrow();
  });
});
