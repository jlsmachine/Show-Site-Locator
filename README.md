# Show Site Locator

Interactive, local-first fireworks show shoot-site planning web app tailored for **Massachusetts (`527 CMR 1.00 Ch. 65` / NFPA 1123-2018)** and **New Hampshire (`RSA 160-B` / `Saf-C 5000` / NFPA 1123-2014)**.

> **Compliance Notice:** This application is a site-planning aid only. Final display site approval, separation distances, barriers, and firing procedures rest with the local Authority Having Jurisdiction (AHJ), Fire Chief, and State Fire Marshal.

## Features

- **MA & NH Safety Distance Rings (Geodesic, feet)**
  - **Massachusetts (`527 CMR 1.00 Ch. 65` / NFPA 1123-2018):** 70 ft/in. vertical spectator separation, 2x special hazards/health care/detention radius, 25 ft overhead/tree buffer, parallel mortar rack spacing validation (2x largest adjacent mortar ID), and 1/3 angled mortar fallout shift.
  - **New Hampshire (`RSA 160-B` / `Saf-C 5000` Table 5017.1 & `Saf-C 5017.01` / NFPA 1123-2014):** 200 ft minimum audience separation floor for 1 in. to 2.5 in. shells (scaling at 70 ft/in. for 3 in. to 12 in.), 200 ft buildings/highways/railroads, 250 ft tents/shelters, 500 ft+ health care/detention, and 25 ft overhead utilities/tree drip edge.
- **High-Resolution Satellite & Aerial Imagery (No API Keys Required)**
  - **Esri World Imagery** (global default)
  - **MassGIS 2023 Aerial Orthoimagery** (15 cm / 6 in. leaf-off across Massachusetts)
  - **NH GRANIT 2021-2022 Orthoimagery** (6 in. leaf-off across New Hampshire)
  - **USGS The National Map** (public-domain fallback)
  - Optional road/place labels overlay and free address/GPS search (Photon geocoder + direct `lat, lng` paste)
- **Relocatable Show Center & Max Shell Size**
  - Drag the center crosshair on the map, click **Set center**, or enter exact GPS coordinates. Lock the center once set.
  - Select max shell size from **1.5" to 12"**, or auto-match the largest placed rack.
- **True-Scale 5-Shot Mortar Rack Overlays**
  - Auto-generate configurable arrays of commercial 5-shot mortar racks (`2.5"`, `3"` spaced or tight, `4"`, `5"`, `6"`) plus `24"` sand drums for `>6"` shells (NFPA 1123 Sec. 4.6.2).
  - Drag individual racks directly on the map, adjust rotation/dimensions/offsets, and view individual mortar tubes at high zoom.
  - Live overlap checks and MA `2x mortar ID` parallel rack spacing validation.
- **Clearance Markers, Measurements & Permit Export**
  - Draggable markers for Firing Panel (75 ft min), Ready Box (25 ft min), Overhead/Trees (25 ft min), Spectators, Buildings/Roads, and Special Hazards with live Pass/Check status.
  - Multi-click distance & bearing measurement tool.
  - Export high-resolution **PNG site diagrams** (with graphic scale bar in feet and rotated north arrow) and **2-page Letter Landscape PDF permit packets** (map + rack schedule + marker audit + state permit checklist).
  - Save and reload plans locally as `.json` files (auto-saved to `localStorage`).

## Local Development

```bash
npm install
npm run dev       # Start local Vite dev server
npm test          # Run domain & geometry unit tests (Vitest)
npm run build     # Type-check and build production bundle to dist/
npm run cf:dry-run # Validate Cloudflare Workers Static Assets packaging
```

## Deploying to Cloudflare via GitHub

This project is configured for **Cloudflare Workers Static Assets** via `wrangler.jsonc`:

```jsonc
{
  "name": "show-site-locator",
  "compatibility_date": "2026-12-24",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application"
  }
}
```

To connect Cloudflare to this GitHub repository for automatic builds:

1. Open the **Cloudflare Dashboard** -> **Workers & Pages** -> **Create**.
2. Choose **Import a repository** and select `jlsmachine/Show-Site-Locator`.
3. Configure the build settings:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Production branch:** `main`
4. Click **Save and Deploy**. Cloudflare will build `dist/` and serve it globally via Workers Static Assets on every push to `main`.

## Regulatory References

- **Massachusetts:** 527 CMR 1.00 Chapter 65 (2021 NFPA 1 / 2018 NFPA 1123), Form FP-027
- **New Hampshire:** RSA 160-B, Saf-C 5000 (Saf-C 5017.01, Saf-C 5017.02 Table 5017.1, Saf-C 5029.03; 2014 NFPA 1123)
