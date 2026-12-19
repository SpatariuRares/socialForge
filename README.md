# Social Forge

A monorepo of independent tools for running a social media page. Each tool
lives in `packages/<tool>/` with its own `package.json`, dependencies, tests
and version, and can be installed and run on its own.

| Package | What it does |
| --- | --- |
| [`packages/studio`](packages/studio) | Local editorial calendar with optional [scheduling](packages/studio/README.md#schedule-a-post) and publication records. |
| [`packages/publisher`](packages/publisher) | Publisher: a Cloudflare Worker that publishes the queued posts on a 15-minute cron. |

## Run Studio

You need Node.js 22.12 or later.

```sh
cd packages/studio
npm install
npm start
```

Then open http://127.0.0.1:4321. Studio does not need ReelForge or any other
package of this repository. See [Studio setup](packages/studio/README.md)
for details. A local queue stays on this machine. For Instagram delivery,
configure [R2 in Studio](packages/studio/README.md#schedule-on-r2) and
[deploy the publisher](packages/publisher/README.md#deploy) separately.
