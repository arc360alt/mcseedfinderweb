#!/bin/sh
# Serves the site locally. Workers and WebAssembly need http://, not file://.
cd "$(dirname "$0")/web"
PORT=${1:-8080}
echo "Seedmap on http://localhost:$PORT"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
