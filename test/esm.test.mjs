import test from 'node:test';
import assert from 'node:assert/strict';
import simplify, { simplify as namedSimplify, latLngToPixel, getToleranceForZoom } from '../index.mjs';

test('ESM default and named exports work identically to CJS', () => {
    assert.equal(simplify, namedSimplify);
    assert.equal(typeof latLngToPixel, 'function');
    assert.equal(typeof getToleranceForZoom, 'function');

    const pts = [
        { x: 0, y: 0 },
        { x: 1, y: 0.1 },
        { x: 2, y: 5 },
        { x: 3, y: 0.2 },
        { x: 4, y: 0 }
    ];

    const res = simplify(pts, { tolerance: 1, preserveIndices: [1], maxPoints: 4 });
    assert.ok(res.length <= 4);
    assert.deepEqual(res[0], pts[0]);
    assert.deepEqual(res[1], pts[1]);
    assert.deepEqual(res[res.length - 1], pts[4]);
});
