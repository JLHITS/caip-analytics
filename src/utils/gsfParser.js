// GSF (Gold Standard Framework) Report parser, transforms and sample data.
// Ported from the LHITS GSF tool. All processing happens client-side -
// no patient data is ever sent to a server. NHS numbers and names are kept
// for the on-screen patient list; other identifiable fields (addresses,
// carers' names) are dropped during parsing.

import Papa from 'papaparse';
import { findGsfCode } from './gsfCodes.js';

/* ----------------------------- Constants ------------------------------ */

// GSF prognostic stages (colour-coded)
export const GSF_STAGES = {
  blue: { label: 'Blue - Stable', color: '#3b82f6', description: 'Years prognosis - stable condition' },
  green: { label: 'Green - Stable', color: '#10b981', description: 'Months prognosis - stable' },
  amber: { label: 'Amber - Unstable', color: '#f59e0b', description: 'Weeks prognosis - unstable' },
  red: { label: 'Red - Deteriorating', color: '#ef4444', description: 'Days prognosis - actively dying' },
};

export const PLACE_OPTIONS = {
  home: 'Home',
  hospice: 'Hospice',
  hospital: 'Hospital',
  community_hospital: 'Community Hospital',
  care_home: 'Care Home',
  nursing_home: 'Nursing Home',
  residential_home: 'Residential Home',
  relatives_home: "Relative's Home",
  usual_residence: 'Usual Residence',
  learning_disability_unit: 'LD Unit',
  mental_health_unit: 'MH Unit',
  other: 'Other',
};

export const DIAGNOSIS_CATEGORIES = {
  cancer: 'Cancer',
  ckd: 'CKD',
  copd: 'COPD',
  dementia: 'Dementia',
  heart_failure: 'Heart Failure',
  other: 'Other',
};

// GSF indicators grouped into dashboard categories
export const GSF_INDICATORS = [
  // Documentation & Legal
  { id: 'qof_register', name: 'QOF Palliative Register', category: 'documentation' },
  { id: 'epaccs_sharing', name: 'EPaCCS Sharing', category: 'documentation' },
  { id: 'lpa', name: 'Lasting Power of Attorney', category: 'documentation' },
  { id: 'adrt', name: 'ADRT Recorded', category: 'documentation' },
  { id: 'respect', name: 'ReSPECT Form', category: 'documentation' },
  { id: 'respect_scanned', name: 'ReSPECT Scanned', category: 'documentation' },

  // Care Planning
  { id: 'aware_prognosis', name: 'Aware of Prognosis', category: 'planning' },
  { id: 'carer_recorded', name: 'Carer Recorded', category: 'planning' },
  { id: 'carer_needs_assessed', name: 'Carer Needs Assessed', category: 'planning' },
  { id: 'ppc', name: 'Preferred Place of Care', category: 'planning' },
  { id: 'ppd', name: 'Preferred Place of Death', category: 'planning' },
  { id: 'ppd_discussed', name: 'PPD Discussed', category: 'planning' },

  // Active Care
  { id: 'resus_status', name: 'Resuscitation Status', category: 'care' },
  { id: 'resus_discussed', name: 'Resus Discussed', category: 'care' },
  { id: 'ds1500', name: 'DS1500 Completed', category: 'care' },
  { id: 'fast_track', name: 'Fast Track', category: 'care' },
  { id: 'hospice_at_home', name: 'Hospice at Home', category: 'care' },
  { id: 'anticipatory_meds', name: 'Anticipatory Prescribing', category: 'care' },
  { id: 'syringe_pump', name: 'Syringe Pump', category: 'care' },

  // Death & Bereavement
  { id: 'date_of_death', name: 'Date of Death', category: 'death' },
  { id: 'actual_place_death', name: 'Actual Place of Death', category: 'death' },
  { id: 'death_discussed', name: 'Death Discussed at GSF', category: 'death' },
  { id: 'bereavement_support', name: 'Bereavement Support', category: 'death' },
];

export const INDICATOR_CATEGORIES = [
  { id: 'documentation', label: 'Documentation & Legal', color: 'bg-purple-500' },
  { id: 'planning', label: 'Care Planning', color: 'bg-blue-500' },
  { id: 'care', label: 'Active Care', color: 'bg-green-500' },
  { id: 'death', label: 'Death & Bereavement', color: 'bg-slate-500' },
];

// Column aliases for CSV parsing (EMIS - retained as a silent fallback)
const EMIS_COLUMN_ALIASES = {
  fullName: ['full name'],
  nhsNumber: ['nhs number'],
  dateOfBirth: ['date of birth'],
  dateOfDeath: ['date of death'],
  fullAddress: ['full address'],
  usualGp: ["usual gp's full name", 'usual gp'],
  usualGpOrg: ["usual gp's organisation"],
  qofRegister: ['on qof register'],
  consentStatus: ['consent status'],
  diagnosis: ['diagnosis'],
  carerName: ['informal care - carer name'],
  carerDetails: ['informal carer - details'],
  formalCareDn: ['formal care - dn'],
  carerNeedsAssessed: ['assessment of carer needs completed'],
  awarePrognosis: ['aware of prognosis'],
  anticipatoryPrescribing: ['anticipatory prescribing'],
  ppc: ['preferred place of care'],
  resusDiscussedPt: ['resuscitation discussed with patient'],
  resusDiscussedCarer: ['resuscitation discussed with carer'],
  resusStatus: ['resuscitation status'],
  lpa: ['has appointed lpa with auth. life sust. decisions'],
  adrt: ['has adrt'],
  fastTrack: ['fast track - status'],
  ds1500: ['ds1500 completed'],
  respiteServices: ['respite services'],
  syringePump: ['syringe pump'],
  ppdDiscussed: ['ppd discussed'],
  ppd: ['ppd'],
  apd: ['apd'],
  bereavement: ['bereavement support for family'],
  gsfStage: ['gsf stage'],
};

/* ------------------------------ Helpers ------------------------------- */

// Checked in order, so the more specific places come first
const PLACE_PATTERNS = [
  [/usual place of residence/i, 'usual_residence'],
  [/relative/i, 'relatives_home'],
  [/community hospital/i, 'community_hospital'],
  [/hospice/i, 'hospice'],
  [/hospital/i, 'hospital'],
  [/nursing/i, 'nursing_home'],
  [/residential/i, 'residential_home'],
  [/care home/i, 'care_home'],
  [/learning disabilit/i, 'learning_disability_unit'],
  [/mental health/i, 'mental_health_unit'],
  [/\bhome\b/i, 'home'],
];

function placeFromText(text) {
  for (const [pattern, place] of PLACE_PATTERNS) {
    if (pattern.test(text || '')) return place;
  }
  return null;
}

export function normalizePlace(text) {
  return placeFromText(text) || 'other';
}

// Word boundaries matter: "preferred" and "referred" must not read as red
function stageFromText(text) {
  const lower = (text || '').toLowerCase();
  if (/\bred\b|\bstage d\b|\bcategory d\b|\bdays prognosis\b/.test(lower)) return 'red';
  if (/\bamber\b|\byellow\b|\bstage c\b|\bcategory c\b|\bweeks prognosis\b/.test(lower)) return 'amber';
  if (/\bgreen\b|\bstage b\b|\bcategory b\b|\bmonths prognosis\b/.test(lower)) return 'green';
  if (/\bblue\b|\bstage a\b|\byears? (plus )?prognosis\b/.test(lower)) return 'blue';
  return null;
}

export function normalizeGsfStage(text) {
  const lower = (text || '').toString().trim().toLowerCase();
  // Single-letter RAG values used by older exports
  const letters = { r: 'red', a: 'amber', g: 'green', b: 'blue' };
  if (letters[lower]) return letters[lower];
  return stageFromText(lower);
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const toFullYear = (year) => {
  const value = parseInt(year, 10);
  if (year.length !== 2) return value;
  return value >= 50 ? 1900 + value : 2000 + value;
};

// Accepts 12/01/2026, 12/01/26, 12-Jan-26, 12 Jan 2026 and ISO dates
export function parseUKDate(dateStr) {
  const value = (dateStr || '').toString().trim();
  if (!value) return undefined;
  let match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/);
  if (match) {
    const [, day, month, year] = match;
    return new Date(toFullYear(year), parseInt(month, 10) - 1, parseInt(day, 10));
  }
  match = value.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{4}|\d{2})\b/);
  if (match && MONTHS[match[2].toLowerCase()] !== undefined) {
    const [, day, month, year] = match;
    return new Date(toFullYear(year), MONTHS[month.toLowerCase()], parseInt(day, 10));
  }
  const isoDate = new Date(value);
  if (!isNaN(isoDate.getTime())) return isoDate;
  return undefined;
}

export function formatNhsNumber(nhs) {
  const clean = (nhs || '').replace(/\s/g, '');
  if (clean.length === 10) {
    return `${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6)}`;
  }
  return nhs;
}

export function getStageClasses(stage) {
  const classes = {
    red: { bg: 'bg-red-100', text: 'text-red-700', border: 'border-red-300' },
    amber: { bg: 'bg-amber-100', text: 'text-amber-700', border: 'border-amber-300' },
    green: { bg: 'bg-green-100', text: 'text-green-700', border: 'border-green-300' },
    blue: { bg: 'bg-blue-100', text: 'text-blue-700', border: 'border-blue-300' },
  };
  return classes[stage] || { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300' };
}

export function formatPlace(place) {
  if (!place) return '-';
  return PLACE_OPTIONS[place] || place;
}

const normalizeHeader = (header) => (header ?? '').toString().replace(/^\ufeff/, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Cells SystmOne may use for "not in this linked report"
const EMPTY_VALUES = new Set(['', '-', '0', 'n', 'no', 'false', 'none', 'n/a', 'null']);
const hasValue = (value) => !EMPTY_VALUES.has((value ?? '').toString().trim().toLowerCase());

// Find column index by checking multiple aliases (exact then partial match)
function findColumnIndex(headers, aliases) {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const index = normalized.indexOf(alias.toLowerCase());
    if (index !== -1) return index;
  }
  for (const alias of aliases) {
    const index = normalized.findIndex((h) => h.includes(alias.toLowerCase()));
    if (index !== -1) return index;
  }
  return -1;
}

// First header equal to one of `exact`, else the first containing one of `contains`
function findHeader(headers, exact, contains = []) {
  for (const alias of exact) {
    const index = headers.indexOf(alias);
    if (index !== -1) return index;
  }
  for (const alias of contains) {
    const index = headers.findIndex((h) => h.includes(alias));
    if (index !== -1) return index;
  }
  return -1;
}

function isNhsNumberHeader(cell) {
  const header = normalizeHeader(cell);
  return /(^|\W)nhs ?(number|no\.?)$/.test(header) || header === 'nhs_number';
}

// Exports can start with title lines; the header row is the one naming the NHS number
function findHeaderRow(rows) {
  const limit = Math.min(rows.length, 25);
  for (let i = 0; i < limit; i++) {
    if (rows[i].some(isNhsNumberHeader)) return i;
  }
  return 0;
}

function detectFormat(headers, leadingRows = []) {
  const normalized = [...leadingRows.flat(), ...headers].map(normalizeHeader);
  if (normalized.some((h) => h === 'patient details' || h.includes('report name'))) {
    if (normalized.some((h) => h.includes('anonymised identifier') || h.includes('clinical code id'))) {
      return 'emis_2022';
    }
    return 'emis';
  }
  if (headers.some(isNhsNumberHeader) || headers.some((h) => normalizeHeader(h) === 'surname')) {
    return 'systmone';
  }
  return 'unknown';
}

function createEmptyPatient(nhsNumber) {
  return {
    nhsNumber,
    name: null,
    registrationStatus: 'current',
    gsfStage: null,
    onGsfRegister: false,
    diagnosis: [],
    diagnosisCategories: [],
    formalCare: [],
    carerNeedsAssessed: false,
    onQofRegister: false,
    epaccsSharing: false,
    awareOfPrognosis: false,
    lpa: false,
    adrt: false,
    respect: false,
    respectScanned: false,
    resuscitationStatus: null,
    resuscitationDiscussed: false,
    preferredPlaceCare: null,
    preferredPlaceDeath1: null,
    preferredPlaceDeath2: null,
    ppdDiscussed: false,
    ds1500: false,
    fastTrack: null,
    hospiceAtHome: false,
    anticipatoryPrescribing: false,
    syringePump: null,
    respiteWishes: false,
    dateOfDeath: undefined,
    actualPlaceDeath: null,
    deathDiscussedAtGsf: false,
    bereavementSupport: false,
  };
}

/* -------------------------- Coded entries ----------------------------- */

// A CTV3 code is five characters (XaZbD, 9EB5., 8HG..); a SNOMED CT concept ID
// is 6-18 digits. Plain five-letter words such as "Amber" are not codes.
function looksLikeCode(token) {
  if (/^\d{6,18}$/.test(token)) return true;
  if (!/^[0-9A-Za-z.]{5}$/.test(token)) return false;
  return /[0-9.]/.test(token) || /^X[a-z]/.test(token) || /[A-Z]/.test(token.slice(1));
}

// Split a "Read code" cell into code and description. SystmOne shows
// "Description (Code)"; a bare code or "Code - Description" also works.
export function splitCodedEntry(text) {
  const value = (text ?? '').toString().replace(/\s+/g, ' ').trim();
  if (!value) return { code: null, term: '' };
  if (looksLikeCode(value)) return { code: value, term: '' };
  let match = value.match(/^(.*?)\s*\(([^()\s]+)\)$/);
  if (match && looksLikeCode(match[2])) return { code: match[2], term: match[1].trim() };
  match = value.match(/^([^\s:–-]+)\s*(?:[:–-]\s*|\s)(.+)$/);
  if (match && looksLikeCode(match[1])) return { code: match[1], term: match[2].trim() };
  return { code: null, term: value };
}

// Fallback for codes the tool doesn't know (e.g. TPP local codes): read the description
function effectsFromDescription(text) {
  const t = (text || '').trim();
  if (!t) return null;
  const fx = {};

  if (/\b(ReSPECT|RESPECT)\b/.test(t) || /recommended summary plan for emergency care/i.test(t)) fx.respect = true;

  if (/gold standards? framework|\bGSF\b|prognostic indicator/i.test(t)) {
    const stage = stageFromText(t);
    if (stage) fx.gsfStage = stage;
    if (/on gold standards? (palliative care )?framework/i.test(t)) fx.onGsfRegister = true;
  }
  if (/after death analysis/i.test(t)) fx.deathDiscussedAtGsf = true;

  if (/\bnot for (attempted )?(cpr|cardiopulmonary resuscitation|resuscitation)\b/i.test(t)
    || /^(dnacpr|dnar|do not attempt (cpr|cardiopulmonary resuscitation|resuscitation))\b/i.test(t)) {
    fx.resuscitationStatus = 'not_for_resus';
  } else if (/^for (attempted )?(cpr|cardiopulmonary resuscitation|resuscitation)\b/i.test(t)) {
    fx.resuscitationStatus = 'for_resus';
  }
  if (/resuscitation discussed|discussed (cpr|resuscitation)|discussion about (cpr|cardiopulmonary resuscitation|resuscitation)\b/i.test(t)) {
    fx.resuscitationDiscussed = true;
  }

  if (/lasting power of attorney|\bLPA\b/i.test(t) && !/property and (financial )?affairs|declined|revoked/i.test(t)) fx.lpa = true;
  if (/advance decision to refuse|\bADRT\b/i.test(t) && !/retract|declined|revoked|withdrawn/i.test(t)) fx.adrt = true;

  if (/end of life care co-?ordination record|\bEPaCCS\b|coordinate my care/i.test(t)) {
    fx.epaccsSharing = !/withdraw|dissent|declin|refus/i.test(t);
  }

  if (/anticipatory (palliative care )?medic|anticipatory prescri|just in case/i.test(t) && !/declined|not appropriate/i.test(t)) {
    fx.anticipatoryPrescribing = true;
  }

  if (/syringe (driver|pump)/i.test(t)) {
    if (/discontinu|stopped|removed/i.test(t)) fx.syringePump = 'discontinued';
    else if (/commenc|started|set up/i.test(t)) fx.syringePump = 'commenced';
  }

  if (/fast track/i.test(t)) {
    if (/withdrawn/i.test(t)) fx.fastTrack = 'withdrawn';
    else if (/refused|declined|rejected/i.test(t)) fx.fastTrack = 'refused';
    else if (/granted|approved|agreed/i.test(t)) fx.fastTrack = 'granted';
    else if (/applied|application|submitted|pending/i.test(t)) fx.fastTrack = 'applied';
  }

  if (/\bDS ?1500\b|\bSR ?1\b/i.test(t)) fx.ds1500 = true;

  const ppc = t.match(/(?:preferred place of care|\bPPC\b)\s*[:–-]?\s*(.*)$/i);
  if (ppc && !/exacerbation/i.test(t)) {
    const place = placeFromText(ppc[1]);
    if (place) fx.preferredPlaceCare = place;
  }

  const ppd = t.match(/(?:preferred place of death|\bPPD\b)\s*[:–-]?\s*(.*)$/i);
  if (ppd) {
    const place = placeFromText(ppd[1]);
    if (place) {
      fx.preferredPlaceDeath1 = place;
      fx.ppdDiscussed = true;
    } else if (/discuss|undecided|unable to express|no preference/i.test(ppd[1]) && !/not appropriate|declined/i.test(ppd[1])) {
      fx.ppdDiscussed = true;
    }
  }

  const died = t.match(/^(?:patient )?died (?:at|in)\s+(.*)$/i);
  if (died) fx.actualPlaceDeath = placeFromText(died[1]) || 'other';

  if (/\b(unaware|not aware) of (their )?prognosis/i.test(t)) fx.awareOfPrognosis = false;
  else if (/\baware of (their )?prognosis/i.test(t)) fx.awareOfPrognosis = true;

  if (/assessment of needs of carer completed|carer'?s? (needs )?assessment (completed|done|carried out)/i.test(t)) fx.carerNeedsAssessed = true;
  if (/bereavement (counselling|support)/i.test(t)) fx.bereavementSupport = true;
  if (/hospice at home/i.test(t)) fx.hospiceAtHome = true;

  return Object.keys(fx).length ? fx : null;
}

// Work out what one "Read code" cell means for the patient
export function interpretCodedEntry(text) {
  const { code, term } = splitCodedEntry(text);
  const entry = code ? findGsfCode(code) : null;
  if (entry) {
    // TPP local codes have no published description, so fall back to the one in the export
    const effects = entry.set || (entry.group === 'local' ? effectsFromDescription(term) : null);
    return { code: entry.code, term: entry.term || term, entry, effects, recognised: true };
  }
  const effects = effectsFromDescription(term);
  return { code, term, entry: null, effects, recognised: !!effects };
}

// Fields where the most recent code wins; the rest are "ever recorded" flags
const LATEST_FIELDS = new Set([
  'gsfStage', 'resuscitationStatus', 'epaccsSharing', 'awareOfPrognosis', 'preferredPlaceCare',
  'preferredPlaceDeath1', 'actualPlaceDeath', 'fastTrack', 'syringePump',
]);

function isNewer(time, order, previous) {
  if (time != null && previous.time != null) return time > previous.time || (time === previous.time && order > previous.order);
  if (time != null) return true;
  if (previous.time != null) return false;
  return order > previous.order;
}

function applyEffects(patient, latest, effects, time, order) {
  for (const [field, value] of Object.entries(effects)) {
    if (LATEST_FIELDS.has(field)) {
      const previous = latest[field];
      if (!previous || isNewer(time, order, previous)) latest[field] = { value, time, order };
    } else if (value) {
      patient[field] = value;
    }
  }
}

/* ------------------------------ SystmOne ------------------------------ */

// Which linked report (child report) a breakdown column belongs to
function childReportGroup(header) {
  if (/respect/.test(header)) return 'respect';
  if (/carer|relationship|other person/.test(header)) return 'carer';
  if (/palliative (care )?register|qof palliative/.test(header)) return 'palliativeRegister';
  if (/\bcancer\b/.test(header)) return 'cancer';
  if (/\bckd\b|chronic kidney/.test(header)) return 'ckd';
  if (/\bcopd\b|chronic obstructive/.test(header)) return 'copd';
  if (/dementia/.test(header)) return 'dementia';
  if (/heart failure/.test(header)) return 'heart_failure';
  return null;
}

const DISEASE_GROUPS = ['cancer', 'ckd', 'copd', 'dementia', 'heart_failure'];

function mapSystmOneColumns(headers) {
  const h = headers.map(normalizeHeader);
  const cols = {
    nhsNumber: h.findIndex((header) => isNhsNumberHeader(header)),
    firstName: findHeader(h, ['first name', 'firstname', 'first_name', 'forename']),
    surname: findHeader(h, ['surname', 'last name', 'lastname', 'family name']),
    dateOfBirth: findHeader(h, ['date of birth', 'dob', 'dateofbirth', 'date_of_birth'], ['date of birth']),
    registeredGp: findHeader(h, ['registered gp (gms)', 'registered gp', 'usual gp'], ['registered gp']),
    registeredPractice: findHeader(h, ['registered practice'], ['registered practice']),
    registrationStatus: findHeader(h, ['registration status'], ['registration status']),
    caseloadHolder: findHeader(h, ['caseload holder'], ['caseload holder']),
    dateOfDeath: findHeader(h, ['date of death', 'dod'], ['date of death']),
    eventDate: findHeader(h, ['event date', 'date'], ['event date']),
    // Single-item columns from older versions of the report
    gsfStage: findHeader(h, ['gsf stage', 'gsf info - gsf stage']),
    gsfSharing: findHeader(h, ['patient sharing info', 'gsf info - patient sharing info']),
    ppc: findHeader(h, ['ppc', 'gsf info - ppc', 'preferred place of care']),
    ppd: findHeader(h, ['ppd', 'gsf info - ppd', 'preferred place of death']),
    fastTrack: findHeader(h, ['fast track', 'gsf info - fast track']),
    syringePump: findHeader(h, ['syringe pump', 'gsf info - syringe pump']),
    resusStatus: findHeader(h, ['resus status', 'gsf info - resus status', 'dnacpr status']),
    pod: findHeader(h, ['pod', 'gsf info - pod', 'place of death']),
  };

  const used = new Set(Object.values(cols).filter((index) => index !== -1));
  const readCode = [];
  const groups = { palliativeRegister: [], respect: [], carer: [], ...Object.fromEntries(DISEASE_GROUPS.map((g) => [g, []])) };
  h.forEach((header, index) => {
    if (!header || used.has(index)) return;
    // Any "Read code" column, whatever report-name prefix SystmOne gives it
    if (/read ?code|ctv3|snomed|clinical code/.test(header) && !/postcode/.test(header)) {
      readCode.push(index);
      return;
    }
    const group = childReportGroup(header);
    if (group) groups[group].push(index);
  });

  return { normalized: h, cols, readCode, groups };
}

function legacyFastTrack(text) {
  const ft = (text || '').toLowerCase();
  if (ft.includes('granted')) return 'granted';
  if (ft.includes('applied')) return 'applied';
  if (ft.includes('refused')) return 'refused';
  return null;
}

function parseSystmOne(headers, rows) {
  const warnings = [];
  const { normalized, cols, readCode, groups } = mapSystmOneColumns(headers);

  if (cols.nhsNumber === -1) {
    warnings.push('NHS Number column not found - cannot process report');
    return { patients: [], warnings };
  }

  const patientMap = new Map();
  const latestByPatient = new Map();
  const unrecognised = new Map();
  let codedEntries = 0;
  let recognisedEntries = 0;
  const relationshipCol = groups.carer.find((index) => /relationship/.test(normalized[index]));

  rows.forEach((row, order) => {
    const cell = (index) => (index >= 0 && row[index] != null ? String(row[index]).trim() : '');
    const nhsNumber = cell(cols.nhsNumber).replace(/\s/g, '');
    if (!nhsNumber || !/\d/.test(nhsNumber)) return;

    let patient = patientMap.get(nhsNumber);
    if (!patient) {
      patient = createEmptyPatient(nhsNumber);
      patientMap.set(nhsNumber, patient);
      latestByPatient.set(nhsNumber, {});
    }
    const latest = latestByPatient.get(nhsNumber);
    const eventDate = parseUKDate(cell(cols.eventDate));
    const time = eventDate ? eventDate.getTime() : null;
    const apply = (effects) => applyEffects(patient, latest, effects, time, order);

    if (!patient.name) {
      const firstName = cell(cols.firstName);
      const surname = cell(cols.surname);
      const name = surname && firstName ? `${surname}, ${firstName}` : (surname || firstName);
      if (name) patient.name = name;
    }

    if (cell(cols.dateOfBirth)) patient.dateOfBirth = parseUKDate(cell(cols.dateOfBirth));
    if (cols.registeredGp !== -1) patient.doctor = cell(cols.registeredGp);
    if (cols.registeredPractice !== -1) patient.practice = cell(cols.registeredPractice);
    if (cols.caseloadHolder !== -1) patient.caseloadHolder = cell(cols.caseloadHolder);

    // Patients start as current; once any row shows a death they stay deceased
    const status = cell(cols.registrationStatus).toLowerCase();
    if (status.includes('deceased') || status.includes('dead')) patient.registrationStatus = 'deceased';

    if (cell(cols.dateOfDeath)) {
      patient.dateOfDeath = parseUKDate(cell(cols.dateOfDeath));
      if (patient.dateOfDeath) patient.registrationStatus = 'deceased';
    }

    // Linked reports: a value in any of their columns means the patient is in that report
    if (groups.palliativeRegister.some((index) => hasValue(cell(index)))) patient.onQofRegister = true;
    for (const category of DISEASE_GROUPS) {
      if (groups[category].some((index) => hasValue(cell(index))) && !patient.diagnosisCategories.includes(category)) {
        patient.diagnosisCategories.push(category);
      }
    }
    if (groups.respect.some((index) => hasValue(cell(index)))) patient.respectScanned = true;
    if (!patient.informalCarer && groups.carer.some((index) => hasValue(cell(index)))) {
      // Keep the relationship (e.g. "Wife") but never the carer's name
      patient.informalCarer = hasValue(cell(relationshipCol)) ? cell(relationshipCol) : 'Recorded';
    }

    // Coded entries: one row per code, so each row can add to the patient
    for (const index of readCode) {
      const value = cell(index);
      if (!value) continue;
      codedEntries++;
      const result = interpretCodedEntry(value);
      if (result.recognised) {
        recognisedEntries++;
      } else {
        const label = [result.code, result.term].filter(Boolean).join(' - ');
        unrecognised.set(label, (unrecognised.get(label) || 0) + 1);
      }
      if (result.effects) apply(result.effects);
      if (result.entry?.eventDateAs === 'dateOfDeath' && eventDate && !patient.dateOfDeath) {
        patient.dateOfDeath = eventDate;
        patient.registrationStatus = 'deceased';
      }
    }

    // Single-item columns from older versions of the report
    const stage = normalizeGsfStage(cell(cols.gsfStage));
    if (stage) apply({ gsfStage: stage });
    if (hasValue(cell(cols.gsfSharing))) apply({ epaccsSharing: true });
    if (cell(cols.ppc)) apply({ preferredPlaceCare: normalizePlace(cell(cols.ppc)) });
    if (cell(cols.ppd)) apply({ preferredPlaceDeath1: normalizePlace(cell(cols.ppd)) });
    const fastTrack = legacyFastTrack(cell(cols.fastTrack));
    if (fastTrack) apply({ fastTrack });
    const syringe = cell(cols.syringePump).toLowerCase();
    if (syringe.includes('commenced')) apply({ syringePump: 'commenced' });
    else if (syringe.includes('discontinued')) apply({ syringePump: 'discontinued' });
    const resus = cell(cols.resusStatus).toLowerCase();
    if (/not for|1r10|dnacpr|dnar/.test(resus)) apply({ resuscitationStatus: 'not_for_resus' });
    else if (/\bfor\b|1r00/.test(resus)) apply({ resuscitationStatus: 'for_resus' });
    if (cell(cols.pod)) apply({ actualPlaceDeath: normalizePlace(cell(cols.pod)) });
  });

  for (const [nhsNumber, patient] of patientMap) {
    for (const [field, { value }] of Object.entries(latestByPatient.get(nhsNumber))) patient[field] = value;
  }
  const patients = Array.from(patientMap.values());

  const hasCodes = readCode.length > 0;
  const legacy = (key) => cols[key] !== -1;
  const hasLegacyItems = ['gsfStage', 'gsfSharing', 'ppc', 'ppd', 'fastTrack', 'syringePump', 'resusStatus', 'pod'].some(legacy);
  const anyPatient = (check) => patients.some(check);

  if (!hasCodes && !hasLegacyItems) {
    warnings.push(
      'No "Read code" column was found, so GSF stage, CPR status, EPaCCS consent, LPA, ADRT, preferred places, '
      + 'anticipatory medication, DS1500 and fast track cannot be shown. In SystmOne\'s Breakdown Results tick '
      + 'Coded Entries > Read code and Event Details > Event Date, press Refresh and save the CSV again.'
    );
  } else if (hasCodes && codedEntries > 0 && recognisedEntries === 0) {
    warnings.push('The Read code column was found, but none of its codes were recognised. The Data check panel lists the codes in your file.');
  }

  // Which indicators this export can actually answer, so missing data isn't shown as "not recorded"
  const dataAvailable = {
    gsf_stage: hasCodes || legacy('gsfStage'),
    qof_register: groups.palliativeRegister.length > 0,
    diagnosis: DISEASE_GROUPS.some((category) => groups[category].length > 0),
    epaccs_sharing: hasCodes || legacy('gsfSharing'),
    lpa: hasCodes,
    adrt: hasCodes,
    respect: groups.respect.length > 0 || anyPatient((p) => p.respect),
    respect_scanned: groups.respect.length > 0,
    aware_prognosis: hasCodes,
    carer_recorded: groups.carer.length > 0,
    carer_needs_assessed: hasCodes,
    ppc: hasCodes || legacy('ppc'),
    ppd: hasCodes || legacy('ppd'),
    ppd_discussed: hasCodes,
    resus_status: hasCodes || legacy('resusStatus'),
    resus_discussed: hasCodes,
    ds1500: hasCodes,
    fast_track: hasCodes || legacy('fastTrack'),
    // The SystmOne search doesn't look for hospice at home, so only count it when it turns up
    hospice_at_home: anyPatient((p) => p.hospiceAtHome),
    anticipatory_meds: hasCodes,
    syringe_pump: hasCodes || legacy('syringePump'),
    date_of_death: cols.dateOfDeath !== -1 || cols.registrationStatus !== -1 || hasCodes,
    actual_place_death: hasCodes || legacy('pod'),
    death_discussed: hasCodes,
    bereavement_support: hasCodes,
  };

  const names = (indexes) => indexes.map((index) => headers[index]);
  const diagnostics = {
    columns: {
      readCode: names(readCode),
      eventDate: cols.eventDate !== -1 ? headers[cols.eventDate] : null,
      palliativeRegister: names(groups.palliativeRegister),
      qofDiseases: names(DISEASE_GROUPS.flatMap((category) => groups[category])),
      respect: names(groups.respect),
      carer: names(groups.carer),
      dateOfDeath: cols.dateOfDeath !== -1 ? headers[cols.dateOfDeath] : null,
      registrationStatus: cols.registrationStatus !== -1 ? headers[cols.registrationStatus] : null,
    },
    codedEntries,
    recognisedEntries,
    unrecognised: [...unrecognised.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([label, count]) => ({ label, count })),
  };

  return { patients, warnings, dataAvailable, diagnostics };
}

/* -------------------------------- EMIS -------------------------------- */

function parseEmis(headers, rows) {
  const warnings = [];
  const patientMap = new Map();

  const cols = {};
  for (const [key, aliases] of Object.entries(EMIS_COLUMN_ALIASES)) {
    cols[key] = findColumnIndex(headers, aliases);
  }

  if (cols.nhsNumber === -1) {
    warnings.push('NHS Number column not found - cannot process EMIS report');
    return { patients: [], warnings };
  }

  for (const values of rows) {
    const nhsNumber = values[cols.nhsNumber]?.toString().replace(/\s/g, '').trim();
    if (!nhsNumber || nhsNumber.length < 10) continue;

    let patient = patientMap.get(nhsNumber);
    if (!patient) {
      patient = createEmptyPatient(nhsNumber);
      patientMap.set(nhsNumber, patient);
    }

    if (!patient.name && cols.fullName !== -1 && values[cols.fullName]) {
      patient.name = values[cols.fullName].toString().trim();
    }

    if (cols.dateOfBirth !== -1 && values[cols.dateOfBirth]) patient.dateOfBirth = parseUKDate(values[cols.dateOfBirth]);
    if (cols.usualGp !== -1) patient.doctor = values[cols.usualGp];
    if (cols.usualGpOrg !== -1) patient.practice = values[cols.usualGpOrg];

    if (cols.dateOfDeath !== -1 && values[cols.dateOfDeath]) {
      patient.dateOfDeath = parseUKDate(values[cols.dateOfDeath]);
      if (patient.dateOfDeath) patient.registrationStatus = 'deceased';
    }

    if (cols.qofRegister !== -1 && values[cols.qofRegister]) patient.onQofRegister = true;

    if (cols.diagnosis !== -1 && values[cols.diagnosis]) {
      const diagText = values[cols.diagnosis].toLowerCase();
      if (!patient.diagnosis.includes(values[cols.diagnosis])) patient.diagnosis.push(values[cols.diagnosis]);
      const addCat = (cat) => { if (!patient.diagnosisCategories.includes(cat)) patient.diagnosisCategories.push(cat); };
      if (diagText.includes('cancer') || diagText.includes('carcinoma') || diagText.includes('malignant')) addCat('cancer');
      if (diagText.includes('kidney') || diagText.includes('renal') || diagText.includes('ckd')) addCat('ckd');
      if (diagText.includes('copd') || diagText.includes('chronic obstructive')) addCat('copd');
      if (diagText.includes('dementia') || diagText.includes('alzheimer')) addCat('dementia');
      if (diagText.includes('heart failure') || diagText.includes('cardiac failure')) addCat('heart_failure');
    }

    // Record that a carer exists without keeping their name
    if ((cols.carerName !== -1 && values[cols.carerName]) || (cols.carerDetails !== -1 && values[cols.carerDetails])) {
      patient.informalCarer = 'Recorded';
    }

    if (cols.formalCareDn !== -1 && values[cols.formalCareDn]) {
      const formalText = values[cols.formalCareDn].toLowerCase();
      const addCare = (c) => { if (!patient.formalCare.includes(c)) patient.formalCare.push(c); };
      if (formalText.includes('district nurse')) addCare('dn');
      if (formalText.includes('community matron')) addCare('cm');
      if (formalText.includes('social worker')) addCare('sw');
      if (formalText.includes('community') && formalText.includes('nurse')) addCare('cn');
    }

    if (cols.carerNeedsAssessed !== -1 && values[cols.carerNeedsAssessed]) patient.carerNeedsAssessed = true;
    if (cols.awarePrognosis !== -1 && values[cols.awarePrognosis]) patient.awareOfPrognosis = true;
    if (cols.anticipatoryPrescribing !== -1 && values[cols.anticipatoryPrescribing]) patient.anticipatoryPrescribing = true;
    if (cols.ppc !== -1 && values[cols.ppc]) patient.preferredPlaceCare = normalizePlace(values[cols.ppc]);
    if (cols.resusDiscussedPt !== -1 && values[cols.resusDiscussedPt]) patient.resuscitationDiscussed = true;
    if (cols.resusDiscussedCarer !== -1 && values[cols.resusDiscussedCarer]) patient.resuscitationDiscussed = true;

    if (cols.resusStatus !== -1 && values[cols.resusStatus]) {
      const resus = values[cols.resusStatus].toLowerCase();
      if (resus.includes('not for') || resus.includes('dnacpr')) patient.resuscitationStatus = 'not_for_resus';
      else if (resus.includes('for')) patient.resuscitationStatus = 'for_resus';
    }

    if (cols.lpa !== -1 && values[cols.lpa]) patient.lpa = true;
    if (cols.adrt !== -1 && values[cols.adrt]) patient.adrt = true;

    if (cols.fastTrack !== -1 && values[cols.fastTrack]) {
      const ft = legacyFastTrack(values[cols.fastTrack]);
      if (ft) patient.fastTrack = ft;
    }

    if (cols.ds1500 !== -1 && values[cols.ds1500]) patient.ds1500 = true;
    if (cols.respiteServices !== -1 && values[cols.respiteServices]) patient.respiteWishes = true;

    if (cols.syringePump !== -1 && values[cols.syringePump]) {
      const sp = values[cols.syringePump].toLowerCase();
      if (sp.includes('commenced')) patient.syringePump = 'commenced';
      else if (sp.includes('discontinued')) patient.syringePump = 'discontinued';
    }

    if (cols.ppdDiscussed !== -1 && values[cols.ppdDiscussed]) patient.ppdDiscussed = true;
    if (cols.ppd !== -1 && values[cols.ppd]) patient.preferredPlaceDeath1 = normalizePlace(values[cols.ppd]);
    if (cols.apd !== -1 && values[cols.apd]) patient.actualPlaceDeath = normalizePlace(values[cols.apd]);
    if (cols.bereavement !== -1 && values[cols.bereavement]) patient.bereavementSupport = true;
    if (cols.gsfStage !== -1 && values[cols.gsfStage]) patient.gsfStage = normalizeGsfStage(values[cols.gsfStage]);
  }

  return { patients: Array.from(patientMap.values()), warnings };
}

/* ------------------------------ Parse --------------------------------- */

// Parse raw CSV rows (arrays of cells) into a report
export function parseGSFRows(rawRows) {
  const rows = (rawRows || []).filter((row) => Array.isArray(row) && row.some((c) => (c ?? '').toString().trim() !== ''));
  const headerIndex = findHeaderRow(rows);
  const headers = (rows[headerIndex] || []).map((h) => (h ?? '').toString().replace(/^\ufeff/, '').trim());
  const dataRows = rows.slice(headerIndex + 1);
  const format = detectFormat(headers, rows.slice(0, headerIndex));

  let parseResult;
  if (format === 'emis' || format === 'emis_2022') {
    parseResult = parseEmis(headers, dataRows);
  } else {
    // SystmOne, or unknown: try SystmOne, then EMIS
    parseResult = parseSystmOne(headers, dataRows);
    if (format === 'unknown' && parseResult.patients.length === 0) parseResult = parseEmis(headers, dataRows);
  }

  if (parseResult.patients.length === 0) {
    parseResult.warnings.push(
      'No valid patient records found. Please ensure the file is a valid GSF register export from SystmOne.'
    );
  }

  return {
    patients: parseResult.patients,
    format: format === 'unknown' && parseResult.patients.length > 0 ? 'systmone' : format,
    parseDate: new Date(),
    warnings: parseResult.warnings,
    dataAvailable: parseResult.dataAvailable || null,
    diagnostics: parseResult.diagnostics || null,
  };
}

// Parse CSV text (used by tests and anything that already has the file contents)
export function parseGSFText(text) {
  const results = Papa.parse(text, { header: false, skipEmptyLines: 'greedy' });
  return parseGSFRows(results.data);
}

// Parse a GSF register CSV File. Returns a Promise resolving to a report.
export function parseGSFReport(file) {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: false,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        try {
          resolve(parseGSFRows(results.data));
        } catch (error) {
          reject(new Error(`Failed to parse GSF report: ${error.message || error}`));
        }
      },
      error: (error) => reject(new Error(`CSV parsing error: ${error.message}`)),
    });
  });
}

/* --------------------------- Transforms ------------------------------- */

const INDICATOR_CHECKS = {
  qof_register: (p) => p.onQofRegister,
  epaccs_sharing: (p) => p.epaccsSharing,
  lpa: (p) => p.lpa,
  adrt: (p) => p.adrt,
  respect: (p) => p.respect || p.respectScanned,
  respect_scanned: (p) => p.respectScanned,
  aware_prognosis: (p) => p.awareOfPrognosis,
  carer_recorded: (p) => !!p.informalCarer,
  carer_needs_assessed: (p) => p.carerNeedsAssessed,
  ppc: (p) => !!p.preferredPlaceCare,
  ppd: (p) => !!p.preferredPlaceDeath1,
  ppd_discussed: (p) => p.ppdDiscussed,
  resus_status: (p) => !!p.resuscitationStatus,
  resus_discussed: (p) => p.resuscitationDiscussed,
  ds1500: (p) => p.ds1500,
  fast_track: (p) => !!p.fastTrack,
  hospice_at_home: (p) => p.hospiceAtHome,
  anticipatory_meds: (p) => p.anticipatoryPrescribing,
  syringe_pump: (p) => !!p.syringePump,
  date_of_death: (p) => !!p.dateOfDeath,
  actual_place_death: (p) => !!p.actualPlaceDeath,
  death_discussed: (p) => p.deathDiscussedAtGsf,
  bereavement_support: (p) => p.bereavementSupport,
};

// False only when the export had no source for this indicator (the example data has everything)
export function isDataAvailable(report, id) {
  return report?.dataAvailable?.[id] !== false;
}

// Generate comprehensive summary statistics
export function generateSummary(report) {
  const patients = report.patients;
  const totalPatients = patients.length;
  const currentPatients = patients.filter((p) => p.registrationStatus === 'current').length;
  const deceasedPatients = patients.filter((p) => p.registrationStatus === 'deceased').length;

  const byStage = { red: 0, amber: 0, green: 0, blue: 0, none: 0 };
  for (const patient of patients) {
    if (patient.gsfStage) byStage[patient.gsfStage]++;
    else byStage.none++;
  }

  const indicatorRates = {};
  for (const [id, checkFn] of Object.entries(INDICATOR_CHECKS)) {
    const count = patients.filter(checkFn).length;
    indicatorRates[id] = {
      count,
      percentage: totalPatients > 0 ? Math.round((count / totalPatients) * 100) : 0,
      available: isDataAvailable(report, id),
    };
  }

  // Place of death match analysis (deceased patients only)
  const deceased = patients.filter((p) => p.registrationStatus === 'deceased');
  let matched = 0;
  let notMatched = 0;
  let unknown = 0;
  for (const patient of deceased) {
    if (patient.preferredPlaceDeath1 && patient.actualPlaceDeath) {
      if (patient.preferredPlaceDeath1 === patient.actualPlaceDeath) matched++;
      else notMatched++;
    } else {
      unknown++;
    }
  }

  const byDiagnosis = { cancer: 0, ckd: 0, copd: 0, dementia: 0, heart_failure: 0, other: 0 };
  for (const patient of patients) {
    for (const cat of patient.diagnosisCategories) byDiagnosis[cat]++;
    if (patient.diagnosisCategories.length === 0 && patient.diagnosis.length > 0) byDiagnosis.other++;
  }

  return {
    totalPatients,
    currentPatients,
    deceasedPatients,
    byStage,
    indicatorRates,
    placeOfDeathMatch: { matched, notMatched, unknown },
    byDiagnosis,
  };
}

// deceasedFilter: 'included' (show all), 'excluded' (hide deceased), 'only' (show only deceased)
export function filterPatients(patients, stage, status = 'all', deceasedFilter = 'included') {
  return patients.filter((p) => {
    const isDeceased = p.registrationStatus === 'deceased';
    if (deceasedFilter === 'excluded' && isDeceased) return false;
    if (deceasedFilter === 'only' && !isDeceased) return false;
    if (stage !== 'all') {
      if (stage === null && p.gsfStage !== null) return false;
      if (stage !== null && p.gsfStage !== stage) return false;
    }
    if (status !== 'all' && p.registrationStatus !== status) return false;
    return true;
  });
}

export function sortPatients(patients, column, direction) {
  const sorted = [...patients];
  const stageOrder = { red: 4, amber: 3, green: 2, blue: 1 };

  sorted.sort((a, b) => {
    let aVal = '';
    let bVal = '';
    switch (column) {
      case 'name': aVal = (a.name || '').toLowerCase(); bVal = (b.name || '').toLowerCase(); break;
      case 'nhsNumber': aVal = a.nhsNumber; bVal = b.nhsNumber; break;
      case 'gsfStage': aVal = a.gsfStage ? stageOrder[a.gsfStage] : 0; bVal = b.gsfStage ? stageOrder[b.gsfStage] : 0; break;
      case 'doctor': aVal = a.doctor || ''; bVal = b.doctor || ''; break;
      case 'status': aVal = a.registrationStatus === 'deceased' ? 1 : 0; bVal = b.registrationStatus === 'deceased' ? 1 : 0; break;
      default: return 0;
    }
    if (aVal < bVal) return direction === 'asc' ? -1 : 1;
    if (aVal > bVal) return direction === 'asc' ? 1 : -1;
    return 0;
  });

  return sorted;
}

export function groupByStage(patients) {
  const groups = { red: [], amber: [], green: [], blue: [], none: [], deceased: [] };
  for (const patient of patients) {
    if (patient.registrationStatus === 'deceased') groups.deceased.push(patient);
    else if (patient.gsfStage) groups[patient.gsfStage].push(patient);
    else groups.none.push(patient);
  }
  return groups;
}

/* --------------------------- Sample data ------------------------------ */

const SAMPLE_FIRST_NAMES = ['John', 'Margaret', 'David', 'Susan', 'Robert', 'Patricia', 'James', 'Mary', 'William', 'Elizabeth', 'Thomas', 'Dorothy', 'George', 'Joan', 'Arthur', 'Edith', 'Frank', 'Brenda', 'Harold', 'Sheila'];
const SAMPLE_SURNAMES = ['Smith', 'Jones', 'Taylor', 'Brown', 'Williams', 'Wilson', 'Johnson', 'Davies', 'Robinson', 'Wright', 'Thompson', 'Evans', 'Walker', 'Roberts', 'Green', 'Hall', 'Wood', 'Clarke', 'Patel', 'Hughes'];

function randomFrom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randomBool(probability = 0.5) { return Math.random() < probability; }
function randomDate(start, end) { return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime())); }
function generateNhsNumber() {
  let digits = '';
  for (let i = 0; i < 10; i++) digits += Math.floor(Math.random() * 10);
  return digits;
}

function generateSamplePatient(isDeceased = false) {
  const gsfStages = ['red', 'amber', 'green', 'blue', null];
  const places = ['home', 'hospice', 'hospital', 'care_home', 'nursing_home'];
  const formalCareTypes = ['dn', 'cm', 'sw', 'cn', 'other'];
  const diagnosisCategories = ['cancer', 'ckd', 'copd', 'dementia', 'heart_failure'];

  const stage = isDeceased ? randomFrom(['red', 'amber', 'green', null]) : randomFrom(gsfStages);
  const isHighPriority = stage === 'red' || stage === 'amber';
  const base = isHighPriority ? 0.8 : 0.6;

  const patient = {
    ...createEmptyPatient(generateNhsNumber()),
    name: `${randomFrom(SAMPLE_SURNAMES)}, ${randomFrom(SAMPLE_FIRST_NAMES)}`,
    registrationStatus: isDeceased ? 'deceased' : 'current',
    gsfStage: stage,
    carerNeedsAssessed: randomBool(base * 0.7),
    onQofRegister: randomBool(0.95),
    epaccsSharing: randomBool(base * 0.8),
    awareOfPrognosis: randomBool(base),
    lpa: randomBool(base * 0.6),
    adrt: randomBool(base * 0.5),
    respect: randomBool(base * 0.7),
    respectScanned: randomBool(base * 0.5),
    resuscitationStatus: randomBool(base * 0.8) ? randomFrom(['for_resus', 'not_for_resus']) : null,
    resuscitationDiscussed: randomBool(base * 0.75),
    preferredPlaceCare: randomBool(base * 0.85) ? randomFrom(['home', 'hospice', 'care_home']) : null,
    preferredPlaceDeath1: randomBool(base) ? randomFrom(['home', 'hospice', 'hospital']) : null,
    ppdDiscussed: randomBool(base * 0.7),
    ds1500: randomBool(base * 0.5),
    fastTrack: randomBool(base * 0.4) ? randomFrom(['applied', 'granted']) : null,
    hospiceAtHome: randomBool(base * 0.3),
    anticipatoryPrescribing: randomBool(base * 0.7),
    syringePump: isHighPriority && randomBool(0.3) ? randomFrom(['commenced', 'discontinued']) : null,
    respiteWishes: randomBool(0.2),
    actualPlaceDeath: isDeceased ? randomFrom(places) : null,
    deathDiscussedAtGsf: isDeceased && randomBool(0.7),
    bereavementSupport: isDeceased && randomBool(0.5),
  };

  if (randomBool(0.7)) patient.informalCarer = 'Carer recorded';

  if (randomBool(0.6)) {
    const numCareTypes = Math.floor(Math.random() * 3) + 1;
    for (let i = 0; i < numCareTypes; i++) {
      const careType = randomFrom(formalCareTypes);
      if (!patient.formalCare.includes(careType)) patient.formalCare.push(careType);
    }
  }

  const numDiagnoses = Math.floor(Math.random() * 3) + 1;
  for (let i = 0; i < numDiagnoses; i++) {
    const diag = randomFrom(diagnosisCategories);
    if (!patient.diagnosisCategories.includes(diag)) patient.diagnosisCategories.push(diag);
  }

  if (isDeceased) {
    patient.dateOfDeath = randomDate(new Date(Date.now() - 365 * 864e5), new Date());
  }

  return patient;
}

// Generate a realistic sample GSF register (~20 patients) for the example view
export function generateSampleReport() {
  const patients = [];
  const counts = {
    red: Math.floor(Math.random() * 2) + 2,
    amber: Math.floor(Math.random() * 2) + 3,
    green: Math.floor(Math.random() * 3) + 5,
    blue: Math.floor(Math.random() * 2) + 3,
  };

  for (let i = 0; i < counts.red; i++) {
    const p = generateSamplePatient();
    p.gsfStage = 'red';
    p.anticipatoryPrescribing = randomBool(0.9);
    p.preferredPlaceDeath1 = randomFrom(['home', 'hospice']);
    p.resuscitationStatus = randomFrom(['for_resus', 'not_for_resus']);
    patients.push(p);
  }
  for (let i = 0; i < counts.amber; i++) { const p = generateSamplePatient(); p.gsfStage = 'amber'; patients.push(p); }
  for (let i = 0; i < counts.green; i++) { const p = generateSamplePatient(); p.gsfStage = 'green'; patients.push(p); }
  for (let i = 0; i < counts.blue; i++) { const p = generateSamplePatient(); p.gsfStage = 'blue'; patients.push(p); }

  const noStageCount = Math.floor(Math.random() * 2) + 1;
  for (let i = 0; i < noStageCount; i++) { const p = generateSamplePatient(); p.gsfStage = null; patients.push(p); }

  const deceasedCount = Math.floor(Math.random() * 2) + 3;
  for (let i = 0; i < deceasedCount; i++) patients.push(generateSamplePatient(true));

  return {
    patients,
    format: 'systmone',
    parseDate: new Date(),
    warnings: [],
    dataAvailable: null,
    diagnostics: null,
    practiceInfo: { name: 'Demo Practice', totalPatients: patients.length },
  };
}
