export type Jurisdiction = 'MA' | 'NH';

export type ShellSize = 1.5 | 2 | 2.5 | 3 | 4 | 5 | 6 | 7 | 8 | 10 | 12;

export const SHELL_SIZES: ShellSize[] = [1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12];

/**
 * NFPA 1123 Table 5.1.3.1 angled mortar spectator separation (1/3 offset rule).
 * Values represent minimum separation distance behind angled mortars when tilted
 * away from spectators over the fallout zone.
 */
const ANGLED_SPECTATOR_FT: Record<ShellSize, number> = {
  1.5: 70,
  2: 95,
  2.5: 115,
  3: 140,
  4: 190,
  5: 230,
  6: 280,
  7: 320,
  8: 370,
  10: 460,
  12: 560,
};

export interface SafetyDistances {
  jurisdiction: Jurisdiction;
  shellSize: ShellSize;
  /** Minimum spectator separation radius for vertical mortars (ft). */
  spectatorVerticalFt: number;
  /** Minimum secured diameter of the total display site (ft). */
  securedDiameterFt: number;
  /** Minimum separation to bulk flammable/explosive/toxic storage (ft). */
  specialHazardsFt: number;
  /** Minimum separation to hospitals, nursing homes, and detention facilities (ft). */
  healthCareDetentionFt: number;
  /** Minimum separation to buildings/dwellings and public highways/railroads (ft), NH explicit. */
  buildingsAndRoadsFt: number | null;
  /** Minimum separation to tents/canvas shelters (ft), NH explicit. */
  tentsFt: number | null;
  /** Minimum clearance from overhead power lines, trees, and structures (ft). */
  overheadClearanceFt: number;
  /** Minimum spectator distance for ground display pieces (ft). */
  groundDisplayFt: number | null;
  /** Baseline recommended electrical firing panel distance (ft). */
  firingPanelMinFt: number;
  /** Minimum ready box distance upwind from mortars (ft). */
  readyBoxMinFt: number;
  /** Spectator distance behind angled mortars using 1/3 offset rule (ft). */
  angledSpectatorFt: number;
  /** Additional compliance notes for this jurisdiction and shell size. */
  notes: string[];
}

export function parallelRackMinSpacingIn(maxAdjacentCaliberIn: number): number {
  return maxAdjacentCaliberIn * 2;
}

export function getSafetyDistances(
  jurisdiction: Jurisdiction,
  shellSize: ShellSize
): SafetyDistances {
  const notes: string[] = [];

  if (jurisdiction === 'MA') {
    const spectatorVerticalFt = Math.round(70 * shellSize);
    const securedDiameterFt = spectatorVerticalFt * 2;
    const angledSpectatorFt = ANGLED_SPECTATOR_FT[shellSize];

    if (shellSize === 2.5) {
      notes.push(
        'Verify 2.5 in. angled mortar offset (115 ft plotted) with the local Fire Department / AHJ.'
      );
    }
    if (shellSize > 6) {
      notes.push(
        'NFPA 1123 Sec. 4.6.2 prohibits mortar racks for chain-fused shells larger than 6 in. Use buried mortars, troughs, or sand-filled drums.'
      );
    }
    if (shellSize === 12) {
      notes.push(
        '527 CMR 1.00 Sec. 65.2.8 requires prior written State Fire Marshal approval for shells larger than 12 in.'
      );
    }
    notes.push(
      `Parallel mortar racks require at least ${parallelRackMinSpacingIn(shellSize)} in. (2x mortar ID) separation per 527 CMR 1.00 Sec. 65.2.8 / 65.2.14.`
    );

    return {
      jurisdiction,
      shellSize,
      spectatorVerticalFt,
      securedDiameterFt,
      specialHazardsFt: securedDiameterFt,
      healthCareDetentionFt: securedDiameterFt,
      buildingsAndRoadsFt: null,
      tentsFt: null,
      overheadClearanceFt: 25,
      groundDisplayFt: 75,
      firingPanelMinFt: 75,
      readyBoxMinFt: 25,
      angledSpectatorFt,
      notes,
    };
  }

  // New Hampshire: RSA 160-B / Saf-C 5000 (Table 5017.1 & Saf-C 5017.01) / NFPA 1123-2014
  const spectatorVerticalFt = Math.max(200, Math.round(70 * shellSize));
  const securedDiameterFt =
    shellSize <= 2.5 ? 400 : shellSize === 3 ? 420 : Math.round(140 * shellSize);
  const specialHazardsFt = securedDiameterFt;
  const healthCareDetentionFt = Math.max(500, specialHazardsFt);
  const angledSpectatorFt = Math.max(200, ANGLED_SPECTATOR_FT[shellSize]);

  if (shellSize <= 2.5) {
    notes.push(
      'NH Table 5017.1 enforces a 200 ft minimum audience separation floor (400 ft secured diameter) for 1 in. through 2.5 in. shells.'
    );
  }
  if (shellSize === 3) {
    notes.push(
      'NH Table 5017.1 prints 400 ft for 3 in. secured diameter and special hazards. This planner plots the conservative 420 ft (2x 210 ft) radius.'
    );
  }
  if (shellSize > 6) {
    notes.push(
      'NFPA 1123 Sec. 4.6.2 prohibits mortar racks for chain-fused shells larger than 6 in. Use buried mortars, troughs, or sand-filled drums.'
    );
  }
  notes.push(
    'Saf-C 5017.02(d): At no time shall a mortar be angled toward the audience. Confirm any angled offset with the local fire chief and NH State Fire Marshal.'
  );

  return {
    jurisdiction,
    shellSize,
    spectatorVerticalFt,
    securedDiameterFt,
    specialHazardsFt,
    healthCareDetentionFt,
    buildingsAndRoadsFt: 200,
    tentsFt: 250,
    overheadClearanceFt: 25,
    groundDisplayFt: null,
    firingPanelMinFt: 75,
    readyBoxMinFt: 25,
    angledSpectatorFt,
    notes,
  };
}

export interface PermitChecklistItem {
  id: string;
  title: string;
  detail: string;
  citation: string;
}

export interface JurisdictionInfo {
  code: Jurisdiction;
  name: string;
  shortCode: string;
  nfpaEdition: string;
  leadTimeSummary: string;
  summary: string;
  checklist: PermitChecklistItem[];
}

export const JURISDICTION_INFO: Record<Jurisdiction, JurisdictionInfo> = {
  MA: {
    code: 'MA',
    name: 'Massachusetts',
    shortCode: '527 CMR 1.00 Ch. 65',
    nfpaEdition: 'NFPA 1123 (2018 ed.)',
    leadTimeSummary: 'Submit Form FP-027 to local Fire Dept. at least 20 days prior.',
    summary: '70 ft/in. vertical separation, electrical firing required, 40 in. physical barrier.',
    checklist: [
      {
        id: 'ma-fp027',
        title: 'Form FP-027 & digital site diagram',
        detail: 'Submit to Head of Local Fire Dept. at least 20 days before display. Hand-drawn sketches are not accepted.',
        citation: '527 CMR 1.00 Ch. 65',
      },
      {
        id: 'ma-electrical',
        title: 'Electrical firing only, no reloading',
        detail: 'All supervised public displays must be electrically fired with an approved/decaled firing unit. No mortar reloading.',
        citation: '527 CMR 1.00 Sec. 65.2.11',
      },
      {
        id: 'ma-aluminum',
        title: 'No aluminum mortars',
        detail: 'Aluminum mortar tubes are strictly prohibited in Massachusetts.',
        citation: '527 CMR 1.00 Sec. 65.2.10',
      },
      {
        id: 'ma-barrier',
        title: 'Physical or pre-approved natural barrier',
        detail: 'Audience restrained behind a 40 in. minimum physical barrier (e.g., snow fence) or SFM-approved natural barrier.',
        citation: '527 CMR 1.00 Sec. 65.2.5.1',
      },
      {
        id: 'ma-rack-spacing',
        title: 'Parallel rack spacing (2x mortar ID)',
        detail: 'Separate parallel racks or rows by at least twice the inside diameter of the largest adjacent mortar.',
        citation: '527 CMR 1.00 Sec. 65.2.8 / 65.2.14',
      },
      {
        id: 'ma-anemometer',
        title: 'Portable anemometer & fallout halt',
        detail: 'Keep a portable wind-measuring device on site and halt immediately if winds shift fallout toward spectators.',
        citation: '527 CMR 1.00 Sec. 65.2',
      },
      {
        id: 'ma-search',
        title: 'Post-show & first-light site search',
        detail: 'Search display site immediately after firing and again at first light the next morning for unexploded shells.',
        citation: '527 CMR 1.00 Sec. 65.2.6.1',
      },
      {
        id: 'ma-detail',
        title: 'Fire detail & FAA/USCG notifications',
        detail: 'Arrange municipal fire detail from delivery to cleanup and include FAA/Coast Guard approvals if applicable.',
        citation: '527 CMR 1.00 Sec. 65.2.4 / 65.2.7',
      },
    ],
  },
  NH: {
    code: 'NH',
    name: 'New Hampshire',
    shortCode: 'RSA 160-B / Saf-C 5000',
    nfpaEdition: 'NFPA 1123 (2014 ed.)',
    leadTimeSummary: '15 days prior to municipality; 72-hr copy + insurance to NH SFM.',
    summary: '200 ft min floor (1 to 2.5 in.), 70 ft/in. (3 to 12 in.), 500 ft+ health care.',
    checklist: [
      {
        id: 'nh-permit',
        title: 'Municipal permit application (15 days)',
        detail: 'Submit written display permit application and Saf-C 5029.03 site plan at least 15 days before the display.',
        citation: 'RSA 160-B:7',
      },
      {
        id: 'nh-sfm',
        title: '72-hour State Fire Marshal notice',
        detail: 'Send completed permit and proof of insurance to NH Division of Fire Safety at least 72 hours before display.',
        citation: 'RSA 160-B:7',
      },
      {
        id: 'nh-inspection',
        title: 'Local fire chief site inspection',
        detail: 'Fire chief or fire ward must inspect the site and confirm it is not hazardous to property or persons.',
        citation: 'RSA 160-B:7',
      },
      {
        id: 'nh-angle',
        title: 'Mortars never angled toward audience',
        detail: 'Point all mortars away from spectator areas. Verify any angled-site adjustments with the AHJ.',
        citation: 'Saf-C 5017.02(d)',
      },
      {
        id: 'nh-setbacks',
        title: 'NH minimum exposure setbacks',
        detail: '25 ft overhead utilities/tree drip edge, 200 ft roads/railroads/buildings, 250 ft tents, 500 ft+ health care/detention.',
        citation: 'Saf-C 5017.01',
      },
      {
        id: 'nh-digsafe',
        title: 'Underground utilities (Dig Safe)',
        detail: 'Coordinate underground utility marking when driving stakes, burying mortars, or installing troughs.',
        citation: 'Saf-C 5029.03',
      },
      {
        id: 'nh-dense',
        title: 'Dense pack remote electronic firing',
        detail: 'If using dense pack firing racks, follow remote electronic firing and construction limits.',
        citation: 'Saf-C 5027',
      },
    ],
  },
};

/**
 * Lightweight geographic check for the MA / NH border to offer a quick switch prompt.
 * Returns null if coordinates are outside MA and NH.
 */
export function guessJurisdictionFromCoords(
  lat: number,
  lng: number
): Jurisdiction | null {
  // Approximate MA-NH border latitude across longitudes:
  // West of Merrimack bend (-72.56 to -71.30): ~42.70 to 42.72
  // Along Merrimack River bend toward Newburyport (-71.30 to -70.82): rises smoothly to ~42.87
  let borderLat = 42.705;
  if (lng > -71.32 && lng <= -70.80) {
    const t = (lng - -71.32) / (-70.80 - -71.32);
    borderLat = 42.705 + t * 0.165;
  } else if (lng > -70.80) {
    borderLat = 42.87;
  }

  // New Hampshire bounds
  if (lat >= borderLat && lat <= 45.32 && lng >= -72.56 && lng <= -70.60) {
    return 'NH';
  }
  // Massachusetts bounds
  if (lat >= 41.20 && lat < borderLat && lng >= -73.51 && lng <= -69.92) {
    return 'MA';
  }
  return null;
}

export function formatShellSize(size: ShellSize): string {
  return Number.isInteger(size) ? `${size}"` : `${size}"`;
}
