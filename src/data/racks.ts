import { Jurisdiction, ShellSize, parallelRackMinSpacingIn } from './regulations';

export type RackKind = 'rack-5' | 'drum' | 'custom';

export interface MortarRack {
  id: string;
  label: string;
  caliber: ShellSize;
  shots: number;
  kind: RackKind;
  lengthIn: number;
  widthIn: number;
  /** Offset East from show center in feet. */
  offsetEastFt: number;
  /** Offset North from show center in feet. */
  offsetNorthFt: number;
  /**
   * Compass bearing of the rack's long axis normal (facing direction) in degrees CW from North.
   * 0 = rack long axis runs East-West (faces North).
   * 90 = rack long axis runs North-South (faces East).
   */
  bearingDeg: number;
}

export interface RackPreset {
  kind: RackKind;
  shots: number;
  lengthIn: number;
  widthIn: number;
  nfpaNote?: string;
}

export const RACK_PRESETS: Record<ShellSize, RackPreset> = {
  1.5: { kind: 'rack-5', shots: 5, lengthIn: 20, widthIn: 5.5 },
  2: { kind: 'rack-5', shots: 5, lengthIn: 22, widthIn: 6 },
  2.5: { kind: 'rack-5', shots: 5, lengthIn: 24, widthIn: 6 },
  3: { kind: 'rack-5', shots: 5, lengthIn: 28, widthIn: 7 },
  4: { kind: 'rack-5', shots: 5, lengthIn: 34, widthIn: 8 },
  5: { kind: 'rack-5', shots: 5, lengthIn: 38, widthIn: 8.5 },
  6: { kind: 'rack-5', shots: 5, lengthIn: 44, widthIn: 9.5 },
  7: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote: 'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  8: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote: 'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  10: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote: 'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  12: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote: 'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
};

export const TIGHT_3IN_PRESET: RackPreset = {
  kind: 'rack-5',
  shots: 5,
  lengthIn: 22,
  widthIn: 6,
};

export function getRackPreset(caliber: ShellSize, tight3In = false): RackPreset {
  if (caliber === 3 && tight3In) {
    return TIGHT_3IN_PRESET;
  }
  return RACK_PRESETS[caliber];
}

export const CALIBER_COLORS: Record<ShellSize, { fill: string; stroke: string }> = {
  1.5: { fill: '#94A3B8', stroke: '#E2E8F0' },
  2: { fill: '#38BDF8', stroke: '#BAE6FD' },
  2.5: { fill: '#22D3EE', stroke: '#A5F3FC' },
  3: { fill: '#34D399', stroke: '#A7F3D0' },
  4: { fill: '#FBBF24', stroke: '#FDE68A' },
  5: { fill: '#FB923C', stroke: '#FED7AA' },
  6: { fill: '#F87171', stroke: '#FECACA' },
  7: { fill: '#E879F9', stroke: '#F5D0FE' },
  8: { fill: '#C084FC', stroke: '#E9D5FF' },
  10: { fill: '#818CF8', stroke: '#C7D2FE' },
  12: { fill: '#F43F5E', stroke: '#FECDD3' },
};

export interface RackArrayConfig {
  counts: Partial<Record<ShellSize, number>>;
  maxPerRow: number;
  rowSpacingFt: number;
  colGapFt: number;
  arrayBearingDeg: number;
  tight3In: boolean;
}

export const DEFAULT_ARRAY_CONFIG: RackArrayConfig = {
  counts: {
    3: 4,
    4: 3,
  },
  maxPerRow: 5,
  rowSpacingFt: 3,
  colGapFt: 1.5,
  arrayBearingDeg: 0,
  tight3In: false,
};

export function createRackId(): string {
  return `rack-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Generates rows of racks grouped by caliber (smallest at front/+North, largest at rear/-North),
 * centered symmetrically on (0, 0), and rotated by config.arrayBearingDeg.
 */
export function generateRackArray(config: RackArrayConfig): MortarRack[] {
  const calibers = (Object.keys(config.counts) as string[])
    .map(Number)
    .filter((c): c is ShellSize => (config.counts[c as ShellSize] ?? 0) > 0)
    .sort((a, b) => a - b);

  const maxPerRow = Math.max(1, Math.min(20, Math.round(config.maxPerRow)));
  const rowSpacingFt = Math.max(0.5, config.rowSpacingFt);
  const colGapFt = Math.max(0.25, config.colGapFt);

  interface RowItem {
    caliber: ShellSize;
    preset: RackPreset;
    label: string;
  }

  const rows: RowItem[][] = [];
  for (const caliber of calibers) {
    const count = Math.max(0, Math.round(config.counts[caliber] ?? 0));
    const preset = getRackPreset(caliber, config.tight3In);
    let itemNum = 1;
    for (let i = 0; i < count; i += maxPerRow) {
      const rowSlice: RowItem[] = [];
      const rowCount = Math.min(maxPerRow, count - i);
      for (let j = 0; j < rowCount; j++) {
        const prefix = preset.kind === 'drum' ? `${caliber}"D` : `${caliber}"`;
        rowSlice.push({
          caliber,
          preset,
          label: `${prefix}-${itemNum}`,
        });
        itemNum++;
      }
      rows.push(rowSlice);
    }
  }

  if (rows.length === 0) {
    return [];
  }

  // Compute row depths in feet (widthIn / 12)
  const rowDepthsFt = rows.map(
    (row) => Math.max(...row.map((item) => item.preset.widthIn)) / 12
  );
  const totalDepthFt =
    rowDepthsFt.reduce((sum, d) => sum + d, 0) +
    Math.max(0, rows.length - 1) * rowSpacingFt;

  const rad = (config.arrayBearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const racks: MortarRack[] = [];
  let cursorNorthFt = totalDepthFt / 2;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const rowDepth = rowDepthsFt[r];
    const localNorthFt = cursorNorthFt - rowDepth / 2;
    cursorNorthFt -= rowDepth + rowSpacingFt;

    const itemLengthsFt = row.map((item) => item.preset.lengthIn / 12);
    const totalRowLenFt =
      itemLengthsFt.reduce((sum, l) => sum + l, 0) +
      Math.max(0, row.length - 1) * colGapFt;

    let cursorEastFt = -totalRowLenFt / 2;
    for (let c = 0; c < row.length; c++) {
      const item = row[c];
      const lenFt = itemLengthsFt[c];
      const localEastFt = cursorEastFt + lenFt / 2;
      cursorEastFt += lenFt + colGapFt;

      // Rotate clockwise around origin by arrayBearingDeg
      const offsetEastFt = localEastFt * cos + localNorthFt * sin;
      const offsetNorthFt = -localEastFt * sin + localNorthFt * cos;

      racks.push({
        id: createRackId(),
        label: item.label,
        caliber: item.caliber,
        shots: item.preset.shots,
        kind: item.preset.kind,
        lengthIn: item.preset.lengthIn,
        widthIn: item.preset.widthIn,
        offsetEastFt: Number(offsetEastFt.toFixed(3)),
        offsetNorthFt: Number(offsetNorthFt.toFixed(3)),
        bearingDeg: ((config.arrayBearingDeg % 360) + 360) % 360,
      });
    }
  }

  return racks;
}

export interface RackSpacingIssue {
  rackAId: string;
  rackBId: string;
  rackALabel: string;
  rackBLabel: string;
  gapFt: number;
  requiredGapFt: number;
  severity: 'overlap' | 'warning';
  message: string;
}

function getRackCornersLocalFt(rack: MortarRack): [number, number][] {
  const halfL = rack.lengthIn / 24; // half length in ft
  const halfW = rack.widthIn / 24; // half width in ft
  const rad = (rack.bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const local: [number, number][] = [
    [-halfL, -halfW],
    [halfL, -halfW],
    [halfL, halfW],
    [-halfL, halfW],
  ];

  return local.map(([x, y]) => [
    rack.offsetEastFt + x * cos + y * sin,
    rack.offsetNorthFt - x * sin + y * cos,
  ]);
}

function getAxes(corners: [number, number][]): [number, number][] {
  const axes: [number, number][] = [];
  for (let i = 0; i < 2; i++) {
    const p1 = corners[i];
    const p2 = corners[i + 1];
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy) || 1;
    axes.push([dx / len, dy / len]);
  }
  return axes;
}

function project(corners: [number, number][], axis: [number, number]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of corners) {
    const d = x * axis[0] + y * axis[1];
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

/** Minimum signed gap between two oriented rectangles in local feet (negative = overlap). */
function obbGapFt(a: MortarRack, b: MortarRack): number {
  const cornersA = getRackCornersLocalFt(a);
  const cornersB = getRackCornersLocalFt(b);
  const axes = [...getAxes(cornersA), ...getAxes(cornersB)];

  let maxSep = -Infinity;
  for (const axis of axes) {
    const [minA, maxA] = project(cornersA, axis);
    const [minB, maxB] = project(cornersB, axis);
    const sep = Math.max(minA - maxB, minB - maxA);
    if (sep > maxSep) maxSep = sep;
  }
  return maxSep;
}

export function validateRackSpacing(
  racks: MortarRack[],
  jurisdiction: Jurisdiction
): RackSpacingIssue[] {
  const issues: RackSpacingIssue[] = [];

  for (let i = 0; i < racks.length; i++) {
    for (let j = i + 1; j < racks.length; j++) {
      const a = racks[i];
      const b = racks[j];
      const gapFt = obbGapFt(a, b);
      const maxCaliber = Math.max(a.caliber, b.caliber);
      const maRequiredFt = parallelRackMinSpacingIn(maxCaliber) / 12;

      if (gapFt < -0.02) {
        issues.push({
          rackAId: a.id,
          rackBId: b.id,
          rackALabel: a.label,
          rackBLabel: b.label,
          gapFt,
          requiredGapFt: jurisdiction === 'MA' ? maRequiredFt : 0,
          severity: 'overlap',
          message: `${a.label} overlaps ${b.label} (${Math.abs(gapFt * 12).toFixed(1)} in.).`,
        });
      } else if (jurisdiction === 'MA' && gapFt < maRequiredFt - 0.02) {
        issues.push({
          rackAId: a.id,
          rackBId: b.id,
          rackALabel: a.label,
          rackBLabel: b.label,
          gapFt,
          requiredGapFt: maRequiredFt,
          severity: 'warning',
          message: `${a.label} & ${b.label}: ${(gapFt * 12).toFixed(0)} in. gap (MA requires ${parallelRackMinSpacingIn(maxCaliber)} in. for parallel rows).`,
        });
      }
    }
  }

  return issues;
}

export function getRackStats(racks: MortarRack[]): {
  totalRacks: number;
  totalShots: number;
  largestCaliber: ShellSize | null;
  maxOffsetFt: number;
} {
  if (racks.length === 0) {
    return { totalRacks: 0, totalShots: 0, largestCaliber: null, maxOffsetFt: 0 };
  }
  let totalShots = 0;
  let largestCaliber: ShellSize = racks[0].caliber;
  let maxOffsetFt = 0;

  for (const r of racks) {
    totalShots += r.shots;
    if (r.caliber > largestCaliber) largestCaliber = r.caliber;
    const dist = Math.hypot(r.offsetEastFt, r.offsetNorthFt);
    const halfDiagFt = Math.hypot(r.lengthIn / 24, r.widthIn / 24);
    if (dist + halfDiagFt > maxOffsetFt) {
      maxOffsetFt = dist + halfDiagFt;
    }
  }

  return {
    totalRacks: racks.length,
    totalShots,
    largestCaliber,
    maxOffsetFt: Number(maxOffsetFt.toFixed(1)),
  };
}
