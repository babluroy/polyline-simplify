'use strict';

const path = require('node:path');
const { execSync } = require('node:child_process');
const simplify = require('../simplify');

function loadOriginalSimplify() {
    try {
        const repoRoot = path.resolve(__dirname, '..');
        const originalCode = execSync('git show HEAD:simplify.js', { cwd: repoRoot, encoding: 'utf8' });
        const mod = { exports: {} };
        const fn = new Function('module', 'exports', originalCode);
        fn(mod, mod.exports);
        return mod.exports;
    } catch (err) {
        return null;
    }
}

function generatePlanarRoute(count) {
    const pts = new Array(count);
    for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        pts[i] = {
            x: t * 10000,
            y: Math.sin(t * Math.PI * 40) * 50 + Math.cos(t * Math.PI * 170) * 8
        };
    }
    return pts;
}

function generateGeoRoute(count) {
    const pts = new Array(count);
    for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        pts[i] = {
            x: -122.5 + t * 2.0,
            y: 37.5 + t * 1.5 + Math.sin(t * Math.PI * 40) * 0.02 + Math.cos(t * Math.PI * 170) * 0.003
        };
    }
    return pts;
}

function measure(name, iterations, fn) {
    // Warmup
    let out = fn();
    if (global.gc) global.gc();

    const memBefore = process.memoryUsage().heapUsed;
    const start = process.hrtime.bigint();
    for (let i = 0; i < iterations; i++) {
        out = fn();
    }
    const elapsedNs = Number(process.hrtime.bigint() - start);
    const memAfter = process.memoryUsage().heapUsed;

    const avgMs = elapsedNs / iterations / 1e6;
    const deltaKb = Math.max(0, (memAfter - memBefore) / 1024);

    return {
        name,
        avgMs,
        retained: out.length,
        deltaKb
    };
}

function formatRow(r) {
    return (
        r.name.padEnd(42) +
        (r.avgMs.toFixed(3) + ' ms').padStart(14) +
        String(r.retained).padStart(12) +
        (r.deltaKb.toFixed(1) + ' KB').padStart(14)
    );
}

function runBenchmarks() {
    const originalSimplify = loadOriginalSimplify();
    const sizes = [1000, 10000, 100000, 500000];

    console.log('polyline-simplify Benchmark Suite (Node ' + process.version + ')');
    console.log('='.repeat(82));

    for (const size of sizes) {
        const planar = generatePlanarRoute(size);
        const geo = generateGeoRoute(size);
        const iterations = size <= 1000 ? 50 : size <= 10000 ? 20 : size <= 100000 ? 5 : 3;
        const mandatory = [
            Math.floor(size * 0.2),
            Math.floor(size * 0.4),
            Math.floor(size * 0.6),
            Math.floor(size * 0.8)
        ];

        console.log(`\nDataset: ${size.toLocaleString()} points (${iterations} iterations avg)`);
        console.log(
            'Scenario'.padEnd(42) +
            'Avg Time'.padStart(14) +
            'Retained'.padStart(12) +
            'Heap Delta'.padStart(14)
        );
        console.log('-'.repeat(82));

        const rows = [];

        if (originalSimplify) {
            rows.push(measure('Original Simplify.js (tol=1)', iterations, () => originalSimplify(planar, 1, false)));
            rows.push(measure('Original Simplify.js (tol=1, HQ)', iterations, () => originalSimplify(planar, 1, true)));
        }

        rows.push(measure('polyline-simplify (tol=1)', iterations, () => simplify(planar, 1, false)));
        rows.push(measure('polyline-simplify (tol=1, HQ)', iterations, () => simplify(planar, 1, true)));
        rows.push(measure('polyline-simplify (tol=1 + 4 mandatory)', iterations, () =>
            simplify(planar, { tolerance: 1, preserveIndices: mandatory })
        ));
        rows.push(measure('polyline-simplify (tol=1, maxPoints=2000)', iterations, () =>
            simplify(planar, { tolerance: 1, maxPoints: 2000 })
        ));
        rows.push(measure('polyline-simplify (tol=0.01, max=2000)', iterations, () =>
            simplify(planar, { tolerance: 0.01, maxPoints: 2000 })
        ));
        rows.push(measure('polyline-simplify (maxPoints=2000 only)', iterations, () =>
            simplify(planar, { maxPoints: 2000 })
        ));
        rows.push(measure('polyline-simplify (zoom=12, pxTol=1.5)', iterations, () =>
            simplify(geo, { zoom: 12, pixelTolerance: 1.5 })
        ));

        for (const r of rows) {
            console.log(formatRow(r));
        }
    }
}

runBenchmarks();
