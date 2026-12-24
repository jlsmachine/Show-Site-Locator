import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MARKER_META,
  createDefaultPlanState,
  loadPlanFromStorage,
  parsePlanJson,
  savePlanToStorage,
  serializePlan,
  type MarkerType,
  type MeasurementSegment,
  type SitePlanState,
} from './data/planSchema';
import {
  createRackId,
  generateRackArray,
  getRackPreset,
  getRackStats,
  type MortarRack,
  type RackArrayConfig,
} from './data/racks';
import {
  guessJurisdictionFromCoords,
  type Jurisdiction,
  type ShellSize,
} from './data/regulations';
import { lngLatToLocalFeet, localFeetToLngLat } from './geo/geometry';
import { exportPdfDiagram, exportPngDiagram } from './utils/exportDiagram';
import { MapCanvas, type MapCanvasHandle } from './components/MapCanvas';
import { Sidebar, type SidebarTab } from './components/Sidebar';
import { TopBar, type InteractionMode } from './components/TopBar';

export function App() {
  const [plan, setPlan] = useState<SitePlanState>(() => loadPlanFromStorage());
  const [tab, setTab] = useState<SidebarTab>('site');
  const [sidebarOpen, setSidebarOpen] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth > 960)
  );
  const [mode, setMode] = useState<InteractionMode>({ kind: 'pan' });
  const [selectedRackId, setSelectedRackId] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const mapRef = useRef<MapCanvasHandle>(null);

  useEffect(() => {
    savePlanToStorage(plan);
  }, [plan]);

  const updatePlan = useCallback(
    (updater: (prev: SitePlanState) => SitePlanState) => {
      setPlan((prev) => {
        const next = updater(prev);
        if (next.autoSyncShellSize) {
          const largest = getRackStats(next.racks).largestCaliber;
          if (largest && largest !== next.maxShellSize) {
            return { ...next, maxShellSize: largest };
          }
        }
        return next;
      });
    },
    []
  );

  const handleSelectLocation = useCallback(
    (lngLat: [number, number], label?: string) => {
      const detected = guessJurisdictionFromCoords(lngLat[1], lngLat[0]);
      updatePlan((prev) => ({
        ...prev,
        center: lngLat,
        siteName:
          prev.siteName === 'Sample Display Site' && label ? label : prev.siteName,
        jurisdiction: detected ?? prev.jurisdiction,
      }));
      mapRef.current?.flyTo(lngLat, 16.8);
    },
    [updatePlan]
  );

  const handleCenterChange = useCallback(
    (lngLat: [number, number]) => {
      updatePlan((prev) => ({ ...prev, center: lngLat }));
    },
    [updatePlan]
  );

  const handleGenerateArray = useCallback(
    (config: RackArrayConfig) => {
      const newRacks = generateRackArray(config);
      updatePlan((prev) => ({
        ...prev,
        arrayConfig: config,
        racks: newRacks,
      }));
      setSelectedRackId(newRacks[0]?.id ?? null);
    },
    [updatePlan]
  );

  const handleRackMove = useCallback(
    (id: string, offsetEastFt: number, offsetNorthFt: number) => {
      updatePlan((prev) => ({
        ...prev,
        racks: prev.racks.map((r) =>
          r.id === id ? { ...r, offsetEastFt, offsetNorthFt } : r
        ),
      }));
    },
    [updatePlan]
  );

  const handleDropRackAt = useCallback(
    (lngLat: [number, number]) => {
      updatePlan((prev) => {
        const cal: ShellSize = prev.maxShellSize <= 6 ? prev.maxShellSize : 4;
        const preset = getRackPreset(cal, prev.arrayConfig.tight3In);
        const offset = lngLatToLocalFeet(prev.center, lngLat);
        const newRack: MortarRack = {
          id: createRackId(),
          label: `${cal}"-${prev.racks.length + 1}`,
          caliber: cal,
          shots: preset.shots,
          kind: preset.kind,
          lengthIn: preset.lengthIn,
          widthIn: preset.widthIn,
          offsetEastFt: Number(offset.eastFt.toFixed(2)),
          offsetNorthFt: Number(offset.northFt.toFixed(2)),
          bearingDeg: prev.arrayConfig.arrayBearingDeg,
        };
        setSelectedRackId(newRack.id);
        setTab('racks');
        return { ...prev, racks: [...prev.racks, newRack] };
      });
    },
    [updatePlan]
  );

  const handleUpdateRack = useCallback(
    (id: string, patch: Partial<MortarRack>) => {
      updatePlan((prev) => ({
        ...prev,
        racks: prev.racks.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
    },
    [updatePlan]
  );

  const handleDuplicateRack = useCallback(
    (id: string) => {
      updatePlan((prev) => {
        const orig = prev.racks.find((r) => r.id === id);
        if (!orig) return prev;
        const copy: MortarRack = {
          ...orig,
          id: createRackId(),
          label: `${orig.label}-copy`,
          offsetEastFt: Number((orig.offsetEastFt + 4).toFixed(2)),
          offsetNorthFt: Number(orig.offsetNorthFt.toFixed(2)),
        };
        setSelectedRackId(copy.id);
        return { ...prev, racks: [...prev.racks, copy] };
      });
    },
    [updatePlan]
  );

  const handleDeleteRack = useCallback(
    (id: string) => {
      updatePlan((prev) => ({
        ...prev,
        racks: prev.racks.filter((r) => r.id !== id),
      }));
      setSelectedRackId((curr) => (curr === id ? null : curr));
    },
    [updatePlan]
  );

  const handleDropMarkerAt = useCallback(
    (lngLat: [number, number], type: MarkerType) => {
      updatePlan((prev) => {
        const count = prev.markers.filter((m) => m.type === type).length + 1;
        return {
          ...prev,
          markers: [
            ...prev.markers,
            {
              id: `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              type,
              label: `${MARKER_META[type].label} ${count}`,
              lngLat,
            },
          ],
        };
      });
      setTab('markers');
    },
    [updatePlan]
  );

  const handleAddMarkerAtOffset = useCallback(
    (type: MarkerType) => {
      const [e, n] = MARKER_META[type].defaultOffsetFt;
      const pt = localFeetToLngLat(plan.center, e, n);
      handleDropMarkerAt(pt, type);
    },
    [plan.center, handleDropMarkerAt]
  );

  const handleMarkerMove = useCallback(
    (id: string, lngLat: [number, number]) => {
      updatePlan((prev) => ({
        ...prev,
        markers: prev.markers.map((m) => (m.id === id ? { ...m, lngLat } : m)),
      }));
    },
    [updatePlan]
  );

  const handleDeleteMarker = useCallback(
    (id: string) => {
      updatePlan((prev) => ({
        ...prev,
        markers: prev.markers.filter((m) => m.id !== id),
      }));
    },
    [updatePlan]
  );

  const handleRenameMarker = useCallback(
    (id: string, label: string) => {
      updatePlan((prev) => ({
        ...prev,
        markers: prev.markers.map((m) => (m.id === id ? { ...m, label } : m)),
      }));
    },
    [updatePlan]
  );

  const handleAddMeasurement = useCallback(
    (segment: MeasurementSegment) => {
      updatePlan((prev) => ({
        ...prev,
        measurements: [...prev.measurements, segment],
      }));
      setTab('markers');
    },
    [updatePlan]
  );

  const handleDeleteMeasurement = useCallback(
    (id: string) => {
      updatePlan((prev) => ({
        ...prev,
        measurements: prev.measurements.filter((m) => m.id !== id),
      }));
    },
    [updatePlan]
  );

  const handleClearMeasurements = useCallback(() => {
    updatePlan((prev) => ({ ...prev, measurements: [] }));
  }, [updatePlan]);

  const handleSelectRack = useCallback((id: string | null) => {
    setSelectedRackId(id);
    if (id) setTab('racks');
  }, []);

  const handleSwitchJurisdiction = useCallback(
    (j: Jurisdiction) => {
      updatePlan((prev) => ({ ...prev, jurisdiction: j }));
    },
    [updatePlan]
  );

  const handleExportPng = useCallback(async () => {
    if (!mapRef.current) return;
    setExportBusy(true);
    setExportMessage(null);
    try {
      const snap = await mapRef.current.captureSnapshot();
      await exportPngDiagram(plan, snap);
      setExportMessage('PNG site diagram downloaded.');
    } catch (err) {
      setExportMessage(
        err instanceof Error
          ? `PNG export failed: ${err.message}`
          : 'PNG export failed.'
      );
    } finally {
      setExportBusy(false);
    }
  }, [plan]);

  const handleExportPdf = useCallback(async () => {
    if (!mapRef.current) return;
    setExportBusy(true);
    setExportMessage(null);
    try {
      const snap = await mapRef.current.captureSnapshot();
      await exportPdfDiagram(plan, snap);
      setExportMessage('2-page permit PDF packet downloaded.');
    } catch (err) {
      setExportMessage(
        err instanceof Error
          ? `PDF export failed: ${err.message}`
          : 'PDF export failed.'
      );
    } finally {
      setExportBusy(false);
    }
  }, [plan]);

  const handleSaveJson = useCallback(() => {
    const blob = new Blob([serializePlan(plan)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug =
      plan.siteName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'show-site';
    a.download = `${slug}-plan.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportMessage('Saved plan JSON file.');
  }, [plan]);

  const handleLoadJson = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = parsePlanJson(text);
      if (!res.ok) {
        setExportMessage(`Could not load file: ${res.error}`);
        return;
      }
      setPlan(res.plan);
      setSelectedRackId(null);
      setExportMessage(`Loaded plan "${res.plan.siteName}".`);
      mapRef.current?.flyTo(res.plan.center, 16.5);
    };
    reader.readAsText(file);
  }, []);

  const handleResetPlan = useCallback(() => {
    const fresh = createDefaultPlanState();
    setPlan(fresh);
    setSelectedRackId(null);
    setExportMessage('Reset to default site.');
    mapRef.current?.flyTo(fresh.center, 16.5);
  }, []);

  return (
    <div className="app-shell">
      <div className="map-stage">
        <TopBar
          basemap={plan.basemap}
          onBasemapChange={(basemap) => updatePlan((prev) => ({ ...prev, basemap }))}
          showLabelsOverlay={plan.showLabelsOverlay}
          onToggleLabels={() =>
            updatePlan((prev) => ({
              ...prev,
              showLabelsOverlay: !prev.showLabelsOverlay,
            }))
          }
          mode={mode}
          onModeChange={setMode}
          onSelectLocation={handleSelectLocation}
          onFitSite={() => mapRef.current?.fitSafetyBounds()}
          onZoomToRacks={() => mapRef.current?.zoomToRacks()}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
        />
        <MapCanvas
          ref={mapRef}
          plan={plan}
          mode={mode}
          selectedRackId={selectedRackId}
          onSelectRack={handleSelectRack}
          onCenterChange={handleCenterChange}
          onRackMove={handleRackMove}
          onDropRackAt={handleDropRackAt}
          onDropMarkerAt={handleDropMarkerAt}
          onMarkerMove={handleMarkerMove}
          onAddMeasurement={handleAddMeasurement}
          onModeChange={setMode}
          onSwitchJurisdiction={handleSwitchJurisdiction}
        />
      </div>

      <Sidebar
        plan={plan}
        tab={tab}
        onTabChange={setTab}
        open={sidebarOpen}
        mode={mode}
        onModeChange={setMode}
        selectedRackId={selectedRackId}
        onSelectRack={setSelectedRackId}
        onUpdatePlan={updatePlan}
        onGenerateArray={handleGenerateArray}
        onUpdateRack={handleUpdateRack}
        onDuplicateRack={handleDuplicateRack}
        onDeleteRack={handleDeleteRack}
        onAddMarkerAtOffset={handleAddMarkerAtOffset}
        onDeleteMarker={handleDeleteMarker}
        onRenameMarker={handleRenameMarker}
        onDeleteMeasurement={handleDeleteMeasurement}
        onClearMeasurements={handleClearMeasurements}
        onExportPng={handleExportPng}
        onExportPdf={handleExportPdf}
        onSaveJson={handleSaveJson}
        onLoadJson={handleLoadJson}
        onResetPlan={handleResetPlan}
        exportMessage={exportMessage}
        exportBusy={exportBusy}
      />
    </div>
  );
}
