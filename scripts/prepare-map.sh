#!/usr/bin/env bash
set -euo pipefail

mkdir -p .map-cache public/maps
work=$(mktemp -d .map-cache/prepare.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
export PATH="$PWD/.map-cache:$PATH"
if ! command -v pmtiles >/dev/null; then
  printf 'Install the pmtiles CLI from https://github.com/protomaps/go-pmtiles/releases into .map-cache/ or your PATH.\n' >&2
  exit 1
fi

bbox=$(node -e "const {west,south,east,north}=require('./src/config/region.json'); console.log([west,south,east,north].join(','))")
build=$(curl -fsSL --retry 3 https://build-metadata.protomaps.dev/builds.json | node --input-type=module -e '
  const builds = await new Response(process.stdin).json()
  const latest = builds.filter(b => b.version.startsWith("4.") && /^\d{8}\.pmtiles$/.test(b.key)).map(b => b.key).sort().at(-1)
  if (!latest) throw new Error("No compatible Protomaps v4 build found")
  console.log(latest)
')
printf 'Extracting %s from %s\n' "$bbox" "$build"
pmtiles extract "https://build.protomaps.com/$build" "$work/cangshan.pmtiles" \
  --bbox="$bbox" --maxzoom=15
pmtiles verify "$work/cangshan.pmtiles"

revision=028c18f713baecad011301ff7a69acc39bcc2ae7
assets=".map-cache/$revision.tar.gz"
if [[ ! -s "$assets" ]]; then
  curl -fsSL --retry 3 "https://codeload.github.com/protomaps/basemaps-assets/tar.gz/$revision" -o "$work/styles.tar.gz"
  mv "$work/styles.tar.gz" "$assets"
fi
tar -xzf "$assets" -C "$work" --strip-components=1 \
  "basemaps-assets-$revision/fonts" "basemaps-assets-$revision/sprites/v4"
mkdir -p public/maps/sprites
cp -R "$work/fonts" public/maps/
cp "$work"/sprites/v4/light* public/maps/sprites/
mv "$work/cangshan.pmtiles" public/maps/
node scripts/check-map.mjs
du -sh public/maps/cangshan.pmtiles public/maps
