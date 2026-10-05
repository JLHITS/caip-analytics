/**
 * Rapid Health Smart Triage extract parser and analysis
 *
 * Supports two export layouts:
 *   - 2026 extract: snake_case headers (tenant_name, request_date "22-Jul-26", request_time "09:08"),
 *     "'-" for empty cells, an unnamed index column, and new columns reason_in_inbox, channel,
 *     device_type, origin and patient_preference.
 *   - Legacy extract: Title Case headers (Tenant, Request date as an Excel serial, Request time as a
 *     day fraction, "-" for empty cells).
 *
 * Parsing produces one normalised row per request; analyzeTriageData() turns those rows into the
 * aggregate object rendered (and shared) by the Triage Analysis dashboard. The aggregate deliberately
 * holds no per-request rows so share links stay small and contain no patient-level data.
 */
import * as XLSX from 'xlsx';

export const DAYS_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS = DAYS_ORDER.slice(0, 5);

// Slot-model urgencies, routine -> urgent. BLACK (emergency signposting) never needs a practice slot.
export const URGENCY_LEVELS = ['GREEN', 'YELLOW', 'AMBER', 'RED'];
export const ALL_URGENCIES = [...URGENCY_LEVELS, 'BLACK'];
const URGENCY_RANK = { GREEN: 0, YELLOW: 1, AMBER: 2, RED: 3, BLACK: 4 };

// Open (Mon-Fri) days within which each urgency should be seen. Matches the slot model:
// RED same open day, AMBER next open day, YELLOW 3rd open day, GREEN 5th open day.
export const URGENCY_TARGET_WORKING_DAYS = { RED: 0, AMBER: 1, YELLOW: 3, GREEN: 5 };

// How each Medical request left triage. Order is the display order.
export const AUTOMATION_OUTCOMES = [
  { key: 'automated', label: 'Auto-booked', description: 'Patient booked straight into a slot with no clinician review' },
  { key: 'noAppointments', label: 'No slots free', description: 'Pathway is set to auto-book but no matching appointment was available' },
  { key: 'noValidEmail', label: 'No valid email', description: 'Pathway is set to auto-book but there was no valid email on record to send the booking link' },
  { key: 'mappedToInbox', label: 'Inbox by design', description: 'Pathway or urgency is configured to go to the clinician inbox' },
  { key: 'emergency', label: 'Emergency (BLACK)', description: 'Patient signposted to emergency care' },
  { key: 'otherInbox', label: 'Other inbox reason', description: 'Sent to the inbox for a reason not listed above' },
  { key: 'inboxUnknown', label: 'Inbox (reason not in extract)', description: 'Older extracts do not say why a request went to the inbox' },
];

export const CHANNEL_LABELS = {
  PUBLIC: 'Patient online',
  PRACTICE_F2F: 'Staff-entered (walk-in)',
  PRACTICE_PHONE: 'Staff-entered (phone)',
};

export const ADMIN_TYPE_LABELS = {
  CHANGE_OF_CONTACT_DETAILS: 'Change of contact details',
  PATIENT_REFUSED_UPDATE_CONTACT: 'Declined to update contact details',
  OTHER_ENQUIRY: 'Other enquiry',
  FIT_NOTE: 'Fit note',
  REPEAT_PRESCRIPTION: 'Repeat prescription',
  DOCTOR_LETTER: 'Doctor letter',
  CHANGE_OF_PERSONAL_DETAILS: 'Change of personal details',
  ELECTRONIC_PRESCRIPTION_SERVICE: 'Electronic prescription service',
  REFERRAL_ENQUIRY: 'Referral enquiry',
};

export const AGE_BANDS = [
  { label: '0–15', min: 0, max: 15 },
  { label: '16–24', min: 16, max: 24 },
  { label: '25–44', min: 25, max: 44 },
  { label: '45–64', min: 45, max: 64 },
  { label: '65–74', min: 65, max: 74 },
  { label: '75+', min: 75, max: Infinity },
];

export const LEAD_TIME_BUCKETS = ['Same day', '1', '2', '3', '4–5', '6–10', '11+'];
export const PROCESSING_BUCKETS = ['< 15 min', '15–60 min', '1–4 hours', '4–24 hours', '> 24 hours'];

// Canonical field -> accepted header spellings (after normaliseHeader)
const COLUMN_ALIASES = {
  tenant: ['tenant', 'tenant name', 'practice', 'practice name'],
  requestDate: ['request date'],
  requestDay: ['request day'],
  requestTime: ['request time'],
  requestType: ['request type'],
  adminType: ['admin type'],
  pathway: ['pathway'],
  urgency: ['urgency'],
  automated: ['automated'],
  reasonInInbox: ['reason in inbox'],
  guideline: ['guideline used', 'guideline'],
  slotType: ['slot type'],
  appointmentDate: ['appointment date'],
  appointmentDay: ['appointment day'],
  appointmentStatus: ['appointment status'],
  aeOverride: ['ae override', 'a e override'],
  patientAge: ['patient age'],
  toInvited: ['age between created invited', 'age between created and invited'],
  toBooking: ['age between created booking', 'age between created and booking'],
  toScheduled: ['age between created scheduled', 'age between created and scheduled'],
  toProcessed: ['age between created processed', 'age between created and processed'],
  preferredPractitioner: ['patient selected preferred practitioner'],
  channel: ['channel'],
  deviceType: ['device type'],
  origin: ['origin'],
  patientPreference: ['patient preference'],
};

const REQUIRED_FIELDS = ['requestDate', 'requestType', 'pathway', 'urgency'];
const REQUIRED_LABELS = { requestDate: 'Request date', requestType: 'Request type', pathway: 'Pathway', urgency: 'Urgency' };

const NULL_TOKENS = new Set(['', '-', 'null', 'n/a', 'na', 'none', 'undefined']);
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const DAY_MS = 86400000;
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

// === VALUE NORMALISATION ===

export const normaliseHeader = (header) =>
  String(header ?? '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Rapid Health writes empty cells as "-" (legacy) or "'-" (2026, a text-forced dash)
export const cleanValue = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  const text = String(value).replace(/^'+/, '').trim();
  return NULL_TOKENS.has(text.toLowerCase()) ? null : text;
};

const cleanText = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return null;
  return cleaned instanceof Date ? cleaned.toISOString() : String(cleaned);
};

export const toBoolean = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return false;
  if (typeof cleaned === 'boolean') return cleaned;
  if (typeof cleaned === 'number') return cleaned === 1;
  return ['true', 'yes', 'y', '1'].includes(String(cleaned).toLowerCase());
};

const utcDate = (year, month, day) => {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? date : null;
};

const fullYear = (year) => (year < 100 ? 2000 + year : year);

// Returns a UTC-midnight Date, or null
export const parseDateValue = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return null;
  if (cleaned instanceof Date) {
    return Number.isNaN(cleaned.getTime()) ? null : utcDate(cleaned.getFullYear(), cleaned.getMonth(), cleaned.getDate());
  }
  if (typeof cleaned === 'number') {
    if (!Number.isFinite(cleaned) || cleaned < 1) return null;
    return new Date(EXCEL_EPOCH_MS + Math.floor(cleaned) * DAY_MS);
  }
  const text = String(cleaned).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return utcDate(+match[1], +match[2] - 1, +match[3]);
  match = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]+(\d{2,4})/);
  if (match) {
    const month = MONTHS[match[2].slice(0, 3).toLowerCase()];
    return month === undefined ? null : utcDate(fullYear(+match[3]), month, +match[1]);
  }
  match = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
  if (match) return utcDate(fullYear(+match[3]), +match[2] - 1, +match[1]); // UK day-first
  if (/^\d+(\.\d+)?$/.test(text)) return parseDateValue(Number(text));
  return null;
};

// Returns minutes since midnight, or null
export const parseTimeOfDay = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return null;
  if (cleaned instanceof Date) return cleaned.getHours() * 60 + cleaned.getMinutes();
  if (typeof cleaned === 'number') {
    if (!Number.isFinite(cleaned) || cleaned < 0) return null;
    return Math.round((cleaned % 1) * 1440) % 1440;
  }
  const match = String(cleaned).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!match) return null;
  let hours = +match[1];
  const minutes = +match[2];
  if (match[3]) {
    const pm = match[3].toLowerCase() === 'pm';
    if (hours === 12) hours = pm ? 12 : 0;
    else if (pm) hours += 12;
  }
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

// "1 day(s)", "67 hour(s) 5 minute(s)", "0 hour(s) 23 minute(s) 24 second(s)" -> minutes
export const parseDurationMinutes = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return null;
  if (typeof cleaned === 'number') return Number.isFinite(cleaned) && cleaned >= 0 ? cleaned : null;
  const text = String(cleaned);
  const part = (unit) => {
    const match = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unit}`, 'i'));
    return match ? parseFloat(match[1]) : 0;
  };
  if (!/\d/.test(text) || !/(day|hour|minute|second)/i.test(text)) return null;
  return part('day') * 1440 + part('hour') * 60 + part('minute') + part('second') / 60;
};

const normaliseUrgency = (value) => {
  const text = cleanText(value);
  if (!text) return null;
  const upper = text.toUpperCase();
  return URGENCY_RANK[upper] !== undefined ? upper : null;
};

const normaliseDayName = (value) => {
  const text = cleanText(value);
  if (!text) return null;
  const lower = text.replace(/\s+/g, '').toLowerCase();
  return DAYS_ORDER.find(day => lower.startsWith(day.slice(0, 3).toLowerCase())) || null;
};

const humanise = (text) => String(text).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

export const humaniseCode = (code) => {
  if (!code) return 'Not recorded';
  const words = humanise(code).toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const formatAdminType = (code) => ADMIN_TYPE_LABELS[code] || humaniseCode(code);
export const formatChannel = (code) => CHANNEL_LABELS[code] || humaniseCode(code);

// "Triage.Abdomen.Rectal_bleeding" -> "Abdomen › Rectal bleeding"; "Form.U16.New_Medical_Problem" -> "Under 16 › New Medical Problem"
export const formatPathwayLabel = (pathway, requestType) => {
  if (!pathway) return requestType === 'U16' ? 'Under 16 › Not specified' : 'Not specified';
  const parts = String(pathway).split('.').map(p => p.trim()).filter(Boolean);
  if (parts.length > 1 && /^(triage|form)$/i.test(parts[0])) parts.shift();
  return parts.map(part => (part.toUpperCase() === 'U16' ? 'Under 16' : humanise(part))).join(' › ');
};

const SLOT_ROLES = [
  { role: 'GP', pattern: /\b(GP|DOCTOR|DR)\b/ },
  { role: 'ACP', pattern: /\bACP\b/ },
  { role: 'ANP', pattern: /\bANP\b/ },
  { role: 'Physio', pattern: /\b(PHYSIO|FCP|MSK)\b/ },
  { role: 'Nurse practitioner', pattern: /\bNP\b/ },
  { role: 'Nurse', pattern: /\bNURSE\b/ },
  { role: 'Pharmacist', pattern: /\bPHARM/ },
  { role: 'Paramedic', pattern: /\bPARAMEDIC\b/ },
  { role: 'HCA / phlebotomy', pattern: /\b(HCA|PHLEB)/ },
  { role: 'Duty clinician', pattern: /\bDUTY\b/ },
];

// "5. RH ACP F2F RED" -> { label: 'RH ACP F2F RED', colour: 'RED', modality: 'Face to face', role: 'ACP' }
export const parseSlotType = (slotType) => {
  const text = cleanText(slotType);
  if (!text) return null;
  const label = text.replace(/^\s*\d+[a-z]?[.)]\s*/i, '').trim() || text;
  const upper = label.toUpperCase();
  const colour = ['RED', 'AMBER', 'YELLOW', 'GREEN'].find(c => new RegExp(`\\b${c}\\b`).test(upper)) || null;
  let modality = null;
  if (/\b(PHONE|TELEPHONE|TEL|PHONECALL)\b/.test(upper)) modality = 'Telephone';
  else if (/\bVIDEO\b/.test(upper)) modality = 'Video';
  else if (/\bHOME VISIT\b/.test(upper)) modality = 'Home visit';
  else if (/\b(F2F|FACE)\b/.test(upper)) modality = 'Face to face';
  const role = SLOT_ROLES.find(r => r.pattern.test(upper))?.role || 'Other / unspecified';
  return { label, colour, modality, role };
};

const ageBandFor = (age) => {
  if (age === null || age === undefined) return 'Unknown';
  return AGE_BANDS.find(b => age >= b.min && age <= b.max)?.label || 'Unknown';
};

const dateKey = (date) => date.toISOString().slice(0, 10);
const monthKeyOf = (date) => date.toISOString().slice(0, 7);
const dayNameOf = (date) => DAYS_ORDER[(date.getUTCDay() + 6) % 7];
const isWeekendDate = (date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

/**
 * Open (Mon-Fri) days between a request and its appointment. A weekend request counts from the
 * following Monday, so a Saturday request seen on Monday is "same open day".
 */
export const workingDaysBetween = (requestDate, appointmentDate) => {
  if (!requestDate || !appointmentDate) return null;
  let start = requestDate;
  while (isWeekendDate(start)) start = addDays(start, 1);
  if (appointmentDate <= start) return 0;
  let count = 0;
  for (let d = addDays(start, 1); d <= appointmentDate && count < 400; d = addDays(d, 1)) {
    if (!isWeekendDate(d)) count++;
  }
  return count;
};

// === PARSING ===

const findHeaderRow = (data) => {
  const limit = Math.min(data.length, 15);
  let best = { index: -1, columns: {}, matched: 0 };
  for (let i = 0; i < limit; i++) {
    const headers = (data[i] || []).map(normaliseHeader);
    const columns = {};
    Object.entries(COLUMN_ALIASES).forEach(([field, aliases]) => {
      const index = headers.findIndex(h => aliases.includes(h));
      if (index >= 0) columns[field] = index;
    });
    const matched = Object.keys(columns).length;
    if (matched > best.matched) best = { index: i, columns, matched, rawHeaders: data[i] };
  }
  return best;
};

/**
 * Parse a Rapid Health Smart Triage workbook into normalised request rows.
 * @returns {{ rows: object[], format: string, capabilities: object, skippedRows: number }}
 */
export const parseRapidHealthWorkbook = (workbook) => {
  let header = null;
  let data = null;
  for (const sheetName of workbook.SheetNames) {
    const sheetData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: true, defval: null, blankrows: false });
    const candidate = findHeaderRow(sheetData);
    if (!header || candidate.matched > header.matched) {
      header = candidate;
      data = sheetData;
    }
    if (REQUIRED_FIELDS.every(f => candidate.columns[f] !== undefined)) break;
  }

  if (!data || data.length === 0) throw new Error('File contains no data rows');
  const missing = REQUIRED_FIELDS.filter(f => header.columns[f] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `File format does not match a Rapid Health Smart Triage extract (missing: ${missing.map(f => REQUIRED_LABELS[f]).join(', ')}). Please check you are uploading the correct file.`
    );
  }

  const cols = header.columns;
  const snakeCase = (header.rawHeaders || []).some(h => /_/.test(String(h ?? '')));
  const format = snakeCase || cols.reasonInInbox !== undefined || cols.channel !== undefined ? 'rapidhealth-2026' : 'rapidhealth-legacy';
  const get = (row, field) => (cols[field] === undefined ? null : row[cols[field]]);

  const rows = [];
  let skippedRows = 0;
  for (let i = header.index + 1; i < data.length; i++) {
    const raw = data[i];
    if (!raw || raw.length === 0) continue;

    const requestDate = parseDateValue(get(raw, 'requestDate'));
    const requestType = cleanText(get(raw, 'requestType'));
    if (!requestDate && !requestType) {
      skippedRows++;
      continue;
    }

    const minuteOfDay = parseTimeOfDay(get(raw, 'requestTime'));
    const ageValue = cleanValue(get(raw, 'patientAge'));
    const age = ageValue === null || Number.isNaN(parseInt(ageValue, 10)) ? null : parseInt(ageValue, 10);
    const slotType = cleanText(get(raw, 'slotType'));
    const appointmentStatus = cleanText(get(raw, 'appointmentStatus'));
    const appointmentDate = parseDateValue(get(raw, 'appointmentDate'));
    const scheduledMins = parseDurationMinutes(get(raw, 'toScheduled'));

    rows.push({
      tenant: cleanText(get(raw, 'tenant')) || 'Unknown practice',
      requestDate,
      requestDay: requestDate ? dayNameOf(requestDate) : normaliseDayName(get(raw, 'requestDay')),
      requestHour: minuteOfDay === null ? null : Math.floor(minuteOfDay / 60),
      requestType: requestType || 'Unknown',
      adminType: cleanText(get(raw, 'adminType')),
      pathway: cleanText(get(raw, 'pathway')),
      urgency: normaliseUrgency(get(raw, 'urgency')),
      automated: toBoolean(get(raw, 'automated')),
      reasonInInbox: cleanText(get(raw, 'reasonInInbox'))?.toUpperCase() || null,
      guideline: cleanText(get(raw, 'guideline')),
      slotType,
      slot: parseSlotType(slotType),
      appointmentDate,
      appointmentStatus: appointmentStatus ? appointmentStatus.toUpperCase() : null,
      aeOverride: toBoolean(get(raw, 'aeOverride')),
      patientAge: age,
      isAdult: age !== null && age >= 18,
      minsToInvited: parseDurationMinutes(get(raw, 'toInvited')),
      minsToBooking: parseDurationMinutes(get(raw, 'toBooking')),
      daysToScheduled: scheduledMins === null ? null : Math.round(scheduledMins / 1440),
      minsToProcessed: parseDurationMinutes(get(raw, 'toProcessed')),
      channel: cleanText(get(raw, 'channel'))?.toUpperCase() || null,
      deviceType: cleanText(get(raw, 'deviceType')),
      patientPreference: cleanText(get(raw, 'patientPreference')),
    });
  }

  if (rows.length === 0) throw new Error('File contains no data rows');

  const capabilities = {
    inboxReason: cols.reasonInInbox !== undefined,
    channel: cols.channel !== undefined,
    deviceType: cols.deviceType !== undefined,
    aeOverride: cols.aeOverride !== undefined,
    adminType: cols.adminType !== undefined,
    appointments: cols.appointmentDate !== undefined || cols.toScheduled !== undefined,
    timings: cols.toInvited !== undefined || cols.toProcessed !== undefined,
    patientPreference: cols.patientPreference !== undefined && rows.some(r => r.patientPreference),
  };

  return { rows, format, capabilities, skippedRows };
};

const rowKey = (r) => [
  r.tenant, r.requestDate ? dateKey(r.requestDate) : '', r.requestHour, r.requestType, r.pathway, r.adminType,
  r.urgency, r.patientAge, r.slotType, r.appointmentDate ? dateKey(r.appointmentDate) : '', r.appointmentStatus,
  r.minsToInvited, r.minsToBooking, r.minsToProcessed,
].join('|');

/**
 * Combine parsed files, dropping rows from later files that exactly repeat a row already seen in an
 * earlier file (overlapping extracts). Rows within a single file are never merged.
 */
export const combineParsedFiles = (parsedFiles) => {
  const seen = new Set();
  const rows = [];
  let duplicatesRemoved = 0;
  const capabilities = {};
  const formats = new Set();

  parsedFiles.forEach(parsed => {
    formats.add(parsed.format);
    Object.entries(parsed.capabilities).forEach(([k, v]) => { capabilities[k] = capabilities[k] || v; });
    const fileKeys = new Set();
    parsed.rows.forEach(row => {
      const key = rowKey(row);
      if (seen.has(key)) {
        duplicatesRemoved++;
        return;
      }
      fileKeys.add(key);
      rows.push(row);
    });
    fileKeys.forEach(k => seen.add(k));
  });

  const format = formats.size === 1 ? [...formats][0] : 'rapidhealth-mixed';
  return { rows, capabilities, format, duplicatesRemoved };
};

// === ANALYSIS HELPERS ===

const pct = (part, total) => (total > 0 ? (part / total) * 100 : 0);
const round1 = (n) => Math.round(n * 10) / 10;
const increment = (obj, key, by = 1) => { obj[key] = (obj[key] || 0) + by; };

export const quantile = (values, q) => {
  const sorted = values.filter(v => v !== null && v !== undefined && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (pos - lower);
};
const median = (values) => quantile(values, 0.5);

const emptyUrgencyCounts = (levels = URGENCY_LEVELS) => Object.fromEntries(levels.map(u => [u, 0]));
const emptyOutcomeCounts = () => Object.fromEntries(AUTOMATION_OUTCOMES.map(o => [o.key, 0]));

const isMedical = (r) => r.requestType.toLowerCase() === 'medical';
const isU16 = (r) => r.requestType.toUpperCase() === 'U16';
const isAppointmentOffered = (status) => Boolean(status);
const isAttendedBooking = (status) => status === 'BOOKED' || status === 'RESCHEDULED';

export const automationOutcomeOf = (row) => {
  if (row.automated) return 'automated';
  if (row.urgency === 'BLACK') return 'emergency';
  switch (row.reasonInInbox) {
    case 'NO_APPOINTMENTS': return 'noAppointments';
    case 'NO_VALID_EMAIL_ON_RECORD': return 'noValidEmail';
    case 'MAPPED_TO_INBOX': return 'mappedToInbox';
    case null:
    case undefined: return 'inboxUnknown';
    default: return 'otherInbox';
  }
};

const processingBucket = (mins) => {
  if (mins < 15) return PROCESSING_BUCKETS[0];
  if (mins < 60) return PROCESSING_BUCKETS[1];
  if (mins < 240) return PROCESSING_BUCKETS[2];
  if (mins < 1440) return PROCESSING_BUCKETS[3];
  return PROCESSING_BUCKETS[4];
};

const leadTimeBucket = (days) => {
  if (days === 0) return 'Same day';
  if (days <= 3) return String(days);
  if (days <= 5) return '4–5';
  if (days <= 10) return '6–10';
  return '11+';
};

/**
 * Number of each weekday covered by the data, used as the denominator for "average per day".
 * Weekends count every calendar occurrence; a weekday with no requests at all is treated as a
 * closure (bank holiday) and excluded so it does not drag the average down.
 */
export const countWeekdayOccurrences = (minDate, maxDate, datesWithData) => {
  const counts = Object.fromEntries(DAYS_ORDER.map(d => [d, 0]));
  if (!minDate || !maxDate) return Object.fromEntries(DAYS_ORDER.map(d => [d, 1]));
  for (let d = minDate; d <= maxDate; d = addDays(d, 1)) {
    if (isWeekendDate(d) || datesWithData.has(dateKey(d))) counts[dayNameOf(d)]++;
  }
  DAYS_ORDER.forEach(d => { if (counts[d] === 0) counts[d] = 1; });
  return counts;
};

// === ANALYSIS ===

/**
 * Compute every dashboard metric from parsed rows.
 * @param {object[]} rows - rows from parseRapidHealthWorkbook / combineParsedFiles
 * @param {{ capabilities?: object, format?: string, duplicatesRemoved?: number }} meta
 */
export const analyzeTriageData = (rows, meta = {}) => {
  const capabilities = meta.capabilities || {};
  const dated = rows.filter(r => r.requestDate);
  const dateTimes = dated.map(r => r.requestDate.getTime());
  const minDate = dateTimes.length ? new Date(Math.min(...dateTimes)) : null;
  const maxDate = dateTimes.length ? new Date(Math.max(...dateTimes)) : null;
  const datesWithData = new Set(dated.map(r => dateKey(r.requestDate)));
  const weekdayOccurrences = countWeekdayOccurrences(minDate, maxDate, datesWithData);
  const spanDays = minDate ? Math.round((maxDate - minDate) / DAY_MS) + 1 : 0;
  const numWeeks = Math.max(1, Math.round(spanDays / 7));

  const tenants = [...new Set(rows.map(r => r.tenant).filter(Boolean))].sort();
  const medicalRows = rows.filter(isMedical);
  const adultMedicalRows = medicalRows.filter(r => r.isAdult);
  // Under 16 rows carrying an admin type are contact-detail updates, not clinical demand
  const isClinical = (r) => isMedical(r) || (isU16(r) && !r.adminType);
  const clinicalRows = rows.filter(isClinical);

  // === REQUEST TYPES ===
  const typeCounts = {};
  rows.forEach(r => increment(typeCounts, r.requestType));
  const requestTypes = Object.keys(typeCounts).sort((a, b) => typeCounts[b] - typeCounts[a]);
  const requestTypeMix = requestTypes.map(type => ({ type, count: typeCounts[type], pct: pct(typeCounts[type], rows.length) }));

  // === DAY / HOUR PATTERNS ===
  const byDayOfWeek = Object.fromEntries(DAYS_ORDER.map(d => [d, 0]));
  const byHour = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 0]));
  const heatmapData = Object.fromEntries(DAYS_ORDER.map(d => [d, Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 0]))]));
  const byRequestType = Object.fromEntries(requestTypes.map(type => [type, {
    total: 0,
    byDay: Object.fromEntries(DAYS_ORDER.map(d => [d, 0])),
    byHour: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 0])),
    slotTypes: {},
  }]));
  const slotTypeCounts = {};

  rows.forEach(r => {
    const typeData = byRequestType[r.requestType];
    typeData.total++;
    if (r.requestDay) {
      byDayOfWeek[r.requestDay]++;
      typeData.byDay[r.requestDay]++;
    }
    if (r.requestHour !== null) {
      byHour[r.requestHour]++;
      typeData.byHour[r.requestHour]++;
    }
    if (r.requestDay && r.requestHour !== null) heatmapData[r.requestDay][r.requestHour]++;
    const slotLabel = r.slot?.label || '-';
    increment(slotTypeCounts, slotLabel);
    increment(typeData.slotTypes, slotLabel);
  });

  const avgByDayOfWeek = Object.fromEntries(DAYS_ORDER.map(d => [d, round1(byDayOfWeek[d] / weekdayOccurrences[d])]));
  const avgHeatmap = Object.fromEntries(DAYS_ORDER.map(d => [d, Object.fromEntries(
    Array.from({ length: 24 }, (_, h) => [h, round1(heatmapData[d][h] / weekdayOccurrences[d])])
  )]));

  // === DAILY / WEEKLY / MONTHLY ===
  const byDate = {};
  dated.forEach(r => increment(byDate, dateKey(r.requestDate)));
  const dailySeries = [];
  if (minDate) {
    for (let d = minDate; d <= maxDate; d = addDays(d, 1)) dailySeries.push({ date: dateKey(d), value: byDate[dateKey(d)] || 0 });
  }
  const rolling7Day = [];
  for (let i = 6; i < dailySeries.length; i++) {
    const sum = dailySeries.slice(i - 6, i + 1).reduce((s, d) => s + d.value, 0);
    rolling7Day.push({ date: dailySeries[i].date, value: round1(sum / 7) });
  }

  const weeks = {};
  dated.forEach(r => {
    const weekStart = dateKey(addDays(r.requestDate, -((r.requestDate.getUTCDay() + 6) % 7)));
    if (!weeks[weekStart]) weeks[weekStart] = { weekStart, total: 0, medical: 0, eligible: 0, ...emptyOutcomeCounts(), byType: {} };
    const w = weeks[weekStart];
    w.total++;
    increment(w.byType, r.requestType);
    if (isMedical(r)) {
      w.medical++;
      const outcome = automationOutcomeOf(r);
      w[outcome]++;
      if (['automated', 'noAppointments', 'noValidEmail'].includes(outcome)) w.eligible++;
    }
  });
  const weeklyTrend = Object.values(weeks)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map(w => {
      const start = new Date(`${w.weekStart}T00:00:00Z`);
      const end = addDays(start, 6);
      return {
        ...w,
        automationRate: round1(pct(w.automated, w.medical)),
        partial: start < minDate || end > maxDate,
      };
    });

  const monthGroups = {};
  dated.forEach(r => {
    const key = monthKeyOf(r.requestDate);
    if (!monthGroups[key]) monthGroups[key] = { key, total: 0, clinical: 0, dates: new Set() };
    monthGroups[key].total++;
    if (isClinical(r)) monthGroups[key].clinical++;
    if (!isWeekendDate(r.requestDate)) monthGroups[key].dates.add(dateKey(r.requestDate));
  });
  const monthSummaries = Object.values(monthGroups)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(m => {
      const [year, month] = m.key.split('-').map(Number);
      const monthStart = new Date(Date.UTC(year, month - 1, 1));
      const monthEnd = new Date(Date.UTC(year, month, 0));
      const workingDays = m.dates.size || 1;
      return {
        key: m.key,
        label: monthStart.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        total: m.total,
        clinical: m.clinical,
        workingDays,
        clinicalPerWorkingDay: round1(m.clinical / workingDays),
        partial: monthStart < minDate || monthEnd > maxDate,
      };
    });
  const months = monthSummaries.map(m => m.label);
  const monthLabelByKey = Object.fromEntries(monthSummaries.map(m => [m.key, m.label]));

  // === PATHWAYS (clinical = Medical + Under 16 forms) ===
  const symptomCounts = {};
  const byMonthSymptom = Object.fromEntries(months.map(m => [m, {}]));
  const pathwayGuidelines = {};
  clinicalRows.forEach(r => {
    const label = formatPathwayLabel(r.pathway, r.requestType);
    increment(symptomCounts, label);
    if (r.requestDate) increment(byMonthSymptom[monthLabelByKey[monthKeyOf(r.requestDate)]], label);
    if (r.guideline) {
      pathwayGuidelines[label] = pathwayGuidelines[label] || {};
      increment(pathwayGuidelines[label], r.guideline);
    }
  });
  const sortedSymptoms = Object.entries(symptomCounts).sort((a, b) => b[1] - a[1]);
  const totalSymptoms = clinicalRows.length;
  let cumulative = 0;
  const paretoData = sortedSymptoms.slice(0, 15).map(([symptom, count]) => {
    cumulative += count;
    return { symptom, count, percentage: pct(count, totalSymptoms), cumulative: pct(cumulative, totalSymptoms) };
  });
  const topGuidelineByPathway = Object.fromEntries(Object.entries(pathwayGuidelines).map(([label, counts]) => [
    label, Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0],
  ]));

  // === URGENCY (Medical) ===
  const urgencyCounts = emptyUrgencyCounts(ALL_URGENCIES);
  const urgencyByDay = Object.fromEntries(DAYS_ORDER.map(d => [d, emptyUrgencyCounts(ALL_URGENCIES)]));
  const urgencyByHour = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, emptyUrgencyCounts(ALL_URGENCIES)]));
  const urgencyBySymptom = {};
  medicalRows.forEach(r => {
    const label = formatPathwayLabel(r.pathway, r.requestType);
    if (!urgencyBySymptom[label]) urgencyBySymptom[label] = { ...emptyUrgencyCounts(ALL_URGENCIES), total: 0 };
    urgencyBySymptom[label].total++;
    if (!r.urgency) return;
    urgencyCounts[r.urgency]++;
    urgencyBySymptom[label][r.urgency]++;
    if (r.requestDay) urgencyByDay[r.requestDay][r.urgency]++;
    if (r.requestHour !== null) urgencyByHour[r.requestHour][r.urgency]++;
  });
  const totalUrgency = Object.values(urgencyCounts).reduce((a, b) => a + b, 0);

  // Demand by request day for the slot model (excludes BLACK - not a practice slot)
  const demandByDayUrgency = Object.fromEntries(DAYS_ORDER.map(d => [d, { ...emptyUrgencyCounts(), total: 0 }]));
  medicalRows.forEach(r => {
    if (!r.requestDay || !URGENCY_LEVELS.includes(r.urgency)) return;
    demandByDayUrgency[r.requestDay][r.urgency]++;
    demandByDayUrgency[r.requestDay].total++;
  });
  DAYS_ORDER.forEach(day => {
    const d = demandByDayUrgency[day];
    const n = weekdayOccurrences[day];
    d.avgTotal = round1(d.total / n);
    URGENCY_LEVELS.forEach(u => { d[`avg${u}`] = round1(d[u] / n); });
  });

  // === AUTOMATION (Medical) ===
  const automationOutcomes = emptyOutcomeCounts();
  const automationOutcomesByUrgency = Object.fromEntries(ALL_URGENCIES.map(u => [u, { ...emptyOutcomeCounts(), total: 0, offered: 0 }]));
  const automationByHour = Array.from({ length: 24 }, (_, hour) => ({ hour, total: 0, ...emptyOutcomeCounts() }));
  const automationByWeekday = Object.fromEntries(DAYS_ORDER.map(d => [d, { total: 0, ...emptyOutcomeCounts() }]));
  const noAppointmentsHeatmap = Object.fromEntries(DAYS_ORDER.map(d => [d, Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 0]))]));
  const noAppointmentsByDayUrgency = Object.fromEntries(DAYS_ORDER.map(d => [d, { ...emptyUrgencyCounts(), total: 0 }]));

  medicalRows.forEach(r => {
    const outcome = automationOutcomeOf(r);
    automationOutcomes[outcome]++;
    if (r.urgency) {
      automationOutcomesByUrgency[r.urgency][outcome]++;
      automationOutcomesByUrgency[r.urgency].total++;
      if (isAppointmentOffered(r.appointmentStatus)) automationOutcomesByUrgency[r.urgency].offered++;
    }
    if (r.requestHour !== null) {
      automationByHour[r.requestHour][outcome]++;
      automationByHour[r.requestHour].total++;
    }
    if (r.requestDay) {
      automationByWeekday[r.requestDay][outcome]++;
      automationByWeekday[r.requestDay].total++;
    }
    if (outcome === 'noAppointments' && r.requestDay) {
      if (r.requestHour !== null) noAppointmentsHeatmap[r.requestDay][r.requestHour]++;
      if (URGENCY_LEVELS.includes(r.urgency)) noAppointmentsByDayUrgency[r.requestDay][r.urgency]++;
      noAppointmentsByDayUrgency[r.requestDay].total++;
    }
  });
  DAYS_ORDER.forEach(day => {
    const d = noAppointmentsByDayUrgency[day];
    const n = weekdayOccurrences[day];
    d.avgTotal = round1(d.total / n);
    URGENCY_LEVELS.forEach(u => { d[`avg${u}`] = round1(d[u] / n); });
  });

  const eligibleForAutomation = automationOutcomes.automated + automationOutcomes.noAppointments + automationOutcomes.noValidEmail;
  const automationFunnel = {
    total: medicalRows.length,
    outcomes: automationOutcomes,
    eligible: eligibleForAutomation,
    automationRate: pct(automationOutcomes.automated, medicalRows.length),
    potentialRate: pct(eligibleForAutomation, medicalRows.length),
    blockedShareOfEligible: pct(automationOutcomes.noAppointments + automationOutcomes.noValidEmail, eligibleForAutomation),
  };

  // Existing shape: { GREEN: { total, automated, percentage } } (+ BLACK)
  const automationByUrgency = Object.fromEntries(ALL_URGENCIES.map(u => {
    const d = automationOutcomesByUrgency[u];
    return [u, { total: d.total, automated: d.automated, percentage: pct(d.automated, d.total) }];
  }));

  // Per-pathway automation (Medical)
  const pathwayAgg = {};
  medicalRows.forEach(r => {
    const key = r.pathway || '-';
    if (!pathwayAgg[key]) {
      pathwayAgg[key] = {
        pathway: key,
        label: formatPathwayLabel(r.pathway, r.requestType),
        total: 0,
        automated: 0,
        notAutomated: 0,
        offered: 0,
        outcomes: emptyOutcomeCounts(),
        byUrgency: Object.fromEntries(ALL_URGENCIES.map(u => [u, { total: 0, automated: 0, notAutomated: 0 }])),
      };
    }
    const p = pathwayAgg[key];
    const outcome = automationOutcomeOf(r);
    p.total++;
    p.outcomes[outcome]++;
    if (r.automated) p.automated++; else p.notAutomated++;
    if (isAppointmentOffered(r.appointmentStatus)) p.offered++;
    if (r.urgency) {
      p.byUrgency[r.urgency].total++;
      if (r.automated) p.byUrgency[r.urgency].automated++; else p.byUrgency[r.urgency].notAutomated++;
    }
  });
  const pathwayAutomationList = Object.values(pathwayAgg)
    .map(p => ({
      ...p,
      notAutomatedPct: pct(p.notAutomated, p.total),
      automatedPct: pct(p.automated, p.total),
      offeredPct: pct(p.offered, p.total),
      byUrgency: ALL_URGENCIES.map(u => ({
        urgency: u,
        ...p.byUrgency[u],
        notAutomatedPct: pct(p.byUrgency[u].notAutomated, p.byUrgency[u].total),
      })).filter(u => u.total > 0),
    }))
    .sort((a, b) => b.notAutomated - a.notAutomated);

  // Quick wins: pathways a clinician has to review (inbox by design) that nearly always end in an
  // appointment - candidates for auto-booking. Adults only, as Under 16 requests need clinician review.
  const reviewRows = adultMedicalRows.filter(r => (capabilities.inboxReason
    ? automationOutcomeOf(r) === 'mappedToInbox'
    : !r.automated && r.urgency !== 'BLACK'));
  const opportunityAgg = {};
  reviewRows.forEach(r => {
    const key = r.pathway || '-';
    if (!opportunityAgg[key]) {
      opportunityAgg[key] = { pathway: key, label: formatPathwayLabel(r.pathway, r.requestType), total: 0, withAppointment: 0, statuses: {}, urgencies: {}, colours: {}, inviteMins: [] };
    }
    const o = opportunityAgg[key];
    o.total++;
    if (r.urgency) increment(o.urgencies, r.urgency);
    if (r.appointmentStatus) {
      increment(o.statuses, r.appointmentStatus);
      o.withAppointment++;
      if (r.slot?.colour) increment(o.colours, r.slot.colour);
    }
    if (r.minsToInvited !== null) o.inviteMins.push(r.minsToInvited);
  });
  const pathwayOpportunities = Object.values(opportunityAgg)
    .filter(o => o.total >= 5)
    .map(({ inviteMins, ...o }) => ({
      ...o,
      appointmentRate: pct(o.withAppointment, o.total),
      topUrgency: Object.entries(o.urgencies).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      topColour: Object.entries(o.colours).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      medianMinsToInvite: median(inviteMins),
    }))
    .map(o => ({ ...o, priority: o.appointmentRate >= 70 ? 'High' : o.appointmentRate >= 40 ? 'Medium' : 'Low' }))
    .sort((a, b) => {
      const tier = { High: 0, Medium: 1, Low: 2 };
      return tier[a.priority] - tier[b.priority] || b.withAppointment - a.withAppointment;
    });

  // === PROCESSING TIME ===
  const resolutionTimes = medicalRows.map(r => r.minsToProcessed).filter(t => t !== null && t >= 0 && t < 10000);
  const avgResolutionMins = resolutionTimes.length ? Math.round(resolutionTimes.reduce((a, b) => a + b, 0) / resolutionTimes.length) : null;
  const medianResolutionMins = resolutionTimes.length ? Math.round(median(resolutionTimes)) : null;

  const processingStats = (subset) => {
    const times = subset.map(r => r.minsToProcessed).filter(t => t !== null && t >= 0);
    const buckets = Object.fromEntries(PROCESSING_BUCKETS.map(b => [b, 0]));
    times.forEach(t => buckets[processingBucket(t)]++);
    return { count: times.length, median: median(times), p90: quantile(times, 0.9), buckets };
  };
  const processingByRequestType = Object.fromEntries(requestTypes.map(t => [t, processingStats(rows.filter(r => r.requestType === t))]));
  const processingByUrgency = Object.fromEntries(ALL_URGENCIES.map(u => [u, processingStats(medicalRows.filter(r => r.urgency === u))]));
  const processingByOutcome = Object.fromEntries(AUTOMATION_OUTCOMES.map(o => [o.key, processingStats(medicalRows.filter(r => automationOutcomeOf(r) === o.key))]));
  const clinicianReviewProcessing = processingStats(medicalRows.filter(r => !r.automated));

  // === APPOINTMENTS: lead time vs urgency target (Medical, attended bookings) ===
  const appointmentDateOf = (r) => r.appointmentDate || (r.requestDate && r.daysToScheduled !== null ? addDays(r.requestDate, r.daysToScheduled) : null);
  const leadTimeByUrgency = {};
  URGENCY_LEVELS.forEach(u => {
    const subset = medicalRows.filter(r => r.urgency === u && isAttendedBooking(r.appointmentStatus) && r.requestDate && appointmentDateOf(r));
    const leads = subset.map(r => workingDaysBetween(r.requestDate, appointmentDateOf(r)));
    const target = URGENCY_TARGET_WORKING_DAYS[u];
    const buckets = Object.fromEntries(LEAD_TIME_BUCKETS.map(b => [b, 0]));
    leads.forEach(d => buckets[leadTimeBucket(d)]++);
    const automatedLeads = subset.filter(r => r.automated).map(r => workingDaysBetween(r.requestDate, appointmentDateOf(r)));
    const clinicianLeads = subset.filter(r => !r.automated).map(r => workingDaysBetween(r.requestDate, appointmentDateOf(r)));
    leadTimeByUrgency[u] = {
      total: leads.length,
      target,
      withinTarget: leads.filter(d => d <= target).length,
      pctWithinTarget: pct(leads.filter(d => d <= target).length, leads.length),
      sameDay: leads.filter(d => d === 0).length,
      pctSameDay: pct(leads.filter(d => d === 0).length, leads.length),
      medianWorkingDays: median(leads),
      buckets,
      automatedPctWithinTarget: automatedLeads.length ? pct(automatedLeads.filter(d => d <= target).length, automatedLeads.length) : null,
      clinicianPctWithinTarget: clinicianLeads.length ? pct(clinicianLeads.filter(d => d <= target).length, clinicianLeads.length) : null,
    };
  });

  // === SLOT COLOUR vs TRIAGE URGENCY (Medical bookings) ===
  const colourMatchGroup = () => ({
    total: 0, same: 0, moreUrgent: 0, lessUrgent: 0, uncoloured: 0,
    matrix: Object.fromEntries(ALL_URGENCIES.map(u => [u, { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0, none: 0 }])),
  });
  const slotColourMatch = { automated: colourMatchGroup(), clinician: colourMatchGroup() };
  medicalRows.forEach(r => {
    if (!r.urgency || !r.slot || !isAppointmentOffered(r.appointmentStatus)) return;
    const group = slotColourMatch[r.automated ? 'automated' : 'clinician'];
    group.total++;
    const colour = r.slot.colour;
    group.matrix[r.urgency][colour || 'none']++;
    if (!colour) group.uncoloured++;
    else if (colour === r.urgency) group.same++;
    else if (URGENCY_RANK[colour] > URGENCY_RANK[r.urgency]) group.moreUrgent++;
    else group.lessUrgent++;
  });

  // === APPOINTMENT MIX (every booking made through Rapid Health) ===
  const bookedRows = rows.filter(r => isAttendedBooking(r.appointmentStatus) && r.slot);
  const byRole = {};
  const byModality = {};
  const byColour = {};
  const roleByColour = {};
  const bookedByRequestType = {};
  bookedRows.forEach(r => {
    increment(byRole, r.slot.role);
    increment(byModality, r.slot.modality || 'Not stated');
    increment(byColour, r.slot.colour || 'Other');
    increment(bookedByRequestType, r.requestType);
    roleByColour[r.slot.role] = roleByColour[r.slot.role] || { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0, Other: 0 };
    roleByColour[r.slot.role][r.slot.colour || 'Other']++;
  });
  // Average bookings per appointment day, restricted to appointment dates inside the request window
  const bookedPerDay = Object.fromEntries(DAYS_ORDER.map(d => [d, { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0, Other: 0, total: 0 }]));
  bookedRows.forEach(r => {
    const apptDate = appointmentDateOf(r);
    if (!apptDate || !minDate || apptDate < minDate || apptDate > maxDate) return;
    const day = dayNameOf(apptDate);
    bookedPerDay[day][r.slot.colour || 'Other']++;
    bookedPerDay[day].total++;
  });
  DAYS_ORDER.forEach(day => {
    const n = weekdayOccurrences[day];
    Object.keys(bookedPerDay[day]).forEach(k => { bookedPerDay[day][k] = round1(bookedPerDay[day][k] / n); });
  });
  const appointmentMix = {
    total: bookedRows.length,
    byRole,
    byModality,
    byColour,
    roleByColour,
    byRequestType: bookedByRequestType,
    bookedPerDay,
  };

  // === BOOKING JOURNEY (invite -> patient books) ===
  const invitedRows = rows.filter(r => r.minsToInvited !== null);
  const inviteMins = invitedRows.map(r => r.minsToInvited);
  const inviteToBookMins = rows
    .filter(r => r.minsToInvited !== null && r.minsToBooking !== null && r.minsToBooking >= r.minsToInvited)
    .map(r => r.minsToBooking - r.minsToInvited);
  const statusCounts = {};
  rows.forEach(r => { if (r.appointmentStatus) increment(statusCounts, r.appointmentStatus); });
  const staleCutoff = maxDate ? addDays(maxDate, -2) : null;
  const stalePending = rows.filter(r => r.appointmentStatus === 'PENDING_BOOKING' && r.requestDate && staleCutoff && r.requestDate <= staleCutoff).length;
  const inviteByUrgency = Object.fromEntries(URGENCY_LEVELS.map(u => {
    const times = medicalRows.filter(r => r.urgency === u && r.minsToInvited !== null).map(r => r.minsToInvited);
    return [u, { count: times.length, median: median(times), p90: quantile(times, 0.9), within60: pct(times.filter(t => t <= 60).length, times.length) }];
  }));
  const bookingJourney = {
    invited: invitedRows.length,
    medianMinsToInvite: median(inviteMins),
    p90MinsToInvite: quantile(inviteMins, 0.9),
    pctInvitedWithin1h: pct(inviteMins.filter(t => t <= 60).length, inviteMins.length),
    medianMinsInviteToBook: median(inviteToBookMins),
    p90MinsInviteToBook: quantile(inviteToBookMins, 0.9),
    statusCounts,
    pending: statusCounts.PENDING_BOOKING || 0,
    stalePending,
    booked: statusCounts.BOOKED || 0,
    rescheduled: statusCounts.RESCHEDULED || 0,
    cancelled: statusCounts.CANCELLED || 0,
    inviteByUrgency,
  };

  // === A&E OVERRIDE ===
  const overrideRows = medicalRows.filter(r => r.aeOverride);
  const redRows = medicalRows.filter(r => r.urgency === 'RED');
  const aeOverride = {
    count: overrideRows.length,
    byUrgency: overrideRows.reduce((acc, r) => { if (r.urgency) increment(acc, r.urgency); return acc; }, {}),
    redTotal: redRows.length,
    pctOfRed: pct(overrideRows.filter(r => r.urgency === 'RED').length, redRows.length),
    pctOfMedical: pct(overrideRows.length, medicalRows.length),
    automated: overrideRows.filter(r => r.automated).length,
    outcomes: overrideRows.reduce((acc, r) => { increment(acc, automationOutcomeOf(r)); return acc; }, {}),
    topPathways: Object.entries(overrideRows.reduce((acc, r) => { increment(acc, formatPathwayLabel(r.pathway, r.requestType)); return acc; }, {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, count]) => ({ label, count })),
  };

  // === ACCESS: channel, device, age ===
  const channelCounts = {};
  const channelByRequestType = {};
  const deviceCounts = {};
  const staffByHour = Array(24).fill(0);
  const onlineByHour = Array(24).fill(0);
  rows.forEach(r => {
    if (!r.channel) return;
    increment(channelCounts, r.channel);
    channelByRequestType[r.requestType] = channelByRequestType[r.requestType] || {};
    increment(channelByRequestType[r.requestType], r.channel);
    if (r.channel === 'PUBLIC') {
      if (r.deviceType) increment(deviceCounts, r.deviceType);
      if (r.requestHour !== null) onlineByHour[r.requestHour]++;
    } else if (r.requestHour !== null) {
      staffByHour[r.requestHour]++;
    }
  });
  const withChannel = Object.values(channelCounts).reduce((a, b) => a + b, 0);
  const ageBandLabels = [...AGE_BANDS.map(b => b.label), 'Unknown'];
  const ageBandRows = Object.fromEntries(ageBandLabels.map(b => [b, { band: b, total: 0, byType: {}, online: 0, staff: 0, medical: 0, noValidEmail: 0, eligible: 0 }]));
  rows.forEach(r => {
    const band = ageBandRows[ageBandFor(r.patientAge)];
    band.total++;
    increment(band.byType, r.requestType);
    if (r.channel === 'PUBLIC') band.online++;
    else if (r.channel) band.staff++;
    if (isMedical(r)) {
      band.medical++;
      const outcome = automationOutcomeOf(r);
      if (outcome === 'noValidEmail') band.noValidEmail++;
      if (['automated', 'noAppointments', 'noValidEmail'].includes(outcome)) band.eligible++;
    }
  });
  const ageBands = ageBandLabels.map(b => ageBandRows[b]).filter(b => b.total > 0).map(b => ({
    ...b,
    onlinePct: pct(b.online, b.online + b.staff),
    noValidEmailPct: pct(b.noValidEmail, b.eligible),
  }));

  const adminTypeCounts = {};
  rows.forEach(r => { if (r.adminType) increment(adminTypeCounts, r.adminType); });
  const adminTypes = Object.entries(adminTypeCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => ({ type, label: formatAdminType(type), count }));

  const patientPreferenceCounts = {};
  rows.forEach(r => { if (r.patientPreference) increment(patientPreferenceCounts, r.patientPreference); });

  const access = {
    channelCounts,
    channelByRequestType,
    deviceCounts,
    selfServiceRate: pct(channelCounts.PUBLIC || 0, withChannel),
    staffEntered: withChannel - (channelCounts.PUBLIC || 0),
    staffByHour,
    onlineByHour,
    mobileShareOfOnline: pct((deviceCounts.Phone || 0) + (deviceCounts.Mobile || 0) + (deviceCounts.Tablet || 0), channelCounts.PUBLIC || 0),
  };

  const contactDetails = {
    noValidEmail: automationOutcomes.noValidEmail,
    pctOfMedical: pct(automationOutcomes.noValidEmail, medicalRows.length),
    pctOfEligible: pct(automationOutcomes.noValidEmail, eligibleForAutomation),
    contactUpdates: adminTypeCounts.CHANGE_OF_CONTACT_DETAILS || 0,
    declinedUpdates: adminTypeCounts.PATIENT_REFUSED_UPDATE_CONTACT || 0,
  };

  // === NON-AUTOMATED INBOX (clinician slot decisions) ===
  const nonAutomatedRows = medicalRows.filter(r => !r.automated && r.slot);
  const urgencyToSlotType = Object.fromEntries(URGENCY_LEVELS.map(u => [u, { total: 0, slotTypes: {} }]));
  const pathwayUrgencySlotType = {};
  const outlierSummary = {};
  let outlierCount = 0;
  nonAutomatedRows.forEach(r => {
    if (!r.urgency) return;
    const slotLabel = r.slot.label;
    if (urgencyToSlotType[r.urgency]) {
      urgencyToSlotType[r.urgency].total++;
      increment(urgencyToSlotType[r.urgency].slotTypes, slotLabel);
    }
    const key = `${r.pathway}|||${r.urgency}`;
    if (!pathwayUrgencySlotType[key]) {
      pathwayUrgencySlotType[key] = { pathway: r.pathway || '-', label: formatPathwayLabel(r.pathway, r.requestType), urgency: r.urgency, total: 0, slotTypes: {} };
    }
    pathwayUrgencySlotType[key].total++;
    increment(pathwayUrgencySlotType[key].slotTypes, slotLabel);

    const assigned = r.slot.colour;
    if (assigned && assigned !== r.urgency) {
      outlierCount++;
      const oKey = `${r.pathway}|||${r.urgency}|||${assigned}`;
      if (!outlierSummary[oKey]) {
        outlierSummary[oKey] = {
          pathway: r.pathway || '-',
          label: formatPathwayLabel(r.pathway, r.requestType),
          recommendedUrgency: r.urgency,
          assignedUrgency: assigned,
          count: 0,
          slotTypes: {},
        };
      }
      outlierSummary[oKey].count++;
      increment(outlierSummary[oKey].slotTypes, slotLabel);
    }
  });
  Object.values(urgencyToSlotType).forEach(u => {
    u.slotTypeList = Object.entries(u.slotTypes)
      .map(([slotType, count]) => ({ slotType, count, percentage: pct(count, u.total) }))
      .sort((a, b) => b.count - a.count);
  });
  const pathwayUrgencySlotTypeList = Object.values(pathwayUrgencySlotType)
    .map(item => {
      const slotTypeList = Object.entries(item.slotTypes)
        .map(([slotType, count]) => ({ slotType, count, percentage: pct(count, item.total) }))
        .sort((a, b) => b.count - a.count);
      const top = slotTypeList[0] || {};
      const hasVariation = slotTypeList.length > 1;
      return {
        ...item,
        slotTypeList,
        hasVariation,
        topSlotType: top.slotType,
        topSlotTypePct: top.percentage || 0,
        variationScore: hasVariation ? 100 - top.percentage : 0,
      };
    })
    .filter(item => item.total >= 3)
    .sort((a, b) => b.variationScore - a.variationScore || b.total - a.total);
  const outlierList = Object.values(outlierSummary)
    .map(item => ({
      ...item,
      slotTypeList: Object.entries(item.slotTypes).map(([slotType, count]) => ({ slotType, count })).sort((a, b) => b.count - a.count),
      direction: URGENCY_RANK[item.assignedUrgency] > URGENCY_RANK[item.recommendedUrgency] ? 'upgraded' : 'downgraded',
    }))
    .sort((a, b) => b.count - a.count);
  const nonAutomatedInboxData = {
    totalNonAutomated: nonAutomatedRows.length,
    urgencyToSlotType,
    pathwayUrgencySlotTypeList,
    outlierList,
    outlierCount,
  };

  const analysis = {
    version: 2,
    format: meta.format || 'rapidhealth-legacy',
    capabilities,
    duplicatesRemoved: meta.duplicatesRemoved || 0,
    totalSubmissions: rows.length,
    medicalSubmissions: medicalRows.length,
    adultMedicalSubmissions: adultMedicalRows.length,
    clinicalSubmissions: clinicalRows.length,
    tenants,
    months,
    monthSummaries,
    dateRange: { min: minDate, max: maxDate },
    numWeeks,
    weekdayOccurrences,
    requestTypes,
    requestTypeMix,
    byRequestType,
    byDayOfWeek,
    avgByDayOfWeek,
    byHour,
    heatmapData,
    avgHeatmap,
    rolling7Day,
    weeklyTrend,
    symptomCounts,
    paretoData,
    byMonthSymptom,
    topGuidelineByPathway,
    urgencyCounts,
    totalUrgency,
    urgencyByDay,
    urgencyByHour,
    urgencyBySymptom,
    demandByDayUrgency,
    automationFunnel,
    automationOutcomesByUrgency,
    automationByUrgency,
    automationByHour,
    automationByWeekday,
    noAppointmentsHeatmap,
    noAppointmentsByDayUrgency,
    pathwayAutomationList,
    pathwayOpportunities,
    avgResolutionMins,
    medianResolutionMins,
    processingByRequestType,
    processingByUrgency,
    processingByOutcome,
    clinicianReviewProcessing,
    leadTimeByUrgency,
    slotColourMatch,
    appointmentMix,
    bookingJourney,
    aeOverride,
    access,
    ageBands,
    adminTypes,
    contactDetails,
    patientPreferenceCounts,
    slotTypeCounts,
    nonAutomatedInboxData,
  };
  analysis.insights = buildInsights(analysis);
  return analysis;
};

// === CAPACITY MODEL ===

/**
 * Average slots needed on each weekday, by urgency, given when requests arrive.
 * RED = same open day; AMBER = next calendar day, or same day when tomorrow is closed;
 * YELLOW = 3rd open day; GREEN = 5th open day. Weekend requests are dropped unless accepted.
 * Uses per-weekday averages (weekdayOccurrences) when present, falling back to numWeeks for
 * dashboards shared before that field existed.
 */
export const calculateCapacityNeeded = (data, acceptWeekendRequests) => {
  const capacity = Object.fromEntries(WEEKDAYS.map(d => [d, { ...emptyUrgencyCounts(), total: 0 }]));
  const isOpen = (i) => i >= 0 && i <= 4;
  const nthOpenDay = (start, n) => {
    let current = start;
    let count = 0;
    while (count < n) {
      current = (current + 1) % 7;
      if (isOpen(current)) count++;
    }
    return current;
  };

  DAYS_ORDER.forEach((requestDay, dayIndex) => {
    if (!acceptWeekendRequests && !isOpen(dayIndex)) return;
    const demand = data.demandByDayUrgency?.[requestDay];
    if (!demand) return;
    const divisor = data.weekdayOccurrences?.[requestDay] || data.numWeeks || 1;

    URGENCY_LEVELS.forEach(urgency => {
      let target;
      let effectiveUrgency = urgency;
      if (urgency === 'RED') {
        target = isOpen(dayIndex) ? dayIndex : 0;
      } else if (urgency === 'AMBER') {
        const tomorrow = (dayIndex + 1) % 7;
        if (isOpen(tomorrow)) {
          target = tomorrow;
        } else {
          target = isOpen(dayIndex) ? dayIndex : 0;
          effectiveUrgency = 'RED';
        }
      } else {
        target = nthOpenDay(dayIndex, URGENCY_TARGET_WORKING_DAYS[urgency]);
      }
      const value = (demand[urgency] || 0) / divisor;
      capacity[DAYS_ORDER[target]][effectiveUrgency] += value;
      capacity[DAYS_ORDER[target]].total += value;
    });
  });

  WEEKDAYS.forEach(day => {
    const c = capacity[day];
    URGENCY_LEVELS.forEach(u => {
      c[`raw${u}`] = c[u];
      c[`avg${u}`] = Math.round(c[u]);
    });
    c.rawTotal = c.total;
    c.avgTotal = Math.round(c.total);
  });
  return capacity;
};

// === INSIGHTS ===

const fmtPct = (n) => `${Math.round(n)}%`;
const fmtCount = (n) => n.toLocaleString('en-GB');
const hourRange = (h) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;

export const buildInsights = (a) => {
  const insights = [];
  const funnel = a.automationFunnel;
  const caps = a.capabilities || {};

  if (caps.inboxReason && funnel.total > 0) {
    const noAppts = funnel.outcomes.noAppointments;
    if (noAppts > 0) {
      let peak = null;
      DAYS_ORDER.forEach(day => {
        for (let h = 0; h < 24; h++) {
          const v = a.noAppointmentsHeatmap[day][h];
          if (!peak || v > peak.value) peak = { day, hour: h, value: v };
        }
      });
      insights.push({
        id: 'no-appointments',
        tone: pct(noAppts, funnel.total) >= 10 ? 'warning' : 'info',
        title: `${fmtCount(noAppts)} medical requests (${fmtPct(pct(noAppts, funnel.total))}) could not auto-book because no slots were free`,
        detail: `These patients would have booked themselves straight into an appointment. Most often on ${peak.day} ${hourRange(peak.hour)} - a sign bookable capacity runs out early.`,
      });
    }
    const noEmail = funnel.outcomes.noValidEmail;
    if (noEmail > 0) {
      const worstBand = [...a.ageBands].filter(b => b.eligible >= 20).sort((x, y) => y.noValidEmailPct - x.noValidEmailPct)[0];
      insights.push({
        id: 'no-email',
        tone: pct(noEmail, funnel.total) >= 5 ? 'warning' : 'info',
        title: `${fmtCount(noEmail)} requests (${fmtPct(pct(noEmail, funnel.total))}) missed auto-booking because there was no valid email on record`,
        detail: worstBand
          ? `Highest among patients aged ${worstBand.band} (${fmtPct(worstBand.noValidEmailPct)} of their auto-bookable requests). Updating contact details turns these into self-booked appointments.`
          : 'Updating contact details turns these into self-booked appointments.',
      });
    }
    if (funnel.potentialRate - funnel.automationRate >= 5) {
      insights.push({
        id: 'automation-potential',
        tone: 'info',
        title: `Auto-booking could rise from ${fmtPct(funnel.automationRate)} to ${fmtPct(funnel.potentialRate)} of medical requests`,
        detail: 'That is the share already routed to auto-book; the gap is lost to full slots and missing email addresses, not to pathway configuration.',
      });
    }
  } else if (funnel.total > 0) {
    insights.push({
      id: 'automation-rate',
      tone: 'info',
      title: `${fmtPct(funnel.automationRate)} of medical requests were auto-booked`,
      detail: 'This extract does not include the reason requests went to the inbox. Newer Rapid Health extracts add it.',
    });
  }

  const green = a.automationOutcomesByUrgency?.GREEN;
  if (green && green.total >= 20 && green.automated === 0) {
    insights.push({
      id: 'green-inbox',
      tone: 'info',
      title: `No GREEN requests were auto-booked - all ${fmtCount(green.total)} went to a clinician`,
      detail: `${fmtPct(pct(green.offered, green.total))} of them were then offered an appointment. Routine pathways that nearly always end in an appointment are listed under Automation → Quick wins.`,
    });
  }

  const red = a.leadTimeByUrgency?.RED;
  if (red && red.total >= 20) {
    insights.push({
      id: 'red-same-day',
      tone: red.pctSameDay >= 90 ? 'success' : red.pctSameDay >= 75 ? 'info' : 'warning',
      title: `${fmtPct(red.pctSameDay)} of booked RED requests were seen the same working day`,
      detail: `${fmtCount(red.total - red.sameDay)} RED appointments were booked for a later day.`,
    });
  }

  if (caps.aeOverride && a.aeOverride.count > 0) {
    const ae = a.aeOverride;
    const mostlyRed = (ae.byUrgency?.RED || 0) / ae.count >= 0.9;
    insights.push({
      id: 'ae-override',
      tone: 'info',
      title: mostlyRed
        ? `${fmtPct(ae.pctOfRed)} of RED requests carry Rapid Health's A&E override flag`
        : `${fmtCount(ae.count)} medical requests (${fmtPct(ae.pctOfMedical)}) carry Rapid Health's A&E override flag`,
      detail: `Led by ${ae.topPathways.slice(0, 2).map(p => p.label).join(' and ')}. See Urgency for the full breakdown.`,
    });
  }

  const clinicianMatch = a.slotColourMatch?.clinician;
  if (clinicianMatch && clinicianMatch.total >= 20 && pct(clinicianMatch.moreUrgent, clinicianMatch.total) >= 20) {
    insights.push({
      id: 'slot-upgrades',
      tone: 'warning',
      title: `Clinicians booked ${fmtPct(pct(clinicianMatch.moreUrgent, clinicianMatch.total))} of inbox requests into a more urgent slot than triage assigned`,
      detail: `${fmtCount(clinicianMatch.moreUrgent)} appointments (e.g. GREEN or YELLOW requests in RED slots). This uses same-day capacity that auto-booked RED requests rely on - see Appointments.`,
    });
  }

  if (caps.channel && Object.keys(a.access.channelCounts).length > 0) {
    insights.push({
      id: 'self-service',
      tone: 'info',
      title: `${fmtPct(a.access.selfServiceRate)} of requests were submitted by patients online`,
      detail: `${fmtPct(a.access.mobileShareOfOnline)} of online requests came from a phone or tablet; staff entered ${fmtCount(a.access.staffEntered)} on behalf of walk-in or phone patients.`,
    });
  }

  if (a.bookingJourney.stalePending > 0) {
    insights.push({
      id: 'stale-invites',
      tone: a.bookingJourney.stalePending >= 50 ? 'warning' : 'info',
      title: `${fmtCount(a.bookingJourney.stalePending)} booking invitations were still unbooked after 2+ days`,
      detail: 'Patients were invited to book but had not chosen a slot. Consider a reminder or a call for clinically urgent cases.',
    });
  }

  if (a.paretoData.length >= 5) {
    insights.push({
      id: 'pareto',
      tone: 'info',
      title: `The top 5 pathways make up ${fmtPct(a.paretoData[4].cumulative)} of clinical demand`,
      detail: `Led by ${a.paretoData[0].symptom} (${fmtPct(a.paretoData[0].percentage)}).`,
    });
  }

  return insights;
};
