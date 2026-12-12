# Explore Cangshan

A full-screen MapLibre map of Cangshan near Dali. No backend, API key, or CI service required.

## Local development

Use Node.js 22.13+ and npm. Map preparation also needs Bash, curl, tar and the [standalone pmtiles CLI](https://github.com/protomaps/go-pmtiles/releases) (tested with 1.31.2). Install the executable on your PATH or as `.map-cache/pmtiles` in this project. From this directory:

```sh
npm ci
npm run prepare:map
npm run dev
```

Open the URL Vite prints (normally http://localhost:5173). Drag to pan, scroll or pinch to zoom, and right-drag or use two fingers to rotate. The compass restores north and resets tilt. The target returns to the starting view, not your GPS location. Coordinates refer to the center of the viewport.

## Map data

`npm run prepare:map` needs internet access. It extracts the region in `src/config/region.json` from the latest [Protomaps v4 basemap](https://docs.protomaps.com/basemaps/downloads) through zoom 15 and verifies the archive. The script also caches a pinned Protomaps font and sprite bundle. Generated files in `public/maps/` and `.map-cache/` are ignored by Git. Rerun preparation to refresh the data or after changing the region, then rebuild. Ordinary builds do not fetch map data.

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
