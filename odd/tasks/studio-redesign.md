# Social Forge Studio redesign
Refresh the existing local Studio UI on `feat/studio-redesign` from `studio-v1` (e3beebd). Delivery is local, ask-on-risk, estimated 1,600–2,400 authored changed lines.
Use Studio Vitest, vue-tsc, Vite and browser checks at phone, tablet and desktop widths. The Engram mirror is pending because this session has no Engram tools.

## Specs
- S1 “la prima cosa che vuoi fare è sempre un'usabilità perfetta” — preserve working flows and make navigation, daily planning and review easier to scan and use.
- S2 “secondo punto deve essere bello” and “se vuoi ti puoi generare tutti gli asset e tutta la roba” — use original local visuals where they help identify the product.
- S3 “Utilizzo la skills che si chiama UI Pro Max, UI UX Pro Max ... per generare un stile e rifare tutta questo studio con uno stile moderno fatto bene.” — use UI UX Pro Max to redesign the existing Studio throughout. Assumption: use the version behind the local 4324 session, preserve English labels, leave data and publishing behavior intact.

## Tasks
- T1 S1–S3 · inline · b7697ef · shared visual system, identity, responsive navigation and area previews.
- T2 S1,S3 · delegated · 855c716 · first run, profiles and settings. Independent setup components.
- T3 S1,S3 · delegated · 13d92d1 · post, candidate and publishing panels. Disjoint panel components.
- T4 S1–S3 · inline · c584537, ecb7ab7, 6a86725 · editorial calendar, agenda, weekly summary, filters and notices. Integrated checks passed.

## Log
- L1 Adesso te sei un product manager molto, diciamo così, rigoroso che sta cercando un attimo di creare questo prodotto che sarà Social Forge, che servirà per la gestione dei social a 180 gradi. Sei anche un ex designer molto, diciamo così, impuntato, vuoi la prima cosa che vuoi fare è sempre un'usabilità perfetta, cioè deve essere ...primo punto, secondo punto deve essere bello. Il bello premia, il bello è una roba che attrae ... e soprattutto puoi anche generare immagini, quindi se vuoi ti puoi generare tutti gli asset e tutta la roba. Utilizzo la skills che si chiama UI Pro Max, UI UX Pro Max ... per generare un stile e rifare tutta questo studio con uno stile moderno fatto bene.
- L2 The process serving port 4324 runs studio-v1. The older main checkout lacks profiles and planning. Use a new branch here without changing that running worktree. Two independent visual units can proceed in parallel. Native review is off globally.
- L3 T1 RED mobile navigation missing (1 failed, 8 passed), then 30 passing shell/setup/profile tests. T2 21 setup/profile tests and T3 26 panel tests passed. Styling uses existing behavior tests and visual checks. Git units total 1,575 changed lines including replacements and tracking. Shared CSS and navigation shipped together locally to avoid a mixed visual system. RDD disabled. No remote delivery.
- L4 T1 and T2 follow-up 880e3db fixed spacing for profile controls on narrow phones. T4 failing checks for agenda, combined filters, disclosure, Today and focus restoration passed after implementation. The calendar replacement stayed with its tests and usage notes to keep view switching and filtering together. Seven implementation commits total 3,061 changed lines including replacements and tracking. RDD disabled/unmanaged for all units.
- L5 Studio passed npm run build, npm run typecheck and npm test -- --reporter=dot (688 tests across 99 files). Local server tests needed permission to bind sockets after a sandbox denial. Chromium checks covered 320, 375, 390, 768, 900, 1024, 1150 and 1440 px without horizontal overflow, including navigation, Escape, setup, settings and detail panels. The isolated demo on port 4325 uses 16 sample posts. No live queue operations or remote publishing.
