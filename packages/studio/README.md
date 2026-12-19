# Studio

Studio is a local web app that shows an editorial calendar of your posts. It
always runs on your own machine. It shows the current month with the posts of
one project folder placed on their publication day; the publishing queue,
Instagram and the other date sources come next.

Studio runs on its own: it does not need ReelForge or any other package of
this repository.

## Install

You need Node.js 22.12 or later.

```sh
cd packages/studio
npm install
```

## Run

```sh
npm start
```

This builds the web app and starts the Studio server. Open
http://127.0.0.1:4321 to see the calendar. Stop it with `Ctrl+C`.

To use another address, set `HOST` and `PORT`:

```sh
PORT=8080 npm start
```

## Point Studio at a project

Studio reads a project's content folder, laid out as in the ReelForge
post-structure contract: one folder per post under `drafts/`, `approved/` or
`published/`. Set `STUDIO_CONTENT` to that folder (absolute, or relative to
where you run `npm`):

```sh
STUDIO_CONTENT=/path/to/my-page/content npm start
```

If the project renames its state folders (`[states]` of `reelforge.toml`),
set the new names too:

| Variable | Default |
| --- | --- |
| `STUDIO_CONTENT` | none: without it the calendar is empty |
| `STUDIO_STATE_DRAFTS` | `drafts` |
| `STUDIO_STATE_APPROVED` | `approved` |
| `STUDIO_STATE_PUBLISHED` | `published` |

Studio stops at startup if the content folder does not exist.

To try it on the example content of the pinned contract:

```sh
STUDIO_CONTENT=test/contract/example/content npm start
```

### Which posts appear, and on which day

- The date comes only from `publication.json`, which `reelforge record`
  writes in the published state. A post without it is not shown, even if its
  folder name starts with a date.
- `handoff.json` and `delivery.json` are never read as a date source.
- A `publication.json` that breaks the contract is skipped with a warning in
  the server log.
- A post published in several formats shows once per format. Each entry
  shows the post name (`name` of `copy.json`, else the folder name), its
  format and its state.

## Scheduled folders named by date

Some projects keep their scheduled posts outside the contract, in folders of
subfolders named `YYYY-MM-DD-<id>` (for example `out/reels/scheduled/`).
Studio can show them too: set `STUDIO_DATED_FOLDERS` to a comma-separated
list of `<format>=<folder>`, where format is `reel`, `carousel` or `image`
and each folder is absolute or relative to where you run `npm`:

```sh
STUDIO_DATED_FOLDERS=reel=out/reels/scheduled,carousel=out/carousels/scheduled npm start
```

| Variable | Default |
| --- | --- |
| `STUDIO_DATED_FOLDERS` | none: no scheduled folders are read |

- Each subfolder `YYYY-MM-DD-<id>` appears on that date as a `planned` post
  of the folder's format, named `<id>`. Files and hidden folders are ignored.
- A subfolder whose name does not start with a valid date (`2026-13-40-x`,
  `2026-1-5-x`, `notes`) is not placed on any day: it is listed in
  `problems` of `GET /api/calendar`, with the reason. So is a configured
  folder that does not exist.
- Studio stops at startup if an entry has no known format.
- These posts sit beside the project's posts; Studio does not yet pick one
  date when a post appears in several sources.

## Signals

The calendar flags two planning signals on whatever posts it shows, from any
source. They are indicators, not errors.

- **Empty days**: each day from today to the last scheduled day that holds
  fewer posts than the target is highlighted, with "No post" or the count
  ("1 of 2 posts"). Days before today are never flagged, and nothing is
  flagged when no post falls on or after today.
- **Weekly reel quota**: under each week of the grid (Monday to Sunday),
  "Reels this week: 1 / 2" shows the reels of that week against the quota.
  A week below the quota is tinted, nothing more.

Repeated formats are not flagged.

| Variable | Default |
| --- | --- |
| `STUDIO_POSTS_PER_DAY` | `1`: the target of posts per day, 1 or more |
| `STUDIO_REEL_QUOTA` | `2`: the soft target of reels per week, 0 or more |

```sh
STUDIO_POSTS_PER_DAY=2 STUDIO_REEL_QUOTA=3 npm start
```

Studio stops at startup if either value is not a whole number in range.

## Point Studio at the publishing queue

Studio can also show the posts waiting in a publishing queue, for one
account. Set `STUDIO_QUEUE` to a folder (absolute, or relative to where you
run `npm`) that holds a copy of the queue's files:

- `manifest.json`, required: the queued items;
- `published.json`, optional: the publication outcomes.

```sh
STUDIO_QUEUE=/path/to/my-page/queue npm start
```

| Variable | Default |
| --- | --- |
| `STUDIO_QUEUE` | none: without it the queue is not read |

The manifest is `{ "version": 1, "items": [...] }`. Each item has `id`,
`kind` (`reel` or `post`), `at`, `name`, `cf`, `caption` and `files`:

- The day and time come from `at` only, an ISO 8601 moment with its offset
  (`2026-12-21T12:30:00+01:00`), read in that offset. The `id` and `name`
  keep the day the item was queued with, so Studio never reads a date from
  them.
- A `reel` shows as a reel; a `post` shows as a carousel with 2 or more
  files and as an image with one.
- `cf` is the post folder; it is empty on the calendar when the item has
  none (`null`).
- An item that breaks these rules is skipped with a warning in the server
  log.

`published.json` maps an item id to its outcome,
`{ "<id>": { "media": "<media id>", "permalink": "<url>" } }` (`permalink`
optional). An item listed there shows as `published`, with its media id
and permalink; the others show as `queued`. A `published.json` that is not
a JSON object is ignored with a warning.

Studio stops at startup if the queue folder or its `manifest.json` is
missing, or if the manifest has a version other than `1`.

## The contract

The post structure is owned by ReelForge, in its `contract/` folder. Studio
never imports ReelForge: it reads files only. The tests use a copy of the
contract pinned in `test/contract/`; `test/contract-source.json` records the
repository and the ref it was copied from.

To refresh the copy, or to pin another version, change `ref` in
`test/contract-source.json` and run, with a ReelForge checkout that has that
ref:

```sh
npm run contract:refresh -- /path/to/instagram-reel-forge
# or
REELFORGE_DIR=/path/to/instagram-reel-forge npm run contract:refresh
```

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Build the web app and start the server. |
| `npm run build` | Build the web app into `dist/`. |
| `npm run serve` | Start the server on an existing build. |
| `npm test` | Run the tests once. |
| `npm run typecheck` | Check the types. |
| `npm run contract:refresh` | Copy the pinned contract from a ReelForge checkout. |

## How it works

- `server/` is a small Node HTTP server. It serves the built web app and
  `GET /api/calendar`, which returns the calendar data as JSON:
  `{ "posts": [{ "id", "cf", "name", "kind", "date", "time"?, "state", "published"? }], "problems": [{ "source", "path", "message" }], "signals" }`.
  `server/signals/` computes the signals on the posts of any calendar source.
  `server/project.ts` reads the project folder, `server/publication.ts`
  checks `publication.json` against the contract, `server/config.ts` reads
  the environment, `server/sources/datedFolders.ts` reads the scheduled
  folders named by date, `server/sources/queue.ts` reads the publishing
  queue.
- `src/` is the Vue 3 web app, built with Vite. It asks the server for the
  calendar and shows the current month, with each post in its day.
- `shared/` holds the types both sides use for the calendar data.
