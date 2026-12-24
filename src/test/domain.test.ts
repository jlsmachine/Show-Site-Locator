import { describe, expect, it } from 'vitest';
import {
  getSafetyDistances,
  guessJurisdictionFromCoords,
  parallelRackMinSpacingIn,
} from '../data/regulations';
import {
  createStrappedGroup,
  generateRackArray,
  generateStrappedLayout,
  getRackStats,
  maxRacksOnStrap,
  nextNonOverlappingGroupOffset,
  racksNeededForShells,
  validateRackSpacing,
} from '../data/racks';
import {
  buildSafetyEnvelope,
  createAngledFalloutGeometry,
  createMarkerOutlineFeatures,
  distanceFeet,
  evaluateMarkerCompliance,
  getGroupRotationHandleGeometry,
  getMarkerOutlineRadiusFt,
  localFeetToLngLat,
  rackGroupToGeoJSON,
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

describe('12 ft wood-strapped rack groups', () => {
  const center: [number, number] = [-71.3292, 42.6336];

  it('auto-calculates max racks fitting on a 12 ft strap at 2x ID default gap', () => {
    expect(maxRacksOnStrap(7, 6, 12)).toBe(11); // 3" spaced (7" wide, 6" gap)
    expect(maxRacksOnStrap(8, 8, 12)).toBe(9);  // 4" (8" wide, 8" gap)
    expect(maxRacksOnStrap(8.5, 10, 12)).toBe(8); // 5" (8.5" wide, 10" gap)
    expect(maxRacksOnStrap(9.5, 12, 12)).toBe(7); // 6" (9.5" wide, 12" gap)
  });

  it('converts shell counts into 5-shot racks and spare tube counts', () => {
    expect(racksNeededForShells(3, 55)).toEqual({
      shells: 55,
      racks: 11,
      capacity: 55,
      spareTubes: 0,
      shotsPerRack: 5,
    });
    expect(racksNeededForShells(3, 53)).toEqual({
      shells: 53,
      racks: 11,
      capacity: 55,
      spareTubes: 2,
      shotsPerRack: 5,
    });
    expect(racksNeededForShells(4, 0).racks).toBe(0);
    expect(racksNeededForShells(8, 6)).toEqual({
      shells: 6,
      racks: 6,
      capacity: 6,
      spareTubes: 0,
      shotsPerRack: 1,
    });
  });

  it('splits shell counts into full 12 ft groups first plus remainder and isolates >6 in. drums', () => {
    const layout = generateStrappedLayout({
      shellCounts: { 3: 68, 4: 55, 8: 2 },
      strapLengthFt: 12,
      groupSpacingFt: 5,
      arrayBearingDeg: 0,
      tight3In: false,
    });
    // 68 3" shells -> 14 racks -> 11 + 3
    // 55 4" shells -> 11 racks -> 9 + 2
    // 2 8" shells -> 2 standalone drums
    expect(layout.rackGroups).toHaveLength(4);
    expect(layout.rackGroups[0].rackCount).toBe(11);
    expect(layout.rackGroups[1].rackCount).toBe(3);
    expect(layout.rackGroups[2].rackCount).toBe(9);
    expect(layout.rackGroups[3].rackCount).toBe(2);
    expect(layout.racks).toHaveLength(2);
    expect(layout.racks[0].kind).toBe('drum');

    const stats = getRackStats(layout.racks, layout.rackGroups);
    expect(stats.totalGroups).toBe(4);
    expect(stats.totalRacks).toBe(27);
    expect(stats.totalShots).toBe(25 * 5 + 2);
  });

  it('positions rotation handle north at 0 deg and east at 90 deg, and places new groups without overlap', () => {
    const g0 = createStrappedGroup(4, { offsetEastFt: 0, offsetNorthFt: 0, bearingDeg: 0 });
    const h0 = getGroupRotationHandleGeometry(center, g0);
    expect(h0.handleLngLat[1]).toBeGreaterThan(h0.topEdgeLngLat[1]);
    expect(Math.abs(h0.handleLngLat[0] - h0.topEdgeLngLat[0])).toBeLessThan(1e-6);

    const g90 = createStrappedGroup(4, { offsetEastFt: 0, offsetNorthFt: 0, bearingDeg: 90 });
    const h90 = getGroupRotationHandleGeometry(center, g90);
    expect(h90.handleLngLat[0]).toBeGreaterThan(h90.topEdgeLngLat[0]);
    expect(Math.abs(h90.handleLngLat[1] - h90.topEdgeLngLat[1])).toBeLessThan(1e-6);

    const nextOffset = nextNonOverlappingGroupOffset([g0], 38, 5);
    expect(nextOffset.offsetEastFt).toBeGreaterThan(g0.lengthIn / 24 + 5);
  });

  it('migrates legacy v2 rack counts JSON into shell counts', () => {
    const legacy = {
      schemaVersion: 1,
      siteName: 'Legacy Plan',
      jurisdiction: 'MA',
      center: [-71.3, 42.6],
      maxShellSize: 4,
      racks: [],
      rackGroups: [],
      strappedConfig: {
        counts: { 3: 11, 4: 9, 8: 2 },
        strapLengthFt: 12,
        groupSpacingFt: 5,
        arrayBearingDeg: 0,
        tight3In: false,
      },
    };
    const res = parsePlanJson(JSON.stringify(legacy));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.plan.strappedConfig.shellCounts[3]).toBe(55);
      expect(res.plan.strappedConfig.shellCounts[4]).toBe(45);
      expect(res.plan.strappedConfig.shellCounts[8]).toBe(2);
    }
  });

  it('builds 2 exact 12 ft wood strapping rails and 5 tubes per rack', () => {
    const group = createStrappedGroup(4, { offsetEastFt: 0, offsetNorthFt: 0, bearingDeg: 0 });
    expect(group.rackCount).toBe(9);

    const bundle = rackGroupToGeoJSON(center, group);
    expect(bundle.strapFeatures).toHaveLength(2);
    expect(bundle.rackFeatures).toHaveLength(9);
    expect(bundle.tubeFeatures).toHaveLength(45);

    // Check strapping rail length ~12 ft
    const strapRing = bundle.strapFeatures[0].geometry.coordinates[0];
    const sideA = distanceFeet(strapRing[0] as [number, number], strapRing[1] as [number, number]);
    const sideB = distanceFeet(strapRing[1] as [number, number], strapRing[2] as [number, number]);
    expect(Math.max(sideA, sideB)).toBeCloseTo(12, 0);
  });

  it('flags strap overflow and insufficient MA parallel rack gap', () => {
    const overflow = createStrappedGroup(4, { rackCount: 12, gapIn: 8, strapLengthFt: 12 });
    const issuesOverflow = validateRackSpacing([], 'MA', [overflow]);
    expect(issuesOverflow.some((i) => i.message.includes('exceeds 12 ft strapping'))).toBe(true);

    const narrowGap = createStrappedGroup(4, { rackCount: 4, gapIn: 4, strapLengthFt: 12 });
    const issuesGap = validateRackSpacing([], 'MA', [narrowGap]);
    expect(issuesGap.some((i) => i.message.includes('MA requires 8 in.'))).toBe(true);
  });
});

describe('Dynamic rack-aware safety zone envelopes', () => {
  const center: [number, number] = [-71.3292, 42.6336];

  function envelopeEastMaxFt(
    features: ReturnType<typeof buildSafetyEnvelope>
  ): number {
    let maxLng = -Infinity;
    const visit = (coords: unknown) => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        if (coords[0] > maxLng) maxLng = coords[0];
        return;
      }
      for (const c of coords) visit(c);
    };
    for (const f of features) visit(f.geometry.coordinates);
    return distanceFeet(center, [maxLng, center[1]]);
  }

  it('expands safety envelope when a 4 in. group is moved 200 ft East', () => {
    const movedGroup = createStrappedGroup(4, {
      offsetEastFt: 200,
      offsetNorthFt: 0,
      bearingDeg: 0,
    });
    const env = buildSafetyEnvelope(
      {
        center,
        jurisdiction: 'MA',
        maxShellSize: 4,
        autoSyncShellSize: true,
        rackGroups: [movedGroup],
        racks: [],
      },
      (d) => d.spectatorVerticalFt
    );
    expect(env).toHaveLength(1);
    const eastReachFt = envelopeEastMaxFt(env);
    // 200 ft offset + half rack length (1.42 ft) + 280 ft spectator radius ≈ 481.4 ft
    expect(eastReachFt).toBeGreaterThan(478);
    expect(eastReachFt).toBeLessThan(485);
  });

  it('unions distant groups into a MultiPolygon and wraps overhead 25 ft buffer tightly', () => {
    const g3 = createStrappedGroup(3, { offsetEastFt: 0, offsetNorthFt: 0 });
    const g4 = createStrappedGroup(4, { offsetEastFt: 600, offsetNorthFt: 0 });

    const spectatorEnv = buildSafetyEnvelope(
      {
        center,
        jurisdiction: 'MA',
        maxShellSize: 4,
        autoSyncShellSize: true,
        rackGroups: [g3, g4],
        racks: [],
      },
      (d) => d.spectatorVerticalFt
    );
    expect(spectatorEnv).toHaveLength(1);
    expect(spectatorEnv[0].geometry.type).toBe('MultiPolygon');
    expect((spectatorEnv[0].geometry.coordinates as unknown[]).length).toBe(2);

    const overheadEnv = buildSafetyEnvelope(
      {
        center,
        jurisdiction: 'MA',
        maxShellSize: 4,
        autoSyncShellSize: true,
        rackGroups: [g3, g4],
        racks: [],
      },
      (d) => d.overheadClearanceFt
    );
    expect(overheadEnv).toHaveLength(1);
    expect(overheadEnv[0].geometry.type).toBe('MultiPolygon');
    // East edge of 25 ft overhead buffer on g4 (~600 + 1.4 + 25 ≈ 626 ft)
    const eastMax = envelopeEastMaxFt(overheadEnv);
    expect(eastMax).toBeGreaterThan(624);
    expect(eastMax).toBeLessThan(630);
  });

  it('evaluates marker compliance per placed group caliber and position', () => {
    const g3 = createStrappedGroup(3, { offsetEastFt: 0, offsetNorthFt: 0 });
    const g4 = createStrappedGroup(4, { offsetEastFt: 500, offsetNorthFt: 0 });
    const planInput = {
      center,
      jurisdiction: 'MA' as const,
      maxShellSize: 4 as const,
      autoSyncShellSize: true,
      rackGroups: [g3, g4],
      racks: [],
    };

    // Spectator pin 230 ft North of 3" group passes (>= 210 ft)
    const passCheck = evaluateMarkerCompliance(planInput, {
      type: 'spectator',
      lngLat: localFeetToLngLat(center, 0, 230),
    });
    expect(passCheck.pass).toBe(true);

    // Spectator pin 230 ft North of moved 4" group fails (< 280 ft)
    const failCheck = evaluateMarkerCompliance(planInput, {
      type: 'spectator',
      lngLat: localFeetToLngLat(center, 500, 230),
    });
    expect(failCheck.pass).toBe(false);
    expect(failCheck.requiredFt).toBe(280);
  });
});

describe('Clearance marker distance outlines', () => {
  const center: [number, number] = [-71.3292, 42.6336];

  it('returns correct outline radii across MA and NH marker types and custom overrides', () => {
    const maPlan = {
      center,
      jurisdiction: 'MA' as const,
      maxShellSize: 4 as const,
      autoSyncShellSize: false,
      rackGroups: [],
      racks: [],
    };
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'firing-panel' })).toBe(75);
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'ready-box' })).toBe(25);
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'overhead' })).toBe(25);
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'spectator' })).toBe(280);
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'building' })).toBe(280);
    expect(getMarkerOutlineRadiusFt(maPlan, { type: 'hazard' })).toBe(560);
    expect(
      getMarkerOutlineRadiusFt(maPlan, { type: 'overhead', customRadiusFt: 45 })
    ).toBe(45);

    const nhPlan = {
      ...maPlan,
      jurisdiction: 'NH' as const,
      maxShellSize: 2 as const,
    };
    expect(getMarkerOutlineRadiusFt(nhPlan, { type: 'spectator' })).toBe(200);
    expect(getMarkerOutlineRadiusFt(nhPlan, { type: 'building' })).toBe(200);
    expect(getMarkerOutlineRadiusFt(nhPlan, { type: 'hazard' })).toBe(400);
  });

  it('builds outline circles and labels honoring master/per-marker toggles and pass status', () => {
    const g4 = createStrappedGroup(4, { offsetEastFt: 0, offsetNorthFt: 0 });
    const base = {
      center,
      jurisdiction: 'MA' as const,
      maxShellSize: 4 as const,
      autoSyncShellSize: true,
      rackGroups: [g4],
      racks: [],
      markers: [
        {
          id: 'm1',
          type: 'firing-panel' as const,
          label: 'Firing Panel 1',
          lngLat: localFeetToLngLat(center, 0, -90), // Pass (>= 75 ft)
          showOutline: true,
        },
        {
          id: 'm2',
          type: 'ready-box' as const,
          label: 'Ready Box 1',
          lngLat: localFeetToLngLat(center, 10, 0), // Fail (< 25 ft)
          showOutline: true,
        },
        {
          id: 'm3',
          type: 'overhead' as const,
          label: 'Overhead 1',
          lngLat: localFeetToLngLat(center, 40, 0),
          showOutline: false,
        },
      ],
    };

    const res = createMarkerOutlineFeatures({ ...base, showMarkerOutlines: true });
    expect(res.outlineFeatures).toHaveLength(2);
    expect(res.labelFeatures).toHaveLength(2);
    expect(res.outlineFeatures[0].properties?.pass).toBe(true);
    expect(res.outlineFeatures[1].properties?.pass).toBe(false);
    expect(res.labelFeatures[0].properties?.text).toBe('Firing Panel 1 (75 ft)');

    const hidden = createMarkerOutlineFeatures({ ...base, showMarkerOutlines: false });
    expect(hidden.outlineFeatures).toHaveLength(0);
    expect(hidden.labelFeatures).toHaveLength(0);
  });
});
