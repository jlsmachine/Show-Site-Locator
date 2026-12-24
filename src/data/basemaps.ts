export type BasemapId = 'esri' | 'massgis' | 'nhgranit' | 'usgs';

export interface BasemapDefinition {
  id: BasemapId;
  label: string;
  shortLabel: string;
  attribution: string;
  tiles: string[];
  tileSize: number;
  minzoom: number;
  maxzoom: number;
  /** When true, Esri World Imagery is rendered beneath so border/zoomed-out regions stay covered. */
  overlayOnEsri: boolean;
}

export const ESRI_WORLD_IMAGERY_TILES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
];

export const ESRI_LABELS_TILES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
];

export const BASEMAPS: Record<BasemapId, BasemapDefinition> = {
  esri: {
    id: 'esri',
    label: 'Esri Satellite',
    shortLabel: 'Esri',
    attribution: 'Esri, Maxar, Earthstar Geographics, GIS User Community',
    tiles: ESRI_WORLD_IMAGERY_TILES,
    tileSize: 256,
    minzoom: 0,
    maxzoom: 19,
    overlayOnEsri: false,
  },
  massgis: {
    id: 'massgis',
    label: 'MassGIS 2023 (6 in. MA)',
    shortLabel: 'MassGIS 2023',
    attribution: 'MassGIS (2023 15 cm Ortho) / Esri',
    tiles: [
      'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/orthos2023/MapServer/tile/{z}/{y}/{x}',
    ],
    tileSize: 256,
    minzoom: 0,
    maxzoom: 20,
    overlayOnEsri: true,
  },
  nhgranit: {
    id: 'nhgranit',
    label: 'NH GRANIT (6 in. NH)',
    shortLabel: 'NH GRANIT',
    attribution: 'NH GRANIT (2021-2022 6 in. RGB) / Esri',
    tiles: [
      'https://nhgeodata.unh.edu/image/rest/services/ImageServices/NH_2021_2022_6in_RGB/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image',
    ],
    tileSize: 256,
    minzoom: 12,
    maxzoom: 21,
    overlayOnEsri: true,
  },
  usgs: {
    id: 'usgs',
    label: 'USGS Aerial',
    shortLabel: 'USGS',
    attribution: 'U.S. Geological Survey | The National Map',
    tiles: [
      'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    ],
    tileSize: 256,
    minzoom: 0,
    maxzoom: 16,
    overlayOnEsri: false,
  },
};

export const BASEMAP_LIST: BasemapDefinition[] = [
  BASEMAPS.esri,
  BASEMAPS.massgis,
  BASEMAPS.nhgranit,
  BASEMAPS.usgs,
];
