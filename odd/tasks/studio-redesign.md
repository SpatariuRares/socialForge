# Social Forge Studio redesign
Refresh the existing local Studio UI on `feat/studio-redesign` from `studio-v1` (e3beebd). Delivery is local, ask-on-risk, estimated 1,600–2,400 authored changed lines.
Use Studio Vitest, vue-tsc, Vite and browser checks at phone, tablet and desktop widths. The Engram mirror is pending because this session has no Engram tools.

## Specs
- S1 “la prima cosa che vuoi fare è sempre un'usabilità perfetta” — preserve working flows and make navigation, daily planning and review easier to scan and use.
- S2 “secondo punto deve essere bello” and “se vuoi ti puoi generare tutti gli asset e tutta la roba” — use original local visuals where they help identify the product.
- S3 “Utilizzo la skills che si chiama UI Pro Max, UI UX Pro Max ... per generare un stile e rifare tutta questo studio con uno stile moderno fatto bene.” — use UI UX Pro Max to redesign the existing Studio throughout. Assumption: use the version behind the local 4324 session, preserve English labels, leave data and publishing behavior intact.

## Tasks
- T1 S1–S3 · inline · in progress · shared visual system, identity, responsive navigation and area previews.
- T2 S1,S3 · delegated · in progress · first run, profiles and settings. Independent setup components.
- T3 S1,S3 · delegated · in progress · post, candidate and publishing panels. Disjoint panel components.
- T4 S1–S3 · inline · pending · editorial calendar, agenda, weekly summary, filters and notices. Check all surfaces together.

## Log
- L1 Adesso te sei un product manager molto, diciamo così, rigoroso che sta cercando un attimo di creare questo prodotto che sarà Social Forge, che servirà per la gestione dei social a 180 gradi. Sei anche un ex designer molto, diciamo così, impuntato, vuoi la prima cosa che vuoi fare è sempre un'usabilità perfetta, cioè deve essere ...primo punto, secondo punto deve essere bello. Il bello premia, il bello è una roba che attrae ... e soprattutto puoi anche generare immagini, quindi se vuoi ti puoi generare tutti gli asset e tutta la roba. Utilizzo la skills che si chiama UI Pro Max, UI UX Pro Max ... per generare un stile e rifare tutta questo studio con uno stile moderno fatto bene.
- L2 The process serving port 4324 runs studio-v1. The older main checkout lacks profiles and planning. Use a new branch here without changing that running worktree. Two independent visual units can proceed in parallel. Native review is off globally.
