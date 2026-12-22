# pyformat

`@social-forge/pyformat`: numbers written and added as Python writes and adds them, for the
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

It has no dependencies and no command. The packages that use it (`packages/media`,
`packages/project`) depend on it as `file:../pyformat` and build it in their `prepare` script,
so `npm ci` in one of them is enough.

## Tests

```sh
npm --prefix packages/pyformat ci
npm --prefix packages/pyformat test
```

The cases are those of [`contracts/media/golden/format.json`](../../contracts/media/golden/format.json),
written by ReelForge v0.16.0.
