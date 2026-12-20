#!/bin/sh
# Start Studio on Linux or macOS: ./start.sh (needs Node.js 22.12 or later and "npm ci" once).
exec node "$(dirname "$0")/scripts/start.mjs" "$@"
