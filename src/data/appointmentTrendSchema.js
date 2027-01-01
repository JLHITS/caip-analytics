/**
 * Compact, versioned storage contract for appointment trend counts.
 *
 * This module is deliberately browser-safe: the build-time preprocessor and the
 * runtime repository both import the same layouts, packer, decoder and hydrator.
 * Hashing and filesystem writes live under scripts/lib.
 *
 * Records are keyed by ODS code. Additive source counts are retained so practice
 * and PCN rates can be recomputed without averaging percentages. The only stored
 * percentages are the three NHS-published urgency headlines, where a source zero
 * has different availability semantics from a blank cell when bucket totals are 0.
 */

export const APPOINTMENT_TREND_SCHEMA_ID = 'caip.app/appointment-trend-counts';
export const APPOINTMENT_TREND_SCHEMA_VERSION = 1;

const WAIT_LAYOUT = Object.freeze([
  'sameDay',
  'oneDay',
  'twoToSevenDays',
  'eightToFourteenDays',
  'fifteenToTwentyOneDays',
  'twentyTwoToTwentyEightDays',
  'moreThan28Days',
  'unknown',
]);

const URGENCY_WAIT_LAYOUT = Object.freeze([
  ...WAIT_LAYOUT,
  'publishedSameDayPct',
  'publishedWithin7Pct',
  'publishedWithin14Pct',
]);

export const APPOINTMENT_TREND_LAYOUTS = Object.freeze({
  record: Object.freeze([
    'pcnCode',
    'listSize',
    'totalAppointments',
    'categoryBreakdown',
    'bookingWait',
    'appointmentModes',
    'staffBreakdown',
    'appointmentStatus',
    'urgentBookingWait',
    'nonUrgentBookingWait',
  ]),
  categoryBreakdown: Object.freeze([
    'General Consultation Acute',
    'General Consultation Routine',
    'Care Home Visit',
    'Inconsistent Mapping',
    'Unmapped',
  ]),
  wait: WAIT_LAYOUT,
  urgencyWait: URGENCY_WAIT_LAYOUT,
  appointmentModes: Object.freeze([
    'faceToFace',
    'homeVisit',
    'telephone',
    'video',
    'unknown',
  ]),
  staffBreakdown: Object.freeze([
    'gpAppointments',
    'otherStaffAppointments',
    'unknownStaff',
  ]),
  appointmentStatus: Object.freeze([
    'attended',
    'dna',
    'unknownStatus',
  ]),
});

export const APPOINTMENT_TREND_BLOCKS = Object.freeze([
  'categoryBreakdown',
  'bookingWait',
  'appointmentModes',
  'staffBreakdown',
  'appointmentStatus',
  'urgentBookingWait',
  'nonUrgentBookingWait',
]);

const MONTH_INDEX = Object.freeze({
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12,
});

const MONTH_NAMES = Object.freeze(Object.keys(MONTH_INDEX));

const finiteOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const count = (value) => finiteOrNull(value) ?? 0;

const packBlock = (source, layout) => {
  if (source === null || source === undefined) return null;
  return layout.map((key) => finiteOrNull(source[key]));
};

const decodeBlock = (packed, layout, blockName) => {
  if (packed === null) return null;
  if (!Array.isArray(packed) || packed.length !== layout.length) {
    throw new Error(
      `Invalid ${blockName} block: expected ${layout.length} values, got ${packed?.length ?? 'non-array'}`,
    );
  }
  return Object.fromEntries(layout.map((key, index) => [key, packed[index]]));
};

export function monthLabelToIso(monthLabel) {
  const match = String(monthLabel || '').trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!match || MONTH_INDEX[match[1]] === undefined) {
    throw new Error(`Invalid appointment month label: ${monthLabel}`);
  }
  return `${match[2]}-${String(MONTH_INDEX[match[1]]).padStart(2, '0')}`;
}

export function isoMonthToLabel(isoMonth) {
  const match = String(isoMonth || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) throw new Error(`Invalid ISO month: ${isoMonth}`);
  return `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

export function packAppointmentTrendRecord(practice) {
  if (!practice?.odsCode) throw new Error('Appointment trend record is missing an ODS code');

  return [
    String(practice.pcnCode || ''),
    finiteOrNull(practice.listSize),
    finiteOrNull(practice.totalAppointments),
    packBlock(practice.categoryBreakdown, APPOINTMENT_TREND_LAYOUTS.categoryBreakdown),
    packBlock(practice.bookingWait, APPOINTMENT_TREND_LAYOUTS.wait),
    packBlock(practice.appointmentModes, APPOINTMENT_TREND_LAYOUTS.appointmentModes),
    packBlock(practice.staffBreakdown, APPOINTMENT_TREND_LAYOUTS.staffBreakdown),
    packBlock(practice.appointmentStatus, APPOINTMENT_TREND_LAYOUTS.appointmentStatus),
    packBlock(practice.urgentBookingWait, APPOINTMENT_TREND_LAYOUTS.urgencyWait),
    packBlock(practice.nonUrgentBookingWait, APPOINTMENT_TREND_LAYOUTS.urgencyWait),
  ];
}

const hasBlock = (monthData, blockName) => (
  monthData?.national?.[blockName] !== null && monthData?.national?.[blockName] !== undefined
) || (monthData?.practices || []).some((practice) => practice?.[blockName] != null);

export function buildAppointmentTrendArtifact(monthData) {
  if (!monthData?.dataMonth || !Array.isArray(monthData.practices)) {
    throw new Error('Cannot build appointment trend artifact from an invalid month dataset');
  }

  const records = {};
  const seen = new Set();
  const practices = [...monthData.practices].sort((a, b) => (
    String(a?.odsCode || '').localeCompare(String(b?.odsCode || ''))
  ));

  practices.forEach((practice) => {
    const odsCode = String(practice?.odsCode || '').trim();
    if (!odsCode) throw new Error(`Appointment record in ${monthData.dataMonth} is missing an ODS code`);
    if (seen.has(odsCode)) {
      throw new Error(`Duplicate appointment ODS code ${odsCode} in ${monthData.dataMonth}`);
    }
    seen.add(odsCode);
    records[odsCode] = packAppointmentTrendRecord({ ...practice, odsCode });
  });

  const artifact = {
    schema: APPOINTMENT_TREND_SCHEMA_ID,
    version: APPOINTMENT_TREND_SCHEMA_VERSION,
    month: monthLabelToIso(monthData.dataMonth),
    label: monthData.dataMonth,
    availability: {
      categoryBreakdown: hasBlock(monthData, 'categoryBreakdown'),
      bookingWait: hasBlock(monthData, 'bookingWait'),
      appointmentModes: hasBlock(monthData, 'appointmentModes'),
      staffBreakdown: hasBlock(monthData, 'staffBreakdown'),
      appointmentStatus: hasBlock(monthData, 'appointmentStatus'),
      urgentBookingWait: hasBlock(monthData, 'urgentBookingWait'),
      nonUrgentBookingWait: hasBlock(monthData, 'nonUrgentBookingWait'),
    },
    layouts: APPOINTMENT_TREND_LAYOUTS,
    records,
  };

  const errors = validateAppointmentTrendArtifact(artifact);
  if (errors.length > 0) {
    throw new Error(`Invalid appointment trend artifact: ${errors.join('; ')}`);
  }
  return artifact;
}

export function decodeAppointmentTrendRecord(odsCode, packedRecord) {
  if (!Array.isArray(packedRecord) || packedRecord.length !== APPOINTMENT_TREND_LAYOUTS.record.length) {
    throw new Error(
      `Invalid appointment trend record for ${odsCode}: expected ${APPOINTMENT_TREND_LAYOUTS.record.length} values`,
    );
  }

  return {
    odsCode,
    pcnCode: String(packedRecord[0] || ''),
    listSize: finiteOrNull(packedRecord[1]),
    totalAppointments: finiteOrNull(packedRecord[2]),
    categoryBreakdown: decodeBlock(
      packedRecord[3], APPOINTMENT_TREND_LAYOUTS.categoryBreakdown, 'categoryBreakdown',
    ),
    bookingWait: decodeBlock(packedRecord[4], APPOINTMENT_TREND_LAYOUTS.wait, 'bookingWait'),
    appointmentModes: decodeBlock(
      packedRecord[5], APPOINTMENT_TREND_LAYOUTS.appointmentModes, 'appointmentModes',
    ),
    staffBreakdown: decodeBlock(
      packedRecord[6], APPOINTMENT_TREND_LAYOUTS.staffBreakdown, 'staffBreakdown',
    ),
    appointmentStatus: decodeBlock(
      packedRecord[7], APPOINTMENT_TREND_LAYOUTS.appointmentStatus, 'appointmentStatus',
    ),
    urgentBookingWait: decodeBlock(
      packedRecord[8], APPOINTMENT_TREND_LAYOUTS.urgencyWait, 'urgentBookingWait',
    ),
    nonUrgentBookingWait: decodeBlock(
      packedRecord[9], APPOINTMENT_TREND_LAYOUTS.urgencyWait, 'nonUrgentBookingWait',
    ),
  };
}

export const summariseBookingWait = (raw) => {
  if (!raw) return null;
  const sameDay = count(raw.sameDay);
  const oneDay = count(raw.oneDay);
  const twoToSevenDays = count(raw.twoToSevenDays);
  const eightToFourteenDays = count(raw.eightToFourteenDays);
  const fifteenToTwentyOneDays = count(raw.fifteenToTwentyOneDays);
  const twentyTwoToTwentyEightDays = count(raw.twentyTwoToTwentyEightDays);
  const moreThan28Days = count(raw.moreThan28Days);
  const unknown = count(raw.unknown);
  const total = sameDay + oneDay + twoToSevenDays + eightToFourteenDays
    + fifteenToTwentyOneDays + twentyTwoToTwentyEightDays + moreThan28Days + unknown;
  const pct = (value) => (total > 0 ? (value / total) * 100 : 0);

  return {
    sameDay,
    oneDay,
    twoToSevenDays,
    eightToFourteenDays,
    fifteenToTwentyOneDays,
    twentyTwoToTwentyEightDays,
    moreThan28Days,
    unknown,
    total,
    sameDayPct: pct(sameDay),
    oneToSevenDaysPct: pct(oneDay + twoToSevenDays),
    eightToFourteenDaysPct: pct(eightToFourteenDays),
    fifteenToTwentyOneDaysPct: pct(fifteenToTwentyOneDays),
    twentyTwoToTwentyEightDaysPct: pct(twentyTwoToTwentyEightDays),
    twentyEightPlusDaysPct: pct(moreThan28Days),
    withinWeekPct: pct(sameDay + oneDay + twoToSevenDays),
  };
};

export const summariseUrgencyWait = (raw) => {
  if (!raw) return null;
  const counts = Object.fromEntries(
    APPOINTMENT_TREND_LAYOUTS.wait.map((key) => [key, count(raw[key])]),
  );
  const total = APPOINTMENT_TREND_LAYOUTS.wait.reduce((sum, key) => sum + counts[key], 0);
  const withinWeek = counts.sameDay + counts.oneDay + counts.twoToSevenDays;
  const withinTwoWeeks = withinWeek + counts.eightToFourteenDays;
  const pct = (value) => (total > 0 ? (value / total) * 100 : null);
  const publishedSameDayPct = finiteOrNull(raw.publishedSameDayPct);
  const publishedWithin7Pct = finiteOrNull(raw.publishedWithin7Pct);
  const publishedWithin14Pct = finiteOrNull(raw.publishedWithin14Pct);
  return {
    ...counts,
    total,
    sameDayPct: publishedSameDayPct ?? pct(counts.sameDay),
    within7DaysPct: publishedWithin7Pct ?? pct(withinWeek),
    within14DaysPct: publishedWithin14Pct ?? pct(withinTwoWeeks),
    beyond14DaysPct: total > 0 ? pct(total - withinTwoWeeks) : null,
    // These source percentages preserve NHS-published zero versus a blank cell.
    publishedSameDayPct,
    publishedWithin7Pct,
    publishedWithin14Pct,
  };
};

export const summariseModes = (raw) => {
  if (!raw) return null;
  const values = Object.fromEntries(
    APPOINTMENT_TREND_LAYOUTS.appointmentModes.map((key) => [key, count(raw[key])]),
  );
  const total = Object.values(values).reduce((sum, value) => sum + value, 0);
  const pct = (value) => (total > 0 ? (value / total) * 100 : 0);
  return {
    ...values,
    total,
    faceToFacePct: pct(values.faceToFace),
    homeVisitPct: pct(values.homeVisit),
    telephonePct: pct(values.telephone),
    videoPct: pct(values.video),
  };
};

export const summariseStaff = (raw) => {
  if (!raw) return null;
  const gpAppointments = count(raw.gpAppointments);
  const otherStaffAppointments = count(raw.otherStaffAppointments);
  const unknownStaff = count(raw.unknownStaff);
  const total = gpAppointments + otherStaffAppointments + unknownStaff;
  return {
    gpAppointments,
    otherStaffAppointments,
    unknownStaff,
    total,
    gpPct: total > 0 ? (gpAppointments / total) * 100 : 0,
    otherStaffPct: total > 0 ? (otherStaffAppointments / total) * 100 : 0,
    gpToOtherRatio: otherStaffAppointments > 0 ? gpAppointments / otherStaffAppointments : null,
  };
};

export const summariseStatus = (raw) => {
  if (!raw) return null;
  const attended = count(raw.attended);
  const dna = count(raw.dna);
  const unknownStatus = count(raw.unknownStatus);
  const total = attended + dna + unknownStatus;
  return {
    attended,
    dna,
    unknownStatus,
    total,
    attendedPct: total > 0 ? (attended / total) * 100 : 0,
    dnaPct: total > 0 ? (dna / total) * 100 : 0,
  };
};

/**
 * Rehydrate one packed entry to the practice-like shape consumed by the current
 * calculation and PCN aggregation utilities. Only trend-relevant categories are
 * present; names and geography remain sourced from the selected snapshot.
 */
export function hydrateAppointmentTrendRecord(odsCode, packedRecord) {
  const decoded = decodeAppointmentTrendRecord(odsCode, packedRecord);
  const listSize = decoded.listSize ?? 0;
  const totalAppointments = decoded.totalAppointments ?? 0;
  return {
    odsCode,
    pcnCode: decoded.pcnCode,
    listSize,
    totalAppointments,
    appointmentsPer1000: listSize > 0 ? (totalAppointments / listSize) * 1000 : 0,
    categoryBreakdown: decoded.categoryBreakdown,
    bookingWait: summariseBookingWait(decoded.bookingWait),
    appointmentModes: summariseModes(decoded.appointmentModes),
    staffBreakdown: summariseStaff(decoded.staffBreakdown),
    appointmentStatus: summariseStatus(decoded.appointmentStatus),
    urgentBookingWait: summariseUrgencyWait(decoded.urgentBookingWait),
    nonUrgentBookingWait: summariseUrgencyWait(decoded.nonUrgentBookingWait),
  };
}

const sameLayout = (actual, expected) => (
  Array.isArray(actual)
  && actual.length === expected.length
  && actual.every((value, index) => value === expected[index])
);

const validateCountBlock = (block, layout, context, errors) => {
  if (block === null) return;
  if (!Array.isArray(block) || block.length !== layout.length) {
    errors.push(`${context} must be null or an array of ${layout.length} values`);
    return;
  }
  block.forEach((value, index) => {
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      errors.push(`${context}.${layout[index]} must be a non-negative number or null`);
    }
  });
};

const validateUrgencyBlock = (block, context, errors) => {
  validateCountBlock(block, APPOINTMENT_TREND_LAYOUTS.urgencyWait, context, errors);
  if (!Array.isArray(block) || block.length !== APPOINTMENT_TREND_LAYOUTS.urgencyWait.length) return;
  APPOINTMENT_TREND_LAYOUTS.urgencyWait.slice(APPOINTMENT_TREND_LAYOUTS.wait.length)
    .forEach((key, offset) => {
      const value = block[APPOINTMENT_TREND_LAYOUTS.wait.length + offset];
      if (value !== null && value > 100) errors.push(`${context}.${key} must be at most 100`);
    });
};

export function validateAppointmentTrendArtifact(artifact) {
  const errors = [];
  if (!artifact || typeof artifact !== 'object' || Array.isArray(artifact)) {
    return ['artifact must be an object'];
  }
  if (artifact.schema !== APPOINTMENT_TREND_SCHEMA_ID) errors.push('schema id does not match');
  if (artifact.version !== APPOINTMENT_TREND_SCHEMA_VERSION) errors.push('schema version does not match');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(artifact.month || ''))) {
    errors.push('month must use YYYY-MM');
  } else {
    try {
      if (isoMonthToLabel(artifact.month) !== artifact.label) errors.push('month label does not match ISO month');
    } catch (error) {
      errors.push(error.message);
    }
  }

  Object.entries(APPOINTMENT_TREND_LAYOUTS).forEach(([name, layout]) => {
    if (!sameLayout(artifact.layouts?.[name], layout)) errors.push(`layout ${name} does not match schema`);
  });
  APPOINTMENT_TREND_BLOCKS.forEach((blockName) => {
    if (typeof artifact.availability?.[blockName] !== 'boolean') {
      errors.push(`availability.${blockName} must be boolean`);
    }
  });

  if (!artifact.records || typeof artifact.records !== 'object' || Array.isArray(artifact.records)) {
    errors.push('records must be an ODS-keyed object');
    return errors;
  }

  const odsCodes = Object.keys(artifact.records);
  const sortedOdsCodes = [...odsCodes].sort((a, b) => a.localeCompare(b));
  if (odsCodes.some((odsCode, index) => odsCode !== sortedOdsCodes[index])) {
    errors.push('records must be sorted by ODS code');
  }

  odsCodes.forEach((odsCode) => {
    const record = artifact.records[odsCode];
    if (!Array.isArray(record) || record.length !== APPOINTMENT_TREND_LAYOUTS.record.length) {
      errors.push(`${odsCode} must contain ${APPOINTMENT_TREND_LAYOUTS.record.length} record values`);
      return;
    }
    if (typeof record[0] !== 'string') errors.push(`${odsCode}.pcnCode must be a string`);
    [1, 2].forEach((index) => {
      const value = record[index];
      if (value !== null && (!Number.isFinite(value) || value < 0)) {
        errors.push(`${odsCode}.${APPOINTMENT_TREND_LAYOUTS.record[index]} must be non-negative or null`);
      }
    });
    validateCountBlock(record[3], APPOINTMENT_TREND_LAYOUTS.categoryBreakdown, `${odsCode}.categoryBreakdown`, errors);
    validateCountBlock(record[4], APPOINTMENT_TREND_LAYOUTS.wait, `${odsCode}.bookingWait`, errors);
    validateCountBlock(record[5], APPOINTMENT_TREND_LAYOUTS.appointmentModes, `${odsCode}.appointmentModes`, errors);
    validateCountBlock(record[6], APPOINTMENT_TREND_LAYOUTS.staffBreakdown, `${odsCode}.staffBreakdown`, errors);
    validateCountBlock(record[7], APPOINTMENT_TREND_LAYOUTS.appointmentStatus, `${odsCode}.appointmentStatus`, errors);
    validateUrgencyBlock(record[8], `${odsCode}.urgentBookingWait`, errors);
    validateUrgencyBlock(record[9], `${odsCode}.nonUrgentBookingWait`, errors);
  });

  APPOINTMENT_TREND_BLOCKS.forEach((blockName) => {
    if (artifact.availability?.[blockName] !== false) return;
    const recordIndex = APPOINTMENT_TREND_LAYOUTS.record.indexOf(blockName);
    if (recordIndex >= 0 && odsCodes.some((odsCode) => artifact.records[odsCode]?.[recordIndex] !== null)) {
      errors.push(`availability.${blockName} is false but records contain that block`);
    }
  });

  return errors;
}

export function compareAppointmentMonthToTrendArtifact(monthData, artifact) {
  const errors = validateAppointmentTrendArtifact(artifact);
  if (errors.length > 0) return errors;

  let expected;
  try {
    expected = buildAppointmentTrendArtifact(monthData);
  } catch (error) {
    return [error.message];
  }

  if (JSON.stringify(expected) !== JSON.stringify(artifact)) {
    errors.push(`packed trend counts do not match the full ${monthData?.dataMonth || 'appointment'} dataset`);
  }
  return errors;
}

export default {
  APPOINTMENT_TREND_SCHEMA_ID,
  APPOINTMENT_TREND_SCHEMA_VERSION,
  APPOINTMENT_TREND_LAYOUTS,
  APPOINTMENT_TREND_BLOCKS,
  monthLabelToIso,
  isoMonthToLabel,
  packAppointmentTrendRecord,
  buildAppointmentTrendArtifact,
  decodeAppointmentTrendRecord,
  hydrateAppointmentTrendRecord,
  validateAppointmentTrendArtifact,
  compareAppointmentMonthToTrendArtifact,
};
