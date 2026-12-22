# repository

`@social-forge/forge` saves the moves of a post between its states in the content repo with
the system git, as ReelForge 0.16.0's repository.py does: the `onTransition` of packages/forge/src/content
(`gitTransition`), which commits the move (and pushes it, by the push setting), and the command
`forge-repository push`. The contract, the golden cases and the differences from ReelForge are in
[`contracts/repository`](../../../../contracts/repository/README.md).

## Use

```ts
import { main } from '@social-forge/forge'
import { gitTransition } from '@social-forge/forge'

await main(['approve', 'skydive'], io, { cwd: process.cwd(), onTransition: gitTransition({ push: 'always' }) })
```

`forge-content` and `reelforge` (packages/forge/src/cli) plug it in. A move in a content folder that is
a git repo of its own is committed with ReelForge's message (`<post>: approved`, `<post>:
published`) and files (the old and new folders, or only the new one for a draft git never
tracked); the rest of content/ is left as it is. Then the push setting:

| `push` | What |
| --- | --- |
| `always` | `git push origin HEAD:main`, as ReelForge; a failing push leaves the move not saved, exit 1 |
| `ask` (the provisional default, `DEFAULT_PUSH`) | no push; one line on stderr: `<post>: committed, not pushed (push is ask): to push it, run forge-repository push <repo>` |
| `never` | no push |

The setting is the `push` option, else `FORGE_PUSH`, else the default. git is the `git` option,
else `FORGE_GIT`, else the login shell's PATH, else `/opt/homebrew/bin`, `/usr/local/bin`,
`/usr/bin`, `~/.local/bin` (packages/forge/src/util/tool-lookup.ts).

```sh
forge-repository push            # the content folder of the project: git push origin HEAD:main
forge-repository push <repo>     # another repo
```

Errors are one line on stderr with exit code 1; a wrong command line prints the usage, exit 2.

## Library

| Export | What |
| --- | --- |
| `gitTransition(options)` | the `onTransition` of packages/forge/src/content with git |
| `tracked`, `commit`, `push`, `commitAndPush` | ReelForge's steps, `git -C <repo> …` |
| `systemGit`, `fixedGit`, `knownFolders`, `NO_GIT` | where git is |
| `pushMode`, `DEFAULT_PUSH`, `PUSH_MODES`, `askLine` | the push setting |
| `main`, `USAGE` | `forge-repository` |

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project repository
```

They need git (`/usr/bin/git`, or `FORGE_TEST_GIT`). The golden cases run on temporary repos with
a local bare remote and a fixed git environment, no network.
