# Explore Cangshan

A full-screen MapLibre map of Cangshan near Dali. No backend, API key, or CI service required.

## Local development

Use Node.js 22.13+, npm, Bash, curl and tar (plus unzip on macOS). From this directory:

```sh
npm ci
npm run prepare:map
npm run dev
```

Open the URL Vite prints (normally http://localhost:5173). Drag to pan, scroll or pinch to zoom, and right-drag or use two fingers to rotate. The map stays flat. The compass restores north. Coordinates refer to the center of the viewport.

Tap the target to request your current location and center the map on the blue dot. This requires HTTPS or localhost and browser permission. The dot marks the last successful fix, not live tracking. Tap again to refresh it. Locations outside the regional map leave the view unchanged.

Search the local settlement and hiking landmark data by Chinese name, Pinyin with or without tones, English name, or decimal latitude and longitude. For example, `大波箐村`, `大波箐`, `Dà bō qìng` and `daboqing` all find the same village. `25.57140, 100.13900` opens that coordinate. Choose a result or use the arrow keys and Enter. Search works even when a label is hidden and does not send queries to a server.

Settlement labels start at zoom 9 for cities, 10 for towns, 11 for villages, 12 for hamlets and localities, and 13 for neighbourhoods. Tap a label to see its details.

Select a landmark or basemap POI to see its details and copy its coordinates. Named peaks at or above 3,600 m appear from zoom 10. Zoom in for more peaks and attractions (11), places of worship and viewpoints (12), then springs, campsites and shelters (13). Labels are spaced to avoid overlap. Dashed rust lines indicate mapped paths, footways, steps and bridleways where available, not verified hiking routes.

## Map data

The npm `pmtiles` library is not the [standalone PMTiles CLI](https://github.com/protomaps/go-pmtiles/releases). `npm run prepare:map` uses `.map-cache/pmtiles` or an executable on your PATH. If neither exists on Linux or macOS (x86_64 or ARM64), it downloads CLI 1.31.2, checks the release archive's SHA-256 and installs it in `.map-cache/` without sudo. On other platforms or if GitHub downloads are blocked, install the executable manually in either location.

`npm run prepare:map` needs internet access. It extracts the region in `src/config/region.json` from the latest [Protomaps v4 basemap](https://docs.protomaps.com/basemaps/downloads) through zoom 15 and verifies the archive. The script also caches a pinned Protomaps font and sprite bundle. Generated files in `public/maps/` and `.map-cache/` are ignored by Git. Rerun preparation to refresh the data or after changing the region, then rebuild. Ordinary builds do not fetch map data.

`npm run prepare:pois` rebuilds `public/maps/cangshan-pois.geojson` from the local archive without a download. Map preparation, `dev` and `build` run this extraction automatically if the overlay is missing or older than the archive, extractor or landmark configuration. Categories and zoom thresholds are in `src/config/landmarks.json`. Names and elevations are included only where the source provides them. Tone-marked Pinyin is generated locally from Chinese landmark names during extraction. Pronunciations may differ from local usage.

`npm run prepare:fonts` scans regional map labels and the landmark overlay, then extracts only the needed Noto Sans Regular, Medium and Italic glyph ranges from the cached bundle. Map preparation, `dev` and `build` do this automatically when the overlay changes. The full bundle stays in `.map-cache/`, outside the deployment. MapLibre draws Chinese characters using device fonts.

The browser needs WebGL 2 and access to the app host only. MapLibre requests byte ranges of `maps/cangshan.pmtiles` and loads glyphs and sprites from the same origin. The map style, camera and display zoom limits are in `src/config/map.ts`. Zoom levels above 15 magnify the existing detail. Keep the Protomaps and OpenStreetMap attribution visible. This is self-hosting, not a disconnected browser cache: visitors still need to reach your website.

## Local production check

```sh
npm run lint
npm run build
npm run preview
```

The build type-checks the app and writes static files into `dist/`. Open http://localhost:4173/cangshan/index.html to test the production path. Development still serves `/`.

Production defaults to `/cangshan/`. To change it, set `VITE_BASE_PATH=/maps/cangshan/` in `.env.production.local` or export it in your shell before building, previewing and deploying. Use leading and trailing slashes. The deployment script reads the same Vite configuration and refuses to upload to the bucket root.

## Optional AWS deployment

Use an existing private S3 bucket with CloudFront OAC, the S3 REST origin, HTTPS and a cache policy with minimum TTL 0. Leave the origin path empty so the prefix is not applied twice.

Use the explicit URL `https://example.com/cangshan/index.html`. CloudFront's default root object doesn't apply to subdirectories. Serve the PMTiles file without HTTP content encoding or compression. Verify the host returns `206 Partial Content` and `Content-Range` for this request:

```sh
curl -sS -D - -o /dev/null --range 0-126 https://example.com/cangshan/maps/cangshan.pmtiles
```

Authenticate with the AWS CLI locally, then set the deployment targets in your shell:

```sh
export AWS_PROFILE=your-profile
export S3_BUCKET=your-bucket-name
export CLOUDFRONT_DISTRIBUTION_ID=your-distribution-id
npm run deploy
```

This lints and rebuilds locally, syncs `public/maps/` so unchanged map files aren't re-uploaded, uploads the assets before the HTML under `s3://your-bucket-name/cangshan/`, then invalidates only `/cangshan` and `/cangshan/*`. It overwrites matching keys but does not delete old assets. No AWS configuration is needed for `dev`, `build` or `preview`.

If a **separate parent site** syncs to the bucket root with `--delete`, exclude the map from that site's command, not from this project's deployment:

```sh
aws s3 sync ./dist/ "s3://${S3_BUCKET}/" --delete --exclude 'cangshan/*' --dryrun
```

Run this from the parent site. Check the preview before removing `--dryrun`. The pattern is relative to the sync root (no leading slash) and excludes matching keys from both upload and deletion. Adjust it if you change `VITE_BASE_PATH`.
