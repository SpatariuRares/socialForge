# Publishing deepening
Branch `refactor/publishing-deepening` from local main `50bf5c8`. Spec #47, tickets #48-#52. Local integration branch, ask-on-risk, no push.
Use Vitest in packages/studio and packages/publisher (`npm run test`, `npm run typecheck` from the root).

## Specs
S1 · #48 · One post identity module (build/parse calendar id, content id, folder name rule, samePost, follow, stable client key); draft options survive a move.
S2 · #51 · Offers computed once on the server per post; components render them. Blocked by S1.
S3 · #49 · One profile calendar module owns the pipeline order and each consumer's view.
S4 · #50 · One queue contract in contracts/queue read by Studio and the publisher. Risk item 3 (contract both packages consume).
S5 · #52 · Batch publishing and move-to-day done by the scheduler, one manifest write. Blocked by S1.

## Tasks
- T1 · S1 · #48 · delegated (parallel units, worktree) · done `f2630b5` `1af8051`, merged `c5a4304`
- T2 · S2 · #51 · delegated after T1 · `a2f2ae4`, merged
- T3 · S3 · #49 · delegated (parallel units, worktree) · done `f1213b4`, merged `3ccb24b`
- T4 · S4 · #50 · delegated (parallel units, worktree), independent verifier PASS · `6fd8aaa` `cbcf95f`, merged `2b9c2e5`
- T5 · S5 · #52 · delegated after T1 · `c0c8585` `bc30624`, merged `e47e398`

## Log
L1 · 2026-12-21 · /mattpocock-skills:implement-spec tutte
L2 · 2026-12-21 · si, committa unplan e apri spec e ticket
L3 · Unplan work committed on main as 50bf5c8 (Studio 723/723 tests, typecheck clean). Spec and tickets created from the architecture review. Frontier: #48, #49, #50, launched in parallel in separate worktrees.
L4 · #49 merged: createProfileCalendar owns the order; planner and scheduler views come from it. Single-step tests (attention, signals, readiness, renderCheck, slideLimit, candidates, postDetailsServer, instagram, unreachableMedia, sameThemeServer) still call their step directly, accepted as internal seams. Studio 728/728, typecheck clean after merge.
L5 · #48 merged: shared/postIdentity owns calendar ids, folder rule, samePost, follow and browserKey; draft options now survive a move or a queue round trip (CalendarDraftOptions.test, RED first). About 150 plain id literals in tests kept as fixtures. Studio 741/741, typecheck clean.
L6 · Incident: the #49 record commit (1506f54, `git commit -a`) swept in uncommitted publisher carousel changes that belong to someone else's work in the main checkout. Taken out of history by a revert commit and put back in the working tree uncommitted, unchanged.
L7 · Frontier after #48: #51 and #52 launched in parallel worktrees; #50 still running.
L8 · #50 verified independently: no blockers; differential probe over every contract example plus 18 edge cases gave identical publisher output and identical Studio skips. Merged around the uncommitted publisher carousel work (stash, merge, pop). Studio 744/744, publisher 129/129 (includes the uncommitted carousel tests), typecheck clean. Follow-ups for the review fix: add `../../contracts/queue` to `scripts/start.mjs` BUILD_SOURCES; tests for both readers over invalid examples, skipped entry in slotChecks/queuedMoments, quiet-hours parity; README note that quiet hours default to UTC without STUDIO_TIMEZONE; "Studio writes version 1" store message changed to "reads".
L9 · #52 merged: batch preview/record routes with one manifest write (addItems in store.ts), move to a day keeps time in the profile zone, localMoment deleted. The `at` body field still accepted on check/schedule/move. Studio 756/756, typecheck clean.
L10 · #51 merged: server/publishing/offers.ts decides offers as the last calendar step; shared/postOffers.ts holds dayRefusal. Server refusal of non-offered actions covers POST /api/plan only; scheduler routes keep lockedProblem. Visible change: an approved post published elsewhere no longer shows the Publish form. POST /api/plan refuses a no-op status change with 409.
L11 · 2026-12-21 · ok va bene (owner keeps: an approved post published elsewhere no longer offers Publish)
L12 · Code review (standards + spec) done; one fix pass launched on branch review-fixes covering spec gaps A-G and standards smells H.
L13 · Review fixes merged (72716e4): A offers refuse publish/move/unschedule/mark published (422, offer reason); B batch confirm carries previewed at, refused if re-plan differs or slot is past; C move-to-day keeps wall-clock in profile zone; D PostDetails from offers only; E slideLimit/renderCheck through createProfileCalendar; F 205 id literals via postIdentity; G BUILD_SOURCES + queueParity tests; H six smells. Studio 785/785, publisher 134/134 (with the uncommitted carousel tests), typecheck and studio build clean. Risk: none beyond the spec — changed routes are local-only and served to Studio's own page, its only client, updated in the same change.
