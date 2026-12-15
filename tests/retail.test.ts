import { describe, expect, it } from 'vitest';
import { decode, encode } from '../src/retail';
import { detect, filenameForProfile, profileFromFilename } from '../src/detect';
import { actionsFor, convert } from '../src/convert';
import { inspect, summarize } from '../src/inspect';
import { fresh, played, toReloaded, unlocked } from './synthetic';

describe('retail save', () => {
  const raw = () => played().build();
  it('round-trips byte-exactly', () => {
    expect(encode(decode(raw()))).toEqual(raw());
  });
  it('is detected as retail', () => expect(detect(raw())).toBe('retail'));
  it('rejects corrupted data', () => {
    const r = raw(); r[10] ^= 0xff; r[r.length - 1] ^= 1;
    expect(() => detect(r)).toThrow();
  });
});

describe('filenames', () => {
  it('maps profile <-> filename', () => {
    expect(filenameForProfile('WentTheFox')).toBe('_57656e74546865466f78.sav');
    expect(profileFromFilename('_57656e74546865466f78.sav')).toBe('WentTheFox');
    expect(profileFromFilename('x.sav')).toBeNull();
  });
});

describe('policy', () => {
  it('never offers reloaded as a target', () => {
    for (const v of ['retail', 'revised', 'reloaded'] as const) expect(actionsFor(v)).not.toContain('reloaded');
  });
  it('reloaded module is decode-only', async () => {
    const mod = await import('../src/reloaded');
    expect(Object.keys(mod).sort()).toEqual(['decode', 'looksReloaded']);
  });
  it('convert refuses every reloaded target', () => {
    expect(() => convert(played().build(), 'reloaded')).toThrow();
  });
});

describe('inspect', () => {
  it('reports contents and does not touch the input', () => {
    const raw = played().build();
    const copy = raw.slice();
    const i = inspect(raw);
    expect(i.magic).toBe('0xcdab0df0');
    expect(i.size).toBe(raw.length);
    expect(i.strings.some((s) => s.text.includes('Controller Config'))).toBe(true);
    expect(summarize(i)).toContain('Variant: retail');
    expect(raw).toEqual(copy);
  });
});

describe('retail <-> revised', () => {
  const retailRaw = () => played().build('retail');
  const revisedRaw = () => played('revised').build();
  it('detects the Revised save', () => expect(detect(revisedRaw())).toBe('revised'));
  it('revised -> retail -> revised is byte-exact', () => {
    expect(convert(convert(revisedRaw(), 'retail'), 'revised')).toEqual(revisedRaw());
  });
  it('retail -> revised -> retail is byte-exact', () => {
    expect(convert(convert(retailRaw(), 'revised'), 'retail')).toEqual(retailRaw());
  });
  it('converted output is detected as the target variant', () => {
    expect(detect(convert(retailRaw(), 'revised'))).toBe('revised');
    expect(detect(convert(revisedRaw(), 'retail'))).toBe('retail');
  });
  it('a retail and a revised build of the same data hold the same payload', () => {
    expect(convert(retailRaw(), 'revised')).toEqual(revisedRaw());
  });
  it('refuses a conversion to the same variant', () => {
    expect(() => convert(revisedRaw(), 'revised')).toThrow();
  });
});

describe('reloaded saves and other profiles', () => {
  it('detects a Reloaded save and repairs it to retail', async () => {
    const payload = played().payload();
    const raw = toReloaded(payload);
    expect(detect(raw)).toBe('reloaded');
    expect(actionsFor('reloaded')).toEqual(['retail']);
    const fixed = convert(raw, 'retail');
    expect(detect(fixed)).toBe('retail');
    expect(fixed.length).toBe(raw.length);
    expect(convert(fixed, 'revised')).toEqual(payload);
    const { decode: decodeReloaded } = await import('../src/reloaded');
    expect(decodeReloaded(raw).payload).toEqual(payload);
  });
  it('rejects a file that is none of the variants', () => {
    expect(() => detect(new Uint8Array(200).fill(7))).toThrow();
  });
  it('retail saves of every shape are detected as retail and round-trip', () => {
    for (const b of [fresh(), played(), unlocked()]) {
      const raw = b.build();
      expect(detect(raw)).toBe('retail');
      expect(convert(convert(raw, 'revised'), 'retail')).toEqual(raw);
    }
  });
});
