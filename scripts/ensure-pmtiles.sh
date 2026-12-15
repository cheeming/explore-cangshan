ensure_pmtiles() (
  set -euo pipefail
  mkdir -p .map-cache
  if command -v pmtiles >/dev/null || [[ -x .map-cache/pmtiles ]]; then exit 0; fi

  version=1.31.2
  case "$(uname -sm)" in
    'Linux x86_64')
      asset="go-pmtiles_${version}_Linux_x86_64.tar.gz"
      digest=3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f ;;
    'Linux aarch64'|'Linux arm64')
      asset="go-pmtiles_${version}_Linux_arm64.tar.gz"
      digest=f8bd47e7ea866863489cad588fbaf2f31f42e5821f7a03f009b3769f05801cb1 ;;
    'Darwin x86_64')
      asset="go-pmtiles-${version}_Darwin_x86_64.zip"
      digest=1f0dc02eee6c58312dd6c509faee1b5c32f0596568af1bf51f1b034e7a88a65 ;;
    'Darwin arm64')
      asset="go-pmtiles-${version}_Darwin_arm64.zip"
      digest=40528f7f616fcbf91207cd48c8fc023d213f6d86c0bf1f748732803d1880f3d ;;
    *)
      printf 'Install the pmtiles CLI from https://github.com/protomaps/go-pmtiles/releases into .map-cache/ or your PATH.\n' >&2
      exit 1 ;;
  esac

  work=$(mktemp -d .map-cache/pmtiles-install.XXXXXXXX)
  trap 'rm -rf "$work"' EXIT
  printf 'Downloading pmtiles CLI %s for %s\n' "$version" "$(uname -sm)"
  curl -fsSL --retry 3 "https://github.com/protomaps/go-pmtiles/releases/download/v$version/$asset" -o "$work/$asset"
  node --input-type=module - "$work/$asset" "$digest" <<'JS'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const [, , file, expected] = process.argv
if (createHash('sha256').update(readFileSync(file)).digest('hex') !== expected) {
  throw new Error('pmtiles CLI checksum mismatch; refusing to install')
}
JS
  if [[ $asset == *.zip ]]; then
    unzip -q "$work/$asset" pmtiles -d "$work"
  else
    tar -xzf "$work/$asset" -C "$work" pmtiles
  fi
  chmod +x "$work/pmtiles"
  mv "$work/pmtiles" .map-cache/pmtiles
)

ensure_pmtiles
export PATH="$PWD/.map-cache:$PATH"
