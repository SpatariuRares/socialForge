# mcp

`@social-forge/mcp` is the MCP server that tells an AI how to use Social Forge. It serves
skills through the MCP Skills extension
([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension)), from
[`skills/`](skills/), and tools for every package, from [`src/tools.ts`](src/tools.ts).

## Use

```sh
npm --prefix packages/mcp ci          # installs and builds dist/
codex mcp add social-forge -- "$(command -v node)" "$PWD/packages/mcp/dist/main.js"
claude mcp add --scope user social-forge -- node "$PWD/packages/mcp/dist/main.js"
```

In Claude Code (v2.1.331 or later, signed in with `/login`), `/mcp` shows the server with
"Protocol 2026-07-28" and "View skills". A skill is `/social-forge:<skill>`, for example
`/social-forge:prepare-post`. After a change to a skill, restart the server: Reconnect in `/mcp`.

The engine commands the skills name must be built: `npm run setup` at the root, or
`npm --prefix packages/forge ci` and `npm --prefix packages/analytics ci`.

## Why skills, and what the tools are

The skills follow the idea of [Freehand](https://github.com/microsoft/FreeHand) (Zeng et al.,
*Freehand: The Bitter Lesson Comes to Agent Harnesses*, arXiv 2612.02442): give a strong model a
terminal and the facts about its environment, and let it decide how to do the work. A
procedure that helped one model can hold back the next one.

So the skills are the guide and the tools are only hands: each tool runs one command of a package
(or one route of Studio's API) and answers its exit code and output, nothing more. A model with a
terminal can run the same commands itself; the tools give a schema and work where there is no
terminal. Each skill says:

- **The environment**: the commands, the files and the folders, what each check verifies and what
  each command writes. `--help` of each command and the READMEs have the details: a skill points to
  them and does not repeat them.
- **Constraints**: the rules that are real and do not move with the model. What the author
  approves, what costs money, what is live (the queue, publishing, deployments), what must have a
  source. Each constraint is short and says why.
- **What usually works**: the taste of the page, as observations, never as numbered steps.

A skill has no "Step 1, Step 2". When a command already enforces a rule (`reelforge check`), the
skill says the command exists and what it stops on, and does not restate the rule.

## Tools

| Package | Tools |
| --- | --- |
| forge | `forge_info`, `forge_check`, `forge_fill`, `forge_render`, `forge_deliver`, `forge_sync`, `forge_three_check`, `forge_montage_silences`, `forge_montage_assemble`, `forge_presenter_track`, `forge_variants_check`, `forge_variants_rank`, `forge_approve` |
| analytics | `analytics_report` |
| studio | `studio_profiles`, `studio_calendar`, `studio_post_media`, `studio_analytics`, `studio_schedule_slots`, `studio_schedule_check`, `studio_schedule`, `studio_move`, `studio_unschedule` |
| publisher | `publisher_deploy_check`, `publisher_deploy` |
| prompter | `prompter_check`, `prompter_align` |
| voice-clone | `voice_clone_setup`, `voice_clone_status`, `voice_clone_prepare`, `voice_clone_speak` |

The forge tools take `project`, the page's project folder, and run there. The studio tools call
Studio at `STUDIO_URL` (default `http://127.0.0.1:4321`); Studio must be running. A tool whose
script is not built answers exit 127 with what to do.

Live or costly tools (`forge_approve`, `studio_schedule`, `studio_move`, `studio_unschedule`,
`publisher_deploy`, `voice_clone_setup`) are marked destructive and take `confirm: true`: the model
sets it only after the author said yes to that exact action, and the client still asks before the
call. No tool reads or prints a secret.

## Channel voices

Start Studio on this machine and choose the channel ID from `studio_profiles`.
Use `voice_clone_status` with `{"studioProfile":"demo"}` to check for a saved
voice. It returns the revision, duration and date, or a null voice. Recordings
and transcripts stay in Studio. Select **Voice** in Studio to import or replace
a voice. With authorized local recordings, `voice_clone_prepare` can also
create a voice in an empty channel through Studio's upload API.

`voice_clone_speak` takes `{"studioProfile":"demo","text":"Buongiorno."}`.
Supply an optional `revision` from the status to require that exact reference,
`seed` to vary the reading and `out` for a new absolute WAV path. The default
destination is the local Voice Clone takes directory. A missing channel,
changed reference or offline Studio stops the call.

For the standalone CLI store, use `profile` instead of `studioProfile` on
prepare and speak. MCP requires exactly one target, including for the CLI
profile named `default`. The standalone command line still has its default.

## Placeholders

A skill served over MCP is never written to disk, and the `reelforge` on the PATH may be the
Python ReelForge. So a skill writes `{{reelforge}}`, `{{forge-analytics}}` and the like, and the
server fills them at startup with the commands of this checkout (`src/server.ts`, `commands()`):

| Placeholder | Becomes |
| --- | --- |
| `{{root}}` | the root of this checkout |
| `{{reelforge}}` | `node <root>/packages/forge/dist/cli/bin.js`, the engine's `reelforge` |
| `{{forge-render}}`, `{{forge-content}}`, `{{forge-media}}`, `{{forge-media-gen}}`, `{{forge-presenter}}`, `{{forge-reader-test}}`, `{{forge-project}}`, `{{forge-repository}}` | the other bins of packages/forge |
| `{{forge-analytics}}` | `node <root>/packages/analytics/dist/bin.js` |
| `{{studio}}` | the command that starts Studio |
| `{{prompter}}` | `npm --prefix <root>/packages/prompter start --`, the listening screen |
| `{{voice-clone}}` | `npm --prefix <root>/packages/voice-clone start --`, the local voice profile |
| `{{publisher}}` | `npm --prefix <root>/packages/publisher run`, the publisher Worker's scripts (`deploy:check`, `deploy`) |
| `{{studio-url}}` | where Studio answers (`STUDIO_URL`, default `http://127.0.0.1:4321`) |

A script a skill needs to run lives in the repository, not in the skill
([`scripts/`](scripts/)), and the skill names it as `{{root}}/packages/mcp/scripts/<file>`.

## What MCP skills cannot carry

Claude Code ignores `allowed-tools`, `hooks`, `model`, `context`, `agent` and `metadata` in the
frontmatter of an MCP skill, and does not run `!` commands or `@` references. So:

- The ReelForge plugin's hook that ran `reelforge check` after each edit of copy.json or facts.json
  is not here: the skills say to run `{{reelforge}} check <post>` after an edit, and why.
- The plugin's subagents (`ideal-reader`, `post-writer`) are not here: the skills say how to start
  a fresh agent and with what prompt.

## Rules expire

Each skill ends with a line `Reviewed: <date>, <model>`. When the model changes, run the cases of
[`evals/`](evals/) with and without the skill: a skill that no longer helps is cut, not kept out of
habit.

## Develop

```sh
npm --prefix packages/mcp test        # the catalog loads, every placeholder is known, the protocol answers
npm --prefix packages/mcp run typecheck
```
