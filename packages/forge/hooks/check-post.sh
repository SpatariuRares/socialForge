#!/usr/bin/env bash
# PostToolUse hook of the instagram-reel-forge plugin, on this package's compiled `reelforge`
# (ReelForge 0.16.0's hooks/check-post.sh, the same filter and the same exits). After a Write or
# Edit of a post's copy.json or facts.json, `reelforge hook-check` runs `check` on that post when
# the file is inside the content or examples folders of the project's reelforge.toml
# (packages/content, hook.ts). Exit 0 and silent when valid or outside content, exit 0 with
# stderr when extra project checks could not run, exit 2 with broken rules or failing checks.
#
# The bin is dist/cli/bin.js beside this folder (the package built: npm ci), or REELFORGE_BIN; it runs
# with the node on the PATH, or REELFORGE_NODE.
set -u
input=$(cat)
# Only payloads that edit a copy.json or facts.json reach reelforge.
[[ $input =~ \"file_path\"[[:space:]]*:[[:space:]]*\"[^\"]*(copy|facts)\.json\" ]] || exit 0
bin=${REELFORGE_BIN:-"$(cd "$(dirname "$0")/.." && pwd)/dist/cli/bin.js"}
node=${REELFORGE_NODE:-node}
if [[ ! -f $bin ]] || ! command -v "$node" >/dev/null 2>&1; then
  {
    echo "instagram-reel-forge: the reelforge command of packages/reelforge is not built ($bin) or node is not on PATH, so the post was not checked."
    echo "Build it: npm --prefix <socialForge>/packages/reelforge ci"
  } >&2
  exit 2
fi
printf '%s' "$input" | "$node" "$bin" hook-check
