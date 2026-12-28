#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
OPENCODE_WEB_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"
export PROJECT_DIR PORT OPENCODE_WEB_DIR

# This project is dependency-free static HTML; copying public/ into dist/ is its build.
/usr/bin/time -p mkdir -p "$PROJECT_DIR/dist" "$OPENCODE_WEB_DIR"
/usr/bin/time -p cp -a "$PROJECT_DIR/public/." "$PROJECT_DIR/dist/"
/usr/bin/time -p node -e 'const fs=require("node:fs"); const path=require("node:path"); const project=process.env.PROJECT_DIR; const directory=path.join(project,"dist"); fs.writeFileSync(path.join(process.env.OPENCODE_WEB_DIR,"deployment-output.json"), JSON.stringify({project,directory}));'
/usr/bin/time -p test -f "$PROJECT_DIR/dist/index.html"

# Keep the server in the foreground so the controller can supervise its lifecycle.
/usr/bin/time -p python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$PROJECT_DIR/dist"
