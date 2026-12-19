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

## Themes and the same-theme signal

Studio can read each post's themes from an ideas file, a Markdown note (an
Obsidian note works as is), and flag two posts that share a theme fewer than
N days apart. The flag shows on both posts in the calendar. A post without a
theme raises no flag, and the formats of one post are never paired.

| Variable | Default |
| --- | --- |
| `STUDIO_IDEAS` | none: without it posts have no themes and nothing is flagged |
| `STUDIO_SAME_THEME_DAYS` | `3` (a positive whole number of days) |

```sh
STUDIO_CONTENT=/path/to/my-page/content STUDIO_IDEAS=/path/to/vault/Ideas.md npm start
```

`STUDIO_IDEAS` is absolute or relative to where you run `npm`. Studio stops
at startup if the file does not exist; if it later cannot be read, the
calendar is served without themes and a warning goes to the server log. The
file is read again on every calendar load, so edits show on refresh.

### The ideas file format

- Every heading of level 2 or deeper (`##`, `###`, ...) is a theme: its text
  is the theme name.
- A list item (`-`, `*`, `+` or `1.`) under a heading that links a post with
  a wikilink, `[[<post folder>]]` or `[[<post folder>|label]]`, gives that
  post the theme. The rest of the line is free text.
- A post listed under several headings has all their themes.
- The `#` title, prose, list items without a link and links before the first
  theme heading are ignored, so the note can hold ideas not made yet.
- The link names the post folder (`2026-12-20-seed-round`). For a dated
  folder `YYYY-MM-DD-<id>`, the bare `<id>` (`seed-round`) works too.

```markdown
# Ideas

## Glossary
- [[seed-round]] three words of startup slang
- burn rate, runway: not made yet

## Funding
- [[seed-round]]
- [[2026-12-22-runway|How long the money lasts]]
```

Here `seed-round` has the themes Glossary and Funding, and `runway` has
Funding. Published on 2026-12-20 and 2026-12-22, they are two days apart and
share Funding, so both are flagged.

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
  `{ "posts": [{ "id", "cf", "name", "kind", "date", "state", "themes"? }], "sameTheme"?: [{ "theme", "posts": [id, id], "days" }] }`.
  `server/project.ts` reads the project folder, `server/publication.ts`
  checks `publication.json` against the contract, `server/config.ts` reads
  the environment, `server/ideas.ts` parses the ideas file and
  `server/signals/sameTheme.ts` adds themes and the same-theme pairs to any
  calendar source.
- `src/` is the Vue 3 web app, built with Vite. It asks the server for the
  calendar and shows the current month, with each post in its day.
- `shared/` holds the types both sides use for the calendar data.
