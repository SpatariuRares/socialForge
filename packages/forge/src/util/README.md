# pyformat

`@social-forge/forge`: numbers written and added as Python writes and adds them, for the
outputs that must read as ReelForge's did. JavaScript differs on exact ties (Python rounds them to
even, `toFixed` away from zero), on whole floats (`-15.0` against `-15`), on infinities and on
the switch to exponents; Python's `sum()` of floats is compensated (Neumaier) since 3.12.

| Export | Python |
| --- | --- |
| `repr(x)` | `repr(x)` of a float: `-15.0`, `1e-05`, `inf` |
| `fixed(x, n)` | `f"{x:.{n}f}"`, ties to even |
| `percent(x, n)` | `f"{x:.{n}%}"` |
| `general(x)` | `f"{x:g}"` |
| `round(x, n)` | `round(x, n)`, ties to even |
| `sum(values)` | `sum(values)` of floats |

It has no dependencies and no command. The areas of packages/forge import it (`src/util/pyformat.ts`);
`npm ci` in packages/forge builds it with the rest.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project pyformat
```

The cases are those of [`contracts/media/golden/format.json`](../../../../contracts/media/golden/format.json),
written by ReelForge v0.16.0.

# tool-lookup

`@social-forge/forge`: where a command-line tool is that the engine runs and never bundles.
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

It has no dependencies and no command. packages/forge/src/images (codex, agy) and packages/forge/src/repository
(git) import it (`src/util/tool-lookup.ts`).

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project tool-lookup
```
