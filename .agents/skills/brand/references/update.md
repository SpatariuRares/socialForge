# Updating a profile's brand

Work in the selected brand project. The sync helper below expects `docs/brand-guidelines.md` and an `assets/` directory in that project. Only use it when the requested update includes its generated tokens. These example paths belong to the brand project and are separate from Studio's UI.

## Brand input

Use the supplied brief and current guidelines.

**Theme Selection:**
- Theme name (e.g., "Ocean Professional", "Electric Creative", "Forest Calm")

**Primary Color:**
- Color name (e.g., "Ocean Blue", "Coral", "Forest Green")
- Hex code (e.g., #3B82F6)

**Secondary Color:**
- Color name (e.g., "Golden Amber", "Electric Purple")
- Hex code

**Accent Color:**
- Color name (e.g., "Emerald", "Neon Mint")
- Hex code

**Brand Mood (for AI image generation):**
- Mood keywords (e.g., "professional, trustworthy, premium" or "bold, creative, energetic")

## Update brand guidelines

Edit `docs/brand-guidelines.md`:

1. **Quick Reference table** - Update color names and hex codes
2. **Brand Concept section** - Update theme name and description
3. **Color Palette section** - Update Primary, Secondary, Accent colors with shades
4. **AI Image Generation section** - Update base prompt, keywords, mood descriptors

## Sync and check the requested tokens

Set `forge` to the absolute Social Forge checkout path. From the brand project, inspect the proposed values using `--dry-run` and run the sync only for the intended profile.

```bash
node "$forge/.agents/skills/brand/scripts/sync-brand-to-tokens.cjs" --dry-run
node "$forge/.agents/skills/brand/scripts/sync-brand-to-tokens.cjs"
node "$forge/.agents/skills/brand/scripts/inject-brand-context.cjs" --json
```

Check the updated palette in both `assets/design-tokens.json` and `assets/design-tokens.css`.

## Color Presets

If user specifies a preset name, use these defaults:

| Preset | Primary | Secondary | Accent |
|--------|---------|-----------|--------|
| ocean-professional | #3B82F6 Ocean Blue | #F59E0B Golden Amber | #10B981 Emerald |
| electric-creative | #FF6B6B Coral | #9B5DE5 Electric Purple | #00F5D4 Neon Mint |
| forest-calm | #059669 Forest Green | #92400E Warm Brown | #FBBF24 Sunlight |
| midnight-purple | #7C3AED Violet | #EC4899 Pink | #06B6D4 Cyan |
| sunset-warm | #F97316 Orange | #DC2626 Red | #FACC15 Yellow |
