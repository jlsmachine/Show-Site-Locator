import turfCircle from '@turf/circle';
import turfDistance from '@turf/distance';
import turfBearing from '@turf/bearing';
import turfUnion from '@turf/union';
import {
  point as turfPoint,
  lineString,
  polygon,
  featureCollection,
} from '@turf/helpers';
import type { Feature, LineString, MultiPolygon, Point, Polygon } from 'geojson';
import {
  STRAP_WIDTH_IN,
  expandGroupToRacks,
  groupUsedSpanIn,
  type MortarRack,
  type RackGroup,
} from '../data/racks';
import {
  getSafetyDistances,
  type Jurisdiction,
  type SafetyDistances,
  type ShellSize,
} from '../data/regulations';
import { MARKER_META, type SiteMarker } from '../data/planSchema';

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

export interface SafetyEnvelopePlanInput {
  center: [number, number];
  jurisdiction: Jurisdiction;
  maxShellSize: ShellSize;
  autoSyncShellSize: boolean;
  angledEnabled?: boolean;
  aimBearingDeg?: number;
  rackGroups: RackGroup[];
  racks: MortarRack[];
}

/**
 * Exact Minkowski sum of an oriented rectangle (halfXFt x halfYFt) with a disk of radiusFt.
 * Gives the true safety setback perimeter measured from the outer edges of a mortar rack or group.
 */
export function createRoundedRectBuffer(
  showCenter: [number, number],
  offsetEastFt: number,
  offsetNorthFt: number,
  bearingDeg: number,
  halfXFt: number,
  halfYFt: number,
  radiusFt: number,
  cornerSteps = 14
): Feature<Polygon> {
  const r = Math.max(0.1, radiusFt);
  const hx = Math.max(0, halfXFt);
  const hy = Math.max(0, halfYFt);
  const rad = (bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const ring: [number, number][] = [];
  // 4 corners in CCW order starting at top-right (+hx, +hy)
  const corners: Array<{ cx: number; cy: number; startDeg: number }> = [
    { cx: hx, cy: hy, startDeg: 0 },
    { cx: -hx, cy: hy, startDeg: 90 },
    { cx: -hx, cy: -hy, startDeg: 180 },
    { cx: hx, cy: -hy, startDeg: 270 },
  ];

  for (const c of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = ((c.startDeg + (90 * i) / cornerSteps) * Math.PI) / 180;
      const lx = c.cx + r * Math.cos(a);
      const ly = c.cy + r * Math.sin(a);
      const eastFt = offsetEastFt + lx * cos + ly * sin;
      const northFt = offsetNorthFt - lx * sin + ly * cos;
      ring.push(localFeetToLngLat(showCenter, eastFt, northFt));
    }
  }
  // Close polygon ring
  ring.push([ring[0][0], ring[0][1]]);
  return polygon([ring]);
}

function unionPolygons(
  polys: Feature<Polygon>[]
): Feature<Polygon | MultiPolygon>[] {
  if (polys.length === 0) return [];
  if (polys.length === 1) return [polys[0]];
  try {
    const merged = turfUnion(featureCollection(polys));
    if (merged) {
      return [merged as Feature<Polygon | MultiPolygon>];
    }
  } catch {
    // Fall back to individual lobes if a degenerate topology error occurs
  }
  return polys;
}

/**
 * Computes a unioned safety-zone envelope wrapping the actual positions and footprints of
 * every placed strapped rack group and standalone rack/drum.
 *
 * When plan.autoSyncShellSize is true, each group/rack uses its own caliber (true per-caliber NFPA 1123).
 * When false, every placed group/rack uses the manual plan.maxShellSize override.
 */
export function buildSafetyEnvelope(
  plan: SafetyEnvelopePlanInput,
  radiusSelector: (d: SafetyDistances) => number | null,
  shift?: {
    bearingDeg: number;
    shiftSelector: (d: SafetyDistances) => number;
  }
): Feature<Polygon | MultiPolygon>[] {
  const hasAny = plan.rackGroups.length > 0 || plan.racks.length > 0;
  const shiftRad = shift ? (shift.bearingDeg * Math.PI) / 180 : 0;
  const shiftSin = Math.sin(shiftRad);
  const shiftCos = Math.cos(shiftRad);

  if (!hasAny) {
    const d = getSafetyDistances(plan.jurisdiction, plan.maxShellSize);
    const radiusFt = radiusSelector(d);
    if (!radiusFt || radiusFt <= 0) return [];
    const shiftFt = shift ? Math.max(0, shift.shiftSelector(d)) : 0;
    const centerOrShifted =
      shiftFt > 0
        ? localFeetToLngLat(plan.center, shiftFt * shiftSin, shiftFt * shiftCos)
        : plan.center;
    return [createSafetyCircle(centerOrShifted, radiusFt, 128)];
  }

  const polys: Feature<Polygon>[] = [];

  for (const g of plan.rackGroups) {
    const caliber = plan.autoSyncShellSize ? g.caliber : plan.maxShellSize;
    const d = getSafetyDistances(plan.jurisdiction, caliber);
    const radiusFt = radiusSelector(d);
    if (!radiusFt || radiusFt <= 0) continue;

    const shiftFt = shift ? Math.max(0, shift.shiftSelector(d)) : 0;
    const halfXFt = g.lengthIn / 24;
    // Measure strictly from actual mortar racks on the strap (not empty strap overhang)
    const halfYFt = Math.max(
      g.widthIn / 24,
      groupUsedSpanIn(g.rackCount, g.widthIn, g.gapIn) / 24
    );

    polys.push(
      createRoundedRectBuffer(
        plan.center,
        g.offsetEastFt + shiftFt * shiftSin,
        g.offsetNorthFt + shiftFt * shiftCos,
        g.bearingDeg,
        halfXFt,
        halfYFt,
        radiusFt,
        14
      )
    );
  }

  for (const r of plan.racks) {
    const caliber = plan.autoSyncShellSize ? r.caliber : plan.maxShellSize;
    const d = getSafetyDistances(plan.jurisdiction, caliber);
    const radiusFt = radiusSelector(d);
    if (!radiusFt || radiusFt <= 0) continue;

    const shiftFt = shift ? Math.max(0, shift.shiftSelector(d)) : 0;
    const eastFt = r.offsetEastFt + shiftFt * shiftSin;
    const northFt = r.offsetNorthFt + shiftFt * shiftCos;

    if (r.kind === 'drum') {
      const drumCenter = localFeetToLngLat(plan.center, eastFt, northFt);
      polys.push(createSafetyCircle(drumCenter, radiusFt + r.lengthIn / 24, 56));
    } else {
      polys.push(
        createRoundedRectBuffer(
          plan.center,
          eastFt,
          northFt,
          r.bearingDeg,
          r.lengthIn / 24,
          r.widthIn / 24,
          radiusFt,
          12
        )
      );
    }
  }

  return unionPolygons(polys);
}

export interface LocalBoundsFt {
  minEastFt: number;
  maxEastFt: number;
  minNorthFt: number;
  maxNorthFt: number;
}

export function getAllPositionsBoundsFt(
  plan: Pick<SitePlanStateLite, 'rackGroups' | 'racks'>
): LocalBoundsFt {
  let minEastFt = Infinity;
  let maxEastFt = -Infinity;
  let minNorthFt = Infinity;
  let maxNorthFt = -Infinity;

  const expand = (e: number, n: number, pad: number) => {
    if (e - pad < minEastFt) minEastFt = e - pad;
    if (e + pad > maxEastFt) maxEastFt = e + pad;
    if (n - pad < minNorthFt) minNorthFt = n - pad;
    if (n + pad > maxNorthFt) maxNorthFt = n + pad;
  };

  for (const g of plan.rackGroups) {
    const halfDiagFt = Math.hypot(g.lengthIn / 24, g.strapLengthFt / 2);
    expand(g.offsetEastFt, g.offsetNorthFt, halfDiagFt);
  }
  for (const r of plan.racks) {
    const halfDiagFt = Math.hypot(r.lengthIn / 24, r.widthIn / 24);
    expand(r.offsetEastFt, r.offsetNorthFt, halfDiagFt);
  }

  if (!Number.isFinite(minEastFt)) {
    return { minEastFt: -12, maxEastFt: 12, minNorthFt: -12, maxNorthFt: 12 };
  }
  return { minEastFt, maxEastFt, minNorthFt, maxNorthFt };
}

type SitePlanStateLite = SafetyEnvelopePlanInput;

export function getSafetyEnvelopeBoundsFt(
  plan: SafetyEnvelopePlanInput & {
    visibleRings?: {
      specialHazards?: boolean;
      healthCare?: boolean;
    };
  }
): LocalBoundsFt {
  const showSpecial = plan.visibleRings?.specialHazards ?? true;
  const showHealthCare = plan.visibleRings?.healthCare ?? true;

  let minEastFt = Infinity;
  let maxEastFt = -Infinity;
  let minNorthFt = Infinity;
  let maxNorthFt = -Infinity;

  const expand = (e: number, n: number, pad: number) => {
    if (e - pad < minEastFt) minEastFt = e - pad;
    if (e + pad > maxEastFt) maxEastFt = e + pad;
    if (n - pad < minNorthFt) minNorthFt = n - pad;
    if (n + pad > maxNorthFt) maxNorthFt = n + pad;
  };

  const maxRadFor = (cal: ShellSize) => {
    const d = getSafetyDistances(plan.jurisdiction, cal);
    const angledExtra = plan.angledEnabled
      ? Math.max(0, d.spectatorVerticalFt - d.angledSpectatorFt)
      : 0;
    return Math.max(
      d.spectatorVerticalFt + angledExtra,
      showSpecial ? d.specialHazardsFt : 0,
      plan.jurisdiction === 'NH' && showHealthCare ? d.healthCareDetentionFt : 0
    );
  };

  if (plan.rackGroups.length === 0 && plan.racks.length === 0) {
    const r = maxRadFor(plan.maxShellSize);
    return { minEastFt: -r, maxEastFt: r, minNorthFt: -r, maxNorthFt: r };
  }

  for (const g of plan.rackGroups) {
    const cal = plan.autoSyncShellSize ? g.caliber : plan.maxShellSize;
    const halfDiagFt = Math.hypot(g.lengthIn / 24, g.strapLengthFt / 2);
    expand(g.offsetEastFt, g.offsetNorthFt, halfDiagFt + maxRadFor(cal));
  }
  for (const r of plan.racks) {
    const cal = plan.autoSyncShellSize ? r.caliber : plan.maxShellSize;
    const halfDiagFt = Math.hypot(r.lengthIn / 24, r.widthIn / 24);
    expand(r.offsetEastFt, r.offsetNorthFt, halfDiagFt + maxRadFor(cal));
  }

  return { minEastFt, maxEastFt, minNorthFt, maxNorthFt };
}

export interface MarkerComplianceResult {
  nearestFt: number;
  requiredFt: number;
  worstSourceLabel: string;
  pass: boolean;
}

/**
 * Returns the geodesic distance outline radius (ft) for a clearance marker
 * under the current jurisdiction, shell size, and angled-mortar mode.
 */
export function getMarkerOutlineRadiusFt(
  plan: SafetyEnvelopePlanInput,
  marker: Pick<SiteMarker, 'type' | 'customRadiusFt'>
): number {
  if (marker.customRadiusFt !== undefined && marker.customRadiusFt > 0) {
    return marker.customRadiusFt;
  }
  const d = getSafetyDistances(plan.jurisdiction, plan.maxShellSize);
  switch (marker.type) {
    case 'firing-panel':
      return d.firingPanelMinFt;
    case 'ready-box':
      return d.readyBoxMinFt;
    case 'overhead':
      return d.overheadClearanceFt;
    case 'spectator':
      return plan.angledEnabled ? d.angledSpectatorFt : d.spectatorVerticalFt;
    case 'building':
      return d.buildingsAndRoadsFt ?? d.spectatorVerticalFt;
    case 'hazard':
      return d.specialHazardsFt;
  }
}

/**
 * Evaluates a clearance marker against EVERY placed group and standalone rack/drum,
 * returning the nearest rack distance, controlling required clearance, and pass/check status.
 */
export function evaluateMarkerCompliance(
  plan: SafetyEnvelopePlanInput,
  marker: Pick<SiteMarker, 'type' | 'lngLat' | 'customRadiusFt'>
): MarkerComplianceResult {
  const requiredFor = (d: SafetyDistances): number => {
    if (marker.customRadiusFt !== undefined && marker.customRadiusFt > 0) {
      return marker.customRadiusFt;
    }
    if (marker.type === 'firing-panel') return d.firingPanelMinFt;
    if (marker.type === 'ready-box') return d.readyBoxMinFt;
    if (marker.type === 'overhead') return d.overheadClearanceFt;
    if (marker.type === 'spectator') {
      return plan.angledEnabled ? d.angledSpectatorFt : d.spectatorVerticalFt;
    }
    if (marker.type === 'building') return d.buildingsAndRoadsFt ?? d.spectatorVerticalFt;
    if (marker.type === 'hazard') return d.specialHazardsFt;
    return 0;
  };

  const sources: Array<{
    label: string;
    caliber: ShellSize;
    lngLat: [number, number];
  }> = [];

  for (const g of plan.rackGroups) {
    for (const r of expandGroupToRacks(g)) {
      sources.push({
        label: g.label,
        caliber: plan.autoSyncShellSize ? g.caliber : plan.maxShellSize,
        lngLat: localFeetToLngLat(plan.center, r.offsetEastFt, r.offsetNorthFt),
      });
    }
  }
  for (const r of plan.racks) {
    sources.push({
      label: r.label,
      caliber: plan.autoSyncShellSize ? r.caliber : plan.maxShellSize,
      lngLat: localFeetToLngLat(plan.center, r.offsetEastFt, r.offsetNorthFt),
    });
  }

  if (sources.length === 0) {
    const dFt = distanceFeet(plan.center, marker.lngLat);
    const req = requiredFor(getSafetyDistances(plan.jurisdiction, plan.maxShellSize));
    return {
      nearestFt: dFt,
      requiredFt: req,
      worstSourceLabel: 'Show center',
      pass: req === 0 || dFt >= req,
    };
  }

  let nearestFt = Infinity;
  let worstMargin = Infinity;
  let requiredFt = 0;
  let worstSourceLabel = sources[0].label;

  for (const src of sources) {
    const dFt = distanceFeet(src.lngLat, marker.lngLat);
    if (dFt < nearestFt) nearestFt = dFt;
    const req = requiredFor(getSafetyDistances(plan.jurisdiction, src.caliber));
    const margin = dFt - req;
    if (margin < worstMargin) {
      worstMargin = margin;
      requiredFt = req;
      worstSourceLabel = src.label;
    }
  }

  return {
    nearestFt,
    requiredFt,
    worstSourceLabel,
    pass: requiredFt === 0 || worstMargin >= 0,
  };
}

/**
 * Builds geodesic distance outline circle polygons and top-edge labels
 * for every visible clearance marker on the map.
 */
export function createMarkerOutlineFeatures(
  plan: SafetyEnvelopePlanInput & {
    markers: SiteMarker[];
    showMarkerOutlines?: boolean;
  }
): {
  outlineFeatures: Feature<Polygon>[];
  labelFeatures: Feature<Point>[];
} {
  const outlineFeatures: Feature<Polygon>[] = [];
  const labelFeatures: Feature<Point>[] = [];

  if (plan.showMarkerOutlines === false) {
    return { outlineFeatures, labelFeatures };
  }

  for (const m of plan.markers) {
    if (m.showOutline === false) continue;
    const radiusFt = getMarkerOutlineRadiusFt(plan, m);
    if (radiusFt <= 0) continue;

    const check = evaluateMarkerCompliance(plan, m);
    const meta = MARKER_META[m.type];
    const circle = createSafetyCircle(m.lngLat, radiusFt, 96);
    circle.properties = {
      id: m.id,
      color: meta.color,
      pass: check.pass,
      radiusFt,
    };
    outlineFeatures.push(circle);

    const labelPt = localFeetToLngLat(m.lngLat, 0, -radiusFt);
    labelFeatures.push({
      type: 'Feature',
      properties: {
        id: m.id,
        text: `${m.label} (${Math.round(radiusFt)} ft)`,
        color: check.pass ? meta.color : '#FCA5A5',
      },
      geometry: { type: 'Point', coordinates: labelPt },
    });
  }

  return { outlineFeatures, labelFeatures };
}
