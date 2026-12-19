# Studio

Studio is a local web app that shows an editorial calendar of your posts. It
always runs on your own machine. This first version shows an empty calendar
for the current month; reading posts from your project folders, the
publishing queue and Instagram comes next.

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

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Build the web app and start the server. |
| `npm run build` | Build the web app into `dist/`. |
| `npm run serve` | Start the server on an existing build. |
| `npm test` | Run the tests once. |
| `npm run typecheck` | Check the types. |

## How it works

- `server/` is a small Node HTTP server. It serves the built web app and
  `GET /api/calendar`, which returns the calendar data as JSON
  (`{ "posts": [] }` for now).
- `src/` is the Vue 3 web app, built with Vite. It asks the server for the
  calendar and shows the current month.
- `shared/` holds the types both sides use for the calendar data.
