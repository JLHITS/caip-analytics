/**
 * Patient-facing practice summaries for SurgeryScreen waiting-room displays.
 *
 * Pure functions only: the build script (scripts/build-surgeryscreen-summaries.js)
 * loads the latest published v2 artifacts and passes decoded records in here.
 * Output is deliberately small, pre-computed and plain: SurgeryScreen shows
 * these numbers to patients as-is.
 */
import { hydrateAppointmentTrendRecord, isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import {
  hydrateOnlineConsultationsTrendRecord,
  hydrateTelephonyTrendRecord,
} from '../../src/data/supplementalDataSchema.js';

export const SURGERYSCREEN_SUMMARY_SCHEMA = 'caip.app/surgeryscreen-practice-summary';
export const SURGERYSCREEN_INDEX_SCHEMA = 'caip.app/surgeryscreen-index';
export const SURGERYSCREEN_SUMMARY_VERSION = 1;

const PRACTICE_CODE = /^[A-Z]\d{5}$/;
// PCN codes are U + five digits; listing one enables every member practice.
const PCN_CODE = /^U\d{5}$/;

/**
 * Parse the SURGERYSCREEN_PRACTICES setting: ODS practice codes and/or PCN
 * codes separated by commas, spaces or semicolons. Returns sorted, de-duplicated
 * lists plus anything that isn't a code at all (reported, never fatal).
 */
export function parseEnabledCodes(value) {
  const practices = new Set();
  const pcns = new Set();
  const invalid = [];
  String(value || '')
    .split(/[\s,;]+/)
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
    .forEach((code) => {
      if (PCN_CODE.test(code)) pcns.add(code);
      else if (PRACTICE_CODE.test(code)) practices.add(code);
      else invalid.push(code);
    });
  return { practices: [...practices].sort(), pcns: [...pcns].sort(), invalid };
}

/**
 * Resolve enabled codes to practice ODS codes, expanding PCN codes using a
 * practice → PCN lookup. Codes not found in the data are reported as missing.
 */
export function resolveEnabledPractices({ practices, pcns }, pcnByPractice) {
  const known = new Set(pcnByPractice.keys());
  const enabled = new Set(practices.filter((code) => known.has(code)));
  const missing = practices.filter((code) => !known.has(code));
  const emptyPcns = [];
  pcns.forEach((pcn) => {
    let found = false;
    pcnByPractice.forEach((practicePcn, odsCode) => {
      if (practicePcn === pcn) {
        enabled.add(odsCode);
        found = true;
      }
    });
    if (!found) emptyPcns.push(pcn);
  });
  return { odsCodes: [...enabled].sort(), missing, emptyPcns };
}

const KEEP_UPPER = new Set(['PCN', 'NHS', 'GP', 'GPS', 'UK', 'ICB', 'HC', 'MC', 'II', 'III']);
const KEEP_LOWER = new Set(['and', 'of', 'the', 'at', 'on', 'in', 'for']);

/** "ORCHARD SURGERY" → "Orchard Surgery"; keeps acronyms like PCN upper-case. */
export function titleCaseName(name) {
  const words = String(name || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => {
      const bare = word.replace(/[^a-z]/g, '');
      if (KEEP_UPPER.has(bare.toUpperCase())) return word.toUpperCase();
      if (index > 0 && KEEP_LOWER.has(word)) return word;
      // Capitalise each hyphenated part, and after an apostrophe only when a
      // name follows: "o'brien" → "O'Brien", but "john's" → "John's".
      return word
        .replace(/(^|[-(])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase())
        .replace(/'([a-z])(?=[a-z])/g, (_, ch) => `'${ch.toUpperCase()}`);
    })
    .join(' ');
}

const round1 = (value) => (Number.isFinite(value) ? Math.round(value * 10) / 10 : null);
const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const monthInfo = (iso) => ({ month: iso, monthLabel: isoMonthToLabel(iso) });

function summariseAppointments(packed, odsCode, month) {
  if (!packed) return null;
  const record = hydrateAppointmentTrendRecord(odsCode, packed);
  const total = positive(record.totalAppointments);
  if (!total) return null;
  const wait = record.bookingWait;
  const withinTwoWeeks = wait && wait.total > 0
    ? ((wait.sameDay + wait.oneDay + wait.twoToSevenDays + wait.eightToFourteenDays) / wait.total) * 100
    : null;
  const staff = record.staffBreakdown;
  const modes = record.appointmentModes;
  const status = record.appointmentStatus;
  return {
    ...monthInfo(month),
    total,
    gp: staff ? staff.gpAppointments : null,
    otherStaff: staff ? staff.otherStaffAppointments : null,
    faceToFacePct: modes && modes.total > 0 ? round1(modes.faceToFacePct) : null,
    telephonePct: modes && modes.total > 0 ? round1(modes.telephonePct) : null,
    videoPct: modes && modes.total > 0 ? round1(modes.videoPct) : null,
    homeVisits: modes ? modes.homeVisit : null,
    sameDayPct: wait && wait.total > 0 ? round1(wait.sameDayPct) : null,
    withinTwoWeeksPct: round1(withinTwoWeeks),
    urgentSameDayPct: round1(record.urgentBookingWait?.publishedSameDayPct ?? null),
    missed: status ? status.dna : null,
    missedPct: status && status.total > 0 ? round1(status.dnaPct) : null,
  };
}

function summariseTelephony(packed, odsCode, month) {
  if (!packed) return null;
  const record = hydrateTelephonyTrendRecord(odsCode, packed);
  const calls = positive(record.inboundCalls);
  if (!calls) return null;
  return {
    ...monthInfo(month),
    inboundCalls: calls,
    answered: record.answered,
    callbacksRequested: record.callbackRequested,
    callbacksMade: record.callbackMade,
    callbacksMadePct: record.callbackMadePct === null ? null : round1(record.callbackMadePct * 100),
    missedPct: record.missedPct === null ? null : round1(record.missedPct * 100),
  };
}

function summariseOnlineConsultations(packed, odsCode, month) {
  if (!packed) return null;
  const record = hydrateOnlineConsultationsTrendRecord(odsCode, packed);
  const submissions = positive(record.submissions);
  if (!submissions) return null;
  return {
    ...monthInfo(month),
    submissions,
    clinical: record.clinicalSubmissions,
    admin: record.adminSubmissions,
    other: record.otherSubmissions,
  };
}

const WORKFORCE_GROUPS = {
  gps: ['GP_PARTNER', 'GP_SALARIED'],
  gpRegistrars: ['GP_REGISTRAR'],
  gpLocums: ['GP_LOCUM'],
  nurses: ['NURSE'],
  healthcareAssistants: ['HCA'],
  pharmacists: ['PHARMACIST', 'PHARM_TECH'],
  otherClinical: ['PARAMEDIC', 'PHYSIO', 'MENTAL_HEALTH'],
  reception: ['RECEPTION'],
  admin: ['ADMIN'],
  practiceManagers: ['PRACTICE_MGR'],
  other: ['OTHER'],
};

function summariseWorkforce(practice, month) {
  const records = practice?.workforce?.records;
  if (!Array.isArray(records) || records.length === 0) return null;
  const headcount = (roles) => records
    .filter((r) => roles.includes(r.roleGroup))
    .reduce((sum, r) => sum + (Number.isFinite(r.headcount) ? r.headcount : 0), 0);
  const groups = Object.fromEntries(
    Object.entries(WORKFORCE_GROUPS).map(([key, roles]) => [key, headcount(roles)]),
  );
  const totalHeadcount = Number(practice.workforce?.totals?.totalHeadcount);
  return {
    ...monthInfo(month),
    ...groups,
    totalHeadcount: Number.isFinite(totalHeadcount) ? totalHeadcount : null,
  };
}

// ── National rankings ─────────────────────────────────────────────────────────
// Where a practice stands among every practice in England, for the measures
// where "better" is clear. Built from the same summaries, so every practice is
// measured the same way.

const perThousand = (count, listSize) => (
  Number.isFinite(count) && count > 0 && Number.isFinite(listSize) && listSize >= 1000
    ? (count / listSize) * 1000
    : null
);
const whenBase = (base, min, value) => (Number.isFinite(base) && base >= min && Number.isFinite(value) ? value : null);

/**
 * The ranked measures. `better` says which way is good; `value` returns null
 * when a practice isn't comparable (no data, or too small a base).
 */
export const NATIONAL_METRICS = [
  {
    key: 'appointmentsPer1000',
    better: 'higher',
    value: (s) => perThousand(s.appointments?.total, s.listSize),
  },
  {
    key: 'gpAppointmentsPer1000',
    better: 'higher',
    value: (s) => perThousand(s.appointments?.gp, s.listSize),
  },
  {
    key: 'urgentSameDayPct',
    better: 'higher',
    value: (s) => whenBase(s.appointments?.total, 100, s.appointments?.urgentSameDayPct),
  },
  {
    key: 'sameDayPct',
    better: 'higher',
    value: (s) => whenBase(s.appointments?.total, 100, s.appointments?.sameDayPct),
  },
  {
    key: 'withinTwoWeeksPct',
    better: 'higher',
    value: (s) => whenBase(s.appointments?.total, 100, s.appointments?.withinTwoWeeksPct),
  },
  {
    key: 'faceToFacePct',
    better: 'higher',
    value: (s) => whenBase(s.appointments?.total, 100, s.appointments?.faceToFacePct),
  },
  {
    key: 'missedAppointmentsPct',
    better: 'lower',
    value: (s) => whenBase(s.appointments?.total, 100, s.appointments?.missedPct),
  },
  {
    key: 'missedCallsPct',
    better: 'lower',
    value: (s) => whenBase(s.telephony?.inboundCalls, 100, s.telephony?.missedPct),
  },
  {
    key: 'onlinePer1000',
    better: 'higher',
    value: (s) => perThousand(s.onlineConsultations?.submissions, s.listSize),
  },
];

/** Fewer comparable practices than this and a ranking isn't published. */
const MIN_COHORT = 500;

function median(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Rank every practice nationally. `summaries` is every practice's summary
 * (not just the enabled ones). Returns odsCode → { key: ranking }.
 *
 * "Top X%" counts the practices doing at least as well — ties included — so a
 * value shared by many practices (say 100%) can't claim "top 1%". It's
 * rounded up, and never below 1.
 */
export function buildNationalRankings(summaries) {
  const byPractice = new Map(summaries.map((s) => [s.odsCode, {}]));
  NATIONAL_METRICS.forEach((metric) => {
    const entries = summaries
      .map((s) => ({ odsCode: s.odsCode, value: metric.value(s) }))
      .filter((e) => Number.isFinite(e.value));
    if (entries.length < MIN_COHORT) return;
    const sorted = entries.map((e) => e.value).sort((a, b) => a - b);
    const n = sorted.length;
    // Values sorted ascending: count those below / at-or-below with binary search.
    const countBelow = (v) => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] < v) lo = mid + 1; else hi = mid;
      }
      return lo;
    };
    const countAtOrBelow = (v) => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] <= v) lo = mid + 1; else hi = mid;
      }
      return lo;
    };
    const nationalMedian = round1(median(sorted));
    entries.forEach(({ odsCode, value }) => {
      const below = countBelow(value);
      const atOrBelow = countAtOrBelow(value);
      const strictlyBetter = metric.better === 'higher' ? n - atOrBelow : below;
      const atLeastAsGood = metric.better === 'higher' ? n - below : atOrBelow;
      byPractice.get(odsCode)[metric.key] = {
        value: round1(value),
        better: metric.better,
        rank: strictlyBetter + 1,
        of: n,
        topPct: Math.max(1, Math.ceil((atLeastAsGood / n) * 100)),
        nationalMedian,
      };
    });
  });
  return byPractice;
}

/**
 * Build one practice's summary. `data` holds, per dataset, the latest month
 * (ISO) and the raw record for this practice (packed trend rows; the
 * workforce snapshot entry, which also carries names).
 */
export function buildPracticeSummary(odsCode, data, generatedAt) {
  const workforcePractice = data.workforce?.practice ?? null;
  const appointments = summariseAppointments(data.appointments?.record, odsCode, data.appointments?.month);
  const telephony = summariseTelephony(data.telephony?.record, odsCode, data.telephony?.month);
  const onlineConsultations = summariseOnlineConsultations(
    data.onlineConsultations?.record, odsCode, data.onlineConsultations?.month,
  );
  const workforce = workforcePractice ? summariseWorkforce(workforcePractice, data.workforce.month) : null;

  const months = [appointments, telephony, onlineConsultations, workforce]
    .filter(Boolean)
    .map((block) => block.month)
    .sort();
  const latestMonth = months.length ? months[months.length - 1] : null;
  const name = workforcePractice?.gpName || data.names?.practiceName || '';
  const pcnName = workforcePractice?.pcnName || data.names?.pcnName || '';

  return {
    schema: SURGERYSCREEN_SUMMARY_SCHEMA,
    version: SURGERYSCREEN_SUMMARY_VERSION,
    generatedAt,
    odsCode,
    practiceName: name ? titleCaseName(name) : null,
    pcnCode: workforcePractice?.pcnCode || data.names?.pcnCode || null,
    pcnName: pcnName ? titleCaseName(pcnName) : null,
    listSize: positive(workforcePractice?.listSize ?? data.names?.listSize ?? null),
    latestMonth,
    latestMonthLabel: latestMonth ? isoMonthToLabel(latestMonth) : null,
    appointments,
    telephony,
    onlineConsultations,
    workforce,
    source:
      'NHS England: Appointments in General Practice, Cloud-based Telephony, Submissions via '
      + 'Online Consultation Systems and General Practice Workforce. Compiled by caip.app.',
  };
}
