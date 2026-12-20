# Social Forge Studio

Studio puts the editorial calendar at the center of the workspace. A creator
should be able to check coverage, find the next deadline and open the correct
post without losing sight of the profile in use.

## Visual language

Use the semantic values in `src/tokens.css`. The cool page background holds
white work surfaces. Thin neutral dividers separate days and groups. Reserve
the stronger shadow for floating panels. Indigo marks the active area, today,
selection and primary actions. Amber calls out work to review and red identifies
failures. Always pair status color with text or a recognizable icon.

The folded S and alpine illustration identify Social Forge in the navigation.
The illustration is decorative, stored locally and kept away from post previews.
Use the bundled Archivo family at normal width. Prefer sentence case with
medium-weight labels and clear, tightly spaced headings. Use tabular numerals
for times and totals. Use Lucide icons with accessible names on icon buttons.

## Layout and interaction

- At 1150 CSS pixels and above, keep areas, profile and settings in the
  left rail. On smaller screens the profile stays visible beside the navigation
  toggle. The menu closes on navigation or Escape.
- Keep publishing tools close to the month. Below 900 CSS pixels, show an
  agenda so readers can see the full date and post details without panning.
- Keep forms labeled and show errors beside their controls. Preserve the
  preview and confirmation steps for changes to a profile or the queue.
- Use visible focus, native buttons, generous touch targets and short color
  transitions. Honor reduced motion. Check the narrowest screens with long
  handles, post names, folder names, and a populated calendar.
