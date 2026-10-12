#!/usr/bin/env sh
set -e
cd "$(dirname "$0")/.."
PORT="${PORT:-8080}"
docker build --load -t pm-app .
docker rm -f pm-app >/dev/null 2>&1 || true
docker run -d --name pm-app -p "127.0.0.1:${PORT}:8000" -v pm-data:/app/data --env-file .env pm-app
echo "Running at http://localhost:$PORT"
