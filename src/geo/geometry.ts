import turfCircle from '@turf/circle';
import turfDistance from '@turf/distance';
import turfBearing from '@turf/bearing';
import { point as turfPoint, lineString, polygon } from '@turf/helpers';
import type { Feature, LineString, Polygon } from 'geojson';
import {
  STRAP_WIDTH_IN,
  expandGroupToRacks,
  groupUsedSpanIn,
  type MortarRack,
  type RackGroup,
} from '../data/racks';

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
    ...(rack.groupId ? { groupId: rack.groupId } : {}),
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
    tube.properties = {
      rackId: rack.id,
      caliber: rack.caliber,
      ...(rack.groupId ? { groupId: rack.groupId } : {}),
    };
    tubeFeatures.push(tube);
  }

  return {
    footprintFeature,
    tubeFeatures,
    centerLngLat,
  };
}

export interface RackGroupGeoJSONBundle {
  groupBoxFeature: Feature<Polygon>;
  strapFeatures: Feature<Polygon>[];
  rackFeatures: Feature<Polygon>[];
  tubeFeatures: Feature<Polygon>[];
}

function buildOrientedRectPolygon(
  showCenter: [number, number],
  originEastFt: number,
  originNorthFt: number,
  bearingDeg: number,
  minXFt: number,
  maxXFt: number,
  minYFt: number,
  maxYFt: number,
  properties: Record<string, unknown>
): Feature<Polygon> {
  const rad = (bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const corners: [number, number][] = [
    [minXFt, minYFt],
    [maxXFt, minYFt],
    [maxXFt, maxYFt],
    [minXFt, maxYFt],
    [minXFt, minYFt],
  ];

  const ring = corners.map(([lx, ly]) => {
    const eastFt = originEastFt + lx * cos + ly * sin;
    const northFt = originNorthFt - lx * sin + ly * cos;
    return localFeetToLngLat(showCenter, eastFt, northFt);
  });

  return polygon([ring], properties);
}

/**
 * Generates oriented GeoJSON features for a side-by-side wood-strapped rack group:
 * bounding hit box, two 12 ft wood strapping rails, all parallel 5-shot racks, and mortar tubes.
 */
export function rackGroupToGeoJSON(
  showCenter: [number, number],
  group: RackGroup
): RackGroupGeoJSONBundle {
  const halfRackLenFt = (group.lengthIn / 2) * IN_TO_FT;
  const halfStrapFt = group.strapLengthFt / 2;
  const usedHalfFt = groupUsedSpanIn(group.rackCount, group.widthIn, group.gapIn) / 24;
  const halfBoxYFt = Math.max(halfStrapFt, usedHalfFt);

  // Anchor group label cleanly just BELOW the bottom edge so the top stays clear for the rotation handle
  const labelLocalY = -(halfBoxYFt + 1.1);
  const rad = (group.bearingDeg * Math.PI) / 180;
  const labelLngLat = localFeetToLngLat(
    showCenter,
    group.offsetEastFt + labelLocalY * Math.sin(rad),
    group.offsetNorthFt + labelLocalY * Math.cos(rad)
  );

  const groupBoxFeature = buildOrientedRectPolygon(
    showCenter,
    group.offsetEastFt,
    group.offsetNorthFt,
    group.bearingDeg,
    -halfRackLenFt,
    halfRackLenFt,
    -halfBoxYFt,
    halfBoxYFt,
    {
      groupId: group.id,
      label: group.label,
      displayLabel: `${group.label} (${group.rackCount}x ${group.caliber}" · ${group.strapLengthFt} ft)`,
      labelLngLat,
      caliber: group.caliber,
      rackCount: group.rackCount,
      strapLengthFt: group.strapLengthFt,
    }
  );

  // Two nominal 1x4 wood strapping boards along left & right ends of the parallel racks
  const strapW = STRAP_WIDTH_IN * IN_TO_FT;
  const leftMinX = -halfRackLenFt;
  const leftMaxX = Math.min(0, leftMinX + strapW);
  const rightMaxX = halfRackLenFt;
  const rightMinX = Math.max(0, rightMaxX - strapW);

  const strapFeatures: Feature<Polygon>[] = [
    buildOrientedRectPolygon(
      showCenter,
      group.offsetEastFt,
      group.offsetNorthFt,
      group.bearingDeg,
      leftMinX,
      leftMaxX,
      -halfStrapFt,
      halfStrapFt,
      { groupId: group.id, side: 'left' }
    ),
    buildOrientedRectPolygon(
      showCenter,
      group.offsetEastFt,
      group.offsetNorthFt,
      group.bearingDeg,
      rightMinX,
      rightMaxX,
      -halfStrapFt,
      halfStrapFt,
      { groupId: group.id, side: 'right' }
    ),
  ];

  const expanded = expandGroupToRacks(group);
  const rackFeatures: Feature<Polygon>[] = [];
  const tubeFeatures: Feature<Polygon>[] = [];

  for (const r of expanded) {
    const bundle = rackToGeoJSON(showCenter, r);
    rackFeatures.push(bundle.footprintFeature);
    tubeFeatures.push(...bundle.tubeFeatures);
  }

  return {
    groupBoxFeature,
    strapFeatures,
    rackFeatures,
    tubeFeatures,
  };
}

export interface GroupRotationHandleGeometry {
  groupCenterLngLat: [number, number];
  topEdgeLngLat: [number, number];
  handleLngLat: [number, number];
  stemLine: Feature<LineString>;
}

/**
 * Computes the on-map rotation handle position 4.5 ft beyond the group's top edge (+local Y),
 * rotated by group.bearingDeg.
 */
export function getGroupRotationHandleGeometry(
  showCenter: [number, number],
  group: RackGroup
): GroupRotationHandleGeometry {
  const halfBoxYFt = Math.max(
    group.strapLengthFt / 2,
    groupUsedSpanIn(group.rackCount, group.widthIn, group.gapIn) / 24
  );
  const rad = (group.bearingDeg * Math.PI) / 180;
  const sin = Math.sin(rad);
  const cos = Math.cos(rad);

  const groupCenterLngLat = localFeetToLngLat(
    showCenter,
    group.offsetEastFt,
    group.offsetNorthFt
  );
  const topEdgeLngLat = localFeetToLngLat(
    showCenter,
    group.offsetEastFt + halfBoxYFt * sin,
    group.offsetNorthFt + halfBoxYFt * cos
  );
  const handleDistFt = halfBoxYFt + 4.5;
  const handleLngLat = localFeetToLngLat(
    showCenter,
    group.offsetEastFt + handleDistFt * sin,
    group.offsetNorthFt + handleDistFt * cos
  );

  return {
    groupCenterLngLat,
    topEdgeLngLat,
    handleLngLat,
    stemLine: lineString([topEdgeLngLat, handleLngLat]),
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
