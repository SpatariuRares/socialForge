---
name: design-system
description: Define or review design tokens, CSS variables and component states. Use slides for presentation design.
argument-hint: "[component or token]"
license: MIT
metadata:
  author: claudekit
  version: "1.0.0"
---

# Design System

For Studio, extend the existing CSS tokens in `packages/studio/src/tokens.css`. Check the consuming components and their states when changing shared values.

## Token Architecture

See [token architecture](references/token-architecture.md) for the full model.

### Three-Layer Structure

```
Primitive (raw values)
       ↓
Semantic (purpose aliases)
       ↓
Component (component-specific)
```

**Example**

```css
/* Primitive */
--color-blue-600: #2563EB;

/* Semantic */
--color-primary: var(--color-blue-600);

/* Component */
--button-bg: var(--color-primary);
```

## Quick Start

Generate CSS for a standalone token file from the repository root.

```bash
node .agents/skills/design-system/scripts/generate-tokens.cjs --config tokens.json -o tokens.css
```

Check how Studio uses tokens.

```bash
node .agents/skills/design-system/scripts/validate-tokens.cjs --dir packages/studio/src/
```

## References

| Topic | File |
|-------|------|
| Token Architecture | `references/token-architecture.md` |
| Primitive Tokens | `references/primitive-tokens.md` |
| Semantic Tokens | `references/semantic-tokens.md` |
| Component Tokens | `references/component-tokens.md` |
| Component Specs | `references/component-specs.md` |
| States & Variants | `references/states-and-variants.md` |
| Tailwind Integration | `references/tailwind-integration.md` |

## Component Spec Pattern

| Property | Default | Hover | Active | Disabled |
|----------|---------|-------|--------|----------|
| Background | primary | primary-dark | primary-darker | muted |
| Text | white | white | white | muted-fg |
| Border | none | none | none | muted-border |
| Shadow | sm | md | none | none |

## Scripts

| Script | Purpose |
|--------|---------|
| `generate-tokens.cjs` | Generate CSS from JSON token config |
| `validate-tokens.cjs` | Check for hardcoded values in code |
| `search-slides.py` | BM25 search + contextual recommendations |
| `slide-token-validator.py` | Validate slide HTML for token compliance |
| `fetch-background.py` | Fetch images from Pexels/Unsplash |

## Templates

| Template | Purpose |
|----------|---------|
| `design-tokens-starter.json` | Starter JSON with three-layer structure |

## Presentations

Use the `slides` skill for deck layouts and copy. For a deck with its own tokens, the optional tools in `scripts/` can search the bundled examples and check the resulting HTML.

```bash
python3 .agents/skills/design-system/scripts/search-slides.py "investor pitch"
```
