# tool-lookup

`@social-forge/tool-lookup`: where a command-line tool is that the engine runs and never bundles.
A command launched from a desktop app (Studio) does not get the PATH of the user's shell, so a
tool is looked up in this order:

1. the configured path: the caller's option (a setting), else its environment variable
   (`FORGE_CODEX`, `FORGE_AGY`, `FORGE_GIT`); a configured path that is not an executable file
   stops with one line, it is never passed over;
2. the PATH of a login shell, `$SHELL -lc 'command -v <name>'` (`/bin/sh` without `SHELL`);
3. the known folders the caller gives, in order.

| Export | What |
| --- | --- |
| `find(lookup)` | the absolute path, or null when the tool is nowhere; `ToolLookupError` on a bad configured path |
| `loginShell(name, env, timeout)` | step 2 alone |
| `executable(path)`, `locations(folders, file)` | the pieces |

It has no dependencies and no command. packages/media-gen (codex, agy) and packages/repository
(git) depend on it as `file:../tool-lookup` and build it in their `prepare` script.

```sh
npm --prefix packages/tool-lookup ci
npm --prefix packages/tool-lookup test
```
