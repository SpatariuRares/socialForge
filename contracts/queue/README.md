# Queue contract

The files Studio and the publisher share to schedule and publish posts on one
Instagram account. Studio writes the manifest; the publisher reads it and
writes the outcomes, the reel containers, its Instagram token and one report
per round. All of them live in the private bucket, one private bucket per
Instagram account: a publisher serving several profiles reads and writes
the same files at the root of each profile's bucket.

This folder belongs to neither package. Each package's tests read it by
relative path, so neither depends on the other at install time.

## The rules, as code

Four files hold the rules the packages enforce, in plain TypeScript with
no imports outside this folder and no npm dependency. Each package imports
them by relative source path; neither `package.json` names the other.

| File | Rules | Used by |
| --- | --- | --- |
| [`manifest.ts`](manifest.ts) | reading `manifest.json` (`readManifestEntries`, which refuses with a `reason`), the item rules (`itemProblem`, `readItems`), the day and time of `at` | the publisher's round; Studio's calendar, queue stores and scheduling checks |
| [`options.ts`](options.ts) | the publishing options (`optionsProblem`) | both, through `itemProblem`; Studio also when it queues an item |
| [`pacing.ts`](pacing.ts) | spacing (`tooClose`) and quiet hours read in a time zone (`inQuietHours`) | the publisher, to postpone; Studio, to warn about a slot |
| [`token.ts`](token.ts) | reading `token.json` against its whole schema (`readTokenFile`, which refuses with a `reason` that never holds the token) | the analytics collector, which only reads it |

Each reader words its own errors from the `reason`; an item one reader
skips, the other skips too. Studio lists a skipped item in Needs attention
with the reason, never as Queued.

| File | Written by | Read by | Schema |
| --- | --- | --- | --- |
| `manifest.json` | Studio | Studio, publisher | [`schema/manifest.schema.json`](schema/manifest.schema.json) |
| `published.json` | publisher | Studio, publisher | [`schema/published.schema.json`](schema/published.schema.json) |
| `containers.json` | publisher | publisher, Studio (refuses to unschedule or move an item it lists) | [`schema/containers.schema.json`](schema/containers.schema.json) |
| `token.json` | publisher | publisher, Studio and the analytics collector (both read only) | [`schema/token.schema.json`](schema/token.schema.json) |
| `reports/<at>.json` | publisher | Studio, people | [`schema/report.schema.json`](schema/report.schema.json) |

The schemas are JSON Schema 2020-12. Each one describes its fields.

## Versions

Every file has `"version": 1` at its top (the legacy `published.json`, read
but never written, has none). A reader refuses a version it does
not know; it never guesses. A new optional field does not change the version;
a change an existing reader would misread does.

- An unknown manifest version stops the reader: Studio stops at startup, the
  publisher stops the round and writes the reason in the report's `error`.
- An unknown version of an outcome file (`published.json`,
  `containers.json`) is ignored with a warning, and the publisher never
  overwrites it.

## The files

- **`manifest.json`**: `{ "version": 1, "items": [...] }`. Each item has
  `id` (never one the manifest or `published.json` already holds: Studio
  suffixes it, `-2`, `-3`, so a post published once can be queued again), `kind` (`reel`, or `post`: a carousel with 2 to 10 files, a single
  image with one), `at` (an ISO 8601 moment with its offset, the only source
  of the item's day and time), `name`, `cf` (the post folder, or `null`),
  `caption`, `files` (public URLs in publishing order) and `keys` (their
  bucket keys, `<random>/<file>`, to remove them later). An item may also
  carry `options`, its publishing options (example `manifest-options.json`):
  `alt_text` (posts: one entry per file, `null` for none, never sent for a
  video slide), `collaborators` (1 to 3 usernames), `location_id` (the id of
  a Facebook Page with location data), and for reels `thumb_offset` (the
  cover frame in ms), `cover_url` (a cover image, which Meta prefers to the
  frame) and `share_to_feed` (`true` when absent). Items queued before them
  have none and publish as before; a publisher that does not know them
  ignores them. Invalid options make the item invalid.
- **`published.json`**: `{ "version": 1, "items": { "<item id>": { "media", "permalink"? } } }`,
  written right after each publish. Readers also accept the legacy form,
  the same map without a version (`{ "<item id>": { "media", "permalink"? } }`,
  example `published.legacy.json`); the publisher never writes it.
- **`containers.json`**: `{ "version": 1, "items": { "<item id>": { "container", "created" } } }`,
  the reel containers created and not yet published or given up. `created`
  is a UTC instant; a container still in progress 24 hours later fails.
- **`token.json`**: `{ "version": 1, "token", "refreshed_at", "expires_at" }`,
  the Instagram token and when the publisher seeded or refreshed it (UTC);
  `expires_at` is `null` after seeding, until the first refresh tells it.
  It lives here, next to the state it serves, so the analytics collector
  (`packages/analytics/worker`, `../analytics/README.md`) can share it: it
  reads it and never writes or refreshes it; it is a live credential, so it never leaves the private
  bucket and the examples hold invented values. An unreadable `token.json`
  is never overwritten: the publisher warns and uses its secret.
- **`reports/<at>.json`**: one round: `version`, `at`, `published` and
  `already` (`{ id, media, permalink? }`), `postponed` (`{ id, reason }`, the
  reason one of `limit`, `processing`, `spacing`, `quiet-hours`), `failed`
  (`{ id, error, reason? }`: `reason` is `container-kept` for a reel whose
  PUBLISHED container is kept so it is never published twice; readers switch
  on it, never on the text of `error`), and optionally `error` (why the round stopped) and
  `warnings`. A round that did nothing writes no report.

## Examples

`examples/valid/` holds files every reader must accept, `examples/invalid/`
files the schema refuses. An example is named after the file it stands for
(`manifest-unknown-version.json` stands for a `manifest.json`). All data is
invented.

| Invalid example | Why it is refused |
| --- | --- |
| `manifest-unknown-version.json` | version 2 |
| `manifest-no-version.json` | no version |
| `manifest-items-not-a-list.json` | `items` is not a list |
| `manifest-invalid-items.json` | items with no offset in `at`, a date that is not one, an unknown kind, no files, a name that is not a string, an empty id, an entry that is not an object; Studio skips each with a warning and keeps the one valid item |
| `manifest-invalid-options.json` | options that are not an object, 4 collaborators, a collaborator that is not a username, a location that is not an id, alt text on a reel, alt text not one per file, alt text over 1,000 characters, share to feed on a post, a negative cover frame, a cover that is not a URL; both readers skip each with a warning and keep the one valid item |
| `published-unknown-version.json` | version 2 |
| `published-no-media.json` | an outcome without `media` |
| `containers-unknown-version.json` | version 2 |
| `containers-no-created.json` | a container without `created` |
| `token-unknown-version.json` | version 2 |
| `token-no-token.json` | no `token` |
| `report-unknown-version.json` | version 2 |
| `report-unknown-reason.json` | a postponed reason outside the four |
| `report-failed-without-error.json` | a failed item without `error` |
| `report-unknown-failure-reason.json` | a failed reason outside `container-kept` |

When you add or change a file here, add its examples and update the tests of
both packages that read it.
