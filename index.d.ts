interface XYPoint {
    x: number;
    y: number;
}

interface LatLngPoint {
    lat: number;
    lng: number;
}

interface LatLonPoint {
    lat: number;
    lon: number;
}

type Point = XYPoint | LatLngPoint | LatLonPoint;

type CoordinateSystem = 'geographic' | 'projected';

interface SimplifyOptions {
    tolerance?: number;
    highQuality?: boolean;
    zoom?: number;
    minZoom?: number;
    maxZoom?: number;
    pixelTolerance?: number;
    tileSize?: number;
    worldSize?: number;
    coordinateSystem?: CoordinateSystem;
    preserveIndices?: number[];
    maxPoints?: number;
}

interface ToleranceForZoomOptions {
    pixelTolerance?: number;
    minZoom?: number;
    maxZoom?: number;
    tileSize?: number;
    worldSize?: number;
    coordinateSystem?: CoordinateSystem;
    latitude?: number;
}

declare function simplify<T extends XYPoint>(
    points: T[],
    tolerance?: number,
    highQuality?: boolean
): T[];

declare function simplify<T extends Point>(
    points: T[],
    options: SimplifyOptions
): T[];

declare namespace simplify {
    export type {
        XYPoint,
        LatLngPoint,
        LatLonPoint,
        Point,
        CoordinateSystem,
        SimplifyOptions,
        ToleranceForZoomOptions
    };
    export function latLngToPixel(point: Point, zoom: number, tileSize?: number): XYPoint;
    export function getToleranceForZoom(zoom: number, options?: ToleranceForZoomOptions): number;
}

export = simplify;
