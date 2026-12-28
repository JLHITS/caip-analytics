import { calculatePer1000, getDaysInMonth } from '../../utils/demandCapacityMetrics.js';

export const colours = ['#2463eb', '#00877e', '#8653df', '#df7b1c', '#94a3b8'];

export function number(value, digits = 0, unit = '') {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }) + unit;
}

export function percentage(value, total) {
  return Number.isFinite(value) && total > 0 ? value / total * 100 : null;
}

/** The source a figure depends on, if practices can be missing from it. */
export function sourceOf(key) {
  if (/W[tT][eE]/.test(key)) return 'staff';
  if (/[Cc]all/.test(key)) return 'calls';
  return key.startsWith('oc') ? 'online' : null;
}

/** Which of a PCN's practices reported to a source. Null for a single practice. */
export function coverageOf(record, memberCount) {
  if (!record?.isPcnAggregate || !(memberCount > 0)) return null;
  return {
    practices: record.practicesWithData,
    of: memberCount,
    partial: record.practicesWithData < memberCount,
    members: [...(record.memberOdsCodes || [])].sort().join(),
  };
}

export function coverageLabel(coverage) {
  return coverage?.partial ? `${coverage.practices} of ${coverage.of} practices` : null;
}

// Both compact history and the selected snapshot use the national tool's metrics.
// A PCN where some practices did not report shows the total and rates for those
// that did. `calls`, `online` and `staff` carry the coverage, and every view that uses
// these figures must state it.
export function dashboardPoint(point, workforce, workforceRecord) {
  if (point.isGap) return { month: point.month };
  const memberCount = point.memberCount || 0;
  const calls = coverageOf(point.telephony, memberCount);
  const requests = coverageOf(point.oc, memberCount);
  const phone = point.hasTelephonyData || Boolean(calls);
  const online = point.hasOCData || Boolean(requests);
  // With gaps, rates use the reporting practices' patients. 0 leaves a rate blank.
  const callList = calls?.partial ? point.telephony.listSize || 0 : undefined;
  const onlineList = requests?.partial ? point.oc.listSize || 0 : undefined;
  const clinical = point.oc?.clinicalSubmissions ?? point.ocClinicalSubmissions;
  const admin = point.oc?.adminSubmissions ?? point.ocAdminSubmissions;
  const hasStaff = point.hasStaffBreakdown ?? Boolean(point.staffBreakdown);
  return {
    ...point,
    ...workforce,
    calls,
    online: requests,
    staff: coverageOf(workforceRecord, memberCount),
    callList,
    onlineList,
    hasCalls: phone,
    hasOnline: online,
    gpAppointments: hasStaff ? point.gpAppointments : null,
    otherAppointments: hasStaff ? point.otherAppointments : null,
    gpApptPerDayPct: hasStaff ? point.gpApptPerDayPct : null,
    gpApptsPer1000: hasStaff ? point.gpApptsPer1000 : null,
    otherApptPerDayPct: hasStaff ? point.otherApptPerDayPct : null,
    gpApptOrOCPerDayPct: hasStaff && point.hasOCData ? point.gpApptOrOCPerDayPct : null,
    gpApptsPerCall: hasStaff && point.hasTelephonyData && point.hasOCData ? point.gpApptsPerCall : null,
    inboundCalls: phone ? point.inboundCalls : null,
    answeredCalls: phone ? point.answeredCalls : null,
    missedCalls: phone ? point.missedCalls : null,
    missedCallPct: phone && point.inboundCalls > 0
      ? point.missedCallPct ?? percentage(point.missedCalls, point.inboundCalls) : null,
    inboundCallsPer1000: phone ? calculatePer1000(point.inboundCalls, callList ?? point.listSize) : null,
    answeredCallsPer1000: phone ? calculatePer1000(point.answeredCalls, callList ?? point.listSize) : null,
    missedCallsPer1000: phone ? calculatePer1000(point.missedCalls, callList ?? point.listSize) : null,
    ocSubmissions: online ? point.ocSubmissions : null,
    ocClinicalSubmissions: online ? clinical : null,
    ocAdminSubmissions: online ? admin : null,
    ocPer1000: online ? calculatePer1000(point.ocSubmissions, onlineList ?? point.listSize) : null,
    ocMedicalPct: online ? percentage(clinical, point.ocSubmissions) : null,
  };
}

/** GP appointments per call or medical request, across the practices that reported both. */
export function pooledContactRatio(members) {
  const both = members.filter(m => m.hasCalls && m.hasOnline && Number.isFinite(m.gpAppointments));
  const sum = key => both.reduce((total, member) => total + (member[key] || 0), 0);
  const contacts = sum('inboundCalls') + sum('ocClinicalSubmissions');
  return contacts > 0 ? sum('gpAppointments') / contacts : null;
}

/** Whether two months' figures come from the same practices, so a change between them is real. */
export function sameReporters(a, b, key) {
  const source = sourceOf(key);
  return !source || (a?.[source]?.members || '') === (b?.[source]?.members || '');
}

/** Says how much of the PCN a chart's months cover, or null when they cover all of it. */
export function historyCoverage(history, keys) {
  for (const source of new Set(keys.map(sourceOf).filter(Boolean))) {
    const months = history.map(point => point[source]).filter(Boolean);
    if (!months.some(month => month.partial)) continue;
    const name = source === 'calls' ? 'Calls' : 'Online requests';
    const { of: size, members } = months[0];
    const advice = 'Choose Per 1,000 patients for a fairer trend.';
    // Practices join and leave PCNs, so one count may not suit every month.
    if (months.some(month => month.of !== size)) {
      return `${name} do not cover every practice in every month, and the PCN’s practices changed. ${advice}`;
    }
    const counts = months.map(month => month.practices);
    const [low, high] = [Math.min(...counts), Math.max(...counts)];
    if (months.every(month => month.members === members)) return `${name} cover ${low} of ${size} practices in every month.`;
    return `${name} cover ${low === high ? low : `${low} to ${high}`} of ${size} practices, and not always the same ones. ${advice}`;
  }
  return null;
}

export const CHART_MODES = ['Monthly', 'Per 1,000', 'Per working day', 'Indexed'];

// Use a single named reference month for an indexed comparison. A source with
// no activity anywhere in the window cannot be indexed and stays unavailable.
export function indexBase(history, keys) {
  const available = keys.filter(key => history.some(point => point[key] > 0));
  return available.length ? history.find(point => available.every(key => point[key] > 0)) : null;
}

export function chartValue(point, key, mode, base) {
  const value = point[key];
  if (!Number.isFinite(value)) return null;
  if (mode === 'Indexed') return percentage(value, base?.[key]);
  if (mode === 'Per 1,000') {
    const list = { calls: point.callList, online: point.onlineList }[sourceOf(key)] ?? point.listSize;
    return calculatePer1000(value, list);
  }
  if (mode === 'Per working day') {
    const days = getDaysInMonth(point.month);
    return days > 0 ? value / days : null;
  }
  return value;
}

export function monthlyChange(value, previous, isPercentage) {
  if (!Number.isFinite(value) || !Number.isFinite(previous)) return null;
  if (!isPercentage && !previous) return null;
  const change = isPercentage ? value - previous : (value - previous) / previous * 100;
  return Math.round(change * 10) / 10;
}

// Split at every missing publication. Keep singleton segments so a marker can
// still identify one reported month between two gaps.
export function lineSegments(values, x, y) {
  const segments = [];
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    if (!Number.isFinite(values[index - 1])) segments.push([]);
    segments.at(-1).push({ x: x(index), y: y(value), index });
  });
  return segments;
}

export function sortedValues(values) {
  return (values || []).filter(Number.isFinite).sort((a, b) => a - b);
}

export function median(sorted) {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Rates have a long upper tail, especially for very small lists. Keep every
// observation while grouping the tail into the labelled open-ended final bin.
export function distribution(sorted, digits, count = 36) {
  if (!sorted.length) return null;
  const p99 = sorted[Math.floor((sorted.length - 1) * 0.99)];
  const resolution = 10 ** -digits;
  const step = Math.max(resolution, Math.ceil((p99 || sorted.at(-1)) / (count - 1) / resolution) * resolution);
  const bins = Array(count).fill(0);
  for (const value of sorted) bins[Math.min(count - 1, Math.floor(value / step))]++;
  return { bins, step };
}

export const measures = [
  ['gpApptPerDayPct', 'GP appointments / working day', 2, '%'],
  ['gpApptOrOCPerDayPct', 'GP appointments + medical requests / working day', 2, '%'],
  ['gpApptsPerCall', 'GP appointments per demand contact', 2],
  ['sameDayPct', 'Same-day bookings', 1, '%'],
  ['missedCallPct', 'Missed call rate', 1, '%'],
  ['ocPer1000', 'Online requests per 1,000 patients', 1],
  ['patientsPerGpWte', 'Patients per GP WTE', 0],
  ['gpApptsPer1000', 'GP appointments per 1,000 patients', 1],
  ['otherApptPerDayPct', 'Other staff appointments / working day', 2, '%'],
  ['dnaPct', 'Did not attend', 2, '%'],
  ['urgentSameDayPct', 'Urgent appointments on the same day', 1, '%'],
  ['nonUrgentWithin7DaysPct', 'Non-urgent within 7 days', 1, '%'],
  ['nonUrgentWithin14DaysPct', 'Non-urgent within 14 days', 1, '%'],
  ['urgencyCoveragePct', 'Urgency coverage', 1, '%'],
  ['inboundCallsPer1000', 'Inbound calls per 1,000 patients', 1],
  ['answeredCallsPer1000', 'Answered calls per 1,000 patients', 1],
  ['missedCallsPer1000', 'Missed calls per 1,000 patients', 1],
  ['ocMedicalPct', 'Medical share of online requests', 1, '%'],
  ['patientsPerClinicalWte', 'Patients per clinical WTE', 0],
];
