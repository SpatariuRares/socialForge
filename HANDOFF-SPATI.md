# Social Forge · Spati handoff

20 December 2026 · Europe/Rome · Local Mac · @spat.i00

**The owner will decide where to resume.** This file records work and evidence. It does not authorize publication, queue changes, credential storage, deployment or Git delivery.

## Start here

| Item | Last verified state |
| --- | --- |
| Running Studio | http://127.0.0.1:4322 · one listener on ports 4321–4323 |
| Calendar | On 20 Dec at 17:30 CET, HTTP 200, no calendar errors, `planning: true` and `scheduling` absent. The local scheduler was **off**. |
| Content | 5 published and 8 planned. The last detailed count was 6 dated drafts and 2 dated approvals. All 8 were editable. |
| Publishing | The Instagram secret binding and media domain were verified during setup. The private queue had no manifest at the last authenticated check. The current local-only view cannot confirm the live queue state. |
| Most important distinction | A date shows editorial intent. Approval marks content ready. Only an explicit **Schedule** action with a connected queue submits it for automatic publication. |
| Owner decision | The owner already entered the R2 keys once. The restart discarded them. A Keychain integration was proposed and has **not** been agreed to or implemented. |

### Safe resume check

Run these read-only commands on the Mac before drawing conclusions from this snapshot.

```sh
cd "$HOME/dev/socialForge-spati-reels" || exit 1
git status --short --branch
git log -1 --oneline
git worktree list
/usr/sbin/lsof -nP -iTCP:4321-4323 -sTCP:LISTEN
/usr/bin/python3 -I - <<'PY'
import collections, json, urllib.request
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
with client.open("http://127.0.0.1:4322/api/calendar", timeout=25) as response:
    calendar = json.load(response)
posts = calendar["posts"]
print("planning", bool(calendar.get("planning")), "scheduling", bool(calendar.get("scheduling")))
print("states", dict(collections.Counter(p["state"] for p in posts)))
print("planned readiness", dict(collections.Counter(p.get("readiness") for p in posts if p["state"] == "planned")))
print("problems by source", dict(collections.Counter(p.get("source") for p in calendar.get("problems", []))))
PY
```

An unavailable server and a running server with scheduling off are different conditions. If scheduling is connected, a read-only `GET /api/schedule/slots?post=<URL-encoded-id>&from=YYYY-MM-DD` for an approved post checks slot availability. This cannot prove a successful upload or Instagram publication.

## Where the work lives

| Location on this Mac | Purpose |
| --- | --- |
| `~/dev/socialForge` | Main checkout and this handoff. Local `main` was `cda3b83`, 32 commits ahead of its locally cached upstream. No fetch was performed for this snapshot. |
| `~/dev/socialForge-spati-reels` | **Running checkout.** Clean branch `feat/spati-studio-calendar` at `db3538c`, seven commits beyond local main. Includes the earlier `fix/spati-reel-scheduling` branch at `108778c`. No push or merge was performed. |
| `~/dev/spAttI` | Spati content, brand, ReelForge outputs and links. Branch `content/riserva-caroselli-20261219` had existing uncommitted changes. Preserve them. |
| `~/Applications/Social Forge/Studio - spat.i00.command` | The single installed launcher, outside Git. Uses the dedicated worktree, Node v25.6.0 under NVM, and the Spati content tree. |
| `~/Applications/Social Forge/Collega con Instagram Login.command` | Separate first-time Instagram setup helper. Its presence does not indicate a second Studio. |

The generic README describes port 4321. On this Mac use 4322 and the installed launcher. Starting the generic project separately would create another instance. Moving or removing the worktree would break both Mac commands. The old launchers were archived privately under `~/Applications/Social Forge/.previous-launch-qnkw1leu/`.

## What changed in Social Forge

All code paths below are relative to `~/dev/socialForge-spati-reels`. The two local records are [Reel handoff](../socialForge-spati-reels/odd/tasks/studio-reel-handoff.md) and [calendar work](../socialForge-spati-reels/odd/tasks/spati-studio-calendar.md). The first records an earlier offline phase. Later checks below supersede its unknown deployment status.

| Commit | Result |
| --- | --- |
| `7864823` | Fixed a Reel that passed validation and then failed when enqueued through its render link. Both paths now enforce the same approved media roots and reject untrusted links. |
| `d4a0492` | Fixed publication preview and recording when a dated delivery maps to an undated source ID. Rejects ambiguous matches and protects existing records. |
| `108778c` | Recorded the offline Reel tests, simulated publication round trip and safety checks. |
| `769ec42` | Date changes move the delivery directory, repair matching relative render links and update relevant paths in `delivery.json` and `handoff.json`. |
| `193c73d` | Added opt-in planning, guarded `POST /api/plan`, fresh state and queue checks, serialized edits and local approval transitions. |
| `d358f65` | Added drag and drop, date controls, candidate placement, approval controls, visible weekly scope and refreshed selection after month changes. |
| `db3538c` | Recorded calendar verification and the Mac cutover. |

Key locations are `packages/studio/server/scheduling/` for queue and record logic, `server/planning/` for local edits, `server/app.ts` for HTTP guards, `server/main.ts` for startup, `shared/calendar.ts` for capabilities and `src/components/CalendarMonth.vue` and `PlanControls.vue` for the UI. See [Studio configuration](../socialForge-spati-reels/packages/studio/README.md#edit-the-calendar).

## Calendar and delivery behavior

The previous launcher included only the scheduled Reel directory among its dated folders. That directory was empty. Five publications appeared. Adding the carousel directory revealed the eight planned deliveries on 20–26 and 31 December 2026. A temporary preview and the older Studio were closed. The single launcher now loads both formats with `STUDIO_EDIT_PLAN=1` when safe.

| Purpose | Paths under `~/dev/spAttI` |
| --- | --- |
| Editorial source | `content/drafts/<id>`, `content/approved/<id>`, `content/published/<id>` |
| ReelForge media entry | `.reelforge-renders/<id>`, normally a relative link to the delivery |
| Dated folders | `out/reel/programmati` and `out/caroselli/programmati` |
| Draft deliveries and extra trusted media roots | `out/reel/bozze` and `out/caroselli/bozze` |

- Drag an eligible post to a day or use **Move to date → Move**. Use **Candidates** to drag an undated delivery onto the grid or choose **Add to calendar → Add**. The last detailed check found 34 candidates with status controls and 23 with movable deliveries.
- **Approve** and **Return to draft** move source content between editorial states, preserving the date and synchronizing delivery metadata where present. The header counts the current week.
- The server derives edit targets from its own calendar and configured roots. The client sends the item ID, original date for a dated post, current state and one change. Conflicts require a refresh. Published, queued, ambiguous and stale items are protected. Queue or dated-folder read errors suppress edits.
- The launcher verifies the intended Cloudflare setup before allowing standalone editing with a confirmed absent manifest. A queue present or unavailable at launch keeps the disconnected view read-only. Once connected, Studio reads the queue on edits. A disconnected view cannot track later remote changes.

## Cloudflare and Instagram

- The target is `@spat.i00`. The user wants one Meta app to support multiple profiles. `@auxio.it` was also visible during setup. This deployment covers Spati only. The existing Worker serves one Instagram account. Keep each profile's content, queue, media and authentication isolated. Multi-account publication through this installation has not been demonstrated.
- Meta app dashboard used during setup is https://developers.facebook.com/apps/1083288924704068/dashboard
- The `social-forge-publisher` Worker was confirmed deployed during setup. It is configured for a 15-minute cron with no public HTTP route. The repository configuration declares 120 minutes between publications and no quiet hours. Studio uses Europe/Rome. Review `packages/publisher/wrangler.jsonc` and [Publisher documentation](../socialForge-spati-reels/packages/publisher/README.md) for precise behavior.
- Public media bucket `social-forge-media` is served at https://spati-media.spatariurares.dev for Instagram downloads. Private bucket `social-forge-queue` holds the manifest, outcomes, container state, token state and reports. Keep that bucket private. The owner created R2 S3 access keys during setup. The designated private and public bucket names and public URL are set in the Mac launcher.
- A Worker secret named `INSTAGRAM_ACCESS_TOKEN` was confirmed present. It seeds private token state when missing. A binding check alone does not establish a current valid publishing grant. R2 S3 keys authenticate Studio to storage independently of the Instagram authorization.
- When connected, Studio uploads approved media and updates the manifest conditionally. The Worker processes due items independently of the Mac. Reels can span multiple rounds as Meta processes the container. Preview, local recording and cleanup are separate operations. No real item was queued, published, moved or approved during our tests.

## Why the scheduler turned off

Before the calendar upgrade the original Studio returned scheduling enabled and only five published posts. The owner had already entered the two R2 keys. The old launcher kept them in the process for that session only. We stopped that process to install the updated single Studio at about 12:50 CET. The replacement started in editorial mode and the later checks still showed scheduling disabled. The prior keys were held only by the old session.

The installed launcher prompts privately for **Access Key ID** and **Secret Access Key** in Terminal. Valid keys are tested against both buckets before reconnecting on the same port. An empty answer leaves the local calendar running. If the prompt has already been skipped, the current launcher requires a restart to show it again. Keep the Terminal window open. The browser may need `⌘⇧R` after a restart.

The last discussion concerned saving this pair in macOS Keychain. No decision was made. Do not recover secrets from process environments, paste them into chat or put them in the repository. Do not regenerate the Instagram token simply because Studio is missing R2 access. The owner's next instruction determines whether to pursue persistence or something else.

## Verification and limits

- Reel phase passed 367 Studio tests and 95 Publisher tests, typechecks, Studio build and a Wrangler dry run. A local MP4 and simulated services exercised one container, processing, a single publication, no second publication on the next tick, preview, recording, repeat and cleanup. An untrusted link produced zero uploads.
- Calendar phase passed 394 tests in 61 files, typecheck and Vite build. The installed assets matched the isolated build. Independent checks covered 27 focused tests, eight mocked launcher scenarios and orderly shutdown. The baseline comparison matched with editing disabled.
- Isolated Chromium exercised date changes, render and caption paths, draft and approval in both directions, a month boundary, candidate placement, reload and mobile layout. A read-only live Chromium check confirmed eight draggable posts and the controls on 4322. The existing Chrome tab was inaccessible during that check. The real content, delivery and link inventory remained unchanged.
- The last service check was local. No live end-to-end Instagram publication was attempted. The next agent should distinguish verified local behavior, earlier authenticated configuration checks and any later real publication evidence.

## Related Spati editorial work

Carousel production rules were moved into `brand/assets/caroselli/AGENTS.md`, referenced by the Spati project instructions. Obsidian remains the editorial index. The target is a verified, browsable draft within 15 minutes. Corrections start from the chosen version and repeat affected checks. The human reviews the PDF directly.

`.agents/skills/spati-editorial/SKILL.md` records senior-model planning and review, delegated routine production to a capable lower-cost model such as Luna, Neon or Hydrogen, and image generation through Nano Banana 3 or Gemini Imagen. ReelForge handles composition and final rendering. See Spati commit `95a6fe0` and the current local instructions.

The **Nostradamus** draft targets 1 January 2027. The carousel has 10 slides including the hook, eight predictions and CTA. CAD leads the predictions. The separate 15-page guide contains 13 predictions, repositories, tools, papers and news. The last revision verified 10 JPGs, caption, ZIP, slide PDF, 29 external destinations and 28 internal actions. The proposed date is not a confirmed queue slot.

- [Editorial log](../spAttI/odd/tasks/nostradamus-2027.md) · latest recorded revisions `8ee2d3a` and `0318997`.
- [Editable content](../spAttI/content/drafts/trend-2027/) and [draft delivery](../spAttI/out/caroselli/bozze/2027-01-01-trend-2027/).
- [Carousel PDF](../spAttI/out/caroselli/bozze/2027-01-01-trend-2027/Carosello-2027.pdf) and [guide PDF](../spAttI/out/caroselli/bozze/2027-01-01-trend-2027/Nostradamus-2027.pdf). The guide matched `Nostradamus-2027-v6.pdf` byte for byte.

## Suggested Skills

Use `diagnosing-bugs` for a new runtime failure, `tdd` for an authorized code change and the Spati `spati-editorial` skill for content work. Start from the user's latest direction. The handoff itself requests no additional action.
