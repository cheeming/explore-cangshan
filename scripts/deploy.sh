#!/usr/bin/env bash
set -euo pipefail

: "${S3_BUCKET:?Set S3_BUCKET to the destination bucket name}"
: "${CLOUDFRONT_DISTRIBUTION_ID:?Set CLOUDFRONT_DISTRIBUTION_ID}"

base=$(node --input-type=module -e "
  import { resolveConfig } from 'vite'
  console.log((await resolveConfig({}, 'build', 'production')).base)
")
if [[ ! $base =~ ^/([a-zA-Z0-9_-]+/)+$ ]]; then
  printf 'Refusing deployment without a valid non-root prefix: %s\n' "$base" >&2
  exit 1
fi
destination="s3://${S3_BUCKET}${base}"

# Sync from public: Vite gives the copies in dist fresh timestamps on each build.
aws s3 sync public/maps/ "${destination}maps/" --cache-control 'public,max-age=3600,no-transform'
aws s3 sync dist/assets/ "${destination}assets/" \
  --cache-control 'public,max-age=31536000,immutable'
aws s3 cp dist/ "$destination" --recursive --exclude 'assets/*' --exclude 'maps/*' --exclude 'index.html' \
  --cache-control 'no-cache'
aws s3 cp dist/index.html "${destination}index.html" --cache-control 'no-cache'
aws cloudfront create-invalidation --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" \
  --paths "${base%/}" "${base}*"
