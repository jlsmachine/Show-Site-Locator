import { jsPDF } from 'jspdf';
import { getAllEffectiveRacks, MARKER_META, type SitePlanState } from '../data/planSchema';
import {
  JURISDICTION_INFO,
  formatShellSize,
  getSafetyDistances,
} from '../data/regulations';
import { getRackStats, validateRackSpacing } from '../data/racks';
import {
  bearingDegrees,
  distanceFeet,
  distanceToNearestRackFt,
  feetPerPixel,
} from '../geo/geometry';

export interface MapSnapshotMeta {
  dataUrl: string;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  zoom: number;
  bearing: number;
  center: [number, number];
}

function chooseScaleBarFeet(ftPerCssPx: number, maxBarPx = 140): { feet: number; px: number } {
  const targetMaxFt = ftPerCssPx * maxBarPx;
  const candidates = [5, 10, 20, 25, 50, 100, 150, 200, 250, 400, 500, 750, 1000, 1500, 2000];
  let chosen = candidates[0];
  for (const c of candidates) {
    if (c <= targetMaxFt) chosen = c;
  }
  return {
    feet: chosen,
    px: Math.max(24, chosen / ftPerCssPx),
  };
}

function sanitizeFileName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'show-site-diagram'
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load map snapshot image.'));
    img.src = src;
  });
}

function drawNorthArrowCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  mapBearingDeg: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(15, 20, 26, 0.85)';
  ctx.strokeStyle = 'rgba(237, 242, 247, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.rotate((-mapBearingDeg * Math.PI) / 180);

  // North arrow triangle (top)
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.68);
  ctx.lineTo(radius * 0.28, radius * 0.14);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#EDF2F7';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.68);
  ctx.lineTo(-radius * 0.28, radius * 0.14);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#EDF2F7';
  ctx.font = `700 ${Math.round(radius * 0.42)}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, radius * 0.46);
  ctx.restore();
}

export async function exportPngDiagram(
  plan: SitePlanState,
  snap: MapSnapshotMeta
): Promise<void> {
  const distances = getSafetyDistances(plan.jurisdiction, plan.maxShellSize);
  const info = JURISDICTION_INFO[plan.jurisdiction];
  const stats = getRackStats(plan.racks, plan.rackGroups);
  const mapImg = await loadImage(snap.dataUrl);

  const headerH = 88;
  const footerH = 74;
  const width = Math.max(1200, mapImg.width);
  const scale = width / mapImg.width;
  const mapDrawH = Math.round(mapImg.height * scale);
  const height = headerH + mapDrawH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Background
  ctx.fillStyle = '#0F141A';
  ctx.fillRect(0, 0, width, height);

  // Header
  ctx.fillStyle = '#121820';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, headerH - 3, width, 3);

  ctx.fillStyle = '#EDF2F7';
  ctx.font = '700 28px Inter, system-ui, sans-serif';
  ctx.fillText(plan.siteName || 'Show Site Diagram', 24, 38);

  ctx.fillStyle = '#A5B4C7';
  ctx.font = '500 16px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${info.name} (${info.shortCode} / ${info.nfpaEdition})  |  Max Shell: ${formatShellSize(
      plan.maxShellSize
    )}  |  Spectator Radius: ${distances.spectatorVerticalFt} ft  |  Special Hazards: ${
      distances.specialHazardsFt
    } ft`,
    24,
    66
  );

  // Right header metadata
  ctx.textAlign = 'right';
  ctx.fillStyle = '#EDF2F7';
  ctx.font = '600 16px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${plan.center[1].toFixed(6)}, ${plan.center[0].toFixed(6)}`,
    width - 24,
    38
  );
  ctx.fillStyle = '#A5B4C7';
  ctx.font = '400 15px Inter, system-ui, sans-serif';
  const datePart = plan.showDate ? `Show: ${plan.showDate}` : 'Date: TBD';
  const opPart = plan.operatorName ? `Operator: ${plan.operatorName}` : 'Operator: TBD';
  ctx.fillText(`${datePart}  |  ${opPart}`, width - 24, 66);
  ctx.textAlign = 'left';

  // Map image
  ctx.drawImage(mapImg, 0, headerH, width, mapDrawH);

  // North arrow overlay
  drawNorthArrowCanvas(ctx, width - 58, headerH + 58, 34, snap.bearing);

  // Accurate graphic scale bar in feet
  const ftPerCss = feetPerPixel(snap.center[1], snap.zoom);
  const pxScaleFactor = width / Math.max(1, snap.cssWidth);
  const bar = chooseScaleBarFeet(ftPerCss, 150);
  const barDrawPx = bar.px * pxScaleFactor;
  const bx = 24;
  const by = headerH + mapDrawH - 32;

  ctx.fillStyle = 'rgba(15, 20, 26, 0.86)';
  ctx.fillRect(bx - 10, by - 26, barDrawPx + 20, 42);
  ctx.strokeStyle = '#EDF2F7';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barDrawPx, by);
  ctx.moveTo(bx, by - 7);
  ctx.lineTo(bx, by + 5);
  ctx.moveTo(bx + barDrawPx, by - 7);
  ctx.lineTo(bx + barDrawPx, by + 5);
  ctx.stroke();

  ctx.fillStyle = '#EDF2F7';
  ctx.font = '600 14px Inter, system-ui, sans-serif';
  ctx.fillText(`${bar.feet} ft`, bx, by - 10);

  // Footer legend + disclaimer
  ctx.fillStyle = '#121820';
  ctx.fillRect(0, headerH + mapDrawH, width, footerH);

  const legendItems = [
    { color: '#F59E0B', text: `Spectator (${distances.spectatorVerticalFt} ft)` },
    { color: '#EF4444', text: `Special Hazards (${distances.specialHazardsFt} ft)` },
    ...(plan.angledEnabled
      ? [
          {
            color: '#10B981',
            text: `Angled Fallout (${distances.angledSpectatorFt} ft rear)`,
          },
        ]
      : []),
    ...(plan.jurisdiction === 'NH'
      ? [
          { color: '#A78BFA', text: `Health Care (${distances.healthCareDetentionFt} ft)` },
          { color: '#38BDF8', text: 'Roads/Bldgs (200 ft)' },
        ]
      : []),
  ];

  let lx = 24;
  const ly = headerH + mapDrawH + 26;
  ctx.font = '500 14px Inter, system-ui, sans-serif';
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.fillRect(lx, ly - 10, 12, 12);
    ctx.fillStyle = '#EDF2F7';
    ctx.fillText(item.text, lx + 18, ly);
    lx += ctx.measureText(item.text).width + 42;
  }

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 13px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Groups: ${stats.totalGroups}  |  Racks: ${stats.totalRacks} (${stats.totalShots} shots)  |  Planning reference only. Final site approval rests with the local AHJ / Fire Chief / State Fire Marshal.`,
    24,
    headerH + mapDrawH + 54
  );

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${sanitizeFileName(plan.siteName)}-shoot-site.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function exportPdfDiagram(
  plan: SitePlanState,
  snap: MapSnapshotMeta
): Promise<void> {
  const distances = getSafetyDistances(plan.jurisdiction, plan.maxShellSize);
  const info = JURISDICTION_INFO[plan.jurisdiction];
  const stats = getRackStats(plan.racks, plan.rackGroups);
  const spacingIssues = validateRackSpacing(plan.racks, plan.jurisdiction, plan.rackGroups);
  const effectiveRacks = getAllEffectiveRacks(plan);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'in',
    format: 'letter',
  });

  const pageW = 11;
  const pageH = 8.5;
  const margin = 0.4;

  // PAGE 1: Site Diagram Map
  doc.setFillColor(18, 24, 32);
  doc.rect(0, 0, pageW, 0.9, 'F');
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 0.87, pageW, 0.03, 'F');

  doc.setTextColor(237, 242, 247);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(plan.siteName || 'Show Site Diagram', margin, 0.36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(180, 194, 210);
  doc.text(
    `${info.name} | ${info.shortCode} (${info.nfpaEdition}) | Max Shell: ${formatShellSize(
      plan.maxShellSize
    )} | Center: ${plan.center[1].toFixed(6)}, ${plan.center[0].toFixed(6)}`,
    margin,
    0.64
  );

  doc.setTextColor(237, 242, 247);
  doc.text(
    `Date: ${plan.showDate || 'TBD'}  |  Operator: ${plan.operatorName || 'TBD'}`,
    pageW - margin,
    0.36,
    { align: 'right' }
  );
  doc.setTextColor(180, 194, 210);
  doc.text(
    `Groups: ${stats.totalGroups}  |  Racks: ${stats.totalRacks} (${stats.totalShots} shots)`,
    pageW - margin,
    0.64,
    { align: 'right' }
  );

  // Map box fitted preserving aspect ratio
  const boxX = margin;
  const boxY = 1.05;
  const boxW = pageW - margin * 2;
  const boxH = 6.2;
  const imgAspect = snap.width / Math.max(1, snap.height);
  let drawW = boxW;
  let drawH = drawW / imgAspect;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = drawH * imgAspect;
  }
  const drawX = boxX + (boxW - drawW) / 2;
  const drawY = boxY + (boxH - drawH) / 2;

  doc.setDrawColor(40, 50, 62);
  doc.setLineWidth(0.01);
  doc.rect(drawX, drawY, drawW, drawH);
  doc.addImage(snap.dataUrl, 'PNG', drawX, drawY, drawW, drawH);

  // Scale bar overlay inside bottom-left of map
  const ftPerCss = feetPerPixel(snap.center[1], snap.zoom);
  const bar = chooseScaleBarFeet(ftPerCss, 130);
  const inchesPerCssPx = drawW / Math.max(1, snap.cssWidth);
  const barWIn = bar.px * inchesPerCssPx;
  const sbX = drawX + 0.16;
  const sbY = drawY + drawH - 0.22;

  doc.setFillColor(15, 20, 26);
  doc.rect(sbX - 0.08, sbY - 0.22, barWIn + 0.16, 0.3, 'F');
  doc.setDrawColor(237, 242, 247);
  doc.setLineWidth(0.02);
  doc.line(sbX, sbY, sbX + barWIn, sbY);
  doc.line(sbX, sbY - 0.05, sbX, sbY + 0.04);
  doc.line(sbX + barWIn, sbY - 0.05, sbX + barWIn, sbY + 0.04);
  doc.setTextColor(237, 242, 247);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`${bar.feet} ft`, sbX, sbY - 0.08);

  // Simple North arrow badge top-right
  const naX = drawX + drawW - 0.36;
  const naY = drawY + 0.36;
  doc.setFillColor(15, 20, 26);
  doc.circle(naX, naY, 0.22, 'F');
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.015);
  doc.circle(naX, naY, 0.22, 'S');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(10);
  doc.text('N', naX, naY - 0.02, { align: 'center' });
  doc.setFontSize(6.5);
  doc.setTextColor(210, 220, 232);
  doc.text(`${Math.round(snap.bearing)} deg`, naX, naY + 0.12, { align: 'center' });

  // Bottom summary bar
  const sumY = 7.42;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, sumY, pageW - margin * 2, 0.62, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    `Spectator Vertical: ${distances.spectatorVerticalFt} ft   |   Secured Diameter: ${distances.securedDiameterFt} ft   |   Special Hazards: ${distances.specialHazardsFt} ft   |   Overhead/Trees: ${distances.overheadClearanceFt} ft   |   Firing Panel: ${distances.firingPanelMinFt} ft+   |   Ready Box: ${distances.readyBoxMinFt} ft+`,
    margin + 0.12,
    sumY + 0.24
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  const nhExtra =
    plan.jurisdiction === 'NH'
      ? `NH Saf-C 5017.01 minimums: Buildings/Roads 200 ft | Tents 250 ft | Health Care/Detention ${distances.healthCareDetentionFt} ft. `
      : '';
  doc.text(
    `${nhExtra}Planning reference only. Final site approval rests with the local AHJ / Fire Chief / State Fire Marshal.`,
    margin + 0.12,
    sumY + 0.46
  );

  // PAGE 2: Rack Schedule, Exposure Audit, Measurements, Checklist
  doc.addPage('letter', 'landscape');

  doc.setFillColor(18, 24, 32);
  doc.rect(0, 0, pageW, 0.62, 'F');
  doc.setTextColor(237, 242, 247);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${plan.siteName || 'Show Site'} - Permit Support Schedule`, margin, 0.39);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${info.name} (${info.shortCode})`, pageW - margin, 0.39, { align: 'right' });

  let y = 0.92;
  const colLeftW = 4.95;
  const colRightX = margin + colLeftW + 0.3;

  // Left column: Strapped Groups & Standalone Rack Schedule
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Mortar Rack Groups & Standalone Racks', margin, y);
  y += 0.2;

  doc.setFontSize(8.2);
  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y - 0.12, colLeftW, 0.22, 'F');
  doc.text('Label', margin + 0.06, y + 0.03);
  doc.text('Caliber', margin + 1.0, y + 0.03);
  doc.text('Config / Shots', margin + 1.65, y + 0.03);
  doc.text('Strap / Gap', margin + 2.8, y + 0.03);
  doc.text('Offset (E, N ft)', margin + 3.7, y + 0.03);
  y += 0.22;

  doc.setFont('helvetica', 'normal');
  let rowIdx = 0;
  for (const g of plan.rackGroups.slice(0, 10)) {
    if (rowIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 0.12, colLeftW, 0.2, 'F');
    }
    doc.text(g.label, margin + 0.06, y + 0.02);
    doc.text(formatShellSize(g.caliber), margin + 1.0, y + 0.02);
    doc.text(`${g.rackCount}x5 (${g.rackCount * g.shotsPerRack})`, margin + 1.65, y + 0.02);
    doc.text(`${g.strapLengthFt} ft / ${g.gapIn}"`, margin + 2.8, y + 0.02);
    doc.text(`${g.offsetEastFt.toFixed(1)}, ${g.offsetNorthFt.toFixed(1)}`, margin + 3.7, y + 0.02);
    y += 0.2;
    rowIdx++;
  }
  const maxStandaloneShown = Math.min(plan.racks.length, Math.max(4, 14 - rowIdx));
  for (let i = 0; i < maxStandaloneShown; i++) {
    const r = plan.racks[i];
    if (rowIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 0.12, colLeftW, 0.2, 'F');
    }
    doc.text(r.label, margin + 0.06, y + 0.02);
    doc.text(formatShellSize(r.caliber), margin + 1.0, y + 0.02);
    doc.text(`${r.kind === 'drum' ? 'Drum' : 'Rack'} (${r.shots})`, margin + 1.65, y + 0.02);
    doc.text(`${r.lengthIn} x ${r.widthIn}"`, margin + 2.8, y + 0.02);
    doc.text(`${r.offsetEastFt.toFixed(1)}, ${r.offsetNorthFt.toFixed(1)}`, margin + 3.7, y + 0.02);
    y += 0.2;
    rowIdx++;
  }
  if (plan.racks.length > maxStandaloneShown) {
    doc.setTextColor(100, 116, 139);
    doc.text(
      `+ ${plan.racks.length - maxStandaloneShown} additional standalone racks (see saved JSON plan).`,
      margin + 0.06,
      y + 0.04
    );
    y += 0.22;
    doc.setTextColor(15, 23, 42);
  }
  if (spacingIssues.length > 0) {
    y += 0.08;
    doc.setTextColor(180, 83, 9);
    doc.setFont('helvetica', 'bold');
    doc.text(`Spacing flags (${spacingIssues.length}):`, margin, y);
    doc.setFont('helvetica', 'normal');
    y += 0.17;
    for (const iss of spacingIssues.slice(0, 3)) {
      doc.text(iss.message, margin + 0.06, y);
      y += 0.16;
    }
    doc.setTextColor(15, 23, 42);
  }

  // Markers Audit
  y += 0.25;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Site Exposure & Marker Distances', margin, y);
  y += 0.2;
  doc.setFontSize(8.5);
  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y - 0.12, colLeftW, 0.22, 'F');
  doc.text('Marker', margin + 0.06, y + 0.03);
  doc.text('Type', margin + 1.8, y + 0.03);
  doc.text('Nearest Rack', margin + 3.15, y + 0.03);
  doc.text('Status', margin + 4.2, y + 0.03);
  y += 0.22;

  doc.setFont('helvetica', 'normal');
  if (plan.markers.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No site exposure markers placed.', margin + 0.06, y + 0.02);
    doc.setTextColor(15, 23, 42);
    y += 0.22;
  } else {
    for (const m of plan.markers.slice(0, 10)) {
      const dFt = distanceToNearestRackFt(plan.center, effectiveRacks, m.lngLat);
      let req = 0;
      if (m.type === 'firing-panel') req = distances.firingPanelMinFt;
      if (m.type === 'ready-box') req = distances.readyBoxMinFt;
      if (m.type === 'overhead') req = distances.overheadClearanceFt;
      if (m.type === 'spectator') {
        req = plan.angledEnabled
          ? distances.angledSpectatorFt
          : distances.spectatorVerticalFt;
      }
      if (m.type === 'building') req = distances.buildingsAndRoadsFt ?? 0;
      if (m.type === 'hazard') req = distances.specialHazardsFt;

      const pass = req === 0 || dFt >= req;
      doc.text(m.label, margin + 0.06, y + 0.02);
      doc.text(MARKER_META[m.type].label, margin + 1.8, y + 0.02);
      doc.text(`${Math.round(dFt)} ft`, margin + 3.15, y + 0.02);
      doc.setTextColor(pass ? 5 : 185, pass ? 120 : 28, pass ? 87 : 28);
      doc.text(req === 0 ? 'Ref' : pass ? 'PASS' : `CHECK (<${req})`, margin + 4.2, y + 0.02);
      doc.setTextColor(15, 23, 42);
      y += 0.2;
    }
  }

  // Measurements
  if (plan.measurements.length > 0 && y < pageH - 0.9) {
    y += 0.22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Recorded Measurements', margin, y);
    y += 0.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    for (const seg of plan.measurements.slice(0, 6)) {
      let total = 0;
      for (let i = 1; i < seg.points.length; i++) {
        total += distanceFeet(seg.points[i - 1], seg.points[i]);
      }
      const brg =
        seg.points.length >= 2
          ? Math.round(bearingDegrees(seg.points[0], seg.points[seg.points.length - 1]))
          : 0;
      doc.text(`${seg.label}: ${Math.round(total)} ft (bearing ${brg} deg)`, margin + 0.06, y);
      y += 0.18;
    }
  }

  // Right column: Permit Checklist & Notes
  let ry = 0.92;
  const colRightW = pageW - colRightX - margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${info.name} Permit Checklist`, colRightX, ry);
  ry += 0.22;

  for (const item of info.checklist) {
    doc.setDrawColor(100, 116, 139);
    doc.rect(colRightX, ry - 0.1, 0.13, 0.13);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(`${item.title} (${item.citation})`, colRightX + 0.2, ry);
    ry += 0.15;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    const lines = doc.splitTextToSize(item.detail, colRightW - 0.22) as string[];
    doc.text(lines, colRightX + 0.2, ry);
    ry += lines.length * 0.135 + 0.1;
  }

  if (plan.notes.trim()) {
    ry += 0.12;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Site Notes', colRightX, ry);
    ry += 0.18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    const noteLines = doc.splitTextToSize(plan.notes.trim(), colRightW) as string[];
    doc.text(noteLines.slice(0, 10), colRightX, ry);
  }

  doc.save(`${sanitizeFileName(plan.siteName)}-permit-packet.pdf`);
}
