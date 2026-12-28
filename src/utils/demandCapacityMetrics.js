/**
 * Demand & Capacity Metrics Calculation Utilities
 * Combines appointment, telephony, and online consultation data
 */

// England bank holidays by year (ISO dates), including substitute days.
// Used to derive the exact working days for each data month.
export const ENGLAND_BANK_HOLIDAYS = {
  2023: ['2023-01-02', '2023-04-07', '2023-04-10', '2023-05-01', '2023-05-08', '2023-05-29', '2023-08-28', '2023-12-25', '2023-12-26'],
  2024: ['2024-01-01', '2024-03-29', '2024-04-01', '2024-05-06', '2024-05-27', '2024-08-26', '2024-12-25', '2024-12-26'],
  2025: ['2025-01-01', '2025-04-18', '2025-04-21', '2025-05-05', '2025-05-26', '2025-08-25', '2025-12-25', '2025-12-26'],
  2026: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28'],
  2027: ['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'],
};

const MONTH_NAME_INDEX = {
  January: 0, February: 1, March: 2, April: 3, May: 4, June: 5,
  July: 6, August: 7, September: 8, October: 9, November: 10, December: 11,
};

// Approximate working days per month name. Only used as a fallback when the
// month string has no year or the year is outside ENGLAND_BANK_HOLIDAYS.
export const WORKING_DAYS_IN_MONTH = {
  'January': 22,    // ~22 working days
  'February': 20,   // ~20 working days
  'March': 21,      // ~21 working days
  'April': 21,      // ~21 working days (accounting for Easter varies)
  'May': 21,        // ~21 working days (accounting for bank holidays)
  'June': 21,       // ~21 working days
  'July': 23,       // ~23 working days
  'August': 21,     // ~21 working days (bank holiday)
  'September': 21,  // ~21 working days
  'October': 22,    // ~22 working days
  'November': 21,   // ~21 working days
  'December': 20,   // ~20 working days (Christmas)
};

// Calendar days (kept for reference)
export const CALENDAR_DAYS_IN_MONTH = {
  'January': 31,
  'February': 28,
  'March': 31,
  'April': 30,
  'May': 31,
  'June': 30,
  'July': 31,
  'August': 31,
  'September': 30,
  'October': 31,
  'November': 30,
  'December': 31,
};

// Alias for backward compatibility
export const DAYS_IN_MONTH = WORKING_DAYS_IN_MONTH;

/**
 * Resolve the historical GP + medical-OC series without hiding data failures.
 * Appointment-only fallback is valid before OC publication; a published-month
 * omission or failed OC artifact remains an explicit null gap.
 */
export function resolveGpAppointmentOrOcValue(point) {
  if (point?.gpApptOrOCPerDayPct != null) return point.gpApptOrOCPerDayPct;
  return point?.ocDataStatus === 'not-published'
    ? (point?.gpApptPerDayPct ?? null)
    : null;
}

/**
 * Get working days in a month from a month string like "November 2025"
 * Counts actual weekdays in that month-year minus England bank holidays,
 * since GP practices operate Monday-Friday. Falls back to the approximate
 * per-month-name table when the year is missing or has no holiday data.
 */
export function getDaysInMonth(monthString) {
  if (!monthString) return 21; // Default to ~21 working days
  const [monthName, yearStr] = monthString.split(' ');
  const monthIndex = MONTH_NAME_INDEX[monthName];
  const year = Number(yearStr);
  const holidays = ENGLAND_BANK_HOLIDAYS[year];

  if (monthIndex === undefined || !Number.isFinite(year) || !holidays) {
    return WORKING_DAYS_IN_MONTH[monthName] || 21;
  }

  const holidaySet = new Set(holidays);
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  let workingDays = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(Date.UTC(year, monthIndex, day));
    const dayOfWeek = date.getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;
    if (holidaySet.has(date.toISOString().slice(0, 10))) continue;
    workingDays++;
  }
  return workingDays;
}

/**
 * Get calendar days in a month (for reference)
 */
export function getCalendarDaysInMonth(monthString) {
  if (!monthString) return 30;
  const monthName = monthString.split(' ')[0];
  return CALENDAR_DAYS_IN_MONTH[monthName] || 30;
}

/**
 * Calculate Patients with GP Appointment per Day %
 * Formula: (GP Appointments / (Population × Days in Month)) × 100
 */
export function calculatePatientsWithGPApptPerDay(gpAppts, population, daysInMonth) {
  if (!population || population === 0 || !daysInMonth) return null;
  return (gpAppts / (population * daysInMonth)) * 100;
}

/**
 * Calculate Patients with GP Appointment or Online Consultation per Day %
 * Formula: ((GP Appointments + OC Submissions) / (Population × Days in Month)) × 100
 */
export function calculatePatientsWithGPApptOrOCPerDay(gpAppts, ocSubmissions, population, daysInMonth) {
  if (!population || population === 0 || !daysInMonth) return null;
  return ((gpAppts + (ocSubmissions || 0)) / (population * daysInMonth)) * 100;
}

/**
 * Calculate GP Appointments per Answered Call (legacy)
 * Formula: GP Appointments / Answered Calls
 */
export function calculateGPApptsPerAnsweredCall(gpAppts, answeredCalls) {
  if (!answeredCalls || answeredCalls === 0) return null;
  return gpAppts / answeredCalls;
}

/**
 * Calculate GP Appointments per Demand Channel
 * Formula: GP Appointments / (Inbound Calls + Medical OC Submissions)
 * This better reflects total demand as it includes both phone and digital channels
 */
export function calculateGPApptsPerDemandChannel(gpAppts, inboundCalls, medicalOcSubmissions) {
  const totalDemand = (inboundCalls || 0) + (medicalOcSubmissions || 0);
  if (totalDemand === 0) return null;
  return gpAppts / totalDemand;
}

/**
 * Calculate per 1000 population rate
 */
export function calculatePer1000(value, population) {
  if (!population || population === 0 || value === null || value === undefined) return null;
  return (value / population) * 1000;
}

/**
 * Calculate DNA rate
 * Formula: (DNA Count / Total Appointments) × 100
 */
export function calculateDNARate(dnaCount, totalAppointments) {
  if (!totalAppointments || totalAppointments === 0) return null;
  return (dnaCount / totalAppointments) * 100;
}

/**
 * Main function to calculate all practice metrics combining all data sources
 */
export function calculatePracticeMetrics(apptData, telephonyData, ocData, population, month) {
  const daysInMonth = getDaysInMonth(month);

  // Extract appointment data
  const gpAppts = apptData?.staffBreakdown?.gpAppointments || 0;
  const otherAppts = apptData?.staffBreakdown?.otherStaffAppointments || 0;
  const totalAppts = apptData?.totalAppointments || (gpAppts + otherAppts);

  // Extract category breakdown for clinically urgent metrics
  const categories = apptData?.categoryBreakdown || {};
  const acuteAppts = Number(categories['General Consultation Acute']) || 0;
  const routineAppts = Number(categories['General Consultation Routine']) || 0;
  const careHomeVisit = Number(categories['Care Home Visit']) || 0;
  const inconsistentMapping = Number(categories['Inconsistent Mapping']) || 0;
  const unmapped = Number(categories['Unmapped']) || 0;

  // Published urgency measures (GPAD Tables 2d/2e, June 2026 release onwards).
  // Null for earlier months, which the UI reports as "not published" rather than 0.
  const urgentWait = apptData?.urgentBookingWait || null;
  const nonUrgentWait = apptData?.nonUrgentBookingWait || null;
  const hasUrgencyData = Boolean(urgentWait || nonUrgentWait);

  // Extract mode data
  const faceToFace = apptData?.appointmentModes?.faceToFace || 0;
  const telephone = apptData?.appointmentModes?.telephone || 0;
  const video = apptData?.appointmentModes?.video || 0;
  const homeVisit = apptData?.appointmentModes?.homeVisit || 0;

  // Extract booking wait data. When the source table has no row for this
  // practice the percentages are null (not 0) so missing data is excluded
  // from national distributions instead of polluting them with zeros.
  const bookingWait = apptData?.bookingWait || null;
  const sameDay = bookingWait?.sameDay || 0;
  const sameDayPct = bookingWait ? (bookingWait.sameDayPct || 0) : null;
  const withinWeekPct = bookingWait ? (bookingWait.withinWeekPct || 0) : null;
  const oneToSevenDaysPct = bookingWait ? (bookingWait.oneToSevenDaysPct || 0) : null;
  const eightToFourteenDaysPct = bookingWait ? (bookingWait.eightToFourteenDaysPct || 0) : null;
  const fifteenToTwentyOneDaysPct = bookingWait ? (bookingWait.fifteenToTwentyOneDaysPct || 0) : null;
  const twentyTwoToTwentyEightDaysPct = bookingWait ? (bookingWait.twentyTwoToTwentyEightDaysPct || 0) : null;
  const twentyEightPlusDaysPct = bookingWait ? (bookingWait.twentyEightPlusDaysPct || 0) : null;
  const fifteenPlusDaysPct = bookingWait
    ? fifteenToTwentyOneDaysPct + twentyTwoToTwentyEightDaysPct + twentyEightPlusDaysPct
    : null;

  // Extract status data (null percentages when the table is missing)
  const appointmentStatus = apptData?.appointmentStatus || null;
  const attended = appointmentStatus?.attended || 0;
  const dna = appointmentStatus?.dna || 0;
  const dnaPct = appointmentStatus ? (appointmentStatus.dnaPct || 0) : null;

  // Extract telephony data (may be null if not available)
  const hasTelephonyRecord = Boolean(telephonyData);
  const expectedMemberCount = apptData?.isPcnAggregate ? (apptData.memberCount || 0) : null;
  const hasCompleteTelephonyCoverage = hasTelephonyRecord && (
    expectedMemberCount === null || telephonyData.practicesWithData >= expectedMemberCount
  );
  const answeredCalls = hasTelephonyRecord ? (telephonyData.answered ?? 0) : null;
  const inboundCalls = hasTelephonyRecord ? (telephonyData.inboundCalls ?? 0) : null;
  const missedCalls = hasTelephonyRecord ? (telephonyData.missed ?? 0) : null;
  const missedCallPct = hasCompleteTelephonyCoverage && telephonyData?.missedPct !== undefined
    ? telephonyData.missedPct * 100
    : null;
  const hasTelephonyData = hasCompleteTelephonyCoverage;

  // Extract OC data (may be null if not available)
  const hasOCRecord = Boolean(ocData);
  const hasCompleteOCCoverage = hasOCRecord && (
    expectedMemberCount === null || ocData.practicesWithData >= expectedMemberCount
  );
  const ocSubmissions = hasOCRecord
    ? (ocData.submissions ?? ocData.totalSubmissions ?? 0)
    : null;
  const ocClinicalSubmissions = hasOCRecord ? (ocData.clinicalSubmissions ?? 0) : null;

  // Calculate core metrics
  const metrics = {
    // Per-Day Metrics
    gpApptPerDayPct: calculatePatientsWithGPApptPerDay(gpAppts, population, daysInMonth),
    otherApptPerDayPct: calculatePatientsWithGPApptPerDay(otherAppts, population, daysInMonth),
    totalApptPerDayPct: calculatePatientsWithGPApptPerDay(totalAppts, population, daysInMonth),
    // GP + Medical OC per day (clinical submissions only, not admin)
    gpApptOrOCPerDayPct: hasCompleteOCCoverage
      ? calculatePatientsWithGPApptOrOCPerDay(gpAppts, ocClinicalSubmissions, population, daysInMonth)
      : null,

    // Per 1000 Metrics
    gpApptsPer1000: calculatePer1000(gpAppts, population),
    gpApptOrOCPer1000: hasCompleteOCCoverage
      ? calculatePer1000(gpAppts + ocClinicalSubmissions, population)
      : null,
    otherApptsPer1000: calculatePer1000(otherAppts, population),
    totalApptsPer1000: calculatePer1000(totalAppts, population),
    callsPer1000: hasCompleteTelephonyCoverage ? calculatePer1000(inboundCalls, population) : null,
    missedCallsPer1000: hasCompleteTelephonyCoverage ? calculatePer1000(missedCalls, population) : null,

    // Conversion/Efficiency Metrics
    // gpApptsPerCall uses (inbound calls + medical OC) to reflect total demand.
    // Only computed when both demand-channel records exist. Treating an absent
    // source as zero would produce a plausible-looking but incomplete ratio.
    gpApptsPerCall: hasCompleteTelephonyCoverage && hasCompleteOCCoverage
      ? calculateGPApptsPerDemandChannel(gpAppts, inboundCalls, ocClinicalSubmissions)
      : null,
    totalApptsPerCall: hasCompleteTelephonyCoverage && hasCompleteOCCoverage
      ? calculateGPApptsPerDemandChannel(totalAppts, inboundCalls, ocClinicalSubmissions)
      : null,

    // Rate Metrics
    dnaPct,
    dnaRate: calculateDNARate(dna, totalAppts),
    missedCallPct,
    // The rate across whichever practices reported, for views that state a
    // PCN's coverage. Rankings, percentiles and AI use missedCallPct instead.
    reportedMissedCallPct: hasTelephonyRecord && telephonyData.missedPct !== undefined
      ? telephonyData.missedPct * 100
      : null,

    // Mode Percentages
    faceToFacePct: totalAppts > 0 ? (faceToFace / totalAppts) * 100 : null,
    telephonePct: totalAppts > 0 ? (telephone / totalAppts) * 100 : null,
    videoPct: totalAppts > 0 ? (video / totalAppts) * 100 : null,
    homeVisitPct: totalAppts > 0 ? (homeVisit / totalAppts) * 100 : null,

    // Booking Wait Metrics
    sameDayPct,
    withinWeekPct,
    oneToSevenDaysPct,
    eightToFourteenDaysPct,
    fifteenToTwentyOneDaysPct,
    twentyTwoToTwentyEightDaysPct,
    twentyEightPlusDaysPct,
    fifteenPlusDaysPct,

    // Staff Mix
    gpPct: apptData?.staffBreakdown?.gpPct || null,
    otherStaffPct: apptData?.staffBreakdown?.otherStaffPct || null,
    gpToOtherRatio: apptData?.staffBreakdown?.gpToOtherRatio || null,

    // Raw Values (for charting)
    gpAppointments: gpAppts,
    otherAppointments: otherAppts,
    totalAppointments: totalAppts,
    answeredCalls,
    inboundCalls,
    missedCalls,
    ocSubmissions,
    dna,
    attended,
    faceToFace,
    telephone,
    video,
    homeVisit,
    sameDay,

    // Data Availability Flags
    hasTelephonyData,
    hasAnyTelephonyData: hasTelephonyRecord,
    hasCompleteTelephonyCoverage,
    telephonyCoveragePct: expectedMemberCount && hasTelephonyRecord
      ? (telephonyData.practicesWithData / expectedMemberCount) * 100
      : (hasTelephonyRecord ? 100 : null),
    hasOCData: hasCompleteOCCoverage,
    hasAnyOCData: hasOCRecord,
    hasCompleteOCCoverage,
    ocCoveragePct: expectedMemberCount && hasOCRecord
      ? (ocData.practicesWithData / expectedMemberCount) * 100
      : (hasOCRecord ? 100 : null),
    hasAppointmentData: Boolean(apptData && totalAppts > 0),

    // Clinically Urgent (General Consultation Acute) Metrics
    acuteAppts,
    acutePct: totalAppts > 0 ? (acuteAppts / totalAppts) * 100 : null,
    acutePer1000: calculatePer1000(acuteAppts, population),
    routineAppts,
    routinePct: totalAppts > 0 ? (routineAppts / totalAppts) * 100 : null,
    routinePer1000: calculatePer1000(routineAppts, population),
    careHomeVisitAppts: careHomeVisit,
    // Non-clinically urgent = Routine + Care Home Visit (per NHS England definition)
    nonUrgentAppts: routineAppts + careHomeVisit,
    nonUrgentPct: totalAppts > 0 ? ((routineAppts + careHomeVisit) / totalAppts) * 100 : null,

    // ---- Published urgency measures (GPAD Tables 2d/2e) ----
    // These are NHS England's own headline metrics for the 2026/27 contract and
    // replace the same-day / within-7-day proxies previously derived from Table 2a,
    // which measured all appointment types rather than the urgency cohorts.
    hasUrgencyData,
    // Clinically urgent appointments dealt with on the day of booking
    urgentSameDayPct: urgentWait?.sameDayPct ?? null,
    urgentWithin7DaysPct: urgentWait?.within7DaysPct ?? null,
    urgentAppts: urgentWait?.total ?? null,
    urgentPer1000: urgentWait ? calculatePer1000(urgentWait.total, population) : null,
    urgentNotSameDayAppts: urgentWait ? urgentWait.total - urgentWait.sameDay : null,
    // Non-urgent appointments dealt with within seven / fourteen days of booking
    nonUrgentWithin7DaysPct: nonUrgentWait?.within7DaysPct ?? null,
    nonUrgentWithin14DaysPct: nonUrgentWait?.within14DaysPct ?? null,
    nonUrgentBeyond14DaysPct: nonUrgentWait?.beyond14DaysPct ?? null,
    nonUrgentSameDayPct: nonUrgentWait?.sameDayPct ?? null,
    nonUrgentPublishedAppts: nonUrgentWait?.total ?? null,
    nonUrgentPer1000: nonUrgentWait ? calculatePer1000(nonUrgentWait.total, population) : null,
    nonUrgentBeyond14DaysAppts: nonUrgentWait
      ? nonUrgentWait.total - (nonUrgentWait.sameDay + nonUrgentWait.oneDay + nonUrgentWait.twoToSevenDays + nonUrgentWait.eightToFourteenDays)
      : null,
    // Share of the appointment book covered by the two urgency cohorts. A low
    // figure means most activity sits outside the categories NHS England measures.
    urgencyCoveragePct: hasUrgencyData && totalAppts > 0
      ? (((urgentWait?.total || 0) + (nonUrgentWait?.total || 0)) / totalAppts) * 100
      : null,
    urgentBookingWait: urgentWait,
    nonUrgentBookingWait: nonUrgentWait,
    // Data quality indicators
    inconsistentMappingAppts: inconsistentMapping,
    inconsistentMappingPct: totalAppts > 0 ? (inconsistentMapping / totalAppts) * 100 : null,
    unmappedAppts: unmapped,
    unmappedPct: totalAppts > 0 ? (unmapped / totalAppts) * 100 : null,

    // Population
    population,
    listSize: apptData?.listSize || population,
  };

  return metrics;
}

/**
 * Calculate national/network averages for a set of practices
 */
export function calculateNetworkAverages(practices, metrics = null) {
  if (!practices || practices.length === 0) return null;

  const metricsToAverage = metrics || [
    'gpApptPerDayPct',
    'otherApptPerDayPct',
    'gpApptOrOCPerDayPct',
    'dnaPct',
    'faceToFacePct',
    'telephonePct',
    'sameDayPct',
    'gpPct',
    'missedCallPct',
  ];

  const averages = {};

  metricsToAverage.forEach(metric => {
    const values = practices
      .map(p => p[metric])
      .filter(v => v !== null && v !== undefined && !isNaN(v));

    if (values.length > 0) {
      const sum = values.reduce((acc, v) => acc + v, 0);
      const mean = sum / values.length;
      const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
      const stdDev = Math.sqrt(variance);

      averages[metric] = {
        mean,
        stdDev,
        min: Math.min(...values),
        max: Math.max(...values),
        count: values.length,
      };
    }
  });

  return averages;
}

/**
 * Collect all national values for each metric into arrays for percentile calculations
 * Used for CAIP Analysis to calculate percentile position
 *
 * @param {Array} allPracticeMetrics - Array of practice metric objects
 * @returns {Object} Object with arrays for each metric key
 */
export function collectNationalMetricArrays(allPracticeMetrics) {
  if (!allPracticeMetrics || allPracticeMetrics.length === 0) {
    return {};
  }

  return {
    // Appointment & Demand metrics
    gpApptsPerCall: allPracticeMetrics.map(m => m.gpApptsPerCall).filter(v => v != null && !isNaN(v)),
    gpApptsPer1000: allPracticeMetrics.map(m => m.gpApptsPer1000).filter(v => v != null && !isNaN(v)),
    gpApptPerDayPct: allPracticeMetrics.map(m => m.gpApptPerDayPct).filter(v => v != null && !isNaN(v)),
    gpApptOrOCPerDayPct: allPracticeMetrics.map(m => m.gpApptOrOCPerDayPct).filter(v => v != null && !isNaN(v)),
    otherApptPerDayPct: allPracticeMetrics.map(m => m.otherApptPerDayPct).filter(v => v != null && !isNaN(v)),
    dnaPct: allPracticeMetrics.map(m => m.dnaPct).filter(v => v != null && !isNaN(v)),
    sameDayPct: allPracticeMetrics.map(m => m.sameDayPct).filter(v => v != null && !isNaN(v)),

    // Telephony metrics (only from practices with telephony data)
    inboundCallsPer1000: allPracticeMetrics
      .filter(m => m.hasTelephonyData && m.inboundCalls > 0 && m.listSize > 0)
      .map(m => (m.inboundCalls / m.listSize) * 1000)
      .filter(v => v != null && !isNaN(v)),
    answeredCallsPer1000: allPracticeMetrics
      .filter(m => m.hasTelephonyData && m.answeredCalls > 0 && m.listSize > 0)
      .map(m => (m.answeredCalls / m.listSize) * 1000)
      .filter(v => v != null && !isNaN(v)),
    missedCallsPer1000: allPracticeMetrics
      .filter(m => m.hasTelephonyData)
      .map(m => m.missedCallsPer1000)
      .filter(v => v != null && !isNaN(v)),
    missedCallPct: allPracticeMetrics
      .filter(m => m.hasTelephonyData)
      .map(m => m.missedCallPct)
      .filter(v => v != null && !isNaN(v)),

    // Online consultation metrics (only from practices with OC data)
    ocPer1000: allPracticeMetrics
      .filter(m => m.hasOCData && m.ocSubmissions > 0 && m.listSize > 0)
      .map(m => (m.ocSubmissions / m.listSize) * 1000)
      .filter(v => v != null && !isNaN(v)),
    ocMedicalPct: allPracticeMetrics
      .filter(m => m.hasOCData && m.ocSubmissions > 0)
      .map(m => m.ocClinicalSubmissions != null ? (m.ocClinicalSubmissions / m.ocSubmissions) * 100 : null)
      .filter(v => v != null && !isNaN(v)),

    // Clinically Urgent metrics
    acutePct: allPracticeMetrics.map(m => m.acutePct).filter(v => v != null && !isNaN(v)),
    acutePer1000: allPracticeMetrics.map(m => m.acutePer1000).filter(v => v != null && !isNaN(v)),
    routinePct: allPracticeMetrics.map(m => m.routinePct).filter(v => v != null && !isNaN(v)),
    nonUrgentPct: allPracticeMetrics.map(m => m.nonUrgentPct).filter(v => v != null && !isNaN(v)),
    inconsistentMappingPct: allPracticeMetrics.map(m => m.inconsistentMappingPct).filter(v => v != null && !isNaN(v)),

    // Published urgency measures (GPAD Tables 2d/2e). Only practices that recorded
    // activity in each cohort contribute, so an empty appointment book does not
    // drag the national distribution towards zero.
    urgentSameDayPct: allPracticeMetrics
      .filter(m => m.urgentAppts > 0)
      .map(m => m.urgentSameDayPct)
      .filter(v => v != null && !isNaN(v)),
    nonUrgentWithin7DaysPct: allPracticeMetrics
      .filter(m => m.nonUrgentPublishedAppts > 0)
      .map(m => m.nonUrgentWithin7DaysPct)
      .filter(v => v != null && !isNaN(v)),
    nonUrgentWithin14DaysPct: allPracticeMetrics
      .filter(m => m.nonUrgentPublishedAppts > 0)
      .map(m => m.nonUrgentWithin14DaysPct)
      .filter(v => v != null && !isNaN(v)),
    urgentPer1000: allPracticeMetrics.map(m => m.urgentPer1000).filter(v => v != null && !isNaN(v)),
    urgencyCoveragePct: allPracticeMetrics.map(m => m.urgencyCoveragePct).filter(v => v != null && !isNaN(v)),

    // Note: Workforce metrics (patientsPerGpWte, patientsPerClinicalWte) are calculated
    // separately in NationalWorkforce component and need to be collected there
  };
}

/**
 * Detect if a value is an outlier compared to network stats
 * Uses z-score method: value is outlier if |z| > threshold
 */
export function detectOutlier(value, networkStats, threshold = 1.5) {
  if (value === null || value === undefined || !networkStats) return null;

  const { mean, stdDev } = networkStats;
  if (stdDev === 0) return { isOutlier: false, zScore: 0, direction: null };

  const zScore = (value - mean) / stdDev;
  const isOutlier = Math.abs(zScore) > threshold;

  return {
    isOutlier,
    zScore,
    direction: zScore > 0 ? 'above' : 'below',
    deviations: Math.abs(zScore),
  };
}

/**
 * Format metric value based on type
 */
export function formatMetricValue(value, format = 'number') {
  if (value === null || value === undefined) return 'N/A';

  switch (format) {
    case 'percent1':
      return `${value.toFixed(1)}%`;
    case 'percent2':
      return `${value.toFixed(2)}%`;
    case 'decimal1':
      return value.toFixed(1);
    case 'decimal2':
      return value.toFixed(2);
    case 'integer':
      return Math.round(value).toLocaleString();
    case 'ratio':
      return `${value.toFixed(2)}:1`;
    default:
      return typeof value === 'number' ? value.toLocaleString() : String(value);
  }
}

/**
 * Metric definitions with labels, formats, and interpretation
 */
export const DEMAND_CAPACITY_METRICS = [
  // Core D&C Metrics
  {
    id: 'gpApptPerDayPct',
    label: 'GP appointment records per registered patient/day (%)',
    shortLabel: 'GP/Day',
    format: 'percent2',
    higherBetter: true,
    description: 'Monthly GP appointment records divided by registered list size and working days',
  },
  {
    id: 'gpApptOrOCPerDayPct',
    label: 'GP appointment records + medical OC submissions per registered patient/day (%)',
    shortLabel: 'GP+OC/Day',
    format: 'percent2',
    higherBetter: true,
    description: 'Monthly GP appointment records plus medical online consultation submissions, divided by registered list size and working days',
  },
  {
    id: 'otherApptPerDayPct',
    label: 'Other Staff/Day %',
    shortLabel: 'Other/Day',
    format: 'percent2',
    higherBetter: true,
    description: 'Percentage of patients seen by other practice staff per day',
  },
  {
    id: 'gpApptsPerCall',
    label: 'GP Appts/Call',
    shortLabel: 'Appts/Call',
    format: 'decimal2',
    higherBetter: true,
    description: 'GP appointments per inbound demand contact (inbound phone calls plus medical online consultations). Only shown for practices with cloud telephony data',
  },
  {
    id: 'dnaPct',
    label: 'DNA Rate',
    shortLabel: 'DNA',
    format: 'percent1',
    higherBetter: false,
    description: 'Percentage of appointments where patient did not attend',
  },
  // Appointment Mode Metrics
  {
    id: 'faceToFacePct',
    label: 'Face-to-Face %',
    shortLabel: 'F2F',
    format: 'percent1',
    higherBetter: null, // Neutral - depends on practice strategy
    description: 'Percentage of appointments delivered face-to-face',
  },
  {
    id: 'telephonePct',
    label: 'Telephone %',
    shortLabel: 'Phone',
    format: 'percent1',
    higherBetter: null,
    description: 'Percentage of appointments delivered by telephone',
  },
  {
    id: 'videoPct',
    label: 'Online/Video %',
    shortLabel: 'Online/Video',
    format: 'percent1',
    higherBetter: null,
    description: 'Percentage of appointments delivered via online/video consultation',
  },
  // Booking Metrics
  {
    id: 'sameDayPct',
    label: 'Same Day %',
    shortLabel: 'Same Day',
    format: 'percent1',
    higherBetter: true,
    description: 'Percentage of appointment records scheduled for the same date they were booked',
  },
  {
    id: 'withinWeekPct',
    label: 'Within Week %',
    shortLabel: '<7 Days',
    format: 'percent1',
    higherBetter: true,
    description: 'Percentage of appointments booked within 7 days',
  },
  // Published urgency measures (GPAD Tables 2d/2e, June 2026 onwards)
  {
    id: 'urgentSameDayPct',
    label: 'Urgent Same Day %',
    shortLabel: 'Urgent Same Day',
    format: 'percent1',
    higherBetter: true,
    description: 'Clinically urgent appointments (General Consultation Acute) dealt with on the day of booking — NHS England published measure',
  },
  {
    id: 'nonUrgentWithin7DaysPct',
    label: 'Non-Urgent Within 7 Days %',
    shortLabel: 'Non-Urgent <7d',
    format: 'percent1',
    higherBetter: true,
    description: 'Non-clinically urgent appointments (Routine + Care Home Visit) dealt with within seven days of booking — NHS England published measure',
  },
  {
    id: 'nonUrgentWithin14DaysPct',
    label: 'Non-Urgent Within 14 Days %',
    shortLabel: 'Non-Urgent <14d',
    format: 'percent1',
    higherBetter: true,
    description: 'Non-clinically urgent appointments (Routine + Care Home Visit) dealt with within fourteen days of booking — NHS England published measure',
  },
  // Staff Mix Metrics
  {
    id: 'gpPct',
    label: 'GP Share %',
    shortLabel: 'GP Share',
    format: 'percent1',
    higherBetter: null,
    description: 'Percentage of appointments delivered by GPs',
  },
  // Telephony Metrics
  {
    id: 'missedCallPct',
    label: 'Missed Call %',
    shortLabel: 'Missed',
    format: 'percent1',
    higherBetter: false,
    description: 'Percentage of inbound calls that were not answered',
  },
  // Per 1000 Metrics
  {
    id: 'gpApptsPer1000',
    label: 'GP Appts/1000',
    shortLabel: 'GP/1000',
    format: 'decimal1',
    higherBetter: true,
    description: 'GP appointments per 1000 registered patients',
  },
  {
    id: 'gpApptOrOCPer1000',
    label: 'GP+OC/1000',
    shortLabel: 'GP+OC/1000',
    format: 'decimal1',
    higherBetter: true,
    description: 'GP appointments plus online medical consultations per 1000 registered patients',
  },
  {
    id: 'totalApptsPer1000',
    label: 'Total Appts/1000',
    shortLabel: 'Appts/1000',
    format: 'decimal1',
    higherBetter: true,
    description: 'Total appointments per 1000 registered patients',
  },
];

/**
 * Get metric configuration by ID
 */
export function getMetricConfig(metricId) {
  return DEMAND_CAPACITY_METRICS.find(m => m.id === metricId) || null;
}

/**
 * Linear regression for forecasting
 */
export function linearRegression(data) {
  const n = data.length;
  if (n < 2) return { slope: 0, intercept: data[0]?.value || 0, r2: 0 };

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;

  data.forEach((point, i) => {
    const x = i;
    const y = point.value || point;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
  });

  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  // Calculate R²
  const yMean = sumY / n;
  let ssTotal = 0, ssResidual = 0;

  data.forEach((point, i) => {
    const y = point.value || point;
    const yPredicted = slope * i + intercept;
    ssTotal += Math.pow(y - yMean, 2);
    ssResidual += Math.pow(y - yPredicted, 2);
  });

  const r2 = ssTotal > 0 ? 1 - (ssResidual / ssTotal) : 0;

  return { slope, intercept, r2 };
}

/**
 * Forecast future values based on historical data
 */
export function forecastValues(historicalData, periodsAhead = 3) {
  if (!historicalData || historicalData.length < 3) {
    return { forecasts: [], trend: 'insufficient_data', monthlyChange: 0, r2: 0 };
  }

  const { slope, intercept, r2 } = linearRegression(historicalData);
  const n = historicalData.length;

  const forecasts = [];
  for (let i = 1; i <= periodsAhead; i++) {
    const futureIndex = n - 1 + i;
    const predicted = Math.max(0, slope * futureIndex + intercept);
    forecasts.push({
      periodOffset: i,
      value: predicted,
      confidence: r2,
    });
  }

  // Determine trend direction
  let trend = 'stable';
  if (Math.abs(slope) > 0.01) {
    trend = slope > 0 ? 'increasing' : 'decreasing';
  }

  return {
    forecasts,
    trend,
    monthlyChange: slope,
    r2,
  };
}

/**
 * Calculate combined demand index from all data sources
 * Weighted combination normalized to 100
 */
export function calculateCombinedDemandIndex(metrics, nationalAverages, weights = null) {
  const defaultWeights = {
    gpAppointments: 0.4,
    otherAppointments: 0.15,
    telephonyCalls: 0.25,
    onlineSubmissions: 0.2,
  };

  const w = weights || defaultWeights;

  // Normalize each component relative to national average (100 = average)
  const normalize = (value, avgValue) => {
    if (!avgValue || avgValue === 0) return 100;
    return (value / avgValue) * 100;
  };

  const components = {
    gpAppointments: normalize(
      metrics.gpApptsPer1000 || 0,
      nationalAverages?.gpApptsPer1000?.mean || 100
    ),
    otherAppointments: normalize(
      metrics.otherApptsPer1000 || 0,
      nationalAverages?.otherApptsPer1000?.mean || 100
    ),
    telephonyCalls: normalize(
      metrics.callsPer1000 || 0,
      nationalAverages?.callsPer1000?.mean || 100
    ),
    onlineSubmissions: normalize(
      metrics.ocSubmissions || 0,
      nationalAverages?.ocSubmissions?.mean || 100
    ),
  };

  // Weight and combine
  const index =
    components.gpAppointments * w.gpAppointments +
    components.otherAppointments * w.otherAppointments +
    (metrics.hasTelephonyData ? components.telephonyCalls * w.telephonyCalls : 0) +
    (metrics.hasOCData ? components.onlineSubmissions * w.onlineSubmissions : 0);

  // Adjust for missing data sources
  let totalWeight = w.gpAppointments + w.otherAppointments;
  if (metrics.hasTelephonyData) totalWeight += w.telephonyCalls;
  if (metrics.hasOCData) totalWeight += w.onlineSubmissions;

  return totalWeight > 0 ? index / totalWeight * 100 : 100;
}

export default {
  calculatePracticeMetrics,
  calculateNetworkAverages,
  collectNationalMetricArrays,
  detectOutlier,
  formatMetricValue,
  DEMAND_CAPACITY_METRICS,
  getMetricConfig,
  linearRegression,
  forecastValues,
  calculateCombinedDemandIndex,
  getDaysInMonth,
  calculatePatientsWithGPApptPerDay,
  calculatePatientsWithGPApptOrOCPerDay,
  calculateGPApptsPerAnsweredCall,
  calculatePer1000,
  calculateDNARate,
};
