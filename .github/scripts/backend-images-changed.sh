#!/usr/bin/env bash
# Print true when a backend image build input changed; pushes to main always build.
set -euo pipefail
if [[ ${EVENT_NAME:-push} != pull_request ]]; then
  echo true
  exit 0
fi
: "${BASE_SHA:?}" "${HEAD_SHA:?}"
base=$(git merge-base "$BASE_SHA" "$HEAD_SHA")
changed=$(git diff --no-renames --name-only "$base" "$HEAD_SHA" -- \
  .dockerignore \
  infra/docker infra/scripts/check-speech-runtime.py \
  apps/api/pyproject.toml apps/api/uv.lock apps/api/alembic.ini \
  .github/workflows/ci.yml .github/workflows/deploy-check.yml \
  .github/scripts/backend-images-changed.sh \
  ':(exclude)infra/docker/web.Dockerfile')
if [[ -n "$changed" ]]; then echo true; else echo false; fi
