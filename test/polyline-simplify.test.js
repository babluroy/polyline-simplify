'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const vm = require('node:vm');

const simplify = require('../simplify');
const fixture1k = require('./fixtures/1k.json');

// Load the untouched original simplify-js from git HEAD for exact regression comparison
function loadOriginalSimplify() {
    const repoRoot = path.resolve(__dirname, '..');
    const originalCode = execSync('git show HEAD:simplify.js', { cwd: repoRoot, encoding: 'utf8' });
    const mod = { exports: {} };
    const fn = new Function('module', 'exports', originalCode);
    fn(mod, mod.exports);
    return mod.exports;
}

const originalSimplify = loadOriginalSimplify();

function createSineWave(count, amplitude, frequency) {
    const pts = new Array(count);
    for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        pts[i] = {
            x: t * 1000,
            y: Math.sin(t * Math.PI * 2 * (frequency || 5)) * (amplitude || 100)
        };
    }
    return pts;
}

function createGeoRoute(count, startLng, startLat, dLng, dLat) {
    const pts = new Array(count);
    for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const wiggle = Math.sin(t * Math.PI * 24) * 0.004 + Math.cos(t * Math.PI * 60) * 0.001;
        pts[i] = {
            x: startLng + t * dLng,
            y: startLat + t * dLat + wiggle
        };
    }
    return pts;
}

function pointToSegDistSq(p, a, b) {
    let x = a.x;
    let y = a.y;
    let dx = b.x - x;
    let dy = b.y - y;
    if (dx !== 0 || dy !== 0) {
        const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
        if (t > 1) {
            x = b.x;
            y = b.y;
        } else if (t > 0) {
            x += dx * t;
            y += dy * t;
        }
    }
    dx = p.x - x;
    dy = p.y - y;
    return dx * dx + dy * dy;
}

function maxPolylineError(original, simplified) {
    let maxDistSq = 0;
    let segIdx = 0;
    for (let i = 0; i < original.length; i++) {
        const p = original[i];
        while (segIdx + 1 < simplified.length - 1 && p === simplified[segIdx + 1]) {
            segIdx++;
        }
        let minSq = Infinity;
        for (let j = 0; j < simplified.length - 1; j++) {
            const d = pointToSegDistSq(p, simplified[j], simplified[j + 1]);
            if (d < minSq) minSq = d;
        }
        if (minSq > maxDistSq) maxDistSq = minSq;
    }
    return Math.sqrt(maxDistSq);
}

// =============================================================================
// 1. Original Simplify.js Regression & Backward Compatibility Tests
// =============================================================================

test('original test/test.js suite passes without modification', () => {
    const originalTestCode = fs.readFileSync(path.join(__dirname, 'test.js'), 'utf8');
    const testsToRun = [];

    function fakeTape(name, fn) {
        testsToRun.push({ name, fn });
    }

    function fakeRequire(id) {
        if (id === 'tape') return fakeTape;
        if (id === '../simplify') return simplify;
        return require(id);
    }

    const wrapper = new Function('require', '__dirname', '__filename', originalTestCode);
    wrapper(fakeRequire, __dirname, path.join(__dirname, 'test.js'));

    assert.equal(testsToRun.length, 3);
    for (const tc of testsToRun) {
        let ended = false;
        tc.fn({
            same(actual, expected) {
                assert.deepEqual(actual, expected);
            },
            end() {
                ended = true;
            }
        });
        assert.equal(ended, true, `Expected t.end() in "${tc.name}"`);
    }
});

test('matches original Simplify.js exactly on 1k fixture across tolerances and HQ modes', () => {
    const cases = [
        [undefined, false],
        [undefined, true],
        [0, false],
        [0, true],
        [1, false],
        [1, true],
        [5, false],
        [5, true],
        [25, false],
        [25, true]
    ];

    for (const [tol, hq] of cases) {
        const expected = originalSimplify(fixture1k, tol, hq);
        const actualPositional = simplify(fixture1k, tol, hq);
        const actualOptions = simplify(fixture1k, { tolerance: tol, highQuality: hq });
        assert.deepEqual(actualPositional, expected, `positional mismatch tol=${tol} hq=${hq}`);
        assert.deepEqual(actualOptions, expected, `options mismatch tol=${tol} hq=${hq}`);
    }
});

test('handles large arrays (> 4096 points) identically to original without stack overflow', () => {
    const pts = createSineWave(10000, 100, 12);
    const expected = originalSimplify(pts, 0.5, true);
    const actual = simplify(pts, 0.5, true);
    assert.deepEqual(actual, expected);

    // Worst-case monotonic concave curve where RDP splits near index 1 each time
    const concave = new Array(12000);
    for (let i = 0; i < concave.length; i++) {
        concave[i] = { x: i, y: Math.sqrt(i) * 10 };
    }
    const simplifiedConcave = simplify(concave, 0.001, true);
    assert.ok(simplifiedConcave.length > 2);
    assert.deepEqual(simplifiedConcave[0], concave[0]);
    assert.deepEqual(simplifiedConcave[simplifiedConcave.length - 1], concave[concave.length - 1]);
});

test('does not mutate input points array', () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 5 }, { x: 2, y: 0 }];
    const snapshot = JSON.stringify(pts);
    const out1 = simplify(pts, 10);
    const out2 = simplify([{ x: 1, y: 2 }], { tolerance: 1 });
    assert.equal(JSON.stringify(pts), snapshot);
    assert.notEqual(out1, pts);
    assert.equal(out2.length, 1);
});

// =============================================================================
// 2. Zoom-Aware Simplification Tests
// =============================================================================

test('latLngToPixel converts geographic coordinates to Web Mercator pixels accurately', () => {
    const center = simplify.latLngToPixel({ x: 0, y: 0 }, 0);
    assert.equal(center.x, 128);
    assert.equal(center.y, 128);

    const west = simplify.latLngToPixel({ lng: -180, lat: 0 }, 0);
    assert.equal(west.x, 0);
    assert.equal(west.y, 128);

    const east = simplify.latLngToPixel({ lon: 180, lat: 0 }, 0);
    assert.equal(east.x, 256);
    assert.equal(east.y, 128);

    // Zoom scales pixel coordinates by 2^zoom
    const z4 = simplify.latLngToPixel({ x: -73.9857, y: 40.7484 }, 4);
    const z5 = simplify.latLngToPixel({ x: -73.9857, y: 40.7484 }, 5);
    assert.ok(Math.abs(z5.x - z4.x * 2) < 1e-9);
    assert.ok(Math.abs(z5.y - z4.y * 2) < 1e-9);

    // At 60 degrees latitude, 1 degree of latitude spans ~2x the pixels of 1 degree of longitude
    const p0 = simplify.latLngToPixel({ x: 10, y: 60 }, 10);
    const pLng = simplify.latLngToPixel({ x: 10.01, y: 60 }, 10);
    const pLat = simplify.latLngToPixel({ x: 10, y: 60.01 }, 10);
    const dx = Math.abs(pLng.x - p0.x);
    const dy = Math.abs(pLat.y - p0.y);
    assert.ok(dy / dx > 1.95 && dy / dx < 2.05, `Expected Mercator ratio ~2 at 60N, got ${dy / dx}`);
});

test('zoom-aware simplification preserves more detail at higher zoom and fewer points at lower zoom', () => {
    const route = createGeoRoute(500, -122.4, 37.7, 0.5, 0.3);

    const z8 = simplify(route, { zoom: 8, pixelTolerance: 1.5 });
    const z12 = simplify(route, { zoom: 12, pixelTolerance: 1.5 });
    const z16 = simplify(route, { zoom: 16, pixelTolerance: 1.5 });

    assert.ok(z8.length < z12.length, `Expected z8 (${z8.length}) < z12 (${z12.length})`);
    assert.ok(z12.length < z16.length, `Expected z12 (${z12.length}) < z16 (${z16.length})`);
    assert.deepEqual(z8[0], route[0]);
    assert.deepEqual(z8[z8.length - 1], route[route.length - 1]);
});

test('pixelTolerance changes zoom-aware simplification output', () => {
    const route = createGeoRoute(400, 0, 51.5, 0.3, 0.2);

    const fine = simplify(route, { zoom: 12, pixelTolerance: 0.25 });
    const medium = simplify(route, { zoom: 12, pixelTolerance: 1.5 });
    const coarse = simplify(route, { zoom: 12, pixelTolerance: 10 });

    assert.ok(fine.length > medium.length);
    assert.ok(medium.length > coarse.length);
});

test('minZoom and maxZoom boundaries clamp effective zoom level', () => {
    const route = createGeoRoute(300, 10, 45, 0.4, 0.4);

    const belowMin = simplify(route, { zoom: 2, minZoom: 6, maxZoom: 16, pixelTolerance: 1.5 });
    const atMin = simplify(route, { zoom: 6, minZoom: 6, maxZoom: 16, pixelTolerance: 1.5 });
    assert.deepEqual(belowMin, atMin);

    const aboveMax = simplify(route, { zoom: 20, minZoom: 6, maxZoom: 14, pixelTolerance: 1.5 });
    const atMax = simplify(route, { zoom: 14, minZoom: 6, maxZoom: 14, pixelTolerance: 1.5 });
    assert.deepEqual(aboveMax, atMax);
});

test('zoom-aware simplification supports {lat, lng} and projected coordinateSystem', () => {
    const latLngRoute = createGeoRoute(200, -74.0, 40.7, 0.2, 0.2).map((p) => ({ lat: p.y, lng: p.x }));
    const z10 = simplify(latLngRoute, { zoom: 10, pixelTolerance: 2 });
    const z14 = simplify(latLngRoute, { zoom: 14, pixelTolerance: 2 });
    assert.ok(z10.length < z14.length);
    assert.ok('lat' in z10[0] && 'lng' in z10[0]);

    // Projected coordinates in EPSG:3857 meters
    const projectedRoute = createSineWave(300, 5000, 6).map((p) => ({
        x: p.x * 100,
        y: p.y * 10
    }));
    const projZ8 = simplify(projectedRoute, { zoom: 8, pixelTolerance: 2, coordinateSystem: 'projected' });
    const projZ14 = simplify(projectedRoute, { zoom: 14, pixelTolerance: 2, coordinateSystem: 'projected' });
    assert.ok(projZ8.length < projZ14.length);

    const tolZ8 = simplify.getToleranceForZoom(8, { pixelTolerance: 2, coordinateSystem: 'projected' });
    const directZ8 = simplify(projectedRoute, tolZ8);
    assert.deepEqual(projZ8, directZ8);
});

test('handles invalid zoom and configuration values with descriptive errors', () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }];

    assert.throws(() => simplify(pts, { zoom: -1 }), RangeError);
    assert.throws(() => simplify(pts, { zoom: NaN }), RangeError);
    assert.throws(() => simplify(pts, { zoom: Infinity }), RangeError);
    assert.throws(() => simplify(pts, { zoom: '12' }), RangeError);
    assert.throws(() => simplify(pts, { zoom: 10, minZoom: 15, maxZoom: 12 }), RangeError);
    assert.throws(() => simplify(pts, { zoom: 10, pixelTolerance: -1 }), RangeError);
    assert.throws(() => simplify(pts, { pixelTolerance: 2 }), Error);
    assert.throws(() => simplify(pts, { zoom: 10, coordinateSystem: 'utm' }), RangeError);
    assert.throws(() => simplify(pts, { zoom: 10, tileSize: 0 }), RangeError);
    assert.throws(() => simplify(pts, { zoom: 10, worldSize: -100 }), RangeError);
});

// =============================================================================
// 3. Preserve Important Points Tests
// =============================================================================

test('preserves all mandatory indices, endpoints, ordering, and handles duplicates', () => {
    const pts = createSineWave(100, 50, 3);
    const preserve = [75, 20, 50, 20, 0, 99];
    const preserveCopy = preserve.slice();

    const result = simplify(pts, { tolerance: 1000, preserveIndices: preserve });

    // Input preserveIndices must not be mutated
    assert.deepEqual(preserve, preserveCopy);

    // Even at extreme tolerance, all unique mandatory indices [0, 20, 50, 75, 99] survive in order
    assert.deepEqual(result, [pts[0], pts[20], pts[50], pts[75], pts[99]]);
});

test('integrates mandatory points into simplification segments rather than appending afterward', () => {
    // Straight horizontal line except a midpoint raised at index 50 and a small bump at index 25.
    // Global segment (0 -> 100) has midpoint at 50 off the baseline; if 50 is mandatory,
    // left segment (0 -> 50) slopes up, changing perpendicular distance to index 25!
    const pts = [];
    for (let i = 0; i <= 100; i++) {
        let y = 0;
        if (i <= 50) y = i * 0.2;
        else y = (100 - i) * 0.2;
        if (i === 25) y += 2; // 2 units off the (0 -> 50) line, ~7 units off (0 -> 100) line
        pts.push({ x: i, y, idx: i });
    }

    // With preserveIndices: [50] and tolerance: 3:
    // Left leg (0 -> 50) has index 25 deviating by ~2 <= 3, so index 25 is dropped!
    // Right leg (50 -> 100) is straight, so all interior points dropped.
    const withMandatory = simplify(pts, { tolerance: 3, preserveIndices: [50], highQuality: true });
    assert.deepEqual(withMandatory.map((p) => p.idx), [0, 50, 100]);
});

test('rejects invalid preserveIndices values', () => {
    const pts = createSineWave(20, 10, 1);

    assert.throws(() => simplify(pts, { tolerance: 1, preserveIndices: '0,5' }), TypeError);
    assert.throws(() => simplify(pts, { tolerance: 1, preserveIndices: [-1] }), RangeError);
    assert.throws(() => simplify(pts, { tolerance: 1, preserveIndices: [20] }), RangeError);
    assert.throws(() => simplify(pts, { tolerance: 1, preserveIndices: [1.5] }), TypeError);
    assert.throws(() => simplify(pts, { tolerance: 1, preserveIndices: [NaN] }), TypeError);
    assert.throws(() => simplify([], { preserveIndices: [0] }), RangeError);
});

// =============================================================================
// 4. Maximum Point Limit Tests
// =============================================================================

test('enforces maxPoints while preserving endpoints, mandatory points, and shape', () => {
    const pts = createSineWave(1000, 100, 8);
    const mandatory = [111, 444, 777];

    const out = simplify(pts, {
        tolerance: 0.1,
        preserveIndices: mandatory,
        maxPoints: 50
    });

    assert.ok(out.length <= 50, `Expected <= 50 points, got ${out.length}`);
    assert.equal(out.length, 50);
    assert.equal(out[0], pts[0]);
    assert.equal(out[out.length - 1], pts[pts.length - 1]);

    for (const idx of mandatory) {
        assert.ok(out.includes(pts[idx]), `Missing mandatory index ${idx}`);
    }

    // Ordering check
    let prevOrigIdx = -1;
    for (const p of out) {
        const origIdx = pts.indexOf(p);
        assert.ok(origIdx > prevOrigIdx, 'Points must stay in original order');
        prevOrigIdx = origIdx;
    }

    // Geometric quality should beat naive uniform sampling on a non-uniform signal
    const spiky = [];
    for (let i = 0; i < 1000; i++) {
        let y = 0;
        if (i === 137) y = 500;
        if (i === 613) y = -400;
        spiky.push({ x: i, y });
    }
    const maxPtsOut = simplify(spiky, { maxPoints: 10 });
    assert.ok(maxPtsOut.includes(spiky[137]));
    assert.ok(maxPtsOut.includes(spiky[613]));
    assert.equal(maxPolylineError(spiky, maxPtsOut), 0);
});

test('maxPoints handles smaller datasets without error or mutation', () => {
    const pts = createSineWave(25, 10, 2);
    const out = simplify(pts, { maxPoints: 100 });
    assert.deepEqual(out, pts);
    assert.notEqual(out, pts);

    const outEmpty = simplify([], { maxPoints: 5 });
    assert.deepEqual(outEmpty, []);

    const outOne = simplify([{ x: 3, y: 4 }], { maxPoints: 1, preserveIndices: [0] });
    assert.deepEqual(outOne, [{ x: 3, y: 4 }]);
});

test('throws descriptive error when mandatory points exceed maxPoints or maxPoints is invalid', () => {
    const pts = createSineWave(100, 20, 2);

    // 2 endpoints + 3 preserveIndices = 5 mandatory > 4
    assert.throws(
        () => simplify(pts, { preserveIndices: [10, 20, 30], maxPoints: 4 }),
        /mandatory points/
    );

    // 2 endpoints > maxPoints: 1
    assert.throws(
        () => simplify(pts, { maxPoints: 1 }),
        /mandatory points/
    );

    assert.throws(() => simplify(pts, { maxPoints: 0 }), RangeError);
    assert.throws(() => simplify(pts, { maxPoints: -5 }), RangeError);
    assert.throws(() => simplify(pts, { maxPoints: 10.5 }), RangeError);
    assert.throws(() => simplify(pts, { maxPoints: NaN }), RangeError);
    assert.throws(() => simplify(pts, { maxPoints: '50' }), RangeError);
});

// =============================================================================
// 5. Combined Zoom-Aware + Preserve + MaxPoints Tests
// =============================================================================

test('combines zoom, pixelTolerance, preserveIndices, and maxPoints cleanly', () => {
    const route = createGeoRoute(2000, -122.5, 37.6, 0.8, 0.6);
    const waypoints = [250, 900, 1500];

    const lowZoomCapped = simplify(route, {
        zoom: 10,
        pixelTolerance: 1.0,
        preserveIndices: waypoints,
        maxPoints: 60
    });

    const highZoomCapped = simplify(route, {
        zoom: 16,
        pixelTolerance: 1.0,
        preserveIndices: waypoints,
        maxPoints: 60
    });

    assert.ok(lowZoomCapped.length <= 60);
    assert.ok(highZoomCapped.length <= 60);
    assert.equal(highZoomCapped.length, 60);
    assert.equal(highZoomCapped[0], route[0]);
    assert.equal(highZoomCapped[highZoomCapped.length - 1], route[route.length - 1]);

    for (const idx of waypoints) {
        assert.ok(lowZoomCapped.includes(route[idx]));
        assert.ok(highZoomCapped.includes(route[idx]));
    }
});

test('validates top-level arguments, tolerance precedence, and collinear maxPoints', () => {
    const pts = createGeoRoute(200, -122.4, 37.7, 0.4, 0.3);

    assert.throws(() => simplify(null), TypeError);
    assert.throws(() => simplify(pts, '5'), TypeError);
    assert.throws(() => simplify(pts, -2), RangeError);
    assert.throws(() => simplify(pts, NaN), RangeError);
    assert.throws(() => simplify(pts, { highQuality: 'true' }), TypeError);
    assert.throws(() => simplify(pts, { minZoom: -1 }), RangeError);
    assert.throws(() => simplify(pts, { minZoom: 10, maxZoom: 5 }), RangeError);

    // Explicit tolerance takes precedence over zoom
    const tolOnly = simplify(pts, { tolerance: 0.001 });
    const tolAndZoom = simplify(pts, { zoom: 4, tolerance: 0.001 });
    assert.deepEqual(tolAndZoom, tolOnly);

    // Collinear points on legs with maxPoints stops cleanly without distortion
    const collinear = [
        { x: 0, y: 0 },
        { x: 1, y: 5 },
        { x: 2, y: 10 },
        { x: 3, y: 5 },
        { x: 4, y: 0 }
    ];
    const capped = simplify(collinear, { maxPoints: 4 });
    assert.deepEqual(capped, [{ x: 0, y: 0 }, { x: 2, y: 10 }, { x: 4, y: 0 }]);
});
