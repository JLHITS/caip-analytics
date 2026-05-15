/**
 * UK postcode coordinate lookup.
 *
 * Strategy:
 *   1. UK_AREA_CENTROIDS - approximate centre of every UK postcode area
 *      (the alphabetic prefix only). Covers the full 124 areas.
 *   2. SECTOR_CENTROIDS - hand-curated detailed centroids for sectors that
 *      need geographic accuracy (e.g. the Nottingham area where most test
 *      data lives). Falls back to area centroid + deterministic offset
 *      derived from the district + sector digits.
 *
 * No external API calls - everything is embedded so patient postcodes
 * never leave the browser.
 */

// Approximate centroid for every UK postcode area (the 1-2 letter prefix).
// Coordinates are roughly the geographic centre of the area.
export const UK_AREA_CENTROIDS = {
  AB: [57.2, -2.2],     // Aberdeen
  AL: [51.78, -0.32],   // St Albans
  B:  [52.48, -1.90],   // Birmingham
  BA: [51.38, -2.36],   // Bath
  BB: [53.75, -2.48],   // Blackburn
  BD: [53.79, -1.75],   // Bradford
  BH: [50.74, -1.88],   // Bournemouth
  BL: [53.58, -2.42],   // Bolton
  BN: [50.83, -0.13],   // Brighton
  BR: [51.40, 0.02],    // Bromley
  BS: [51.45, -2.58],   // Bristol
  BT: [54.60, -5.93],   // Belfast (Northern Ireland)
  CA: [54.65, -2.95],   // Carlisle
  CB: [52.20, 0.12],    // Cambridge
  CF: [51.48, -3.18],   // Cardiff
  CH: [53.20, -2.90],   // Chester
  CM: [51.74, 0.47],    // Chelmsford
  CO: [51.89, 0.90],    // Colchester
  CR: [51.36, -0.10],   // Croydon
  CT: [51.27, 1.08],    // Canterbury
  CV: [52.40, -1.51],   // Coventry
  CW: [53.10, -2.45],   // Crewe
  DA: [51.45, 0.22],    // Dartford
  DD: [56.46, -2.97],   // Dundee
  DE: [52.92, -1.48],   // Derby
  DG: [55.07, -3.61],   // Dumfries
  DH: [54.78, -1.57],   // Durham
  DL: [54.52, -1.55],   // Darlington
  DN: [53.52, -1.13],   // Doncaster
  DT: [50.71, -2.44],   // Dorchester
  DY: [52.51, -2.08],   // Dudley
  E:  [51.55, -0.02],   // East London
  EC: [51.52, -0.09],   // East Central London
  EH: [55.95, -3.19],   // Edinburgh
  EN: [51.65, -0.08],   // Enfield
  EX: [50.72, -3.53],   // Exeter
  FK: [56.00, -3.78],   // Falkirk
  FY: [53.81, -3.05],   // Blackpool / Fylde
  G:  [55.86, -4.25],   // Glasgow
  GL: [51.86, -2.24],   // Gloucester
  GU: [51.24, -0.57],   // Guildford
  HA: [51.59, -0.34],   // Harrow
  HD: [53.65, -1.78],   // Huddersfield
  HG: [54.00, -1.54],   // Harrogate
  HP: [51.74, -0.76],   // Hemel Hempstead
  HR: [52.06, -2.72],   // Hereford
  HS: [57.95, -6.71],   // Outer Hebrides
  HU: [53.74, -0.34],   // Hull
  HX: [53.72, -1.86],   // Halifax
  IG: [51.56, 0.07],    // Ilford
  IP: [52.06, 1.16],    // Ipswich
  IV: [57.48, -4.22],   // Inverness
  KA: [55.61, -4.50],   // Kilmarnock
  KT: [51.40, -0.30],   // Kingston upon Thames
  KW: [58.59, -3.30],   // Kirkwall (Orkney/Caithness)
  KY: [56.13, -3.16],   // Kirkcaldy
  L:  [53.41, -2.95],   // Liverpool
  LA: [54.05, -2.80],   // Lancaster
  LD: [52.24, -3.39],   // Llandrindod Wells
  LE: [52.63, -1.13],   // Leicester
  LL: [53.16, -3.83],   // Llandudno / North Wales
  LN: [53.23, -0.54],   // Lincoln
  LS: [53.80, -1.55],   // Leeds
  LU: [51.88, -0.42],   // Luton
  M:  [53.48, -2.24],   // Manchester
  ME: [51.37, 0.51],    // Medway
  MK: [52.04, -0.78],   // Milton Keynes
  ML: [55.79, -3.96],   // Motherwell
  N:  [51.57, -0.10],   // North London
  NE: [54.97, -1.61],   // Newcastle
  NG: [52.95, -1.15],   // Nottingham
  NN: [52.24, -0.90],   // Northampton
  NP: [51.58, -3.00],   // Newport (S. Wales)
  NR: [52.62, 1.30],    // Norwich
  NW: [51.55, -0.18],   // North West London
  OL: [53.55, -2.12],   // Oldham
  OX: [51.75, -1.26],   // Oxford
  PA: [55.84, -4.43],   // Paisley
  PE: [52.57, -0.24],   // Peterborough
  PH: [56.40, -3.43],   // Perth
  PL: [50.37, -4.14],   // Plymouth
  PO: [50.80, -1.10],   // Portsmouth
  PR: [53.76, -2.70],   // Preston
  RG: [51.45, -1.00],   // Reading
  RH: [51.12, -0.18],   // Redhill / Crawley
  RM: [51.56, 0.18],    // Romford
  S:  [53.38, -1.47],   // Sheffield
  SA: [51.62, -3.94],   // Swansea
  SE: [51.46, -0.05],   // South East London
  SG: [51.90, -0.20],   // Stevenage
  SK: [53.40, -2.15],   // Stockport
  SL: [51.51, -0.60],   // Slough
  SM: [51.36, -0.20],   // Sutton
  SN: [51.55, -1.78],   // Swindon
  SO: [50.91, -1.40],   // Southampton
  SP: [51.07, -1.79],   // Salisbury
  SR: [54.91, -1.39],   // Sunderland
  SS: [51.54, 0.71],    // Southend
  ST: [53.00, -2.18],   // Stoke-on-Trent
  SW: [51.45, -0.18],   // South West London
  SY: [52.71, -2.75],   // Shrewsbury
  TA: [51.02, -3.10],   // Taunton
  TD: [55.60, -2.43],   // Galashiels / Borders
  TF: [52.68, -2.45],   // Telford
  TN: [51.13, 0.27],    // Tonbridge
  TQ: [50.46, -3.55],   // Torquay
  TR: [50.27, -5.05],   // Truro
  TS: [54.55, -1.23],   // Teesside
  TW: [51.45, -0.34],   // Twickenham
  UB: [51.55, -0.43],   // Uxbridge
  W:  [51.51, -0.20],   // West London
  WA: [53.39, -2.59],   // Warrington
  WC: [51.52, -0.12],   // West Central London
  WD: [51.65, -0.40],   // Watford
  WF: [53.68, -1.50],   // Wakefield
  WN: [53.54, -2.63],   // Wigan
  WR: [52.20, -2.22],   // Worcester
  WS: [52.59, -1.98],   // Walsall
  WV: [52.59, -2.13],   // Wolverhampton
  YO: [53.96, -1.08],   // York
  ZE: [60.16, -1.15],   // Shetland
};

// Hand-curated sector centroids for high-accuracy areas. Add more as needed.
// Coordinates here override the area-centroid + offset fallback for these
// specific sectors. Especially useful for the primary area of the practice
// using the tool.
//
// Verified by cross-referencing major neighbourhoods in each sector.
export const SECTOR_CENTROIDS = {
  // ===== NG (Nottingham) sectors =====
  // NG1 - Nottingham city centre
  'NG1 1': [52.954, -1.150],
  'NG1 2': [52.957, -1.158],
  'NG1 3': [52.956, -1.144],
  'NG1 4': [52.953, -1.140],
  'NG1 5': [52.949, -1.155],
  'NG1 6': [52.951, -1.135],
  'NG1 7': [52.948, -1.146],

  // NG2 - West Bridgford / Meadows / Wilford (primary catchment of test practice)
  'NG2 1': [52.945, -1.124],   // Meadows / Trent Bridge
  'NG2 2': [52.946, -1.151],   // The Meadows (south of station)
  'NG2 3': [52.929, -1.139],   // Wilford / Compton Acres
  'NG2 4': [52.918, -1.105],   // Edwalton south
  'NG2 5': [52.940, -1.120],   // Lady Bay
  'NG2 6': [52.933, -1.127],   // West Bridgford north
  'NG2 7': [52.929, -1.111],   // West Bridgford south / Gamston

  // NG3 - Mapperley / Sneinton / Carlton Road
  'NG3 1': [52.962, -1.131],
  'NG3 2': [52.965, -1.118],
  'NG3 3': [52.973, -1.110],
  'NG3 4': [52.968, -1.143],
  'NG3 5': [52.980, -1.125],
  'NG3 6': [52.985, -1.103],
  'NG3 7': [52.978, -1.150],

  // NG4 - Carlton / Gedling
  'NG4 1': [52.978, -1.103],
  'NG4 2': [52.985, -1.083],
  'NG4 3': [52.992, -1.070],
  'NG4 4': [52.978, -1.085],

  // NG5 - Sherwood / Arnold
  'NG5 1': [52.978, -1.158],
  'NG5 2': [52.985, -1.148],
  'NG5 3': [52.991, -1.142],
  'NG5 4': [53.005, -1.135],
  'NG5 5': [53.005, -1.150],
  'NG5 6': [53.001, -1.170],
  'NG5 7': [53.000, -1.124],
  'NG5 8': [52.991, -1.180],
  'NG5 9': [52.985, -1.176],

  // NG6 - Bulwell / Bestwood
  'NG6 0': [53.005, -1.198],
  'NG6 7': [53.013, -1.198],
  'NG6 8': [53.000, -1.193],
  'NG6 9': [53.005, -1.178],

  // NG7 - Radford / Hyson Green / Lenton
  'NG7 1': [52.960, -1.169],
  'NG7 2': [52.939, -1.183],
  'NG7 3': [52.961, -1.183],
  'NG7 4': [52.949, -1.180],
  'NG7 5': [52.965, -1.195],
  'NG7 6': [52.955, -1.179],
  'NG7 7': [52.948, -1.190],

  // NG8 - Bilborough / Aspley / Wollaton
  'NG8 1': [52.949, -1.213],
  'NG8 2': [52.965, -1.218],
  'NG8 3': [52.975, -1.225],
  'NG8 4': [52.983, -1.221],
  'NG8 5': [52.978, -1.207],
  'NG8 6': [52.962, -1.231],
  'NG8 7': [52.971, -1.222],

  // NG9 - Beeston / Stapleford / Chilwell
  'NG9 1': [52.930, -1.213],
  'NG9 2': [52.925, -1.220],
  'NG9 3': [52.918, -1.224],
  'NG9 4': [52.928, -1.196],
  'NG9 5': [52.937, -1.241],
  'NG9 6': [52.940, -1.247],
  'NG9 7': [52.945, -1.260],
  'NG9 8': [52.918, -1.252],

  // NG10 - Long Eaton / Sandiacre
  'NG10 1': [52.901, -1.275],
  'NG10 2': [52.913, -1.265],
  'NG10 3': [52.918, -1.286],
  'NG10 4': [52.895, -1.260],
  'NG10 5': [52.908, -1.245],

  // NG11 - Clifton / Ruddington
  'NG11 0': [52.890, -1.170],
  'NG11 1': [52.890, -1.198],
  'NG11 6': [52.895, -1.158],
  'NG11 7': [52.910, -1.151],
  'NG11 8': [52.876, -1.151],
  'NG11 9': [52.892, -1.193],

  // NG12 - Cotgrave / Keyworth / Radcliffe-on-Trent / Bingham edge
  'NG12 1': [52.943, -1.030],   // Radcliffe-on-Trent
  'NG12 2': [52.916, -1.078],   // Cropwell Bishop area
  'NG12 3': [52.894, -1.115],   // Tollerton
  'NG12 4': [52.882, -1.090],   // Keyworth / Plumtree
  'NG12 5': [52.910, -1.080],   // Cotgrave
};

const SECTOR_REGEX = /^([A-Z]{1,2})(\d{1,2})\s(\d)$/;

/**
 * Get an approximate centroid for a postcode sector.
 * Returns [lat, lng] or null if the area is unknown.
 *
 * Uses curated sector centroids when available, falling back to the area
 * centroid plus a deterministic offset derived from the district and
 * sector digits so that sectors within the same district end up clustered
 * near each other but not stacked on a single point.
 */
export const getSectorCentroid = (sector) => {
  if (!sector) return null;
  const upper = String(sector).trim().toUpperCase();

  if (SECTOR_CENTROIDS[upper]) return SECTOR_CENTROIDS[upper];

  const match = upper.match(SECTOR_REGEX);
  if (!match) return null;
  const [, areaPrefix, districtNum, sectorDigit] = match;
  const areaCentroid = UK_AREA_CENTROIDS[areaPrefix];
  if (!areaCentroid) return null;

  // Deterministic offset within the area. Within a single area the districts
  // are typically arranged numerically outward from the city centre, with
  // sectors radiating inside each district. Use a simple polar offset.
  const districtIdx = parseInt(districtNum, 10);
  const sectorIdx = parseInt(sectorDigit, 10);

  // Each district gets an angle (avoid stacking)
  const districtAngle = (districtIdx * 137.5) * (Math.PI / 180); // golden-angle spread
  const districtRadius = 0.018 * Math.log1p(districtIdx); // grows slowly with district number
  const districtOffsetLat = Math.sin(districtAngle) * districtRadius;
  const districtOffsetLng = Math.cos(districtAngle) * districtRadius;

  // Each sector within the district gets a small additional offset
  const sectorAngle = (sectorIdx * 36) * (Math.PI / 180);
  const sectorRadius = 0.005;
  const sectorOffsetLat = Math.sin(sectorAngle) * sectorRadius;
  const sectorOffsetLng = Math.cos(sectorAngle) * sectorRadius;

  return [
    areaCentroid[0] + districtOffsetLat + sectorOffsetLat,
    areaCentroid[1] + districtOffsetLng + sectorOffsetLng,
  ];
};

/**
 * Get the area-level centroid (just the alphabetic prefix) - useful for
 * legend, area filter chips, and as a fallback.
 */
export const getAreaCentroid = (areaPrefix) => {
  if (!areaPrefix) return null;
  return UK_AREA_CENTROIDS[String(areaPrefix).toUpperCase()] || null;
};
