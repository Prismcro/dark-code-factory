#!/usr/bin/env bash
# Launch Trail MCP with a PATH Cursor's spawn env usually lacks (asdf/npm globals).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="${ASDF_DATA_DIR:-$HOME/.asdf}/shims:${HOME}/.asdf/shims:${HOME}/.asdf/installs/nodejs/23.2.0/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-/usr/bin:/bin}"
if ! command -v trail >/dev/null 2>&1; then
  echo "trail-mcp: 'trail' not found on PATH after asdf/homebrew prefixes; install: npm i -g @trailhq/trail-code" >&2
  exit 1
fi
exec trail mcp "$ROOT"
