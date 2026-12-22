# Repository contract

What `@social-forge/forge` (packages/forge/src/repository) takes over from ReelForge: the content repo
with the system git, `repository.py` (`tracked`, `commit_and_push`) and the git part of
`states.py` (which paths a move commits). packages/forge/src/content moves the folder and hands the move to
its `onTransition` seam; this package is that seam with git (`gitTransition`). It adds a push
setting ReelForge does not have and the command `forge-repository push`.

| What | Written by | Read by |
| --- | --- | --- |
| `content/.git` (a repo of its own, `origin` its remote) | people (a clone) | `approve`, `mark-published` through `gitTransition`, `forge-repository push` |
| the commit of a move, `<post>: approved` or `<post>: published` | `gitTransition` | git, the publishing apps |
| `FORGE_PUSH`, `FORGE_GIT` (environment) | people, the apps | `gitTransition`, `forge-repository push` |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/repository, test/content) |

No file format, no key of reelforge.toml and no folder changes: the commits are ReelForge's.

## The oracle

**ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e` (Python 3.14). To write
the golden cases again, from a ReelForge checkout at that commit, with git on the PATH:

```sh
uv run python <socialForge>/contracts/repository/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a plain project whose content/
is a git repo on `main` with a local bare remote, `remote.git` (no network); `setup` writes the
files and runs the git commands, then `reelforge approve|mark-published <post>` runs in a fresh
process with **no fake**: the real repository.py runs the real git. Every git command, of the
setup and of ReelForge, gets the same environment (`git_env`): author and committer `Forge Test
<forge@example.org>` at `2026-12-22T10:00:00+00:00`, `HOME` and `GIT_CONFIG_GLOBAL` under the
case (a minimal gitconfig: user, `init.defaultBranch=main`, no signing, no autocrlf), no system
gitconfig, `LANG=C`, `TZ=UTC`. So each commit, and its hash, is the same on both engines. Two runs
write the same file. After each step it keeps stdout, stderr, the exit code and the state of git:
HEAD and its commit, the files it changed, the tree, the working tree and the refs of the remote.

The cases: a tracked draft approved then published (the rest of content/, a modified file and a
half-done draft, left out of the commit), a draft git never tracked, a draft published by hand, a
post with several files, a push that fails (no remote; a remote whose pre-receive hook rejects
it), a commit that fails (a pre-commit hook), a git that always fails (`fakebin/git` first on the
PATH), no git at all, and a content folder that is not a repo of its own.

The tests replay them twice: in packages/forge/src/repository, `gitTransition` on the same move; in
packages/forge/src/content, `forge-content approve|mark-published` with the repository plugged in, which
must print ReelForge's stdout and stderr and exit with its code. Both compare the commit hash,
the changed files, the tree, the status and, with push `always`, the remote refs. The stderr of a
failing push is git's own: the cases need the git that wrote them (`git_version`) or one that
words its errors the same.

## What it does

After a move in a content folder that is a git repo of its own (`<content>/.git` exists),
packages/forge/src/content calls `onTransition` with the post, the repo, the old and new folders
(`<state>/<post>`) and the message. `gitTransition`:

1. finds git (below); missing: the move is not saved, `git is not installed or not found: install
   it, or set FORGE_GIT to its path`;
2. `git -C <repo> ls-files --error-unmatch -- <old>`: tracked, the commit has `<old>` and `<new>`;
   otherwise (a draft git never tracked, or a git that fails) only `<new>`. It reads the index, so
   it answers the same after the folder moved (ReelForge asks before);
3. `git -C <repo> add -- <paths>`, then `git -C <repo> commit -m <message> -- <paths>`: only those
   paths, the rest of content/ stays as it is;
4. by the push setting: `always` runs `git -C <repo> push origin HEAD:main` (ReelForge); `never`
   stops at the commit; `ask` stops at the commit and prints one line on stderr:

   ```
   <post>: committed, not pushed (push is ask): to push it, run forge-repository push <repo>
   ```

A step that fails says why, `<step>: <git's stderr, else its stdout, stripped>` (`add: …`,
`commit: …`, `push: …`), and packages/forge/src/content prints, exit 1, the folder moved, as ReelForge:

```
<post>: moved to <state>/, but not saved (<why>): save it by hand
```

**The push setting** is the `push` option of `gitTransition` (`never`, `ask`, `always`; an app
passes its own setting there), else the environment variable `FORGE_PUSH`, else `DEFAULT_PUSH`,
**provisionally `ask`**, one constant in `src/push.ts`. Another value stops before git runs, as a
move not saved: `FORGE_PUSH is "<value>": set it to never, ask or always`. It is not a key of
reelforge.toml.

**`forge-repository push [<repo>]`** pushes a repo committed and not pushed: `git -C <repo> push
origin HEAD:main`, `<repo>: pushed to origin main` on stdout. Without `<repo>`, the content folder
of the project (reelforge.toml from the current folder). A folder without `.git`, no git, a
project not found or a failing push stop with one line, exit 1; a wrong command line prints the
usage, exit 2.

**Where git is**, as packages/forge/src/images finds codex and agy, through packages/forge/src/util/tool-lookup.ts: the
configured path (the `git` option, else `FORGE_GIT`; one that is not an executable file stops,
`FORGE_GIT is <path>, which is not an executable file: point it at git or unset it`), then the
PATH of a login shell (`$SHELL -lc 'command -v git'`), then `/opt/homebrew/bin`,
`/usr/local/bin`, `/usr/bin`, `~/.local/bin` (on Windows `%ProgramFiles%\Git\cmd`, then `\bin`).
ReelForge runs `git` from the PATH of its process.

## Differences from ReelForge

| ReelForge | Here | Why |
| --- | --- | --- |
| commit and push, always | commit, then push by the setting: `always` is ReelForge; `never`; `ask` (the provisional default) does not push and names `forge-repository push` | the push default is the user's decision |
| `git` from the PATH of the process | `FORGE_GIT` (or the option), the login shell's PATH, then the known folders | a desktop app does not get the shell's PATH |
| no git: `add: [Errno 2] No such file or directory: 'git'` in the not-saved line | `git is not installed or not found: install it, or set FORGE_GIT to its path` | Python's OSError text; the case `no git at all` checks both |
| `tracked` before the folder moves | after (the hook runs after the move) | the same answer: ls-files reads the index |
| a git that cannot start: `<step>: <OSError>` | `<step>: spawn <path> ENOENT` (Node's error) | only for a git found and then gone |
| — | `forge-repository push` | the command `ask` names |

## Changes in ReelForge after v0.16.0

From `git log v0.16.0..develop` on repository.py, states.py and the git of cli.py: none. The
commits after v0.16.0 (94ab7a8, 914af21, 577842a, d3bcfa5) are the montage reel and do not touch
them; the montage is ported in packages/forge (models, media, compose, render) without a change
here.
