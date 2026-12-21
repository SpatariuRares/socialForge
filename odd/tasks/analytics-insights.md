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
| T1 | #67 analytics package, contract, versioned report | S1-S3 | delegated (parallel) | — | todo | |
| T2 | #68 resolve recorded publications to media IDs | S1 | delegated (parallel) | — | todo | |
| T3 | #69 collect carousel Insights 2/7/28 | S1 | delegated | T1, T2 | todo | |
| T4 | #70 merge readings into insights.json | S1 | delegated | T3 | todo | |
| T5 | #71 reels and reel metrics | S1 | delegated (parallel) | T3 | todo | |
| T6 | #72 reading schedule per project | S1 | delegated (parallel) | T3 | todo | |
| T7 | #73 permission failures and rate limits | S1 | delegated | T3, T4 | todo | |

Route evidence: `/implement-spec 66` asks for implementer subagents per ticket in worktrees; T1/T2 and T4/T5/T6 are independent units with disjoint surfaces.

## Log

- L1 (21 Dec 2026): "/mattpocock-skills:implement-spec 66"
- L2: integration branch `feat/analytics` from `main` at `ebfc0f5`, worktree `../socialForge-analytics`. Shared notes for subagents: `/private/tmp/claude-501/s/933623370695/scratchpad/analytics-notes/`.
