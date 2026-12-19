# Explore Cangshan

A full-screen MapLibre map of Cangshan near Dali. No backend, API key, or CI service required.

## Local development

Use Node.js 22.13+, npm, Bash, curl and tar (plus unzip on macOS). From this directory:

```sh
npm ci
npm run prepare:elevation
npm run prepare:map
npm run prepare:contours
npm run prepare:routing
npm run dev
```

Open the URL Vite prints (normally http://localhost:5173). Drag to pan, scroll or pinch to zoom, and right-drag or use two fingers to rotate. The map stays flat. The compass restores north. Coordinates refer to the center of the viewport.

Tap the target to request your current location and center the map on the blue dot. This requires HTTPS or localhost and browser permission. The dot marks the last successful fix, not live tracking. Tap again to refresh it. Locations outside the regional map leave the view unchanged.

Search the local settlement and hiking landmark data by Chinese name, Pinyin with or without tones, English name, or decimal latitude and longitude. For example, `大波箐村`, `大波箐`, `Dà bō qìng` and `daboqing` all find the same village. `25.57140, 100.13900` opens that coordinate. Choose a result or use the arrow keys and Enter. Search works even when a label is hidden and does not send queries to a server.

Settlement labels start at zoom 9 for cities, 10 for towns, 11 for villages, 12 for hamlets and localities, and 13 for neighbourhoods. Tap a label to see its details.

Use the mountain button in the map controls to toggle contour lines. They are enabled by default and appear from zoom 11. The map shows 200 m contours at zoom 11, 100 m at zoom 12, then 50 m contours from zoom 13; every 100 m contour is emphasized and labelled. The visibility choice is remembered in this browser.

Select a landmark or basemap POI to see its details and copy its coordinates. Named peaks at or above 3,600 m appear from zoom 10. Zoom in for more peaks and attractions (11), places of worship and viewpoints (12), then springs, campsites and shelters (13). Labels are spaced to avoid overlap. Dashed rust lines indicate mapped paths, footways, steps and bridleways where available, not verified hiking routes.

Right-click the map on desktop or press and hold for about half a second on mobile to drop a pin at the exact coordinate. Drag the pin to reposition it, then copy its coordinates or use it as a route endpoint. Pins are not snapped during placement. Coordinate search results can also be used as endpoints, and can be mixed with pins and POIs.

## Hiking routes

Select a mountain peak and choose **Explore hiking routes** to discover up to ten connected one-way approaches. Each hike starts at the junction where it leaves the road for a mapped path or track. Discovery searches within 15 km of the summit and limits each route to 12 km. Roads at or below 2,100 m and roads with missing elevation data may account for at most 10% of the route. Only the portion above 2,100 m is exempt. All road walking is included in the distance, breakdown and GPX.

**Direct approaches** appear first, followed by **ridge traverses**. A traverse passes within 60 m horizontally of another named peak on the map. The first and last 150 m of the hike and peak markers within 150 m of the destination are excluded from this check. Traverse cards list nearby peaks in walking order and show total descent. Proximity does not confirm a summit visit.

Trailhead cards list nearby springs, cave entrances, viewpoints and named temples, picnic sites, attractions and passes within 60 m of the mapped walk. Select an **Alternative near** entry to see its own map line, elevation profile, conditions and GPX. Through alternatives use the same trailhead and endpoint, replace at least 500 m of trail with at least 500 m of different trail, and share at least the final quarter of the main approach.

A **Cave out-and-back** is a short side trip on a mapped trail passable in both directions, up to 300 m each way. Both legs count toward the distance and appear in the GPX. All variants may be up to 25% longer within the same 12 km limit. Discovery shows up to two alternatives per trailhead and ten routes in total. Landmark names indicate proximity only; routes never jump across gaps to reach them.

Discovery first tries mapped trail points whose summit gaps are within 5 m of the smallest gap. If none yields a qualifying approach, it tries the remaining endpoints in order of increasing gap, up to 500 m. The remaining gap is shown separately and is not routed or included in the GPX.

Permit-required ways, demanding mountain hiking (T3), alpine hiking (T4), and ways tagged with horrible or no trail visibility are included by default, with separate options to exclude each category. Routes using these ways show their mapped conditions and approximate distance in the route details; these tags may be incomplete or out of date and technical terrain may require mountaineering skills and equipment. Locked gates and explicit pedestrian restrictions remain excluded; higher SAC difficulty levels are not included.

Trailheads at 2,000–2,050 m are preferred, with other elevations allowed when needed. Approaches with more than 20% total road walking rank below less road-heavy alternatives, even when the roads are high enough to be exempt. Discovery also favors larger connected road networks and compares nearby start elevations in 50 m bands. Within the same band and road network, it prefers routes without permit requirements, then less road walking.

For overlap filtering, path/track segments within the upper 700 vertical metres below both mapped route endpoints are compared; pairs sharing more than 75% of the shorter section are deduplicated, while lower access starts may differ. An upper section must contain at least 500 m of trail in both routes to be used; otherwise, the full path/track portions are compared. Minimize the approaches panel to keep the selected route visible while exploring the map. Results are inferred from mapped pedestrian ways, not verified trailheads, and a missing result may mean the mapped network is incomplete.

Select a POI, dropped pin or coordinate result, then choose **Set start** or **Set end** in the popup. Repeat for the other endpoint to start routing automatically. Try `中和寺` to `中和峰`. You can mix map selections and search results to set or replace either endpoint. Drag a dropped-pin endpoint marker to move it and recalculate the route. Use the route panel to swap, clear or download a GPX track.

The browser loads the regional graph only after both endpoints are selected; map exploration, pin placement and setting only one endpoint do not load routing data. The panel shows download progress while the graph is first fetched. A Web Worker runs A* locally, prioritizing footways and paths over tracks and roads. The worker and graph are reused for later routes and released after 10 minutes of inactivity. Distance is measured along the selected network, not by routing cost. Manual route endpoints use mapped walking segments within 150 m and continue to exclude T3/T4 and horrible/no-visibility ways. Peak-approach discovery instead searches for a reachable mapped trail ending within 500 m of the summit, with T3/T4 and horrible/no-visibility ways included by default. Endpoint gaps are shown separately and are **not** routed or included in route distance or GPX. Dropped pins remain at their chosen coordinates unless dragged. If no nearby segment or connected route exists, the planner reports it instead of inventing a connection.

The route panel also shows estimated starting/ending and minimum/maximum elevation, cumulative ascent/descent, and an interactive elevation profile. Hover or drag across the chart to mark that point on the map and inspect distance, elevation and grade; keyboard users can use the arrow keys. Collapse the chart to make more room for the map. Swapping endpoints reverses the route profile when the same network route is available.

The elevation model is sampled from Copernicus DEM GLO-30, a roughly 30 m digital surface model in the EGM2008 vertical datum (which can include vegetation and buildings). OSM elevations are preserved for POIs where available; otherwise the popup shows a `~` DEM estimate. Route elevations are sampled at intervals no greater than about 30 m, smoothed over a roughly 60 m window, and changes smaller than 5 m are ignored when calculating ascent/descent. These are estimates, not survey-grade values. They do not account for weather or turn-restriction relations. Check local trail access, closures and conditions before using a route.

The GPX download includes `<ele>` values for sampled route points and source attribution in its metadata. Missing elevations remain missing; they are never written as zero.

## Map data

The npm `pmtiles` library is not the [standalone PMTiles CLI](https://github.com/protomaps/go-pmtiles/releases). `npm run prepare:map` uses `.map-cache/pmtiles` or an executable on your PATH. If neither exists on Linux or macOS (x86_64 or ARM64), it downloads CLI 1.31.2, checks the release archive's SHA-256 and installs it in `.map-cache/` without sudo. On other platforms or if GitHub downloads are blocked, install the executable manually in either location.

`npm run prepare:map` needs internet access. It extracts the region in `src/config/region.json` from the latest [Protomaps v4 basemap](https://docs.protomaps.com/basemaps/downloads) through zoom 15 and verifies the archive. The script also caches a pinned Protomaps font and sprite bundle. Generated files in `public/maps/` and `.map-cache/` are ignored by Git. Rerun preparation to refresh the data or after changing the region, then rebuild. Ordinary builds do not fetch map data.

`npm run prepare:pois` rebuilds `public/maps/cangshan-pois.geojson` from the local archive without a map download. Map preparation, `dev` and `build` run this extraction automatically if the overlay is missing or older than the archive, extractor, landmark configuration or prepared elevation grid. Categories and zoom thresholds are in `src/config/landmarks.json`. OSM elevation tags are preserved; the prepared DEM supplies estimates when those tags are absent. Tone-marked Pinyin is generated locally from Chinese landmark names during extraction. Pronunciations may differ from local usage.

`npm run prepare:fonts` scans regional map labels and the landmark overlay, then extracts only the needed Noto Sans Regular, Medium and Italic glyph ranges from the cached bundle. Map preparation, `dev` and `build` do this automatically when the overlay changes. The full bundle stays in `.map-cache/`, outside the deployment. MapLibre draws Chinese characters using device fonts.

`npm run prepare:elevation` downloads the four [Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/) GeoTIFF tiles covering the region from the public AWS dataset, verifies their S3 ETags, and caches them under `.map-cache/elevation/`. It creates a bilinearly sampled, one-arc-second regional grid at `.map-cache/cangshan-elevation.bin`. The raw tiles and working grid are local preparation inputs and are not deployed.

Run `npm run prepare:elevation` before `npm run prepare:map`, `npm run prepare:contours` and `npm run prepare:routing`, or run `make prepare` to do all four in order. Contour preparation uses the existing local elevation grid and creates zoomed vector tiles in `public/maps/cangshan-contours.pmtiles`; it does not download additional elevation data. POI extraction uses OSM elevation tags first and samples the prepared grid as a fallback. Routing preparation samples elevations along mapped ways, adding intermediate points so route profiles have no gaps larger than about 30 m. `npm run prepare:routing` downloads the [Geofabrik Yunnan extract](https://download.geofabrik.de/asia/china/yunnan.html) on first use, verifies its published checksum, and caches it as `.map-cache/yunnan.osm.pbf`. Rerun preparation after changing the region or data rules. Use `make contours` to regenerate contours from the cached DEM alone, `npm run prepare:elevation -- --refresh` to re-download the four DEM tiles, and `npm run prepare:routing -- --refresh` for fresh OSM data.

To refresh the source data from the internet, run:

```sh
make refresh-data
```

This refreshes the Copernicus DEM tiles and Geofabrik OSM extract, then fetches the latest Protomaps basemap. It rebuilds the POIs/fonts, contour tiles and routing graph in order. To refresh only one source, use `npm run prepare:elevation -- --refresh` for DEM, `npm run prepare:map` for the basemap, `make contours` for contours from the cached elevation grid, or `npm run prepare:routing -- --refresh` for OSM.

The generated `public/maps/cangshan-routing.bin` is gzip-compressed JSON derived from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), enriched with Copernicus elevation samples. Serve it as a binary file **without** a `Content-Encoding: gzip` header; the worker handles decompression. `public/maps/cangshan-contours.pmtiles` contains 50 m vector contours derived from Copernicus DEM GLO-30; the map requests only visible tiles when contour lines are enabled. The generated `public/maps/cangshan-pois.geojson` includes OSM or estimated DEM elevations. Neither the raw OSM extract nor raw elevation tiles are deployed.

Copernicus requires this source notice when communicating or distributing adapted elevation data: **“Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.”** See the [Copernicus DEM terms](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM). This is not a CC BY dataset; follow the current Copernicus terms when redistributing it.

The browser needs WebGL 2 and access to the app host only. MapLibre requests byte ranges of `maps/cangshan.pmtiles` and loads glyphs and sprites from the same origin. The map style, camera and display zoom limits are in `src/config/map.ts`. Zoom levels above 15 magnify the existing detail. Keep the Protomaps and OpenStreetMap attribution visible. This is self-hosting, not a disconnected browser cache: visitors still need to reach your website.

## Local production check

```sh
npm test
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
