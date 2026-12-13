# polyline-simplify

A fast, zero-dependency JavaScript library to reduce the number of points in a polyline while keeping its shape.

**[Live Demo](https://polyline-simplify-demo.netlify.app/)**

Built on top of [Simplify.js](https://github.com/mourner/simplify-js), `polyline-simplify` adds three practical features for maps and GPS routes:

- **Zoom-aware simplification** — automatically shows fewer points when zoomed out and more detail when zoomed in.
- **Keep important points** — always keep specific stops, turns, or checkpoints (`preserveIndices`).
- **Cap total points** — guarantee the result has at most `maxPoints` points without breaking the route shape.
- **Drop-in replacement for `simplify-js`** — existing `simplify(points, tolerance, highQuality)` calls work unchanged.
- **Works everywhere** — ESM, CommonJS, TypeScript, Node.js, browsers, and Web Workers with zero dependencies.

---

## Installation

```bash
npm install polyline-simplify
```

---

## Quick Start

### With GPS Coordinates (`{ lat, lng }`)

```js
import simplify from 'polyline-simplify';

const route = [
  { lat: 37.7749, lng: -122.4194 },
  { lat: 37.7751, lng: -122.4180 },
  { lat: 37.7760, lng: -122.4150 },
  // ...hundreds or thousands of GPS points
];

const simplified = simplify(route, {
  zoom: 14,
  pixelTolerance: 1.5
});
```

### With Plain `{ x, y }` Points (Classic Mode)

```js
// ES Modules
import simplify from 'polyline-simplify';

// Or CommonJS:
// const simplify = require('polyline-simplify');

const points = [
  { x: 0, y: 0 },
  { x: 1, y: 0.2 },
  { x: 2, y: 5 },
  { x: 3, y: 0.1 },
  { x: 4, y: 0 }
];

const simplified = simplify(points, 1.5);
```

> Your original point objects are returned as-is (not cloned), so any extra properties on your points (like timestamps or metadata) are preserved.

---

## Using with Google Maps

`polyline-simplify` accepts `{ lat, lng }` objects directly, which matches Google Maps' `LatLngLiteral` format.

### 1. Google Maps JavaScript API (`@googlemaps/js-api-loader`)

Install the Google Maps loader if you haven't already:

```bash
npm install @googlemaps/js-api-loader polyline-simplify
```

```js
import { Loader } from '@googlemaps/js-api-loader';
import simplify from 'polyline-simplify';

const loader = new Loader({
  apiKey: 'YOUR_GOOGLE_MAPS_API_KEY',
  version: 'weekly'
});

const rawRoute = [
  { lat: 37.7749, lng: -122.4194 },
  { lat: 37.7753, lng: -122.4182 },
  // ...thousands of GPS points
  { lat: 37.8044, lng: -122.2712 }
];

// Optional: keep specific indices (e.g. pickup & dropoff stops)
const stopIndices = [0, 120, 450];

async function initMap() {
  const { Map } = await loader.importLibrary('maps');

  const map = new Map(document.getElementById('map'), {
    center: rawRoute[0],
    zoom: 12
  });

  const polyline = new google.maps.Polyline({
    geodesic: true,
    strokeColor: '#1a73e8',
    strokeWeight: 4,
    map
  });

  function updatePolyline() {
    const zoom = map.getZoom() ?? 12;

    const simplifiedPath = simplify(rawRoute, {
      zoom,
      pixelTolerance: 1.5,       // smooth within ~1.5px on screen
      preserveIndices: stopIndices,
      maxPoints: 2000            // safety cap for very long routes
    });

    polyline.setPath(simplifiedPath);
  }

  // Draw initial path and re-simplify whenever the user zooms
  updatePolyline();
  map.addListener('zoom_changed', updatePolyline);
}

initMap();
```

> **Tip for encoded Google Maps polylines:** If you use `google.maps.geometry.encoding.decodePath(encodedString)`, it returns `google.maps.LatLng` instances (where `lat()` and `lng()` are methods, not numbers). Convert them once with `.map((p) => p.toJSON())` before passing to `simplify()`.

### 2. React + Google Maps (`@react-google-maps/api`)

```jsx
import { useMemo, useRef, useState } from 'react';
import { GoogleMap, Polyline, useJsApiLoader } from '@react-google-maps/api';
import simplify from 'polyline-simplify';

export default function RouteMap({ rawRoute, stopIndices = [] }) {
  const { isLoaded } = useJsApiLoader({
    googleMapsApiKey: 'YOUR_GOOGLE_MAPS_API_KEY'
  });

  const mapRef = useRef(null);
  const [zoom, setZoom] = useState(12);

  const simplifiedPath = useMemo(() => {
    return simplify(rawRoute, {
      zoom,
      pixelTolerance: 1.5,
      preserveIndices: stopIndices,
      maxPoints: 2000
    });
  }, [rawRoute, stopIndices, zoom]);

  if (!isLoaded) return <div>Loading map...</div>;

  return (
    <GoogleMap
      mapContainerStyle={{ width: '100%', height: '500px' }}
      center={rawRoute[0]}
      zoom={zoom}
      onLoad={(map) => {
        mapRef.current = map;
      }}
      onZoomChanged={() => {
        if (mapRef.current) {
          setZoom(mapRef.current.getZoom());
        }
      }}
    >
      <Polyline
        path={simplifiedPath}
        options={{
          strokeColor: '#1a73e8',
          strokeWeight: 4,
          geodesic: true
        }}
      />
    </GoogleMap>
  );
}
```

### 3. Angular + Google Maps (`@angular/google-maps`)

See the [Angular + Google Maps integration guide](https://polyline-simplify-demo.netlify.app/docs/angular-google-maps) for setup instructions and live examples.

### Using with Leaflet

Leaflet also accepts `{ lat, lng }` directly:

```js
import L from 'leaflet';
import simplify from 'polyline-simplify';

function updateRoute(map, routeLayer, rawRoute, stopIndices) {
  routeLayer.clearLayers();

  const simplified = simplify(rawRoute, {
    zoom: map.getZoom(),
    pixelTolerance: 1.5,
    preserveIndices: stopIndices,
    maxPoints: 2500
  });

  L.polyline(simplified, { color: '#2563eb', weight: 4 }).addTo(routeLayer);
}

map.on('zoomend', () => updateRoute(map, routeLayer, rawRoute, stopIndices));
```

---

## Feature Guide

### 1. Zoom-Aware Simplification

Pass `zoom` (and optionally `pixelTolerance`) so the curve automatically adapts to how far in or out the user is looking:

```js
// Zoomed out (country/region view): fewer points
const overview = simplify(gpsRoute, { zoom: 6, pixelTolerance: 1.5 });

// Zoomed in (street view): more detail
const detailed = simplify(gpsRoute, { zoom: 16, pixelTolerance: 1.5 });
```

You can also clamp the zoom range with `minZoom` (default `0`) and `maxZoom` (default `22`).

### 2. Keep Important Points (`preserveIndices`)

Make sure key stops, turns, or checkpoints are never removed:

```js
const simplified = simplify(points, {
  tolerance: 5,
  preserveIndices: [0, 120, 350, 720, 999]
});
```

- The first (`0`) and last (`points.length - 1`) points are always kept.
- Duplicate or unsorted indices are handled safely without mutating your array.
- Invalid or out-of-range indices throw a clear `TypeError` or `RangeError`.

### 3. Cap Maximum Points (`maxPoints`)

Limit the output to at most `N` points while keeping the most important corners and bends:

```js
// Simplify with tolerance first, then trim to at most 2,000 points if still larger
const capped = simplify(largeRoute, {
  tolerance: 2,
  maxPoints: 2000
});

// Or skip tolerance and reduce directly to at most 500 points
const directCap = simplify(largeRoute, {
  maxPoints: 500
});
```

> If the number of mandatory points (first + last + unique `preserveIndices`) is greater than `maxPoints`, `simplify` throws a `RangeError` rather than silently dropping required points.

### 4. Combining All Options

```js
const simplified = simplify(gpsRoute, {
  zoom: 14,
  pixelTolerance: 1.5,
  preserveIndices: [0, 100, 500, 999],
  maxPoints: 2000
});
```

---

## API Reference

### `simplify(points, tolerance?, highQuality?)`

Classic `simplify-js` positional signature.

- `points`: Array of `{ x, y }` objects.
- `tolerance` *(number, default `1`)*: Distance threshold in the same units as your points (`>= 0`).
- `highQuality` *(boolean, default `false`)*: Set to `true` to skip the fast radial-distance pre-pass and run pure Ramer-Douglas-Peucker.

### `simplify(points, options)`

Options-object signature:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `tolerance` | `number` | `1` *(if no `zoom` or `maxPoints`)* | Explicit distance threshold. Overrides `zoom` / `pixelTolerance` if both are set. |
| `highQuality` | `boolean` | `false` | Skips radial-distance pre-filtering when `true`. |
| `zoom` | `number` | `undefined` | Enables zoom-aware simplification (`>= 0`). |
| `minZoom` | `number` | `0` | Minimum zoom clamp. |
| `maxZoom` | `number` | `22` | Maximum zoom clamp. |
| `pixelTolerance` | `number` | `1` | Screen-space threshold in pixels (requires `zoom`). |
| `coordinateSystem` | `'geographic' \| 'projected'` | `'geographic'` | Use `'geographic'` for lat/lng degrees, `'projected'` for meters/planar XY. |
| `tileSize` | `number` | `256` | Map tile size in pixels (`256` or `512`). |
| `worldSize` | `number` | `40075016.68557849` | World extent for `'projected'` mode (defaults to Web Mercator meters). |
| `preserveIndices` | `number[]` | `undefined` | Indices that must be kept in the output. |
| `maxPoints` | `number` | `undefined` | Hard maximum number of points to return (`>= 1`). |

### Helper Functions

Both helpers are attached to `simplify` and also available as named ESM exports:

- `latLngToPixel(point, zoom, tileSize = 256)` — Converts `{ lat, lng }`, `{ lat, lon }`, or `{ x: lng, y: lat }` to Web Mercator `{ x, y }` pixel coordinates.
- `getToleranceForZoom(zoom, options)` — Returns the coordinate tolerance for a zoom level (in world units for `'projected'`, or approximate degrees at `options.latitude` for `'geographic'`).

---

## Supported Point Formats

When using `zoom` in `'geographic'` mode (default), points can be any of:

- `{ lat, lng }` (Google Maps, Leaflet)
- `{ lat, lon }`
- `{ x: lng, y: lat }` (GeoJSON-style order)

> **Notes on `'geographic'` mode:**
> - Coordinates are projected to Web Mercator pixels at your zoom level before measuring distances, so high latitudes don't get distorted.
> - Latitudes are clamped to Web Mercator bounds (`±85.05112877980659°`).
> - If a line crosses the antimeridian (`179°` to `-179°`), unwrap longitudes (`179°` to `181°`) beforehand.

For planar/meter coordinates (e.g., EPSG:3857, UTM, or canvas pixels), pass `{ x, y }` points with `coordinateSystem: 'projected'`.

---

## Migrating from `simplify-js`

See the full [Migrate from simplify-js guide](https://polyline-simplify-demo.netlify.app/docs/migrate-from-simplify-js) for details and examples.

1. Swap the package import:

```diff
- import simplify from 'simplify-js';
+ import simplify from 'polyline-simplify';
```

2. All existing `simplify(points, tolerance, highQuality)` calls work identically.
3. Add `zoom`, `preserveIndices`, or `maxPoints` only where you need them.

---

## Performance

`polyline-simplify` matches `simplify-js` speed on normal inputs and uses an iterative algorithm above 4,096 points so very large routes (100k–500k+ points) never hit call-stack overflow errors.

<details>
<summary>Benchmark results (Node.js v24.12.0, macOS)</summary>

| Dataset | Scenario | Avg Time | Retained |
| --- | --- | ---: | ---: |
| 1,000 pts | Original Simplify.js (`tol=1`) | 0.090 ms | 525 |
| 1,000 pts | `polyline-simplify` (`tol=1`) | 0.089 ms | 525 |
| 1,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 0.094 ms | 376 |
| 10,000 pts | Original Simplify.js (`tol=1`) | 0.739 ms | 478 |
| 10,000 pts | `polyline-simplify` (`tol=1`) | 0.644 ms | 478 |
| 10,000 pts | `polyline-simplify` (`maxPoints=2000`) | 1.130 ms | 2000 |
| 100,000 pts | Original Simplify.js (`tol=1`) | 1.516 ms | 485 |
| 100,000 pts | `polyline-simplify` (`tol=1`) | 1.778 ms | 485 |
| 100,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 3.610 ms | 364 |
| 500,000 pts | Original Simplify.js (`tol=1`) | 2.063 ms | 484 |
| 500,000 pts | `polyline-simplify` (`tol=1`) | 1.738 ms | 484 |
| 500,000 pts | `polyline-simplify` (`zoom=12, pxTol=1.5`) | 22.100 ms | 372 |

</details>

---

## License & Attribution

Licensed under the [BSD-2-Clause License](LICENSE).

Based on [Simplify.js](https://github.com/mourner/simplify-js) `(c) 2017, Vladimir Agafonkin`.
