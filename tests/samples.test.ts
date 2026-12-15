/**
 * The same identity checks as the synthetic tests, on real saves. These are personal files, so
 * they never ship with the repository: point SAVE_SAMPLES at a folder of .sav files to run them
 * (`SAVE_SAMPLES=~/saves pnpm test tests/samples.test.ts`). Without it this file is skipped on
 * purpose; CI uses the synthetic profiles in tests/synthetic.ts instead.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SaveBuilder } from '../src/builder';
import { parseSave } from '../src/model';
import { decodeSave } from '../src/payload';
import { readTree, writeTree } from '../src/tree';

const dir = process.env.SAVE_SAMPLES;
const files = dir && existsSync(dir) && statSync(dir).isDirectory()
  ? readdirSync(dir).filter((f) => f.endsWith('.sav')).map((f) => join(dir, f))
  : [];

describe.skipIf(!dir)('real saves (SAVE_SAMPLES)', () => {
  it('finds some saves', () => expect(files.length).toBeGreaterThan(0));

  for (const f of files) {
    describe(f.split('/').pop()!, () => {
      const payload = decodeSave(new Uint8Array(readFileSync(f))).payload;
      const same = (a: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(payload)) === 0;

      it('reads and writes back byte for byte', () => expect(same(writeTree(readTree(payload)))).toBe(true));

      it('writes every packed block back unchanged', () => {
        const b = SaveBuilder.fromPayload(payload);
        const p = parseSave(payload);
        expect(same(b.clone().setRecords(b.records()).payload())).toBe(true);
        expect(same(b.clone().setDecals(b.decals()).payload())).toBe(true);
        expect(same(b.clone().takedowns(null, p.stats.takedownTable).payload())).toBe(true);
        expect(same(b.clone().championship({ table: p.season.championship.table.map((r) => r.episodes) }).payload())).toBe(true);
        const c = b.clone();
        for (const cfg of p.controls.configs) c.setBindings(cfg.index, cfg.bindings);
        expect(same(c.payload())).toBe(true);
      });

      it('rewrites every field it lists with its own value', () => {
        const b = SaveBuilder.fromPayload(payload);
        for (const field of b.fields()) {
          if (field.path.includes('#')) continue;
          b.set(field.path, field.value);
        }
        expect(same(b.payload())).toBe(true);
      });
    });
  }
});
