#!/usr/bin/env bash
# WarmSeatAI — local development (Stage A). Everything runs offline.
#
#   ./scripts/dev.sh          # terminal 1: local backend  (:8088)
#   cd frontend && npm run dev  # terminal 2: Next.js app  (:3000)
#   open http://localhost:3000
set -euo pipefail
cd "$(dirname "$0")/.."
echo "WarmSeatAI local backend — http://127.0.0.1:8088/api/v1 (JSON store)"
echo "Frontend:            cd frontend && npm run dev  ->  http://localhost:3000"
exec python3 scripts/local_server.py
