import { useRef, useState } from 'react';
import {
  CircleDashed,
  Copy,
  Crosshair,
  Download,
  FileText,
  FolderOpen,
  Layers,
  Lock,
  MapPin,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  Unlock,
  Unlink,
} from 'lucide-react';
import {
  MARKER_META,
  type MarkerType,
  type SitePlanState,
  type VisibleRings,
} from '../data/planSchema';
import {
  CALIBER_COLORS,
  defaultParallelGapIn,
  getRackPreset,
  getRackStats,
  groupUsedSpanIn,
  maxRacksOnStrap,
  racksNeededForShells,
  validateRackSpacing,
  type MortarRack,
  type RackGroup,
  type RackKind,
  type StrappedLayoutConfig,
} from '../data/racks';
import {
  JURISDICTION_INFO,
  SHELL_SIZES,
  formatShellSize,
  getSafetyDistances,
  parallelRackMinSpacingIn,
  type Jurisdiction,
  type ShellSize,
} from '../data/regulations';
import {
  bearingDegrees,
  distanceFeet,
  evaluateMarkerCompliance,
  getMarkerOutlineRadiusFt,
} from '../geo/geometry';
import type { InteractionMode } from './TopBar';

export type SidebarTab = 'site' | 'racks' | 'markers' | 'export';

interface SidebarProps {
  plan: SitePlanState;
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  open: boolean;
  mode: InteractionMode;
  onModeChange: (mode: InteractionMode) => void;
  selectedGroupId: string | null;
  selectedRackId: string | null;
  onSelectGroup: (id: string | null) => void;
  onSelectRack: (id: string | null) => void;
  onUpdatePlan: (updater: (prev: SitePlanState) => SitePlanState) => void;
  onGenerateStrappedLayout: (config: StrappedLayoutConfig) => void;
  onAddGroupNearCenter: (caliber: ShellSize) => void;
  onUpdateGroup: (id: string, patch: Partial<RackGroup>) => void;
  onDuplicateGroup: (id: string) => void;
  onUngroup: (id: string) => void;
  onDeleteGroup: (id: string) => void;
  onUpdateRack: (id: string, patch: Partial<MortarRack>) => void;
  onDuplicateRack: (id: string) => void;
  onDeleteRack: (id: string) => void;
  onAddMarkerAtOffset: (type: MarkerType) => void;
  onToggleMarkerOutline: (id: string) => void;
  onDeleteMarker: (id: string) => void;
  onRenameMarker: (id: string, label: string) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearMeasurements: () => void;
  onExportPng: () => Promise<void>;
  onExportPdf: () => Promise<void>;
  onSaveJson: () => void;
  onLoadJson: (file: File) => void;
  onResetPlan: () => void;
  exportMessage: string | null;
  exportBusy: boolean;
}

const ARRAY_CALIBER_CHOICES: ShellSize[] = [2.5, 3, 4, 5, 6, 8, 10, 12];
const STRAP_CALIBER_CHOICES: ShellSize[] = [1.5, 2, 2.5, 3, 4, 5, 6];

export function Sidebar({
  plan,
  tab,
  onTabChange,
  open,
  mode,
  onModeChange,
  selectedGroupId,
  selectedRackId,
  onSelectGroup,
  onSelectRack,
  onUpdatePlan,
  onGenerateStrappedLayout,
  onAddGroupNearCenter,
  onUpdateGroup,
  onDuplicateGroup,
  onUngroup,
  onDeleteGroup,
  onUpdateRack,
  onDuplicateRack,
  onDeleteRack,
  onAddMarkerAtOffset,
  onToggleMarkerOutline,
  onDeleteMarker,
  onRenameMarker,
  onDeleteMeasurement,
  onClearMeasurements,
  onExportPng,
  onExportPdf,
  onSaveJson,
  onLoadJson,
  onResetPlan,
  exportMessage,
  exportBusy,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [latText, setLatText] = useState(plan.center[1].toFixed(6));
  const [lngText, setLngText] = useState(plan.center[0].toFixed(6));
  const [dropGroupCaliber, setDropGroupCaliber] = useState<ShellSize>(4);

  const distances = getSafetyDistances(plan.jurisdiction, plan.maxShellSize);
  const info = JURISDICTION_INFO[plan.jurisdiction];
  const stats = getRackStats(plan.racks, plan.rackGroups);
  const spacingIssues = validateRackSpacing(plan.racks, plan.jurisdiction, plan.rackGroups);

  const selectedGroup = plan.rackGroups.find((g) => g.id === selectedGroupId) ?? null;
  const selectedRack = plan.racks.find((r) => r.id === selectedRackId) ?? null;

  const setRing = (key: keyof VisibleRings, val: boolean) => {
    onUpdatePlan((prev) => ({
      ...prev,
      visibleRings: { ...prev.visibleRings, [key]: val },
    }));
  };

  const setJurisdiction = (j: Jurisdiction) => {
    onUpdatePlan((prev) => ({ ...prev, jurisdiction: j }));
  };

  const applyManualCoords = () => {
    const lat = parseFloat(latText);
    const lng = parseFloat(lngText);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return;
    }
    onUpdatePlan((prev) => ({ ...prev, center: [lng, lat] }));
  };

  const setShellCount = (caliber: ShellSize, rawValue: number) => {
    const nextCounts = { ...plan.strappedConfig.shellCounts };
    const nextVal = Math.max(0, Math.min(2000, Math.round(rawValue || 0)));
    if (nextVal === 0) {
      delete nextCounts[caliber];
    } else {
      nextCounts[caliber] = nextVal;
    }
    onUpdatePlan((prev) => ({
      ...prev,
      strappedConfig: { ...prev.strappedConfig, shellCounts: nextCounts },
    }));
  };

  const adjustShellCount = (caliber: ShellSize, delta: number) => {
    setShellCount(caliber, (plan.strappedConfig.shellCounts[caliber] ?? 0) + delta);
  };

  const shellPlanSummary = ARRAY_CALIBER_CHOICES.reduce(
    (acc, cal) => {
      const shells = plan.strappedConfig.shellCounts[cal] ?? 0;
      if (shells <= 0) return acc;
      const req = racksNeededForShells(cal, shells);
      acc.shells += req.shells;
      acc.racks += req.racks;
      if (cal <= 6) {
        const preset = getRackPreset(cal, plan.strappedConfig.tight3In);
        const gapIn =
          plan.strappedConfig.customGapIn !== undefined
            ? plan.strappedConfig.customGapIn
            : defaultParallelGapIn(cal);
        const perStrap = maxRacksOnStrap(
          preset.widthIn,
          gapIn,
          plan.strappedConfig.strapLengthFt
        );
        acc.groups += Math.ceil(req.racks / perStrap);
      } else {
        acc.drums += req.racks;
      }
      return acc;
    },
    { shells: 0, racks: 0, groups: 0, drums: 0 }
  );

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Show planning controls">
      <nav className="sidebar-tabs" role="tablist">
        {(
          [
            { id: 'site', label: 'Site', icon: Layers },
            { id: 'racks', label: 'Racks', icon: Plus },
            { id: 'markers', label: 'Markers', icon: MapPin },
            { id: 'export', label: 'Export', icon: Download },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`sidebar-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => onTabChange(item.id)}
            >
              <Icon size={14} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-scroll">
        {/* ================= SITE TAB ================= */}
        {tab === 'site' && (
          <>
            <section className="sidebar-section">
              <h2 className="section-heading">Jurisdiction</h2>
              <div className="segmented" role="radiogroup" aria-label="State regulations">
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan.jurisdiction === 'MA'}
                  className={`segmented-option ${plan.jurisdiction === 'MA' ? 'active' : ''}`}
                  onClick={() => setJurisdiction('MA')}
                >
                  Massachusetts
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan.jurisdiction === 'NH'}
                  className={`segmented-option ${plan.jurisdiction === 'NH' ? 'active' : ''}`}
                  onClick={() => setJurisdiction('NH')}
                >
                  New Hampshire
                </button>
              </div>
              <p className="section-note">
                <strong>{info.shortCode}</strong> ({info.nfpaEdition}). {info.summary}
              </p>
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">Maximum shell size</h2>
              <select
                className="select-field"
                value={plan.maxShellSize}
                onChange={(e) =>
                  onUpdatePlan((prev) => ({
                    ...prev,
                    autoSyncShellSize: false,
                    maxShellSize: Number(e.target.value) as ShellSize,
                  }))
                }
                aria-label="Maximum shell diameter"
              >
                {SHELL_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {formatShellSize(s)} aerial shell
                  </option>
                ))}
              </select>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={plan.autoSyncShellSize}
                  onChange={(e) =>
                    onUpdatePlan((prev) => {
                      const auto = e.target.checked;
                      const largest = getRackStats(prev.racks, prev.rackGroups).largestCaliber;
                      return {
                        ...prev,
                        autoSyncShellSize: auto,
                        maxShellSize: auto && largest ? largest : prev.maxShellSize,
                      };
                    })
                  }
                />
                <span>Per-caliber zones &amp; auto-match largest rack</span>
              </label>

              <p className="section-note">
                {plan.autoSyncShellSize
                  ? 'Zones wrap every placed rack using its own shell size (NFPA 1123).'
                  : `Zones wrap every placed rack using manual ${formatShellSize(
                      plan.maxShellSize
                    )} override.`}
              </p>

              <table className="distance-table" aria-label="Safety separation distances">
                <thead>
                  <tr>
                    <th>Show</th>
                    <th>Zone</th>
                    <th style={{ textAlign: 'right' }}>Radius</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        checked={plan.visibleRings.spectatorVertical}
                        onChange={(e) => setRing('spectatorVertical', e.target.checked)}
                        aria-label="Toggle spectator ring"
                      />
                    </td>
                    <td>
                      <span className="swatch" style={{ background: '#F59E0B' }} />
                      Spectators (vertical)
                    </td>
                    <td className="num">{distances.spectatorVerticalFt} ft</td>
                  </tr>
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        checked={plan.visibleRings.specialHazards}
                        onChange={(e) => setRing('specialHazards', e.target.checked)}
                        aria-label="Toggle special hazards ring"
                      />
                    </td>
                    <td>
                      <span className="swatch" style={{ background: '#EF4444' }} />
                      Special hazards (2x)
                    </td>
                    <td className="num">{distances.specialHazardsFt} ft</td>
                  </tr>
                  {plan.jurisdiction === 'NH' && (
                    <>
                      <tr>
                        <td>
                          <input
                            type="checkbox"
                            checked={plan.visibleRings.healthCare}
                            onChange={(e) => setRing('healthCare', e.target.checked)}
                            aria-label="Toggle health care ring"
                          />
                        </td>
                        <td>
                          <span className="swatch" style={{ background: '#A78BFA' }} />
                          Health care / detention
                        </td>
                        <td className="num">{distances.healthCareDetentionFt} ft</td>
                      </tr>
                      <tr>
                        <td>
                          <input
                            type="checkbox"
                            checked={plan.visibleRings.nhTents}
                            onChange={(e) => setRing('nhTents', e.target.checked)}
                            aria-label="Toggle tents ring"
                          />
                        </td>
                        <td>
                          <span className="swatch" style={{ background: '#22D3EE' }} />
                          Tents / shelters
                        </td>
                        <td className="num">{distances.tentsFt} ft</td>
                      </tr>
                      <tr>
                        <td>
                          <input
                            type="checkbox"
                            checked={plan.visibleRings.nhBuildingsRoads}
                            onChange={(e) => setRing('nhBuildingsRoads', e.target.checked)}
                            aria-label="Toggle buildings and roads ring"
                          />
                        </td>
                        <td>
                          <span className="swatch" style={{ background: '#38BDF8' }} />
                          Buildings / highways
                        </td>
                        <td className="num">{distances.buildingsAndRoadsFt} ft</td>
                      </tr>
                    </>
                  )}
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        checked={plan.visibleRings.overheadCluster}
                        onChange={(e) => setRing('overheadCluster', e.target.checked)}
                        aria-label="Toggle overhead clearance ring"
                      />
                    </td>
                    <td>
                      <span className="swatch" style={{ background: '#FACC15' }} />
                      Overhead / trees buffer
                    </td>
                    <td className="num">{distances.overheadClearanceFt} ft</td>
                  </tr>
                </tbody>
              </table>
              <p className="section-note tabular">
                Secured diameter: {distances.securedDiameterFt} ft. Firing panel min:{' '}
                {distances.firingPanelMinFt} ft. Ready box: {distances.readyBoxMinFt} ft upwind.
              </p>
            </section>

            <section className="sidebar-section">
              <div className="field-row">
                <h2 className="section-heading">Show center</h2>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    onUpdatePlan((prev) => ({ ...prev, centerLocked: !prev.centerLocked }))
                  }
                >
                  {plan.centerLocked ? <Lock size={14} /> : <Unlock size={14} />}
                  <span>{plan.centerLocked ? 'Locked' : 'Unlocked'}</span>
                </button>
              </div>
              <div className="field-grid-2">
                <label className="field-label">
                  Latitude
                  <input
                    type="text"
                    className="input-field tabular"
                    value={latText}
                    onChange={(e) => setLatText(e.target.value)}
                    onBlur={applyManualCoords}
                    placeholder={plan.center[1].toFixed(6)}
                  />
                </label>
                <label className="field-label">
                  Longitude
                  <input
                    type="text"
                    className="input-field tabular"
                    value={lngText}
                    onChange={(e) => setLngText(e.target.value)}
                    onBlur={applyManualCoords}
                    placeholder={plan.center[0].toFixed(6)}
                  />
                </label>
              </div>
              <div className="field-grid-2">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setLatText(plan.center[1].toFixed(6));
                    setLngText(plan.center[0].toFixed(6));
                    applyManualCoords();
                  }}
                >
                  Apply coords
                </button>
                <button
                  type="button"
                  className={`btn-secondary ${mode.kind === 'set-center' ? 'active' : ''}`}
                  onClick={() =>
                    onModeChange(
                      mode.kind === 'set-center' ? { kind: 'pan' } : { kind: 'set-center' }
                    )
                  }
                >
                  <Crosshair size={14} />
                  <span>Pick on map</span>
                </button>
              </div>
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">Angled mortars (1/3 offset)</h2>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={plan.angledEnabled}
                  onChange={(e) =>
                    onUpdatePlan((prev) => ({ ...prev, angledEnabled: e.target.checked }))
                  }
                />
                <span>Show shifted fallout zone</span>
              </label>
              {plan.angledEnabled && (
                <>
                  <label className="field-label">
                    Aim direction bearing ({Math.round(plan.aimBearingDeg)} deg)
                    <input
                      type="range"
                      min={0}
                      max={359}
                      className="range-field"
                      value={plan.aimBearingDeg}
                      onChange={(e) =>
                        onUpdatePlan((prev) => ({
                          ...prev,
                          aimBearingDeg: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <div className="notice-box pass tabular">
                    Rear spectator clearance: <strong>{distances.angledSpectatorFt} ft</strong>.
                    Downrange fallout extends to{' '}
                    <strong>
                      {distances.spectatorVerticalFt +
                        Math.max(0, distances.spectatorVerticalFt - distances.angledSpectatorFt)}{' '}
                      ft
                    </strong>
                    .
                  </div>
                </>
              )}
              {distances.notes.map((n, i) => (
                <div key={i} className="notice-box warn">
                  {n}
                </div>
              ))}
            </section>
          </>
        )}

        {/* ================= RACKS TAB ================= */}
        {tab === 'racks' && (
          <>
            <section className="sidebar-section">
              <div className="stats-grid">
                <div className="stat-cell">
                  <div className="stat-label">Groups</div>
                  <div className="stat-value">{stats.totalGroups}</div>
                </div>
                <div className="stat-cell">
                  <div className="stat-label">Racks</div>
                  <div className="stat-value">{stats.totalRacks}</div>
                </div>
                <div className="stat-cell">
                  <div className="stat-label">Shots</div>
                  <div className="stat-value">{stats.totalShots}</div>
                </div>
              </div>

              {spacingIssues.length > 0 ? (
                <div
                  className={`notice-box ${
                    spacingIssues.some((i) => i.severity === 'overlap') ? 'fail' : 'warn'
                  }`}
                >
                  <strong>{spacingIssues.length} spacing alert(s):</strong>{' '}
                  {spacingIssues[0].message}
                </div>
              ) : (
                stats.totalRacks > 1 && (
                  <div className="notice-box pass">
                    All strapped groups and racks pass overlap, strap length, and{' '}
                    {plan.jurisdiction} parallel spacing checks.
                  </div>
                )
              )}
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">Show shell counts (auto-layout)</h2>
              <p className="section-note">
                Enter total shells per size. Packs full {plan.strappedConfig.strapLengthFt} ft
                straps first, remainder on the last strap (shells over 6" become standalone sand
                drums).
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ARRAY_CALIBER_CHOICES.map((cal) => {
                  const preset = getRackPreset(cal, plan.strappedConfig.tight3In);
                  const shells = plan.strappedConfig.shellCounts[cal] ?? 0;
                  const req = racksNeededForShells(cal, shells);
                  const gapIn =
                    plan.strappedConfig.customGapIn !== undefined
                      ? plan.strappedConfig.customGapIn
                      : defaultParallelGapIn(cal);
                  const perStrap = maxRacksOnStrap(
                    preset.widthIn,
                    gapIn,
                    plan.strappedConfig.strapLengthFt
                  );
                  const straps =
                    preset.kind === 'drum' || req.racks === 0
                      ? 0
                      : Math.ceil(req.racks / perStrap);
                  const step = preset.kind === 'drum' ? 1 : 5;

                  return (
                    <div key={cal} className="shell-row">
                      <div className="shell-row-top">
                        <div className="caliber-stepper-label">
                          <span
                            className="swatch"
                            style={{ background: CALIBER_COLORS[cal].fill }}
                          />
                          <span>
                            {formatShellSize(cal)}{' '}
                            <span style={{ color: 'var(--text-muted)' }}>
                              {preset.kind === 'drum' ? 'drum' : `(${perStrap}/strap)`}
                            </span>
                          </span>
                        </div>
                        <div className="stepper-controls">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => adjustShellCount(cal, -step)}
                            aria-label={`Decrease ${cal} inch shells`}
                          >
                            <Minus size={13} />
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={2000}
                            className="shell-count-input"
                            value={shells}
                            onChange={(e) => setShellCount(cal, Number(e.target.value))}
                            aria-label={`${cal} inch shell count`}
                          />
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => adjustShellCount(cal, step)}
                            aria-label={`Increase ${cal} inch shells`}
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                      </div>
                      {shells > 0 && (
                        <div className="shell-row-meta">
                          {preset.kind === 'drum'
                            ? `${req.racks} standalone sand drum${req.racks === 1 ? '' : 's'}`
                            : `${req.racks} rack${req.racks === 1 ? '' : 's'} · ${straps} strap${
                                straps === 1 ? '' : 's'
                              }${req.spareTubes > 0 ? ` · ${req.spareTubes} spare tube${req.spareTubes === 1 ? '' : 's'}` : ''}`}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="notice-box tabular">
                Layout total: <strong>{shellPlanSummary.shells}</strong> shells{' -> '}
                <strong>{shellPlanSummary.racks}</strong> racks (
                <strong>{shellPlanSummary.groups}</strong> strapped group
                {shellPlanSummary.groups === 1 ? '' : 's'}
                {shellPlanSummary.drums > 0
                  ? `, ${shellPlanSummary.drums} drum${shellPlanSummary.drums === 1 ? '' : 's'}`
                  : ''}
                )
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={plan.strappedConfig.tight3In}
                  onChange={(e) =>
                    onUpdatePlan((prev) => ({
                      ...prev,
                      strappedConfig: {
                        ...prev.strappedConfig,
                        tight3In: e.target.checked,
                      },
                    }))
                  }
                />
                <span>Use tight 3" racks (22"x6" instead of 28"x7")</span>
              </label>

              <div className="field-grid-2">
                <label className="field-label">
                  Strap length (ft)
                  <input
                    type="number"
                    min={4}
                    max={24}
                    step={1}
                    className="input-field tabular"
                    value={plan.strappedConfig.strapLengthFt}
                    onChange={(e) =>
                      onUpdatePlan((prev) => ({
                        ...prev,
                        strappedConfig: {
                          ...prev.strappedConfig,
                          strapLengthFt: Math.max(4, Math.min(24, Number(e.target.value) || 12)),
                        },
                      }))
                    }
                  />
                </label>
                <label className="field-label">
                  Group aisle gap (ft)
                  <input
                    type="number"
                    min={1}
                    max={40}
                    step={0.5}
                    className="input-field tabular"
                    value={plan.strappedConfig.groupSpacingFt}
                    onChange={(e) =>
                      onUpdatePlan((prev) => ({
                        ...prev,
                        strappedConfig: {
                          ...prev.strappedConfig,
                          groupSpacingFt: Math.max(1, Number(e.target.value) || 5),
                        },
                      }))
                    }
                  />
                </label>
              </div>

              <label className="field-label">
                Layout rotation ({Math.round(plan.strappedConfig.arrayBearingDeg)} deg)
                <input
                  type="range"
                  min={0}
                  max={359}
                  className="range-field"
                  value={plan.strappedConfig.arrayBearingDeg}
                  onChange={(e) =>
                    onUpdatePlan((prev) => ({
                      ...prev,
                      strappedConfig: {
                        ...prev.strappedConfig,
                        arrayBearingDeg: Number(e.target.value),
                      },
                    }))
                  }
                />
              </label>

              <button
                type="button"
                className="btn-primary"
                onClick={() => onGenerateStrappedLayout(plan.strappedConfig)}
              >
                Layout racks from shell counts
              </button>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '78px 1fr 72px',
                  gap: 8,
                  alignItems: 'end',
                }}
              >
                <label className="field-label">
                  Add caliber
                  <select
                    className="select-field"
                    value={dropGroupCaliber}
                    onChange={(e) => setDropGroupCaliber(Number(e.target.value) as ShellSize)}
                  >
                    {STRAP_CALIBER_CHOICES.map((s) => (
                      <option key={s} value={s}>
                        {formatShellSize(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => onAddGroupNearCenter(dropGroupCaliber)}
                >
                  <Plus size={14} />
                  <span>Add group</span>
                </button>
                <button
                  type="button"
                  className={`btn-secondary ${mode.kind === 'place-group' ? 'active' : ''}`}
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() =>
                    onModeChange(
                      mode.kind === 'place-group'
                        ? { kind: 'pan' }
                        : { kind: 'place-group', caliber: dropGroupCaliber }
                    )
                  }
                >
                  Drop
                </button>
              </div>
            </section>

            {/* Selected 12 ft Strapped Group Inspector */}
            {selectedGroup && (() => {
              const maxFit = maxRacksOnStrap(
                selectedGroup.widthIn,
                selectedGroup.gapIn,
                selectedGroup.strapLengthFt
              );
              const usedFt = (
                groupUsedSpanIn(
                  selectedGroup.rackCount,
                  selectedGroup.widthIn,
                  selectedGroup.gapIn
                ) / 12
              ).toFixed(1);
              const maMinGap = parallelRackMinSpacingIn(selectedGroup.caliber);
              return (
                <section className="sidebar-section">
                  <h2 className="section-heading">Selected group: {selectedGroup.label}</h2>
                  <p className="section-note tabular">
                    Using {usedFt} ft of {selectedGroup.strapLengthFt} ft strapping ({selectedGroup.rackCount} / max {maxFit} fit).
                  </p>
                  <div className="field-grid-2">
                    <label className="field-label">
                      Label
                      <input
                        type="text"
                        className="input-field"
                        value={selectedGroup.label}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, { label: e.target.value })
                        }
                      />
                    </label>
                    <label className="field-label">
                      Caliber
                      <select
                        className="select-field"
                        value={selectedGroup.caliber}
                        onChange={(e) => {
                          const cal = Number(e.target.value) as ShellSize;
                          const preset = getRackPreset(cal, plan.strappedConfig.tight3In);
                          const gapIn = defaultParallelGapIn(cal);
                          const rackCount = maxRacksOnStrap(
                            preset.widthIn,
                            gapIn,
                            selectedGroup.strapLengthFt
                          );
                          onUpdateGroup(selectedGroup.id, {
                            caliber: cal,
                            lengthIn: preset.lengthIn,
                            widthIn: preset.widthIn,
                            shotsPerRack: preset.shots,
                            gapIn,
                            rackCount,
                          });
                        }}
                      >
                        {STRAP_CALIBER_CHOICES.map((s) => (
                          <option key={s} value={s}>
                            {formatShellSize(s)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="field-grid-2" style={{ alignItems: 'end' }}>
                    <label className="field-label">
                      Racks on strap
                      <input
                        type="number"
                        min={1}
                        max={30}
                        className="input-field tabular"
                        value={selectedGroup.rackCount}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            rackCount: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                          })
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => onUpdateGroup(selectedGroup.id, { rackCount: maxFit })}
                    >
                      Auto-fill ({maxFit})
                    </button>
                  </div>

                  <div className="field-grid-2">
                    <label className="field-label">
                      Strap length (ft)
                      <input
                        type="number"
                        min={4}
                        max={24}
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.strapLengthFt}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            strapLengthFt: Math.max(4, Math.min(24, Number(e.target.value) || 12)),
                          })
                        }
                      />
                    </label>
                    <label className="field-label">
                      Rack gap (in.) · MA min {maMinGap}"
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.gapIn}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            gapIn: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="field-grid-2">
                    <label className="field-label">
                      Rack length (in.)
                      <input
                        type="number"
                        min={12}
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.lengthIn}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            lengthIn: Math.max(12, Number(e.target.value) || 28),
                          })
                        }
                      />
                    </label>
                    <label className="field-label">
                      Rack width (in.)
                      <input
                        type="number"
                        min={4}
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.widthIn}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            widthIn: Math.max(4, Number(e.target.value) || 7),
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="field-row">
                    <span className="field-label" style={{ flex: 1 }}>
                      Rotation (deg)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={359}
                      className="shell-count-input"
                      value={Math.round(selectedGroup.bearingDeg)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onUpdateGroup(selectedGroup.id, {
                            bearingDeg: ((Math.round(val) % 360) + 360) % 360,
                          });
                        }
                      }}
                      aria-label="Group rotation degrees"
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    className="range-field"
                    value={selectedGroup.bearingDeg}
                    onChange={(e) =>
                      onUpdateGroup(selectedGroup.id, {
                        bearingDeg: Number(e.target.value),
                      })
                    }
                    aria-label="Group rotation slider"
                  />
                  <div className="quick-rotate-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 30, padding: 0 }}
                      onClick={() =>
                        onUpdateGroup(selectedGroup.id, {
                          bearingDeg: ((selectedGroup.bearingDeg - 15) % 360 + 360) % 360,
                        })
                      }
                    >
                      -15°
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 30, padding: 0 }}
                      onClick={() =>
                        onUpdateGroup(selectedGroup.id, {
                          bearingDeg: ((selectedGroup.bearingDeg + 15) % 360 + 360) % 360,
                        })
                      }
                    >
                      +15°
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 30, padding: 0 }}
                      onClick={() =>
                        onUpdateGroup(selectedGroup.id, {
                          bearingDeg: ((selectedGroup.bearingDeg + 90) % 360 + 360) % 360,
                        })
                      }
                    >
                      +90°
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 30, padding: 0 }}
                      onClick={() => onUpdateGroup(selectedGroup.id, { bearingDeg: 0 })}
                    >
                      0°
                    </button>
                  </div>
                  <p className="section-note">
                    Drag this group on the map to move, or drag the amber handle above it to
                    rotate.
                  </p>

                  <div className="field-grid-2">
                    <label className="field-label">
                      East offset (ft)
                      <input
                        type="number"
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.offsetEastFt}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            offsetEastFt: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </label>
                    <label className="field-label">
                      North offset (ft)
                      <input
                        type="number"
                        step={0.5}
                        className="input-field tabular"
                        value={selectedGroup.offsetNorthFt}
                        onChange={(e) =>
                          onUpdateGroup(selectedGroup.id, {
                            offsetNorthFt: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="field-grid-3">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => onDuplicateGroup(selectedGroup.id)}
                    >
                      <Copy size={13} />
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => onUngroup(selectedGroup.id)}
                      title="Convert this group into individual unstrapped racks"
                    >
                      <Unlink size={13} />
                      <span>Ungroup</span>
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => onDeleteGroup(selectedGroup.id)}
                    >
                      <Trash2 size={13} />
                      <span>Delete</span>
                    </button>
                  </div>
                </section>
              );
            })()}

            {/* Selected Standalone Rack/Drum Inspector */}
            {selectedRack && (
              <section className="sidebar-section">
                <h2 className="section-heading">Selected rack: {selectedRack.label}</h2>
                <div className="field-grid-2">
                  <label className="field-label">
                    Label
                    <input
                      type="text"
                      className="input-field"
                      value={selectedRack.label}
                      onChange={(e) =>
                        onUpdateRack(selectedRack.id, { label: e.target.value })
                      }
                    />
                  </label>
                  <label className="field-label">
                    Caliber
                    <select
                      className="select-field"
                      value={selectedRack.caliber}
                      onChange={(e) => {
                        const cal = Number(e.target.value) as ShellSize;
                        const preset = getRackPreset(cal, plan.strappedConfig.tight3In);
                        onUpdateRack(selectedRack.id, {
                          caliber: cal,
                          kind: preset.kind,
                          shots: preset.shots,
                          lengthIn: preset.lengthIn,
                          widthIn: preset.widthIn,
                        });
                      }}
                    >
                      {SHELL_SIZES.map((s) => (
                        <option key={s} value={s}>
                          {formatShellSize(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="field-grid-2">
                  <label className="field-label">
                    Type
                    <select
                      className="select-field"
                      value={selectedRack.kind}
                      onChange={(e) =>
                        onUpdateRack(selectedRack.id, {
                          kind: e.target.value as RackKind,
                          shots: e.target.value === 'drum' ? 1 : 5,
                        })
                      }
                    >
                      <option value="rack-5">5-shot rack</option>
                      <option value="drum">24 in. sand drum</option>
                      <option value="custom">Custom footprint</option>
                    </select>
                  </label>
                  <label className="field-label">
                    Shots
                    <input
                      type="number"
                      min={1}
                      max={20}
                      className="input-field tabular"
                      value={selectedRack.shots}
                      onChange={(e) =>
                        onUpdateRack(selectedRack.id, {
                          shots: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                        })
                      }
                    />
                  </label>
                </div>

                <label className="field-label">
                  Rotation ({Math.round(selectedRack.bearingDeg)} deg)
                  <input
                    type="range"
                    min={0}
                    max={359}
                    className="range-field"
                    value={selectedRack.bearingDeg}
                    onChange={(e) =>
                      onUpdateRack(selectedRack.id, {
                        bearingDeg: Number(e.target.value),
                      })
                    }
                  />
                </label>

                <div className="field-grid-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onDuplicateRack(selectedRack.id)}
                  >
                    <Copy size={14} />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => onDeleteRack(selectedRack.id)}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              </section>
            )}

            <section className="sidebar-section">
              <h2 className="section-heading">Strapped groups ({plan.rackGroups.length})</h2>
              <p className="section-note">
                Click any group to edit, or drag it directly on the map as one unit.
              </p>
              {plan.rackGroups.length === 0 ? (
                <p className="section-note">No strapped groups placed yet.</p>
              ) : (
                <div className="item-list">
                  {plan.rackGroups.map((g) => (
                    <div
                      key={g.id}
                      className={`list-item ${g.id === selectedGroupId ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectGroup(g.id);
                        onSelectRack(null);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          onSelectGroup(g.id);
                          onSelectRack(null);
                        }
                      }}
                    >
                      <div className="list-item-main">
                        <span className="list-item-title">
                          <span
                            className="swatch"
                            style={{ background: CALIBER_COLORS[g.caliber].fill }}
                          />
                          {g.label}
                        </span>
                        <span className="list-item-sub tabular">
                          {g.rackCount}x {formatShellSize(g.caliber)} ({g.rackCount * g.shotsPerRack}{' '}
                          shots) · {g.strapLengthFt} ft strap · {g.gapIn}" gap
                        </span>
                      </div>
                      <span className="list-item-sub tabular">{Math.round(g.bearingDeg)}°</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Delete ${g.label}`}
                        title={`Delete ${g.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteGroup(g.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {plan.racks.length > 0 && (
              <section className="sidebar-section">
                <div className="field-row">
                  <h2 className="section-heading">
                    Standalone racks / drums ({plan.racks.length})
                  </h2>
                  <button
                    type="button"
                    className={`btn-secondary ${mode.kind === 'place-rack' ? 'active' : ''}`}
                    style={{ height: 28, padding: '0 8px' }}
                    onClick={() =>
                      onModeChange(
                        mode.kind === 'place-rack' ? { kind: 'pan' } : { kind: 'place-rack' }
                      )
                    }
                  >
                    Drop
                  </button>
                </div>
                <div className="item-list">
                  {plan.racks.map((r) => (
                    <div
                      key={r.id}
                      className={`list-item ${r.id === selectedRackId ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectRack(r.id);
                        onSelectGroup(null);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          onSelectRack(r.id);
                          onSelectGroup(null);
                        }
                      }}
                    >
                      <div className="list-item-main">
                        <span className="list-item-title">
                          <span
                            className="swatch"
                            style={{ background: CALIBER_COLORS[r.caliber].fill }}
                          />
                          {r.label}
                        </span>
                        <span className="list-item-sub tabular">
                          {formatShellSize(r.caliber)} · {r.shots} shot · {r.lengthIn}"x
                          {r.widthIn}"
                        </span>
                      </div>
                      <span className="list-item-sub tabular">{Math.round(r.bearingDeg)}°</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Delete ${r.label}`}
                        title={`Delete ${r.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteRack(r.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* ================= MARKERS TAB ================= */}
        {tab === 'markers' && (
          <>
            <section className="sidebar-section">
              <h2 className="section-heading">Add clearance marker</h2>
              <p className="section-note">
                Drop a marker on the map or add at its standard offset, then drag to adjust.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(Object.keys(MARKER_META) as MarkerType[]).map((mType) => {
                  const meta = MARKER_META[mType];
                  const active =
                    mode.kind === 'place-marker' && mode.markerType === mType;
                  return (
                    <div key={mType} className="caliber-stepper-row">
                      <div className="caliber-stepper-label">
                        <span className="swatch" style={{ background: meta.color }} />
                        <span>
                          {meta.label}{' '}
                          <span style={{ color: 'var(--text-muted)' }}>
                            ({Math.round(getMarkerOutlineRadiusFt(plan, { type: mType }))} ft)
                          </span>
                        </span>
                      </div>
                      <div className="stepper-controls">
                        <button
                          type="button"
                          className={`btn-secondary ${active ? 'active' : ''}`}
                          style={{ height: 30, padding: '0 8px' }}
                          onClick={() =>
                            onModeChange(
                              active ? { kind: 'pan' } : { kind: 'place-marker', markerType: mType }
                            )
                          }
                        >
                          Pick
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onAddMarkerAtOffset(mType)}
                          title={`Add ${meta.label} near show center`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="sidebar-section">
              <div className="field-row">
                <h2 className="section-heading">Placed markers ({plan.markers.length})</h2>
                <label className="checkbox-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={plan.showMarkerOutlines}
                    onChange={(e) =>
                      onUpdatePlan((prev) => ({
                        ...prev,
                        showMarkerOutlines: e.target.checked,
                      }))
                    }
                  />
                  <span>Show outlines</span>
                </label>
              </div>
              {plan.markers.length === 0 ? (
                <p className="section-note">No exposure or equipment markers placed yet.</p>
              ) : (
                <div className="item-list" style={{ maxHeight: 320 }}>
                  {plan.markers.map((m) => {
                    const meta = MARKER_META[m.type];
                    const check = evaluateMarkerCompliance(plan, m);
                    return (
                      <div key={m.id} className="list-item" style={{ cursor: 'default' }}>
                        <div className="list-item-main" style={{ flex: 1 }}>
                          <input
                            type="text"
                            className="input-field"
                            style={{ height: 28, padding: '0 6px' }}
                            value={m.label}
                            onChange={(e) => onRenameMarker(m.id, e.target.value)}
                            aria-label="Marker label"
                          />
                          <span className="list-item-sub tabular">
                            <span className="swatch" style={{ background: meta.color }} />
                            {Math.round(check.nearestFt)} ft from nearest rack
                            {check.requiredFt > 0
                              ? ` (min ${check.requiredFt} ft · ${check.worstSourceLabel})`
                              : ''}
                          </span>
                        </div>
                        <span
                          className={`status-text ${
                            check.requiredFt === 0 ? '' : check.pass ? 'pass' : 'fail'
                          }`}
                        >
                          {check.requiredFt === 0 ? 'Ref' : check.pass ? 'Pass' : 'Check'}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onToggleMarkerOutline(m.id)}
                          aria-label={`${m.showOutline === false ? 'Show' : 'Hide'} distance outline for ${m.label}`}
                          title={
                            m.showOutline === false
                              ? 'Show distance outline ring'
                              : 'Hide distance outline ring'
                          }
                          style={
                            m.showOutline !== false && plan.showMarkerOutlines
                              ? { borderColor: meta.color, color: meta.color }
                              : undefined
                          }
                        >
                          <CircleDashed size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onDeleteMarker(m.id)}
                          aria-label={`Delete ${m.label}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="sidebar-section">
              <div className="field-row">
                <h2 className="section-heading">Measurements ({plan.measurements.length})</h2>
                {plan.measurements.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 28, padding: '0 8px' }}
                    onClick={onClearMeasurements}
                  >
                    Clear all
                  </button>
                )}
              </div>
              {plan.measurements.length === 0 ? (
                <p className="section-note">
                  Use the Measure button in the top bar to log distances.
                </p>
              ) : (
                <div className="item-list">
                  {plan.measurements.map((seg) => {
                    let total = 0;
                    for (let i = 1; i < seg.points.length; i++) {
                      total += distanceFeet(seg.points[i - 1], seg.points[i]);
                    }
                    const brg =
                      seg.points.length >= 2
                        ? Math.round(
                            bearingDegrees(seg.points[0], seg.points[seg.points.length - 1])
                          )
                        : 0;
                    return (
                      <div key={seg.id} className="list-item" style={{ cursor: 'default' }}>
                        <div className="list-item-main">
                          <span className="list-item-title">{seg.label}</span>
                          <span className="list-item-sub tabular">
                            {Math.round(total)} ft · bearing {brg} deg
                          </span>
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onDeleteMeasurement(seg.id)}
                          aria-label={`Delete measurement ${seg.label}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* ================= EXPORT TAB ================= */}
        {tab === 'export' && (
          <>
            <section className="sidebar-section">
              <h2 className="section-heading">Show details</h2>
              <label className="field-label">
                Show / site name
                <input
                  type="text"
                  className="input-field"
                  value={plan.siteName}
                  onChange={(e) =>
                    onUpdatePlan((prev) => ({ ...prev, siteName: e.target.value }))
                  }
                />
              </label>
              <div className="field-grid-2">
                <label className="field-label">
                  Show date
                  <input
                    type="date"
                    className="input-field tabular"
                    value={plan.showDate}
                    onChange={(e) =>
                      onUpdatePlan((prev) => ({ ...prev, showDate: e.target.value }))
                    }
                  />
                </label>
                <label className="field-label">
                  Operator / company
                  <input
                    type="text"
                    className="input-field"
                    value={plan.operatorName}
                    onChange={(e) =>
                      onUpdatePlan((prev) => ({ ...prev, operatorName: e.target.value }))
                    }
                  />
                </label>
              </div>
              <label className="field-label">
                Notes
                <textarea
                  className="textarea-field"
                  value={plan.notes}
                  onChange={(e) =>
                    onUpdatePlan((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Parking access, wind notes, barrier locations, Dig Safe ticket..."
                />
              </label>
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">Permit diagrams</h2>
              <button
                type="button"
                className="btn-primary"
                disabled={exportBusy}
                onClick={onExportPdf}
              >
                <FileText size={15} />
                <span>{exportBusy ? 'Generating...' : 'Export PDF packet (2-page)'}</span>
              </button>
              <div className="field-grid-2">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={exportBusy}
                  onClick={onExportPng}
                >
                  <Download size={14} />
                  <span>Export PNG</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => window.print()}
                >
                  <Printer size={14} />
                  <span>Print map</span>
                </button>
              </div>
              {exportMessage && <div className="notice-box">{exportMessage}</div>}
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">Local plan file</h2>
              <div className="field-grid-2">
                <button type="button" className="btn-secondary" onClick={onSaveJson}>
                  <Save size={14} />
                  <span>Save .json</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FolderOpen size={14} />
                  <span>Load .json</span>
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onLoadJson(file);
                  e.target.value = '';
                }}
              />
              <button type="button" className="btn-danger" onClick={onResetPlan}>
                <RotateCcw size={14} />
                <span>Reset to default site</span>
              </button>
            </section>

            <section className="sidebar-section">
              <h2 className="section-heading">{info.name} permit checklist</h2>
              <p className="section-note">{info.leadTimeSummary}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {info.checklist.map((item) => (
                  <div key={item.id} className="checklist-item">
                    <span className="checklist-title">{item.title}</span>
                    <span className="checklist-detail">{item.detail}</span>
                    <span className="checklist-cite">{item.citation}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
