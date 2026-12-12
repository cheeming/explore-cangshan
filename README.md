# Explore Cangshan

A full-screen MapLibre map of Cangshan near Dali. No backend, API key, or CI service required.

## Local development

Use Node.js 22.13+ and npm. From this directory:

```sh
npm ci
npm run dev
```

Open the URL Vite prints (normally http://localhost:5173). Drag to pan, scroll or pinch to zoom, and right-drag or use two fingers to rotate. The compass restores north and resets tilt. The target returns to the starting view, not your GPS location. Coordinates refer to the center of the viewport.

The initial position, zoom limits and raster source are in `src/config/map.ts`. The browser needs WebGL 2 and internet access. Tiles are requested directly from `tile.openstreetmap.org`, not from the app host. Check those requests separately in the browser's Network panel when evaluating connectivity. Keep attribution visible and allow the browser to send the origin as Referer. Follow the [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/); do not prefetch or bulk download tiles.

## Local production check

```sh
npm run lint
npm run build
npm run preview
```

The build type-checks the app and writes static files into `dist/`. Open http://localhost:4173/cangshan/ to test the production path. Development still serves `/`.

Production defaults to `/cangshan/`. To change it, set `VITE_BASE_PATH=/maps/cangshan/` in `.env.production.local` or export it in your shell before building, previewing and deploying. Use leading and trailing slashes. The deployment script reads the same Vite configuration and refuses to upload to the bucket root.

## Optional AWS deployment

Use an existing private S3 bucket with CloudFront OAC, the S3 REST origin, HTTPS and a cache policy with minimum TTL 0. Leave the origin path empty so the prefix is not applied twice.

CloudFront's default root object doesn't apply to subdirectories. Publish `scripts/cloudfront-viewer-request.js` as a CloudFront Function and associate it with **Viewer request** on the behavior covering both `/cangshan` and `/cangshan/` (e.g. the default behavior). If you already have a viewer-request function, merge the logic into it. Match the function's `base` to `VITE_BASE_PATH` if you change the prefix.

The function redirects `/cangshan` to `/cangshan/`, serves `/cangshan/index.html` for `/cangshan/`, and leaves other paths alone. `npm run deploy` does not install the function.

Authenticate with the AWS CLI locally, then set the deployment targets in your shell:

```sh
export AWS_PROFILE=your-profile
export S3_BUCKET=your-bucket-name
export CLOUDFRONT_DISTRIBUTION_ID=your-distribution-id
npm run deploy
```

This lints and rebuilds locally, uploads the assets before the HTML under `s3://your-bucket-name/cangshan/`, then invalidates only `/cangshan` and `/cangshan/*`. It overwrites matching keys but does not delete old assets. No AWS configuration is needed for `dev`, `build` or `preview`.
