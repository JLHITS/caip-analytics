/**
 * SystmConnect Data Parser
 * Parses TPP SystmOne SystmConnect extract files
 *
 * Supports two export formats:
 *   - Legacy (per-submission): ID, ODS Code, Submitted, Access method, Patient name, Age, Sex,
 *     Submission started/completed, Type (Clinical/Admin), Clinical/Admin type, Outcome, Outcome recorded
 *   - Reporting (longer time windows): Category, Latest priority, Outcome, Submitted by, Submitted date,
 *     Time from submitted to outcome (mins), Type, Submitted to site, Sex, Patient ID,
 *     Outcome recorded by, Age in years, Ethnicity, Occupation, Postcode
 */
import * as XLSX from 'xlsx';

// Expected columns for legacy format
const LEGACY_EXPECTED_COLUMNS = [
  'ID', 'ODS Code', 'Submitted', 'Access method', 'Submission source',
  'Patient name', 'Age', 'Sex', 'Submission started', 'Submission completed',
  'Type', 'Clinical problem type', 'Admin activity type', 'Response preference',
  'Outcome', 'Outcome recorded'
];

// Signature columns for the new reporting format (must all be present)
const NEW_FORMAT_SIGNATURE = [
  'category', 'latest priority', 'time from submitted to outcome recorded'
];

// Default outcome grouping rules
export const DEFAULT_OUTCOME_GROUPS = {
  'Appointment': {
    keywords: ['appointment', 'appt', 'booked', 'offered', 'face to face', 'f2f', 'telephone', 'video', 'same day', 'routine', 'embargo', 'home visit', 'continuity', 'extended hours', 'nurse', 'pharmacist', 'physio', 'paramedic', 'gp'],
    color: '#22c55e',
  },
  'Advice / Self-care': {
    keywords: ['advice', 'self care', 'self-care', 'information', 'reassurance'],
    color: '#3b82f6',
  },
  'Prescription / Meds': {
    keywords: ['prescription', 'medication', 'repeat', 'issued', 'rx', 'meds'],
    color: '#8b5cf6',
  },
  'Signposting / Redirect': {
    keywords: ['signposting', 'signpost', 'pharmacy first', 'redirect', 'other service', 'refer to'],
    color: '#f59e0b',
  },
  'Tests / Results / Admin': {
    keywords: ['test', 'result', 'ice', 'blood', 'letter', 'fit note', 'med3', 'sick note', 'report'],
    color: '#06b6d4',
  },
  'No action required': {
    keywords: ['no response required', 'no action', 'resolved', 'self-resolved'],
    color: '#64748b',
  },
  'Timed out / No response': {
    keywords: ['timed out', 'no response', 'expired', 'not responded'],
    color: '#ef4444',
  },
  'Inappropriate / Rejected': {
    keywords: ['inappropriate', 'duplicate', 'spam', 'rejected', 'invalid'],
    color: '#dc2626',
  },
  'Referral': {
    keywords: ['referral', 'referred', '2ww', 'urgent referral'],
    color: '#ec4899',
  },
  'Other / Unknown': {
    keywords: [],
    color: '#94a3b8',
    isDefault: true,
  },
};

// Appointment subtypes for capacity planning
export const APPOINTMENT_SUBTYPES = {
  'F2F Same Day': ['face to face same day', 'f2f same day', 'same day face'],
  'F2F Routine': ['face to face routine', 'f2f routine', 'routine face'],
  'Telephone Same Day': ['telephone same day', 'phone same day'],
  'Telephone Routine': ['telephone routine', 'phone routine'],
  'Video': ['video'],
  'Home Visit': ['home visit', 'visit'],
  'Extended Hours': ['extended hours', 'extended access'],
  'Continuity': ['continuity', 'usual gp'],
  'Nurse': ['nurse'],
  'Pharmacist': ['pharmacist', 'pharmacy'],
  'Physio': ['physio', 'physiotherapist'],
  'Other Appointment': [],
};

// Age bands for demographic analysis
export const AGE_BANDS = [
  { label: '0-4', min: 0, max: 4 },
  { label: '5-17', min: 5, max: 17 },
  { label: '18-24', min: 18, max: 24 },
  { label: '25-44', min: 25, max: 44 },
  { label: '45-64', min: 45, max: 64 },
  { label: '65-74', min: 65, max: 74 },
  { label: '75+', min: 75, max: 999 },
];

// Priority order for the new format
export const PRIORITY_ORDER = ['Low', 'Medium', 'High', 'Very High'];
export const PRIORITY_COLORS = {
  'Low': '#22c55e',
  'Medium': '#f59e0b',
  'High': '#ef4444',
  'Very High': '#dc2626',
  'Unknown': '#94a3b8',
};

/**
 * Parse mixed date formats (e.g., "15/01/2026 07:40" and "20 Jan 2026 11:02")
 */
export const parseFlexibleDate = (value) => {
  if (!value) return null;

  // If already a Date
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;

  // If Excel serial number
  if (typeof value === 'number') {
    const utcDays = Math.floor(value - 25569);
    const utcValue = utcDays * 86400;
    const date = new Date(utcValue * 1000);

    // Handle time fraction
    const timeFraction = value - Math.floor(value);
    if (timeFraction > 0) {
      const totalMinutes = Math.round(timeFraction * 24 * 60);
      date.setUTCHours(Math.floor(totalMinutes / 60), totalMinutes % 60, 0, 0);
    }
    return date;
  }

  const str = String(value).trim();
  if (!str) return null;

  // Try DD/MM/YYYY HH:mm format
  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(\d{1,2}):(\d{2})?$/);
  if (slashMatch) {
    const [, day, month, year, hours, minutes = '0'] = slashMatch;
    return new Date(year, month - 1, day, hours, minutes);
  }

  // Try DD/MM/YYYY format (no time)
  const slashDateOnly = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashDateOnly) {
    const [, day, month, year] = slashDateOnly;
    return new Date(year, month - 1, day);
  }

  // Try "20 Jan 2026 11:02" format
  const textMatch = str.match(/^(\d{1,2})\s+(\w{3,})\s+(\d{4})\s*(\d{1,2})?:?(\d{2})?$/);
  if (textMatch) {
    const [, day, monthName, year, hours = '0', minutes = '0'] = textMatch;
    const monthMap = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
    };
    const month = monthMap[monthName.toLowerCase().substring(0, 3)];
    if (month !== undefined) {
      return new Date(year, month, day, hours, minutes);
    }
  }

  // Try ISO format or native parsing
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Get age band for a given age
 */
export const getAgeBand = (age) => {
  if (age === null || age === undefined || isNaN(age)) return 'Unknown';
  const band = AGE_BANDS.find(b => age >= b.min && age <= b.max);
  return band ? band.label : 'Unknown';
};

/**
 * Classify outcome into an outcome group
 */
export const classifyOutcome = (outcome, customMapping = {}) => {
  if (!outcome) return 'Other / Unknown';

  const lowerOutcome = outcome.toLowerCase().trim();

  // Check custom mapping first
  if (customMapping[lowerOutcome]) {
    return customMapping[lowerOutcome];
  }

  // Check each group's keywords
  for (const [groupName, config] of Object.entries(DEFAULT_OUTCOME_GROUPS)) {
    if (config.isDefault) continue;
    if (config.keywords.some(kw => lowerOutcome.includes(kw))) {
      return groupName;
    }
  }

  return 'Other / Unknown';
};

/**
 * Classify appointment into a subtype
 */
export const classifyAppointmentSubtype = (outcome) => {
  if (!outcome) return 'Other Appointment';

  const lowerOutcome = outcome.toLowerCase().trim();

  for (const [subtype, keywords] of Object.entries(APPOINTMENT_SUBTYPES)) {
    if (keywords.length === 0) continue;
    if (keywords.some(kw => lowerOutcome.includes(kw))) {
      return subtype;
    }
  }

  return 'Other Appointment';
};

/**
 * Truncate a UK postcode to its SECTOR (e.g. "NG2 7LQ" -> "NG2 7").
 *
 * The sector is the outward code plus the first digit of the inward code.
 * Sector granularity covers 500-3000 addresses - finer than the district
 * (~10k addresses) but still coarse enough that re-identification combined
 * with age/sex/ethnicity is statistically infeasible for everyday combinations.
 *
 * We intentionally drop the final two characters of the inward code (the
 * "unit" portion) since unit-level postcodes can map to as few as 15 households.
 */
export const truncatePostcode = (postcode) => {
  if (!postcode) return null;
  const cleaned = String(postcode).trim().toUpperCase();
  if (!cleaned) return null;
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2 && /^\d/.test(parts[1])) {
    // "NG2 7LQ" -> "NG2 7"
    return `${parts[0]} ${parts[1].charAt(0)}`;
  }
  // No inward code (rare) - return outward code only as a safe fallback
  const outwardMatch = cleaned.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?)/);
  return outwardMatch ? outwardMatch[1] : cleaned.substring(0, 4);
};

/**
 * Extract the postcode AREA (alphabetic prefix only) from a sector or postcode.
 * "NG2 7" -> "NG", "DE21 7" -> "DE", "S6 4" -> "S".
 */
export const extractPostcodeArea = (sectorOrPostcode) => {
  if (!sectorOrPostcode) return null;
  const match = String(sectorOrPostcode).trim().toUpperCase().match(/^([A-Z]{1,2})/);
  return match ? match[1] : null;
};

/**
 * Simplify SNOMED-coded ethnicity into a human-readable label.
 * "(XactH) White:Eng/Welsh/Scot/NI/Brit - England and Wales 2011 census" -> "White: English/Welsh/Scottish/N.Irish/British"
 */
export const simplifyEthnicity = (raw) => {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;

  // Strip leading SNOMED code: "(XactH) "
  let cleaned = str.replace(/^\([A-Za-z0-9.]+\)\s*/, '');
  // Strip trailing "- England and Wales 2011 census" / "- ethnic category 2001 census"
  cleaned = cleaned.replace(/\s*-\s*(England and Wales|Eng\+Wales)\s*(ethnic\s*cat(egory)?\s*)?(20\d\d)?\s*census\s*$/i, '');
  cleaned = cleaned.replace(/\s*-\s*ethnic\s*category\s*(20\d\d)?\s*census\s*$/i, '');
  // Collapse known abbreviations
  cleaned = cleaned.replace(/Eng\/Welsh\/Scot\/NI\/Brit/, 'English/Welsh/Scottish/N.Irish/British');
  cleaned = cleaned.replace(/Asian\/Asian Brit(ish)?:?/, 'Asian / Asian British:');
  return cleaned.trim() || null;
};

/**
 * Collapse simplified ethnicity into a top-level group (ONS broad categories).
 */
export const ethnicityGroup = (simplified) => {
  if (!simplified) return 'Unknown';
  const lower = simplified.toLowerCase();
  if (lower.includes('white')) return 'White';
  if (lower.includes('asian') || lower.includes('indian') || lower.includes('pakistani') || lower.includes('bangladesh') || lower.includes('chinese')) return 'Asian / Asian British';
  if (lower.includes('black') || lower.includes('african') || lower.includes('caribbean')) return 'Black / Black British';
  if (lower.includes('mixed')) return 'Mixed';
  if (lower.includes('arab')) return 'Other ethnic group';
  if (lower.includes('other')) return 'Other ethnic group';
  return 'Other / Not stated';
};

/**
 * Simplify SNOMED-coded occupation - strip leading "(code) " wrapper.
 */
export const simplifyOccupation = (raw) => {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  let cleaned = str.replace(/^\([A-Za-z0-9.]+\)\s*/, '').trim();
  // Some entries are just "Occupations" (placeholder) - treat as Unknown
  if (/^occupations?$/i.test(cleaned)) return null;
  if (/^patient occupation unknown$/i.test(cleaned)) return null;
  return cleaned || null;
};

/**
 * Detect which export format a workbook represents.
 * Returns 'new' (reporting format) or 'legacy' (per-submission format).
 */
export const detectExportFormat = (headers) => {
  const normalized = headers.map(h => String(h || '').trim().toLowerCase());
  const newMatch = NEW_FORMAT_SIGNATURE.every(sig =>
    normalized.some(h => h.includes(sig))
  );
  return newMatch ? 'new' : 'legacy';
};

/**
 * Validate SystmConnect file headers (legacy format)
 */
export const validateSystmConnectHeaders = (headers) => {
  const normalizedHeaders = headers.map(h => String(h || '').trim().toLowerCase());
  const expectedNormalized = LEGACY_EXPECTED_COLUMNS.map(h => h.toLowerCase());

  // Check if at least 60% of expected headers are present
  let matchCount = 0;
  for (const expected of expectedNormalized) {
    if (normalizedHeaders.some(h => h.includes(expected) || expected.includes(h))) {
      matchCount++;
    }
  }

  return matchCount / expectedNormalized.length >= 0.6;
};

/**
 * Parse SystmConnect data from workbook. Auto-detects format and routes to the
 * correct parser. Both formats produce the same row schema with new fields
 * populated when available.
 */
export const parseSystmConnectData = (workbook, customOutcomeMapping = {}) => {
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  // raw:true keeps original cell values (UK date strings stay as-is rather than
  // being coerced via a US-format guess); parseFlexibleDate handles every variant.
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true });

  if (data.length < 2) {
    throw new Error('File contains no data rows');
  }

  const headers = data[0];
  const format = detectExportFormat(headers);

  if (format === 'new') {
    return parseNewFormatRows(data, headers);
  }

  if (!validateSystmConnectHeaders(headers)) {
    throw new Error('File format does not match a known SystmConnect extract. Please ensure you are uploading either the per-submission export (with ID, Patient name, Submission started/completed columns) or the reporting export (with Category, Latest priority, Time from submitted to outcome columns).');
  }

  return parseLegacyRows(data, headers, customOutcomeMapping);
};

/**
 * Parse rows from the legacy per-submission export format.
 */
const parseLegacyRows = (data, headers, customOutcomeMapping) => {
  // Find column indices - try exact match first, then partial match
  const findCol = (name, excludePatterns = []) => {
    const lowerName = name.toLowerCase();
    const normalizedHeaders = headers.map(h => String(h || '').toLowerCase().trim());

    let idx = normalizedHeaders.findIndex(h => h === lowerName);
    if (idx !== -1) return idx;

    idx = normalizedHeaders.findIndex(h => {
      if (!h.includes(lowerName)) return false;
      for (const exclude of excludePatterns) {
        if (h.includes(exclude.toLowerCase())) return false;
      }
      return true;
    });
    return idx;
  };

  const findColMultiple = (names, excludePatterns = []) => {
    for (const name of names) {
      const idx = findCol(name, excludePatterns);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const cols = {
    id: findCol('id'),
    odsCode: findColMultiple(['ods code', 'odscode', 'ods']),
    accessMethod: findColMultiple(['access method', 'accessmethod', 'access']),
    submissionSource: findColMultiple(['submission source', 'source']),
    patientName: findColMultiple(['patient name', 'patientname', 'name']),
    age: findCol('age'),
    sex: findColMultiple(['sex', 'gender']),
    submissionStarted: findColMultiple(['submission started', 'started']),
    submissionCompleted: findColMultiple(['submission completed', 'completed'], ['outcome']),
    type: findCol('type'),
    clinicalProblemType: findColMultiple(['clinical problem type', 'clinical problem', 'problem type']),
    adminActivityType: findColMultiple(['admin activity type', 'admin activity', 'activity type']),
    responsePreference: findColMultiple(['response preference', 'preference']),
    outcome: findCol('outcome', ['recorded']),
    outcomeRecorded: findColMultiple(['outcome recorded', 'outcome date']),
  };

  cols.submitted = cols.submissionStarted;

  const rows = [];
  const dataQuality = {
    totalRows: 0,
    missingDates: 0,
    invalidDurations: 0,
    missingOutcomes: 0,
    missingType: 0,
    unparsedDates: 0,
  };

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row || row.length === 0 || row.every(cell => !cell)) continue;

    dataQuality.totalRows++;

    const submittedDt = parseFlexibleDate(row[cols.submitted]);
    const startedDt = parseFlexibleDate(row[cols.submissionStarted]);
    const completedDt = parseFlexibleDate(row[cols.submissionCompleted]);
    const outcomeRecordedDt = parseFlexibleDate(row[cols.outcomeRecorded]);

    if (!submittedDt) dataQuality.missingDates++;

    const type = String(row[cols.type] || '').trim();
    if (!type) dataQuality.missingType++;

    const outcome = row[cols.outcome] ? String(row[cols.outcome]).trim() : null;
    if (!outcome) dataQuality.missingOutcomes++;

    const age = parseInt(row[cols.age]);
    const ageBand = getAgeBand(age);

    let leadTimeMinutes = null;
    if (startedDt && completedDt) {
      leadTimeMinutes = (completedDt - startedDt) / (1000 * 60);
      if (leadTimeMinutes < 0) {
        dataQuality.invalidDurations++;
        leadTimeMinutes = null;
      }
    }

    let timeToOutcomeMinutes = null;
    if (completedDt && outcomeRecordedDt) {
      timeToOutcomeMinutes = (outcomeRecordedDt - completedDt) / (1000 * 60);
      if (timeToOutcomeMinutes < 0) {
        dataQuality.invalidDurations++;
        timeToOutcomeMinutes = null;
      }
    }

    const outcomeGroup = classifyOutcome(outcome, customOutcomeMapping);
    const isAppointment = outcomeGroup === 'Appointment';
    const appointmentSubtype = isAppointment ? classifyAppointmentSubtype(outcome) : null;

    const dow = submittedDt ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][submittedDt.getDay()] : null;
    const hourOfDay = submittedDt ? submittedDt.getHours() : null;
    const isWeekend = dow === 'Saturday' || dow === 'Sunday';

    rows.push({
      odsCode: String(row[cols.odsCode] || '').trim(),
      submittedDt,
      startedDt,
      completedDt,
      outcomeRecordedDt,
      accessMethod: String(row[cols.accessMethod] || '').trim() || null,
      submissionSource: String(row[cols.submissionSource] || '').trim() || null,
      age: isNaN(age) ? null : age,
      ageBand,
      sex: String(row[cols.sex] || '').trim() || null,
      type: type.toLowerCase() === 'clinical' ? 'Clinical' : type.toLowerCase() === 'admin' ? 'Admin' : type,
      clinicalProblemType: row[cols.clinicalProblemType] ? String(row[cols.clinicalProblemType]).trim() : null,
      adminActivityType: row[cols.adminActivityType] ? String(row[cols.adminActivityType]).trim() : null,
      responsePreference: String(row[cols.responsePreference] || '').trim() || null,
      outcome,
      outcomeGroup,
      isAppointment,
      appointmentSubtype,
      hasOutcome: !!outcome,
      leadTimeMinutes,
      timeToOutcomeMinutes,
      dow,
      hourOfDay,
      isWeekend,
      isCompleted: !!completedDt,
      hasOutcomeRecorded: !!outcomeRecordedDt,
      // New format fields - null for legacy
      category: null,
      priority: null,
      submittedBy: null,
      outcomeRecordedBy: null,
      requestSubtype: null,
      ethnicity: null,
      ethnicityGroup: null,
      occupation: null,
      postcodeArea: null,
      patientId: null,
      siteName: null,
    });
  }

  return { rows, dataQuality, format: 'legacy' };
};

/**
 * Parse rows from the new reporting export format.
 * Maps onto the shared row schema so the analyzer/UI work unchanged.
 */
const parseNewFormatRows = (data, headers) => {
  const normalized = headers.map(h => String(h || '').toLowerCase().trim());

  // First-occurrence finder (handles duplicate "Sex"/"Age in years" columns gracefully)
  const findFirst = (...needles) => {
    for (const needle of needles) {
      const n = needle.toLowerCase();
      const idx = normalized.findIndex(h => h === n);
      if (idx !== -1) return idx;
    }
    for (const needle of needles) {
      const n = needle.toLowerCase();
      const idx = normalized.findIndex(h => h.includes(n));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const cols = {
    category: findFirst('category'),
    priority: findFirst('latest priority', 'priority'),
    outcome: findFirst('outcome'),
    submittedBy: findFirst('submitted by'),
    submittedDate: findFirst('submitted date'),
    timeMins: findFirst('time from submitted to outcome recorded (mins)', 'time from submitted to outcome'),
    type: findFirst('type'),
    site: findFirst('submitted to site'),
    sex: findFirst('sex'),
    patientId: findFirst('patient id'),
    outcomeRecordedBy: findFirst('outcome recorded by'),
    age: findFirst('age in years'),
    ethnicity: findFirst('ethnicity'),
    occupation: findFirst('occupation'),
    postcode: findFirst('postcode'),
    org: findFirst('organisation name'),
  };

  const rows = [];
  const dataQuality = {
    totalRows: 0,
    missingDates: 0,
    invalidDurations: 0,
    missingOutcomes: 0,
    missingType: 0,
    unparsedDates: 0,
  };

  // Classify the raw "Type" column into Clinical vs Admin demand.
  // Clinical = a genuine clinical assessment request. Per the TPP SystmConnect
  // request taxonomy these are: New Condition, Existing Condition, Follow Up and
  // Non-urgent Medical Condition. Everything else (Medication Query/Request,
  // Fit Note, Test Result, Letter, Admin (Miscellaneous), Self-Referral, ...)
  // is administrative workload. We retain the original value as `requestSubtype`
  // for filtering, and map to Clinical/Admin so existing analyzer code keeps working.
  const CLINICAL_TYPE_PATTERNS = [
    'new condition', 'existing condition',
    'follow up', 'follow-up', 'followup',
    'non-urgent medical', 'non urgent medical',
  ];
  const classifyType = (raw) => {
    if (!raw) return 'Admin';
    const lower = raw.toLowerCase().trim();
    // Legacy extracts already label rows Clinical/Admin directly.
    if (lower === 'clinical') return 'Clinical';
    if (lower === 'admin') return 'Admin';
    return CLINICAL_TYPE_PATTERNS.some(p => lower.includes(p)) ? 'Clinical' : 'Admin';
  };

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row || row.length === 0 || row.every(cell => !cell)) continue;

    dataQuality.totalRows++;

    const submittedDt = parseFlexibleDate(row[cols.submittedDate]);
    if (!submittedDt) dataQuality.missingDates++;

    // Pre-calculated time to outcome (already in minutes)
    const rawTime = row[cols.timeMins];
    let timeToOutcomeMinutes = null;
    if (rawTime !== undefined && rawTime !== null && rawTime !== '') {
      const num = Number(rawTime);
      if (!isNaN(num) && num >= 0) {
        timeToOutcomeMinutes = num;
      } else if (!isNaN(num)) {
        dataQuality.invalidDurations++;
      }
    }

    // Derive outcomeRecordedDt by adding minutes to submitted timestamp
    let outcomeRecordedDt = null;
    if (submittedDt && timeToOutcomeMinutes !== null) {
      outcomeRecordedDt = new Date(submittedDt.getTime() + timeToOutcomeMinutes * 60000);
    }

    const rawType = String(row[cols.type] || '').trim();
    if (!rawType) dataQuality.missingType++;

    const outcome = row[cols.outcome] ? String(row[cols.outcome]).trim() : null;
    if (!outcome) dataQuality.missingOutcomes++;

    const ageRaw = parseInt(row[cols.age]);
    const age = isNaN(ageRaw) ? null : ageRaw;
    const ageBand = getAgeBand(age);

    const outcomeGroup = classifyOutcome(outcome);
    const isAppointment = outcomeGroup === 'Appointment';
    const appointmentSubtype = isAppointment ? classifyAppointmentSubtype(outcome) : null;

    const dow = submittedDt ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][submittedDt.getDay()] : null;
    const hourOfDay = submittedDt ? submittedDt.getHours() : null;
    const isWeekend = dow === 'Saturday' || dow === 'Sunday';

    const ethnicityRaw = row[cols.ethnicity] ? String(row[cols.ethnicity]).trim() : null;
    const ethnicitySimple = simplifyEthnicity(ethnicityRaw);
    const ethnicityCategory = ethnicityGroup(ethnicitySimple);

    const occupationRaw = row[cols.occupation] ? String(row[cols.occupation]).trim() : null;
    const occupationSimple = simplifyOccupation(occupationRaw);

    const postcodeRaw = row[cols.postcode] ? String(row[cols.postcode]).trim() : null;
    const postcodeArea = truncatePostcode(postcodeRaw);

    const rowType = classifyType(rawType);
    const priority = row[cols.priority] ? String(row[cols.priority]).trim() : null;
    const submittedBy = row[cols.submittedBy] ? String(row[cols.submittedBy]).trim() : null;
    const outcomeRecordedBy = row[cols.outcomeRecordedBy] ? String(row[cols.outcomeRecordedBy]).trim() : null;
    const category = row[cols.category] ? String(row[cols.category]).trim() : null;
    const siteName = row[cols.site] ? String(row[cols.site]).trim() : null;
    const patientId = row[cols.patientId] !== undefined && row[cols.patientId] !== null && row[cols.patientId] !== ''
      ? String(row[cols.patientId]).trim()
      : null;

    rows.push({
      odsCode: '',
      submittedDt,
      startedDt: submittedDt,
      completedDt: submittedDt,
      outcomeRecordedDt,
      accessMethod: null,
      submissionSource: submittedBy,
      age,
      ageBand,
      sex: row[cols.sex] ? String(row[cols.sex]).trim() : null,
      type: rowType,
      // Clinical rows keep the richer Category as their problem type; admin rows
      // surface the request Type as their activity so the Admin breakdown is populated.
      clinicalProblemType: rowType === 'Clinical' ? category : null,
      adminActivityType: rowType === 'Admin' ? (rawType || category || null) : null,
      responsePreference: null,
      outcome,
      outcomeGroup,
      isAppointment,
      appointmentSubtype,
      hasOutcome: !!outcome,
      leadTimeMinutes: null,
      timeToOutcomeMinutes,
      dow,
      hourOfDay,
      isWeekend,
      isCompleted: !!submittedDt,
      hasOutcomeRecorded: timeToOutcomeMinutes !== null,

      // New format fields
      category,
      priority,
      submittedBy,
      outcomeRecordedBy,
      requestSubtype: rawType || null,
      ethnicity: ethnicitySimple,
      ethnicityGroup: ethnicityCategory,
      occupation: occupationSimple,
      postcodeArea,
      patientId,
      siteName,
    });
  }

  return { rows, dataQuality, format: 'new' };
};

/**
 * Percentile helper
 */
const percentile = (sorted, p) => {
  if (!sorted || sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
};

/**
 * Analyze SystmConnect data and compute all metrics
 */
export const analyzeSystmConnectData = (rows, listSize = null) => {
  if (!rows || rows.length === 0) return null;

  // Date range
  const dates = rows.map(r => r.submittedDt).filter(Boolean);
  const minDate = dates.length > 0 ? new Date(Math.min(...dates)) : null;
  const maxDate = dates.length > 0 ? new Date(Math.max(...dates)) : null;

  // Unique values for filters
  const uniqueOdsCodes = [...new Set(rows.map(r => r.odsCode).filter(Boolean))];
  const uniqueAccessMethods = [...new Set(rows.map(r => r.accessMethod).filter(Boolean))];
  const uniqueSubmissionSources = [...new Set(rows.map(r => r.submissionSource).filter(Boolean))];
  const uniqueResponsePreferences = [...new Set(rows.map(r => r.responsePreference).filter(Boolean))];
  const uniqueClinicalProblemTypes = [...new Set(rows.map(r => r.clinicalProblemType).filter(Boolean))];
  const uniqueAdminActivityTypes = [...new Set(rows.map(r => r.adminActivityType).filter(Boolean))];
  const uniqueOutcomes = [...new Set(rows.map(r => r.outcome).filter(Boolean))];
  const uniqueOutcomeGroups = [...new Set(rows.map(r => r.outcomeGroup).filter(Boolean))];
  const uniqueCategories = [...new Set(rows.map(r => r.category).filter(Boolean))];
  const uniquePriorities = [...new Set(rows.map(r => r.priority).filter(Boolean))];
  const uniqueSubmittedBy = [...new Set(rows.map(r => r.submittedBy).filter(Boolean))];
  const uniqueRequestSubtypes = [...new Set(rows.map(r => r.requestSubtype).filter(Boolean))];
  const uniqueOutcomeRecorders = [...new Set(rows.map(r => r.outcomeRecordedBy).filter(Boolean))];
  const uniqueEthnicityGroups = [...new Set(rows.map(r => r.ethnicityGroup).filter(Boolean))];
  const uniquePostcodeAreas = [...new Set(rows.map(r => r.postcodeArea).filter(Boolean))];
  const uniqueSites = [...new Set(rows.map(r => r.siteName).filter(Boolean))];

  // Data availability flags - drive UI tab/section visibility
  const dataAvailability = {
    hasAdmin: rows.some(r => r.type === 'Admin'),
    hasAccessMethod: uniqueAccessMethods.length > 0,
    hasSubmissionSource: rows.some(r => r.submissionSource),
    hasResponsePreference: uniqueResponsePreferences.length > 0,
    hasAge: rows.some(r => r.age !== null && r.age !== undefined),
    hasSex: rows.some(r => r.sex && r.sex !== 'Unknown'),
    hasPriority: uniquePriorities.length > 0,
    hasCategory: uniqueCategories.length > 0,
    hasSubmittedBy: uniqueSubmittedBy.length > 0,
    hasRequestSubtype: uniqueRequestSubtypes.length > 0,
    hasOutcomeRecordedBy: uniqueOutcomeRecorders.length > 0,
    hasEthnicity: rows.some(r => r.ethnicity),
    hasOccupation: rows.some(r => r.occupation),
    hasPostcode: uniquePostcodeAreas.length > 0,
    hasPatientId: rows.some(r => r.patientId),
    hasLeadTime: rows.some(r => r.leadTimeMinutes !== null),
  };

  // Check if admin data exists (kept for backwards-compat)
  const hasAdminData = dataAvailability.hasAdmin;

  // Basic counts
  const totalRequests = rows.length;
  const clinicalRequests = rows.filter(r => r.type === 'Clinical').length;
  const adminRequests = rows.filter(r => r.type === 'Admin').length;
  const completedRequests = rows.filter(r => r.isCompleted).length;
  const outcomeRecordedRequests = rows.filter(r => r.hasOutcomeRecorded).length;
  const appointmentRequests = rows.filter(r => r.isAppointment).length;

  // Calculate rates
  const completionRate = totalRequests > 0 ? (completedRequests / totalRequests) * 100 : 0;
  const outcomeRate = totalRequests > 0 ? (outcomeRecordedRequests / totalRequests) * 100 : 0;
  const appointmentConversionRate = totalRequests > 0 ? (appointmentRequests / totalRequests) * 100 : 0;
  const avoidedAppointmentRate = totalRequests > 0 ? ((totalRequests - appointmentRequests) / totalRequests) * 100 : 0;

  // Per 1000 patients (if list size provided)
  const requestsPer1000 = listSize ? (totalRequests / listSize) * 1000 : null;

  // Outcome group counts
  const outcomeGroupCounts = {};
  rows.forEach(r => {
    const group = r.outcomeGroup || 'Other / Unknown';
    outcomeGroupCounts[group] = (outcomeGroupCounts[group] || 0) + 1;
  });

  // Top outcomes
  const outcomeCounts = {};
  rows.forEach(r => {
    if (r.outcome) {
      outcomeCounts[r.outcome] = (outcomeCounts[r.outcome] || 0) + 1;
    }
  });
  const topOutcomes = Object.entries(outcomeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  // Appointment subtype counts
  const appointmentSubtypeCounts = {};
  rows.filter(r => r.isAppointment).forEach(r => {
    const subtype = r.appointmentSubtype || 'Other Appointment';
    appointmentSubtypeCounts[subtype] = (appointmentSubtypeCounts[subtype] || 0) + 1;
  });

  // Lead time stats (median, percentiles)
  const leadTimes = rows.map(r => r.leadTimeMinutes).filter(v => v !== null && v >= 0);
  leadTimes.sort((a, b) => a - b);
  const medianLeadTime = leadTimes.length > 0 ? leadTimes[Math.floor(leadTimes.length / 2)] : null;

  // Time to outcome stats
  const timeToOutcomes = rows.map(r => r.timeToOutcomeMinutes).filter(v => v !== null && v >= 0);
  timeToOutcomes.sort((a, b) => a - b);
  const medianTimeToOutcome = timeToOutcomes.length > 0 ? timeToOutcomes[Math.floor(timeToOutcomes.length / 2)] : null;
  const p90TimeToOutcome = percentile(timeToOutcomes, 90);

  // By day of week
  const byDayOfWeek = { Monday: 0, Tuesday: 0, Wednesday: 0, Thursday: 0, Friday: 0, Saturday: 0, Sunday: 0 };
  rows.forEach(r => {
    if (r.dow) byDayOfWeek[r.dow]++;
  });

  // By hour
  const byHour = {};
  for (let h = 0; h < 24; h++) byHour[h] = 0;
  rows.forEach(r => {
    if (r.hourOfDay !== null) byHour[r.hourOfDay]++;
  });

  // Peak hour and day
  const peakHour = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0];
  const peakDay = Object.entries(byDayOfWeek).sort((a, b) => b[1] - a[1])[0];

  // Weekend share
  const weekendRequests = rows.filter(r => r.isWeekend).length;
  const weekendShare = totalRequests > 0 ? (weekendRequests / totalRequests) * 100 : 0;

  // Heatmap data (day x hour)
  const heatmapData = {};
  Object.keys(byDayOfWeek).forEach(day => {
    heatmapData[day] = {};
    for (let h = 0; h < 24; h++) heatmapData[day][h] = 0;
  });
  rows.forEach(r => {
    if (r.dow && r.hourOfDay !== null) {
      heatmapData[r.dow][r.hourOfDay]++;
    }
  });

  // Daily time series
  const byDate = {};
  rows.forEach(r => {
    if (r.submittedDt) {
      const dateKey = r.submittedDt.toISOString().split('T')[0];
      if (!byDate[dateKey]) {
        byDate[dateKey] = { total: 0, clinical: 0, admin: 0, appointments: 0 };
      }
      byDate[dateKey].total++;
      if (r.type === 'Clinical') byDate[dateKey].clinical++;
      if (r.type === 'Admin') byDate[dateKey].admin++;
      if (r.isAppointment) byDate[dateKey].appointments++;
    }
  });

  // Rolling 7-day average
  const sortedDates = Object.keys(byDate).sort();
  const rolling7Day = [];
  for (let i = 6; i < sortedDates.length; i++) {
    const window = sortedDates.slice(i - 6, i + 1);
    const avg = window.reduce((sum, d) => sum + byDate[d].total, 0) / 7;
    rolling7Day.push({ date: sortedDates[i], value: Math.round(avg * 10) / 10 });
  }

  // Demographics
  const byAgeBand = {};
  AGE_BANDS.forEach(b => byAgeBand[b.label] = { total: 0, appointments: 0, timedOut: 0 });
  byAgeBand['Unknown'] = { total: 0, appointments: 0, timedOut: 0 };
  rows.forEach(r => {
    const band = r.ageBand || 'Unknown';
    if (byAgeBand[band]) {
      byAgeBand[band].total++;
      if (r.isAppointment) byAgeBand[band].appointments++;
      if (r.outcomeGroup === 'Timed out / No response') byAgeBand[band].timedOut++;
    }
  });

  const bySex = {};
  rows.forEach(r => {
    const sex = r.sex || 'Unknown';
    if (!bySex[sex]) bySex[sex] = { total: 0, appointments: 0 };
    bySex[sex].total++;
    if (r.isAppointment) bySex[sex].appointments++;
  });

  // Specific outcome rates
  const timedOutCount = rows.filter(r => r.outcomeGroup === 'Timed out / No response').length;
  const timedOutRate = totalRequests > 0 ? (timedOutCount / totalRequests) * 100 : 0;

  const inappropriateCount = rows.filter(r => r.outcomeGroup === 'Inappropriate / Rejected').length;
  const inappropriateRate = totalRequests > 0 ? (inappropriateCount / totalRequests) * 100 : 0;

  const signpostingCount = rows.filter(r => r.outcomeGroup === 'Signposting / Redirect').length;
  const signpostingRate = totalRequests > 0 ? (signpostingCount / totalRequests) * 100 : 0;

  const prescriptionCount = rows.filter(r => r.outcomeGroup === 'Prescription / Meds').length;
  const prescriptionRate = totalRequests > 0 ? (prescriptionCount / totalRequests) * 100 : 0;

  const adviceCount = rows.filter(r => r.outcomeGroup === 'Advice / Self-care').length;
  const adviceRate = totalRequests > 0 ? (adviceCount / totalRequests) * 100 : 0;

  // SLA metrics (% within X hours)
  const slaMetrics = {};
  [2, 4, 8, 24, 48].forEach(hours => {
    const threshold = hours * 60; // minutes
    const withinSla = timeToOutcomes.filter(t => t <= threshold).length;
    slaMetrics[`within${hours}h`] = timeToOutcomes.length > 0 ? (withinSla / timeToOutcomes.length) * 100 : 0;
  });

  // Weekly outcome group breakdown
  const byWeek = {};
  rows.forEach(r => {
    if (r.submittedDt) {
      const weekStart = new Date(r.submittedDt);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay() + 1); // Monday
      const weekKey = weekStart.toISOString().split('T')[0];
      if (!byWeek[weekKey]) {
        byWeek[weekKey] = { total: 0 };
        Object.keys(DEFAULT_OUTCOME_GROUPS).forEach(g => byWeek[weekKey][g] = 0);
      }
      byWeek[weekKey].total++;
      byWeek[weekKey][r.outcomeGroup || 'Other / Unknown']++;
    }
  });

  // Access method distribution
  const byAccessMethod = {};
  rows.forEach(r => {
    const method = r.accessMethod || 'Unknown';
    if (!byAccessMethod[method]) byAccessMethod[method] = { total: 0, appointments: 0 };
    byAccessMethod[method].total++;
    if (r.isAppointment) byAccessMethod[method].appointments++;
  });

  // Submission source distribution
  const bySubmissionSource = {};
  rows.forEach(r => {
    const source = r.submissionSource || 'Unknown';
    if (!bySubmissionSource[source]) bySubmissionSource[source] = { total: 0, appointments: 0 };
    bySubmissionSource[source].total++;
    if (r.isAppointment) bySubmissionSource[source].appointments++;
  });

  // Response preference distribution
  const byResponsePreference = {};
  rows.forEach(r => {
    const pref = r.responsePreference || 'Unknown';
    if (!byResponsePreference[pref]) byResponsePreference[pref] = { total: 0, appointments: 0 };
    byResponsePreference[pref].total++;
    if (r.isAppointment) byResponsePreference[pref].appointments++;
  });

  // Clinical problem type distribution
  const byClinicalProblemType = {};
  rows.filter(r => r.type === 'Clinical').forEach(r => {
    const type = r.clinicalProblemType || 'Unknown';
    byClinicalProblemType[type] = (byClinicalProblemType[type] || 0) + 1;
  });

  // Admin activity type distribution
  const byAdminActivityType = {};
  rows.filter(r => r.type === 'Admin').forEach(r => {
    const type = r.adminActivityType || 'Unknown';
    byAdminActivityType[type] = (byAdminActivityType[type] || 0) + 1;
  });

  // =====================================================================
  // NEW reporting-format aggregations
  // =====================================================================

  // Priority distribution (with outcome mix and time-to-outcome per priority)
  const byPriority = {};
  rows.forEach(r => {
    const p = r.priority || 'Unknown';
    if (!byPriority[p]) {
      byPriority[p] = { total: 0, appointments: 0, timedOut: 0, timeToOutcomes: [], outcomeGroupCounts: {} };
    }
    byPriority[p].total++;
    if (r.isAppointment) byPriority[p].appointments++;
    if (r.outcomeGroup === 'Timed out / No response') byPriority[p].timedOut++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      byPriority[p].timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
    const g = r.outcomeGroup || 'Other / Unknown';
    byPriority[p].outcomeGroupCounts[g] = (byPriority[p].outcomeGroupCounts[g] || 0) + 1;
  });
  // Compute median time-to-outcome per priority and tidy
  Object.keys(byPriority).forEach(p => {
    const sorted = byPriority[p].timeToOutcomes.sort((a, b) => a - b);
    byPriority[p].medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    byPriority[p].p90TimeToOutcome = percentile(sorted, 90);
    delete byPriority[p].timeToOutcomes;
  });

  // Category distribution (e.g. "UTI / Cystitis", "Cough / Cold") with outcome mix
  const byCategory = {};
  rows.forEach(r => {
    const c = r.category;
    if (!c) return;
    if (!byCategory[c]) {
      byCategory[c] = { total: 0, appointments: 0, advice: 0, prescription: 0, timeToOutcomes: [], topOutcome: {}, byPriority: { Low: 0, Medium: 0, High: 0, 'Very High': 0 } };
    }
    byCategory[c].total++;
    if (r.isAppointment) byCategory[c].appointments++;
    if (r.outcomeGroup === 'Advice / Self-care') byCategory[c].advice++;
    if (r.outcomeGroup === 'Prescription / Meds') byCategory[c].prescription++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      byCategory[c].timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
    if (r.outcome) {
      byCategory[c].topOutcome[r.outcome] = (byCategory[c].topOutcome[r.outcome] || 0) + 1;
    }
    if (r.priority && byCategory[c].byPriority[r.priority] !== undefined) {
      byCategory[c].byPriority[r.priority]++;
    }
  });
  Object.keys(byCategory).forEach(c => {
    const sorted = byCategory[c].timeToOutcomes.sort((a, b) => a - b);
    byCategory[c].medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    delete byCategory[c].timeToOutcomes;
    const topEntry = Object.entries(byCategory[c].topOutcome).sort((a, b) => b[1] - a[1])[0];
    byCategory[c].topOutcomeName = topEntry ? topEntry[0] : null;
    delete byCategory[c].topOutcome;
  });

  // Submitted-by distribution (Patient / Someone else / HCP / Initiated by staff member)
  const bySubmittedBy = {};
  rows.forEach(r => {
    const s = r.submittedBy || 'Unknown';
    if (!bySubmittedBy[s]) {
      bySubmittedBy[s] = { total: 0, appointments: 0, timedOut: 0, timeToOutcomes: [] };
    }
    bySubmittedBy[s].total++;
    if (r.isAppointment) bySubmittedBy[s].appointments++;
    if (r.outcomeGroup === 'Timed out / No response') bySubmittedBy[s].timedOut++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      bySubmittedBy[s].timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
  });
  Object.keys(bySubmittedBy).forEach(s => {
    const sorted = bySubmittedBy[s].timeToOutcomes.sort((a, b) => a - b);
    bySubmittedBy[s].medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    delete bySubmittedBy[s].timeToOutcomes;
  });

  // Request subtype (New Condition, Existing Condition, Follow Up, Medication Query, etc.)
  const byRequestSubtype = {};
  rows.forEach(r => {
    const s = r.requestSubtype;
    if (!s) return;
    if (!byRequestSubtype[s]) byRequestSubtype[s] = { total: 0, appointments: 0 };
    byRequestSubtype[s].total++;
    if (r.isAppointment) byRequestSubtype[s].appointments++;
  });

  // Outcome recorded by (staff workload) - top 30 staff
  const byOutcomeRecordedBy = {};
  rows.forEach(r => {
    const s = r.outcomeRecordedBy;
    if (!s) return;
    if (!byOutcomeRecordedBy[s]) {
      byOutcomeRecordedBy[s] = { total: 0, appointments: 0, advice: 0, prescription: 0, timeToOutcomes: [], outcomeGroupCounts: {} };
    }
    byOutcomeRecordedBy[s].total++;
    if (r.isAppointment) byOutcomeRecordedBy[s].appointments++;
    if (r.outcomeGroup === 'Advice / Self-care') byOutcomeRecordedBy[s].advice++;
    if (r.outcomeGroup === 'Prescription / Meds') byOutcomeRecordedBy[s].prescription++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      byOutcomeRecordedBy[s].timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
    const g = r.outcomeGroup || 'Other / Unknown';
    byOutcomeRecordedBy[s].outcomeGroupCounts[g] = (byOutcomeRecordedBy[s].outcomeGroupCounts[g] || 0) + 1;
  });
  Object.keys(byOutcomeRecordedBy).forEach(s => {
    const sorted = byOutcomeRecordedBy[s].timeToOutcomes.sort((a, b) => a - b);
    byOutcomeRecordedBy[s].medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    delete byOutcomeRecordedBy[s].timeToOutcomes;
  });

  // Ethnicity group distribution with appointment & time-to-outcome
  const byEthnicityGroup = {};
  rows.forEach(r => {
    const e = r.ethnicityGroup;
    if (!e || e === 'Unknown') return;
    if (!byEthnicityGroup[e]) {
      byEthnicityGroup[e] = { total: 0, appointments: 0, timedOut: 0, timeToOutcomes: [] };
    }
    byEthnicityGroup[e].total++;
    if (r.isAppointment) byEthnicityGroup[e].appointments++;
    if (r.outcomeGroup === 'Timed out / No response') byEthnicityGroup[e].timedOut++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      byEthnicityGroup[e].timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
  });
  Object.keys(byEthnicityGroup).forEach(e => {
    const sorted = byEthnicityGroup[e].timeToOutcomes.sort((a, b) => a - b);
    byEthnicityGroup[e].medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    delete byEthnicityGroup[e].timeToOutcomes;
  });

  // Occupation distribution (top 20)
  const byOccupation = {};
  rows.forEach(r => {
    const o = r.occupation;
    if (!o) return;
    if (!byOccupation[o]) byOccupation[o] = { total: 0, appointments: 0 };
    byOccupation[o].total++;
    if (r.isAppointment) byOccupation[o].appointments++;
  });

  // Postcode aggregation - two levels:
  //   bySector: keyed by sector (e.g. "NG2 7"). Rich per-sector data drives the map bubbles.
  //   byPostcodeArea: keyed by area prefix (e.g. "NG"). Powers the area-toggle filter chips.
  const bySector = {};
  const byPostcodeArea = {};
  rows.forEach(r => {
    const sector = r.postcodeArea;
    if (!sector) return;
    const areaPrefix = extractPostcodeArea(sector);

    if (!bySector[sector]) {
      bySector[sector] = {
        total: 0,
        appointments: 0,
        advice: 0,
        prescription: 0,
        timedOut: 0,
        highPriority: 0,
        timeToOutcomes: [],
        ages: [],
        topCategory: {},
        areaPrefix,
      };
    }
    const b = bySector[sector];
    b.total++;
    if (r.isAppointment) b.appointments++;
    if (r.outcomeGroup === 'Advice / Self-care') b.advice++;
    if (r.outcomeGroup === 'Prescription / Meds') b.prescription++;
    if (r.outcomeGroup === 'Timed out / No response') b.timedOut++;
    if (r.priority === 'High' || r.priority === 'Very High') b.highPriority++;
    if (r.timeToOutcomeMinutes !== null && r.timeToOutcomeMinutes >= 0) {
      b.timeToOutcomes.push(r.timeToOutcomeMinutes);
    }
    if (r.age !== null && r.age !== undefined) b.ages.push(r.age);
    if (r.category) b.topCategory[r.category] = (b.topCategory[r.category] || 0) + 1;

    if (areaPrefix) {
      if (!byPostcodeArea[areaPrefix]) {
        byPostcodeArea[areaPrefix] = { total: 0, sectors: new Set() };
      }
      byPostcodeArea[areaPrefix].total++;
      byPostcodeArea[areaPrefix].sectors.add(sector);
    }
  });
  Object.keys(bySector).forEach(p => {
    const b = bySector[p];
    const sorted = b.timeToOutcomes.sort((a, b) => a - b);
    b.medianTimeToOutcome = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;
    delete b.timeToOutcomes;
    b.avgAge = b.ages.length > 0 ? b.ages.reduce((s, a) => s + a, 0) / b.ages.length : null;
    delete b.ages;
    const topCat = Object.entries(b.topCategory).sort((a, b) => b[1] - a[1])[0];
    b.topCategoryName = topCat ? topCat[0] : null;
    b.topCategoryCount = topCat ? topCat[1] : 0;
    delete b.topCategory;
  });
  // Convert sector Sets to counts for serialisation
  Object.keys(byPostcodeArea).forEach(area => {
    byPostcodeArea[area].sectorCount = byPostcodeArea[area].sectors.size;
    delete byPostcodeArea[area].sectors;
  });

  // Per-patient repeat contact analysis
  let patientStats = null;
  if (dataAvailability.hasPatientId) {
    const byPatient = {};
    rows.forEach(r => {
      if (!r.patientId) return;
      if (!byPatient[r.patientId]) byPatient[r.patientId] = 0;
      byPatient[r.patientId]++;
    });
    const contactCounts = Object.values(byPatient);
    const uniquePatients = contactCounts.length;
    const totalContacts = contactCounts.reduce((a, b) => a + b, 0);
    const avgContactsPerPatient = uniquePatients > 0 ? totalContacts / uniquePatients : 0;
    const oneTimeContacts = contactCounts.filter(c => c === 1).length;
    const repeatContacts = contactCounts.filter(c => c >= 2).length;
    const highUtilizers = contactCounts.filter(c => c >= 5).length;
    const superUtilizers = contactCounts.filter(c => c >= 10).length;

    // Distribution buckets
    const distribution = { '1': 0, '2-4': 0, '5-9': 0, '10-19': 0, '20+': 0 };
    contactCounts.forEach(c => {
      if (c === 1) distribution['1']++;
      else if (c <= 4) distribution['2-4']++;
      else if (c <= 9) distribution['5-9']++;
      else if (c <= 19) distribution['10-19']++;
      else distribution['20+']++;
    });

    // Top 20 frequent attenders (by patient id with contact count)
    const topAttenders = Object.entries(byPatient)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([id, count]) => ({ patientId: id, contacts: count }));

    // % of demand from top decile of patients
    const sortedCounts = [...contactCounts].sort((a, b) => b - a);
    const topDecileCutoff = Math.max(1, Math.floor(uniquePatients * 0.1));
    const topDecileContacts = sortedCounts.slice(0, topDecileCutoff).reduce((a, b) => a + b, 0);
    const topDecileShare = totalContacts > 0 ? (topDecileContacts / totalContacts) * 100 : 0;

    patientStats = {
      uniquePatients,
      avgContactsPerPatient,
      oneTimeContacts,
      repeatContacts,
      highUtilizers,
      superUtilizers,
      distribution,
      topAttenders,
      topDecileShare,
    };
  }

  return {
    dateRange: { min: minDate, max: maxDate },
    uniqueOdsCodes,
    uniqueAccessMethods,
    uniqueSubmissionSources,
    uniqueResponsePreferences,
    uniqueClinicalProblemTypes,
    uniqueAdminActivityTypes,
    uniqueOutcomes,
    uniqueOutcomeGroups,
    uniqueCategories,
    uniquePriorities,
    uniqueSubmittedBy,
    uniqueRequestSubtypes,
    uniqueOutcomeRecorders,
    uniqueEthnicityGroups,
    uniquePostcodeAreas,
    uniqueSites,
    hasAdminData,
    dataAvailability,

    // Core counts
    totalRequests,
    clinicalRequests,
    adminRequests,
    completedRequests,
    outcomeRecordedRequests,
    appointmentRequests,

    // Rates
    completionRate,
    outcomeRate,
    appointmentConversionRate,
    avoidedAppointmentRate,
    requestsPer1000,

    // Outcome analysis
    outcomeGroupCounts,
    topOutcomes,
    appointmentSubtypeCounts,

    // Timing stats
    medianLeadTime,
    medianTimeToOutcome,
    p90TimeToOutcome,
    slaMetrics,

    // Time distributions
    byDayOfWeek,
    byHour,
    heatmapData,
    byDate,
    rolling7Day,
    byWeek,
    peakHour: peakHour ? { hour: parseInt(peakHour[0]), count: peakHour[1] } : null,
    peakDay: peakDay ? { day: peakDay[0], count: peakDay[1] } : null,
    weekendShare,

    // Demographics
    byAgeBand,
    bySex,

    // Specific rates
    timedOutRate,
    inappropriateRate,
    signpostingRate,
    prescriptionRate,
    adviceRate,

    // Channel analysis
    byAccessMethod,
    bySubmissionSource,
    byResponsePreference,
    byClinicalProblemType,
    byAdminActivityType,

    // New format aggregations
    byPriority,
    byCategory,
    bySubmittedBy,
    byRequestSubtype,
    byOutcomeRecordedBy,
    byEthnicityGroup,
    byOccupation,
    bySector,
    byPostcodeArea,
    patientStats,
  };
};
