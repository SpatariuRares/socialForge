# Idea Lake
Branch `feat/idea-lake` (worktree `../socialForge-idea-lake`) from local main `bbc0092`. Spec #53, tickets #54-#65. Local integration branch, ask-on-risk, no push.
Use Vitest in packages/studio (`npm run test`, `npm run typecheck` from the root). ADR docs/adr/0001, vocabulary GLOSSARY.md.

## Specs
S1 · #54 · One reader of the idea notes; same-theme signal moved onto it, same themes.
S2 · #55 · Idea Lake paths in the profile's Settings, prefilled from the ideas variables.
S3 · #56 · Idea Lake area and read-only board. Blocked by S1.
S4 · #57 · Filters, search, On hold and Discarded. Blocked by S3.
S5 · #58 · Editable idea details, "changed outside Studio". Blocked by S3. Risk item 1 (writes existing vault notes).
S6 · #59 · Capture a new idea. Blocked by S5.
S7 · #60 · Change an idea's stage. Blocked by S5.
S8 · #61 · Renames with wikilink rewrite. Blocked by S7. Risk item 1 (renames notes, rewrites links across the vault).
S9 · #62 · Move an idea to Script. Blocked by S2, S8.
S10 · #63 · To shoot, Scheduled, Published on the script note. Blocked by S9.
S11 · #64 · Link an idea to its posts. Blocked by S5.
S12 · #65 · Follow Publishing and report in Needs attention. Blocked by S7, S11.

## Tasks
- T1 · S1 · #54 · delegated (parallel units, worktree) · done `552a245`, merged `6fbf812`
- T3 · S3 · #56 · delegated (worktree, parallel with T2) · done `49fd70c`, merged
- T4 · S4 · #57 · delegated (worktree, parallel with T5) · done `a927e5a`, merged
- T5 · S5 · #58 · delegated (worktree, parallel with T4) · done `8bf811d`, merged `3411515`, fix inline (profile today)
- T6 · S6 · #59 · delegated (worktree, parallel with T7, T11) · done `5817c52`, merged
- T7 · S7 · #60 · delegated (worktree, parallel with T6, T11) · done `e1e9760`, merged
- T8 · S8 · #61 · delegated (worktree, parallel with T12) · done `e745a02`, merged `ed79e65`
- T9 · S9 · #62 · delegated (worktree) · done `0c0f616`, merged
- T10 · S10 · #63 · delegated (worktree) · done `74677eb`, merged `21e05af`, wiring fix inline
- T11 · S11 · #64 · delegated (worktree, parallel with T6, T7) · done `bd6eb96`, merged (conflicts with #60 resolved inline)
- T12 · S12 · #65 · delegated (worktree, parallel with T8) · done `8764c01`, merged
- T2 · S2 · #55 · delegated (parallel units, worktree) · done `8814450`, merged `0328dfe`

- T13 · review fixes · delegated (one writer) · `9b44bdb`..`e728a20`, merged `b5fcc4e`

## Log
L1 · 2026-12-21 · /mattpocock-skills:implement-spec 53
L2 · Integration branch created from main bbc0092; glossary, ADR 0001 and this document committed first. Frontier: #54, #55.
L3 · #54 merged: readIdeasSource(folder) → { notes, ideas, scripts, problems } in server/publishing/ideaNotes.ts; shared/ideaStages.ts holds IDEA_STAGES. An idea without a known stage is a problem. Studio 796/796.
L4 · #55 merged: StudioProfile.ideaLake (IdeaLakePaths in shared/setup.ts), STUDIO_IDEAS_* env settings, GET /api/p/<id>/ideas/paths. Open: a Studio-kept profile has nothing to prefill from; a single-file STUDIO_IDEAS gives no ideas folder. Studio 807/807.
L5 · #56 merged: GET /api/ideas (shared/ideaLake.ts types), src/ideas/IdeaLakeView, IdeaBoard, IdeaCard; readIdeasSource({ bodies: true }). Studio 819/819. Frontier: #57, #58.
L6 · #57 merged: IdeaFilters, IdeaShelf, ideaFilter.ts; /api/ideas returns resumeIf and reason. Studio 823/823.
L7 · #58 merged: server/ideas/vaultWriter.ts read(path) → {path, markdown, version(sha256)}, write(path, markdown, version) → ok | changed-outside-studio | not-found, atomic temp+rename; noteEdit.ts edits frontmatter; GET/PUT /api/ideas/note. Gap fixed inline (RED first): routes take the profile's Publishing today for updated. Studio 837/837. Frontier: #59, #60, #64.
L8 · #59 merged: POST /api/ideas → 201 details; 409 name-collision, 400 unknown-section; writer.create(path, markdown) links a temp file, never replaces. Open: an empty section folder is not offered.
L9 · #60 merged: shared/ideaStages.ts stageQuestions(to, from?) → {id,label,kind:'text'}[]; server/ideas/stageChange.ts planStageChange(from, to, answers) → {ok, fields}|{ok:false,error}; POST /api/ideas/stage {path, version, stage, answers?} → IdeaDetails, 400/404/409. Leaving On hold/Discarded removes riprendere_se/motivo. Cards carry no version: a drop reads it first. Studio 856/856. Next: #61.
L10 · #64 merged: GET /api/ideas/post-choices {posts}, PUT /api/ideas/links {path, version, posts}; posts?: string[] on IdeaCard/IdeaDetails; server/ideas/postLinks.ts linkedPosts, POSTS_FIELD. Merge conflicts with #60 in routes.ts and IdeaDetailsPanel.vue kept both sides. Studio 866/866. Frontier: #61, #65.
L11 · #65 merged: server/ideas/followPublishing.ts wraps the Publishing calendar (runs on GET /api/calendar; GET /api/ideas loads the calendar first). Needs attention kinds idea-unreadable, idea-stage. Open for review: a Failed post counts as queued; GET /api/ideas loads the whole calendar; no test for a note changed meanwhile. Studio 873/873.
L12 · #61 merged: writer.change(ops, { vault? }) with {kind:'write'|'move'} ops → {ok, notes, relinked} | name-collision, not-writable, failed (rolled back), changed-outside-studio, not-found; order create → replace → remove, undo in reverse. planStageChange(from, to, answers, path?) → {ok, fields, move?}; sectionMove(path, section). Links: full path ± .md, |alias, \|alias, #heading, embeds, unique bare name, unique path ending; code and Markdown links skipped. Open: app.ts builds the writer without the vault root (routes pass it per call). Studio 887/887. Next: #62.
L13 · #62 merged: stageQuestions kind 'choice' (format: Reel/Carosello); writer op {kind:'create', file, markdown}; planStageChange(..., {scripted?}) → create?: ScriptCreate {format, folder, template, name, title, link:'copione'}; scriptOperation builds copione: "[[path]]"; refusals missing-template, missing-folder (400). An idea already holding copione gets no second script. Open: no tags on the script note. Studio 901/901. Next: #63.
L14 · #63 merged: server/ideas/scriptMove.ts names per stage (Copione, Copione da girare - <d> <mese> - <NN>, Programmato, Pubblicato); back to Script drops registrazione; Idea/Outline/On hold/Discarded leave the script. Gap fixed inline (RED first): app.ts now builds the writer with the vault root and gives followPublishing the profile paths, so automatic moves also move script notes. Studio 917/917. All tickets closed; next: code review.
L15 · Code review (standards + spec) → one fix pass: applyStageChange shared with followPublishing; routes split (requests, ideaView, scriptCreate, noteSave, refuseJsonWrite); no-vault refusal for renames/moves; Published beats Failed; cards carry versions; hook edits the bold lead when it came from there; idea note name follows its stage (Idea - X only at Idea); Settings prefilled from STUDIO_IDEAS* defaults, which no longer make Studio env-managed on their own (behaviour change to report). Glossary Copione shown as Script. Studio 932/932. Next: independent verifier (risk item 1).
L16 · Independent verifier on a copy of the real Spati vault: S1, S6-S12 PASS, S2/S4 PASS from tests; 2 blockers (S3 labelled hook **Gancio** — «…» not read; S5 hook edit turned a CRLF body into LF). One correction batch inline, RED first: labelled lead read and rewritten, edited bodies take the note's line ending. Recheck: both tests GREEN and the real note copy shows its hook. Not blocking (recorded): a bare-name copione is not resolved; symlinked folders are not relinked; reelforge needs the post id without its date. Studio 934/934.
