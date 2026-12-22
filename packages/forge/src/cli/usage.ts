/**
 * The texts of ReelForge's command line, byte for byte (cli.py of 0.16.0 with the montage commands
 * of develop, 94ab7a8): its docstring, which
 * `reelforge --help` prints and a wrong command line prints on stderr with exit 1, the usage of
 * `provider` and the lines of `variants` and `three` when their subcommand is wrong.
 * test/commands.test.ts checks them against contracts/reelforge/golden/cases.json.
 */

/** cli.py's USAGE, the docstring of the module. */
export const USAGE = `The engine command line: the commands that make a post, from the configuration (reelforge.toml,
found by walking up from the current folder) and from the brand pack, with nothing of the
publishing (queue, calendar, studio, which belong to the project). \`reelforge <command>\` (or
\`python -m reelforge <command>\`); a project extends it with its own commands (run, options).

    init [answers…]         # a new project here: reelforge.toml and a brand pack skeleton from
                            # the answers (flags or --answers <file.json>, reelforge/init.py);
                            # on a configured project it prints the configuration, writes nothing
    info [--json]           # the resolved project: root, folders, states, page, post types,
                            # brand pack and the [knowledge] files, for people or for skills
    provider                # each kind of work with its Provider and the ones the engine knows
    provider set <kind> <name>  # changes the Provider of a kind in [providers] of reelforge.toml:
                            # changes the line of that kind or adds it, and leaves the rest of
                            # the file byte-identical; stops, writing nothing, on an unknown kind
                            # or name or on settings the new Provider needs and the project lacks;
                            # a new Speech Provider says which section the voice file needs
    facts <type> <id>       # facts.json of the post from the source of its type (post_types of
                            # reelforge.toml), among the drafts or in the folder of its state
    sync                    # preview each model's example in the configured formats, in
                            # <renders>/preview/<model>/
    reference               # rewrite folders.reference with example projects for page.formats
    check <name>            # the rules on copy.json and facts.json, without composing, then any
                            # project checks declared in [checks] of reelforge.toml; also the
                            # formats of the post, the carousel assets ([[assets.required]] of
                            # brand.toml, assets.json of the post), and that the caption and the
                            # slide sources never cite facts.json \`inspiration\`, e.g.
                            #   skydive: slide 3 needs logos/alter.png, which is missing in …
    presenter-track <name>  # (extra dependencies) after the final audio: voice.wav analysed once
                            # into voices/presenter-track.json (visemes, talking bob, pose
                            # changes on the word timings of timings.json), which
                            # render reads to lip sync the talking poses; without it she stays
                            # still; run it again when the audio is redone
    montage assemble <name>  # a montage reel: the cuts of <post>/cuts.json (clip, in, out,
                            # zoom, focus) from the footage folder (\`footage\` of copy.json,
                            # relative to the project root) burned into
                            # <renders>/<name>/montage/footage.mp4 (1080x1920, 30 fps, H.264,
                            # punch-ins, 12 ms audio fades at each cut, HDR tone-mapped to SDR)
                            # and the cut audio, cleaned, as <post>/voices/voice.wav; encodes
                            # again only when cuts.json, a clip or the engine version change;
                            # stops on a missing clip, in >= out, out past the clip's end
    montage silences <name> [--json]  # the speech ranges of each clip of the footage folder
                            # (silencedetect -38 dB, 0.32 s), the raw material of a cuts.json;
                            # writes nothing
    fill <name>             # projects in <renders>/<name>/ for page.formats (reel, carousel, image)
                            # or, if copy.json has it, the \`formats\` of the post, e.g.
                            # {"formats": ["carousel"]} for a carousel-only post
    render <name>           # fill, check and render page.formats or the post formats (reel.mp4,
                            # post-N.jpg or post-N.mp4 for an animated
                            # slide, image.jpg);
                            # always write caption.txt and handoff.json
                            # reel audio at social level; stops if the reel is slow; then the
                            # [checks] after_render commands on <renders>/<name>/
    render <name> reel|carousel|image|caption  # only that piece, even when not configured;
                            # refresh handoff.json; immagine = image in this position
    deliver <name> [--force] [--json]  # a delivery to open with one command: check, render
                            # again only what changed (texts, facts, logos, brand pack, templates,
                            # engine version) or is missing, check order, number and size of the
                            # slides against the template, then <renders>/<name>/delivery/ with
                            # slides/01.jpg… (an animated one .mp4), caption.txt,
                            # preview.html (one page) and
                            # <name>.zip; prints the preview and the zip, --json every absolute
                            # path; --force renders everything again. Example:
                            #   reelforge deliver skydive && open out/skydive/delivery/preview.html
    variants check <name> [--json]  # the reader test ([reader_test] of reelforge.toml, the
                            # brief's [reader_test] over it): the effective settings, the text
                            # variants in <renders>/<name>/variants/NN/copy.json checked (the
                            # rules of check, exact duplicates), for each one the JSON its reader
                            # sees and the request to a fresh reader per profile, the readings
                            # still missing; e.g. variant 03: to read by dev-junior
    variants record <name> <id> <profile> <answer.json|-> [--opinion]  # one reader's answer,
                            # checked (the story, a score per criterion on the scale, the doubt
                            # and its slide) and kept with the text it read as its next reading
                            # (\`readings\` of the profile, 1 by default); a reading that does not
                            # hold is not kept, one more than asked stops: --opinion keeps it,
                            # shown by rank, never counted
    variants rank <name> [--json]  # the finalists, strictly above the threshold of every
                            # profile (the readings of a profile combined by its \`aggregate\`),
                            # by the lowest score then the id, with what each reader understood
                            # and the opinions, and finalists.zip; none: the recurring problems,
                            # exit 1
    variants pick <name> <id> [--prune] [--below "<reason>"] [--by <name>]  # the finalist
                            # chosen into the post's copy.json among the drafts (never an
                            # approved post), with the decision in choice.json (who, when, the
                            # scores, the finalists); --below picks a variant every reader read
                            # that is not a finalist, with the author's reason; an earlier choice
                            # goes to variants/choices/; \`check\` and \`render\` then stop if its
                            # visible text changes; --prune removes the other variants, their
                            # readings and the zip. Examples:
                            #   reelforge variants pick skydive 04
                            #   reelforge variants pick astra 05 --below "the new cover"
    variants unpick <name>  # the choice undone (kept in variants/choices/), copy.json as it is
    three check             # the Three.js models of the brand pack ([three] of brand.toml, the
                            # catalog): each model with its revision and its controls
    three preview <model> [control=value…]  # a still of one model (the catalog's defaults for
                            # the controls not given, \`face.pupil=80\` for a nested one),
                            # checked against the catalog, as <renders>/three/<model>.png.
                            # Example: reelforge three preview robot expression=felice gaze=15
    approve <name>          # after the texts are approved: from the drafts to the approved, with
                            # commit and push in the content repo (when content/ is not a git
                            # repo of its own, it just moves and says nothing was committed)
    mark-published <name>   # the published post among the published, with commit and push
                            # (the same without a repo of its own)
    record <name> --url=<permalink> --date=YYYY-MM-DD [--account=<handle>] [--formats=a,b]
                            # [--json]: a post already published by hand, recorded locally:
                            # publication.json (permalink, date, account, formats; account from
                            # page.account and formats from the post without them) and the folder
                            # moved to the published, every file kept; no network, no commit or
                            # push, no Instagram; the same record again does nothing, other data
                            # stops and keeps the original. Example:
                            #   reelforge record skydive --url https://www.instagram.com/p/EXAMPLE/
                            #     --date 2026-12-16 --account=my.page
    handoff <post> [--json]  # live Handoff contract for one post, with state, its formats and
                            # readiness; \`problems\` names each missing, empty or extra slide
    handoff --approved [--json]  # live Handoff contract for every approved post
    motion <reel.mp4>       # still stretches, beats and thresholds of a reel
    loudness <reel.mp4>     # the loudness of a reel (LUFS and peak), as it is
    illustration <name> "<subject>"  # the illustration of a slide with the project's Image
                            # Provider, among the drafts of the brand pack; in the post only
                            # once approved
    image <kind> <name> <prompt.txt> [references…]  # any image with the project's Image
                            # Provider, among the drafts of the brand pack: sheets (of the
                            # presenter), memes or illustrations
                            # illustration and image take --provider=<name>: another Image
                            # Provider declared in providers.images, for this run only
    outfit <sheet> <name>   # (extra dependencies) from the 3×2 sheet the cut-out poses
    expressions <sheet> <outfit> <1-4>  # the six half-length expressions of sheet n
    mouths <sheet> <outfit> <pose>  # (extra dependencies) from the 4×2 mouth sheet the six
                            # mouth patches of a talking pose and its fit file
    eyelids <sheet> <outfit> <pose>  # (extra dependencies) from the 2×1 eyelid sheet the
                            # eyelid patch of a talking pose, into its fit file: she blinks
    import-mascot <mascot folder> <outfit> [--force]  # (extra dependencies) a Talking
                            # Explainer mascot as an outfit: its poses, the mouths and the
                            # eyelids of its talking poses with their fit files, its faces
                            # as expressions, its fx stickers in fx/ beside the presenter,
                            # its sources in <outfit>-source/, the Talking Explainer license
                            # with each; prints the [presenter] values to paste; stops,
                            # writing nothing, on an existing outfit folder unless --force
                            # (which replaces it); no Image Provider
    hook-check              # (the Claude Code plugin hook) \`check\` on the post of the file in
                            # the PostToolUse payload on stdin; exit 2 with broken rules or
                            # failing checks, exit 0 with stderr if extra checks could not run
    --help, -h              # this list, from any folder; \`<command> --help\` too, except init
                            # and provider, which have their own

With \`--example\` texts and renders all live in <examples>/<name>/, never with the real posts;
with \`--content=<dir>\` and \`--out=<dir>\` the chosen content and renders in place of the project's.

The names of the first release still work as aliases: riferimento (reference), livello
(loudness), illustrazione (illustration), immagine (image, with the kinds fogli, meme and
illustrazioni), espressioni (expressions), render parts carosello, immagine and didascalia,
and --esempio.
`

/** provider.USAGE. */
export const PROVIDER_USAGE = `usage: reelforge provider [set <kind> <name>]`

/** The `sys.exit` of `case _` in cli._variants. */
export const VARIANTS_USAGE = `variants check|rank <name> [--json], variants record <name> <id> <profile> <answer.json|-> [--opinion], variants pick <name> <id> [--prune] [--below "<reason>"] [--by <name>], variants unpick <name>`

/** The `sys.exit` of `case _` in cli._three. */
export const THREE_USAGE = `three check, three preview <model> [control=value…]`

/** The help of `reelforge init` (argparse's, init.py), printed for -h or --help among its
 * arguments: packages/project prints its own. */
export const INIT_HELP = `usage: reelforge init [-h] [--answers ANSWERS] [--language LANGUAGE]
                      [--name NAME] [--mark MARK] [--tokens TOKENS]
                      [--closing CLOSING] [--voice VOICE]
                      [--page-type PAGE_TYPE] [--brand-from BRAND_FROM]
                      [--formats FORMATS] [--hashtags HASHTAGS]
                      [--emoji {yes,no}] [--presenter | --no-presenter]
                      [--background BACKGROUND] [--text TEXT]
                      [--accent ACCENT] [--brand BRAND]
                      [--display-family DISPLAY_FAMILY]
                      [--display-file DISPLAY_FILE]
                      [--display-weight DISPLAY_WEIGHT]
                      [--body-family BODY_FAMILY] [--body-file BODY_FILE]
                      [--body-weight BODY_WEIGHT] [--post-type POST_TYPE]
                      [--facts-command FACTS_COMMAND]
                      [--content-folder CONTENT_FOLDER]
                      [--renders-folder RENDERS_FOLDER]
                      [--examples-folder EXAMPLES_FOLDER]
                      [--brand-folder BRAND_FOLDER] [--drafts DRAFTS]
                      [--approved APPROVED] [--published PUBLISHED]
                      [--speech SPEECH] [--transcription TRANSCRIPTION]
                      [--images IMAGES] [--renderer RENDERER]
                      [--images-url IMAGES_URL] [--images-model IMAGES_MODEL]
                      [--images-key-env IMAGES_KEY_ENV]
                      [--images-size IMAGES_SIZE]

options:
  -h, --help            show this help message and exit
  --answers ANSWERS
  --language LANGUAGE
  --name NAME
  --mark MARK
  --tokens TOKENS
  --closing CLOSING
  --voice VOICE
  --page-type PAGE_TYPE
                        the page type [educational]. educational: One subject
                        explained per post: the hook opens a question, the
                        slides answer it with sourced facts. meme: One joke
                        per post: a setup and its punchline on one image, with
                        no facts to check. news-recap: The week's news in one
                        short recap whose length follows the news: 3 to 5
                        items, a headline and one line each, every one with
                        its source. promotional: One offer per post: the hook
                        opens on it, a checked proof holds it up, a call to
                        action closes it.
  --brand-from BRAND_FROM
  --formats FORMATS     comma-separated
  --hashtags HASHTAGS   separated by commas or spaces
  --emoji {yes,no}
  --presenter, --no-presenter
  --background BACKGROUND
  --text TEXT
  --accent ACCENT
  --brand BRAND
  --display-family DISPLAY_FAMILY
  --display-file DISPLAY_FILE
  --display-weight DISPLAY_WEIGHT
  --body-family BODY_FAMILY
  --body-file BODY_FILE
  --body-weight BODY_WEIGHT
  --post-type POST_TYPE
                        name[=model]
  --facts-command FACTS_COMMAND
                        name=command
  --content-folder CONTENT_FOLDER
  --renders-folder RENDERS_FOLDER
  --examples-folder EXAMPLES_FOLDER
  --brand-folder BRAND_FOLDER
  --drafts DRAFTS
  --approved APPROVED
  --published PUBLISHED
  --speech SPEECH       the Speech Provider
  --transcription TRANSCRIPTION
                        the Transcription Provider
  --images IMAGES       the Image Provider
  --renderer RENDERER   the Renderer
  --images-url IMAGES_URL
  --images-model IMAGES_MODEL
  --images-key-env IMAGES_KEY_ENV
  --images-size IMAGES_SIZE`
