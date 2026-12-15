# @splitsecpclive/save-format

Read, edit, rename and convert Split/Second save files (Steam retail, Revised
and Reloaded). Pure TypeScript with no Node or DOM dependencies, so it runs in
the browser, a Web Worker, Node or a bundler.

Extracted from and used by the [Split/Second Save Converter](https://save-converter.went.tf/).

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

// Rename the profile and get the matching `_<hex>.sav` filename.
const renamed = renameProfile(outBytes, 'NewProfile');
const filename = filenameForProfile('NewProfile');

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

## API

| Export | Purpose |
|---|---|
| `detect`, `decodeSave`, `encodePayload`, `outputVariant` | Variant detection and payload encode/decode |
| `parseContainer`, `parseSave`, `inspect`, `summarize` | Tolerant container and typed model (including the championship table, takedown table and track records) |
| `hashKey` | The key the game stores for a member name, for names the generated table lacks |
| `applyUnlocks` | Complete story / unlock cars and DLC flags in place |
| `renameProfile`, `readProfileName`, `validateProfileName`, `filenameForProfile`, `profileFromFilename` | Profile name and filename helpers |
| `setOnlineCredentials`, `copyOnlineCredentials`, `validateOnlineLogin`, `validateOnlinePassword` | Online account credentials (up to 16 characters) |
| `setOnlineRaceForm` | Set `Online/RaceForm` (and optional `RaceFormGuide`) in place |
| `convert`, `actionsFor`, `TRANSITIONS` | retail ⇄ Revised and Reloaded → retail |

The field layout and evidence are documented in the save-converter repository's
`docs/save-fields.md` and `docs/save-format.md`.

`tests/fixtures/fresh.sav` is a real, never-played retail profile written by the game.
`tests/fresh.test.ts` asserts what it contains (defaults, the layouts of the championship table,
takedown table and track records, the controller maps), so the tests double as a record of what
the game writes for a new profile and are the first place to check a claim.

## Development

```sh
pnpm install
pnpm test        # tests/fixtures/fresh.sav is committed and always runs; larger samples in
                 # research/samples/ are gitignored and their tests skip if absent
pnpm typecheck
pnpm build
```

Releases are automated with conventional commits via release-please; merging a
release PR publishes the package to npm.
