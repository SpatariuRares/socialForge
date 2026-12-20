# Studio design: Press desk

Studio is the owner's publishing desk: the place where a post is planned,
approved and sent to the queue, checked a few times a day on a laptop and
on a phone. The design reads like a newspaper desk at deadline: newsprint
paper, black ink, heavy rules, condensed headlines, and one highlighter
yellow that marks what matters now. It is an Operate surface: the
calendar stays familiar and scannable; the voice lives in type, rules and
the single signal colour, not in decoration.

Light, not dark: the owner works in daylight at a desk and on a phone
outdoors; covers and chips read best on paper.

## Tokens

All tokens live in `src/tokens.css`. Components use them by name and never
write a colour of their own (the only literal is `#fff` text on a solid
state or alert fill).

| Token | Value | Use |
| --- | --- | --- |
| `--paper` | `#f2efe6` | The page. |
| `--sheet` | `#fcfbf7` | What sits on the page: days, panels, controls. |
| `--sheet-sunk` | `#e8e4d8` | Days outside the month, code, table heads. |
| `--ink` | `#15130f` | Text, heavy rules, the masthead, published state. |
| `--ink-soft` | `#4a453c` | Secondary text (8.3:1 on paper). |
| `--ink-faint` | `#6b655a` | Tertiary text, planned outlines (5.0:1 on paper). |
| `--on-ink`, `--on-ink-soft` | `#f2efe6`, `#b9b2a3` | Text on ink. |
| `--rule`, `--rule-strong` | `#d6d0c1`, `#a39b89` | Hairlines; chip and control outlines. |
| `--signal` | `#ffd400` | The highlighter: today, the open area, the main action. Always under ink text (13:1). |
| `--signal-soft` | `#fff1a6` | A selected chip, a drop target, a hovered row. |
| `--warn`, `--warn-soft` | `#a8430a`, `#f9e6d3` | Gaps to fill: empty days, quota short, problems, candidates. |
| `--alert`, `--alert-ink`, `--alert-soft` | `#c0221a`, `#8a160f`, `#f8dfdb` | Failed, overdue, load errors, needs attention. |
| `--state-queued` | `#2f3be0` | Queued: solid ultramarine badge. |
| `--state-published` | `--ink` | Published: solid ink badge; Published elsewhere: the same ink as a 1.5px outline on `--sheet-sunk`. Draft and Ready have no colour of their own: Draft a `--rule-strong` outline (its chip dashed `--ink-faint`), Ready a 1.5px ink outline. Failed: solid `--alert`. |
| `--format-reel` / `-carousel` / `-image` | `#c23c15` / `#6a3dd0` / `#0d7480` | The format swatch of a chip, the legend, the top bar of a details panel. |
| `--shadow-panel` | soft ink shadow | The side panel's lift off the grid. |
| `--radius-sm`, `--radius-md` | `3px`, `4px` | Nearly square: paper is cut, not rounded. |
| `--ease`, `--duration` | `cubic-bezier(0.16, 1, 0.3, 1)`, `180ms` | Every transition. |

Every text pair above is at least 4.5:1, the format colours included.

## Type

One family, **Archivo** (variable, weight 100 to 900, width 62% to 125%),
bundled from `@fontsource-variable/archivo/wdth.css`: Studio loads nothing
from the network. The width axis gives three voices from one face:

- **Display** (`font-stretch: var(--stretch-display)`, 68%, weight 850 to
  900, uppercase for titles): the month (`4rem`, `2.75rem` on a phone), an
  area name (`6rem`, `4rem`), the wordmark, the panel titles (`2rem`), and
  every number that is read at a glance (day numbers, week counts, quota,
  issue numbers). Numbers are always `tabular-nums`.
- **Label** (`--stretch-label`, 85%, weight 700 to 750, uppercase,
  letter-spacing 0.06 to 0.1em, 0.625 to 0.8125rem): navigation, section
  heads, weekday heads, legends, state badges and marks, `dt`.
- **Text** (100% width, weight 400 to 650): post names, captions, hooks,
  body copy, buttons.

Fixed rem sizes, no fluid type. Display line-height 0.85 to 1; text 1.2 to 1.45.

## Layout

- **Masthead** (`src/shell/AreaNav.vue`): a sticky ink band, the wordmark
  with its tilted highlighter square, then every area in label type. The
  open area carries a 0.3rem highlighter bar; areas not built carry a
  `Next` tag. Below 900px it stacks: wordmark, then the areas scrolling
  sideways, the open one kept in view.
- **Desk strip** (Publishing): this week's counts in display numerals and
  the mode (`Planning on`, `Scheduling off`, ...) as an ink-outlined tag, above a
  hairline.
- **Notices** (needs attention, problems, load error, cleanup): full-width
  boxes with a 1.5px border in their tone and a label-type heading.
- **Calendar**: the month in display type next to its controls; the grid
  has a 1.5px ink frame, an ink weekday band (the reels rail head in
  highlighter), hairline days, the reels rail behind a 1.5px ink rule.
  Today: a highlighter day number boxed in ink and a 3px ink cap on the
  day. An empty day is hatched in warn (a page column not yet set) with a
  `No post` label. Below 900px the month becomes the agenda with the same
  rules.
- **Chips**: a sheet with a 1px outline (dashed while a draft, red while
  late or failed), the name, a solid format swatch with the icon cut out,
  the time (the default slot in `--ink-faint` on a post not yet queued) and
  the state badge (`StateBadge.vue`, the one badge of the chips, the
  details and the key). Marks (overdue, "Approve by" a day, postponed,
  same theme) are small label-type tags in alert or warn.
- **State key**: under the month, a 3px ink rule, a label-type head and the
  six states in order, each badge beside its one-line meaning on hairline
  rows, three columns (two below 1100px, one on a phone).
- **Next step** (details): right under the title, a 1.5px ink frame on paper
  (alert when failed) with the state badge, a "Next step" label, one
  sentence in text weight 600 and the controls that take the step; the
  step's own action is the panel's one highlighter button (Approve or
  Publish).
- **Side panel**: a sheet over the grid with a 1.5px ink edge and a soft
  shadow, a 6px top bar in the post's format colour (warn for candidates);
  a bottom sheet below 900px, whose top edge is a 1.5px ink rule.
- **Post preview** (`PostPreview.vue`, `SlideViewer.vue`,
  `CaptionPreview.vue`): the whole post on an ink stage, like a proof on a
  light table. Slides at 4:5 snap sideways, with an ink `n/N` counter in
  display numerals, round sheet arrows that turn highlighter on hover, and
  dots (ink for the current slide, alert for a slide with a problem). The
  reel plays at 9:16 with a label-type cover note; the render version ("Rendered ...") sits under the stage in the same label type. A post with two formats
  gets an ink-framed tab row, the open format inverted to ink. A missing
  or unreadable file is a dashed alert box in the slide's place, never a
  blank. The caption sits under a label head over a 1.5px ink rule, folded
  at 125 characters, its counts in display numerals, alert when over the
  limit. The chip carries the post's cover as a 4:5 thumbnail, hidden in a
  chip narrower than 7.5rem.
- **Coming area** (`src/shell/ComingArea.vue`): the area name huge, one line
  on its purpose, a `Coming next` highlighter tag, and the issues that will
  build it as ruled rows (`#15` in display numerals, title, outbound arrow).
  No data, no placeholders.

## Controls

`.button`: ink outline 1.5px on a sheet, label weight 650; hover inverts to
ink with paper text; active nudges 1px down; disabled drops to a
`--rule-strong` outline and faint text. `.button.primary` is the
highlighter action (Approve, Publish, Record, Clean up, Open on Instagram);
hover inverts to ink with highlighter text. One primary action per panel.

Focus: a 2px ink outline with a 5px highlighter halo; on ink surfaces a
highlighter outline. Text selection is highlighter; scrollbars and the caret
use the ink and rule tokens.

## Motion

One authored moment: the highlighter bar under the open area draws in from
the left (260ms). Everything else is a 180ms state change (hover, the panel
sliding in). `prefers-reduced-motion` turns every transition off.

## Adding a screen

A new area screen goes in `src/<area>/` and is opened from `src/App.vue` by
the area's id; mark the area `built: true` in `shared/areas.ts`. Use the
tokens and the three type voices above; start a screen with a display
title, put section heads in label type over a 1.5 to 3px ink rule, and keep
the highlighter for the one thing that matters now on that screen.
