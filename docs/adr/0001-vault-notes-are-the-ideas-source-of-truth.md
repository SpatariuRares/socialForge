# Vault notes are the ideas' source of truth, and Studio writes them

The Idea Lake keeps no store of its own: each idea is a Markdown note in the profile's Obsidian vault, and Studio reads, edits, renames and moves those notes (updating the wikilinks that point at them) following the vault's own conventions. The notes were already the working system: they are edited in Obsidian, made by the skills and listed by Dataview indexes. A second store in Studio would need a sync in both directions and would split one idea into two truths.

## Considered Options

- **A Studio-owned store with the vault as an import**: rejected, because ideas keep being written in Obsidian and by the skills, so every import would go stale.

## Consequences

- Studio must save a note only if it has not changed since Studio read it, since Obsidian may be editing the same file.
- Renaming a note means rewriting every `[[wikilink]]` to it across the vault, as Obsidian does.
- The stages, file names and Italian fields of the Spati vault are the model for v1. A profile with other conventions needs new work, not just new settings.
