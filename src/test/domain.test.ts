import { describe, expect, it } from 'vitest';
import {
  getSafetyDistances,
  guessJurisdictionFromCoords,
  parallelRackMinSpacingIn,
} from '../data/regulations';
import {
  generateRackArray,
  getRackStats,
  validateRackSpacing,
} from '../data/racks';
import {
  createAngledFalloutGeometry,
  distanceFeet,
  localFeetToLngLat,
  rackToGeoJSON,
} from '../geo/geometry';
import {
  createDefaultPlanState,
  parsePlanJson,
  serializePlan,
} from '../data/planSchema';

describe('MA & NH safety regulations', () => {
  it('computes Massachusetts NFPA 1123-2018 distances across shell sizes', () => {
    const d15 = getSafetyDistances('MA', 1.5);
    expect(d15.spectatorVerticalFt).toBe(105);
    expect(d15.specialHazardsFt).toBe(210);
    expect(d15.angledSpectatorFt).toBe(70);

    const d4 = getSafetyDistances('MA', 4);
    expect(d4.spectatorVerticalFt).toBe(280);
    expect(d4.securedDiameterFt).toBe(560);
    expect(d4.specialHazardsFt).toBe(560);
    expect(d4.angledSpectatorFt).toBe(190);
    expect(d4.overheadClearanceFt).toBe(25);
    expect(d4.groundDisplayFt).toBe(75);
    expect(parallelRackMinSpacingIn(4)).toBe(8);

    const d12 = getSafetyDistances('MA', 12);
    expect(d12.spectatorVerticalFt).toBe(840);
    expect(d12.specialHazardsFt).toBe(1680);
    expect(d12.angledSpectatorFt).toBe(560);
  });

  it('computes New Hampshire Saf-C 5000 floors and setbacks', () => {
    for (const s of [1.5, 2, 2.5] as const) {
      const d = getSafetyDistances('NH', s);
      expect(d.spectatorVerticalFt).toBe(200);
      expect(d.securedDiameterFt).toBe(400);
      expect(d.specialHazardsFt).toBe(400);
      expect(d.healthCareDetentionFt).toBe(500);
      expect(d.buildingsAndRoadsFt).toBe(200);
      expect(d.tentsFt).toBe(250);
      expect(d.overheadClearanceFt).toBe(25);
    }

    const d3 = getSafetyDistances('NH', 3);
    expect(d3.spectatorVerticalFt).toBe(210);
    expect(d3.securedDiameterFt).toBe(420);
    expect(d3.healthCareDetentionFt).toBe(500);

    const d4 = getSafetyDistances('NH', 4);
    expect(d4.spectatorVerticalFt).toBe(280);
    expect(d4.specialHazardsFt).toBe(560);
    expect(d4.healthCareDetentionFt).toBe(560);

    const d12 = getSafetyDistances('NH', 12);
    expect(d12.spectatorVerticalFt).toBe(840);
    expect(d12.specialHazardsFt).toBe(1680);
    expect(d12.healthCareDetentionFt).toBe(1680);
  });

  it('detects MA vs NH jurisdiction along the border', () => {
    expect(guessJurisdictionFromCoords(42.3601, -71.0589)).toBe('MA'); // Boston
    expect(guessJurisdictionFromCoords(42.9956, -71.4548)).toBe('NH'); // Manchester
    expect(guessJurisdictionFromCoords(42.7654, -71.4676)).toBe('NH'); // Nashua
    expect(guessJurisdictionFromCoords(42.6334, -71.3162)).toBe('MA'); // Lowell
    expect(guessJurisdictionFromCoords(40.7128, -74.006)).toBeNull(); // NYC
  });
});

describe('Geodesic geometry and angled fallout shift', () => {
  const center: [number, number] = [-71.3292, 42.6336];

  it('shifts angled mortar fallout center accurately while preserving diameter', () => {
    const geom = createAngledFalloutGeometry(center, 280, 190, 90); // aimed East
    expect(geom.shiftFt).toBe(90);
    expect(geom.downrangeMaxFt).toBe(370);

    const shiftMeasuredFt = distanceFeet(center, geom.shiftedCenter);
    expect(shiftMeasuredFt).toBeCloseTo(90, 0);

    // East edge of shifted circle should be ~280 ft from shifted center (~0.74 ft difference
    // between WGS84 ellipsoidal localFeetToLngLat and Turf's mean-sphere Haversine radius)
    const eastEdge = localFeetToLngLat(center, 370, 0);
    const westEdge = localFeetToLngLat(center, -190, 0);
    expect(Math.abs(distanceFeet(geom.shiftedCenter, eastEdge) - 280)).toBeLessThan(1);
    expect(Math.abs(distanceFeet(geom.shiftedCenter, westEdge) - 280)).toBeLessThan(1);
  });

  it('builds true-scale 5-shot mortar rack polygons and 5 inner tubes', () => {
    const racks = generateRackArray({
      counts: { 4: 1 },
      maxPerRow: 5,
      rowSpacingFt: 3,
      colGapFt: 1.5,
      arrayBearingDeg: 0,
      tight3In: false,
    });
    expect(racks).toHaveLength(1);
    const rack = racks[0];
    expect(rack.lengthIn).toBe(34);
    expect(rack.widthIn).toBe(8);
    expect(rack.shots).toBe(5);

    const bundle = rackToGeoJSON(center, rack);
    expect(bundle.tubeFeatures).toHaveLength(5);

    const ring = bundle.footprintFeature.geometry.coordinates[0];
    const lengthFt = distanceFeet(ring[0] as [number, number], ring[1] as [number, number]);
    const widthFt = distanceFeet(ring[1] as [number, number], ring[2] as [number, number]);
    expect(lengthFt).toBeCloseTo(34 / 12, 1);
    expect(widthFt).toBeCloseTo(8 / 12, 1);

    // Moving show center shifts rack world coordinates with it
    const movedCenter: [number, number] = [-71.32, 42.64];
    const movedBundle = rackToGeoJSON(movedCenter, rack);
    expect(movedBundle.centerLngLat[0]).toBeCloseTo(movedCenter[0], 3);
    expect(movedBundle.centerLngLat[1]).toBeCloseTo(movedCenter[1], 3);
  });

  it('defaults shells > 6 in. to 24 in. drum single mortar and validates spacing', () => {
    const racks = generateRackArray({
      counts: { 8: 2 },
      maxPerRow: 5,
      rowSpacingFt: 3,
      colGapFt: 2,
      arrayBearingDeg: 0,
      tight3In: false,
    });
    expect(racks).toHaveLength(2);
    expect(racks[0].kind).toBe('drum');
    expect(racks[0].shots).toBe(1);
    expect(getRackStats(racks).largestCaliber).toBe(8);

    // Tight overlap check
    racks[1].offsetEastFt = racks[0].offsetEastFt;
    racks[1].offsetNorthFt = racks[0].offsetNorthFt;
    const issues = validateRackSpacing(racks, 'MA');
    expect(issues.some((i) => i.severity === 'overlap')).toBe(true);
  });
});

describe('Plan schema serialization', () => {
  it('round-trips a valid plan and rejects invalid JSON', () => {
    const plan = createDefaultPlanState();
    plan.siteName = 'Town Common July 4';
    plan.jurisdiction = 'NH';
    plan.maxShellSize = 6;
    const json = serializePlan(plan);
    const parsed = parsePlanJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.plan.siteName).toBe('Town Common July 4');
      expect(parsed.plan.jurisdiction).toBe('NH');
      expect(parsed.plan.maxShellSize).toBe(6);
      expect(parsed.plan.racks.length).toBe(plan.racks.length);
    }

    const bad = parsePlanJson('{not-json');
    expect(bad.ok).toBe(false);

    const wrongVersion = parsePlanJson(JSON.stringify({ schemaVersion: 99 }));
    expect(wrongVersion.ok).toBe(false);
  });
});
