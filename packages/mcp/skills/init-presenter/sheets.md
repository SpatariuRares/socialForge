# The presenter's sheets

Each prompt lives in `presenter_prompts` under its heading; a scratch copy is what `{{reelforge}}
image sheets` draws. When the owner wants a change, the section in `presenter_prompts` is
corrected first, so the next sheet starts from it.

| Sheet | Draft name | Reference | Cut |
| --- | --- | --- | --- |
| the base outfit, the first time | `<base outfit>` | none | `{{reelforge}} outfit <sheet> <base outfit>` |
| another outfit | `<outfit>` | the base sheet | `{{reelforge}} outfit <sheet> <outfit>` |
| expression sheet `<n>` | `<base outfit>-expressions-<n>` | the base sheet | `{{reelforge}} expressions <sheet> <base outfit> <n>` |
| mouths of a talking pose | `mouths-<pose>` | `<presenter folder>/<base outfit>/<pose>.png` | `{{reelforge}} mouths <sheet> <base outfit> <pose>` |
| eyelids of a talking pose | `eyelids-<pose>` | `<presenter folder>/<base outfit>/<pose>.png` | `{{reelforge}} eyelids <sheet> <base outfit> <pose>` |

## Outfit (3×2)

"A character sheet of the same character, 3×2 grid, six full-body poses, one per cell, in this
order: <pose: gesture>, …. <look and clothes from `presenter_character` and the outfit>. Flat 2D
style, bold clean outlines, pure white #FFFFFF background, wide white gutters, no text, no shadows
on the ground."

## Expressions `<n>` (3×2)

"A character sheet of the same character as the reference, in the <base outfit> outfit, 3×2 grid,
six half-length portraits, one per cell, in this order: <expression: what the face does>, …. Same
face, hair and clothes as the reference. Flat 2D style, bold clean outlines, pure white #FFFFFF
background, wide white gutters, no text."

## Talking pose `<pose>`: mouths (4×2)

The cells, in order: neutral, closed, small, open / wide, round, fv, empty.

"A 4×2 grid of the same character's head, identical size and position in every cell, wide white
gutters, pure white #FFFFFF background, no text, no shadows. Draw the head exactly as in the
attached pose: same angle, same tilt, same direction of the eyes (not front-facing). Cell 1: the
neutral face of the pose exactly as drawn. Keep exactly the same colors as the attached pose: same
skin tone, same hair color, same clothes colors; do not recolor or relight anything. Cells 2-7
keep the neutral face and change ONLY the mouth: 2 closed (M, B, P), 3 slightly open, 4 open (A), 5
wide with the teeth (E), 6 round (O, U), 7 top teeth on the lower lip (F, V). Cell 8 empty."

A recoloured face is carried into the patches: the colours line matters.

## Talking pose `<pose>`: eyelids (2×1)

"A 2×1 grid of the same character's head, identical size and position in both cells, wide white
gutters, pure white #FFFFFF background, no text, no shadows. Draw the head exactly as in the
attached pose: same angle, same tilt, same direction of the eyes (not front-facing). Cell 1: the
neutral face of the pose exactly as drawn, eyes open. Cell 2: the same face with ONLY the eyes
closed, relaxed, nothing else changed. Keep exactly the same colors as the attached pose: same
skin tone, same hair color, same clothes colors; do not recolor or relight anything. Draw the head
small, centered in its cell, at the same scale as in a 4×2 grid, with plenty of white around it."

Without the scale line the two wide cells get a huge head and the fit fails.
