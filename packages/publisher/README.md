# Publisher

A Cloudflare Worker that publishes the posts queued by Studio on one Instagram
account, even when your computer is off. It has no HTTP route: a cron runs one
**round** every 15 minutes.

Each round:

1. gets the Instagram token from `token.json` (see [The Instagram
   token](#the-instagram-token)), refreshing it when it is time. A token
   problem is a warning in the report; it never stops the round;
2. reads `manifest.json` from the private bucket and checks it against the
   [queue contract](../../contracts/queue/README.md). A manifest that is not
   JSON, has no version or an unknown one, or has no item list stops the round
   with an `error` in the report. An invalid item is skipped with a warning.
   The parser and the item rules are the contract's own
   (`contracts/queue/manifest.ts`, `options.ts`), which Studio reads the
   manifest with too.
   No manifest at all means nothing is queued yet;
3. takes the items **due**: `at` at or before the round's instant and no
   outcome in `published.json`, in order of `at`. An unreadable
   `published.json` (not JSON, an unknown version, an outcome without
   `media`) stops the round before publishing, with an `error` in the report
   naming the file, and is never overwritten;
4. hands them, with the token, to publishing, the `PublishDue` port in
   `src/round.ts`, which publishes image posts, carousels and reels (see
   [Publishing](#publishing));
5. writes `reports/<instant>.json`, unless the round did nothing: no item
   published, found, postponed or failed, no error and no warning.

The round's instant is the cron's scheduled time, not the wall clock, so a
late round handles what was due at its instant.

## Publishing

`src/publish.ts`, through the Graph API's
[content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/)
calls. For each due item, in order of `at`:

1. **Duplicate guard.** The round reads the recent profile media once
   (`GET /me/media`, back to the earliest due item). A media id recorded in
   `published.json` belongs to its item and is never matched to another;
   otherwise a media of the same type (feed for a post, reel for a reel) with
   the same caption, published within the item's scheduled window (at or
   after its `at`, and before the `at` of the next due item with the same
   type and caption, whose media it could be), means the item is already out: it goes to `already` and is recorded, nothing is created. If
   the profile cannot be read, nothing is published that round: each item
   fails with the reason.
2. **Pacing.** Inside the quiet hours the item is postponed with reason
   `quiet-hours`; closer than the spacing to the last publication (the
   newest media on the profile, or an item published earlier in the same
   round) it is postponed with reason `spacing`. Nothing is created; a later
   round publishes it. See [Pacing](#pacing).
3. **Limit.** `GET /me/content_publishing_limit`: at or over the quota, the
   item is postponed with reason `limit`.
4. **Image** (1 file): one container with `image_url` and `caption`, then
   `media_publish`; a single file that is a video (`.mp4`) fails, since a
   video goes out as a reel. **Carousel** (2 to 10 files): one child
   container per slide (`is_carousel_item=true`): `image_url` for an image,
   `media_type=VIDEO` with `video_url` for an `.mp4` slide
   ([carousel posts](https://developers.facebook.com/docs/instagram-platform/content-publishing/#carousel-posts)
   mix images and videos). Once all children are `FINISHED`, the publisher
   creates the parent (`media_type=CAROUSEL`, `children`, `caption`). It waits
   for that container to reach `FINISHED` too before calling `media_publish`.
   Each phase allows up to 6 status reads per container, 5 seconds apart.
   If any container is still `IN_PROGRESS`, the round postpones the item
   with reason `processing`. The next round starts with fresh containers.
   A terminal error on the parent fails the item for that round.
   The item's publishing options (see [Publishing options](#publishing-options))
   go on these containers.
5. **Outcome.** `{media, permalink}` goes to `published.json` right after the
   item, before the next one starts (a legacy file is rewritten in version 1,
   keeping its outcomes). If it cannot be written, the round stops there with
   a warning; the next round finds the post on the profile.

Any failure (a Graph error, a child in `ERROR`) fails the item for this round
with its error in `failed`; the next round retries with new containers
(a reel with the container it kept).
Without a token, every due item fails with `no Instagram token`.

### Pacing

Set in the `vars` of `wrangler.jsonc` (change them there and deploy):

| Var | Default | Meaning |
| --- | --- | --- |
| `PUBLISH_SPACING_MINUTES` | `120` | The least time between two publications, in minutes; `0` turns it off. With the default and a round every 15 minutes, one item goes out per round at most, two hours apart. |
| `PUBLISH_QUIET_HOURS` | empty (none) | `HH:MM-HH:MM`, a window of the day, which can run past midnight (`22:00-07:00`), in which nothing is published. |
| `PUBLISH_TIME_ZONE` | `UTC` | The IANA time zone the quiet hours are read in, e.g. `Europe/Rome`. |

A value the Worker cannot read is a warning in the report, and its default
is used. A reel's container is created and processed in the quiet hours or
within the spacing; only `media_publish` waits. Studio warns about the same
rules when you schedule, with the same code (`contracts/queue/pacing.ts`), from
its own settings (`STUDIO_SCHEDULE_SPACING_MINUTES`, `STUDIO_QUIET_HOURS`
read in the profile's `STUDIO_TIMEZONE`); keep both sets in step.

### Publishing options

An item's optional `options` (contract: `contracts/queue/`), sent where the
[IG User Media reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media)
takes them (`src/options.ts`; which options are valid is
`contracts/queue/options.ts`):

| Option | Sent on |
| --- | --- |
| `alt_text` | the single image container; each image child of a carousel (never a video slide) |
| `collaborators` (JSON list of usernames), `location_id` | the image container, the carousel parent, the reel container |
| `thumb_offset`, `cover_url` | the reel container (Meta prefers `cover_url`) |
| `share_to_feed` | the reel container; `true` when the item has none, as before |

An item without options publishes as before. An item with invalid options is
skipped with a warning, as any invalid item.

### Reels, across rounds

Meta processes a video for minutes, longer than a round, so a reel takes
several rounds. Steps 1 and 5 above apply; the rest is:

- **No container yet**: create one (`media_type=REELS`, `video_url`,
  `caption`, `share_to_feed`, and the reel's options) and write it to `containers.json`
  (`{container, created}`) at once, before anything else; the item is
  postponed with `processing`. If `containers.json` cannot be written, the
  reel fails for the round and that container is never used.
- **A container in `containers.json`**: read its `status_code`
  ([IG Container](https://developers.facebook.com/docs/instagram-platform/reference/instagram-container)):
  - `FINISHED`: pacing (postponed with `quiet-hours` or `spacing`), the
    limit (over it: postponed with `limit`), then
    `media_publish`, the outcome, and the container is dropped;
  - `IN_PROGRESS` less than 24 hours after `created` (`CONTAINER_HOURS`):
    postponed with `processing`;
  - `ERROR`, `EXPIRED`, or `IN_PROGRESS` for 24 hours: failed, the container
    dropped; the next round creates a new one;
  - anything else (`PUBLISHED` while the reel is not on the profile): failed
    with `reason: "container-kept"`, the container kept, so it is never
    published twice. Check it on Instagram, then remove its entry by hand.

A round interrupted between `media_publish` and `published.json` leaves the
reel on the profile: the next round's duplicate guard finds it and records it
as `already`. If the guard does not see it, the container is `PUBLISHED` and
the item fails without being published again.

An unreadable `containers.json` (not JSON, an unknown version, a container
without `created`) is never overwritten: due reels fail with the reason, the
report has it as a warning, and posts are published as usual. No cover is
set: the queue contract has no cover field yet, so Instagram uses the first
frame.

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

5. **Meta app and token**: [Instagram setup](#instagram-setup) below, then
   set the Worker secret.

Studio writes to both buckets through the R2 S3 API, with an R2 API token
kept in environment variables on your computer. The Worker needs no
credentials for R2: it reaches the private bucket through the binding.

## Instagram setup

The Worker publishes through the Instagram API with Instagram Login: no
Facebook page is needed. The account must be an Instagram professional
account (Business or Creator), and public.

1. In the [Meta App Dashboard](https://developers.facebook.com/apps/), create
   an app: use case **Other**, app type **Business**, any name.
2. Add the **Instagram** product (**Set up**). This adds **API setup with
   Instagram login**.
3. Leave the app in **development mode**. An app in development mode can use
   its permissions on the accounts that have a role in it, so publishing to
   your own account needs no App Review.
4. Under **App Roles > Roles** (or **Instagram > API setup with Instagram
   login**), add your Instagram account as an **Instagram tester**: Meta asks
   you to log in to that account, and the account accepts the role. If Meta
   sends an invitation instead, accept it from the account's settings
   (apps and websites, tester invites).
5. In **App settings > Basic**, set a **Privacy Policy URL**: any public page
   of yours that says what the app does with the data.
6. The app needs these permissions (scopes):
   - `instagram_business_basic`, to read the profile and refresh the token;
   - `instagram_business_content_publish`, to publish;
   - `instagram_business_manage_insights`, for metrics later.
7. In **Instagram > API setup with Instagram login**, **Generate token** for
   your account and grant the scopes above. The dashboard gives a long-lived
   token, valid 60 days. (A token from your own login flow is short-lived,
   one hour: exchange it first with `grant_type=ig_exchange_token`.)

Then set the token as a Worker secret. Wrangler asks for the value, so it
never lands in your shell history or in a file:

```sh
cd packages/publisher
npx wrangler secret put INSTAGRAM_ACCESS_TOKEN
```

Never put the token in `wrangler.jsonc`, a `.env` file under version control,
an issue or a commit: this repository is public.

## The Instagram token

The token lives in `token.json` in the private bucket
([schema](../../contracts/queue/schema/token.schema.json)): `version`,
`token`, `refreshed_at` and `expires_at`. The secret only **seeds** it: when
`token.json` is missing, the round writes the secret there, with no expiry
yet, and from then on reads only `token.json`.

The round refreshes the token with Meta's
[`refresh_access_token`](https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token)
(`grant_type=ig_refresh_token`). Meta refreshes a token at least 24 hours
old and not yet expired, and the new one lasts 60 days. So the round
refreshes:

- a seeded token, once it is 24 hours old: the answer tells its expiry;
- then each token 10 days before it expires (about day 50 of 60).

A failed refresh never stops the round: it publishes with the token it has,
writes why in the report's `warnings` and tries again the next round. From 7
days before the expiry every report warns; an expired token is not refreshed
and the report says to log in again. The thresholds are the constants at the
top of `src/token.ts`.

An unreadable `token.json` (not JSON, an unknown version, no token) is never
overwritten: the round uses the secret and warns, until you fix or delete the
file.

The token never appears in errors, reports or logs: the Graph API client
(`src/graph.ts`) replaces it in every message, and the logs hold counts only.

### Logging in again

When the token has expired, or you revoked the app, or you want another
account:

1. generate a new token (step 7 of [Instagram setup](#instagram-setup));
2. set it as the secret again: `npx wrangler secret put INSTAGRAM_ACCESS_TOKEN`
   (with [several profiles](#several-profiles), the `secret` of that profile);
3. delete the old `token.json` of that profile's private bucket, so the
   next round seeds it from the new secret (add `-J eu` if your bucket is in a jurisdiction):

   ```sh
   npx wrangler r2 object delete social-forge-queue/token.json --remote
   ```

## Several profiles

One Worker can publish for several Instagram profiles behind the same Meta
app (for example `spati` and `auxio`, the ids Studio gives them). Each
profile has its own private bucket (manifest, outcomes, containers, token,
reports), its own media bucket and domain, its own token secret and its own
pacing. Every cron round runs one round per profile, in the order of the
list; a profile that fails (a missing binding, a bucket that does not
answer, Instagram refusing its token) is logged and the next profile runs
as usual. Nothing is shared: the publishing limit and the duplicate check
are per token, so per Instagram account.

Without a `PROFILES` var the Worker serves one profile, as before: the
`QUEUE` binding, the `INSTAGRAM_ACCESS_TOKEN` secret and the `PUBLISH_*`
vars. A deployment that never sets `PROFILES` needs no change.

### Add a profile

1. Create the profile's **public bucket** with its own custom domain and its
   **private bucket** with the report lifecycle rule, as in
   [One-time setup](#one-time-setup) steps 1 to 3 (for example
   `auxio-media`, `media.auxio.example`, `auxio-queue`).
2. Add the private bucket to `r2_buckets` in `wrangler.jsonc` under a new
   binding name, and list **every** profile in `vars.PROFILES`, the existing
   one included:

   ```jsonc
   "r2_buckets": [
     { "binding": "QUEUE", "bucket_name": "social-forge-queue" },
     { "binding": "QUEUE_AUXIO", "bucket_name": "auxio-queue" }
   ],
   "vars": {
     "PUBLISH_SPACING_MINUTES": "120",
     "PUBLISH_QUIET_HOURS": "",
     "PUBLISH_TIME_ZONE": "UTC",
     "PROFILES": [
       { "id": "spati", "queue": "QUEUE", "secret": "INSTAGRAM_ACCESS_TOKEN" },
       { "id": "auxio", "queue": "QUEUE_AUXIO", "secret": "INSTAGRAM_ACCESS_TOKEN_AUXIO",
         "quietHours": "23:00-07:00", "timeZone": "Europe/Rome" }
     ]
   }
   ```

   Keeping the first profile on `QUEUE` and `INSTAGRAM_ACCESS_TOKEN` keeps
   its bucket and its `token.json` as they are: no migration.
3. Fields of a profile: `id` (its name in the logs), `queue` (the binding
   name), `secret` (the name of its token secret), and optionally
   `spacingMinutes`, `quietHours` and `timeZone`, read like the
   [`PUBLISH_*` vars](#pacing); a field left out takes the Worker's
   `PUBLISH_*` value. `spacingMinutes` may be a JSON number (`90`) or a
   string (`"90"`); anything else is logged and the Worker's value used. `PROFILES` may also be a string holding the same JSON.
   An entry without `id`, `queue` or `secret`, or one that reuses another
   profile's id, binding or secret, is skipped with a log line; a `PROFILES`
   that is not a list stops every round until it is fixed, rather than guess.
4. Log the new Instagram account into the same Meta app (steps 5 to 7 of
   [Instagram setup](#instagram-setup)) and set its secret:
   `npx wrangler secret put INSTAGRAM_ACCESS_TOKEN_AUXIO`. The first round
   seeds that profile's `token.json` from it.
5. Check and deploy: `npm run deploy:check`, then [Deploy](#deploy).
6. Point the profile in Studio at the new buckets and domain.

Each log line of a round names its profile (`"profile": "auxio"`) and holds
counts only. One cron invocation now runs every profile in turn, so the
Workers limits on duration and subrequests per invocation apply to the sum;
a reel waiting for Instagram takes the longest.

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
npm test          # tests, with a simulated bucket and Graph API (test/instagram.ts), no network, and the contract examples
npm run typecheck
```

The tests read the examples in `contracts/queue/examples/` by relative path.
