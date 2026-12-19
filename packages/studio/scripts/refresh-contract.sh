#!/bin/sh
# Refresh test/contract/ from a ReelForge checkout, at the ref recorded in
# test/contract-source.json.
#
#   npm run contract:refresh -- <path to a ReelForge checkout>
#   REELFORGE_DIR=<path> npm run contract:refresh
#
# To pin another version (for example a tag), change "ref" in
# test/contract-source.json and run this script again.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
source_file="$here/test/contract-source.json"
target="$here/test/contract"

checkout=${1:-${REELFORGE_DIR:-}}
if [ -z "$checkout" ]; then
  echo "usage: refresh-contract.sh <ReelForge checkout> (or set REELFORGE_DIR)" >&2
  exit 2
fi

ref=$(node -p "require(process.argv[1]).ref" "$source_file")
path=$(node -p "require(process.argv[1]).path" "$source_file")

git -C "$checkout" rev-parse --verify --quiet "$ref^{commit}" >/dev/null || {
  echo "ref $ref not found in $checkout (try git fetch --tags)" >&2
  exit 1
}

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
git -C "$checkout" archive "$ref" "$path" | tar -x -C "$scratch"

rm -rf "$target"
mv "$scratch/$path" "$target"
echo "test/contract/ now holds $path/ of ReelForge at $ref"
