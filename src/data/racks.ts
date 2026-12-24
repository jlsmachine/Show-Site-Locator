import { Jurisdiction, ShellSize, parallelRackMinSpacingIn } from './regulations';

export type RackKind = 'rack-5' | 'drum' | 'custom';

export const DEFAULT_STRAP_LENGTH_FT = 12;
/** Nominal 1x4 wood strapping actual width in inches. */
export const STRAP_WIDTH_IN = 3.5;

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
  /** Optional parent RackGroup id when this rack is strapped inside a 12 ft group. */
  groupId?: string;
}

export interface RackGroup {
  id: string;
  label: string;
  caliber: ShellSize;
  rackCount: number;
  shotsPerRack: number;
  /** Individual 5-shot rack length along local X axis (in.). */
  lengthIn: number;
  /** Individual 5-shot rack width along local Y / strapping axis (in.). */
  widthIn: number;
  /** Parallel gap between adjacent racks along the strap (in.). */
  gapIn: number;
  /** Wood strapping board length (ft), default 12 ft. */
  strapLengthFt: number;
  /** Group center offset East from show center (ft). */
  offsetEastFt: number;
  /** Group center offset North from show center (ft). */
  offsetNorthFt: number;
  /** CW rotation in degrees (0 = strapping runs N-S, rack tubes run E-W). */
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
    nfpaNote:
      'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  8: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote:
      'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  10: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote:
      'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
  },
  12: {
    kind: 'drum',
    shots: 1,
    lengthIn: 24,
    widthIn: 24,
    nfpaNote:
      'NFPA 1123 Sec. 4.6.2 prohibits racks for chain-fused mortars over 6 in. Defaulting to 24 in. sand drum.',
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

/**
 * Default parallel gap between racks on wood strapping (in.).
 * Uses max(4", 2 * caliber) so MA 527 CMR 1.00 2x mortar ID rule passes by default.
 */
export function defaultParallelGapIn(caliber: ShellSize): number {
  return Math.max(4, Math.ceil(caliber * 2));
}

/** Maximum number of side-by-side racks that fit cleanly on a wood strap of strapLengthFt. */
export function maxRacksOnStrap(
  widthIn: number,
  gapIn: number,
  strapLengthFt = DEFAULT_STRAP_LENGTH_FT
): number {
  const strapIn = Math.max(12, strapLengthFt * 12);
  const w = Math.max(1, widthIn);
  const g = Math.max(0, gapIn);
  return Math.max(1, Math.floor((strapIn + g) / (w + g)));
}

/** Total span used along the strapping board in inches for rackCount parallel racks. */
export function groupUsedSpanIn(rackCount: number, widthIn: number, gapIn: number): number {
  if (rackCount <= 0) return 0;
  return rackCount * widthIn + (rackCount - 1) * gapIn;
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
    3: 11,
    4: 9,
  },
  maxPerRow: 5,
  rowSpacingFt: 3,
  colGapFt: 1.5,
  arrayBearingDeg: 0,
  tight3In: false,
};

export interface StrappedLayoutConfig {
  /** Total shells per caliber; auto-converted to 5-shot racks (or 1-shot drums > 6"). */
  shellCounts: Partial<Record<ShellSize, number>>;
  strapLengthFt: number;
  groupSpacingFt: number;
  arrayBearingDeg: number;
  tight3In: boolean;
  /** Optional uniform parallel gap override (in.). When undefined, uses defaultParallelGapIn(caliber). */
  customGapIn?: number;
}

export const DEFAULT_STRAPPED_CONFIG: StrappedLayoutConfig = {
  shellCounts: {
    3: 55, // 11 racks -> 1 full 12 ft group
    4: 45, // 9 racks -> 1 full 12 ft group
  },
  strapLengthFt: DEFAULT_STRAP_LENGTH_FT,
  groupSpacingFt: 5,
  arrayBearingDeg: 0,
  tight3In: false,
};

export interface ShellRackRequirement {
  shells: number;
  racks: number;
  capacity: number;
  spareTubes: number;
  shotsPerRack: number;
}

/** Converts a total shell count for a given caliber into required 5-shot racks (or 1-shot drums > 6 in.). */
export function racksNeededForShells(
  caliber: ShellSize,
  shellCount: number
): ShellRackRequirement {
  const shells = Math.max(0, Math.round(Number.isFinite(shellCount) ? shellCount : 0));
  const shotsPerRack = caliber > 6 ? 1 : 5;
  const racks = shells > 0 ? Math.ceil(shells / shotsPerRack) : 0;
  const capacity = racks * shotsPerRack;
  return {
    shells,
    racks,
    capacity,
    spareTubes: Math.max(0, capacity - shells),
    shotsPerRack,
  };
}

/** Finds a clean East offset to the right of all existing groups so newly added groups don't overlap. */
export function nextNonOverlappingGroupOffset(
  existingGroups: RackGroup[],
  newGroupLengthIn: number,
  aisleFt = 5
): { offsetEastFt: number; offsetNorthFt: number } {
  if (existingGroups.length === 0) {
    return { offsetEastFt: 0, offsetNorthFt: 0 };
  }
  let maxRightFt = -Infinity;
  for (const g of existingGroups) {
    const halfLenFt = g.lengthIn / 24;
    const halfStrapFt = g.strapLengthFt / 2;
    const rad = (g.bearingDeg * Math.PI) / 180;
    // Projected horizontal half-extent of rotated group box
    const halfProjEastFt =
      Math.abs(halfLenFt * Math.cos(rad)) + Math.abs(halfStrapFt * Math.sin(rad));
    const rightEdge = g.offsetEastFt + halfProjEastFt;
    if (rightEdge > maxRightFt) maxRightFt = rightEdge;
  }
  return {
    offsetEastFt: Number((maxRightFt + aisleFt + newGroupLengthIn / 24).toFixed(2)),
    offsetNorthFt: 0,
  };
}

export function createRackId(): string {
  return `rack-${Math.random().toString(36).slice(2, 9)}`;
}

export function createGroupId(): string {
  return `group-${Math.random().toString(36).slice(2, 9)}`;
}

export function createStrappedGroup(
  caliber: ShellSize,
  opts?: Partial<RackGroup> & { tight3In?: boolean }
): RackGroup {
  const preset = getRackPreset(caliber, opts?.tight3In ?? false);
  const strapLengthFt = opts?.strapLengthFt ?? DEFAULT_STRAP_LENGTH_FT;
  const gapIn = opts?.gapIn ?? defaultParallelGapIn(caliber);
  const widthIn = opts?.widthIn ?? preset.widthIn;
  const lengthIn = opts?.lengthIn ?? preset.lengthIn;
  const rackCount = opts?.rackCount ?? maxRacksOnStrap(widthIn, gapIn, strapLengthFt);

  return {
    id: opts?.id ?? createGroupId(),
    label: opts?.label ?? `${caliber}" Group`,
    caliber,
    rackCount: Math.max(1, Math.round(rackCount)),
    shotsPerRack: opts?.shotsPerRack ?? preset.shots,
    lengthIn,
    widthIn,
    gapIn,
    strapLengthFt,
    offsetEastFt: opts?.offsetEastFt ?? 0,
    offsetNorthFt: opts?.offsetNorthFt ?? 0,
    bearingDeg: ((opts?.bearingDeg ?? 0) % 360 + 360) % 360,
  };
}

/**
 * Expands a side-by-side strapped RackGroup into its individual MortarRack footprints.
 * At bearingDeg = 0, strapping boards run North-South (local Y) and each 5-shot rack's
 * long axis runs East-West (local X).
 */
export function expandGroupToRacks(group: RackGroup): MortarRack[] {
  const count = Math.max(1, Math.round(group.rackCount));
  const usedSpanFt = groupUsedSpanIn(count, group.widthIn, group.gapIn) / 12;
  const pitchFt = (group.widthIn + group.gapIn) / 12;
  const rad = (group.bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const racks: MortarRack[] = [];
  for (let i = 0; i < count; i++) {
    // Local Y runs from top (+usedSpanFt/2) downward so racks are ordered neatly
    const localNorthFt = usedSpanFt / 2 - group.widthIn / 24 - i * pitchFt;
    const localEastFt = 0;
    const offsetEastFt = group.offsetEastFt + localEastFt * cos + localNorthFt * sin;
    const offsetNorthFt = group.offsetNorthFt - localEastFt * sin + localNorthFt * cos;

    racks.push({
      id: `${group.id}-r${i + 1}`,
      label: `${group.label} #${i + 1}`,
      caliber: group.caliber,
      shots: group.shotsPerRack,
      kind: 'rack-5',
      lengthIn: group.lengthIn,
      widthIn: group.widthIn,
      offsetEastFt: Number(offsetEastFt.toFixed(3)),
      offsetNorthFt: Number(offsetNorthFt.toFixed(3)),
      bearingDeg: ((group.bearingDeg % 360) + 360) % 360,
      groupId: group.id,
    });
  }
  return racks;
}

/**
 * Packs requested shell counts into 5-shot racks arranged in side-by-side 12 ft wood-strapped groups
 * (full straps first, remainder on the last strap for <= 6 in. shells; standalone 24 in. sand drums for > 6 in.).
 */
export function generateStrappedLayout(config: StrappedLayoutConfig): {
  rackGroups: RackGroup[];
  racks: MortarRack[];
} {
  const strapLengthFt = Math.max(2, config.strapLengthFt || DEFAULT_STRAP_LENGTH_FT);
  const groupSpacingFt = Math.max(1, config.groupSpacingFt || 5);
  const calibers = (Object.keys(config.shellCounts) as string[])
    .map(Number)
    .filter((c): c is ShellSize => (config.shellCounts[c as ShellSize] ?? 0) > 0)
    .sort((a, b) => a - b);

  const rackGroups: RackGroup[] = [];
  const drumItems: Array<{ caliber: ShellSize; preset: RackPreset; label: string }> = [];

  for (const caliber of calibers) {
    const req = racksNeededForShells(caliber, config.shellCounts[caliber] ?? 0);
    const requested = req.racks;
    if (requested <= 0) continue;
    const preset = getRackPreset(caliber, config.tight3In);

    if (preset.kind === 'drum' || caliber > 6) {
      for (let i = 0; i < requested; i++) {
        drumItems.push({ caliber, preset, label: `${caliber}"D-${i + 1}` });
      }
      continue;
    }

    const gapIn =
      config.customGapIn !== undefined
        ? Math.max(0, config.customGapIn)
        : defaultParallelGapIn(caliber);
    const perStrap = maxRacksOnStrap(preset.widthIn, gapIn, strapLengthFt);

    let remaining = requested;
    let groupNum = 1;
    while (remaining > 0) {
      const rackCount = Math.min(perStrap, remaining);
      rackGroups.push(
        createStrappedGroup(caliber, {
          label: `${caliber}" G${groupNum}`,
          rackCount,
          shotsPerRack: preset.shots,
          lengthIn: preset.lengthIn,
          widthIn: preset.widthIn,
          gapIn,
          strapLengthFt,
          bearingDeg: config.arrayBearingDeg,
        })
      );
      remaining -= rackCount;
      groupNum++;
    }
  }

  const rad = (config.arrayBearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotate = (lx: number, ly: number): [number, number] => [
    Number((lx * cos + ly * sin).toFixed(3)),
    Number((-lx * sin + ly * cos).toFixed(3)),
  ];

  // Arrange strapped groups side-by-side in rows (max 4 groups per row for readability)
  const maxGroupsPerRow = 4;
  const rows: RackGroup[][] = [];
  for (let i = 0; i < rackGroups.length; i += maxGroupsPerRow) {
    rows.push(rackGroups.slice(i, i + maxGroupsPerRow));
  }

  const racks: MortarRack[] = [];
  const rowDepthsFt = rows.map((row) =>
    Math.max(
      ...row.map((g) => Math.max(g.strapLengthFt, groupUsedSpanIn(g.rackCount, g.widthIn, g.gapIn) / 12))
    )
  );
  const hasDrums = drumItems.length > 0;
  const drumRowDepthFt = hasDrums ? 2 : 0;
  const totalDepthFt =
    rowDepthsFt.reduce((sum, d) => sum + d, 0) +
    Math.max(0, rows.length - 1) * groupSpacingFt +
    (hasDrums && rows.length > 0 ? groupSpacingFt + drumRowDepthFt : drumRowDepthFt);

  let cursorNorthFt = totalDepthFt / 2;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const rowDepth = rowDepthsFt[r];
    const localNorth = cursorNorthFt - rowDepth / 2;
    cursorNorthFt -= rowDepth + groupSpacingFt;

    const widthsFt = row.map((g) => g.lengthIn / 12);
    const totalRowW =
      widthsFt.reduce((sum, w) => sum + w, 0) +
      Math.max(0, row.length - 1) * groupSpacingFt;

    let cursorEastFt = -totalRowW / 2;
    for (let c = 0; c < row.length; c++) {
      const g = row[c];
      const wFt = widthsFt[c];
      const localEast = cursorEastFt + wFt / 2;
      cursorEastFt += wFt + groupSpacingFt;

      const [eastFt, northFt] = rotate(localEast, localNorth);
      g.offsetEastFt = eastFt;
      g.offsetNorthFt = northFt;
    }
  }

  // Place >6" drums cleanly behind the strapped groups
  if (drumItems.length > 0) {
    const localNorth = cursorNorthFt - drumRowDepthFt / 2;
    const drumPitchFt = 4;
    const totalW = Math.max(0, drumItems.length - 1) * drumPitchFt;
    for (let i = 0; i < drumItems.length; i++) {
      const item = drumItems[i];
      const localEast = -totalW / 2 + i * drumPitchFt;
      const [eastFt, northFt] = rotate(localEast, localNorth);
      racks.push({
        id: createRackId(),
        label: item.label,
        caliber: item.caliber,
        shots: item.preset.shots,
        kind: item.preset.kind,
        lengthIn: item.preset.lengthIn,
        widthIn: item.preset.widthIn,
        offsetEastFt: eastFt,
        offsetNorthFt: northFt,
        bearingDeg: ((config.arrayBearingDeg % 360) + 360) % 360,
      });
    }
  }

  return { rackGroups, racks };
}

/**
 * Generates rows of ungrouped racks grouped by caliber (smallest at front/+North, largest at rear/-North),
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
  const halfL = rack.lengthIn / 24;
  const halfW = rack.widthIn / 24;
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
  jurisdiction: Jurisdiction,
  groups: RackGroup[] = []
): RackSpacingIssue[] {
  const issues: RackSpacingIssue[] = [];

  // Check each strapped group's own length and MA parallel spacing rule once per group
  for (const g of groups) {
    const usedIn = groupUsedSpanIn(g.rackCount, g.widthIn, g.gapIn);
    const strapIn = g.strapLengthFt * 12;
    if (usedIn > strapIn + 0.01) {
      issues.push({
        rackAId: g.id,
        rackBId: g.id,
        rackALabel: g.label,
        rackBLabel: g.label,
        gapFt: (strapIn - usedIn) / 12,
        requiredGapFt: 0,
        severity: 'warning',
        message: `${g.label}: ${g.rackCount} racks require ${(usedIn / 12).toFixed(1)} ft (exceeds ${g.strapLengthFt} ft strapping).`,
      });
    }
    const maMinIn = parallelRackMinSpacingIn(g.caliber);
    if (jurisdiction === 'MA' && g.rackCount > 1 && g.gapIn < maMinIn - 0.01) {
      issues.push({
        rackAId: g.id,
        rackBId: g.id,
        rackALabel: g.label,
        rackBLabel: g.label,
        gapFt: g.gapIn / 12,
        requiredGapFt: maMinIn / 12,
        severity: 'warning',
        message: `${g.label}: ${g.gapIn} in. rack gap (MA requires ${maMinIn} in. for parallel rows).`,
      });
    }
  }

  // Pairwise overlap + inter-group spacing checks
  const allRacks = [...groups.flatMap(expandGroupToRacks), ...racks];
  for (let i = 0; i < allRacks.length; i++) {
    for (let j = i + 1; j < allRacks.length; j++) {
      const a = allRacks[i];
      const b = allRacks[j];
      const sameGroup = Boolean(a.groupId && a.groupId === b.groupId);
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
      } else if (!sameGroup && jurisdiction === 'MA' && gapFt < maRequiredFt - 0.02) {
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

export function getRackStats(
  racks: MortarRack[],
  groups: RackGroup[] = []
): {
  totalGroups: number;
  totalRacks: number;
  totalShots: number;
  largestCaliber: ShellSize | null;
  maxOffsetFt: number;
} {
  const effective = [...groups.flatMap(expandGroupToRacks), ...racks];
  if (effective.length === 0 && groups.length === 0) {
    return {
      totalGroups: 0,
      totalRacks: 0,
      totalShots: 0,
      largestCaliber: null,
      maxOffsetFt: 0,
    };
  }

  let totalShots = 0;
  let largestCaliber: ShellSize = effective[0].caliber;
  let maxOffsetFt = 0;

  for (const r of effective) {
    totalShots += r.shots;
    if (r.caliber > largestCaliber) largestCaliber = r.caliber;
    const dist = Math.hypot(r.offsetEastFt, r.offsetNorthFt);
    const halfDiagFt = Math.hypot(r.lengthIn / 24, r.widthIn / 24);
    if (dist + halfDiagFt > maxOffsetFt) {
      maxOffsetFt = dist + halfDiagFt;
    }
  }

  // Also include full strap extents so zoomToRacks frames the entire 12 ft wood board
  for (const g of groups) {
    const dist = Math.hypot(g.offsetEastFt, g.offsetNorthFt);
    const halfDiagFt = Math.hypot(g.lengthIn / 24, g.strapLengthFt / 2);
    if (dist + halfDiagFt > maxOffsetFt) {
      maxOffsetFt = dist + halfDiagFt;
    }
  }

  return {
    totalGroups: groups.length,
    totalRacks: effective.length,
    totalShots,
    largestCaliber,
    maxOffsetFt: Number(maxOffsetFt.toFixed(1)),
  };
}
