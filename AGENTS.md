# Social Forge

- A date expresses editorial intent. Approval makes a post eligible for scheduling. Only an explicit queue operation schedules it. Use fixtures for tests. Changes to live queues, publishing and deployments require explicit authorization.
- For Idea Lake, the vault owns the notes. Preserve concurrent edits and update wikilinks on rename. See [ADR 0001](docs/adr/0001-vault-notes-are-the-ideas-source-of-truth.md).
- For shared formats, check the producers and consumers identified in [contracts](contracts/). Packages must still run independently.
- Studio uses Vue and [CSS tokens](packages/studio/src/tokens.css). Follow existing components for UI changes.
