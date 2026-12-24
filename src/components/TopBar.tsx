import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Maximize2,
  Menu,
  Ruler,
  Search,
  Tag,
  X,
  ZoomIn,
} from 'lucide-react';
import { BASEMAP_LIST, type BasemapId } from '../data/basemaps';

import type { ShellSize } from '../data/regulations';

export type InteractionMode =
  | { kind: 'pan' }
  | { kind: 'set-center' }
  | { kind: 'place-group'; caliber: ShellSize }
  | { kind: 'place-rack' }
  | { kind: 'place-marker'; markerType: string }
  | { kind: 'measure' };

interface PhotonResult {
  id: string;
  name: string;
  subtitle: string;
  lngLat: [number, number];
}

interface TopBarProps {
  basemap: BasemapId;
  onBasemapChange: (id: BasemapId) => void;
  showLabelsOverlay: boolean;
  onToggleLabels: () => void;
  mode: InteractionMode;
  onModeChange: (mode: InteractionMode) => void;
  onSelectLocation: (lngLat: [number, number], label?: string) => void;
  onFitSite: () => void;
  onZoomToRacks: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

function parseCoordsInput(input: string): [number, number] | null {
  const cleaned = input.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const a = parseFloat(m[1]);
  const b = parseFloat(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // Standard lat, lng order (MA/NH lat ~41-45, lng ~-73 to -70)
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
    return [b, a];
  }
  return null;
}

export function TopBar({
  basemap,
  onBasemapChange,
  showLabelsOverlay,
  onToggleLabels,
  mode,
  onModeChange,
  onSelectLocation,
  onFitSite,
  onZoomToRacks,
  sidebarOpen,
  onToggleSidebar,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PhotonResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3 || parseCoordsInput(trimmed)) {
      setResults([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
          trimmed
        )}&limit=5&lat=42.7&lon=-71.5`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error('Search unavailable');
        const data = (await res.json()) as {
          features?: Array<{
            geometry: { coordinates: [number, number] };
            properties?: {
              name?: string;
              street?: string;
              housenumber?: string;
              city?: string;
              state?: string;
              postcode?: string;
            };
          }>;
        };
        const mapped: PhotonResult[] = (data.features ?? []).map((f, idx) => {
          const p = f.properties ?? {};
          const primary =
            p.name ||
            [p.housenumber, p.street].filter(Boolean).join(' ') ||
            p.city ||
            'Location';
          const sub = [p.city, p.state, p.postcode].filter(Boolean).join(', ');
          return {
            id: `${idx}-${f.geometry.coordinates[0]}-${f.geometry.coordinates[1]}`,
            name: primary,
            subtitle: sub,
            lngLat: [f.geometry.coordinates[0], f.geometry.coordinates[1]],
          };
        });
        setResults(mapped);
        setOpen(true);
      } catch {
        // Ignore aborts and transient network failures
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const coords = parseCoordsInput(query);
    if (coords) {
      onSelectLocation(coords, `${coords[1].toFixed(5)}, ${coords[0].toFixed(5)}`);
      setOpen(false);
      return;
    }
    if (results.length > 0) {
      const first = results[0];
      onSelectLocation(first.lngLat, first.name);
      setQuery(first.name);
      setOpen(false);
    }
  };

  return (
    <header className="topbar">
      <div className="brand-group">
        <span className="brand-mark" aria-hidden="true">
          <Flame size={16} />
        </span>
        <h1 className="brand-title">Show Site Locator</h1>
      </div>

      <button
        type="button"
        className="tool-btn mobile-drawer-btn"
        onClick={onToggleSidebar}
        aria-expanded={sidebarOpen}
      >
        <Menu size={15} />
        <span>{sidebarOpen ? 'Map' : 'Controls'}</span>
      </button>

      <div className="search-wrap" ref={wrapRef}>
        <form onSubmit={handleSubmit}>
          <Search size={14} className="search-icon" aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            placeholder="Search address or paste lat, lng"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim().length >= 3) setOpen(true);
            }}
            onFocus={() => {
              if (results.length > 0) setOpen(true);
            }}
            aria-label="Search address or GPS coordinates"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => {
                setQuery('');
                setResults([]);
                setOpen(false);
              }}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </form>

        {open && (loading || results.length > 0) && (
          <div className="search-results" role="listbox">
            {loading && results.length === 0 && (
              <div className="search-result-btn">Searching locations...</div>
            )}
            {results.map((r) => (
              <button
                key={r.id}
                type="button"
                className="search-result-btn"
                onClick={() => {
                  onSelectLocation(r.lngLat, r.name);
                  setQuery(r.name);
                  setOpen(false);
                }}
              >
                <span>{r.name}</span>
                {r.subtitle && <span className="search-result-sub">{r.subtitle}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="topbar-controls">
        <select
          className="select-compact"
          value={basemap}
          onChange={(e) => onBasemapChange(e.target.value as BasemapId)}
          aria-label="Satellite imagery source"
          title="Select satellite or aerial imagery source"
        >
          {BASEMAP_LIST.map((bm) => (
            <option key={bm.id} value={bm.id} title={bm.label}>
              {bm.shortLabel}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`tool-btn ${showLabelsOverlay ? 'active' : ''}`}
          onClick={onToggleLabels}
          title="Toggle road and place labels"
        >
          <Tag size={14} />
          <span className="tool-label-hide-sm">Labels</span>
        </button>

        <button
          type="button"
          className={`tool-btn ${mode.kind === 'set-center' ? 'active' : ''}`}
          onClick={() =>
            onModeChange(mode.kind === 'set-center' ? { kind: 'pan' } : { kind: 'set-center' })
          }
          title="Click map to relocate show center"
        >
          <Crosshair size={14} />
          <span className="tool-label-hide-sm">Set center</span>
        </button>

        <button
          type="button"
          className={`tool-btn ${mode.kind === 'measure' ? 'active' : ''}`}
          onClick={() =>
            onModeChange(mode.kind === 'measure' ? { kind: 'pan' } : { kind: 'measure' })
          }
          title="Measure distances on the map"
        >
          <Ruler size={14} />
          <span className="tool-label-hide-sm">Measure</span>
        </button>

        <button
          type="button"
          className="tool-btn"
          onClick={onFitSite}
          title="Fit full safety perimeter in view"
        >
          <Maximize2 size={14} />
          <span className="tool-label-hide-sm">Fit site</span>
        </button>

        <button
          type="button"
          className="tool-btn"
          onClick={onZoomToRacks}
          title="Zoom in to inspect 5-shot mortar racks"
        >
          <ZoomIn size={14} />
          <span className="tool-label-hide-sm">Racks</span>
        </button>
      </div>
    </header>
  );
}
