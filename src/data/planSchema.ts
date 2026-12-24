import type { BasemapId } from './basemaps';
import type { Jurisdiction, ShellSize } from './regulations';
import {
  DEFAULT_ARRAY_CONFIG,
  DEFAULT_STRAPPED_CONFIG,
  expandGroupToRacks,
  generateStrappedLayout,
  type MortarRack,
  type RackArrayConfig,
  type RackGroup,
  type StrappedLayoutConfig,
} from './racks';
import { SHELL_SIZES } from './regulations';

export type MarkerType =
  | 'firing-panel'
  | 'ready-box'
  | 'overhead'
  | 'spectator'
  | 'building'
  | 'hazard';

export interface SiteMarker {
  id: string;
  type: MarkerType;
  label: string;
  lngLat: [number, number];
  /** Show geodesic distance outline ring around this marker (defaults to true). */
  showOutline?: boolean;
  /** Optional custom outline radius override in feet. */
  customRadiusFt?: number;
}

export interface MeasurementSegment {
  id: string;
  label: string;
  points: [number, number][];
}

export interface VisibleRings {
  spectatorVertical: boolean;
  specialHazards: boolean;
  healthCare: boolean;
  nhBuildingsRoads: boolean;
  nhTents: boolean;
  overheadCluster: boolean;
}

export interface SitePlanState {
  schemaVersion: 1;
  siteName: string;
  showDate: string;
  operatorName: string;
  notes: string;
  jurisdiction: Jurisdiction;
  center: [number, number]; // [lng, lat]
  centerLocked: boolean;
  maxShellSize: ShellSize;
  autoSyncShellSize: boolean;
  angledEnabled: boolean;
  aimBearingDeg: number;
  basemap: BasemapId;
  showLabelsOverlay: boolean;
  showMarkerOutlines: boolean;
  visibleRings: VisibleRings;
  /** Wood-strapped side-by-side mortar rack groups (default 12 ft strapping). */
  rackGroups: RackGroup[];
  /** Standalone / ungrouped racks and >6 in. sand drums. */
  racks: MortarRack[];
  strappedConfig: StrappedLayoutConfig;
  arrayConfig: RackArrayConfig;
  markers: SiteMarker[];
  measurements: MeasurementSegment[];
}

export function getAllEffectiveRacks(
  plan: Pick<SitePlanState, 'rackGroups' | 'racks'>
): MortarRack[] {
  return [...plan.rackGroups.flatMap(expandGroupToRacks), ...plan.racks];
}

export const MARKER_META: Record<
  MarkerType,
  { label: string; color: string; shortCode: string; defaultOffsetFt: [number, number] }
> = {
  'firing-panel': {
    label: 'Firing Panel',
    color: '#38BDF8',
    shortCode: 'FP',
    defaultOffsetFt: [0, -80],
  },
  'ready-box': {
    label: 'Ready Box',
    color: '#FACC15',
    shortCode: 'RB',
    defaultOffsetFt: [-35, -35],
  },
  overhead: {
    label: 'Overhead / Tree',
    color: '#F472B6',
    shortCode: 'OH',
    defaultOffsetFt: [35, 35],
  },
  spectator: {
    label: 'Spectator Area',
    color: '#F59E0B',
    shortCode: 'SP',
    defaultOffsetFt: [0, -295],
  },
  building: {
    label: 'Building / Road',
    color: '#A78BFA',
    shortCode: 'BR',
    defaultOffsetFt: [220, 0],
  },
  hazard: {
    label: 'Special Hazard',
    color: '#EF4444',
    shortCode: 'HZ',
    defaultOffsetFt: [-580, 0],
  },
};

export const STORAGE_KEY = 'show-site-locator:plan-v3';

export function createDefaultPlanState(): SitePlanState {
  const layout = generateStrappedLayout(DEFAULT_STRAPPED_CONFIG);
  return {
    schemaVersion: 1,
    siteName: 'Sample Display Site',
    showDate: '2027-07-04',
    operatorName: '',
    notes: '',
    jurisdiction: 'MA',
    center: [-71.3292, 42.6336],
    centerLocked: false,
    maxShellSize: 4,
    autoSyncShellSize: true,
    angledEnabled: false,
    aimBearingDeg: 0,
    basemap: 'esri',
    showLabelsOverlay: true,
    showMarkerOutlines: true,
    visibleRings: {
      spectatorVertical: true,
      specialHazards: true,
      healthCare: true,
      nhBuildingsRoads: true,
      nhTents: false,
      overheadCluster: true,
    },
    rackGroups: layout.rackGroups,
    racks: layout.racks,
    strappedConfig: {
      ...DEFAULT_STRAPPED_CONFIG,
      shellCounts: { ...DEFAULT_STRAPPED_CONFIG.shellCounts },
    },
    arrayConfig: {
      ...DEFAULT_ARRAY_CONFIG,
      counts: { ...DEFAULT_ARRAY_CONFIG.counts },
    },
    markers: [],
    measurements: [],
  };
}

export function serializePlan(state: SitePlanState): string {
  return JSON.stringify(state, null, 2);
}

export function parsePlanJson(
  raw: string
): { ok: true; plan: SitePlanState } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Plan file must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return { ok: false, error: 'Unsupported plan schema version.' };
  }
  if (obj.jurisdiction !== 'MA' && obj.jurisdiction !== 'NH') {
    return { ok: false, error: 'Invalid jurisdiction (expected MA or NH).' };
  }
  if (
    !Array.isArray(obj.center) ||
    obj.center.length !== 2 ||
    typeof obj.center[0] !== 'number' ||
    typeof obj.center[1] !== 'number' ||
    !Number.isFinite(obj.center[0]) ||
    !Number.isFinite(obj.center[1])
  ) {
    return { ok: false, error: 'Invalid show center coordinates.' };
  }
  if (!SHELL_SIZES.includes(obj.maxShellSize as ShellSize)) {
    return { ok: false, error: 'Invalid max shell size.' };
  }
  if (!Array.isArray(obj.racks)) {
    return { ok: false, error: 'Plan racks must be an array.' };
  }

  const validBasemaps: BasemapId[] = ['esri', 'massgis', 'nhgranit', 'usgs'];
  const defaults = createDefaultPlanState();

  const plan: SitePlanState = {
    schemaVersion: 1,
    siteName: typeof obj.siteName === 'string' ? obj.siteName : defaults.siteName,
    showDate: typeof obj.showDate === 'string' ? obj.showDate : '',
    operatorName: typeof obj.operatorName === 'string' ? obj.operatorName : '',
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    jurisdiction: obj.jurisdiction,
    center: [obj.center[0], obj.center[1]],
    centerLocked: Boolean(obj.centerLocked),
    maxShellSize: obj.maxShellSize as ShellSize,
    autoSyncShellSize: Boolean(obj.autoSyncShellSize),
    angledEnabled: Boolean(obj.angledEnabled),
    aimBearingDeg:
      typeof obj.aimBearingDeg === 'number' && Number.isFinite(obj.aimBearingDeg)
        ? ((obj.aimBearingDeg % 360) + 360) % 360
        : 0,
    basemap: validBasemaps.includes(obj.basemap as BasemapId)
      ? (obj.basemap as BasemapId)
      : defaults.basemap,
    showLabelsOverlay:
      typeof obj.showLabelsOverlay === 'boolean' ? obj.showLabelsOverlay : true,
    showMarkerOutlines:
      typeof obj.showMarkerOutlines === 'boolean' ? obj.showMarkerOutlines : true,
    visibleRings:
      obj.visibleRings && typeof obj.visibleRings === 'object'
        ? { ...defaults.visibleRings, ...(obj.visibleRings as Partial<VisibleRings>) }
        : defaults.visibleRings,
    rackGroups: Array.isArray(obj.rackGroups) ? (obj.rackGroups as RackGroup[]) : [],
    racks: obj.racks as MortarRack[],
    strappedConfig: (() => {
      if (!obj.strappedConfig || typeof obj.strappedConfig !== 'object') {
        return defaults.strappedConfig;
      }
      const rawCfg = obj.strappedConfig as Record<string, unknown>;
      let shellCounts: Partial<Record<ShellSize, number>> = {
        ...defaults.strappedConfig.shellCounts,
      };
      if (rawCfg.shellCounts && typeof rawCfg.shellCounts === 'object') {
        shellCounts = rawCfg.shellCounts as Partial<Record<ShellSize, number>>;
      } else if (rawCfg.counts && typeof rawCfg.counts === 'object') {
        // Migrate legacy v2 rack counts into shell counts (5 shots/rack <= 6", 1 > 6")
        const migrated: Partial<Record<ShellSize, number>> = {};
        for (const [k, v] of Object.entries(rawCfg.counts as Record<string, unknown>)) {
          const cal = Number(k) as ShellSize;
          const cnt = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
          if (SHELL_SIZES.includes(cal) && cnt > 0) {
            migrated[cal] = cnt * (cal > 6 ? 1 : 5);
          }
        }
        shellCounts = migrated;
      }
      return {
        ...defaults.strappedConfig,
        strapLengthFt:
          typeof rawCfg.strapLengthFt === 'number' && Number.isFinite(rawCfg.strapLengthFt)
            ? rawCfg.strapLengthFt
            : defaults.strappedConfig.strapLengthFt,
        groupSpacingFt:
          typeof rawCfg.groupSpacingFt === 'number' && Number.isFinite(rawCfg.groupSpacingFt)
            ? rawCfg.groupSpacingFt
            : defaults.strappedConfig.groupSpacingFt,
        arrayBearingDeg:
          typeof rawCfg.arrayBearingDeg === 'number' && Number.isFinite(rawCfg.arrayBearingDeg)
            ? rawCfg.arrayBearingDeg
            : defaults.strappedConfig.arrayBearingDeg,
        tight3In:
          typeof rawCfg.tight3In === 'boolean'
            ? rawCfg.tight3In
            : defaults.strappedConfig.tight3In,
        customGapIn:
          typeof rawCfg.customGapIn === 'number' && Number.isFinite(rawCfg.customGapIn)
            ? rawCfg.customGapIn
            : undefined,
        shellCounts,
      };
    })(),
    arrayConfig:
      obj.arrayConfig && typeof obj.arrayConfig === 'object'
        ? { ...defaults.arrayConfig, ...(obj.arrayConfig as Partial<RackArrayConfig>) }
        : defaults.arrayConfig,
    markers: Array.isArray(obj.markers) ? (obj.markers as SiteMarker[]) : [],
    measurements: Array.isArray(obj.measurements)
      ? (obj.measurements as MeasurementSegment[])
      : [],
  };

  return { ok: true, plan };
}

export function loadPlanFromStorage(): SitePlanState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultPlanState();
    const res = parsePlanJson(raw);
    return res.ok ? res.plan : createDefaultPlanState();
  } catch {
    return createDefaultPlanState();
  }
}

export function savePlanToStorage(state: SitePlanState): void {
  try {
    localStorage.setItem(STORAGE_KEY, serializePlan(state));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}
