# Analytics: Insights for recorded posts (spec #66)

Objective: a new `analytics` package that owns the `insights.json` contract and the report (taken over from ReelForge), and collects Instagram Insights for recorded posts at 2, 7 and 28 days.
Branch: `feat/analytics` (integration). Delivery: one PR per ticket branch merged into the integration branch. Test runner: vitest per package (`npm --prefix packages/<pkg> test`).

## Specs

- S1 (#66): the spec as written in issue #66, verbatim there; its acceptance criteria are split across the tickets below.
- S2 (owner, 21 Dec 2026): "dobbiamo creare un nuovo package per l'nalisi dei dati" covering #15, #16, #17; "tutto reelforge report, contratto insights.json compreso".
- S3 (ReelForge constraints, from the reelforge session): `insights.json` keeps its name beside the post; the report JSON carries `schema_version` and today's 23 columns with the same meaning; creative choices come from `handoff.json`; ReelForge must be told the command name and how to install it.

Reference for the port: ReelForge at commit `5b1cc3a` (v0.14.0, `~/dev/instagram-reel-forge`), read with `git show 5b1cc3a:<path>`, since the report is being removed there.

## Tasks

| ID | Issue | Spec | Route | Blocked by | Status | Commit |
|---|---|---|---|---|---|---|
| T1 | #67 analytics package, contract, versioned report | S1-S3 | delegated (parallel) | — | done | 5969996, 9bdd9e3 (merge 0a24326) |
| T2 | #68 resolve recorded publications to media IDs | S1 | delegated (parallel) | — | done | 1831c15, 5cb5fa4 (merge 3c01e79) |
| T3 | #69 collect carousel Insights 2/7/28 | S1 | delegated | T1, T2 | done | 964940b, 7b42475 (merge 0ff3f47) |
| T4 | #70 merge readings into insights.json | S1 | delegated | T3 | done | ad83a15, 6041ae3 |
| T5 | #71 reels and reel metrics | S1 | delegated (parallel) | T3 | done | 23f8df8 (merge below) |
| T6 | #72 reading schedule per project | S1 | delegated (parallel) | T3 | done | 55b6545, 17fbfb2 |
| T7 | #73 permission failures and rate limits | S1 | delegated | T3, T4 | done | a47af12, 8ab8e2d |

Route evidence: `/implement-spec 66` asks for implementer subagents per ticket in worktrees; T1/T2 and T4/T5/T6 are independent units with disjoint surfaces.

## Log

- L1 (21 Dec 2026): "/mattpocock-skills:implement-spec 66"
- L2: integration branch `feat/analytics` from `main` at `ebfc0f5`, worktree `../socialForge-analytics`. Shared notes for subagents: `/private/tmp/claude-501/s/933623370695/scratchpad/analytics-notes/`.
- L3: T2 (#68) done. Studio resolves each recorded publication on calendar load and writes the `insights.json` skeleton (`id`, `permalink`, `published`, `hook`, `readings: {}`); unresolved shows as `media-unresolved` ("Media not found"). The media request also asks `username` for the account check; the #43 matching rule moved into shared helpers (`publishedElsewhere`, `datedMedia`) and resolves the other formats of a multi-format post. Checks: studio tests 950 passed, typecheck exit 0 (parent spot check: typecheck exit 0). Risk: item 3 (shared media fetch and matching helper) — independent verification deferred to the feature end.
- L4: explorer notes in the shared notes dir (`insights-api.md`, `collector-architecture.md`): lifetime totals only, one metric list per format, collector as a separate cron Worker in `packages/analytics` reading `token.json` read-only, bucket files under `analytics/` (never `reports/`, 30-day lifecycle). Open: Node CLI (report) and Worker in one package need separate type setups; decide before T3.
- L5: T1 (#67) done. Command `forge-analytics report [checkpoint] [--json] --content=<folder> [--renders=<folder>] [--states=...]`; JSON `{ schema_version: 1, checkpoint, rows: [23 columns] }`, TSV by default; contract in `contracts/insights/` (schemas, valid/invalid/page examples). Checks: analytics tests 54 passed, typecheck passed (parent spot check: 54 passed); CI job `analytics` added, not yet run (runs on push). Risk: item 3 (new public CLI and JSON contract consumers will lock onto) — covered by the feature-end verifier.
- L6: layout decision for T3: the collector Worker lives in `packages/analytics/worker/` with its own tsconfig (Cloudflare Worker types) and wrangler config; the report keeps the Node tsconfig. The package's typecheck runs both.
- L7: T3 (#69) done. Collector Worker in `packages/analytics/worker/` (hourly cron, binds the private buckets, reads `token.json` read-only); contract `contracts/analytics/` (`analytics/follow.json` by Studio, `analytics/readings/<media id>.json` by the collector); Studio writes the follow list after media resolution. Checks: analytics 77 passed, both typechecks exit 0, studio 956 passed, deploy:check exit 0 (parent spot check: analytics 77 passed). Risk: items 3 and 5 (new shared contract, new deployable Worker and CI step) — covered by the feature-end verifier. Open for T4: `contracts/insights/README.md` names kinds `reel`/`post`, Studio writes `carousel`.
- L8: T5 (#71) done, commit 23f8df8: reels follow the carousel path with `METRICS[format]` in contracts/analytics; raw values, units assumed ms and 0-100 (to confirm on a real reel). Checks: analytics 80 passed, typechecks and deploy:check exit 0 (parent spot check: tests passed). Risk: item 3.
- L9: T4 (#70) done (ad83a15, 6041ae3): Studio copies missing days from `analytics/readings/<id>.json` into insights.json on calendar load, never replaces a day, writes nothing when unchanged; end-to-end test Studio → collector → Studio → `forge-analytics report 7 --json`. Kind names aligned to publication.json formats (`reel`/`carousel`/`image`; was `post` in the contract README). Checks: studio 964 passed, analytics 81 passed, typechecks exit 0 (parent spot check: studio tests passed). Risk: item 3 (documented kind key, shared `resolvePost` return type). Note: one R2 GET per followed entry per calendar load, no caching.
- L10: T6 (#72) done (55b6545, 17fbfb2): optional `schedule` (`2-7-28` default, `1-3-7`) in follow.json; profile setting `readingSchedule` in Studio Settings ("Insights" section), env `STUDIO_READING_SCHEDULE`. Conflicts with #70/#71 resolved in the ticket branch keeping both sides. Checks: analytics 88 passed, studio 975 passed, typechecks and deploy:check exit 0 (parent spot check: analytics tests passed). Risk: item 3 (additive optional field).
- L11: T7 (#73) done (a47af12, 8ab8e2d): `analytics/status.json` (ok, permission, token, rate-limited) written by the collector on state change; rate limit pauses until `resume_after`; Studio shows stops as calendar problems with what to do. Checks: analytics 114 passed, studio 983 passed, typechecks and deploy:check exit 0 (parent spot check: analytics tests passed). Risk: items 3 and 6 (Meta's permission codes and usage headers on graph.instagram.com undocumented, confirm with a real call). All tickets done; next: code review of feat/analytics since ebfc0f5.
- L12 (22 Dec 2026): code review (standards + spec) fixed on review-fixes (b643399, c35dc7d, 89fa4d3): follow list also after a record; multi-format all or nothing; windows from the verified media timestamp; rate-limit pause capped at 60 min; code 10 media-scoped (optional `media` list in status.json); GLOSSARY terms; mediaResolution split (collectedReadings, followList steps, insightsFile with a per-file lock); one collector-bucket adapter; `readTokenFile` in contracts/queue; shared `isObject`. Kept: merge message 9394903, 95% usage pause, multi-profile, code-100 retry. Parent checks: analytics 125, studio 989, publisher 130 passed, both typechecks ok. Risk: items 3 and 4. Owner: "portalo su main alla fine cosi vedo il result".
