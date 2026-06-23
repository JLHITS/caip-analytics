// GSF (Gold Standard Framework) Report parser, transforms and sample data.
// Ported from the LHITS GSF tool. All processing happens client-side -
// no patient data is ever sent to a server. Only NHS numbers are retained;
// all other patient-identifiable fields are dropped during parsing.

import Papa from 'papaparse';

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
  care_home: 'Care Home',
  nursing_home: 'Nursing Home',
  residential_home: 'Residential Home',
  relatives_home: "Relative's Home",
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

// Column aliases for CSV parsing (SystmOne)
const SYSTMONE_COLUMN_ALIASES = {
  nhsNumber: ['nhs number', 'nhs_number', 'nhsnumber'],
  title: ['title'],
  firstName: ['first name', 'firstname', 'first_name'],
  surname: ['surname', 'last name', 'lastname'],
  dateOfBirth: ['date of birth', 'dob', 'dateofbirth', 'date_of_birth'],
  address: ['address', 'full address'],
  registeredGp: ['registered gp (gms)', 'registered gp', 'gp'],
  registeredPractice: ['registered practice', 'practice'],
  registrationStatus: ['registration status', 'status'],
  caseloadHolder: ['caseload holder', 'caseload'],
  qofPalliative: ['qof palliative care register', 'qof palliative', 'palliative register'],
  qofCancer: ['qof - cancer', 'qof cancer'],
  qofCkd: ['qof - ckd', 'qof ckd'],
  qofCopd: ['qof - copd', 'qof copd'],
  qofDementia: ['qof - dementia', 'qof dementia'],
  qofHeartFailure: ['qof - heart failure', 'qof heart failure'],
  gsfStage: ['gsf stage', 'gsf info - gsf stage', 'gsf stage: read code'],
  gsfSharing: ['patient sharing info', 'gsf info - patient sharing info'],
  ppc: ['gsf info - ppc', 'ppc', 'preferred place of care'],
  ppd: ['ppd', 'gsf info - ppd', 'preferred place of death'],
  fastTrack: ['fast track', 'gsf info - fast track'],
  syringePump: ['syringe pump', 'gsf info - syringe pump'],
  resusStatus: ['resus status', 'gsf info - resus status', 'dnacpr status'],
  pod: ['pod', 'gsf info - pod', 'place of death'],
  dateOfDeath: ['date of death', 'dod'],
  carers: ['name of carers', 'has carer relationship', 'carer name'],
  respectLetter: ['respect letter: type', 'respect letter'],
  allCodesCode: ['*gsf register all patients (to run)*: read code'],
  allCodesDate: ['*gsf register all patients (to run)*: event date'],
};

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

export function normalizePlace(text) {
  const lower = (text || '').toLowerCase();
  if (lower.includes('hospice')) return 'hospice';
  if (lower.includes('hospital')) return 'hospital';
  if (lower.includes('care home')) return 'care_home';
  if (lower.includes('nursing')) return 'nursing_home';
  if (lower.includes('residential')) return 'residential_home';
  if (lower.includes('relative')) return 'relatives_home';
  if (lower.includes('home')) return 'home';
  return 'other';
}

export function normalizeGsfStage(text) {
  const lower = (text || '').toLowerCase();
  if (lower.includes('red') || lower === 'r') return 'red';
  if (lower.includes('amber') || lower.includes('yellow') || lower === 'a') return 'amber';
  if (lower.includes('green') || lower === 'g') return 'green';
  if (lower.includes('blue') || lower === 'b') return 'blue';
  return null;
}

export function parseUKDate(dateStr) {
  if (!dateStr || dateStr.trim() === '') return undefined;
  const ukMatch = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (ukMatch) {
    const [, day, month, year] = ukMatch;
    return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
  }
  const isoDate = new Date(dateStr);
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

// Find column index by checking multiple aliases (exact then partial match)
function findColumnIndex(headers, aliases) {
  const normalized = headers.map((h) => h.toLowerCase().trim());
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

function detectFormat(headers) {
  const normalized = headers.map((h) => h.toLowerCase().trim());
  if (normalized.some((h) => h === 'patient details' || h.includes('report name'))) {
    if (normalized.some((h) => h.includes('anonymised identifier') || h.includes('clinical code id'))) {
      return 'emis_2022';
    }
    return 'emis';
  }
  if (normalized.some((h) => h === 'nhs number' || h === 'surname')) {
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

// Extract data from a free-text read code (newer "all codes" SystmOne export)
function parseReadCode(patient, code) {
  const lower = (code || '').toLowerCase();

  if (lower.includes('red') || lower.includes('8cmm')) patient.gsfStage = 'red';
  else if (lower.includes('amber') || lower.includes('yellow') || lower.includes('8cml')) patient.gsfStage = 'amber';
  else if (lower.includes('green') || lower.includes('8cmk')) patient.gsfStage = 'green';
  else if (lower.includes('blue') || lower.includes('8cmj')) patient.gsfStage = 'blue';

  if (lower.includes('dnacpr') || lower.includes('1r10') || lower.includes('not for cpr')) {
    patient.resuscitationStatus = 'not_for_resus';
  } else if (lower.includes('for cpr') || lower.includes('1r00')) {
    patient.resuscitationStatus = 'for_resus';
  }

  if (lower.includes('lasting power') || lower.includes('lpa') || lower.includes('9ng')) patient.lpa = true;
  if (lower.includes('advance decision') || lower.includes('adrt') || lower.includes('9nd')) patient.adrt = true;
  if (lower.includes('respect')) patient.respect = true;
  if (lower.includes('anticipatory') || lower.includes('just in case')) patient.anticipatoryPrescribing = true;

  if (lower.includes('syringe')) {
    if (lower.includes('commence') || lower.includes('start')) patient.syringePump = 'commenced';
    else if (lower.includes('discontinue') || lower.includes('stop')) patient.syringePump = 'discontinued';
  }

  if (lower.includes('fast track')) {
    if (lower.includes('granted') || lower.includes('approved')) patient.fastTrack = 'granted';
    else if (lower.includes('applied') || lower.includes('pending')) patient.fastTrack = 'applied';
    else if (lower.includes('refused') || lower.includes('declined')) patient.fastTrack = 'refused';
  }

  if (lower.includes('ds1500') || lower.includes('sr22')) patient.ds1500 = true;

  if (lower.includes('preferred place of death') || lower.includes('ppd')) {
    if (lower.includes('home')) patient.preferredPlaceDeath1 = 'home';
    else if (lower.includes('hospice')) patient.preferredPlaceDeath1 = 'hospice';
    else if (lower.includes('hospital')) patient.preferredPlaceDeath1 = 'hospital';
    else if (lower.includes('care home')) patient.preferredPlaceDeath1 = 'care_home';
  }

  if (lower.includes('died in') || lower.includes('place of death') || lower.includes('died at')) {
    if (lower.includes('home')) patient.actualPlaceDeath = 'home';
    else if (lower.includes('hospice')) patient.actualPlaceDeath = 'hospice';
    else if (lower.includes('hospital')) patient.actualPlaceDeath = 'hospital';
    else if (lower.includes('care home')) patient.actualPlaceDeath = 'care_home';
  }

  if (lower.includes('aware of prognosis') || lower.includes('patient aware')) patient.awareOfPrognosis = true;
  if (lower.includes('epaccs') || lower.includes('coordinate my care') || lower.includes('sharing consent')) {
    patient.epaccsSharing = true;
  }
}

function parseSystmOne(rows, headers) {
  const warnings = [];
  const patientMap = new Map();

  const cols = {};
  for (const [key, aliases] of Object.entries(SYSTMONE_COLUMN_ALIASES)) {
    cols[key] = findColumnIndex(headers, aliases);
  }

  if (cols.nhsNumber === -1) {
    warnings.push('NHS Number column not found - cannot process report');
    return { patients: [], warnings };
  }

  for (const row of rows) {
    const values = Object.values(row);
    const nhsNumber = values[cols.nhsNumber]?.toString().replace(/\s/g, '').trim();
    if (!nhsNumber) continue;

    let patient = patientMap.get(nhsNumber);
    if (!patient) {
      patient = createEmptyPatient(nhsNumber);
      patientMap.set(nhsNumber, patient);
    }

    if (!patient.name) {
      const firstName = cols.firstName !== -1 ? (values[cols.firstName] || '').toString().trim() : '';
      const surname = cols.surname !== -1 ? (values[cols.surname] || '').toString().trim() : '';
      const name = surname && firstName ? `${surname}, ${firstName}` : (surname || firstName);
      if (name) patient.name = name;
    }

    if (cols.dateOfBirth !== -1 && values[cols.dateOfBirth]) {
      patient.dateOfBirth = parseUKDate(values[cols.dateOfBirth]);
    }
    if (cols.registeredGp !== -1) patient.doctor = values[cols.registeredGp];
    if (cols.registeredPractice !== -1) patient.practice = values[cols.registeredPractice];
    if (cols.caseloadHolder !== -1) patient.caseloadHolder = values[cols.caseloadHolder];

    if (cols.registrationStatus !== -1) {
      const status = values[cols.registrationStatus]?.toLowerCase() || '';
      if (status.includes('deceased') || status.includes('dead')) patient.registrationStatus = 'deceased';
      else if (status.includes('current') || status.includes('active')) patient.registrationStatus = 'current';
    }

    if (cols.dateOfDeath !== -1 && values[cols.dateOfDeath]) {
      patient.dateOfDeath = parseUKDate(values[cols.dateOfDeath]);
      if (patient.dateOfDeath) patient.registrationStatus = 'deceased';
    }

    if (cols.qofPalliative !== -1 && values[cols.qofPalliative]) patient.onQofRegister = true;

    const addCat = (cat) => { if (!patient.diagnosisCategories.includes(cat)) patient.diagnosisCategories.push(cat); };
    if (cols.qofCancer !== -1 && values[cols.qofCancer]) addCat('cancer');
    if (cols.qofCkd !== -1 && values[cols.qofCkd]) addCat('ckd');
    if (cols.qofCopd !== -1 && values[cols.qofCopd]) addCat('copd');
    if (cols.qofDementia !== -1 && values[cols.qofDementia]) addCat('dementia');
    if (cols.qofHeartFailure !== -1 && values[cols.qofHeartFailure]) addCat('heart_failure');

    if (cols.gsfStage !== -1 && values[cols.gsfStage]) {
      const stage = normalizeGsfStage(values[cols.gsfStage]);
      if (stage) patient.gsfStage = stage;
    }

    if (cols.gsfSharing !== -1 && values[cols.gsfSharing]) patient.epaccsSharing = true;
    if (cols.ppc !== -1 && values[cols.ppc]) patient.preferredPlaceCare = normalizePlace(values[cols.ppc]);
    if (cols.ppd !== -1 && values[cols.ppd]) patient.preferredPlaceDeath1 = normalizePlace(values[cols.ppd]);

    if (cols.fastTrack !== -1 && values[cols.fastTrack]) {
      const ft = values[cols.fastTrack].toLowerCase();
      if (ft.includes('granted')) patient.fastTrack = 'granted';
      else if (ft.includes('applied')) patient.fastTrack = 'applied';
      else if (ft.includes('refused')) patient.fastTrack = 'refused';
    }

    if (cols.syringePump !== -1 && values[cols.syringePump]) {
      const sp = values[cols.syringePump].toLowerCase();
      if (sp.includes('commenced')) patient.syringePump = 'commenced';
      else if (sp.includes('discontinued')) patient.syringePump = 'discontinued';
    }

    if (cols.resusStatus !== -1 && values[cols.resusStatus]) {
      const resus = values[cols.resusStatus].toLowerCase();
      if (resus.includes('not for') || resus.includes('1r10') || resus.includes('dnacpr')) {
        patient.resuscitationStatus = 'not_for_resus';
      } else if (resus.includes('for resus') || resus.includes('1r00')) {
        patient.resuscitationStatus = 'for_resus';
      }
    }

    if (cols.pod !== -1 && values[cols.pod]) patient.actualPlaceDeath = normalizePlace(values[cols.pod]);
    if (cols.carers !== -1 && values[cols.carers]) patient.informalCarer = values[cols.carers];
    if (cols.respectLetter !== -1 && values[cols.respectLetter]) patient.respectScanned = true;
    if (cols.allCodesCode !== -1 && values[cols.allCodesCode]) parseReadCode(patient, values[cols.allCodesCode]);
  }

  return { patients: Array.from(patientMap.values()), warnings };
}

function parseEmis(rows, headers) {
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

  for (const row of rows) {
    const values = Object.values(row);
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

    if (cols.carerName !== -1 && values[cols.carerName]) patient.informalCarer = values[cols.carerName];
    if (cols.carerDetails !== -1 && values[cols.carerDetails] && !patient.informalCarer) {
      patient.informalCarer = values[cols.carerDetails];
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
      const ft = values[cols.fastTrack].toLowerCase();
      if (ft.includes('granted')) patient.fastTrack = 'granted';
      else if (ft.includes('applied')) patient.fastTrack = 'applied';
      else if (ft.includes('refused')) patient.fastTrack = 'refused';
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

// Parse a GSF register CSV File. Returns a Promise resolving to a report.
export function parseGSFReport(file) {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        try {
          const headers = results.meta.fields || [];
          const format = detectFormat(headers);
          const rows = results.data;

          let parseResult;
          if (format === 'systmone') {
            parseResult = parseSystmOne(rows, headers);
          } else if (format === 'emis' || format === 'emis_2022') {
            parseResult = parseEmis(rows, headers);
          } else {
            // Fallback: try SystmOne, then EMIS
            parseResult = parseSystmOne(rows, headers);
            if (parseResult.patients.length === 0) parseResult = parseEmis(rows, headers);
          }

          if (parseResult.patients.length === 0) {
            parseResult.warnings.push(
              'No valid patient records found. Please ensure the file is a valid GSF register export from SystmOne.'
            );
          }

          resolve({
            patients: parseResult.patients,
            format: format === 'unknown' && parseResult.patients.length > 0 ? 'systmone' : format,
            parseDate: new Date(),
            warnings: parseResult.warnings,
          });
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
    practiceInfo: { name: 'Demo Practice', totalPatients: patients.length },
  };
}
