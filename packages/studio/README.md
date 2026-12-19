# Studio

Studio is a local web app that shows an editorial calendar of your posts. It
always runs on your own machine. It shows the current month with the posts of
one project folder placed on their publication day, and the media published
on Instagram; the publishing queue and the other date sources come next.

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

## Instagram published media

With an Instagram token Studio also reads the media already published on the
account, from the user media endpoint of the Instagram API with Instagram
Login (`GET https://graph.instagram.com/v27.0/me/media`, every page). The API
has no endpoint for scheduled media, and stories are not listed.

| Variable | Default |
| --- | --- |
| `STUDIO_INSTAGRAM_TOKEN` | none: without it the Instagram source is skipped and the calendar works as before |
| `STUDIO_TIMEZONE` | the system time zone: the IANA zone (e.g. `Europe/Rome`) that gives a media its day |

```sh
STUDIO_CONTENT=/path/to/my-page/content STUDIO_INSTAGRAM_TOKEN=... npm start
```

Each media is matched to a known post, strongest first:

1. the shortcode of its permalink equals the one of `url` in the post's
   `publication.json` (`/p/` or `/reel/` in the path does not matter);
2. otherwise, its day and format equal those of a recorded post (one with
   `publication.json`) that no media matched yet: this finds the second
   format of a post published as both a carousel and a reel, which has one
   `publication.json` and one `url`. The earliest media of the day wins.
   Planned posts are never matched by day alone.

A matched post gets the media id (`media`). A media that matches no known
post is **off-plan**: it occupies its day with its format and shows an
"off-plan" mark. The format comes from `media_product_type` (`REELS` is a
reel) and `media_type` (`CAROUSEL_ALBUM`, `IMAGE`; a feed `VIDEO` counts as a
reel); stories and ads are left out. If the API fails, the calendar is served
without Instagram and the server log says why (never the token).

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
  `{ "posts": [{ "id", "cf", "name", "kind", "date", "state", "permalink"?, "media"?, "offPlan"? }], "problems": [{ "source", "path", "message" }], "signals" }`.
  `server/signals/` computes the signals on the posts of any calendar source.
  `server/project.ts` reads the project folder, `server/publication.ts`
  checks `publication.json` against the contract, `server/config.ts` reads
  the environment, `server/sources/datedFolders.ts` reads the scheduled
  folders named by date, `server/sources/instagram.ts` reads and matches
  the Instagram media.
- `src/` is the Vue 3 web app, built with Vite. It asks the server for the
  calendar and shows the current month, with each post in its day.
- `shared/` holds the types both sides use for the calendar data.
