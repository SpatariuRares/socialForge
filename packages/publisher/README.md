# Publisher

A Cloudflare Worker that publishes the posts queued by Studio on one Instagram
account, even when your computer is off. It has no HTTP route: a cron runs one
**round** every 15 minutes.

Each round:

1. reads `manifest.json` from the private bucket and checks it against the
   [queue contract](../../contracts/queue/README.md). A manifest that is not
   JSON, has no version or an unknown one, or has no item list stops the round
   with an `error` in the report. An invalid item is skipped with a warning.
   No manifest at all means nothing is queued yet;
2. takes the items **due**: `at` at or before the round's instant and no
   outcome in `published.json`, in order of `at`. An unreadable
   `published.json` (not JSON, an unknown version, an outcome without
   `media`) stops the round before publishing, with an `error` in the report
   naming the file, and is never overwritten;
3. hands them to publishing, the `PublishDue` port in `src/round.ts`. In this
   version it publishes nothing; image posts, carousels and reels come next;
4. writes `reports/<instant>.json`, unless the round did nothing: no item
   published, found, postponed or failed, no error and no warning.

The round's instant is the cron's scheduled time, not the wall clock, so a
late round handles what was due at its instant.

## One-time setup

You need a Cloudflare account with R2 enabled. Names below are examples;
choose your own.

1. **Public bucket** for the media files (for example `social-forge-media`).
   Connect a custom domain to it (R2 > the bucket > Settings > Custom
   Domains), for example `media.example.org`. Instagram downloads the files
   from that domain when it creates a container. Studio uploads there.
2. **Private bucket** for the queue state (for example `social-forge-queue`):
   no custom domain, public access and the `r2.dev` URL left off. It holds
   `manifest.json`, `published.json`, `containers.json`, `token.json` and
   `reports/`.
3. **Report expiry**: reports are kept 30 days by a lifecycle rule; the Worker
   never deletes them itself.

   ```sh
   npx wrangler r2 bucket lifecycle add social-forge-queue expire-reports reports/ --expire-days 30
   ```

4. **Binding**: in `wrangler.jsonc`, set `r2_buckets[0].bucket_name` to your
   private bucket. The binding name stays `QUEUE`: the code reads
   `env.QUEUE`. If you created the bucket in a jurisdiction (for example
   `eu`), add `"jurisdiction": "eu"` to the same entry and `-J eu` to the
   lifecycle command. Change the Worker `name` if you like.

Studio writes to both buckets through the R2 S3 API, with an R2 API token
kept in environment variables on your computer. The Worker needs no
credentials for R2: it reaches the private bucket through the binding.

## Deploy

Deploys are by hand; CI only checks that the Worker builds.

```sh
cd packages/publisher
npm install
npx wrangler login
npm run deploy
```

`npm run deploy:check` builds the Worker without deploying it
(`wrangler deploy --dry-run`).

## Develop

```sh
npm test          # tests, with a simulated bucket and the contract examples
npm run typecheck
```

The tests read the examples in `contracts/queue/examples/` by relative path.
