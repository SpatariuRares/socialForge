# Social Forge

A monorepo of independent tools for running a social media page. Each tool
lives in `packages/<tool>/` with its own `package.json`, dependencies, tests
and version, and can be installed and run on its own.

| Package | What it does |
| --- | --- |
| [`packages/studio`](packages/studio) | Studio: a local editorial calendar (read-only in v1). |
| [`packages/publisher`](packages/publisher) | Publisher: a Cloudflare Worker that publishes the queued posts on a 15-minute cron. |

## Run Studio

You need Node.js 22.12 or later.

```sh
cd packages/studio
npm install
npm start
```

Then open http://127.0.0.1:4321. Studio does not need ReelForge or any other
package of this repository. See [packages/studio/README.md](packages/studio/README.md)
for details.
