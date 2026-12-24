# mcp

`@social-forge/mcp` is the MCP server that tells an AI how to use Social Forge. It serves
skills through the MCP Skills extension
([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension)), from
[`skills/`](skills/), and no tools.

## Use

```sh
npm --prefix packages/mcp ci          # installs and builds dist/
claude mcp add --scope user social-forge -- node "$PWD/packages/mcp/dist/main.js"
```

In Claude Code (v2.1.331 or later, signed in with `/login`), `/mcp` shows the server with
"Protocol 2026-07-28" and "View skills". A skill is `/social-forge:<skill>`, for example
`/social-forge:prepare-post`. After a change to a skill, restart the server: Reconnect in `/mcp`.

The engine commands the skills name must be built: `npm run setup` at the root, or
`npm --prefix packages/forge ci` and `npm --prefix packages/analytics ci`.

## Why skills, and why no tools

The skills follow the idea of [Freehand](https://github.com/microsoft/FreeHand) (Zeng et al.,
*Freehand: The Bitter Lesson Comes to Agent Harnesses*, arXiv 2612.02442): give a strong model a
terminal and the facts about its environment, and let it decide how to do the work. A
procedure that helped one model can hold back the next one.

So the server adds no tool that duplicates a command. The model runs the commands of the
packages in its terminal: `reelforge` (the engine, packages/forge), `forge-analytics`, Studio's
HTTP API. Each skill says:

- **The environment**: the commands, the files and the folders, what each check verifies and what
  each command writes. `--help` of each command and the READMEs have the details: a skill points to
  them and does not repeat them.
- **Constraints**: the rules that are real and do not move with the model. What the author
  approves, what costs money, what is live (the queue, publishing, deployments), what must have a
  source. Each constraint is short and says why.
- **What usually works**: the taste of the page, as observations, never as numbered steps.

A skill has no "Step 1, Step 2". When a command already enforces a rule (`reelforge check`), the
skill says the command exists and what it stops on, and does not restate the rule.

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
