import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import maplibregl from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import {
  BASEMAPS,
  ESRI_LABELS_TILES,
  ESRI_WORLD_IMAGERY_TILES,
  type BasemapId,
} from '../data/basemaps';
import {
  MARKER_META,
  type MarkerType,
  type MeasurementSegment,
  type SitePlanState,
} from '../data/planSchema';
import { CALIBER_COLORS } from '../data/racks';
import {
  formatShellSize,
  getSafetyDistances,
  guessJurisdictionFromCoords,
  type Jurisdiction,
  type ShellSize,
} from '../data/regulations';
import {
  bearingDegrees,
  buildSafetyEnvelope,
  createMarkerOutlineFeatures,
  distanceFeet,
  getAllPositionsBoundsFt,
  getGroupRotationHandleGeometry,
  getSafetyEnvelopeBoundsFt,
  lngLatToLocalFeet,
  localFeetToLngLat,
  rackGroupToGeoJSON,
  rackToGeoJSON,
} from '../geo/geometry';
import type { MapSnapshotMeta } from '../utils/exportDiagram';
import type { InteractionMode } from './TopBar';

export interface MapCanvasHandle {
  captureSnapshot: () => Promise<MapSnapshotMeta>;
  fitSafetyBounds: () => void;
  zoomToRacks: () => void;
  flyTo: (lngLat: [number, number], zoom?: number) => void;
}

interface MapCanvasProps {
  plan: SitePlanState;
  mode: InteractionMode;
  selectedGroupId: string | null;
  selectedRackId: string | null;
  onSelectGroup: (id: string | null) => void;
  onSelectRack: (id: string | null) => void;
  onCenterChange: (lngLat: [number, number]) => void;
  onGroupMove: (id: string, offsetEastFt: number, offsetNorthFt: number) => void;
  onGroupRotate: (id: string, bearingDeg: number) => void;
  onRackMove: (id: string, offsetEastFt: number, offsetNorthFt: number) => void;
  onDropGroupAt: (lngLat: [number, number], caliber: ShellSize) => void;
  onDropRackAt: (lngLat: [number, number]) => void;
  onDropMarkerAt: (lngLat: [number, number], type: MarkerType) => void;
  onMarkerMove: (id: string, lngLat: [number, number]) => void;
  onAddMeasurement: (segment: MeasurementSegment) => void;
  onModeChange: (mode: InteractionMode) => void;
  onSwitchJurisdiction: (j: Jurisdiction) => void;
}

function emptyFC(): FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function buildMapStyle(basemap: BasemapId, showLabels: boolean): maplibregl.StyleSpecification {
  const def = BASEMAPS[basemap];
  const sources: maplibregl.StyleSpecification['sources'] = {};
  const layers: maplibregl.StyleSpecification['layers'] = [];

  if (def.overlayOnEsri) {
    sources['esri-base'] = {
      type: 'raster',
      tiles: ESRI_WORLD_IMAGERY_TILES,
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Esri, Maxar, Earthstar Geographics',
    };
    layers.push({
      id: 'esri-base-layer',
      type: 'raster',
      source: 'esri-base',
    });
  }

  sources['primary-base'] = {
    type: 'raster',
    tiles: def.tiles,
    tileSize: def.tileSize,
    minzoom: def.minzoom,
    maxzoom: def.maxzoom,
    attribution: def.attribution,
  };
  layers.push({
    id: 'primary-base-layer',
    type: 'raster',
    source: 'primary-base',
  });

  if (showLabels) {
    sources['esri-labels'] = {
      type: 'raster',
      tiles: ESRI_LABELS_TILES,
      tileSize: 256,
      maxzoom: 19,
    };
    layers.push({
      id: 'esri-labels-layer',
      type: 'raster',
      source: 'esri-labels',
      paint: { 'raster-opacity': 0.85 },
    });
  }

  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources,
    layers,
  };
}

function setSourceData(map: maplibregl.Map, id: string, data: FeatureCollection) {
  const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  if (src) src.setData(data);
}

const INTERACTIVE_RACK_LAYERS = ['racks-fill', 'rack-straps-fill', 'rack-groups-fill'];

function ensureOverlayLayers(map: maplibregl.Map) {
  const ids = [
    'special-hazards',
    'healthcare',
    'nh-tents',
    'nh-bldg-roads',
    'spectator-vertical',
    'angled-fallout',
    'angled-arrow',
    'overhead-cluster',
    'marker-outlines',
    'marker-outline-labels',
    'rack-groups',
    'rack-group-labels',
    'rack-straps',
    'racks',
    'rack-tubes',
    'rotate-stem',
    'measurements',
    'measurement-labels',
  ];

  for (const id of ids) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'geojson', data: emptyFC() });
    }
  }

  const addFillLine = (
    id: string,
    fillColor: string,
    fillOpacity: number,
    lineColor: string,
    lineWidth: number,
    dash?: number[]
  ) => {
    if (!map.getLayer(`${id}-fill`)) {
      map.addLayer({
        id: `${id}-fill`,
        type: 'fill',
        source: id,
        paint: { 'fill-color': fillColor, 'fill-opacity': fillOpacity },
      });
    }
    if (!map.getLayer(`${id}-line`)) {
      map.addLayer({
        id: `${id}-line`,
        type: 'line',
        source: id,
        paint: {
          'line-color': lineColor,
          'line-width': lineWidth,
          ...(dash ? { 'line-dasharray': dash } : {}),
        },
      });
    }
  };

  addFillLine('special-hazards', '#EF4444', 0.06, '#EF4444', 2, [5, 4]);
  addFillLine('healthcare', '#A78BFA', 0.05, '#A78BFA', 2, [8, 4]);
  addFillLine('nh-tents', '#22D3EE', 0.04, '#22D3EE', 1.6, [3, 3]);
  addFillLine('nh-bldg-roads', '#38BDF8', 0.05, '#38BDF8', 1.8, [4, 3]);
  addFillLine('spectator-vertical', '#F59E0B', 0.13, '#F59E0B', 2.6);
  addFillLine('angled-fallout', '#10B981', 0.1, '#10B981', 2.4, [6, 3]);

  if (!map.getLayer('angled-arrow-line')) {
    map.addLayer({
      id: 'angled-arrow-line',
      type: 'line',
      source: 'angled-arrow',
      paint: { 'line-color': '#10B981', 'line-width': 2.5, 'line-dasharray': [2, 2] },
    });
  }

  addFillLine('overhead-cluster', '#FACC15', 0.05, '#FACC15', 1.5, [2, 3]);

  // Per-marker distance outlines (color-coded; red when intruding on a rack)
  if (!map.getLayer('marker-outlines-fill')) {
    map.addLayer({
      id: 'marker-outlines-fill',
      type: 'fill',
      source: 'marker-outlines',
      paint: {
        'fill-color': ['case', ['boolean', ['get', 'pass'], true], ['get', 'color'], '#EF4444'],
        'fill-opacity': ['case', ['boolean', ['get', 'pass'], true], 0.06, 0.14],
      },
    });
  }
  if (!map.getLayer('marker-outlines-line')) {
    map.addLayer({
      id: 'marker-outlines-line',
      type: 'line',
      source: 'marker-outlines',
      paint: {
        'line-color': ['case', ['boolean', ['get', 'pass'], true], ['get', 'color'], '#EF4444'],
        'line-width': ['case', ['boolean', ['get', 'pass'], true], 2, 2.5],
        'line-dasharray': [4, 3],
      },
    });
  }
  if (!map.getLayer('marker-outline-labels-text')) {
    map.addLayer({
      id: 'marker-outline-labels-text',
      type: 'symbol',
      source: 'marker-outline-labels',
      layout: {
        'text-field': ['get', 'text'],
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.3],
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': ['get', 'color'],
        'text-halo-color': '#0F141A',
        'text-halo-width': 2,
      },
    });
  }

  // 12 ft wood-strapped group hit footprint
  if (!map.getLayer('rack-groups-fill')) {
    map.addLayer({
      id: 'rack-groups-fill',
      type: 'fill',
      source: 'rack-groups',
      paint: {
        'fill-color': ['case', ['boolean', ['get', 'selected'], false], '#F59E0B', '#D6A66B'],
        'fill-opacity': ['case', ['boolean', ['get', 'selected'], false], 0.24, 0.1],
      },
    });
  }
  if (!map.getLayer('rack-groups-line')) {
    map.addLayer({
      id: 'rack-groups-line',
      type: 'line',
      source: 'rack-groups',
      paint: {
        'line-color': ['case', ['boolean', ['get', 'selected'], false], '#FFFFFF', '#D6A66B'],
        'line-width': ['case', ['boolean', ['get', 'selected'], false], 2.2, 1.2],
        'line-dasharray': [3, 2],
      },
    });
  }

  // Two 12 ft wood strapping rails
  if (!map.getLayer('rack-straps-fill')) {
    map.addLayer({
      id: 'rack-straps-fill',
      type: 'fill',
      source: 'rack-straps',
      paint: {
        'fill-color': '#D6A66B',
        'fill-opacity': 0.94,
      },
    });
  }
  if (!map.getLayer('rack-straps-line')) {
    map.addLayer({
      id: 'rack-straps-line',
      type: 'line',
      source: 'rack-straps',
      paint: {
        'line-color': ['case', ['boolean', ['get', 'selected'], false], '#FFFFFF', '#784F24'],
        'line-width': ['case', ['boolean', ['get', 'selected'], false], 1.6, 1.0],
      },
    });
  }

  if (!map.getLayer('racks-fill')) {
    map.addLayer({
      id: 'racks-fill',
      type: 'fill',
      source: 'racks',
      paint: {
        'fill-color': ['get', 'fillColor'],
        'fill-opacity': ['case', ['boolean', ['get', 'selected'], false], 0.95, 0.8],
      },
    });
  }
  if (!map.getLayer('racks-line')) {
    map.addLayer({
      id: 'racks-line',
      type: 'line',
      source: 'racks',
      paint: {
        'line-color': [
          'case',
          ['boolean', ['get', 'selected'], false],
          '#FFFFFF',
          ['get', 'strokeColor'],
        ],
        'line-width': ['case', ['boolean', ['get', 'selected'], false], 2.2, 1.1],
      },
    });
  }
  if (!map.getLayer('rack-tubes-fill')) {
    map.addLayer({
      id: 'rack-tubes-fill',
      type: 'fill',
      source: 'rack-tubes',
      minzoom: 18,
      paint: {
        'fill-color': '#0F141A',
        'fill-opacity': 0.88,
      },
    });
  }
  if (!map.getLayer('rack-tubes-line')) {
    map.addLayer({
      id: 'rack-tubes-line',
      type: 'line',
      source: 'rack-tubes',
      minzoom: 18,
      paint: {
        'line-color': '#E2E8F0',
        'line-width': 0.7,
      },
    });
  }
  if (!map.getLayer('rack-groups-label')) {
    map.addLayer({
      id: 'rack-groups-label',
      type: 'symbol',
      source: 'rack-group-labels',
      minzoom: 17.5,
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 12,
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#FDE68A',
        'text-halo-color': '#0F141A',
        'text-halo-width': 2.2,
      },
    });
  }
  if (!map.getLayer('rotate-stem-line')) {
    map.addLayer({
      id: 'rotate-stem-line',
      type: 'line',
      source: 'rotate-stem',
      paint: {
        'line-color': '#F59E0B',
        'line-width': 2,
        'line-dasharray': [2, 2],
      },
    });
  }
  if (!map.getLayer('racks-label')) {
    map.addLayer({
      id: 'racks-label',
      type: 'symbol',
      source: 'racks',
      minzoom: 19.5,
      filter: ['!', ['has', 'groupId']],
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 11,
        'text-offset': [0, 1.4],
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#FFFFFF',
        'text-halo-color': '#0F141A',
        'text-halo-width': 1.5,
      },
    });
  }

  if (!map.getLayer('measurements-line')) {
    map.addLayer({
      id: 'measurements-line',
      type: 'line',
      source: 'measurements',
      paint: {
        'line-color': '#38BDF8',
        'line-width': 2.5,
        'line-dasharray': [3, 2],
      },
    });
  }
  if (!map.getLayer('measurement-labels-text')) {
    map.addLayer({
      id: 'measurement-labels-text',
      type: 'symbol',
      source: 'measurement-labels',
      layout: {
        'text-field': ['get', 'text'],
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#FFFFFF',
        'text-halo-color': '#0F141A',
        'text-halo-width': 2,
      },
    });
  }
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    plan,
    mode,
    selectedGroupId,
    selectedRackId,
    onSelectGroup,
    onSelectRack,
    onCenterChange,
    onGroupMove,
    onGroupRotate,
    onRackMove,
    onDropGroupAt,
    onDropRackAt,
    onDropMarkerAt,
    onMarkerMove,
    onAddMeasurement,
    onModeChange,
    onSwitchJurisdiction,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const centerMarkerRef = useRef<maplibregl.Marker | null>(null);
  const rotateMarkerRef = useRef<maplibregl.Marker | null>(null);
  const isRotatingRef = useRef(false);
  const selectedGroupIdRef = useRef<string | null>(selectedGroupId);
  const onGroupRotateRef = useRef(onGroupRotate);
  selectedGroupIdRef.current = selectedGroupId;
  onGroupRotateRef.current = onGroupRotate;
  const activeMarkerDragIdRef = useRef<string | null>(null);
  const siteMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const dragRef = useRef<{
    kind: 'group' | 'rack';
    id: string;
    startMouse: [number, number];
    startOffset: [number, number];
  } | null>(null);
  const styleReadyRef = useRef(false);
  const measureDraftRef = useRef<[number, number][]>([]);
  const latestPlanRef = useRef(plan);
  const latestModeRef = useRef(mode);

  latestPlanRef.current = plan;
  latestModeRef.current = mode;

  const [cursorCoords, setCursorCoords] = useState<[number, number] | null>(null);
  const [zoom, setZoom] = useState(16.8);
  const [draftMeasurePoints, setDraftMeasurePoints] = useState<[number, number][]>([]);

  const distances = useMemo(
    () => getSafetyDistances(plan.jurisdiction, plan.maxShellSize),
    [plan.jurisdiction, plan.maxShellSize]
  );

  const detectedJurisdiction = useMemo(
    () => guessJurisdictionFromCoords(plan.center[1], plan.center[0]),
    [plan.center]
  );

  const updateOverlayData = (map: maplibregl.Map) => {
    if (!styleReadyRef.current) return;
    const p = latestPlanRef.current;

    setSourceData(
      map,
      'special-hazards',
      p.visibleRings.specialHazards
        ? {
            type: 'FeatureCollection',
            features: buildSafetyEnvelope(p, (d) => d.specialHazardsFt),
          }
        : emptyFC()
    );

    setSourceData(
      map,
      'healthcare',
      p.jurisdiction === 'NH' && p.visibleRings.healthCare
        ? {
            type: 'FeatureCollection',
            features: buildSafetyEnvelope(p, (d) =>
              d.healthCareDetentionFt > d.specialHazardsFt ? d.healthCareDetentionFt : null
            ),
          }
        : emptyFC()
    );

    setSourceData(
      map,
      'nh-tents',
      p.jurisdiction === 'NH' && p.visibleRings.nhTents
        ? {
            type: 'FeatureCollection',
            features: buildSafetyEnvelope(p, (d) => d.tentsFt),
          }
        : emptyFC()
    );

    setSourceData(
      map,
      'nh-bldg-roads',
      p.jurisdiction === 'NH' && p.visibleRings.nhBuildingsRoads
        ? {
            type: 'FeatureCollection',
            features: buildSafetyEnvelope(p, (d) => d.buildingsAndRoadsFt),
          }
        : emptyFC()
    );

    setSourceData(
      map,
      'spectator-vertical',
      p.visibleRings.spectatorVertical
        ? {
            type: 'FeatureCollection',
            features: buildSafetyEnvelope(p, (d) => d.spectatorVerticalFt),
          }
        : emptyFC()
    );

    if (p.angledEnabled) {
      const falloutFeatures = buildSafetyEnvelope(p, (d) => d.spectatorVerticalFt, {
        bearingDeg: p.aimBearingDeg,
        shiftSelector: (d) => Math.max(0, d.spectatorVerticalFt - d.angledSpectatorFt),
      });
      setSourceData(map, 'angled-fallout', {
        type: 'FeatureCollection',
        features: falloutFeatures,
      });

      const rad = (p.aimBearingDeg * Math.PI) / 180;
      const sin = Math.sin(rad);
      const cos = Math.cos(rad);
      const arrowLines: Feature<LineString>[] = [];
      if (p.rackGroups.length === 0 && p.racks.length === 0) {
        const d = getSafetyDistances(p.jurisdiction, p.maxShellSize);
        const shiftFt = Math.max(0, d.spectatorVerticalFt - d.angledSpectatorFt);
        const lenFt = d.spectatorVerticalFt + shiftFt;
        arrowLines.push({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [p.center, localFeetToLngLat(p.center, lenFt * sin, lenFt * cos)],
          },
        });
      } else {
        for (const g of p.rackGroups) {
          const cal = p.autoSyncShellSize ? g.caliber : p.maxShellSize;
          const d = getSafetyDistances(p.jurisdiction, cal);
          const shiftFt = Math.max(0, d.spectatorVerticalFt - d.angledSpectatorFt);
          const lenFt = d.spectatorVerticalFt + shiftFt;
          const start = localFeetToLngLat(p.center, g.offsetEastFt, g.offsetNorthFt);
          const end = localFeetToLngLat(
            p.center,
            g.offsetEastFt + lenFt * sin,
            g.offsetNorthFt + lenFt * cos
          );
          arrowLines.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [start, end] },
          });
        }
        for (const r of p.racks) {
          const cal = p.autoSyncShellSize ? r.caliber : p.maxShellSize;
          const d = getSafetyDistances(p.jurisdiction, cal);
          const shiftFt = Math.max(0, d.spectatorVerticalFt - d.angledSpectatorFt);
          const lenFt = d.spectatorVerticalFt + shiftFt;
          const start = localFeetToLngLat(p.center, r.offsetEastFt, r.offsetNorthFt);
          const end = localFeetToLngLat(
            p.center,
            r.offsetEastFt + lenFt * sin,
            r.offsetNorthFt + lenFt * cos
          );
          arrowLines.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [start, end] },
          });
        }
      }
      setSourceData(map, 'angled-arrow', {
        type: 'FeatureCollection',
        features: arrowLines,
      });
    } else {
      setSourceData(map, 'angled-fallout', emptyFC());
      setSourceData(map, 'angled-arrow', emptyFC());
    }

    if (p.visibleRings.overheadCluster && (p.rackGroups.length > 0 || p.racks.length > 0)) {
      setSourceData(map, 'overhead-cluster', {
        type: 'FeatureCollection',
        features: buildSafetyEnvelope(p, (d) => d.overheadClearanceFt),
      });
    } else {
      setSourceData(map, 'overhead-cluster', emptyFC());
    }

    // Per-marker distance outlines
    const markerOutlines = createMarkerOutlineFeatures(p);
    setSourceData(map, 'marker-outlines', {
      type: 'FeatureCollection',
      features: markerOutlines.outlineFeatures,
    });
    setSourceData(map, 'marker-outline-labels', {
      type: 'FeatureCollection',
      features: markerOutlines.labelFeatures,
    });

    // Strapped groups + wood strapping rails + expanded racks
    const groupFeatures: Feature<Polygon>[] = [];
    const groupLabelFeatures: Feature<Point>[] = [];
    const strapFeatures: Feature<Polygon>[] = [];
    const rackFeatures: Feature<Polygon>[] = [];
    const tubeFeatures: Feature<Polygon>[] = [];

    for (const g of p.rackGroups) {
      const isSelected = g.id === selectedGroupId;
      const bundle = rackGroupToGeoJSON(p.center, g);
      bundle.groupBoxFeature.properties = {
        ...bundle.groupBoxFeature.properties,
        selected: isSelected,
      };
      groupFeatures.push(bundle.groupBoxFeature);
      const labelPos = bundle.groupBoxFeature.properties?.labelLngLat as
        | [number, number]
        | undefined;
      if (labelPos) {
        groupLabelFeatures.push({
          type: 'Feature',
          properties: { label: g.label },
          geometry: { type: 'Point', coordinates: labelPos },
        });
      }

      for (const sf of bundle.strapFeatures) {
        sf.properties = { ...sf.properties, selected: isSelected };
        strapFeatures.push(sf);
      }

      const colors = CALIBER_COLORS[g.caliber];
      for (const rf of bundle.rackFeatures) {
        rf.properties = {
          ...rf.properties,
          fillColor: colors.fill,
          strokeColor: colors.stroke,
          selected: isSelected,
        };
        rackFeatures.push(rf);
      }
      tubeFeatures.push(...bundle.tubeFeatures);
    }

    // Standalone racks & >6" drums
    for (const r of p.racks) {
      const bundle = rackToGeoJSON(p.center, r);
      const colors = CALIBER_COLORS[r.caliber];
      bundle.footprintFeature.properties = {
        ...bundle.footprintFeature.properties,
        fillColor: colors.fill,
        strokeColor: colors.stroke,
        selected: r.id === selectedRackId,
      };
      rackFeatures.push(bundle.footprintFeature);
      tubeFeatures.push(...bundle.tubeFeatures);
    }

    setSourceData(map, 'rack-groups', { type: 'FeatureCollection', features: groupFeatures });
    setSourceData(map, 'rack-group-labels', {
      type: 'FeatureCollection',
      features: groupLabelFeatures,
    });
    setSourceData(map, 'rack-straps', { type: 'FeatureCollection', features: strapFeatures });
    setSourceData(map, 'racks', { type: 'FeatureCollection', features: rackFeatures });
    setSourceData(map, 'rack-tubes', { type: 'FeatureCollection', features: tubeFeatures });

    const selGroup = selectedGroupId
      ? p.rackGroups.find((g) => g.id === selectedGroupId) ?? null
      : null;
    if (selGroup) {
      const handleGeom = getGroupRotationHandleGeometry(p.center, selGroup);
      setSourceData(map, 'rotate-stem', {
        type: 'FeatureCollection',
        features: [handleGeom.stemLine],
      });
    } else {
      setSourceData(map, 'rotate-stem', emptyFC());
    }

    // Measurements + live draft
    const lineFeatures: Feature<LineString>[] = [];
    const labelFeatures: Feature<Point>[] = [];

    const pushSegment = (pts: [number, number][], prefix?: string) => {
      if (pts.length < 2) return;
      lineFeatures.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: pts },
      });
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += distanceFeet(pts[i - 1], pts[i]);
      }
      const a = pts[0];
      const b = pts[pts.length - 1];
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const brg = Math.round(bearingDegrees(a, b));
      labelFeatures.push({
        type: 'Feature',
        properties: {
          text: `${prefix ? `${prefix}: ` : ''}${Math.round(total)} ft (${brg} deg)`,
        },
        geometry: { type: 'Point', coordinates: mid },
      });
    };

    for (const seg of p.measurements) {
      pushSegment(seg.points, seg.label);
    }
    if (measureDraftRef.current.length >= 2) {
      pushSegment(measureDraftRef.current, 'Draft');
    }

    setSourceData(map, 'measurements', { type: 'FeatureCollection', features: lineFeatures });
    setSourceData(map, 'measurement-labels', {
      type: 'FeatureCollection',
      features: labelFeatures,
    });
  };

  const fitSafetyBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    const p = latestPlanRef.current;
    const b = getSafetyEnvelopeBoundsFt(p);
    const padE = (b.maxEastFt - b.minEastFt) * 0.06;
    const padN = (b.maxNorthFt - b.minNorthFt) * 0.06;
    const sw = localFeetToLngLat(p.center, b.minEastFt - padE, b.minNorthFt - padN);
    const ne = localFeetToLngLat(p.center, b.maxEastFt + padE, b.maxNorthFt + padN);
    map.fitBounds([sw, ne], { padding: 48, duration: 500 });
  };

  const zoomToRacks = () => {
    const map = mapRef.current;
    if (!map) return;
    const p = latestPlanRef.current;
    const b = getAllPositionsBoundsFt(p);
    const pad = 6;
    const sw = localFeetToLngLat(p.center, b.minEastFt - pad, b.minNorthFt - pad);
    const ne = localFeetToLngLat(p.center, b.maxEastFt + pad, b.maxNorthFt + pad);
    map.fitBounds([sw, ne], { padding: 70, maxZoom: 21.5, duration: 600 });
  };

  useImperativeHandle(ref, () => ({
    captureSnapshot: async () => {
      const map = mapRef.current;
      if (!map) throw new Error('Map is not initialized.');
      await new Promise<void>((resolve) => {
        map.once('render', () => resolve());
        map.triggerRepaint();
      });
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      const c = map.getCenter();
      return {
        dataUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
        cssWidth: rect.width || canvas.width,
        cssHeight: rect.height || canvas.height,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        center: [c.lng, c.lat],
      };
    },
    fitSafetyBounds,
    zoomToRacks,
    flyTo: (lngLat: [number, number], targetZoom = 17.5) => {
      mapRef.current?.flyTo({ center: lngLat, zoom: targetZoom, duration: 650 });
    },
  }));

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildMapStyle(plan.basemap, plan.showLabelsOverlay),
      center: plan.center,
      zoom: 16.5,
      maxZoom: 24,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 130, unit: 'imperial' }), 'bottom-right');

    mapRef.current = map;

    map.on('style.load', () => {
      styleReadyRef.current = true;
      ensureOverlayLayers(map);
      updateOverlayData(map);
    });

    map.on('zoom', () => {
      setZoom(map.getZoom());
    });

    map.on('mousemove', (e) => {
      setCursorCoords([e.lngLat.lng, e.lngLat.lat]);
      if (dragRef.current) {
        const d = lngLatToLocalFeet(
          [dragRef.current.startMouse[0], dragRef.current.startMouse[1]],
          [e.lngLat.lng, e.lngLat.lat]
        );
        const nextE = Number((dragRef.current.startOffset[0] + d.eastFt).toFixed(2));
        const nextN = Number((dragRef.current.startOffset[1] + d.northFt).toFixed(2));
        if (dragRef.current.kind === 'group') {
          onGroupMove(dragRef.current.id, nextE, nextN);
        } else {
          onRackMove(dragRef.current.id, nextE, nextN);
        }
      }
    });

    map.on('mouseup', () => {
      if (dragRef.current) {
        dragRef.current = null;
        map.dragPan.enable();
        map.getCanvas().style.cursor = '';
      }
    });

    const handleRackLayerMouseDown = (e: maplibregl.MapLayerMouseEvent) => {
      if (latestModeRef.current.kind !== 'pan') return;
      const feature = e.features?.[0];
      if (!feature?.properties) return;

      const groupId = feature.properties.groupId as string | undefined;
      if (groupId) {
        const group = latestPlanRef.current.rackGroups.find((g) => g.id === groupId);
        if (!group) return;
        e.preventDefault();
        onSelectGroup(groupId);
        onSelectRack(null);
        dragRef.current = {
          kind: 'group',
          id: groupId,
          startMouse: [e.lngLat.lng, e.lngLat.lat],
          startOffset: [group.offsetEastFt, group.offsetNorthFt],
        };
        map.dragPan.disable();
        map.getCanvas().style.cursor = 'grabbing';
        return;
      }

      const rackId = feature.properties.id as string | undefined;
      if (!rackId) return;
      const rack = latestPlanRef.current.racks.find((r) => r.id === rackId);
      if (!rack) return;
      e.preventDefault();
      onSelectRack(rackId);
      onSelectGroup(null);
      dragRef.current = {
        kind: 'rack',
        id: rackId,
        startMouse: [e.lngLat.lng, e.lngLat.lat],
        startOffset: [rack.offsetEastFt, rack.offsetNorthFt],
      };
      map.dragPan.disable();
      map.getCanvas().style.cursor = 'grabbing';
    };

    for (const layerId of INTERACTIVE_RACK_LAYERS) {
      map.on('mousedown', layerId, handleRackLayerMouseDown);
      map.on('mouseenter', layerId, () => {
        if (latestModeRef.current.kind === 'pan' && !dragRef.current) {
          map.getCanvas().style.cursor = 'grab';
        }
      });
      map.on('mouseleave', layerId, () => {
        if (!dragRef.current) {
          map.getCanvas().style.cursor =
            latestModeRef.current.kind === 'pan' ? '' : 'crosshair';
        }
      });
    }

    map.on('click', (e) => {
      const currentMode = latestModeRef.current;
      const pt: [number, number] = [e.lngLat.lng, e.lngLat.lat];

      if (currentMode.kind === 'set-center') {
        onCenterChange(pt);
        onModeChange({ kind: 'pan' });
        return;
      }
      if (currentMode.kind === 'place-group') {
        onDropGroupAt(pt, currentMode.caliber);
        onModeChange({ kind: 'pan' });
        return;
      }
      if (currentMode.kind === 'place-rack') {
        onDropRackAt(pt);
        onModeChange({ kind: 'pan' });
        return;
      }
      if (currentMode.kind === 'place-marker') {
        onDropMarkerAt(pt, currentMode.markerType as MarkerType);
        onModeChange({ kind: 'pan' });
        return;
      }
      if (currentMode.kind === 'measure') {
        const next = [...measureDraftRef.current, pt];
        measureDraftRef.current = next;
        setDraftMeasurePoints(next);
        updateOverlayData(map);
        if (next.length === 2) {
          onAddMeasurement({
            id: `meas-${Date.now()}`,
            label: `M${latestPlanRef.current.measurements.length + 1}`,
            points: next,
          });
          measureDraftRef.current = [];
          setDraftMeasurePoints([]);
        }
        return;
      }

      const activeLayers = INTERACTIVE_RACK_LAYERS.filter((l) => map.getLayer(l));
      const hits = activeLayers.length
        ? map.queryRenderedFeatures(e.point, { layers: activeLayers })
        : [];
      if (hits.length === 0) {
        onSelectGroup(null);
        onSelectRack(null);
      }
    });

    // Center marker
    const el = document.createElement('div');
    el.className = 'center-marker';
    el.title = 'Drag to move show center';
    el.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>';

    const cMarker = new maplibregl.Marker({ element: el, draggable: !plan.centerLocked })
      .setLngLat(plan.center)
      .addTo(map);
    cMarker.on('drag', () => {
      const ll = cMarker.getLngLat();
      onCenterChange([ll.lng, ll.lat]);
    });
    centerMarkerRef.current = cMarker;

    return () => {
      cMarker.remove();
      rotateMarkerRef.current?.remove();
      rotateMarkerRef.current = null;
      siteMarkersRef.current.forEach((m) => m.remove());
      siteMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update basemap / labels style cleanly
  const prevStyleKeyRef = useRef(`${plan.basemap}:${plan.showLabelsOverlay}`);
  useEffect(() => {
    const map = mapRef.current;
    const key = `${plan.basemap}:${plan.showLabelsOverlay}`;
    if (!map || prevStyleKeyRef.current === key) return;
    prevStyleKeyRef.current = key;
    styleReadyRef.current = false;
    map.setStyle(buildMapStyle(plan.basemap, plan.showLabelsOverlay));
  }, [plan.basemap, plan.showLabelsOverlay]);

  // Sync center marker position & lock
  useEffect(() => {
    const cMarker = centerMarkerRef.current;
    if (!cMarker) return;
    cMarker.setLngLat(plan.center);
    cMarker.setDraggable(!plan.centerLocked);
    const el = cMarker.getElement();
    el.classList.toggle('locked', plan.centerLocked);
    el.title = plan.centerLocked
      ? 'Show center is locked'
      : 'Drag to move show center (moves rings and rack groups)';
  }, [plan.center, plan.centerLocked]);

  // Sync cursor mode & clear measure draft on exit
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = mode.kind === 'pan' ? '' : 'crosshair';
    if (mode.kind !== 'measure' && measureDraftRef.current.length > 0) {
      measureDraftRef.current = [];
      setDraftMeasurePoints([]);
    }
  }, [mode]);

  // Escape cancels active tool mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && latestModeRef.current.kind !== 'pan') {
        measureDraftRef.current = [];
        setDraftMeasurePoints([]);
        onModeChange({ kind: 'pan' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onModeChange]);

  // Sync GeoJSON overlays whenever state changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updateOverlayData(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    plan.center,
    plan.jurisdiction,
    plan.maxShellSize,
    plan.autoSyncShellSize,
    plan.angledEnabled,
    plan.aimBearingDeg,
    plan.visibleRings,
    plan.rackGroups,
    plan.racks,
    plan.markers,
    plan.showMarkerOutlines,
    plan.measurements,
    selectedGroupId,
    selectedRackId,
    draftMeasurePoints,
  ]);

  // Sync on-map rotation handle for the selected 12 ft strapped group
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const selGroup = selectedGroupId
      ? plan.rackGroups.find((g) => g.id === selectedGroupId) ?? null
      : null;

    if (!selGroup || mode.kind !== 'pan') {
      if (rotateMarkerRef.current) {
        rotateMarkerRef.current.remove();
        rotateMarkerRef.current = null;
      }
      setSourceData(map, 'rotate-stem', emptyFC());
      return;
    }

    const handleGeom = getGroupRotationHandleGeometry(plan.center, selGroup);
    if (!rotateMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'rotate-handle-pin';
      el.title = 'Drag to rotate group';
      el.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>';
      const rm = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat(handleGeom.handleLngLat)
        .addTo(map);

      rm.on('dragstart', () => {
        isRotatingRef.current = true;
      });
      rm.on('drag', () => {
        const gid = selectedGroupIdRef.current;
        if (!gid) return;
        const p = latestPlanRef.current;
        const grp = p.rackGroups.find((g) => g.id === gid);
        if (!grp) return;
        const centerLL = localFeetToLngLat(p.center, grp.offsetEastFt, grp.offsetNorthFt);
        const ll = rm.getLngLat();
        const rawBearing = bearingDegrees(centerLL, [ll.lng, ll.lat]);
        const nextBearing = ((Math.round(rawBearing) % 360) + 360) % 360;
        onGroupRotateRef.current(gid, nextBearing);
      });
      rm.on('dragend', () => {
        isRotatingRef.current = false;
        const gid = selectedGroupIdRef.current;
        if (!gid) return;
        const p = latestPlanRef.current;
        const grp = p.rackGroups.find((g) => g.id === gid);
        if (!grp) return;
        const snapped = getGroupRotationHandleGeometry(p.center, grp);
        rm.setLngLat(snapped.handleLngLat);
      });
      rotateMarkerRef.current = rm;
    } else if (!isRotatingRef.current) {
      rotateMarkerRef.current.setLngLat(handleGeom.handleLngLat);
    }
  }, [plan.center, plan.rackGroups, selectedGroupId, mode.kind]);

  // Sync draggable site exposure markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const currentIds = new Set(plan.markers.map((m) => m.id));

    for (const [id, markerObj] of siteMarkersRef.current.entries()) {
      if (!currentIds.has(id)) {
        markerObj.remove();
        siteMarkersRef.current.delete(id);
      }
    }

    for (const m of plan.markers) {
      const meta = MARKER_META[m.type];
      let existing = siteMarkersRef.current.get(m.id);
      if (!existing) {
        const el = document.createElement('div');
        el.className = 'site-marker-pin';
        el.style.backgroundColor = meta.color;
        el.textContent = meta.shortCode;
        el.title = `${m.label} (drag to move)`;
        existing = new maplibregl.Marker({ element: el, draggable: true })
          .setLngLat(m.lngLat)
          .addTo(map);
        existing.on('dragstart', () => {
          activeMarkerDragIdRef.current = m.id;
        });
        existing.on('drag', () => {
          const ll = existing!.getLngLat();
          onMarkerMove(m.id, [ll.lng, ll.lat]);
        });
        existing.on('dragend', () => {
          activeMarkerDragIdRef.current = null;
          const ll = existing!.getLngLat();
          onMarkerMove(m.id, [ll.lng, ll.lat]);
        });
        siteMarkersRef.current.set(m.id, existing);
      } else {
        if (activeMarkerDragIdRef.current !== m.id) {
          existing.setLngLat(m.lngLat);
        }
        const el = existing.getElement();
        el.title = `${m.label} (drag to move)`;
      }
    }
  }, [plan.markers, onMarkerMove]);

  let modePrompt = '';
  if (mode.kind === 'set-center') modePrompt = 'Click on the map to set the show center.';
  if (mode.kind === 'place-group') {
    modePrompt = `Click on the map to drop a ${plan.strappedConfig.strapLengthFt} ft strapped ${formatShellSize(
      mode.caliber
    )} rack group.`;
  }
  if (mode.kind === 'place-rack') modePrompt = 'Click on the map to place a standalone rack/drum.';
  if (mode.kind === 'place-marker') {
    const label = MARKER_META[mode.markerType as MarkerType]?.label ?? 'marker';
    modePrompt = `Click on the map to place ${label}.`;
  }
  if (mode.kind === 'measure') {
    modePrompt =
      draftMeasurePoints.length === 0
        ? 'Click start point to measure distance in feet.'
        : 'Click end point to finish measurement.';
  }

  return (
    <div className="map-stage">
      <div ref={containerRef} className="map-container" />

      {modePrompt && (
        <div className="mode-banner" role="status">
          <span>{modePrompt}</span>
          <button
            type="button"
            className="mode-banner-cancel"
            onClick={() => onModeChange({ kind: 'pan' })}
          >
            Cancel
          </button>
        </div>
      )}

      <div className="map-status-bar tabular">
        <span>
          Center: {plan.center[1].toFixed(5)}, {plan.center[0].toFixed(5)}
        </span>
        {cursorCoords && (
          <span>
            Cursor: {cursorCoords[1].toFixed(5)}, {cursorCoords[0].toFixed(5)}
          </span>
        )}
        <span>Zoom: {zoom.toFixed(1)}</span>
        <span>Spectator: {distances.spectatorVerticalFt} ft</span>
        {detectedJurisdiction && detectedJurisdiction !== plan.jurisdiction && (
          <button
            type="button"
            className="jurisdiction-hint"
            onClick={() => onSwitchJurisdiction(detectedJurisdiction)}
          >
            Pin is in {detectedJurisdiction}: Switch rules
          </button>
        )}
      </div>
    </div>
  );
});
