# polyline-simplify

A lightweight, zero-dependency, backward-compatible JavaScript polyline simplification library built on top of [Simplify.js](https://github.com/mourner/simplify-js) by Vladimir Agafonkin.

`polyline-simplify` preserves the fast Radial Distance + Ramer-Douglas-Peucker (RDP) core of Simplify.js while adding three practical features for mapping and GPS applications:

- **Zoom-aware simplification**: Automatically adapts simplification detail to map zoom levels using Web Mercator pixel projection (or projected planar coordinates).
- **Preserve important points**: Guarantees survival of mandatory indices (waypoints, checkpoints, intersections, landmarks) integrated directly into the simplification segments.
- **Maximum point limit (`maxPoints`)**: Enforces a hard upper bound on output size using geometric priority-queue RDP rather than naive slicing or uniform sampling.
- **100% backward-compatible**: Drop-in replacement for `simplify-js` positional calls `simplify(points, tolerance, highQuality)`.
- **Dual CJS & ESM + TypeScript**: Works in Node.js, browsers, and Web Workers with zero runtime dependencies.

---

## Installation

```bash
npm install polyline-simplify
```

---

## Quick Start

### ES Modules

```js
import simplify from 'polyline-simplify';

const simplified = simplify(routeCoordinates, {
    zoom: 14,
    pixelTolerance: 1.5,
    preserveIndices: [0, 100, 500, 999],
    maxPoints: 2000
});
```

### CommonJS

```js
const simplify = require('polyline-simplify');

const simplified = simplify(points, 5);
```

---

## Usage Examples

### 1. Original Simplify.js Compatibility

Existing positional calls continue to work identically:

```js
import simplify from 'polyline-simplify';

const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0.2 },
    { x: 2, y: 5 },
    { x: 3, y: 0.1 },
    { x: 4, y: 0 }
];

// Default tolerance = 1, highQuality = false
const a = simplify(points);

// Custom tolerance
const b = simplify(points, 2.5);

// High-quality mode (skips radial-distance pre-processing, runs pure RDP)
const c = simplify(points, 2.5, true);
```

### 2. Zoom-Aware Simplification

Lower zoom levels simplify more aggressively; higher zoom levels preserve finer geographic details.

```js
import simplify from 'polyline-simplify';

// Geographic coordinates: { x: lng, y: lat } or { lat, lng } or { lat, lon }
const gpsRoute = [
    { lat: 37.7749, lng: -122.4194 },
    { lat: 37.7751, lng: -122.4180 },
    // ...
];

const overview = simplify(gpsRoute, {
    zoom: 8,
    pixelTolerance: 1.5
});

const streetLevel = simplify(gpsRoute, {
    zoom: 16,
    pixelTolerance: 1.5,
    minZoom: 4,
    maxZoom: 18
});
```

### 3. Preserving Important Points

Ensure start/end points, delivery stops, or waypoints are never dropped. Mandatory points are integrated into the simplification process by simplifying each segment between consecutive mandatory points independently.

```js
const simplified = simplify(points, {
    tolerance: 5,
    preserveIndices: [0, 120, 350, 720, 999]
});
```

- First (`0`) and last (`points.length - 1`) points are always preserved.
- Duplicate indices are safely deduplicated; out-of-order indices are sorted internally without mutating your array.
- Invalid or out-of-range indices throw descriptive `TypeError` / `RangeError`.

### 4. Maximum Point Limit (`maxPoints`)

Bound output size while preserving route geometry using top-down priority-queue Ramer-Douglas-Peucker:

```js
// First simplifies with tolerance=2, then reduces further to <= 2000 points if needed
const capped = simplify(largeGpsTrace, {
    tolerance: 2,
    maxPoints: 2000
});

// Or reduce directly to at most 500 geometrically important points
const directCap = simplify(largeGpsTrace, {
    maxPoints: 500
});
```

> **Note:** If the number of mandatory points (first + last + unique `preserveIndices`) exceeds `maxPoints`, `simplify` throws a descriptive `RangeError` instead of silently discarding mandatory points.

### 5. Combining All Three Features

```js
import simplify from 'polyline-simplify';

const simplifiedRoute = simplify(routeCoordinates, {
    zoom: 14,
    pixelTolerance: 1.5,
    preserveIndices: [0, 100, 500, 999],
    maxPoints: 2000
});
```

---

## Map Library Integrations

### Google Maps Integration Example

Google Maps `LatLngLiteral` objects (`{ lat, lng }`) work directly in `'geographic'` mode without converting keys:

```js
import simplify from 'polyline-simplify';

function renderSimplifiedGoogleMapsPath(map, rawLatLngs, checkpointIndices) {
    const zoom = map.getZoom() ?? 12;

    const simplifiedPath = simplify(rawLatLngs, {
        zoom,
        pixelTolerance: 1.5,
        minZoom: 3,
        maxZoom: 19,
        preserveIndices: checkpointIndices,
        maxPoints: 2000
    });

    const polyline = new google.maps.Polyline({
        path: simplifiedPath,
        geodesic: true,
        strokeColor: '#1a73e8',
        strokeWeight: 4,
        map
    });

    return polyline;
}
```

### Leaflet Integration Example

Leaflet accepts `{ lat, lng }` objects directly (`L.polyline(latLngs)`):

```js
import L from 'leaflet';
import simplify from 'polyline-simplify';

function updateLeafletRoute(map, layerGroup, rawLatLngs, waypointIndices) {
    layerGroup.clearLayers();

    const simplified = simplify(rawLatLngs, {
        zoom: map.getZoom(),
        pixelTolerance: 1.5,
        preserveIndices: waypointIndices,
        maxPoints: 2500
    });

    L.polyline(simplified, { color: '#2563eb', weight: 4 }).addTo(layerGroup);
}

// Re-simplify cleanly when zoom changes
map.on('zoomend', () => updateLeafletRoute(map, routeLayer, rawRoute, waypoints));
```

---

## API Reference

### `simplify(points, tolerance?, highQuality?)`

Backward-compatible positional signature.

- `points`: Array of `{ x, y }` objects.
- `tolerance` *(number, default `1`)*: Distance threshold in point coordinate units. Must be finite and `>= 0`.
- `highQuality` *(boolean, default `false`)*: Set to `true` to skip the radial-distance pre-pass and run pure RDP.
- **Returns**: New array containing a subset of original point references.

### `simplify(points, options)`

Configuration-object signature.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `tolerance` | `number` | `1` *(when no `zoom` or `maxPoints`)* | Explicit coordinate-space tolerance. If provided, overrides automatic `zoom` / `pixelTolerance` calculation. |
| `highQuality` | `boolean` | `false` | Skips radial-distance pre-processing when `true`. |
| `zoom` | `number` | `undefined` | Map zoom level (`>= 0`). Enables zoom-aware simplification. |
| `minZoom` | `number` | `0` | Lower bound to clamp `zoom`. |
| `maxZoom` | `number` | `22` | Upper bound to clamp `zoom`. |
| `pixelTolerance` | `number` | `1` | Simplification threshold in pixels when `zoom` is set. Throws if provided without `zoom`. |
| `coordinateSystem` | `'geographic' \| 'projected'` | `'geographic'` | Coordinate interpretation when `zoom` is set. |
| `tileSize` | `number` | `256` | Tile size in pixels (`256` or `512`). |
| `worldSize` | `number` | `40075016.68557849` | World extent in coordinate units for `'projected'` mode (defaults to EPSG:3857 circumference in meters). |
| `preserveIndices` | `number[]` | `undefined` | Mandatory point indices to keep. Always includes `0` and `points.length - 1`. |
| `maxPoints` | `number` | `undefined` | Maximum allowed output length (positive integer `>= 1`). |

### Helper Functions

- `simplify.latLngToPixel(point, zoom, tileSize = 256)` (also named export `latLngToPixel`): Converts `{ x: lng, y: lat }`, `{ lat, lng }`, or `{ lat, lon }` to Web Mercator pixel `{ x, y }`.
- `simplify.getToleranceForZoom(zoom, options)` (also named export `getToleranceForZoom`): Computes coordinate tolerance for `'projected'` mode (or approximate degree tolerance at `options.latitude` for `'geographic'` mode).

### Precedence & Validation Rules

1. **Tolerance vs Zoom**: If `tolerance` is explicitly passed alongside `zoom`, `tolerance` takes precedence. If neither `tolerance`, `zoom`, nor `maxPoints` is passed, `tolerance` defaults to `1`. If only `maxPoints` is passed, no initial tolerance pass is skipped/applied; reduction stops directly at `maxPoints`.
2. **Zoom Bounds**: `zoom` must be finite and `>= 0`; values below `minZoom` or above `maxZoom` are clamped to `[minZoom, maxZoom]`.
3. **Mandatory Points vs `maxPoints`**: When `mandatoryCount > maxPoints`, `simplify` throws a `RangeError`.
4. **Immutability**: Neither `points` nor `preserveIndices` is mutated.

---

## Supported Coordinate Systems & Limitations

### `'geographic'` (Default for `zoom`)
- Expects WGS84 longitude/latitude in degrees (`{ x: lng, y: lat }`, `{ lat, lng }`, or `{ lat, lon }`).
- **Why degrees are not used uniformly**: At latitude 60°, 1° of latitude spans roughly twice as many Web Mercator pixels as 1° of longitude. Instead of treating degrees as uniform planar distances, `polyline-simplify` projects every coordinate to Web Mercator pixel space `(px, py)` at the clamped zoom level, runs simplification using `pixelTolerance` in true pixel space, and maps surviving indices back to your original point objects.
- **Limitations**: Latitude is clamped to Web Mercator bounds (`±85.05112877980659°`), and antimeridian-crossing polylines (`179°` to `-179°`) should be unwrapped (`179°` to `181°`) beforehand.

### `'projected'`
- Expects planar coordinates `{ x, y }` (for example, EPSG:3857 meters, UTM, or custom world units with `worldSize` set).
- Converts `pixelTolerance` via `tolerance = pixelTolerance * (worldSize / (tileSize * 2^effectiveZoom))`.

---

## Algorithmic Changes & Performance

### Summary of Algorithmic Changes
1. **Stack-safe Iterative RDP**: For inputs larger than 4,096 points, `simplifyDouglasPeucker` switches from recursion to an explicit index stack + `Uint8Array` marker array, preventing `RangeError: Maximum call stack size exceeded` on 100k–500k point curves while producing identical output.
2. **Segment-wise Mandatory Integration**: When `preserveIndices` is provided, radial distance and RDP run independently on each sub-segment `[m_j, m_{j+1}]` so mandatory waypoints form true RDP baselines.
3. **Top-Down Priority-Queue RDP (`maxPoints`)**: When output exceeds `maxPoints`, a binary max-heap expands segments in descending order of squared perpendicular deviation (`getSqSegDist`), always keeping mandatory points and stopping at `maxPoints` (or `maxSqDist === 0` if remaining points are strictly collinear).

### Benchmark Results

Measured with `node --expose-gc bench/bench.js` on Node.js `v24.12.0` (macOS):

| Dataset | Scenario | Avg Time | Retained |
| --- | --- | ---: | ---: |
| 1,000 pts | Original Simplify.js (`tol=1`) | 0.090 ms | 525 |
| 1,000 pts | `polyline-simplify` (`tol=1`) | 0.089 ms | 525 |
| 1,000 pts | `polyline-simplify` (`tol=1, HQ`) | 0.090 ms | 525 |
| 1,000 pts | `polyline-simplify` (`tol=1 + 4 mandatory`) | 0.085 ms | 526 |
| 1,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 0.094 ms | 376 |
| 10,000 pts | Original Simplify.js (`tol=1`) | 0.739 ms | 478 |
| 10,000 pts | `polyline-simplify` (`tol=1`) | 0.644 ms | 478 |
| 10,000 pts | `polyline-simplify` (`tol=1, HQ`) | 0.641 ms | 478 |
| 10,000 pts | `polyline-simplify` (`tol=1 + 4 mandatory`) | 0.331 ms | 481 |
| 10,000 pts | `polyline-simplify` (`maxPoints=2000 only`) | 1.130 ms | 2000 |
| 10,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 0.503 ms | 365 |
| 100,000 pts | Original Simplify.js (`tol=1`) | 1.516 ms | 485 |
| 100,000 pts | Original Simplify.js (`tol=1, HQ`) | 6.864 ms | 482 |
| 100,000 pts | `polyline-simplify` (`tol=1`) | 1.778 ms | 485 |
| 100,000 pts | `polyline-simplify` (`tol=1, HQ`) | 4.780 ms | 482 |
| 100,000 pts | `polyline-simplify` (`tol=1 + 4 mandatory`) | 0.697 ms | 484 |
| 100,000 pts | `polyline-simplify` (`tol=0.01, max=2000`) | 8.627 ms | 2000 |
| 100,000 pts | `polyline-simplify` (`maxPoints=2000 only`) | 6.115 ms | 2000 |
| 100,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 3.610 ms | 364 |
| 500,000 pts | Original Simplify.js (`tol=1`) | 2.063 ms | 484 |
| 500,000 pts | Original Simplify.js (`tol=1, HQ`) | 37.284 ms | 477 |
| 500,000 pts | `polyline-simplify` (`tol=1`) | 1.738 ms | 484 |
| 500,000 pts | `polyline-simplify` (`tol=1, HQ`) | 25.801 ms | 477 |
| 500,000 pts | `polyline-simplify` (`tol=1 + 4 mandatory`) | 1.473 ms | 476 |
| 500,000 pts | `polyline-simplify` (`tol=0.01, max=2000`) | 41.612 ms | 2000 |
| 500,000 pts | `polyline-simplify` (`maxPoints=2000 only`) | 32.250 ms | 2000 |
| 500,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 22.100 ms | 372 |

---

## Migration Guide from `simplify-js`

1. Replace the package import:

```diff
- import simplify from 'simplify-js';
+ import simplify from 'polyline-simplify';
```

2. All existing calls remain unchanged and produce identical results:

```js
simplify(points, tolerance, highQuality);
```

3. Opt into new features incrementally via the options object:

```js
simplify(points, {
    zoom: 12,
    pixelTolerance: 1.5,
    preserveIndices: [0, 42, points.length - 1],
    maxPoints: 1500
});
```

---

## License & Attribution

Licensed under the [BSD-2-Clause License](LICENSE).

Based on [Simplify.js](https://github.com/mourner/simplify-js) `(c) 2017, Vladimir Agafonkin`.
