export interface XYPoint {
    x: number;
    y: number;
}

export interface LatLngPoint {
    lat: number;
    lng: number;
}

export interface LatLonPoint {
    lat: number;
    lon: number;
}

export type Point = XYPoint | LatLngPoint | LatLonPoint;

export type CoordinateSystem = 'geographic' | 'projected';

export interface SimplifyOptions {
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

export interface ToleranceForZoomOptions {
    pixelTolerance?: number;
    minZoom?: number;
    maxZoom?: number;
    tileSize?: number;
    worldSize?: number;
    coordinateSystem?: CoordinateSystem;
    latitude?: number;
}

export declare function simplify<T extends XYPoint>(
    points: T[],
    tolerance?: number,
    highQuality?: boolean
): T[];

export declare function simplify<T extends Point>(
    points: T[],
    options: SimplifyOptions
): T[];

export declare function latLngToPixel(
    point: Point,
    zoom: number,
    tileSize?: number
): XYPoint;

export declare function getToleranceForZoom(
    zoom: number,
    options?: ToleranceForZoomOptions
): number;

export default simplify;
