# Studio

Studio is a local web app that shows an editorial calendar of your posts. It
always runs on your own machine. It shows the current month with the posts of
one project folder, its scheduled folders, the publishing queue and the media
published on Instagram, each post once, on the day its first available date
source gives it (see [Date precedence](#date-precedence)).

Studio runs on its own. The optional [Voice](#voice) area uses Voice Clone
for local audio preparation and synthesis.

## Install

You need Node.js 22.12 or later.

```sh
cd packages/studio
npm install
```

## Run

Start Studio the same way on every system, from `packages/studio`:

```sh
npm start
```

or with the launcher of your system, which runs the same command:

| System | Launcher |
| --- | --- |
| macOS | `./start.sh` in Terminal |
| Linux | `./start.sh` in a terminal |
| Windows | double-click `start.cmd`, or run `start.cmd` in Command Prompt or PowerShell |

The launcher (`scripts/start.mjs`) builds the web app when `dist/` is
missing or older than its sources (the queue contract in `contracts/queue/`
included), then starts the Studio server. It needs
no settings and passes your environment to the server unchanged. Open
http://127.0.0.1:4321: the first time, Studio shows its setup (see
[Set Studio up](#set-studio-up)); after that, the calendar. Stop it with `Ctrl+C`; on
Windows, a launcher that stops on an error keeps its window open until you
press a key.

Studio is organised by area. The sidebar lists every area. On smaller screens, open the navigation menu beside the profile. The areas are the
**Idea Lake** (`/ideas`, see [Idea Lake](#idea-lake)), **Publishing**
(`/publishing`, also the default at `/`), [**Analytics**](#analytics) (`/analytics`) and
[**Voice**](#voice) (`/voice`). **Community** (`/community`), **Research**
(`/research`) and **Distribution** (`/distribution`) are marked `Next`. Each shows what
it will do and links the issues that will build it, with no data. Moving
between areas does not reload the page, and the browser's back button
works.

The calendar opens on the current month; the arrows move to the previous or
next month. **Today** returns to the current month and focuses the current day. Post chips are coloured by format (reel,
carousel, image) with a badge for their state (see [Post states](#post-states));
click one to open its details (see [Post details](#post-details)). The details, a candidate and the list
of candidates open in one side panel that lies over the grid: the grid keeps
its width, so no day or badge is squeezed. Below 900 px wide the month shows
as an agenda list and the panel as a bottom sheet. Fonts, icons and the SVG
favicon are bundled with the app: Studio loads nothing from the network.

Go to **Settings → Profiles → Series** beside the channel handle to create
or edit series, choose their colors, archive them or restore them.
Use **Edit** beside a series to change its name or optional description.
Clear the description and select **Save changes** to leave it blank.
Descriptions stay in this browser for the selected profile, including
through renames and archiving. They never enter post captions.
Renaming updates existing labels. Archiving keeps historical labels while
hiding the series from new assignments. The same section is available from
**Edit**. You can also open `/settings?series=<profile-id>` directly.

Open a post or candidate and choose **Series** to assign or remove its
editorial series. This also works for queued and published posts. The reset
arrow restores the project's label. Series assignments and colors are local
to this browser and profile. They leave the source files, queue and Instagram
unchanged. The separate approval and scheduling controls still act on the
project and only show actions the current state allows.

Open **Colors** beside **Filters** to see the series palette. The month and
agenda assign distinct presets to each group of ten series. Choosing an
occupied color in the group swaps the two. **Automatic colors** restores the
default palette. Cards without a series use the adjustable format colors.

Studio reads series from posts and candidates. To offer the full list from
day one, place a JSON array of series names in `catalogs/<profile-id>.json`
under `packages/studio` and run `npm run build`. The catalog order sets the
initial colors. These files are local to the installation and the build
includes their names in the web app.
An optional `catalogs/descriptions/<profile-id>.json` maps original series
names to default descriptions. Local edits take precedence.

On desktop, **Agenda** switches to the same list available on phones.
**Month** restores the grid. **Filters** combines a title search, format and
post state. **Clear filters** restores every post. The weekly totals and gap
indicators always describe the whole calendar. Expand **Needs attention**
to review warnings. A publication failure expands the list automatically.

The strip above the month sums up the current week (Monday to Sunday): the posts done
(published) and planned (every other state) this week, the target
(`STUDIO_POSTS_PER_DAY` × 7), the reels against the weekly quota,
"Covered until", the last day from today on that holds a post ("nothing
planned" without one), and "Empty days", how many [empty days](#signals)
the horizon holds, across months, up to its last day ("3 until Sat 2 Jan").

### Post details

The details panel shows the post's preview image, its title, its hook, the
first line of its caption, its format, state, date and date source, its
folder, the other sources that know it ("Also in") and the "Open on
Instagram" link. Studio reads them from the post's files:

- the **title** is `title` of the post's `copy.json`, else its `name`, else
  the folder name; the chips use it too;
- the **editorial series** uses the first nonblank string in the current
  `copy.json`, the delivery's `handoff.json` or the matching renders folder's
  `handoff.json`. ReelForge 0.14 adds this optional top-level field, for
  example `"series": "GitHub da salvare"`. An undated candidate can also
  use its rendered handoff. Studio displays the label in the month, agenda,
  candidate lists and details. Older posts without a series need no changes.
  The label does not affect dates, media formats, captions or scheduling.
- the **hook** is `hook` of `copy.json`; the **caption** line is the first
  line of `caption` of `copy.json`, else of `caption.txt` in the post's own
  folder (a scheduled folder) or in its renders folder. A first line that
  opens with the hook (its whole words, case, punctuation and emoji aside)
  is skipped for the next one, so the hook shows once;
- the **slides** of a carousel are its rendered slide files, `post-<n>.jpg`
  or `post-<n>.mp4` (the names ReelForge renders), in the post's own folder,
  else in its renders folder; without them, the length of `slides` of
  `copy.json` (an engine field, not part of the contract, and a lower bound:
  a model can add a cover and a closing slide). A carousel not yet published
  with more than 10 slides shows "over 10 slides: publish by hand" on its day
  and in its details, already while it is planned: the Instagram API
  publishes at most 10 items in a carousel
  (https://developers.facebook.com/docs/instagram-platform/content-publishing/),
  so Studio cannot publish it automatically and offers the
  [plan B export](#plan-b-export). A carousel that
  any source already publishes (a record, a published folder, Instagram, a
  content post in `published`) shows nothing;
- `copy.json` is looked for in the post's own folder, then in the content
  folder's state folders under the same post folder name, or its `<id>`
  without the date (a scheduled `2026-12-21-seed-round` finds
  `approved/seed-round/copy.json`);
- the **preview** is `<renders>/<id>/post-1.jpg` (the first carousel
  slide), else `<renders>/<id>/image.jpg`, with `STUDIO_RENDERS` set. The
  web app loads it from `GET /api/preview?id=<post id>`, the route the
  [candidates](#candidates-for-empty-days) use too: the request names a
  post id only, never a path. The calendar chip shows it as the post's
  cover on its day.

The details panel also previews **the whole post** before it is approved
or scheduled:

- a carousel shows every slide, `post-1` to `post-N` in order, at
  Instagram's 4:5, with the slide number and count; swipe, the arrows or the
  arrow keys move between slides. A slide missing from the numbering, or one
  Studio cannot read, is shown as a problem in its place;
- a reel plays inline. Its cover is the frame at `reel.cover_ms` of
  ReelForge's `handoff.json` in the reel's folder, else the first frame;
- the caption is shown whole, folded after its first 125 characters as
  Instagram's feed does, with its characters and hashtags against the
  limits scheduling checks (2,200 and 30), and a warning above 2,000
  characters, close to the limit;
- a post with both a carousel and a reel shows both, its own format first.
- under the format on show, its render version: "Rendered Sat 19 Dec 2026,
  18:42", the modification time of its newest rendered file in the
  profile's time zone (`renderedAt` of each format in `GET /api/post-media`),
  so it is clear whether the slides shown are the latest render.

The web app reads the post's media from `GET /api/post-media?cf=<folder>&format=<format>`
(one `cf` for the post folder and one for each folder of `alsoIn`) and
loads each file from `GET /api/media?cf=<folder>&file=<name>`. The request
names folders and a rendered file name only (`post-<n>.jpg`, `post-<n>.mp4`,
`reel.mp4`, `image.jpg`), never a path; a file is served only when its real
path, links followed, is inside the folders scheduling trusts (the content,
renders and dated folders and `STUDIO_MEDIA_ROOTS`, see
[Linked ReelForge media](#linked-reelforge-media)). `/api/media` answers
`Range` requests, so a video seeks. With [several profiles](#several-profiles)
both routes live under the profile's prefix (`/api/p/<id>/post-media`,
`/api/p/<id>/media`) and serve only that profile's folders.

### Plan B export

When Studio cannot publish a post automatically, its details offer **Publish
by hand**: a carousel over 10 slides, and a queued item whose last round
[failed](#postponed-and-failed-items), next to its error.

- **Download** a carousel as one ZIP named by the post folder
  (`2026-12-21-skill-github-dicembre.zip`) holding exactly its slides in
  order, numbered `01.jpg`, `02.mp4`, ... `12.jpg`; a reel or an image as its
  file, named the same way (`2026-12-23-harbour.mp4`).
- **Copy caption** puts the whole caption, as the preview shows it, on the
  clipboard with one click.
- After publishing by hand, mark the post as published with its link.

The download is `GET /api/export?cf=<folder>&format=<format>` (the same
`cf` as `/api/post-media`, under the profile's prefix with several
profiles). It reads only through the media reader `/api/media` uses: the
rendered names (`post-<n>.jpg`, `post-<n>.mp4`, `reel.mp4`, `image.jpg`)
whose real path is inside the trusted media roots. A post with a slide
missing from the numbering or outside those roots is refused with 409 and
the problem (`{ "error": "post-5 is missing." }`), and the panel names it
instead of offering the download. The ZIP is stored, not compressed (JPEG and
MP4 are already compressed), and streamed file by file, never held whole in
memory; Studio writes it itself, with no dependency.

Every folder in the API and on the page is relative to the folder it comes
from (`drafts/seed-round`, `scheduled/2026-12-21-seed-round`): Studio keeps
absolute paths to itself.

To use another address, set `HOST` and `PORT`:

```sh
PORT=8080 npm start
```

### Reminders in your calendar

**Reminders**, at the top of Publishing, downloads one iCalendar file with an
event for each Ready, Queued or Failed post from today on; **Calendar reminder
(.ics)** in the details of a post downloads that post alone. A draft has none.

- The title says what to do: `Publish:`, `Publish by hand:` (over 10 slides),
  `Goes out:` (in the queue: the publisher posts it) or `Failed, check it:`.
- The description is the whole caption and nothing else, ready to copy.
- A queued post is at its time, in the profile's time zone; a post with no
  time takes the whole day.

In Google Calendar, on a computer, import it from
[Settings, Import & export](https://support.google.com/calendar/answer/37118).
Studio needs no Google account or key and never writes to your calendar. The
file is a copy: a post moved, unscheduled or published later does not change
the event. Google does not say what a second import does to events already
there, so delete the old ones first; a calendar kept only for these posts
makes that easy.

The file is `GET /api/reminders.ics`, with `?post=<id>` for one post, under the
profile's prefix with several profiles; 404 when no post has a reminder.

## Analytics

The Analytics area reads the `insights.json` beside each post of the
profile's content folder, and the readings of the posts published outside
Studio. It never writes. It has two tabs.

- **Posts**: every post at its latest reading, with totals over the posts
  shown, a format filter and a column to sort by (`GET /api/analytics`).
- **Weekly report**: the posts of one week, Monday to Sunday in the
  profile's time zone. It opens on the last full week; the arrows move one
  week back or forward. Each post shows views, reach, saves, shares,
  interactions, engagement (interactions ÷ reach), follows and, for a reel,
  the average watch time, each beside the account's median and its ratio
  (`×1.5` is 50% above). A ratio 10% or more away from 1 is marked above
  or below. The posts of the week with no reading yet are named apart.

The median of a post is taken over the earlier posts of the same format,
published before that week and read on the same checkpoint day as the post
(day 2, 7 or 28): posts compare at the same age, and a past week reads the
same when newer posts come out. With fewer than three such posts having
that metric there is no median: the value shows alone, and a warning above
the week says how many posts have numbers without one. The brief tells the model to read those numbers alone.

**Copy for AI** copies the week as a Markdown brief for an AI model: what
to analyse (what worked, what did not, what to try next week, tied to the
numbers), each post with its hook, link and a table of value, median and
ratio, then the same report as JSON. Paste it into a chat, or let an agent
read it with the MCP tool `studio_analytics_week`.

`GET /api/analytics/week?week=YYYY-MM-DD` (any day of the week; the last
full week without one) answers `{configured, reason?, report, brief,
problems}`. `report` is `{week: {start, end}, rows, unread}`; each row has
`path`, `format`, `permalink`, `published`, `hook` (first line), `day` (the
checkpoint read), `baseline` (how many earlier posts of the format were read
that day) and `metrics`, each `{value, median?, ratio?, count}`, where
`count` is how many of those earlier posts had that metric. A `week` that is not a
calendar day answers 400.

## Voice

Install [Voice Clone](../voice-clone/README.md#quick-start) once on the Mac
that runs Studio. By default Studio finds the package beside its own folder.
Set `VOICE_CLONE_PACKAGE` to an absolute directory to use a separate install.
Preparation needs FFmpeg. Generation uses VoxCPM2 offline on Apple Silicon.

1. Choose a profile in Studio and open **Voice** at `/voice`.
2. Select up to five recordings (16 MB total). Choose 3–30 seconds in total,
   type the exact words per clip and click **Save voice**. You can also select
   an exported `reference.wav` and `transcript.txt` together and keep noise
   reduction off. Use recordings you have permission to use.
3. Listen to the reference, write up to 300 characters and click **Generate
   voiceover**. **Try another take** changes the seed. Download the WAV before
   you switch profiles, leave the page or generate another take.

Each Studio instance runs one voice job at a time. The server stores only the
prepared reference and transcript with their revision, duration and date in
`voices/` under Studio's app data directory. Treat this folder as private.
The profile ID, account and project together identify a voice. Studio never
falls back to the CLI's default voice. A changed account or project opens a
separate voice. Restoring the same combination restores its saved voice.
Use **Voice → Remove** to erase a reference before unlinking the profile in
Settings. Original files and downloaded WAVs stay where you saved them.

The [worker contract](../../contracts/voice-clone/README.md) describes the
boundary between the interface, the local host and the model.

## Point Studio at a project

Studio reads a project's content folder, laid out as in the ReelForge
post-structure contract: one folder per post under `drafts/`, `approved/` or
`published/`. Set `STUDIO_CONTENT` to that folder (absolute, or relative to
where you run `npm`):

```sh
STUDIO_CONTENT=/path/to/my-page/content npm start
```

If the project renames its state folders (`[states]` of `reelforge.toml`),
set the new names too:

| Variable | Default |
| --- | --- |
| `STUDIO_CONTENT` | none: without it the calendar is empty |
| `STUDIO_STATE_DRAFTS` | `drafts` |
| `STUDIO_STATE_APPROVED` | `approved` |
| `STUDIO_STATE_PUBLISHED` | `published` |

Studio stops at startup if the content folder does not exist.

To try it on the example content of the pinned contract:

```sh
STUDIO_CONTENT=test/contract/example/content npm start
```

### Which posts appear, and on which day

- A published post is dated only by its `publication.json`, which
  `reelforge record` writes in the published state. A published post
  without it is not shown from this source, even if its folder name starts
  with a date; another source (the queue, a scheduled folder) can still
  place it.
- A draft or approved post whose folder name starts with a real date,
  `YYYY-MM-DD-<id>` (the project convention of the contract's
  `layout.json`), appears on that date as a `planned` post, once per format
  of the `formats` of its `copy.json` (date source "folder name"). A folder whose
  prefix is not a real day (`2026-13-40-x`), or a dated post whose
  `copy.json` names no format, is not placed on any day: it is listed in
  `problems` of `GET /api/calendar`, with the reason. A folder name that
  does not start with `YYYY-MM-DD` is undated: it is not shown, and can be
  a [candidate](#candidates-for-empty-days).
- `handoff.json` and `delivery.json` are never read as a date source.
- A `publication.json` that breaks the contract is skipped with a warning in
  the server log.
  Its `url` must be a `/p/`, `/reel/` or `/tv/` permalink, as the contract
  says. Instagram media links under `/reels/` are matched by shortcode.
- A post published in several formats shows once per format. Each entry
  shows the post name (`name` of `copy.json`, else the folder name), its
  format and its state.

## Scheduled folders named by date

Some projects keep their scheduled posts outside the contract, in folders of
subfolders named `YYYY-MM-DD-<id>` (for example `out/reels/scheduled/`).
Studio can show them too: set `STUDIO_DATED_FOLDERS` to a comma-separated
list of `<format>=<folder>`, where format is `reel`, `carousel` or `image`
and each folder is absolute or relative to where you run `npm`:

```sh
STUDIO_DATED_FOLDERS=reel=out/reels/scheduled,carousel=out/carousels/scheduled npm start
```

| Variable | Default |
| --- | --- |
| `STUDIO_DATED_FOLDERS` | none: no scheduled folders are read |

- Each subfolder `YYYY-MM-DD-<id>` appears on that date as a `planned` post
  of the folder's format, named `<id>` (or the title of its `copy.json`, see
  [Post details](#post-details)). Files and hidden folders are ignored.
- A configured folder is named by its own folder name in `cf` and in
  `problems`, never by its absolute path: `out/reels/scheduled` gives
  `scheduled/2026-12-21-x`. When two configured folders have the same name,
  parent folders are added until they differ (`reels/scheduled`,
  `carousels/scheduled`).
- An entry `<format>:<state>=<folder>` declares the state of its posts:
  `planned` (the default, the same as `<format>=<folder>`) or `published`,
  for a folder of posts already out:

  ```sh
  STUDIO_DATED_FOLDERS=carousel=out/carousels/scheduled,carousel:published=out/carousels/published npm start
  ```

  A post of a `published` folder shows as `published` on its prefix date
  and counts as published for [overdue posts](#needs-attention) and the
  reel quota. Its date is still a folder-prefix date (step 4 of
  [Date precedence](#date-precedence)): a recorded publication, Instagram
  or the queue wins when one of them knows the post. Studio stops at
  startup on any other state.
- A subfolder whose name does not start with a valid date (`2026-13-40-x`,
  `2026-1-5-x`, `notes`) is not placed on any day: it is listed in
  `problems` of `GET /api/calendar`, with the reason. So is a configured
  folder that does not exist.
- Studio stops at startup if an entry has no known format.
- When the same post is also recorded or queued, that date wins: see
  [Date precedence](#date-precedence).

Whatever a source cannot place, it reports in `problems` instead of
guessing a date; the calendar page lists them above the month, under "Not
placed on the calendar", in a notice you can dismiss. It lists the first 3
and the rest behind "Show all"; once dismissed it stays hidden on reload
(in the browser's `localStorage`) until the list of problems changes.

## Date precedence

A post can appear in several sources. It shows once per format, and the
first available date wins:

1. `publication.json`, the recorded publication;
2. Instagram, only for an off-plan post (a media no known post matches);
3. the queue `at` (with its time of day);
4. the `YYYY-MM-DD` prefix of a folder name: a draft or approved post of the
   project, or a scheduled folder.

A post with none of these dates is not shown. `handoff.json` and
`delivery.json` are never a date source. A day can hold several posts.

**How a post is identified across sources.** Two entries are the same post
when they have the same format and their post folders match. The post
folder is the last segment of `cf`: `published/<folder>` in the project, the
queue item's `cf`, `<state folder>/<folder>` for a dated draft or approved
post, `<configured folder name>/<folder>` for a scheduled folder.
Folders match when they are equal, or when one is a scheduled folder
`YYYY-MM-DD-<id>` and the other is `<id>`. Two scheduled folders with the
same `<id>` and different dates stay two posts, and a queue item without a
`cf` matches nothing. Entries of the same source are never merged.
Instagram media are matched afterwards by media id and permalink (see
[Instagram published media](#instagram-published-media)); a matched post
keeps the date of its own source, so Instagram dates only off-plan posts.
Planned posts (scheduled folders, queue items without a recorded media id)
are never matched to a media by day alone.

**The calendar id of a post.** Each entry of `GET /api/calendar` has an `id`
unique on the calendar: `<cf>#<format>` for a post folder (a dated folder,
a project post, an Instagram media), `queue#<item id>` for a queue item.
`shared/postIdentity.ts` is the only code that builds or reads these ids,
along with the folder rule above (`samePost`), the content id of a `cf` (its
post folder without the `YYYY-MM-DD-` date) and the dated folder name
`YYYY-MM-DD-<id>`. After a reload the open post is found again by the same
rule in the browser and on the server: the post with the same id, else the
post of the same format that lists the open one in `alsoIn`, or that the open
one listed (the queue item of a scheduled post takes its place, and back).

The kept entry takes the id, `cf`, name, state, date and time of the winning
source, plus the media id and permalink another source knows (so the queue's
`published.json` still matches its media). Each post says where its date
comes from: `dateSource` in `GET /api/calendar` (`publication`, `instagram`,
`queue` or `folder`), shown as "Date source" in the post's details
(publication.json, Instagram, queue or folder name). The entries that lost
are listed in `alsoIn` (`[{ "dateSource", "cf" }]`) and under "Also in" in
the details; candidates for empty days leave out their folders too.

## Post states

Every post is in one of these states, named the same on its chip, in its
details, in the key under the month and in Needs attention
(`shared/postStates.ts`). A date on the calendar is only the editorial
intent: nothing goes out until **Publish** puts the post in the queue.

| State | Meaning | Next step on the post |
| --- | --- | --- |
| Draft | The content is still being made. | **Approve** (when the post offers it, see [editing](#edit-the-calendar)); "Approve by Mon 21 Dec" when its day is close (draft soon); **Remove from calendar** |
| Ready | Approved, on its day, not in the queue yet. | **Publish** (the schedule control), **Return to draft** or **Remove from calendar**; "Connect the queue in Settings" without a queue; **Publish by hand** for a carousel over 10 slides |
| Queued | In the queue: the publisher posts it at its time. | **Move** or **Unschedule** |
| Published | Out on Instagram, through the queue or recorded. | **Open on Instagram** |
| Published elsewhere | Out on Instagram, published outside Studio. | **Open on Instagram** |
| Failed | The publisher could not post it; the next round tries again. | **Move** or **Unschedule** |

A post is Failed when the latest publisher round failed it, Published
elsewhere when it was found only on Instagram (off-plan) or a source marks
it `publishedElsewhere`, Published when a source publishes it or its content
is in `published`, Queued when it is in the queue, Ready when its content is
in `approved`, and Draft otherwise. The details open on the post's title, its
state and its next step, with the controls that take it. A Queued chip shows
its queue time; a Draft or Ready chip shows the first suggested time of
`STUDIO_SCHEDULE_TIMES`, faint, as its default slot, which the details name
"(default slot)" and Publish proposes, with or without a queue (`slotTimes`
in `GET /api/calendar`). A profile made in Settings has its **Publish
times** (12:30 and 18:30 unless changed); an environment setup takes
`STUDIO_SCHEDULE_TIMES`. With no time at all the chip shows none and the
details say "no time set".

- **No queue connected**: a Ready post still shows the day, the time and the
  publishing options; only **Publish** is disabled, with "Publish needs the
  queue: Connect the queue in Settings", a link to the profile's form
  (`/settings?edit=<profile id>`). The options prepared there are kept in
  this browser (localStorage, per profile and post) until the post is
  scheduled, and follow the post when it moves to another day or spends a
  while in the queue, since they are kept by content id and format: nothing is written in the project before Publish, and the queue
  item holds them after. Another browser does not see them.
- For a **carousel over 10 slides**, export the ZIP, copy the caption and post
  by hand. With Instagram connected, Studio checks for a matching post
  automatically. Without Instagram, use **Mark as published** after export.

## Readiness of scheduled posts

A post's release state (planned, queued, published) says when it goes out;
its readiness says how far its content has come. When `STUDIO_CONTENT` is
set, each post on the calendar whose folder is the same post as a folder of
`drafts/`, `approved/` or `published/` (matched as in
[Date precedence](#date-precedence): `YYYY-MM-DD-<id>` matches `<id>`,
through `cf` or any `alsoIn` folder) gets that state as `readiness` in
`GET /api/calendar`: `draft`, `approved` or `published` (published first,
then approved, when several match). The readiness gives a planned post its
[state](#post-states): Draft, Ready or Published. A post that matches no
content folder has no readiness.

## Needs attention

`GET /api/calendar` returns an `attention` list, shown above the month
under "Needs attention" when it is not empty. Studio only reports: it
changes nothing.

- **Overdue**: a post dated before today that is not published: not
  recorded (`publication.json`), not published by the queue
  (`published.json`), whose content post is not in `published` (a post
  moved there by hand, without `publication.json`, is published), not in a
  `published` dated folder (even when another source wins its date), and
  not matched to an Instagram media. The post
  gets `overdue: true` and an "overdue" badge.
- **Draft soon**: a post not yet published whose readiness is `draft` and
  whose date is today or up to 3 days later. The post gets
  `draftSoon: true`; its chip and Needs attention ask to "Approve by" its
  day (`Approve by Mon 21 Dec`).
- **Broken link**: a symbolic link that points to nothing, among the
  entries of each `STUDIO_DATED_FOLDERS` folder and of `STUDIO_RENDERS`, and
  one level down (inside each post folder). The path is named as the
  configuration names the folder.
- **Published twin**: a post of a `published` dated folder whose content
  post is still in `approved`: the content was published but not moved.
- **No theme**: with `STUDIO_IDEAS` set, each post from today to the end of
  the [horizon](#signals) that the ideas source gives no theme, once per
  post folder. The page gathers them in one line, "2 posts without a theme:
  ...", so that no same-theme flag is not read as every post checked. Not
  listed when the ideas source cannot be read.
- **Over 10 slides**: a carousel not yet published, from today to the end of
  the horizon, with more than 10 slides (see [Post details](#post-details)):
  Studio cannot publish it automatically; export it from its details and
  publish it by hand (see [Plan B export](#plan-b-export)).

- **Idea stage**: an idea of the [Idea Lake](#following-publishing) whose
  stage disagrees with its linked post, left as it is, with both: "the idea
  is Published, but its post "Orbit" is Ready: ...". By the note's path.
- **Unreadable idea**: a note of the profile's Ideas folder Studio cannot
  read (a frontmatter not closed, an idea without `stato` or with an
  unknown one), with the reason. Listed before the idea stages.
- **Media not found**: a recorded publication with no single verified
  Instagram media of the account and format at its permalink (see
  [Media of recorded posts](#media-of-recorded-posts)), with the reason, by
  its `insights.json` path. Nothing is written. Listed last.

- **Skipped**: a queue manifest entry the publisher skips every round (see
  [the queue](#point-studio-at-the-publishing-queue)), with its id, its day when its `at`
  can be read, and the reason. Listed first.

Items come in this order, posts by date. Each is
`{ "kind", "post"?, "date"?, "path"?, "message" }`, with `kind` one of
`queue-skipped`, `overdue`, `draft-soon`, `broken-link`, `published-twin`, `no-theme`,
`over-10-slides`, `idea-unreadable`, `idea-stage` and `post` the id of the
post concerned (the idea items name the note in `path`, relative to the Ideas
folder). Today is this
machine's date.

## Signals

The calendar flags two planning signals on whatever posts it shows, from any
source. They are indicators, not errors.

- **Empty days**: each day of the horizon that holds fewer posts than the
  target is highlighted, with "No post" or the count ("1 of 2 posts"). The
  horizon runs from today to the later of the last scheduled day and today
  + `STUDIO_HORIZON_DAYS`, so the days after the last post are flagged too.
  Days before today are never flagged. `signals` of `GET /api/calendar`
  serves `horizonDays`, `horizonEnd` (the last day checked) and
  `coveredUntil` (the last day from today on that holds a post).
- **Weekly reel quota**: next to each week of the grid (Monday to Sunday),
  the Reels column shows the reels of that week against the quota (1/2,
  read out as "Reels this week: 1 / 2").
  Only the current week is tinted orange when below the quota, nothing
  more; a future week shows its count ("2 to go") in a neutral tone, since
  it still has time, and a past week stays neutral ("past week").

Repeated formats are not flagged.

| Variable | Default |
| --- | --- |
| `STUDIO_POSTS_PER_DAY` | `1`: the target of posts per day, 1 or more |
| `STUDIO_REEL_QUOTA` | `2`: the soft target of reels per week, 0 or more |
| `STUDIO_HORIZON_DAYS` | `14`: days after today always checked for empty days, 0 or more (0: up to the last scheduled post only) |

```sh
STUDIO_POSTS_PER_DAY=2 STUDIO_REEL_QUOTA=3 npm start
```

Studio stops at startup if any of these values is not a whole number in range.

## Point Studio at the publishing queue

Studio can also show the posts waiting in a publishing queue, for one
account. Set `STUDIO_QUEUE` to a folder (absolute, or relative to where you
run `npm`) that holds a copy of the queue's files:

- `manifest.json`: the queued items (none yet when it is missing);
- `published.json`, optional: the publication outcomes;
- `reports/<at>.json`, optional: the publisher's round reports (see below).

```sh
STUDIO_QUEUE=/path/to/my-page/queue npm start
```

| Variable | Default |
| --- | --- |
| `STUDIO_QUEUE` | none: without it the queue is not read |

The files follow the queue contract in
[`contracts/queue/`](../../contracts/queue/README.md), shared with the
publisher, with a schema and examples for each file.

The manifest is `{ "version": 1, "items": [...] }`. Each item has `id`,
`kind` (`reel` or `post`), `at`, `name`, `cf`, `caption`, `files` and
`keys`, and optionally `options`, its publishing options (see
[Publishing options](#publishing-options)). The calendar uses all but
`caption` and `keys`:

- The day and time come from `at` only, an ISO 8601 moment with its offset
  (`2026-12-21T12:30:00+01:00`), read in that offset; the calendar shows
  the time next to the format. The `id` and `name`
  keep the day the item was queued with, so Studio never reads a date from
  them.
- A `reel` shows as a reel; a `post` shows as a carousel with 2 or more
  files and as an image with one.
- `cf` is the post folder; it is empty on the calendar when the item has
  none (`null`).
- An item is read with the queue contract's own parser and item rules
  (`contracts/queue/manifest.ts`), the ones the publisher uses: an empty
  caption or one over 2,200 characters, too many files or keys, or invalid
  options make an item invalid for both. An invalid item is skipped with a
  warning in the server log, never shows as Queued, and is listed in
  [Needs attention](#needs-attention) as **Skipped**, with the reason.

`published.json` maps an item id to its outcome,
`{ "version": 1, "items": { "<id>": { "media": "<media id>", "permalink": "<url>" } } }`
(`permalink` optional). Studio also reads the legacy form the publisher no
longer writes, the same map without a version,
`{ "<id>": { "media": "<media id>", "permalink": "<url>" } }`. An item listed there shows as `published`, with its media id
and permalink: the post's details show the media id and an "Open on
Instagram" link to the permalink (the media id alone when there is none). The others show as `queued`. A `published.json` that is not
a JSON object, or has a version other than `1`, is ignored with a warning.

Studio stops at startup if the queue folder is missing, or if the manifest
has a version other than `1`. A folder with no `manifest.json` yet is an
empty queue: the first scheduled post creates it.

### Postponed and failed items

Studio also reads the round reports of the last 48 hours (at most the 50
most recent), `reports/<at>.json`. For each queued item that is not in
`published.json`, the latest of them that mentions it decides:

- **postponed**, with its reason: `limit` (over the content publishing
  limit), `processing` (the reel is still processing), `spacing` (too close
  to another publication) or `quiet-hours`. The chip shows `postponed:` and
  the reason;
- **failed**, with its error: the chip shows `failed` (the error on hover);
- published, or found already published: nothing to show.

The item stays `queued` on its day, the details say what the round did and
that the next round tries again (a failed item also offers the
[plan B export](#plan-b-export) next to its error), and **Needs attention** lists the failed
items, then the postponed ones. A reel whose container Meta reports
`PUBLISHED` while the reel is not on the profile fails every round with the
reason `container-kept` (Studio reads that reason, never the text of the
error): Needs attention says to check the reel on Instagram, then remove the item's entry
from `containers.json` in the private bucket by hand so the next round
creates a new container. A report Studio cannot read (not JSON, a version
other than `1`) shows in the problems; the others still count.

### Read the queue on R2

When the R2 variables of [Schedule on R2](#schedule-on-r2) are set, the
calendar reads `manifest.json`, `published.json` and `reports/` from the
private bucket instead of the `STUDIO_QUEUE` folder, with the same rules,
on every load. Without them the R2 source is skipped and `STUDIO_QUEUE`
works as above. On R2 nothing stops Studio: a bucket without a manifest yet
is an empty queue, and an R2 error, or a manifest Studio cannot read, shows
in the problems with the bucket and file concerned, never with the
credentials. Listing the reports needs Object Read on the private bucket,
which the token of Schedule on R2 already has.

## Schedule a post

With `STUDIO_QUEUE` and `STUDIO_CONTENT` set, Studio can also write to the
queue: the `STUDIO_QUEUE` folder is then the local queue store. Create the
folder once; the first scheduled post writes its `manifest.json`:

```sh
mkdir -p /path/to/my-page/queue
STUDIO_CONTENT=/path/to/my-page/content STUDIO_RENDERS=/path/to/my-page/out \
  STUDIO_QUEUE=/path/to/my-page/queue STUDIO_SCHEDULE_TIMES=12:30,18:30 npm start
```

The header then says "Scheduling on" instead of "Scheduling off". The details
panel of an approved post (its content is in `approved`), in one of its
formats, shows a **Publish** control: a day, a time (the default slot first), and the free slots of
the next 7 days at the configured times (a slot that is past, taken or that
would raise a warning is not suggested). Each slot is checked as soon as it
is chosen; the problems and the warnings show before **Publish** confirms,
and a problem keeps it disabled. A queued item that has not gone out shows
**Unschedule** instead, which removes it from the manifest with its files.
Unschedule refuses an item `published.json` records, and an item
`containers.json` lists (in the queue folder, or the private bucket on R2):
the publisher is processing that reel. A `containers.json` Studio cannot read
(not JSON, a version other than `1`) refuses every unschedule, since Studio
cannot tell which items are being processed.

A queued item that has not gone out also **moves**: drag it to another day on
the calendar (it keeps its time), or pick a day and a time in its details and
**Move**. A move unschedules and schedules again as one action: the scheduling
checks run for the new slot first (the item itself does not take the slot,
nor count for the spacing or as already queued), then the item gets its new
`at` in one conditional write of `manifest.json`, keeping its id and its place.
On a conflict Studio reads the queue again and retries once, then refuses; the
item is never lost or written twice. Its uploaded files are reused when the
rendered files have not changed (same names and bytes; on R2 the file's ETag
is the MD5 of its bytes); otherwise the new files are uploaded first and the
old ones removed only after the write. Move refuses what Unschedule refuses (a
published item, one `containers.json` lists, an unreadable `containers.json`),
and a slot the checks block; the reason shows on the calendar and the post
stays where it was. The caption stays the queued one.

Scheduling copies the post's rendered files into the store and adds the item
to `manifest.json`: it changes no file of the project. The files are the ones
ReelForge renders, in the post's renders folder (`STUDIO_RENDERS/<post id>/`,
or the post's own folder when it has them): `reel.mp4` for a reel,
`image.jpg` for an image, `post-1.jpg` to `post-N.jpg` (or `post-N.mp4`) for a
carousel, in that order. The publisher sends an `.mp4` slide as a video child
of the carousel. A carousel with a single slide goes out as an image, so a
single `post-1.mp4` is a problem: schedule a video as a reel. The caption is `caption` of `copy.json`, else
`caption.txt`. In the store they go under `files/<random>/<post id>-<file>`,
the item's `keys`; its `files` are their `file://` URLs. The item id is
`<day of the slot>-<post id>-<format>`.

### Publishing options

Before scheduling, the post details set the options the publisher sends to
Meta ([IG User Media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media)),
saved as `options` of the queue item and shown on the queued post:

- **Alt text** for each image of a carousel and for a single image (up to
  1,000 characters). A video slide and a reel take none.
- **Collaborators**: up to 3 Instagram usernames (an `@` is dropped).
- **Location**: the id of a Facebook Page with location data. Meta finds
  places only through Pages search, which needs Facebook Login, and the
  publisher uses Instagram Login: so Studio takes the id, not a name.
- Reel: the **cover frame** in milliseconds, by default `reel.cover_ms` of
  ReelForge's `handoff.json`; and **share to feed**, on unless turned off.
  A cover image (`cover_url`) is in the contract and the publisher sends it,
  but Studio does not set one yet: ReelForge renders none.

Blank fields are left out; an item with no options is written as before.
Options that are not valid refuse the schedule with the reason. They stay
with the item when it moves; changing them is unschedule, change, schedule
again, as for the caption.

### Linked ReelForge media

Studio follows links to directories when checking the slot and checks the
files again when you confirm. Each media file must be a regular file.
By default, media must resolve inside a configured
content, renders or dated folder. If the renders directory links to other
delivery folders, set `STUDIO_MEDIA_ROOTS` to those specific absolute
directories. Separate multiple paths with `:` on macOS and Linux or `;`
on Windows. Empty entries and relative paths are invalid. Leave the variable
unset when the default folders suffice.

For example, a project can keep `content/approved/harbour-lights` and use
`out/reel/programmati/2027-03-05-harbour-lights` to place the Reel on the
calendar. If `.reelforge-renders/harbour-lights` still points into
`out/reel/bozze`, add these settings to the selected queue configuration
before starting Studio from this package.

```sh
page=/absolute/path/to/my-page
export STUDIO_CONTENT="$page/content"
export STUDIO_RENDERS="$page/.reelforge-renders"
export STUDIO_DATED_FOLDERS="reel=$page/out/reel/programmati"
export STUDIO_MEDIA_ROOTS="$page/out/reel/bozze"
```

On Windows an ordinary user can create a symbolic link only with Developer
Mode on, so a render link there may be a **junction**, which always holds an
absolute path. Studio follows a junction, or any absolute render link, only
when its real path is inside the trusted folders (the content, dated and
draft folders); a relative link is followed as before. When moving a dated
post rewrites its render link and Windows refuses a symbolic link, Studio
writes a junction to the new folder instead. Render links are made on each
machine: a repository checked out on Windows does not carry them.

Rendered files are read by their exact lower-case names (`post-1.jpg`,
`reel.mp4`, `image.jpg`) on every system. A file named `POST-1.JPG` shows
no preview and scheduling refuses it, naming the file to rename, also on
macOS and Windows, whose disks would open it.

Only include directories whose media you trust for upload. Additional roots
grant access to linked media for scheduling only. They neither add posts to
the calendar nor approve drafts. A local queue is useful for testing with
the R2 variables unset. When configured, R2 takes precedence over that queue.

### Schedule on R2

To queue posts for the [publisher](../publisher/README.md), point Studio at
the two R2 buckets of its one-time setup. When the four bucket settings
below are set, scheduling writes to R2 instead of the `STUDIO_QUEUE` folder;
when none is set, the local folder is used. Setting only some of them stops
Studio at startup, naming the missing ones. The two access keys are best
entered once in Studio, which keeps them in the system's credential store
([R2 keys](#r2-keys)); the variables still work, for one session.

| Variable | Value |
| --- | --- |
| `STUDIO_R2_ACCOUNT_ID` | your Cloudflare account id |
| `STUDIO_R2_ACCESS_KEY_ID` | optional, see [R2 keys](#r2-keys): the access key id of an R2 API token with Object Read & Write on both buckets |
| `STUDIO_R2_SECRET_ACCESS_KEY` | optional, with the one above: its secret access key |
| `STUDIO_R2_PUBLIC_BUCKET` | the public bucket, for the media files |
| `STUDIO_R2_PRIVATE_BUCKET` | the private bucket, for `manifest.json` and `published.json` |
| `STUDIO_R2_PUBLIC_URL` | the `https://` custom domain of the public bucket (`https://media.example.org`) |
| `STUDIO_R2_PRIVATE_JURISDICTION` | optional: the jurisdiction the private bucket was created in (`eu`) |
| `STUDIO_R2_PUBLIC_JURISDICTION` | optional: the same for the public bucket |

```sh
export STUDIO_R2_ACCOUNT_ID=... STUDIO_R2_ACCESS_KEY_ID=... STUDIO_R2_SECRET_ACCESS_KEY=...
STUDIO_CONTENT=/path/to/my-page/content STUDIO_RENDERS=/path/to/my-page/out \
  STUDIO_R2_PUBLIC_BUCKET=social-forge-media STUDIO_R2_PRIVATE_BUCKET=social-forge-queue \
  STUDIO_R2_PUBLIC_URL=https://media.example.org STUDIO_SCHEDULE_TIMES=12:30,18:30 npm start
```

Studio sends the keys to R2 only as request signatures and never prints
them, in its logs, its errors or its answers.

#### R2 keys

Studio takes a profile's two R2 keys from, in this order:

1. `STUDIO_R2_ACCESS_KEY_ID` and `STUDIO_R2_SECRET_ACCESS_KEY` in the
   environment (suffixed with the profile id with [several
   profiles](#several-profiles)), for this session only;
2. the system's credential store, where keys entered in Studio are kept;
3. nowhere: scheduling is off, and Publishing shows **Scheduling is off:
   connect the queue**.

To make the keys (the notice links to both pages, opening in a new tab):

1. Open [R2 in the Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/r2/overview)
   and choose **Manage** next to **API Tokens**, then create an API token.
2. Give it **Object Read & Write**, scoped to the profile's two buckets
   (`STUDIO_R2_PRIVATE_BUCKET` and `STUDIO_R2_PUBLIC_BUCKET`; the notice
   shows their names).
3. Copy the **Access Key ID** and the **Secret Access Key**: Cloudflare
   shows the secret only once ([Cloudflare's guide](https://developers.cloudflare.com/r2/api/tokens/)).

To enter them, open Studio on this machine, type the access key id and the
secret access key in that notice and press **Test and save**. Studio lists
both buckets with them (a list under `_studio_check_`, which reads no
object). If R2 refuses either bucket, nothing is saved and the notice says
which bucket answered what. If both answer, Studio keeps the keys and
connects scheduling at once: no restart, and every later start reconnects
with no prompt. The fields are emptied after each try, and no answer of
Studio ever holds a key.

Where the keys are kept, one entry per profile (service
`social-forge-studio`, account `<profile>:r2`):

| System | Store | To see or delete the entry by hand |
| --- | --- | --- |
| macOS | Keychain (login keychain) | Keychain Access, search `social-forge-studio` |
| Windows | Credential Manager | Control Panel, Credential Manager, Windows Credentials |
| Linux | Secret Service (GNOME Keyring, KWallet), through libsecret's D-Bus API | Seahorse (Passwords and Keys), search `social-forge-studio` |

Once connected, the desk strip shows **Keys in the Keychain** (or the store
of your system). Open it to **Replace keys** (the new ones must pass the
same test, else the kept ones stay) or **Remove keys**, which forgets them
and turns scheduling off until you connect again. Keys from the environment
show as **Keys from the environment**, for this session only: unset the
variables and restart to keep keys in the store instead.

On Linux Studio uses Secret Service only, never the kernel keyring, which
lives in memory and forgets the keys at reboot. On a box with no Secret
Service (a headless server, a container, an SSH session without a D-Bus
session bus), Studio says **Scheduling is off: no credential store** with
the reason, and the startup log says it too. Give the keys in the
environment there, for each session:

```sh
STUDIO_R2_ACCESS_KEY_ID=... STUDIO_R2_SECRET_ACCESS_KEY=... npm start
```

Key entry (`POST /api/credentials` with `{ "accessKeyId", "secretAccessKey" }`,
`POST /api/credentials/remove` with `{}`) answers only Studio's own page on
this machine, with the same checks as [the scheduling
API](#the-scheduling-api). `GET /api/credentials` says where the keys come
from (`source`: `env`, `store` or `none`), whether scheduling is
`connected`, the store's `name` (and `reason` when it cannot be used) and
the bucket names; never a key.

Scheduling uploads each file to the public bucket under a new random segment,
`<random>/<post id>-<file>` (the item's `keys`), with
`Cache-Control: public, max-age=31536000, immutable` and its type
(`image/jpeg`, `video/mp4`); the item's `files` are
`STUDIO_R2_PUBLIC_URL/<key>`. Then it adds the item to `manifest.json` in the
private bucket with a conditional write on the manifest's ETag (`If-Match`,
or `If-None-Match: *` when there is no manifest yet). If another writer
changed the manifest in between, R2 refuses the write: Studio removes the
files it uploaded, reads the manifest again, runs the checks on it, and tries
once more, else refuses. If the manifest write fails for any other reason,
the uploaded files are removed too. Unscheduling removes the item with the
same conditional write, then its files.

### The checks

The same checks run for every store. A **problem** blocks the scheduling:

- the post is not approved;
- it is already published, or already queued, in the same format;
- a rendered file is missing;
- the slides are not `post-1` to `post-N` in order, or more than 10;
- the only slide is a video (`post-1.mp4`): one file goes out as an image;
- the caption is empty, longer than 2,200 characters or has more than 30
  hashtags;
- the slot is in the past;
- the slot is taken by another item (the same moment, in any offset);
- (unschedule, move) the item is published, or the publisher is processing it: it
  has an entry in `containers.json`.

A **warning** only informs:

- another item is within the spacing;
- the slot is in the quiet hours, read in the slot's own offset.

There is no rule on the order of a reel and its own carousel.

Day and time are those of this machine; the item's `at` carries its offset
(`2027-03-05T18:30:00+01:00`).

| Variable | Default |
| --- | --- |
| `STUDIO_SCHEDULE_TIMES` | none: the times of day suggested, comma-separated `HH:MM` (without them no slot is suggested). For an environment setup; a profile made in Settings uses its Publish times |
| `STUDIO_SCHEDULE_SPACING_MINUTES` | `120`: another item closer than this gives a warning, 0 or more |
| `STUDIO_READING_SCHEDULE` | `2-7-28`: when the Insights collector reads the posts, `2-7-28` (2, 7 and 28 days) or `1-3-7` (24 hours, 72 hours and 7 days); another value stops the profile. For an environment setup; a profile made in Settings uses its reading schedule |
| `STUDIO_QUIET_HOURS` | none: a window `HH:MM-HH:MM` that gives a warning; it can run past midnight (`22:00-07:00`). It is read in the profile's time zone (`STUDIO_TIMEZONE`), UTC without one, as the publisher reads `PUBLISH_QUIET_HOURS` in `PUBLISH_TIME_ZONE` |

The spacing and quiet-hours warnings use the publisher's own rules
(`contracts/queue/pacing.ts`): set the same window and time zone on both
sides and a slot Studio does not warn about is one the publisher does not
postpone for them.

Studio stops at startup if any of these values cannot be read.

### The scheduling API

The server answers these routes only with scheduling on, and only to a
request from this machine that sends JSON, addressed to `127.0.0.1`,
`localhost` or `[::1]` on Studio's port, with no Origin or an Origin from
that same set (a rebound host name is refused). Open Studio at one of those
addresses to schedule. Writes run one at a time in the server, each checked
on the manifest it writes. Both the check and the write refuse files outside
the [allowed media folders](#linked-reelforge-media) as "outside the project".

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/schedule/slots?post=<id>&from=YYYY-MM-DD` | | `{ "slots": [at, ...] }` |
| `POST /api/schedule/check` | `{ "post", "at" }` or `{ "post", "day", "time" }` | `{ "problems", "warnings" }`, writes nothing |
| `POST /api/schedule` | `{ "post", "at", "options"? }` or `{ "post", "day", "time", "options"? }` | 200 `{ "status": "scheduled", "item", "problems", "warnings" }`, or 422 `{ "status": "refused", ... }` |
| `POST /api/schedule/batch/preview` | `{ "posts": [post, ...] }` | `{ "entries": [{ "post", "name", "at"?, "problems", "warnings" }], "revision" }`, writes nothing |
| `POST /api/schedule/batch` | `{ "posts": [{ "post", "at", "options"? }, ...], "revision" }` | 200 `{ "status": "scheduled", "items", "entries" }`, or 422 `{ "status": "refused", "problems", "entries"? }` (nothing queued) |
| `POST /api/schedule/move` | `{ "item", "at" }`, `{ "item", "day", "time" }` or `{ "item", "day" }` | 200 `{ "status": "moved", "item", "problems", "warnings" }`, or 422 `{ "status": "refused", ... }` (the item stays) |
| `POST /api/unschedule` | `{ "item" }` | 200 `{ "status": "unscheduled", "item" }`, or 422 with `problems` (an item `published.json` records stays) |
| `POST /api/publication/preview` | `{ "item" }` | 200 `{ "status": "planned", "publication", "changes" }`, or 422 with `problems`; writes nothing |
| `POST /api/publication/record` | `{ "item" }` | 200 `{ "status": "recorded", "publication", "changes" }`, or 422 with `problems` |
| `POST /api/publication/post/preview` | `{ "post", "permalink"?, "at"? }` | the same as `/api/publication/preview`, plus `verified`, for a post published outside Studio; writes nothing (with a project, scheduling or not) |
| `POST /api/publication/post/record` | `{ "post", "permalink"?, "at"? }` | the same as `/api/publication/record`, plus `verified`, for a post published outside Studio |
| `POST /api/cleanup/preview` | `{}` | `{ "items": [{ "id", "name", "keys", "warnings" }] }`, writes nothing |
| `POST /api/cleanup` | `{ "items": [id, ...] }` | 200 `{ "status": "cleaned", "items" }`, or 422 with `problems` |

`post` is a calendar post id (`approved/2027-03-05-harbour-lights#reel`, see
[Date precedence](#date-precedence)),
`at` an ISO 8601 moment with its offset. Instead of `at` a route takes a
`day` (`YYYY-MM-DD`) and a `time` (`HH:MM`), and the server writes the moment
with the offset of the profile's time zone (`STUDIO_TIMEZONE`, else this
machine's) on that day: the web app sends only days and times. A move with a
`day` alone keeps the time the item is queued at as the profile's time
zone reads it, even when its `at` is written with another offset. Every write names the
revision of the manifest it was checked on: when the manifest changed in
between, the write runs once more on fresh data, then is refused.

**Publish all ready posts** is a batch. The preview plans each post, in the
order sent, at the first free slot of its own day (`STUDIO_SCHEDULE_TIMES`)
that passes its checks, the slots picked for the posts before it counting as
taken; a post with no free slot, or one the checks block, gets no `at` and its
`problems`. Confirming sends the posts that got a slot, each with the `at`
the preview showed, and the preview's `revision`: the scheduler plans them
again on that manifest and queues them all at those slots in one conditional
write of `manifest.json`, or none of them, naming each post refused. A queue
changed since the preview, a previewed slot now in the past, or a plan that
now gives a post another slot refuses the batch: preview it again.

```sh
curl -s -X POST http://127.0.0.1:4321/api/schedule -H 'content-type: application/json' \
  -d '{"post":"approved/2027-03-05-harbour-lights#reel","at":"2027-03-05T12:30:00+01:00"}'
```

## After publication

Once the publisher has published an item (`published.json` records its
outcome), two more actions come with scheduling on. Each one shows first what
it will change, and changes nothing until you confirm.

### Record the publication in the project

The details of a published queue item show **Record publication…**. It
lists the changes, then writes them on **Record**, as `reelforge record`
does (Studio follows the contract's files and never runs ReelForge):

- `publication.json` in the post folder, exactly as the pinned contract
  (`test/contract/publication.schema.json`) says and the engine writes it:
  `url`, the outcome's permalink in its canonical form (`/reels/` becomes
  `/reel/`), `date`, `account` and `formats`, the item's format, indented by
  two spaces with a final newline;
- then the post folder, with every file in it, moves from its state to
  `published` (`STUDIO_STATE_PUBLISHED`), when it is not there yet.

A delivery folder can add a date to the original post ID. For example,
`programmati/2027-03-05-harbour-lights` can refer to the unique approved
post `approved/harbour-lights`. The preview shows the actual move to
`published/harbour-lights`. Studio refuses to choose between dated and
undated matches, or to promote a draft through an undated match. References
from the project's own state folders always keep their exact ID.

`date` is the day of the round report that published the item, read in the
offset of the item's `at`, else the day of `at` itself (reports expire).
`account` comes from `STUDIO_INSTAGRAM_ACCOUNT` (`@` optional). This field
is required for the local record. Instagram publishing requires separate
[authorization for the Worker](../publisher/README.md#the-instagram-token).
Recording the same publication again changes nothing.
It is refused, and nothing changes, when the item has no outcome or no
permalink, its post is in no state or in more than one, the post already has
a `publication.json` with other data (a `reader_test` aside), another
published post already records the permalink, or the post folder (links
followed) is outside the content folder. A post recorded in one format keeps
that record: a second format of it is recorded by hand.

| Variable | Default |
| --- | --- |
| `STUDIO_INSTAGRAM_ACCOUNT` | none: the account `publication.json` records, without it nothing is recorded |

### Record a post published outside Studio

[Instagram sync](#instagram-published-media) marks matching posts as
**Published elsewhere** on the calendar automatically. Saving that result
to the project's files is optional.

- To archive a match, open **Save publication to project (optional)** and
  choose **Record publication…**. Studio already has its Instagram link.
- If a post went out on a different day or the caption changed, open
  **Link a post manually** and paste the link. Without Instagram sync, the
  **Mark as published…** form is already visible. Studio accepts
  `instagram.com/...` links and ignores a trailing `?igsh=` parameter.

**Mark as published…** also asks when the post went out, a date and time
that starts at now in the profile's time zone (`at`, `YYYY-MM-DDTHH:MM`): its
day is the `date` recorded, and a day after today is refused. A post
published elsewhere keeps the day of its Instagram media.

Both show the changes first, as one line ("Published on <day> on @handle ·
link", the JSON under **Details**), and write them on **Record**, as above:
`publication.json` with the canonical permalink, that day and the post's
format, then the move to `published`, from `drafts` too (a post published by
hand may never have been approved). A post with a dated delivery in a
scheduled folder (`programmati/2026-12-23-<id>`) also has it moved to the
published folder of its format (`pubblicati`, see `STUDIO_DATED_FOLDERS`),
renamed to the publication day (`pubblicati/2026-12-21-<id>`), with its render
link and the paths of its delivery files, the way **Move to date** moves it;
so the post is no longer planned on its old day. Without a published folder
of that format the delivery stays where it is. When the target folder
exists, nothing changes. If recording the post fails after the delivery
moved, the delivery moves back.

With an Instagram token (the queue's `token.json` or `STUDIO_INSTAGRAM_TOKEN`)
a pasted permalink must be one of the account's media (read afresh when the
cached ones miss it), else it is refused; without one, or when Instagram
cannot be read, the preview says the link could not be verified
(`verified: false`). A queued post is recorded from its queue item instead.
`GET /api/calendar` returns `recording: true` when this is on.

### Media of recorded posts

With an Instagram token, each load of the calendar resolves every recorded
publication (`publication.json`, whoever wrote it) to the media of the
connected account, so its Insights can be read later even when Studio never
queued it. The media at the record's permalink (same shortcode) must be the
only one: it gives the entry of its own format. Each other format of a post
published as both a carousel and a reel is found the way a post published
elsewhere is: the account's only media of that format on the post's day whose
caption opens with the first line of the post's caption. Either media must be
published by the record's `account`, in the format it stands for. A verified media is kept beside the post in
`insights.json`, the ReelForge inbound insights contract: one entry per format
with `id` (the media ID), `permalink`, `published` (the media's time, ISO 8601
with offset), `hook` (the caption's first line) and `readings: {}`:

```json
{
  "carousel": {
    "id": "17900000001",
    "permalink": "https://www.instagram.com/p/BITTER/",
    "published": "2026-12-20T08:15:00+00:00",
    "hook": "The bitter lesson, drawn freehand.",
    "readings": {}
  }
}
```

An existing entry is never overwritten: only the fields it lacks are added,
its readings stay as they are, and a second load changes nothing. A missing
match, more than one candidate, another account, another format, an entry
that names another media, an entry whose `published` is another moment than
the media's timestamp (the actual publication time), or an `insights.json`
that cannot be read changes no file: it is listed in
[Needs attention](#needs-attention) as **Media not found**, with the reason.
A post is written whole or not at all: when one format of a post published
as both a carousel and a reel is not found, nothing is written for the
other either, and no collected reading is merged into it, until every
format resolves. Studio reads the media with the same token and
cache as the calendar: the token never reaches a response or the log.

With a connected queue, the `carousel` and `reel` entries of these
`insights.json` files whose `id` is a media of the connected account, of the
entry's format, become the follow list of the Insights collector
(`packages/analytics`, the `analytics/follow.json` file of the private
bucket, [`contracts/analytics`](../../contracts/analytics/README.md)). Each
is timed from the media's timestamp, never from a `published` written by
hand. Studio writes it after each load only when it changed, with a
conditional write, and creates none while nothing is followed; recording a
publication runs that load at once, so a post recorded and never opened in
Studio again is still read at its first checkpoint. A write that fails is
shown as a problem of the calendar and tried again at the next load.

The list carries the project's reading schedule, chosen under **Insights**
in the profile's Settings (`STUDIO_READING_SCHEDULE` in an environment
setup): **2, 7 and 28 days** (`2-7-28`, the default) or **24 hours, 72
hours and 7 days** (`1-3-7`). The collector reads at those checkpoints.
Switching keeps the readings already taken; day 7 belongs to both and is
read once. The startup log names the schedule of each profile with a queue.

The readings the collector stored for a followed media
(`analytics/readings/<media id>.json`) are then merged into the same
`insights.json`, under the entry's format and checkpoint day (`readings.7`),
as the collector wrote them. A day the entry already has, such as a reading
written by hand, is never replaced, so a second load leaves the file byte for
byte unchanged, and the file stays readable by `forge-analytics report`. A
readings file that cannot be read, is refused, or names another media or
format, and an entry whose `readings` is not an object, change nothing: each
is shown as a problem of the calendar naming the readings file.

When Instagram stops the collector, it writes why in
`analytics/status.json`: a missing `instagram_business_manage_insights`
permission, an expired or revoked token, or a rate limit. With a connected
queue, every calendar load reads that file and shows the stop as a problem
of the calendar naming it, with what happened and what to do, for example
`Insights collection stopped since <moment>: Instagram refused the Insights:
the token lacks the instagram_business_manage_insights permission (...).
What to do: seed a new token: log in again with the publisher ...`, or
`Insights collection paused until <moment>: ...` for a rate limit, which
needs nothing from you. The problem goes away at the load after the
collector clears the stop. A media Instagram refused on its own (code 10)
does not stop the others: it is shown as `Insights of media <id> not read
since <moment>: ...`, until a run reads it. A status file that cannot be read or is refused
is a problem too. No token appears in these messages: any `access_token=`
value is replaced by `[token]`.

### Clean up the queue

With a published item in the queue, the calendar shows **Clean up the
queue…**. It lists the items `published.json` records an outcome for, with
their files, and warns about any whose publication is not recorded in the
project yet (once it leaves the queue it can only be recorded by hand).
**Clean up** removes the listed items from `manifest.json` in one
conditional write (the same ETag match as scheduling: when another writer
changed the manifest, it runs once more on fresh data, then is refused),
then their files from the public bucket (or the local store's `files/`).
An item without an outcome is never touched: a request that names one is
refused whole. `published.json` stays as it is.

## Themes and the same-theme signal

Studio can read each post's themes from an ideas source, a Markdown note or a
folder of notes (an Obsidian note or vault folder works as is), and flag two posts that share a theme fewer than
N days apart. The flag shows on both posts in the calendar; the pairs are served in
`signals.sameTheme` of `GET /api/calendar`. A post without a
theme raises no flag, and the formats of one post are never paired.

| Variable | Default |
| --- | --- |
| `STUDIO_IDEAS` | none: without it posts have no themes and nothing is flagged |
| `STUDIO_IDEAS_IGNORE` | none: comma-separated themes to leave out, compared without case |
| `STUDIO_SAME_THEME_DAYS` | `3`: a whole number of days, 1 or more |

```sh
STUDIO_CONTENT=/path/to/my-page/content STUDIO_IDEAS=/path/to/vault/Ideas.md npm start
```

`STUDIO_IDEAS` is a Markdown file ([the ideas file
format](#the-ideas-file-format)) or a folder ([a folder of
notes](#a-folder-of-notes)), absolute or relative to where you run `npm`.
Studio stops at startup if it does not exist; if it later cannot be read, the
calendar is served without themes and a warning goes to the server log. It
is read again on every calendar load, so edits show on refresh.

`STUDIO_IDEAS_IGNORE` leaves out themes every note carries and that say
nothing about the subject (the page, the note type or the format), so they
never flag two posts:

```sh
STUDIO_IDEAS=/path/to/vault/My page STUDIO_IDEAS_IGNORE=my-page,idea,script npm start
```

In the details of a post, "Same theme" lists, under each of its themes, the
other posts of the calendar that have it, with their format and date,
however far apart. `GET /api/calendar` serves it as `themeHistory` of the
post, `[{ "theme", "posts": [{ "id", "name", "kind", "date", "state" }] }]`,
by date; the formats of the post's own folder are left out.

### The ideas file format

- Every heading of level 2 or deeper (`##`, `###`, ...) is a theme: its text
  is the theme name.
- A list item (`-`, `*`, `+` or `1.`) under a heading that links a post with
  a wikilink, `[[<post folder>]]` or `[[<post folder>|label]]`, gives that
  post the theme. The rest of the line is free text.
- A post listed under several headings has all their themes.
- The `#` title, prose, list items without a link and links before the first
  theme heading are ignored, so the note can hold ideas not made yet.
- The link names the post folder (`2026-12-20-seed-round`). For a dated
  folder `YYYY-MM-DD-<id>`, the bare `<id>` (`seed-round`) works too.

```markdown
# Ideas

## Glossary
- [[seed-round]] three words of startup slang
- burn rate, runway: not made yet

## Funding
- [[seed-round]]
- [[2026-12-22-runway|How long the money lasts]]
```

Here `seed-round` has the themes Glossary and Funding, and `runway` has
Funding. Published on 2026-12-20 and 2026-12-22, they are two days apart and
share Funding, so both are flagged.

### A folder of notes

When `STUDIO_IDEAS` is a folder, every `.md` note below it is read (hidden
folders such as `.obsidian` are left out). A note gives themes to the posts
its YAML frontmatter links:

- **Themes**: the dedicated topic fields `themes` and `temi`, each a list
  (`[a, b]` or one `- item` per line) or one value. A leading `#` is
  dropped. `tags` are not themes: they describe the note (its type, its
  format), not its subject.
- **Posts**: the fields `post`, `posts` and `reelforge`, each a list or one
  value, naming the post folder (`seed-round`) or linking it with a wikilink
  (`"[[seed-round]]"`, `"[[Archive/seed-round|label]]"`: the last path
  segment is the folder). As in the ideas file, the bare `<id>` of a dated
  folder `YYYY-MM-DD-<id>` works too.
- A note without a post link is ignored. Several notes linking one post (an
  idea and its script) add up their themes.

```markdown
---
tags: [idea, carousel]
temi: [my-page, funding]
reelforge: seed-round
---
# Seed round, explained
```

With `STUDIO_IDEAS_IGNORE=my-page`, the post `seed-round` has the theme
`funding`. Only the frontmatter subset above is read (plain or quoted
values, flow and block lists); other YAML is left out.

The folder is read by one reader of the ideas source
(`server/publishing/ideaNotes.ts`, `readIdeasSource`), which the same-theme
signal and the Idea Lake share. Besides the notes, it tells apart:

- **Ideas**: notes with `tipo: idea`, each with its section (the folder
  directly below the ideas source), its stage (`stato`, one of the vault
  values in `shared/ideaStages.ts`), its title (the note name without
  `Idea - ` or `Bozza - `) and its frontmatter fields. `priorita` without the
  accent is read as `priorità`.
- **Scripts**: notes with `tipo: copione`.
- **Problems**: notes it cannot read, with the reason: a frontmatter block
  not closed by `---`, an idea without `stato` or with an unknown stage, a
  file that cannot be opened. Themes still come from every readable note,
  whatever its type; a file that cannot be opened makes the calendar load
  without themes, as before.

ReelForge's post contract (`copy.json`) has no theme field, so themes come
only from the ideas source.

## Idea Lake

The Idea Lake (`/ideas`, before Publishing in the navigation) shows every
idea of the open profile's ideas source on a board, one column per stage of
the flow: Idea, Outline, Script, To shoot, Scheduled, Published. The notes
keep the vault's Italian values (`stato: Bozza` is shown as Outline, see
`shared/ideaStages.ts`); ideas On hold (`In attesa di novità`) and
Discarded (`Scartata`) are not in the columns. Each card shows:

- the **title**: the note name without `Idea - ` or `Bozza - `;
- the **section**: the folder directly below the ideas source;
- the **proposed format**: `formato_proposto`;
- the **priority**: `Subito` when `priorità` (or `priorita`) is `subito`,
  nothing otherwise;
- the **hook**: `gancio`, else the first paragraph below the note's `# `
  title when it is all bold (`**Quanto costa un kit di phishing?**`) or a
  labelled lead as the vault writes it (`**Gancio** — «…»`, the text inside
  the «»).

Ideas On hold are listed below the columns, each with when to pick it up
again (`riprendere_se`, "Pick up again if: …"). Discarded ideas are hidden
until **Show discarded** is on; then they are listed below with their reason
(`motivo`, "Discarded because: …"). `GET /api/ideas` gives these as
`resumeIf` and `reason` on the card.

Above the board, a **search** by title (any part of it, ignoring case) and
filters by **section**, **proposed format** (the formats the ideas carry)
and **priority** (Subito, or no priority) narrow the columns, On hold and
Discarded alike. They combine; **Clear filters** resets them and leaves
Show discarded as it is. On a narrow screen the filters wrap and the columns
scroll sideways.

Idea notes Studio cannot read (an unclosed frontmatter, no `stato`, an
unknown stage) are listed above the board with the reason. Switching
profile shows the other profile's ideas.

### Idea details

Clicking a card opens the idea in a side panel: its proposed format
(`formato_proposto`), source (`fonte`), priority (`Subito`, `priorità:
subito`, or none), hook and the note's Markdown body in a plain
text editor, with an **Open in Obsidian** link
(`obsidian://open?vault=<vault folder name>&file=<note path in the vault>`)
when the profile's **Vault** path holds its ideas folder. **Save** writes the
note in the vault (ADR 0001), changing only what was edited:

- only the frontmatter lines of the fields changed are rewritten, in place; a
  field the note lacks is added at the end of the frontmatter, an emptied one
  is removed. Every other line (fields Studio does not know, their order,
  comments, lists) and the body, when it was not edited, stay byte for byte;
  an edited body takes the note's line endings (a CRLF note stays CRLF);
- the **hook** is the card's: `gancio`, else the bold lead line below the
  title. A hook that came from the bold lead is saved by rewriting that line
  (`**<hook>**`, or `**Gancio** — «<hook>»` for a labelled lead; the line
  removed when the hook is emptied), never copied
  into `gancio`, so the note holds it once; a hook from `gancio` stays in
  `gancio`;
- `priorita` (no accent) is always written as `priorità`;
- `updated` is set to today in the profile's time zone (the one its
  scheduling uses), this machine's when it has none;

Every read carries the note's version (a hash of its bytes) and every save
sends it back. When the note changed since the panel read it (edited in
Obsidian, say), the save is refused: the panel says "This note changed
outside Studio, so it was not saved" and reloads the note. Studio never
reads or writes a file outside the ideas folder, except to rewrite links (see
[Renames and moves](#renames-and-moves)): a path with `..`, a hidden entry,
or a link leading out of the folder names no note.

The panel's **Section** lists the board's sections. Saving another one moves
the note to that section's folder, its name kept, and rewrites every link to
it; the panel follows the note to its new path ("Saved to the note, now in
Scienza."). A section the board does not have is refused (400
`unknown-section`), and so is a section that already holds an idea of the
same title at any stage (409 `name-collision`, "An idea named "X" is already
in Scienza: nothing was changed.").

Below the fields, **Posts** lists the posts the idea is linked to and links
one more: the choices are the profile's post folders on the calendar (with
their day) and its candidates (undated post folders and the posts of Post
briefs and Batch plans), as Publishing lists them. The candidates come from
Publishing's candidate pool, served when planning is on or the calendar has
empty days. Each link or removal is written at once to the note's
`reelforge` field, by post id without the date: `reelforge: "mazda-aria"`
for one post, a list for several (the versions of one idea, `-v2`), the
field removed with the last link, and `updated` set as a save does. Unsaved
edits of the fields stay. A link is refused like a save when the note changed
outside Studio. A post not yet linked must be one of the choices; a link
already in the note stays even when its post is gone, shown by its id.
Studio never creates a post folder from an idea.

All note writing goes through one module, the vault writer
(`server/ideas/vaultWriter.ts`): `read(path)` gives `{ path, markdown,
version }`, `write(path, markdown, version)` writes by a temporary file
renamed over the note, one write at a time, or refuses with
`changed-outside-studio` or `not-found`; `create(path, markdown)` makes a
new note (see [Capture a new idea](#capture-a-new-idea)); `change(operations)`
applies a planned change (see [Renames and moves](#renames-and-moves)). The
frontmatter edit itself is `server/ideas/noteEdit.ts`.

### Renames and moves

Two changes rename or move an idea note, following the vault's rules: a
**stage change** renames the note after its stage, in the same section
(`Idea - X` at Idea; `Bozza - X` at Outline and every later stage of the flow,
Script, To shoot, Scheduled and Published; On hold and Discarded keep the
name), so Idea → Outline (or straight to Script or later) renames `Idea - X`
to `Bozza - X` and Outline → Idea renames it back; and a **section change**
in the details panel moves the note to that section's folder. Every other
change keeps the note's name and folder.

A rename or a move (a stage that renames the note, a section move, a script
note that moves) needs the profile's **Vault**, a folder that holds its ideas
folder, so the links to the note anywhere in the vault can be rewritten.
Without one it is refused and nothing changes: 400 `no-vault`, "Renaming or
moving a note needs the vault, to rewrite the links to it: set Vault, the
vault folder that holds the ideas folder, in this profile's Settings.
Nothing was changed.". A change of the fields alone needs no vault.

Each one is a planned change of the vault writer, `change(operations, {
vault? })` (the vault root given per change, since one writer is shared by
the Idea Lake routes and the follow-Publishing sync), with operations on
absolute file paths: `{ kind: 'create', file, markdown }` (a new note, in a
folder the link root already holds, never over a file: a move to Script
creates its script note with it), `{ kind: 'write', file, markdown, version }`
and `{ kind: 'move', from, to, version, markdown? }` (`VaultOperation`). The
whole plan is checked before any file is touched: every note is still at the
version read (else `changed-outside-studio`), no file is at a new path
(`name-collision`), every path is inside the link root, and every folder and
note to write is writable (`not-writable`, "Studio cannot write
Spati/Redazione/Selezioni/…: nothing was changed."). A refused check leaves
every file as it was. It answers the notes written with their new versions
and the paths of the notes whose links were rewritten, or the refusal.

The plan also rewrites every wikilink to a moved note, as Obsidian would, in
every note of the **link root**: the profile's **Vault** (the vault writer
on its own falls back to the ideas folder, but the Idea Lake never renames or
moves a note without a Vault). The forms rewritten, case and `.md` ignored as
Obsidian ignores them, are:

- the full path below the vault root, `[[Spati/Idee/Modelli/Idea - X]]`,
  with or without `.md`, with `|alias` (or `\|alias` inside a table),
  `#heading` or both, and as an embed `![[…]]`;
- the name alone, `[[Idea - X]]`, when no other note of the link root has
  that name; it stays short when the new name is unique too, else it becomes
  the full path;
- the end of the path, `[[Modelli/Idea - X]]`, when no other note's path ends
  that way, rewritten as the full path;
- without a Vault, a path ending with the note's path below the ideas folder
  (`[[Spati/Idee/Modelli/Idea - X]]`): only that end is rewritten.

Only the target changes: the alias, the heading and every other byte of the
note stay as they are, frontmatter links included. Links in fenced code blocks
and inline code are not links and stay as written; Markdown links
(`[x](path.md)`) are not rewritten. Hidden folders (`.obsidian`, `.trash`) are
not read.

The plan is applied in an order that can be undone: each new note and each
moved note is first created at its path (a link of a temporary file, so never over an existing
file), then each written and relinked note is replaced through a temporary
file, and the old paths are removed last. Each note is checked again just
before it is replaced or removed. If any step fails, the steps done are undone
in reverse order (new files removed, replaced notes written back, removed
notes created again) and the change answers 500 `failed`, "The change failed
(…): nothing was changed.".

### Capture a new idea

**New idea** above the board opens a quick form: **Title**, **Section** (one
of the board's sections, the folders that hold at least one idea), **Proposed
format**, **Source** and **Hook**. **Add idea** sends it to `POST /api/ideas`,
which creates `Idea - <title>.md` in the section's folder, as it would be
written by hand:

```md
---
tipo: idea
stato: Idea
formato: Da decidere
formato_proposto: Carosello
fonte: https://example.com/source
gancio: The hook
created: 2026-12-21
updated: 2026-12-21
---
# <title>
```

The fields left empty are left out; `created` and `updated` are the
profile's today. It answers 201 with the idea's details, and the board loads
anew, so the card shows in the Idea column without reloading the page. The
capture is refused, and nothing is written, when:

- an idea of that title is already in the section, at any stage (`Idea - `
  or `Bozza - `), or a file already has the new note's name: 409
  `name-collision`, "An idea named "<title>" already exists in <section>:
  nothing was written.";
- the section is not one of the board's: 400 `unknown-section`;
- the title is empty, longer than 200 characters, starts with `.` or holds
  one of `\ / : * ? " < > | # ^ [ ]`: 400 `invalid`.

The note is created by the vault writer's `create(path, markdown)`, written
whole to a temporary file then linked into place, so it never replaces a
file. Ideas the skills write into the vault show on the board on their own:
the board always reads the notes.

### Changing an idea's stage

Drag a card onto another column, or onto the On hold or Discarded shelf, to
change its stage. Each card carries the version of its note as the board read
it (`version` on `GET /api/ideas`), and a drop sends that version: when the
note changed since the board loaded (in Obsidian, say), the change is refused,
the board says "<title> changed outside Studio, so its stage was not
changed. The board has been reloaded." and loads anew, so a drop never moves
content Studio has not shown. Without a mouse, open the idea and pick its **Stage** in the
panel, then **Move**. Any stage can be set by hand, Scheduled and Published
included. Some changes ask something first, in a dialog after a drop or below
the Stage control in the panel:

- **On hold** asks "Pick it up again if" and writes it in `riprendere_se`;
- **Discarded** asks "Why discard it" and writes it in `motivo`, with
  `stato: Scartata`. The note is kept, never deleted.
- **Script** asks the **Format**, Reel or Carousel, and writes it in
  `formato` (`Reel` or `Carosello`), with `stato: Copione`. See
  [Moving an idea to Script](#moving-an-idea-to-script). Back to Script from
  To shoot, Scheduled or Published asks nothing: the format was chosen.
- **To shoot** asks the **Recording date** (a date picker) and writes it in
  `registrazione`. See
  [Moving the script note](#moving-the-script-note).

Leaving On hold or Discarded removes the field that stage wrote, so bringing
an idea back undoes it. A change rewrites only `stato`, those fields and
`updated` (the profile's today), the same way a save does. The note keeps its
folder; its name follows its stage, `Idea - X` at Idea and `Bozza - X` from
Outline on (On hold and Discarded keep it), renamed in the same section with
every link to it rewritten (see [Renames and moves](#renames-and-moves)); a
note of that name already in the section refuses the change (409 `name-collision`, "A note named "Bozza - X"
is already in Modelli: nothing was changed.").

A change sends the version of the note, `POST /api/ideas/stage` with `{ path,
version, stage, answers? }` (`IdeaStageChange` in `shared/ideaLake.ts`;
`stage` is the vault value, `answers` maps each question id, `resumeIf`,
`reason`, `format` or `recording` (`YYYY-MM-DD`), to its text). It answers the moved idea (`IdeaDetails`), or refuses
like a save: 409 `changed-outside-studio` when the note changed since it was
read (the board, or the panel, reloads it and says so), 400 `invalid` for an
unknown stage, the stage the idea already has, or a missing answer ("Moving
to On hold asks: Pick it up again if"), a format other than `Reel` or
`Carosello`, or a recording date that is not a day written `YYYY-MM-DD`, 404 for a note that is not an idea, for a rename or a new
script 409 `name-collision`, 500 `not-writable` or `failed`, for a rename or
a script note that moves without a Vault 400 `no-vault`, for a new
script 400 `missing-template` or `missing-folder`, and for a script note that
moves 400 `missing-folder` or 409 `missing-script`.

What a change asks lives in `stageQuestions(to, from)`
(`shared/ideaStages.ts`), shared with the web app; what it writes lives in
`planStageChange(from, to, answers, path)` (`server/ideas/stageChange.ts`),
the one module that knows the transitions: `{ ok: true, fields, move?,
create?, script? }`, `script` being where the idea's script note goes
(`ScriptMove`: the stage that places it and the recording date), `move` being the note's new path below the ideas folder when the
change renames it, `create` the script note a move to Script creates
(`ScriptCreate`: its `format`, the Idea Lake paths of its `folder` and
`template`, its `name`, the idea's `title` and the idea field that links it,
`copione`); `sectionMove(path, section)` gives the path of a section change.
A question is a line of text (`kind: 'text'`) or one of the `options` of a
choice (`kind: 'choice'`), shown as radio buttons, or a date (`kind:
'date'`), shown as a date picker and answered `YYYY-MM-DD`.

### Moving an idea to Script

Moving an idea to Script asks its format and creates its script note, the
note with the text to record (`tipo: copione`), from that format's template
in that format's scripts folder, both set in the profile's Settings (see
[Idea Lake paths](#idea-lake-paths)):

| Format | Script note | Folder | Template |
| --- | --- | --- | --- |
| Reel | `Reel - Copione - X` | Reel scripts | Reel template |
| Carousel | `Carosello - Copione - X` | Carousel scripts | Carousel template |

`X` is the idea's title. The idea note stays in its folder (an `Idea - X`
note is renamed `Bozza - X`, as every stage past Idea names it): it gets `formato`,
`stato: Copione` and `copione: "[[<path of the script below the vault,
without .md>]]"`, the form the vault's own ideas use. The script note is the
template as it is, with `{{title}}` replaced by the idea's title and the empty
`-` item under `## Fonti` by the idea's sources (one `- <source>` each), and
a frontmatter that links back to the idea as the vault's scripts do:

```yaml
tipo: copione
idea: "[[Spati/Idee/Modelli/Bozza - Seed round]]"
formato: Reel
stato: Copione
fonte: "https://example.org/seed"
created: 2030-01-02
updated: 2030-01-02
```

The template's `tipo` and `updated` are replaced; any other field it has is
kept. An idea that already links a script (`copione`, coming back from a
later stage) gets no second script: its script note goes back to the
`<format> - Copione - X` name (see
[Moving the script note](#moving-the-script-note)).

The idea and its script are written as one change through the vault writer
(see [Renames and moves](#renames-and-moves)): the script is created first,
never over an existing file, and removed again when writing the idea fails.
Nothing is written when the change is refused:

- the format's template is not set or not there: 400 `missing-template`
  ("No Reel template: set it in this profile's Settings. Nothing was
  changed.", "The Carousel template /… is not there. Nothing was changed.");
- the format's scripts folder is not set, not there, or outside the vault
  (the idea could not link it): 400 `missing-folder` ("No Carousel scripts
  folder: set it…", "The Reel scripts folder /… is not there.", "… is not
  inside the vault.");
- a note of that name is already in the folder: 409 `name-collision` ("A
  note named "Reel - Copione - X" is already in Spati/Reel/Copioni: nothing
  was changed.").

The board reads the profile's **Ideas** folder, one of its Idea Lake paths
(set in the profile's Settings, or `STUDIO_IDEAS` for a profile set up by
environment variables; the same folder the
[same-theme signal](#themes-and-the-same-theme-signal) reads). Without it,
or when `STUDIO_IDEAS` is an ideas file rather than a folder, the area says
what to set and links the profile's Settings instead of showing an empty
board.

### Moving the script note

Once an idea has its script note (`copione`), the later stages move and
rename that note as the Spati vault names its scripts; the idea note itself
only changes its fields (`stato`, `registrazione`, `updated`):

| Stage | Script note | Folder |
| --- | --- | --- |
| Script | `<format> - Copione - X` | Reel / Carousel scripts |
| To shoot | `<format> - Copione da girare - <day> <month> - <NN> - X` | Reel / Carousel scripts |
| Scheduled | `<format> - Programmato - X` | Scheduled reel / carousel scripts |
| Published | `<format> - Pubblicato - X` | Published reel / carousel scripts |

`<format>` is `Reel` or `Carosello`: the script note's `formato`, else the
start of its name, else the idea's `formato`. `X` is the script note's name
without its current form, so a title given by hand is kept. For To shoot,
`<day> <month>` is the recording date in Italian without the year
(`22 dicembre`, `5 gennaio`) and `<NN>` the next number of that day's
running order among the scripts already in the folder (`01`, `02`…), as in
`Reel - Copione da girare - 22 dicembre - 02 - Claude Conjectures - il naso
degli squali`. The script note's own `stato` follows, with `registrazione`
for To shoot and `updated`.

Moving back follows the same table: back to Script puts the note in the
scripts folder as `<format> - Copione - X`, back to Scheduled in the scheduled
folder, back to To shoot asks a new date. Going back before To shoot
(Idea, Outline, Script) removes `registrazione` from the idea and its script
note. Outline, Idea, On hold and Discarded leave the script note where it is;
an idea without a script note only changes its fields.

The script note and the idea are one planned change of the vault writer
(see [Renames and moves](#renames-and-moves)), so every wikilink to the
script note in the vault, the idea's `copione` and the running orders
included, is rewritten, all or nothing. Nothing is written when the change
is refused:

- the script note `copione` links is not in the vault: 409 `missing-script`
  ("The script note "Spati/Reel/Copioni/Reel - Copione - X" that copione
  links is not in the vault: restore it or fix copione. Nothing was
  changed.");
- the folder it goes to is not set, not there, or outside the vault: 400
  `missing-folder` ("No Scheduled reel scripts folder: set it in this
  profile's Settings. Nothing was changed.");
- a note of the new name is already there: 409 `name-collision`.

The rules live in `server/ideas/scriptMove.ts`.

### Following Publishing

An idea follows the posts it links (`reelforge`, see the details panel): when
a linked post is **Queued** the idea moves to Scheduled (`Programmato`);
when it is **Published** or **Published elsewhere**, to Published
(`Pubblicato`). A **Failed** post counts as queued only while it is still in
the queue: Published or Published elsewhere always win over Failed, and a
Failed post pulled back out of the queue (Ready or Draft again) does not hold
its idea at Scheduled, so the mismatch is listed in Needs attention like the
others. With several linked posts, the most advanced one counts. A post not
on the calendar is not followed.

The idea moves only from an earlier stage of the flow: Idea, Outline, Script
or To shoot (and Scheduled, for a published post). The move is a stage change
like one made by hand (`applyStageChange`), so an `Idea - X` note is renamed
`Bozza - X` and the idea's script note moves to
the scheduled or published folder too (see
[Moving the script note](#moving-the-script-note)), written through the vault
writer with the note's version and `updated` set to the profile's today. An
idea whose script note cannot move (missing, or its folder not set) is left
as it is and listed in Needs attention with the reason; a note
changed meanwhile, in Obsidian say, is left as it is and tried again at the
next load. Once moved there is nothing left to do, so loading again writes
nothing.

A stage that disagrees with its posts is never changed: Published or
Scheduled while no linked post is in the queue (Draft or Ready), Published
while the post is only Queued, On hold or Discarded while a post is Queued or
Published. [Needs attention](#needs-attention) lists each such idea, with its
stage and the post's state, and every idea note the reader cannot read.

The rule lives in one module, `server/ideas/followPublishing.ts`, which wraps
the calendar a profile's Publishing serves (`server/app.ts`). It runs on every
`GET /api/calendar`, so it follows each change of a post's state wherever it
comes from (Publish, Unschedule, the publisher's rounds, a publication
recorded, a post found on Instagram), with no hook in each of them, and its
items reach Needs attention with the calendar's own. `GET /api/ideas` loads
the same calendar first, so the board is up to date even before Publishing
is opened; a calendar that cannot be loaded leaves the board as the notes
are.

## Instagram published media

With an Instagram token Studio also reads the media already published on the
account, from the user media endpoint of the Instagram API with Instagram
Login (`GET https://graph.instagram.com/v27.0/me/media`, every page). The API
has no endpoint for scheduled media, and stories are not listed.

Studio checks when you open Publishing and again every five minutes while
the calendar is visible. If a check falls due in a hidden tab, it runs when
you return. A failed automatic Instagram check shows a warning and keeps
the last successful calendar until the next check or an explicit reload.
Profiles with an Instagram source get `instagramRefreshMs` in
`GET /api/calendar`. Other profiles do not poll.

When the profile's queue is connected (R2), the token is the one the
publisher keeps in the private bucket, `token.json`: Studio only reads it,
never refreshes or writes it, and never shows it in an answer, a problem or
the log. Without `token.json` it falls back to `STUDIO_INSTAGRAM_TOKEN`, else
the calendar shows a problem of the `instagram` source. Without a connected
queue, `STUDIO_INSTAGRAM_TOKEN` works as before. The media are kept for five
minutes per profile; a failure (no token, the API down) never stops the
calendar: it is served without Instagram, with a problem of the `instagram`
source.

| Variable | Default |
| --- | --- |
| `STUDIO_INSTAGRAM_TOKEN` | none: without it the Instagram source is skipped and the calendar works as before |
| `STUDIO_TIMEZONE` | the system time zone: the IANA zone (e.g. `Europe/Rome`) of the profile. It gives a media its day, today's date of the signals and attention, and the offset of the slots Studio suggests and schedules. The quiet hours (`STUDIO_QUIET_HOURS`) are read in it; without it they are read in UTC, as the publisher's |

```sh
STUDIO_CONTENT=/path/to/my-page/content STUDIO_INSTAGRAM_TOKEN=... npm start
```

Instagram runs after every other source, so its media are matched to their
posts, and before the signals, so off-plan posts count for the reel quota.
Each media is matched to a known post, strongest first:

1. its media id equals the one a source already links to the post
   (`published.media`, e.g. from the queue's `published.json`);
2. the shortcode of its permalink equals the one of `url` in the post's
   `publication.json` (`/p/`, `/reel/` or `/reels/` in the path does not matter);
3. otherwise, its day and format equal those of a recorded post (one with
   `publication.json`) that no media matched yet: this finds the second
   format of a post published as both a carousel and a reel, which has one
   `publication.json` and one `url`. The earliest media of the day wins.
   Planned posts are never matched by day alone.

4. otherwise, a dated post that nothing published, recorded or queued is
   **published elsewhere** when one media has its day and format and its
   caption opens with the first line of the post's caption (`caption` of
   copy.json, else caption.txt; case, punctuation and emoji do not count).
   Two media for one post, or two posts for one media, match nothing: the
   media stays off-plan. A post published elsewhere shows in the
   [state](#post-states) Published elsewhere, with its permalink, is no longer "draft soon" or overdue, and can be
   [recorded](#record-a-post-published-outside-studio).

A matched post gets `published` (`media`, `permalink`). A media that matches no known
post is **off-plan**: it occupies its day with its format, shows an
"off-plan" mark and has `cf` `instagram/<media id>`. The first nonempty
caption line is its title, falling back to the shortcode or media ID.
It has no themes unless
the ideas file links `[[<media id>]]`. The format comes from `media_product_type` (`REELS` is a
reel) and `media_type` (`CAROUSEL_ALBUM`, `IMAGE`; a feed `VIDEO` counts as a
reel); stories and ads are left out. If the API fails, the calendar is served
without Instagram, with a problem of the `instagram` source (never the token).

## Edit the calendar

Editing is always on when a profile has a project: dates, drag and drop and
approvals change the project's files. Only what must not move is protected:
published posts, queued items the publisher is processing, and ambiguous or
stale items. Keep one Studio on loopback for the project. With environment
settings (see [Several profiles](#several-profiles)) the same profile looks like this on
macOS or Linux:

```sh
page=/absolute/path/to/my-page
export HOST=127.0.0.1 PORT=4322
export STUDIO_CONTENT="$page/content"
export STUDIO_RENDERS="$page/.reelforge-renders"
export STUDIO_DATED_FOLDERS="reel=$page/out/reel/programmati,carousel=$page/out/caroselli/programmati"
export STUDIO_DRAFT_FOLDERS="reel=$page/out/reel/bozze,carousel=$page/out/caroselli/bozze"
export STUDIO_MEDIA_ROOTS="$page/out/reel/bozze:$page/out/caroselli/bozze"
npm start
```

- Drag a post that offers a move to a day, or open it, choose **Move to date** and
  press **Move**. This changes the dated delivery directory, its matching
  render link and paths in the delivery and handoff files.
- Drag a candidate from an empty day's **Candidates** shortlist (the cards
  carry a grip and the hint "Drag one onto a day to plan it") or from
  **Candidates** onto a day, or open it and use **Add to calendar** and
  **Add**. On a touch screen, where dragging is not possible, the hint is
  hidden. This requires a render link to a delivery
  under a separate `STUDIO_DRAFT_FOLDERS` directory and one planned destination
  of the same format. Media roots separately control upload access.
- **Remove from calendar** takes a planned post (not queued: unschedule it
  first) off its day: its delivery directory goes back, without the date, to
  the `STUDIO_DRAFT_FOLDERS` directory of its format (`<id>`), the render link
  follows it, and approved content goes back to `drafts`. The post is a
  candidate again, to put on another day later. The action is offered only
  when the format has one drafts folder.
- **Approve** and **Return to draft** move the source content between
  `drafts` and `approved`, preserving the editorial date. Neither approval
  nor a date change queues or publishes a post. **Publish** is a separate
  action and requires a configured queue.

Use the same queue configuration as the publisher whenever a queue exists.
Studio can only check the sources it has been given. Queued, published,
ambiguous and stale items are protected. A queue or dated-folder read
problem blocks edits. Reload after an external change or conflict.

Every post of `GET /api/calendar` carries `offers`, what it offers, decided
once on the server (`server/publishing/offers.ts`): `approve`,
`returnToDraft`, `move` (`by: "plan"` for its folder, `"queue"` for its
queue item), `unplan`, `publish`, `unschedule`, `markPublished` (`by:
"queue"` for a queue item the publisher published, `"detected"` for a post
matched on Instagram, `"manual"` for a link pasted by hand) and `export`,
each `{ "ok": true }` or `{ "ok": false, "reason": "…" }`. A
candidate carries `approve`, `returnToDraft` and `move`. The page shows only
what is offered, and the server refuses an action the post does not offer
with the same reason: `POST /api/plan` with 409 and `error`;
`POST /api/schedule` (`publish`), `/api/schedule/move` (`move`),
`/api/unschedule` (`unschedule`), `/api/publication/record` and
`/api/publication/post/record` (`markPublished`) with 422 and
`{ "status": "refused", "problems": [reason], "warnings": [] }`. What the
calendar does not read, such as an item `containers.json` lists, is still
checked when the action writes. When enabled, the calendar also returns
`planning: true`. Send a local JSON
`POST /api/plan` with `post` and its original date `from`, or `candidate`,
using the ID in the calendar. Include `current` (draft or approved) and
exactly one change, `date` (YYYY-MM-DD, or `null` to take a `post` off the
calendar) or `readiness` (draft or approved).
Success returns the new ID, date if present and readiness; after `date: null`
the ID is the candidate's and the readiness `draft`. A conflict
returns HTTP 409 with `error`. Refresh the calendar to get the new paths.

## Candidates for empty days

Under each empty day, the calendar suggests a short list of posts without a
date that could fill it (click "Candidates" to open it). Browsing suggestions
reads files only. [Calendar editing](#edit-the-calendar) enables explicit
changes and keeps the pool available even when all days are filled.

- All the candidates are ranked once (see below). The ranked list is dealt
  to the empty days in date order, three per day, starting again from the
  top when it runs out: the best candidates go to the nearest days, and the
  days do not all repeat the same posts.
- "Show all (N)" opens the whole ranked list in the side panel, once for the
  whole month, with a filter by format.
- Click a candidate in either list to open its details. For a rendered
  carousel, swipe or use the on-screen arrows or arrow keys to browse every
  slide. If the slides are unavailable, the panel keeps the preview image
  when available. It also shows the hook, formats, folder, Batch plan and
  anything blocking the candidate.
- Each card carries a badge with how far the post has come: `approved`
  (a folder in `approved`), `brief ready` (a Post brief with status `ready`),
  `brief draft` (any other brief, or a Batch plan entry) or `draft` (a plain
  folder in `drafts`). The ranking follows the same order: approved content
  first, then ready briefs, then the other briefs and plans, then the drafts.
  A ready brief blocked by a brief not done yet waits with the other briefs.
- With `STUDIO_IDEAS` set, each card shows the candidate's themes (from its
  folder name or id, as for the posts, without the `STUDIO_IDEAS_IGNORE`
  themes). Under an empty day, a candidate that shares a theme with a post
  on the calendar fewer than `STUDIO_SAME_THEME_DAYS` days from that day is
  marked "same theme as <post> on <date>", in its card and its details, and
  ranks below the candidates of the same maturity that are not marked. It is
  never left out, and the "Show all" list has no day, so it marks nothing.

Without ReelForge's planning files, the candidates are the **undated post
folders** of the `approved` and `drafts` states, approved first. A folder
without `copy.json` (an empty folder, say) is not a post yet: it is not a
candidate and `problems` reports it, `no copy.json`. A folder is
undated when its name does not start with `YYYY-MM-DD` (the project
convention of the contract's `layout.json`): a dated folder is already on
the calendar and a malformed prefix is reported in `problems`, so neither is
a candidate. Published posts are never candidates.

When `STUDIO_RENDERS` points at the ReelForge renders folder (`[folders]
renders` of `reelforge.toml`), Studio also reads, as files only:

- the **Post briefs**, `<renders>/<id>/brief.md`, written by the `to-briefs`
  skill. `<renders>/<id>` can be a symbolic link to a folder; a broken link
  is skipped ([Needs attention](#needs-attention) reports it). A
  brief without `status` is read as `ready`, the status the `to-briefs`
  format gives a new brief. Briefs of kind `post` come first: ready ones, then those in
  progress, then those blocked by a brief not done yet (shown as "blocked
  by"). Done briefs and resource briefs are not candidates.
- the **Batch plans**, `<renders>/plans/*.md`, written by the `plan-posts`
  skill: the posts under `## Chosen` that have no brief yet come next.
  Discarded posts are not listed.

Then come the undated folders that no brief or plan names. A brief or plan
entry whose folder exists shows that folder's name and state; one whose post
is dated or published is left out. Any candidate that another source already
places on the calendar is left out too, with the folder matching of
[Date precedence](#date-precedence): a scheduled folder
`2026-12-21-seed-round` places the draft `seed-round`.

An older version of a post on the calendar is left out as well: `<id>` is
version 1 of `<id>-v<N>`, so a scheduled `seed-round-v2` leaves out the
candidate `seed-round`, and a scheduled `seed-round-v3` leaves out
`seed-round-v2` (a newer `seed-round-v4` stays). When `STUDIO_IDEAS` is a
folder of notes, a note whose frontmatter links several posts makes them
versions of one idea: once one of them is on the calendar, the others are
left out.

The **hook** of a candidate is the `## Hook` of its brief or the `Hook` of
its plan entry, else `hook` of its `copy.json`. Its **preview** is the first
still ReelForge rendered for it, `<renders>/<id>/post-1.jpg` (the first
carousel slide), else `<renders>/<id>/image.jpg`. The web app loads it from
`GET /api/preview?id=<id>`, the same route as the previews of the calendar
posts (see [Post details](#post-details)): the request names a post id only,
never a path, and Studio serves only these two file names inside the renders
folder (following its links, as for the briefs); anything else is a 404.

| Variable | Default |
| --- | --- |
| `STUDIO_RENDERS` | none: only the undated folders are listed |

```sh
STUDIO_CONTENT=/path/to/my-page/content STUDIO_RENDERS=/path/to/my-page/renders npm start
```

Candidates need `STUDIO_CONTENT`. A brief that cannot be read (no `+++`
header, no `id`, an unknown `kind` or `status`) is skipped with a warning in
the server log that says why.

## Set Studio up

Studio needs no environment variables: it is set up from inside, and keeps
its profiles in `profiles.json` in the app data folder of your system:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/Social Forge Studio` |
| Windows | `%APPDATA%\Social Forge Studio` |
| Linux | `$XDG_CONFIG_HOME/social-forge-studio`, or `~/.config/social-forge-studio` |

`STUDIO_APP_DATA=<folder>` puts it elsewhere (the tests use a temporary
folder). The file holds handles, time zones, publish times (a profile saved
before they existed reads as 12:30 and 18:30), folders and bucket names; the
R2 keys never go in it, they stay in the system's credential store (see
[R2 keys](#r2-keys)).

### Create the first profile

1. Run `npm start` (or the launcher) and open http://127.0.0.1:4321.
2. With no profile yet, Studio opens **Set up Studio**. Type the Instagram
   handle; the time zone starts as this computer's, and **Publish times**
   as `12:30, 18:30`: the times of day, `HH:MM` separated by commas, that
   Publish suggests as slots and that a planned post shows (a time that is
   not `HH:MM` is refused under the field).
3. Press **Choose folder**: Studio lists the folders of your home folder.
   Open folders down to the page's ReelForge project (`Project` marks a
   folder with `content/` or `reelforge.toml`) and press **Choose**, or type
   an absolute path and press **Open** (the only way to reach a folder
   outside your home).
4. Studio shows what it found where ReelForge puts it: `content`,
   `.reelforge-renders`, `out/reel` and `out/caroselli` `programmati`
   (scheduled), `bozze` (drafts, also the folders scheduling may upload
   from) and `pubblicati` (published). A folder the project lacks shows
   **Not found**; **Change** picks another folder for any row, **Clear**
   leaves one out. Posts (`content`) are required.
5. Optionally fill **Publishing queue**: the Cloudflare account ID (in
   [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages),
   under Account Details), the private queue bucket, the public media bucket
   and its https address (both in [R2](https://dash.cloudflare.com/?to=/:account/r2/overview)).
   Leave them empty to add the queue later.
6. Press **Create profile**. With a queue, Studio then asks for the R2 keys
   (the same form as [R2 keys](#r2-keys)); **Test and
   save** connects scheduling at once. The calendar opens with editing on.

### Add, edit and remove profiles

The gear at the right of the masthead opens **Settings** (`/settings`): every
profile in one list, with a search box once there are more than six.
**Add profile** opens the same form as the first run. **Edit** changes any
field, the folders and the queue included, and replaces or removes the keys;
a change is checked (folders exist, buckets and address are well formed)
before it is saved, and applies with no restart. **Remove** asks first, then
deletes the profile and its keys from the credential store. Clicking a
handle opens its calendar. With more than five profiles the masthead's
**Profile** selector becomes a list you can search by handle.

A profile whose folder moved still opens, empty, with a notice: fix its
folders in Settings.

### Idea Lake paths

The **Idea Lake** section of a profile's form holds the paths of the page's
Obsidian vault that the Idea Lake reads and writes, all absolute and all
optional (leave them empty until you use it):

| Field | What it is | Environment setting |
| --- | --- | --- |
| Vault folder | The vault root: links to a renamed note are rewritten across it | `STUDIO_IDEAS_VAULT` |
| Ideas folder | The idea notes, one subfolder per section | `STUDIO_IDEAS` |
| Reel scripts folder | The reel scripts being written | `STUDIO_IDEAS_REEL_SCRIPTS` |
| Scheduled reel scripts folder | The scripts of scheduled reels | `STUDIO_IDEAS_REEL_SCHEDULED` |
| Published reel scripts folder | The scripts of published reels | `STUDIO_IDEAS_REEL_PUBLISHED` |
| Carousel scripts folder | The carousel scripts being written | `STUDIO_IDEAS_CAROUSEL_SCRIPTS` |
| Scheduled carousel scripts folder | The scripts of scheduled carousels | `STUDIO_IDEAS_CAROUSEL_SCHEDULED` |
| Published carousel scripts folder | The scripts of published carousels | `STUDIO_IDEAS_CAROUSEL_PUBLISHED` |
| Reel template file | The note a new reel script is made from | `STUDIO_IDEAS_REEL_TEMPLATE` |
| Carousel template file | The note a new carousel script is made from | `STUDIO_IDEAS_CAROUSEL_TEMPLATE` |

Saving checks each path given: a folder or a file that is not there is
refused under its own field ("Reel scripts folder not found: ...",
"Reel template file not found: ..."), and nothing is saved. The ideas folder
is also the profile's [ideas source](#themes-and-the-same-theme-signal), so it
gives the posts their themes, as `STUDIO_IDEAS` does.

When Studio is started with the settings of the third column, and with no
other `STUDIO_*` setting (they alone set no profile up), the form of a
profile kept by Studio that has no Idea Lake paths, a new profile's
included, starts prefilled with them (`ideaLakeDefaults` of `GET /api/setup`,
absolute, relative paths resolved against the folder Studio starts in);
saving stores them on the profile. A profile that keeps Idea Lake paths
always shows its own.

An [environment setup](#environment-settings) gives the same paths with the
settings of the third column (relative paths resolve like the others). A
setup that had only `STUDIO_IDEAS` set to a folder already has its ideas
folder and keeps working as before; an ideas file (one Markdown note) still
gives the themes but is no ideas folder. `GET /api/p/<id>/ideas/paths`
(`/api/ideas/paths` with a single profile) answers a profile's paths,
`{ "paths": { "vault": "...", "ideas": "...", ... } }`, with only the paths
set.

### Environment settings

Environment settings override the profiles kept by Studio: with
`STUDIO_PROFILES` or any other `STUDIO_*` setting (but `STUDIO_APP_DATA`,
the session keys and the Idea Lake paths, which only prefill Settings), Studio reads its profiles from the environment as
described below, and Settings shows them without editing. Use this for
tests, CI and the old launchers.

## Several profiles

One Studio can serve several Instagram profiles (for example `spati` for
`@spat.i00` and `auxio` for `@auxio.it`, the ids the
[publisher](../publisher/README.md#several-profiles) uses too). Each profile
has its own content folders, renders, dated folders, queue (a local folder
or its own R2 buckets and domain), account, time zone and secrets. Nothing
crosses profiles: each one gets its own calendar sources, queue store,
scheduler and planning, and its own routes under `/api/p/<id>/`
(`/api/p/spati/calendar`, `/api/p/auxio/schedule`, ...). `GET /api/profiles`
lists them by id and label only. When there are several, a **Profile**
selector sits at the right of the masthead; switching reloads the calendar
and the queue of that profile only, and the page remembers the choice.

Without `STUDIO_PROFILES` nothing changes: the environment variables of the
sections above make one profile, `default`, served at the routes without a
prefix as before.

### Add a profile

1. Write a profiles file, for example `profiles.json` next to your pages,
   listing **every** profile, the one you had included. `settings` holds the
   same `STUDIO_*` variables this README describes, as strings; relative
   paths resolve against the file's folder. Each profile sees only its own
   settings, never the environment's `STUDIO_*`:

   ```json
   {
     "profiles": [
       {
         "id": "spati",
         "label": "@spat.i00",
         "settings": {
           "STUDIO_CONTENT": "spati/content",
           "STUDIO_RENDERS": "spati/.reelforge-renders",
           "STUDIO_INSTAGRAM_ACCOUNT": "spat.i00",
           "STUDIO_TIMEZONE": "Europe/Rome",
           "STUDIO_SCHEDULE_TIMES": "12:30",
           "STUDIO_R2_ACCOUNT_ID": "<account id>",
           "STUDIO_R2_PRIVATE_BUCKET": "social-forge-queue",
           "STUDIO_R2_PUBLIC_BUCKET": "social-forge-media",
           "STUDIO_R2_PUBLIC_URL": "https://media.example.com"
         }
       },
       {
         "id": "auxio",
         "label": "@auxio.it",
         "settings": {
           "STUDIO_CONTENT": "auxio/content",
           "STUDIO_INSTAGRAM_ACCOUNT": "auxio.it",
           "STUDIO_TIMEZONE": "Europe/Rome",
           "STUDIO_QUEUE": "auxio/queue"
         }
       }
     ]
   }
   ```

2. Keep the secrets out of the file. Enter each profile's R2 keys in
   Studio with that profile selected ([R2 keys](#r2-keys)): each profile
   has its own entry in the credential store. Or set them, and
   `STUDIO_INSTAGRAM_TOKEN`, in the environment with the profile id in
   capitals at the end (`-` becomes `_`): `STUDIO_R2_ACCESS_KEY_ID_SPATI`,
   `STUDIO_INSTAGRAM_TOKEN_AUXIO`. A secret written in the file stops
   Studio and names the variable to use instead.
3. Start Studio with the file:

   ```sh
   STUDIO_PROFILES=/path/to/profiles.json \
     STUDIO_R2_ACCESS_KEY_ID_SPATI=... STUDIO_R2_SECRET_ACCESS_KEY_SPATI=... npm start
   ```

   The startup log lists what each profile reads. An `id` is lowercase
   letters, digits, `-` and `_` (up to 32); two profiles cannot share one.
   A file that cannot be read, a setting that is not `STUDIO_*` or not a
   string, or a profile whose settings fail (a missing content folder, R2
   variables only half set) stops Studio at startup with the profile's id
   in the message.
4. For publishing on R2, give the new profile its own buckets and add it to
   the Worker's `PROFILES` with the same id ([publisher, Add a
   profile](../publisher/README.md#add-a-profile)).

## The contract

The post structure is owned by ReelForge, in its `contract/` folder. Studio
never imports ReelForge: it reads files only. The tests use a copy of the
contract pinned in `test/contract/`; `test/contract-source.json` records the
repository and the ref it was copied from.

To refresh the copy, or to pin another version, change `ref` in
`test/contract-source.json` and run, with a ReelForge checkout that has that
ref:

```sh
npm run contract:refresh -- /path/to/instagram-reel-forge
# or
REELFORGE_DIR=/path/to/instagram-reel-forge npm run contract:refresh
```

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Build the web app if it changed, then start the server (`scripts/start.mjs`; `./start.sh`, `start.cmd`). |
| `npm run build` | Build the web app into `dist/`. |
| `npm run serve` | Start the server on an existing build. |
| `npm test` | Run the tests once. |
| `npm run typecheck` | Check the types. |
| `npm run contract:refresh` | Copy the pinned contract from a ReelForge checkout. |

The tests run on macOS, Windows and Linux (CI runs them on all three). On
Windows without Developer Mode the tests that create symbolic links are
skipped, with that reason; the others run. `npm run contract:refresh` needs a
POSIX shell (Git Bash on Windows).

## How it works

- `server/` is a small Node HTTP server, organised by area like the web
  app: each area owns its sources, rules and routes under `server/<area>/`,
  and `server/app.ts` tries the routes of each area, then serves the web
  app, at `/` and at every area route (`/ideas`, `/publishing`, `/analytics`,
  `/community`, `/research`, `/distribution`, listed in `shared/areas.ts`).
  `server/http.ts` holds the HTTP helpers the areas share.
  `server/profiles.ts` reads the [profiles](#several-profiles) and
  `server/publishing/compose.ts` builds Publishing for one profile from its
  settings. `server/publishing/profileCalendar.ts` owns that profile's calendar:
  its sources and the order of the steps that add what Studio knows about the
  posts, and the view each consumer takes (`forScheduling` for the scheduler and
  the recorder, `forDisplay` for the page, `forPlanning` for the editorial
  changes); no other code chains those steps. `server/app.ts` serves each profile under `/api/p/<id>/` (and
  without the prefix when there is only one). The Idea Lake's routes are in
  `server/ideas/routes.ts` (the bodies they take are read by `requests.ts`,
  an idea is mapped to its card and details by `ideaView.ts`, a stage change
  is applied by `applyStageChange.ts`, which the follow-Publishing sync uses
  too, a note is saved by `noteSave.ts`, and the script note a move to Script
  creates is checked by `scriptCreate.ts`, beside `scriptMove.ts`): `GET /api/ideas` reads the profile's ideas
  source through `readIdeasSource` and returns
  `{ "configured": true, "stages": [{ "value", "label" }], "sections": [name], "ideas": [{ "path", "title", "section"?, "stage", "format"?, "priority"?, "hook"?, "posts"?, "version" }], "problems": [{ "path", "reason" }] }`
  (types in `shared/ideaLake.ts`; `path`, below the ideas source, is an
  idea's id), or `{ "configured": false, "reason" }`
  without a folder to read. It reads the `ideas` path of the profile's
  Idea Lake paths (`ideaLake` of `StudioProfile`, `server/setup/ideaLake.ts`).
  `GET /api/ideas/note?path=<path>` reads one idea for its details panel:
  `{ "path", "title", "section"?, "stage", "format", "source", "priority", "hook", "body", "version", "obsidian"?, "posts"? }`
  (`IdeaDetails`; a field the note lacks is `""`, `priority` is `"subito"` or `""`;
  `posts`, on a card too, are the post ids the note's `reelforge` links, a
  `[[wikilink]]` read as the folder it names, absent when none).
  `PUT /api/ideas/note` with `{ "path", "version", "fields"?: { "format"?, "source"?, "priority"?, "hook"?, "section"? }, "body"? }`
  (`IdeaUpdate`; a field left out is kept, an empty one removed; a new
  `section` moves the note, 400 `unknown-section` or `no-vault`, 409
  `name-collision`, 500 `not-writable` or `failed`) saves the note and answers its new
  `IdeaDetails`, whose `path` is the new one after a move. Refusals are
  `{ "code", "error" }` (`IdeaRefusal`): 409 `changed-outside-studio` when
  the note no longer has `version`, 404 `not-found` for no idea note at the
  path inside the ideas folder, 404 `not-configured` without an ideas
  folder, 400 `invalid` for a request without path and version or with a
  field that is not text (or a priority other than `subito` or empty).
  `GET /api/ideas/post-choices` returns the posts an idea can link,
  `{ "posts": [{ "id", "name", "date"?, "candidate"? }] }` (`PostChoice`;
  `id` is the post id without the date), from the profile's calendar
  (`postChoices` in `server/ideas/postLinks.ts`). `PUT /api/ideas/links` with
  `{ "path", "version", "posts": [id] }` (`IdeaLinksUpdate`) writes them to
  `reelforge` and answers the new `IdeaDetails`, with the refusals of a save
  and 400 `invalid` for a new post that is not among the choices.
  Publishing has its routes in `server/publishing/routes.ts`: it serves
  `GET /api/calendar`, which returns the calendar data as JSON:
  `{ "posts": [{ "id", "cf", "name", "kind", "date", "time"?, "state", "published"?, "themes"?, "themeHistory"?, "permalink"?, "offPlan"?, "dateSource", "alsoIn"?, "hook"?, "caption"?, "preview"?, "readiness"?, "overdue"?, "draftSoon"?, "queueItem"?, "options"? }], "problems": [{ "source", "path", "message" }], "signals", "candidates"?, "candidatePool"?, "attention", "scheduling"?, "timeZone"? }`,
  where `signals.sameTheme`, present when an ideas file is configured, is
  `[{ "theme", "posts": [id, id], "days" }]`, `queueItem` is the id of the
  queue item that holds the post and `scheduling`, present with
  [scheduling](#schedule-a-post) on, is `{ "times" }`.
  `server/publishing/signals/` computes the signals on the posts of any calendar source;
  `server/publishing/signals/sameTheme.ts` adds the themes, their history and the
  same-theme pairs; `server/publishing/ideasFolder.ts` reads the ideas source, a file
  through `server/publishing/ideas.ts` (the ideas file parser) or a folder of notes
  through `server/publishing/ideasFrontmatter.ts` (the frontmatter parser).
  `server/publishing/candidates/` lists a shortlist of undated posts under each empty
  day in `candidates`, `[{ "date", "candidates" }]`, and the whole ranked
  list in `candidatePool`; a candidate carries its `themes`, and in a day's
  shortlist `sameTheme`, `[{ "theme", "post", "name", "date" }]`, the posts
  near that day that share one. `server/publishing/preview.ts` finds the preview image of a
  post or a candidate, served by `GET /api/preview?id=<id>`;
  `server/publishing/details.ts` adds the title, hook, caption and preview of each post.
  `server/publishing/attention/` adds the readiness of each post (`readiness.ts`) and
  the `attention` list (overdue posts, scheduled drafts, broken links,
  published twins); `slides.ts` flags the carousels over 10 slides. The
  plan B export is `exportFiles` of `server/publishing/postMedia.ts`, streamed
  as a stored ZIP by `server/zip.ts`. The
  posts without a theme are added by `server/publishing/signals/sameTheme.ts`.
  `server/publishing/calendar.ts` merges the sources with the date precedence,
  `server/publishing/project.ts` reads the project folder, `server/publishing/publication.ts`
  checks `publication.json` against the contract, `server/publishing/config.ts` reads
  the environment, `server/publishing/sources/datedFolders.ts` reads the scheduled
  folders named by date, `server/publishing/sources/queue.ts` reads the publishing
  queue, `server/publishing/sources/instagram.ts` reads and matches the Instagram
  media (`instagramToken.ts` reads the publisher's `token.json`),
  `server/publishing/recordPost.ts` records a post published outside Studio.
  `server/publishing/scheduling/` schedules and unschedules: `checks.ts` holds
  the checks (pure, shared by every store), `store.ts` the queue store
  interface with its conditional writes and what both stores share
  (`removeItems`, the key pattern, `findItem`), `localStore.ts` the
  local-folder store, `r2Store.ts` the R2 store, `record.ts` the record of a
  published item in its post folder, `afterPublication.ts` the record and
  cleanup actions (run behind the scheduler's mutex in `index.ts`),
  `config.ts` the `STUDIO_SCHEDULE_*` settings and
  `STUDIO_INSTAGRAM_ACCOUNT`.
- `src/` is the Vue 3 web app, built with Vite. `src/App.vue` is the
  shell: the masthead with every area (`src/shell/AreaNav.vue`), the open
  area read from the page path (`src/shell/useArea.ts`), and the screen of
  that area. Areas not built yet show `src/shell/ComingArea.vue`. The Idea
  Lake lives in `src/ideas/`: `IdeaLakeView.vue` loads `GET /api/ideas`,
  `IdeaBoard.vue` lays out the stage columns and `IdeaCard.vue` is one
  idea. The
  Publishing screens live in `src/publishing/`: `PublishingView.vue` asks
  the server for the calendar once and shows one month at a time, with
  each post in its day.
  `src/publishing/components/CalendarMonth.vue` is the month (grid or agenda),
  `PostChip.vue` a post, `PostDetails.vue` its details panel,
  `ScheduleControl.vue` its Schedule, Move and Unschedule control,
  `WeekQuota.vue` the weekly reel count, `WeekSummary.vue` the summary of
  the current week above the month, `NeedsAttention.vue` the
  attention list, `DayCandidates.vue` the shortlist of an empty day,
  `CandidateDetails.vue` and `CandidatePool.vue` the candidate panels;
  `src/tokens.css` holds the design tokens, described with the rest of the
  visual system in [DESIGN.md](DESIGN.md).
- `shared/` holds the types both sides use for the calendar data, and
  `shared/areas.ts` the list of areas with their routes and issues.
