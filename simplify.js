/*
 (c) 2017, Vladimir Agafonkin (original Simplify.js)
 (c) 2026, polyline-simplify contributors
 BSD-2-Clause License
*/

(function () { 'use strict';

var EARTH_RADIUS = 6378137;
var EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS;
var MAX_MERCATOR_LAT = 85.05112877980659;
var DEG_TO_RAD = Math.PI / 180;
var DEFAULT_TILE_SIZE = 256;
var DEFAULT_MIN_ZOOM = 0;
var DEFAULT_MAX_ZOOM = 22;
var RECURSION_LIMIT = 4096;

// square distance between 2 points
function getSqDist(p1, p2) {

    var dx = p1.x - p2.x,
        dy = p1.y - p2.y;

    return dx * dx + dy * dy;
}

// square distance from a point to a segment
function getSqSegDist(p, p1, p2) {

    var x = p1.x,
        y = p1.y,
        dx = p2.x - x,
        dy = p2.y - y;

    if (dx !== 0 || dy !== 0) {

        var t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);

        if (t > 1) {
            x = p2.x;
            y = p2.y;

        } else if (t > 0) {
            x += dx * t;
            y += dy * t;
        }
    }

    dx = p.x - x;
    dy = p.y - y;

    return dx * dx + dy * dy;
}

// basic distance-based simplification (original fast path)
function simplifyRadialDist(points, sqTolerance) {

    var prevPoint = points[0],
        newPoints = [prevPoint],
        point;

    for (var i = 1, len = points.length; i < len; i++) {
        point = points[i];

        if (getSqDist(point, prevPoint) > sqTolerance) {
            newPoints.push(point);
            prevPoint = point;
        }
    }

    if (prevPoint !== point) newPoints.push(point);

    return newPoints;
}

function simplifyDPStep(points, first, last, sqTolerance, simplified) {
    var maxSqDist = sqTolerance,
        index;

    for (var i = first + 1; i < last; i++) {
        var sqDist = getSqSegDist(points[i], points[first], points[last]);

        if (sqDist > maxSqDist) {
            index = i;
            maxSqDist = sqDist;
        }
    }

    if (maxSqDist > sqTolerance) {
        if (index - first > 1) simplifyDPStep(points, first, index, sqTolerance, simplified);
        simplified.push(points[index]);
        if (last - index > 1) simplifyDPStep(points, index, last, sqTolerance, simplified);
    }
}

// iterative RDP for large arrays to prevent call-stack overflow
function simplifyDouglasPeuckerIterative(points, sqTolerance) {
    var len = points.length;
    var last = len - 1;
    var markers = new Uint8Array(len);
    markers[0] = 1;
    markers[last] = 1;

    var stack = [0, last];
    while (stack.length > 0) {
        var b = stack.pop();
        var a = stack.pop();
        var maxSqDist = sqTolerance;
        var index = -1;
        var pa = points[a];
        var pb = points[b];

        for (var i = a + 1; i < b; i++) {
            var sqDist = getSqSegDist(points[i], pa, pb);
            if (sqDist > maxSqDist) {
                index = i;
                maxSqDist = sqDist;
            }
        }

        if (maxSqDist > sqTolerance) {
            markers[index] = 1;
            if (index - a > 1) stack.push(a, index);
            if (b - index > 1) stack.push(index, b);
        }
    }

    var simplified = [];
    for (var j = 0; j < len; j++) {
        if (markers[j]) simplified.push(points[j]);
    }
    return simplified;
}

// simplification using Ramer-Douglas-Peucker algorithm
function simplifyDouglasPeucker(points, sqTolerance) {
    var last = points.length - 1;

    if (last > RECURSION_LIMIT) {
        return simplifyDouglasPeuckerIterative(points, sqTolerance);
    }

    var simplified = [points[0]];
    simplifyDPStep(points, 0, last, sqTolerance, simplified);
    simplified.push(points[last]);

    return simplified;
}

// --- Coordinate Projection Helpers ---

function extractLngLat(point) {
    if (!point || typeof point !== 'object') {
        throw new TypeError('Each point must be an object with coordinate properties.');
    }
    var lng, lat;
    if (typeof point.x === 'number' && typeof point.y === 'number') {
        lng = point.x;
        lat = point.y;
    } else if (typeof point.lat === 'number' && typeof point.lng === 'number') {
        lng = point.lng;
        lat = point.lat;
    } else if (typeof point.lat === 'number' && typeof point.lon === 'number') {
        lng = point.lon;
        lat = point.lat;
    } else {
        throw new TypeError('Point must have numeric (x, y) or (lat, lng/lon) coordinates.');
    }

    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        throw new RangeError('Point coordinates must be finite numbers.');
    }

    return { lng: lng, lat: lat };
}

function latLngToPixel(point, zoom, tileSize) {
    if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 0) {
        throw new RangeError('zoom must be a finite non-negative number.');
    }
    var ts = tileSize !== undefined ? tileSize : DEFAULT_TILE_SIZE;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
        throw new RangeError('tileSize must be a positive finite number.');
    }

    var coords = extractLngLat(point);
    var worldSize = ts * Math.pow(2, zoom);
    var clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, coords.lat));
    var sinLat = Math.sin(clampedLat * DEG_TO_RAD);

    var x = ((coords.lng + 180) / 360) * worldSize;
    var y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize;

    return { x: x, y: y };
}

function clampZoom(zoom, minZoom, maxZoom) {
    return Math.min(Math.max(zoom, minZoom), maxZoom);
}

function getToleranceForZoom(zoom, options) {
    if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 0) {
        throw new RangeError('zoom must be a finite non-negative number.');
    }

    var opts = options || {};
    var minZoom = opts.minZoom !== undefined ? opts.minZoom : DEFAULT_MIN_ZOOM;
    var maxZoom = opts.maxZoom !== undefined ? opts.maxZoom : DEFAULT_MAX_ZOOM;
    var pixelTolerance = opts.pixelTolerance !== undefined ? opts.pixelTolerance : 1;
    var tileSize = opts.tileSize !== undefined ? opts.tileSize : DEFAULT_TILE_SIZE;
    var coordinateSystem = opts.coordinateSystem !== undefined ? opts.coordinateSystem : 'geographic';
    var worldSize = opts.worldSize !== undefined ? opts.worldSize : EARTH_CIRCUMFERENCE;
    var latitude = opts.latitude !== undefined ? opts.latitude : 0;

    validateZoomOptions(zoom, minZoom, maxZoom, pixelTolerance, tileSize, worldSize, coordinateSystem);

    var effectiveZoom = clampZoom(zoom, minZoom, maxZoom);
    var worldPixels = tileSize * Math.pow(2, effectiveZoom);

    if (coordinateSystem === 'projected') {
        return pixelTolerance * (worldSize / worldPixels);
    }

    var clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latitude));
    var degreesPerPixel = (360 * Math.cos(clampedLat * DEG_TO_RAD)) / worldPixels;
    return pixelTolerance * degreesPerPixel;
}

function projectPointsToPixels(points, effectiveZoom, tileSize) {
    var len = points.length;
    var projected = new Array(len);
    var worldSize = tileSize * Math.pow(2, effectiveZoom);

    for (var i = 0; i < len; i++) {
        var pt = points[i];
        if (!pt || typeof pt !== 'object') {
            throw new TypeError('Each point must be an object with coordinate properties.');
        }

        var lng, lat;
        if (typeof pt.x === 'number' && typeof pt.y === 'number') {
            lng = pt.x;
            lat = pt.y;
        } else if (typeof pt.lat === 'number' && typeof pt.lng === 'number') {
            lng = pt.lng;
            lat = pt.lat;
        } else if (typeof pt.lat === 'number' && typeof pt.lon === 'number') {
            lng = pt.lon;
            lat = pt.lat;
        } else {
            throw new TypeError('Point must have numeric (x, y) or (lat, lng/lon) coordinates.');
        }

        if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
            throw new RangeError('Point coordinates must be finite numbers.');
        }

        var clampedLat = lat > MAX_MERCATOR_LAT ? MAX_MERCATOR_LAT : (lat < -MAX_MERCATOR_LAT ? -MAX_MERCATOR_LAT : lat);
        var sinLat = Math.sin(clampedLat * DEG_TO_RAD);

        projected[i] = {
            x: ((lng + 180) / 360) * worldSize,
            y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize
        };
    }

    return projected;
}

// --- Validation Helpers ---

function validateZoomOptions(zoom, minZoom, maxZoom, pixelTolerance, tileSize, worldSize, coordinateSystem) {
    if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 0) {
        throw new RangeError('zoom must be a finite non-negative number.');
    }
    if (typeof minZoom !== 'number' || !Number.isFinite(minZoom) || minZoom < 0) {
        throw new RangeError('minZoom must be a finite non-negative number.');
    }
    if (typeof maxZoom !== 'number' || !Number.isFinite(maxZoom) || maxZoom < 0) {
        throw new RangeError('maxZoom must be a finite non-negative number.');
    }
    if (minZoom > maxZoom) {
        throw new RangeError('minZoom cannot be greater than maxZoom.');
    }
    if (typeof pixelTolerance !== 'number' || !Number.isFinite(pixelTolerance) || pixelTolerance < 0) {
        throw new RangeError('pixelTolerance must be a finite non-negative number.');
    }
    if (typeof tileSize !== 'number' || !Number.isFinite(tileSize) || tileSize <= 0) {
        throw new RangeError('tileSize must be a positive finite number.');
    }
    if (typeof worldSize !== 'number' || !Number.isFinite(worldSize) || worldSize <= 0) {
        throw new RangeError('worldSize must be a positive finite number.');
    }
    if (coordinateSystem !== 'geographic' && coordinateSystem !== 'projected') {
        throw new RangeError('coordinateSystem must be "geographic" or "projected".');
    }
}

function buildMandatoryIndices(len, preserveIndices) {
    var set = {};
    var list = [];

    if (len >= 1) {
        set[0] = true;
        list.push(0);
    }
    if (len >= 2 && !set[len - 1]) {
        set[len - 1] = true;
        list.push(len - 1);
    }

    if (preserveIndices !== undefined) {
        if (!Array.isArray(preserveIndices)) {
            throw new TypeError('preserveIndices must be an array of non-negative integers.');
        }

        for (var i = 0; i < preserveIndices.length; i++) {
            var idx = preserveIndices[i];
            if (typeof idx !== 'number' || !Number.isInteger(idx)) {
                throw new TypeError('preserveIndices must contain only integers (invalid value at index ' + i + ').');
            }
            if (idx < 0 || idx >= len) {
                throw new RangeError('preserveIndices contains out-of-range index ' + idx + ' for points array of length ' + len + '.');
            }
            if (!set[idx]) {
                set[idx] = true;
                list.push(idx);
            }
        }
    }

    list.sort(function (a, b) { return a - b; });
    return list;
}

// --- Index-based Simplification Between Mandatory Points ---

function simplifyRadialRange(points, first, last, sqTolerance) {
    var prevPoint = points[first];
    var kept = [first];
    var point;
    var lastKept = first;

    for (var i = first + 1; i <= last; i++) {
        point = points[i];
        if (getSqDist(point, prevPoint) > sqTolerance) {
            kept.push(i);
            prevPoint = point;
            lastKept = i;
        }
    }

    if (lastKept !== last) {
        kept.push(last);
    }

    return kept;
}

function simplifyDPRange(points, indices, sqTolerance, outIndices) {
    var len = indices.length;
    if (len <= 2) {
        for (var k = 1; k < len; k++) {
            outIndices.push(indices[k]);
        }
        return;
    }

    var markers = new Uint8Array(len);
    markers[0] = 1;
    markers[len - 1] = 1;

    var stack = [0, len - 1];
    while (stack.length > 0) {
        var b = stack.pop();
        var a = stack.pop();
        var maxSqDist = sqTolerance;
        var split = -1;
        var pa = points[indices[a]];
        var pb = points[indices[b]];

        for (var i = a + 1; i < b; i++) {
            var sqDist = getSqSegDist(points[indices[i]], pa, pb);
            if (sqDist > maxSqDist) {
                split = i;
                maxSqDist = sqDist;
            }
        }

        if (maxSqDist > sqTolerance) {
            markers[split] = 1;
            if (split - a > 1) stack.push(a, split);
            if (b - split > 1) stack.push(split, b);
        }
    }

    for (var j = 1; j < len; j++) {
        if (markers[j]) outIndices.push(indices[j]);
    }
}

function simplifyBetweenMandatory(workPoints, mandatoryIndices, sqTolerance, highQuality) {
    var resultIndices = [mandatoryIndices[0]];
    var mandatoryPositions = [0];

    for (var seg = 0; seg < mandatoryIndices.length - 1; seg++) {
        var start = mandatoryIndices[seg];
        var end = mandatoryIndices[seg + 1];

        if (end - start <= 1) {
            resultIndices.push(end);
            mandatoryPositions.push(resultIndices.length - 1);
            continue;
        }

        var subIndices;
        if (highQuality) {
            var count = end - start + 1;
            subIndices = new Array(count);
            for (var k = 0; k < count; k++) {
                subIndices[k] = start + k;
            }
        } else {
            subIndices = simplifyRadialRange(workPoints, start, end, sqTolerance);
        }

        simplifyDPRange(workPoints, subIndices, sqTolerance, resultIndices);
        mandatoryPositions.push(resultIndices.length - 1);
    }

    return {
        indices: resultIndices,
        mandatoryPositions: mandatoryPositions
    };
}

// --- Max-Heap Top-Down RDP for maxPoints ---

function MaxHeap() {
    this.a = [];
    this.b = [];
    this.split = [];
    this.sqDist = [];
}

MaxHeap.prototype.push = function (a, b, split, sqDist) {
    var i = this.sqDist.length;
    this.a.push(a);
    this.b.push(b);
    this.split.push(split);
    this.sqDist.push(sqDist);

    while (i > 0) {
        var parent = (i - 1) >> 1;
        if (this.sqDist[parent] >= this.sqDist[i]) break;
        this._swap(i, parent);
        i = parent;
    }
};

MaxHeap.prototype.pop = function () {
    var last = this.sqDist.length - 1;
    var top = {
        a: this.a[0],
        b: this.b[0],
        split: this.split[0],
        sqDist: this.sqDist[0]
    };

    if (last > 0) {
        this.a[0] = this.a[last];
        this.b[0] = this.b[last];
        this.split[0] = this.split[last];
        this.sqDist[0] = this.sqDist[last];
    }

    this.a.pop();
    this.b.pop();
    this.split.pop();
    this.sqDist.pop();

    var len = this.sqDist.length;
    var i = 0;
    while (true) {
        var left = (i << 1) + 1;
        var right = left + 1;
        var largest = i;

        if (left < len && this.sqDist[left] > this.sqDist[largest]) largest = left;
        if (right < len && this.sqDist[right] > this.sqDist[largest]) largest = right;
        if (largest === i) break;

        this._swap(i, largest);
        i = largest;
    }

    return top;
};

MaxHeap.prototype._swap = function (i, j) {
    var tmpA = this.a[i]; this.a[i] = this.a[j]; this.a[j] = tmpA;
    var tmpB = this.b[i]; this.b[i] = this.b[j]; this.b[j] = tmpB;
    var tmpS = this.split[i]; this.split[i] = this.split[j]; this.split[j] = tmpS;
    var tmpD = this.sqDist[i]; this.sqDist[i] = this.sqDist[j]; this.sqDist[j] = tmpD;
};

function findMaxSplit(workPoints, indices, a, b) {
    var pa = workPoints[indices ? indices[a] : a];
    var pb = workPoints[indices ? indices[b] : b];
    var maxSqDist = 0;
    var split = -1;

    for (var i = a + 1; i < b; i++) {
        var p = workPoints[indices ? indices[i] : i];
        var sqDist = getSqSegDist(p, pa, pb);
        if (sqDist > maxSqDist) {
            maxSqDist = sqDist;
            split = i;
        }
    }

    return { split: split, sqDist: maxSqDist };
}

function reduceToMaxPoints(workPoints, candidateIndices, mandatoryPositions, maxPoints) {
    var len = candidateIndices ? candidateIndices.length : workPoints.length;
    if (len <= maxPoints) {
        if (candidateIndices) return candidateIndices;
        var all = new Array(len);
        for (var idx = 0; idx < len; idx++) all[idx] = idx;
        return all;
    }

    var kept = new Uint8Array(len);
    var keptCount = mandatoryPositions.length;
    for (var m = 0; m < keptCount; m++) {
        kept[mandatoryPositions[m]] = 1;
    }

    if (keptCount >= maxPoints) {
        var outMandatory = new Array(keptCount);
        for (var k = 0; k < keptCount; k++) {
            var pos = mandatoryPositions[k];
            outMandatory[k] = candidateIndices ? candidateIndices[pos] : pos;
        }
        return outMandatory;
    }

    var heap = new MaxHeap();
    for (var seg = 0; seg < mandatoryPositions.length - 1; seg++) {
        var start = mandatoryPositions[seg];
        var end = mandatoryPositions[seg + 1];
        if (end - start > 1) {
            var res = findMaxSplit(workPoints, candidateIndices, start, end);
            if (res.sqDist > 0 && res.split !== -1) {
                heap.push(start, end, res.split, res.sqDist);
            }
        }
    }

    while (keptCount < maxPoints && heap.sqDist.length > 0) {
        var top = heap.pop();
        kept[top.split] = 1;
        keptCount++;

        if (keptCount < maxPoints) {
            if (top.split - top.a > 1) {
                var leftRes = findMaxSplit(workPoints, candidateIndices, top.a, top.split);
                if (leftRes.sqDist > 0 && leftRes.split !== -1) {
                    heap.push(top.a, top.split, leftRes.split, leftRes.sqDist);
                }
            }
            if (top.b - top.split > 1) {
                var rightRes = findMaxSplit(workPoints, candidateIndices, top.split, top.b);
                if (rightRes.sqDist > 0 && rightRes.split !== -1) {
                    heap.push(top.split, top.b, rightRes.split, rightRes.sqDist);
                }
            }
        }
    }

    var finalIndices = [];
    for (var i = 0; i < len; i++) {
        if (kept[i]) {
            finalIndices.push(candidateIndices ? candidateIndices[i] : i);
        }
    }
    return finalIndices;
}

// --- Options Validation & Execution ---

function isPlainObject(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function simplifyWithOptions(points, options) {
    var len = points.length;
    var hasTolerance = options.tolerance !== undefined;
    var hasZoom = options.zoom !== undefined;
    var hasPixelTolerance = options.pixelTolerance !== undefined;
    var hasMaxPoints = options.maxPoints !== undefined;
    var hasHighQuality = options.highQuality !== undefined;

    if (hasTolerance && (typeof options.tolerance !== 'number' || !Number.isFinite(options.tolerance) || options.tolerance < 0)) {
        throw new RangeError('tolerance must be a finite non-negative number.');
    }
    if (hasHighQuality && typeof options.highQuality !== 'boolean') {
        throw new TypeError('highQuality must be a boolean.');
    }
    if (hasPixelTolerance && !hasZoom) {
        throw new Error('pixelTolerance requires zoom to be specified.');
    }
    if (hasMaxPoints && (typeof options.maxPoints !== 'number' || !Number.isInteger(options.maxPoints) || options.maxPoints < 1)) {
        throw new RangeError('maxPoints must be a positive integer (>= 1).');
    }

    var minZoom = options.minZoom !== undefined ? options.minZoom : DEFAULT_MIN_ZOOM;
    var maxZoom = options.maxZoom !== undefined ? options.maxZoom : DEFAULT_MAX_ZOOM;
    var pixelTolerance = options.pixelTolerance !== undefined ? options.pixelTolerance : 1;
    var tileSize = options.tileSize !== undefined ? options.tileSize : DEFAULT_TILE_SIZE;
    var worldSize = options.worldSize !== undefined ? options.worldSize : EARTH_CIRCUMFERENCE;
    var coordinateSystem = options.coordinateSystem !== undefined ? options.coordinateSystem : 'geographic';

    if (hasZoom) {
        validateZoomOptions(options.zoom, minZoom, maxZoom, pixelTolerance, tileSize, worldSize, coordinateSystem);
    } else {
        if (options.minZoom !== undefined && (typeof minZoom !== 'number' || !Number.isFinite(minZoom) || minZoom < 0)) {
            throw new RangeError('minZoom must be a finite non-negative number.');
        }
        if (options.maxZoom !== undefined && (typeof maxZoom !== 'number' || !Number.isFinite(maxZoom) || maxZoom < 0)) {
            throw new RangeError('maxZoom must be a finite non-negative number.');
        }
        if (minZoom > maxZoom) {
            throw new RangeError('minZoom cannot be greater than maxZoom.');
        }
        if (options.tileSize !== undefined && (typeof tileSize !== 'number' || !Number.isFinite(tileSize) || tileSize <= 0)) {
            throw new RangeError('tileSize must be a positive finite number.');
        }
        if (options.worldSize !== undefined && (typeof worldSize !== 'number' || !Number.isFinite(worldSize) || worldSize <= 0)) {
            throw new RangeError('worldSize must be a positive finite number.');
        }
        if (options.coordinateSystem !== undefined && coordinateSystem !== 'geographic' && coordinateSystem !== 'projected') {
            throw new RangeError('coordinateSystem must be "geographic" or "projected".');
        }
    }

    var mandatoryIndices = buildMandatoryIndices(len, options.preserveIndices);

    if (hasMaxPoints && mandatoryIndices.length > options.maxPoints) {
        throw new RangeError(
            'Cannot satisfy maxPoints (' + options.maxPoints + ') because ' +
            mandatoryIndices.length + ' mandatory points must be preserved.'
        );
    }

    if (len === 0) return [];
    if (len <= 2) return points.slice();

    var highQuality = hasHighQuality ? options.highQuality : false;
    var useGeographicProjection = hasZoom && !hasTolerance && coordinateSystem === 'geographic';
    var workPoints = points;
    var sqTolerance;
    var runTolerancePass = true;

    if (hasTolerance) {
        sqTolerance = options.tolerance * options.tolerance;
    } else if (hasZoom) {
        var effectiveZoom = clampZoom(options.zoom, minZoom, maxZoom);
        if (coordinateSystem === 'projected') {
            var unitsPerPixel = worldSize / (tileSize * Math.pow(2, effectiveZoom));
            var tol = pixelTolerance * unitsPerPixel;
            sqTolerance = tol * tol;
        } else {
            workPoints = projectPointsToPixels(points, effectiveZoom, tileSize);
            sqTolerance = pixelTolerance * pixelTolerance;
        }
    } else if (hasMaxPoints) {
        runTolerancePass = false;
    } else {
        sqTolerance = 1;
    }

    // Fast path when only tolerance/highQuality are used on planar points
    if (runTolerancePass && !useGeographicProjection && mandatoryIndices.length === 2 && !hasMaxPoints) {
        var fastResult = highQuality ? points : simplifyRadialDist(points, sqTolerance);
        fastResult = simplifyDouglasPeucker(fastResult, sqTolerance);
        return fastResult;
    }

    var candidateIndices = null;
    var mandatoryPositions = mandatoryIndices;

    if (runTolerancePass) {
        var pass1 = simplifyBetweenMandatory(workPoints, mandatoryIndices, sqTolerance, highQuality);
        candidateIndices = pass1.indices;
        mandatoryPositions = pass1.mandatoryPositions;
    }

    var finalIndices;
    if (hasMaxPoints) {
        finalIndices = reduceToMaxPoints(workPoints, candidateIndices, mandatoryPositions, options.maxPoints);
    } else {
        finalIndices = candidateIndices;
    }

    var result = new Array(finalIndices.length);
    for (var i = 0; i < finalIndices.length; i++) {
        result[i] = points[finalIndices[i]];
    }
    return result;
}

// --- Public Entry Point ---

// both algorithms combined for awesome performance;
// accepts either (points, tolerance, highestQuality) or (points, options)
function simplify(points, toleranceOrOptions, highestQuality) {
    if (!Array.isArray(points)) {
        throw new TypeError('points must be an array.');
    }

    if (isPlainObject(toleranceOrOptions)) {
        return simplifyWithOptions(points, toleranceOrOptions);
    }

    if (toleranceOrOptions !== undefined && typeof toleranceOrOptions !== 'number') {
        throw new TypeError('Second argument must be a numeric tolerance or an options object.');
    }

    if (typeof toleranceOrOptions === 'number' && (!Number.isFinite(toleranceOrOptions) || toleranceOrOptions < 0)) {
        throw new RangeError('tolerance must be a finite non-negative number.');
    }

    if (points.length <= 2) return points.slice();

    var sqTolerance = toleranceOrOptions !== undefined ? toleranceOrOptions * toleranceOrOptions : 1;

    points = highestQuality ? points : simplifyRadialDist(points, sqTolerance);
    points = simplifyDouglasPeucker(points, sqTolerance);

    return points;
}

simplify.simplify = simplify;
simplify.latLngToPixel = latLngToPixel;
simplify.getToleranceForZoom = getToleranceForZoom;

// export as AMD module / Node module / browser or worker variable
if (typeof define === 'function' && define.amd) define(function () { return simplify; });
else if (typeof module !== 'undefined') {
    module.exports = simplify;
    module.exports.default = simplify;
} else if (typeof self !== 'undefined') self.simplify = simplify;
else window.simplify = simplify;

})();
