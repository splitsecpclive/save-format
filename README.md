# @splitsecpclive/save-format

[![npm version](https://img.shields.io/npm/v/@splitsecpclive/save-format)](https://www.npmjs.com/package/@splitsecpclive/save-format)

Read, edit, rename and convert Split/Second save files (Steam retail, Revised
and Reloaded). Pure TypeScript with no Node or DOM dependencies, so it runs in
the browser, a Web Worker, Node or a bundler.

Extracted from and used by the [Split/Second Save Converter](https://save.splitsecpc.live/).

## Install

```sh
pnpm add @splitsecpclive/save-format
```

## Usage

```ts
import {
  decodeSave, parseSave, applyUnlocks, encodePayload, renameProfile,
  filenameForProfile, convert, setOnlineCredentials, copyOnlineCredentials,
} from '@splitsecpclive/save-format';

// Decode any supported save to its plain payload.
const { variant, payload } = decodeSave(fileBytes);
const save = parseSave(payload);

// Edit progress in place (same length), then re-encode.
const unlocked = applyUnlocks(payload, { story: true, quickPlay: false, extras: true });
const outBytes = encodePayload(variant, unlocked.payload);

// The profile name is the file name (`_<hex of the name>.sav`); the game takes it from there.
const filename = filenameForProfile('NewProfile');
// The save also stores an online login. `renameProfile` rewrites that stored field only; it
// may differ from the file name (checked in the game: it listed the file name as the profile).
const relabelled = renameProfile(outBytes, 'NewLogin');

// Convert between retail and Revised (Reloaded is decode-only and can be
// repaired to retail; writing Reloaded is never offered).
const revised = convert(fileBytes, 'revised');

// Online block helpers. Passwords and account names are limited to the game's
// 16-character field. Credentials are never returned by copyOnlineCredentials.
const withCreds = setOnlineCredentials(payload, { login: 'Player', password: 'a-16-char-passw' });
const swapped = copyOnlineCredentials(payload, myOwnSavePayload);
```

`payload` values are the decrypted container. `encodePayload` writes retail
(XOR cipher) or Revised (plain) saves; a Reloaded payload edited in place is
written back as retail because Reloaded is decode-only by policy.

## Building a save from data

`SaveBuilder` writes a whole save without an existing file. It starts from a brand-new profile
exactly as the Steam game first writes it (`SaveBuilder.fresh()`; the online login is "Player")
or from a save you give it (`fromFile`, `fromPayload`), and every field the parser reads can be set.
A new profile stores no key bindings: the game writes them once the Controls screen has been
opened, which `defaultControls()` reproduces.

```ts
import { SaveBuilder, filenameForProfile } from '@splitsecpclive/save-format';

const b = SaveBuilder.fresh('revised')          // 'retail' | 'revised'; Reloaded is never written
  .onlineLogin('Player')
  .defaultControls()                            // the game's default key layout (optional)
  .event(0, 0, { position: 0, score: 0, time: 91.5, shownUnlockedAnim: true })
  .episode(0, { playOrder: 0, playedComingUpMovie: true })
  .lastPositions([0, 2, 1])
  .championship({ leaderboard: [{ playerIndex: 0, points: 8 }], table: [[0, null /* ... */]] })
  .stat('Total', 'Crashes', 1_000_000_042)      // totals and bests store value + 1e9
  .setRecords([{ slot: 0, id: 0x5a17c0de, best: 99_989_300 }])
  .setDecals([1, 47])
  .favouriteVehicle(1, 'Musclecar_01')
  .set('Settings/Settings/Difficulty', 2)       // any field, by path
  .unlock({ story: true, quickPlay: true, extras: true });

const file = b.build();                         // the bytes for the game
const name = filenameForProfile('Player');      // the file name is the profile name
```

- Fields are addressed by path (`SeasonMode/Episode3/Event2/Position`); `fields()` lists every
  path with its type and value. A repeated member is `Name@1`, an unnamed one `#<key in hex>`.
  A path that does not exist, or a value of the wrong type or range, throws.
- Typed helpers cover the blocks the game packs into raw bytes: control bindings (`bindings`,
  `setBindings`), the decal flags (`decals`, `setDecals`), the track records (`records`,
  `setRecords`), the championship table (`championship`) and the takedown counters (`takedowns`).
  Decals 47 and 48 are not honoured: no real save has them set, and the game cleared 47 when it
  rewrote a built save.
  Each writes exactly the bytes the game writes, and each leaves the file unchanged when given the
  data it read (the tests check this on every sample).
- Everything not set keeps the new profile's value. What stays as the game wrote it
  and is not understood: the unnamed members (their meaning is unknown), the 45,180-byte control
  block beyond the first two binding sets (the game leaves uninitialised memory there, so it is
  not reproducible; `ControllersMap` holds such a value until the Controls screen is opened), the takedown
  counters until `takedowns` is given a table, the stat blocks, the quick-play reminders, the
  online block's `RaceForm` values, the garage palettes and the DLC flags.
- The profile name is not in the payload. `onlineLogin` is the online account name, which the file
  stores separately.

## API

| Export | Purpose |
|---|---|
| `detect`, `decodeSave`, `encodePayload`, `outputVariant` | Variant detection and payload encode/decode |
| `parseContainer`, `parseSave`, `inspect`, `summarize` | Tolerant container and typed model (including the championship table, takedown table and track records) |
| `hashKey` | The key the game stores for a member name, for names the generated table lacks |
| `SaveBuilder`, `buildSave` | Build or edit a whole save: any field by path, plus helpers for the packed blocks |
| `applyUnlocks` | Complete story / unlock cars and DLC flags in place |
| `filenameForProfile`, `profileFromFilename` | The profile name is the file name |
| `renameProfile`, `readProfileName`, `validateProfileName` | The online login stored in the file (the game does not use it as the profile name) |
| `setOnlineCredentials`, `copyOnlineCredentials`, `validateOnlineLogin`, `validateOnlinePassword` | Online account credentials (up to 16 characters) |
| `setOnlineRaceForm` | Set `Online/RaceForm` (and optional `RaceFormGuide`) in place |
| `convert`, `actionsFor`, `TRANSITIONS` | retail ⇄ Revised and Reloaded → retail |

The field layout and evidence are documented in the save-converter repository's
`docs/save-fields.md` and `docs/save-format.md`.

The fixtures in `tests/fixtures/` are real retail saves written by the game:

- `new-profile.sav` is a brand-new Steam profile ("CleanTest") as first written, and
  `new-profile-controls.sav` the same profile after the Controls screen was opened and left. The
  builder reproduces both byte for byte (the second with `defaultControls()`), and its template is
  generated from them (`scripts/gen-template.mjs`). They are what a new profile looks like.
- `fresh.sav` is a lightly used profile, not a new one: it has changed volumes, the tutorial
  played, a favourite car and a custom key layout. `tests/fresh.test.ts` asserts what it contains
  (the layouts of the championship table, takedown table and track records, the controller maps).

## Development

```sh
pnpm install
pnpm test        # every test runs on saves built in code (tests/synthetic.ts) and on the
                 # committed fixtures in tests/fixtures; nothing skips
SAVE_SAMPLES=~/saves pnpm test tests/samples.test.ts   # the same identity checks on real saves
pnpm typecheck
pnpm build
node scripts/gen-template.mjs   # regenerate src/template.ts from the new-profile fixtures
```

Releases are automated with conventional commits via release-please; merging a
release PR publishes the package to npm.
