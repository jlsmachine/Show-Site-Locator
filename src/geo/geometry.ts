import turfCircle from '@turf/circle';
import turfDistance from '@turf/distance';
import turfBearing from '@turf/bearing';
import { point as turfPoint, lineString, polygon } from '@turf/helpers';
import type { Feature, LineString, Polygon } from 'geojson';
import type { MortarRack } from '../data/racks';

export const FT_TO_M = 0.3048;
export const IN_TO_FT = 1 / 12;

/**
 * WGS84 ellipsoidal meters per degree of latitude and longitude at a given latitude.
 * Accurate to sub-centimeter over typical display site scales (< 1 mile).
 */
function metersPerDegree(latDeg: number): { mPerDegLat: number; mPerDegLng: number } {
  const lat = (latDeg * Math.PI) / 180;
  const mPerDegLat =
    111132.92 -
    559.82 * Math.cos(2 * lat) +
    1.175 * Math.cos(4 * lat) -
    0.0023 * Math.cos(6 * lat);
  const mPerDegLng =
    111412.84 * Math.cos(lat) -
    93.5 * Math.cos(3 * lat) +
    0.118 * Math.cos(5 * lat);
  return { mPerDegLat, mPerDegLng };
}

export function localFeetToLngLat(
  center: [number, number],
  eastFt: number,
  northFt: number
): [number, number] {
  const { mPerDegLat, mPerDegLng } = metersPerDegree(center[1]);
  const dLng = (eastFt * FT_TO_M) / mPerDegLng;
  const dLat = (northFt * FT_TO_M) / mPerDegLat;
  return [center[0] + dLng, center[1] + dLat];
}

export function lngLatToLocalFeet(
  center: [number, number],
  target: [number, number]
): { eastFt: number; northFt: number } {
  const { mPerDegLat, mPerDegLng } = metersPerDegree(center[1]);
  const eastFt = ((target[0] - center[0]) * mPerDegLng) / FT_TO_M;
  const northFt = ((target[1] - center[1]) * mPerDegLat) / FT_TO_M;
  return { eastFt, northFt };
}

export function createSafetyCircle(
  center: [number, number],
  radiusFt: number,
  steps = 128
): Feature<Polygon> {
  return turfCircle(center, Math.max(0.1, radiusFt), {
    steps,
    units: 'feet',
  }) as Feature<Polygon>;
}

export interface AngledFalloutGeometry {
  shiftedCenter: [number, number];
  shiftFt: number;
  downrangeMaxFt: number;
  falloutPolygon: Feature<Polygon>;
  aimArrowLine: Feature<LineString>;
}

export function createAngledFalloutGeometry(
  center: [number, number],
  verticalFt: number,
  angledSpectatorFt: number,
  aimBearingDeg: number
): AngledFalloutGeometry {
  const shiftFt = Math.max(0, verticalFt - angledSpectatorFt);
  const rad = (aimBearingDeg * Math.PI) / 180;
  const eastFt = shiftFt * Math.sin(rad);
  const northFt = shiftFt * Math.cos(rad);
  const shiftedCenter = localFeetToLngLat(center, eastFt, northFt);

  const falloutPolygon = createSafetyCircle(shiftedCenter, verticalFt, 128);

  const arrowLenFt = verticalFt + shiftFt;
  const tip = localFeetToLngLat(
    center,
    arrowLenFt * Math.sin(rad),
    arrowLenFt * Math.cos(rad)
  );
  const aimArrowLine = lineString([center, tip]);

  return {
    shiftedCenter,
    shiftFt,
    downrangeMaxFt: verticalFt + shiftFt,
    falloutPolygon,
    aimArrowLine,
  };
}

export interface RackGeoJSONBundle {
  footprintFeature: Feature<Polygon>;
  tubeFeatures: Feature<Polygon>[];
  centerLngLat: [number, number];
}

export function rackToGeoJSON(
  showCenter: [number, number],
  rack: MortarRack
): RackGeoJSONBundle {
  const centerLngLat = localFeetToLngLat(
    showCenter,
    rack.offsetEastFt,
    rack.offsetNorthFt
  );

  if (rack.kind === 'drum') {
    const drumRadiusFt = (rack.lengthIn / 2) * IN_TO_FT;
    const footprintFeature = createSafetyCircle(centerLngLat, drumRadiusFt, 24);
    footprintFeature.properties = {
      id: rack.id,
      label: rack.label,
      caliber: rack.caliber,
      kind: rack.kind,
      shots: rack.shots,
    };

    const tubeRadiusFt = (rack.caliber / 2) * IN_TO_FT;
    const tube = createSafetyCircle(centerLngLat, tubeRadiusFt, 16);
    tube.properties = { rackId: rack.id, caliber: rack.caliber };

    return {
      footprintFeature,
      tubeFeatures: [tube],
      centerLngLat,
    };
  }

  // Oriented rectangle for 5-shot or custom rack
  const halfLFt = (rack.lengthIn / 2) * IN_TO_FT;
  const halfWFt = (rack.widthIn / 2) * IN_TO_FT;
  const rad = (rack.bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const localCorners: [number, number][] = [
    [-halfLFt, -halfWFt],
    [halfLFt, -halfWFt],
    [halfLFt, halfWFt],
    [-halfLFt, halfWFt],
    [-halfLFt, -halfWFt],
  ];

  const ring = localCorners.map(([lx, ly]) => {
    const eastFt = rack.offsetEastFt + lx * cos + ly * sin;
    const northFt = rack.offsetNorthFt - lx * sin + ly * cos;
    return localFeetToLngLat(showCenter, eastFt, northFt);
  });

  const footprintFeature = polygon([ring], {
    id: rack.id,
    label: rack.label,
    caliber: rack.caliber,
    kind: rack.kind,
    shots: rack.shots,
  });

  // Evenly space mortar tubes along the long axis inside the rack
  const tubeCount = Math.max(1, Math.min(20, Math.round(rack.shots)));
  const tubeRadiusFt = (rack.caliber / 2) * IN_TO_FT;
  const endPaddingFt = Math.min(halfLFt * 0.4, tubeRadiusFt + 0.08);
  const usableSpanFt = Math.max(0, (halfLFt - endPaddingFt) * 2);

  const tubeFeatures: Feature<Polygon>[] = [];
  for (let i = 0; i < tubeCount; i++) {
    const lx =
      tubeCount === 1 ? 0 : -usableSpanFt / 2 + (usableSpanFt * i) / (tubeCount - 1);
    const eastFt = rack.offsetEastFt + lx * cos;
    const northFt = rack.offsetNorthFt - lx * sin;
    const tubeCenter = localFeetToLngLat(showCenter, eastFt, northFt);
    const tube = createSafetyCircle(tubeCenter, Math.max(0.05, tubeRadiusFt), 14);
    tube.properties = { rackId: rack.id, caliber: rack.caliber };
    tubeFeatures.push(tube);
  }

  return {
    footprintFeature,
    tubeFeatures,
    centerLngLat,
  };
}

export function distanceFeet(a: [number, number], b: [number, number]): number {
  return turfDistance(turfPoint(a), turfPoint(b), { units: 'feet' });
}

export function bearingDegrees(a: [number, number], b: [number, number]): number {
  const bDeg = turfBearing(turfPoint(a), turfPoint(b));
  return ((bDeg % 360) + 360) % 360;
}

export function distanceToNearestRackFt(
  showCenter: [number, number],
  racks: MortarRack[],
  target: [number, number]
): number {
  if (racks.length === 0) {
    return distanceFeet(showCenter, target);
  }
  let minFt = Infinity;
  for (const rack of racks) {
    const rackPos = localFeetToLngLat(
      showCenter,
      rack.offsetEastFt,
      rack.offsetNorthFt
    );
    const d = distanceFeet(rackPos, target);
    if (d < minFt) minFt = d;
  }
  return minFt;
}

/**
 * Computes approximate feet per CSS pixel at a given latitude and MapLibre zoom level.
 * Note: MapLibre uses 512px world tile convention (256px * 2^zoom).
 */
export function feetPerPixel(latDeg: number, zoom: number): number {
  const metersPerPx =
    (156543.03392 * Math.cos((latDeg * Math.PI) / 180)) / Math.pow(2, zoom);
  return metersPerPx / FT_TO_M;
}
