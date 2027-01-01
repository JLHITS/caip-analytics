// Reads the files NHS England publishes and turns each into one month of data.
//
// Every function takes the contents of a file and returns
// `{ dataMonth, practices, national }`. Nothing here touches the disk, the
// network or the database, so the same code serves the admin portal, the
// command-line loader and the tests.
//
// A file that cannot be understood must fail loudly. Publishing a month with
// figures quietly missing is far worse than not publishing it.

import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { parseUrgencyWaitTable } from '../../../src/utils/gpadUrgencyTables.js';
import { isValidPracticeOdsCode } from '../../../src/utils/odsCodes.js';
import { parseTimeOfDayTable } from '../../../src/utils/telephonyTimeOfDay.js';
import {
  buildWorkforceDataset,
  parseWorkforceDefinitionsRows,
} from '../../../src/utils/workforceParser.js';

const MONTH_PATTERN = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/;

const monthIn = (text) => {
  const match = String(text ?? '').match(MONTH_PATTERN);
  return match ? `${match[1]} ${match[2]}` : null;
};

const sheetRows = (workbook, name) => {
  const sheet = workbook.Sheets[name];
  return sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1 }) : [];
};

const requireSheet = (workbook, name, dataset) => {
  if (!workbook.Sheets[name]) {
    throw new Error(`This does not look like the ${dataset} practice-level file: it has no "${name}" sheet.`);
  }
};

const requireMonth = (month, dataset) => {
  if (!month) throw new Error(`The ${dataset} file does not say which month it covers.`);
  return month;
};

const requirePractices = (practices, dataset) => {
  if (practices.length === 0) throw new Error(`No practices were found in the ${dataset} file.`);
  return practices;
};

// Known mapping errors in the published files.
const DATA_CORRECTIONS = {
  C82040: { icbCode: 'QT1', icbName: 'NHS NOTTINGHAM AND NOTTINGHAMSHIRE INTEGRATED CARE BOARD' },
};

const APPOINTMENT_SHEETS = [
  'Table 1', 'Table 2a', 'Table 2d', 'Table 2e', 'Table 3a', 'Table 4', 'Table 5', 'Table 6',
];

/** Appointments in General Practice: the practice-level summary workbook. */
export function parseAppointmentsWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', sheets: APPOINTMENT_SHEETS });
  requireSheet(workbook, 'Table 1', 'appointments');

  const table1Raw = sheetRows(workbook, 'Table 1');
  const dataMonth = requireMonth(
    table1Raw.slice(0, 15).map((row) => monthIn(row?.[0])).find(Boolean),
    'appointments',
  );

  const { practices: table1Practices, national: table1National } = parseTable1(table1Raw);

  // Parse Table 2a: Booking wait times
  const table2aRaw = sheetRows(workbook, 'Table 2a');
  const { data: bookingWaitData, national: bookingWaitNational } = parseTable2a(table2aRaw);

  // Parse Table 2d / 2e: clinically urgent and non-clinically urgent booking waits.
  // Published from the June 2026 release onwards; earlier months return empty maps.
  const table2dRaw = sheetRows(workbook, 'Table 2d');
  const { data: urgentWaitData, national: urgentWaitNational } = parseUrgencyWaitTable(table2dRaw, 'urgent');

  const table2eRaw = sheetRows(workbook, 'Table 2e');
  const { data: nonUrgentWaitData, national: nonUrgentWaitNational } = parseUrgencyWaitTable(table2eRaw, 'nonUrgent');

  // Parse Table 3a: Appointment categories
  const table3aRaw = sheetRows(workbook, 'Table 3a');
  const { data: categoryData, national: categoryNational, categories: categoryHeaders } = parseTable3a(table3aRaw);

  // Parse Table 4: Appointment modes
  const table4Raw = sheetRows(workbook, 'Table 4');
  const { data: modesData, national: modesNational } = parseTable4(table4Raw);

  // Parse Table 5: Staff breakdown
  const table5Raw = sheetRows(workbook, 'Table 5');
  const { data: staffData, national: staffNational } = parseTable5(table5Raw);

  // Parse Table 6: Appointment status
  const table6Raw = sheetRows(workbook, 'Table 6');
  const { data: statusData, national: statusNational } = parseTable6(table6Raw);

  // Only months from the June 2026 release carry the urgency tables. Omitting the
  // keys entirely for earlier months keeps their JSON output unchanged.
  const hasUrgencyTables = Boolean(urgentWaitNational || nonUrgentWaitNational);

  // Merge all data
  const practices = table1Practices.map(practice => {
    const odsCode = practice.odsCode;
    return {
      ...practice,
      categoryBreakdown: categoryData[odsCode] || null,
      bookingWait: bookingWaitData[odsCode] || null,
      ...(hasUrgencyTables ? {
        urgentBookingWait: urgentWaitData[odsCode] || null,
        nonUrgentBookingWait: nonUrgentWaitData[odsCode] || null,
      } : {}),
      appointmentModes: modesData[odsCode] || null,
      staffBreakdown: staffData[odsCode] || null,
      appointmentStatus: statusData[odsCode] || null,
    };
  });

  return {
    dataMonth,
    practices: requirePractices(practices, 'appointments')
      .map((practice) => ({ ...practice, ...DATA_CORRECTIONS[practice.odsCode] })),
    national: {
      ...table1National,
      categoryBreakdown: categoryNational,
      categoryHeaders,
      bookingWait: bookingWaitNational,
      ...(hasUrgencyTables ? {
        urgentBookingWait: urgentWaitNational,
        nonUrgentBookingWait: nonUrgentWaitNational,
      } : {}),
      appointmentModes: modesNational,
      staffBreakdown: staffNational,
      appointmentStatus: statusNational,
    },
  };
}

function parseTable1(rawData) {
  const practices = [];
  let national = null;

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(20, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell).includes('GP_CODE') || String(cell).includes('APPOINTMENTS'))) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { practices: [], national: null };

  const dataStartRow = headerRowIndex + 1;

  for (let i = dataStartRow; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();
    const gpName = String(row[2] || '').trim();

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = {
        totalAppointments: Number(row[8]) || 0,
        listSize: Number(row[9]) || 0,
        appointmentsPer1000: Number(row[10]) || 0,
      };
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;

    practices.push({
      odsCode,
      gpName,
      supplier: String(row[3] || '').trim(),
      pcnCode: String(row[4] || '').trim(),
      pcnName: String(row[5] || '').trim(),
      subICBCode: String(row[6] || '').trim(),
      subICBName: String(row[7] || '').trim(),
      totalAppointments: Number(row[8]) || 0,
      listSize: Number(row[9]) || 0,
      appointmentsPer1000: Number(row[10]) || 0,
    });
  }

  return { practices, national };
}

function parseTable2a(rawData) {
  const data = {};
  let national = null;

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(20, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell).includes('Same_Day') || String(cell).includes('Same Day'))) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { data: {}, national: null };

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();

    // Column indices: 8=Same_Day, 9=1_Day, 10=2-7_Days, 11=8-14_Days, 12=15-21_Days, 13=22-28_Days, 14=>28_Days, 15=Unknown
    const sameDay = Number(row[8]) || 0;
    const oneDay = Number(row[9]) || 0;
    const twoToSevenDays = Number(row[10]) || 0;
    const eightToFourteenDays = Number(row[11]) || 0;
    const fifteenToTwentyOneDays = Number(row[12]) || 0;
    const twentyTwoToTwentyEightDays = Number(row[13]) || 0;
    const moreThan28Days = Number(row[14]) || 0;
    const unknown = Number(row[15]) || 0;

    const total = sameDay + oneDay + twoToSevenDays + eightToFourteenDays +
      fifteenToTwentyOneDays + twentyTwoToTwentyEightDays + moreThan28Days + unknown;

    const waitData = {
      sameDay,
      oneDay,
      twoToSevenDays,
      eightToFourteenDays,
      fifteenToTwentyOneDays,
      twentyTwoToTwentyEightDays,
      moreThan28Days,
      unknown,
      total,
      sameDayPct: total > 0 ? (sameDay / total) * 100 : 0,
      oneToSevenDaysPct: total > 0 ? ((oneDay + twoToSevenDays) / total) * 100 : 0,
      eightToFourteenDaysPct: total > 0 ? (eightToFourteenDays / total) * 100 : 0,
      fifteenToTwentyOneDaysPct: total > 0 ? (fifteenToTwentyOneDays / total) * 100 : 0,
      twentyTwoToTwentyEightDaysPct: total > 0 ? (twentyTwoToTwentyEightDays / total) * 100 : 0,
      twentyEightPlusDaysPct: total > 0 ? (moreThan28Days / total) * 100 : 0,
      withinWeekPct: total > 0 ? ((sameDay + oneDay + twoToSevenDays) / total) * 100 : 0,
    };

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = waitData;
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;

    data[odsCode] = waitData;
  }

  return { data, national };
}

function parseTable3a(rawData) {
  const data = {};
  let national = null;
  let categories = [];

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(25, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell).includes('GP_CODE') || String(cell).includes('GP_CODE'))) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { data: {}, national: null, categories: [] };

  const headerRow = rawData[headerRowIndex] || [];
  const baseHeaders = new Set([
    'Month',
    'Appointment Month Start Date',
    'GP_CODE',
    'GP_NAME',
    'SUPPLIER',
    'PCN_CODE',
    'PCN_NAME',
    'SUB_ICB_LOCATION_CODE',
    'SUB_ICB_LOCATION_NAME',
    'SUB_ICB_CODE',
    'SUB_ICB_NAME',
  ]);

  categories = headerRow
    .map((cell, idx) => ({ label: String(cell || '').trim(), idx }))
    .filter(item => item.label && !baseHeaders.has(item.label))
    .map(item => item);

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();
    const gpName = String(row[2] || '').trim();

    const categoryCounts = {};
    categories.forEach(({ label, idx }) => {
      categoryCounts[label] = Number(row[idx]) || 0;
    });

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = categoryCounts;
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;
    if (gpName.toLowerCase() === 'unmapped') continue;

    data[odsCode] = categoryCounts;
  }

  return { data, national, categories: categories.map(item => item.label) };
}

function parseTable4(rawData) {
  const data = {};
  let national = null;

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(20, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell).includes('Face-to-Face') || String(cell).includes('Telephone'))) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { data: {}, national: null };

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();

    // Column indices: 8=Face-to-Face, 9=Home_Visit, 10=Telephone, 11=Video, 12=Unknown
    const faceToFace = Number(row[8]) || 0;
    const homeVisit = Number(row[9]) || 0;
    const telephone = Number(row[10]) || 0;
    const video = Number(row[11]) || 0;
    const unknown = Number(row[12]) || 0;
    const total = faceToFace + homeVisit + telephone + video + unknown;

    const modesData = {
      faceToFace,
      homeVisit,
      telephone,
      video,
      unknown,
      total,
      faceToFacePct: total > 0 ? (faceToFace / total) * 100 : 0,
      homeVisitPct: total > 0 ? (homeVisit / total) * 100 : 0,
      telephonePct: total > 0 ? (telephone / total) * 100 : 0,
      videoPct: total > 0 ? (video / total) * 100 : 0,
    };

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = modesData;
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;

    data[odsCode] = modesData;
  }

  return { data, national };
}

function parseTable5(rawData) {
  const data = {};
  let national = null;

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(20, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell).includes('GP_CODE'))) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { data: {}, national: null };

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();

    // Column indices: 8=GP, 9=Other_Practice_staff, 10=Unknown
    const gpAppointments = Number(row[8]) || 0;
    const otherStaffAppointments = Number(row[9]) || 0;
    const unknownStaff = Number(row[10]) || 0;
    const total = gpAppointments + otherStaffAppointments + unknownStaff;

    const staffData = {
      gpAppointments,
      otherStaffAppointments,
      unknownStaff,
      total,
      gpPct: total > 0 ? (gpAppointments / total) * 100 : 0,
      otherStaffPct: total > 0 ? (otherStaffAppointments / total) * 100 : 0,
      gpToOtherRatio: otherStaffAppointments > 0 ? gpAppointments / otherStaffAppointments : null,
    };

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = staffData;
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;

    data[odsCode] = staffData;
  }

  return { data, national };
}

function parseTable6(rawData) {
  const data = {};
  let national = null;

  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(20, rawData.length); i++) {
    const row = rawData[i];
    if (row && row.some(cell => String(cell) === 'Attended' || String(cell) === 'DNA')) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) return { data: {}, national: null };

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();

    // Column indices: 8=Attended, 9=DNA, 10=Unknown
    const attended = Number(row[8]) || 0;
    const dna = Number(row[9]) || 0;
    const unknownStatus = Number(row[10]) || 0;
    const total = attended + dna + unknownStatus;

    const statusData = {
      attended,
      dna,
      unknownStatus,
      total,
      attendedPct: total > 0 ? (attended / total) * 100 : 0,
      dnaPct: total > 0 ? (dna / total) * 100 : 0,
    };

    if (String(row[0]).toLowerCase().includes('total') || String(row[0]).toLowerCase().includes('england')) {
      national = statusData;
      continue;
    }

    if (!odsCode || odsCode.toLowerCase() === 'unmapped') continue;

    data[odsCode] = statusData;
  }

  return { data, national };
}

// ============================================
// TELEPHONY DATA
// ============================================

export function parseTelephonyWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  requireSheet(workbook, 'Table 3', 'cloud based telephony');

  const table3Raw = sheetRows(workbook, 'Table 3');
  const dataMonth = requireMonth(
    table3Raw.map((row) => monthIn(row?.[0])).find(Boolean),
    'cloud based telephony',
  );

  const practices = [];
  let nationalData = null;

  for (let i = 12; i < table3Raw.length; i++) {
    const row = table3Raw[i];
    if (!row || row.length === 0) continue;

    const odsCode = row[1];
    const gpName = row[2];

    if (isNationalTelephonySummaryRow(row, odsCode, gpName)) {
      nationalData = {
        inboundCalls: Number(row[11]) || 0,
        answered: Number(row[13]) || 0,
        answeredPct: Number(row[14]) || 0,
        endedDuringIVR: Number(row[15]) || 0,
        endedDuringIVRPct: Number(row[16]) || 0,
        callbackRequested: Number(row[17]) || 0,
        callbackRequestedPct: Number(row[18]) || 0,
        missed: Number(row[20]) || 0,
        missedPct: Number(row[21]) || 0,
        callbackMade: Number(row[23]) || 0,
        callbackMadePct: Number(row[24]) || 0,
      };
      continue;
    }

    if (!isValidPracticeOdsCode(odsCode)) continue;
    if (String(gpName).toLowerCase() === 'unmapped') continue;

    practices.push({
      odsCode: String(odsCode || '').trim(),
      gpName: String(gpName || '').trim(),
      pcnCode: String(row[3] || '').trim(),
      pcnName: String(row[4] || '').trim(),
      subICBCode: String(row[5] || '').trim(),
      subICBName: String(row[6] || '').trim(),
      icbCode: String(row[7] || '').trim(),
      icbName: String(row[8] || '').trim(),
      regionCode: String(row[9] || '').trim(),
      regionName: String(row[10] || '').trim(),
      inboundCalls: Number(row[11]) || 0,
      answered: Number(row[13]) || 0,
      answeredPct: Number(row[14]) || 0,
      endedDuringIVR: Number(row[15]) || 0,
      endedDuringIVRPct: Number(row[16]) || 0,
      callbackRequested: Number(row[17]) || 0,
      callbackRequestedPct: Number(row[18]) || 0,
      missed: Number(row[20]) || 0,
      missedPct: Number(row[21]) || 0,
      callbackMade: Number(row[23]) || 0,
      callbackMadePct: Number(row[24]) || 0,
    });
  }

  // Parse Table 4 for wait times. From the June 2026 release NHS England split it
  // into Table 4a (the same answered-call wait/duration layout) and Table 4b (time
  // of day). A missing sheet must fail rather than publish every practice without
  // wait times, which is what happened to June and July 2026 before this check.
  const table4Sheet = workbook.Sheets['Table 4'] || workbook.Sheets['Table 4a'];
  if (!table4Sheet) throw new Error('Answered-call wait time sheet (Table 4 or Table 4a) is missing');
  const table4Raw = XLSX.utils.sheet_to_json(table4Sheet, { header: 1 });
  const table4Data = {};

  for (let i = 5; i < table4Raw.length; i++) {
    const row = table4Raw[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();
    const gpName = String(row[2] || '').trim();

    if (isNationalTelephonySummaryRow(row, odsCode, gpName)) continue;
    if (!odsCode && !gpName) continue;
    if (gpName.toLowerCase() === 'unmapped') continue;

    table4Data[odsCode] = {
      lessThan1Min: Number(row[15]) || 0,
      lessThan1MinPct: Number(row[16]) || 0,
      oneToTwoMin: Number(row[17]) || 0,
      oneToTwoMinPct: Number(row[18]) || 0,
      twoToThreeMin: Number(row[19]) || 0,
      twoToThreeMinPct: Number(row[20]) || 0,
      threeToFourMin: Number(row[21]) || 0,
      threeToFourMinPct: Number(row[22]) || 0,
      durationLessThan1Min: Number(row[24]) || 0,
      durationLessThan1MinPct: Number(row[25]) || 0,
      durationOneToTwoMin: Number(row[26]) || 0,
      durationOneToTwoMinPct: Number(row[27]) || 0,
      durationTwoToFiveMin: Number(row[28]) || 0,
      durationTwoToFiveMinPct: Number(row[29]) || 0,
      durationFivePlusMin: Number(row[30]) || 0,
      durationFivePlusMinPct: Number(row[31]) || 0,
    };
  }

  // Parse Table 5 for missed call wait times
  const table5Raw = sheetRows(workbook, 'Table 5');
  const table5Data = {};

  for (let i = 5; i < table5Raw.length; i++) {
    const row = table5Raw[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();
    const gpName = String(row[2] || '').trim();

    if (isNationalTelephonySummaryRow(row, odsCode, gpName)) continue;
    if (!odsCode && !gpName) continue;
    if (gpName.toLowerCase() === 'unmapped') continue;

    // Missed call wait time columns (columns 15-22 for wait times before giving up)
    table5Data[odsCode] = {
      lessThan1Min: Number(row[15]) || 0,
      lessThan1MinPct: Number(row[16]) || 0,
      oneToTwoMin: Number(row[17]) || 0,
      oneToTwoMinPct: Number(row[18]) || 0,
      twoToThreeMin: Number(row[19]) || 0,
      twoToThreeMinPct: Number(row[20]) || 0,
      threeToFourMin: Number(row[21]) || 0,
      threeToFourMinPct: Number(row[22]) || 0,
    };
  }

  // Parse Table 4b: calls answered within two minutes by time of day. Published
  // from the June 2026 release; earlier months omit the keys so their output is
  // unchanged.
  const table4bSheet = workbook.Sheets['Table 4b'];
  const timeOfDay = table4bSheet
    ? parseTimeOfDayTable(
      XLSX.utils.sheet_to_json(table4bSheet, { header: 1 }),
      { isPracticeCode: isValidPracticeOdsCode },
    )
    : null;

  // Merge wait time data - use waitTimeData and missedWaitData to match component expectations
  const enrichedPractices = requirePractices(practices, 'cloud based telephony').map(p => ({
    ...p,
    waitTimeData: table4Data[p.odsCode] || null,
    missedWaitData: table5Data[p.odsCode] || null,
    ...(timeOfDay ? { timeOfDayData: timeOfDay.byOds[p.odsCode] || null } : {}),
  }));

  const national = timeOfDay && nationalData
    ? { ...nationalData, timeOfDay: timeOfDay.national }
    : nationalData;

  return { dataMonth, practices: enrichedPractices, national };
}

function isNationalTelephonySummaryRow(row, odsCode, gpName) {
  const rowLabel = String(row?.[0] || '').trim().toLowerCase();
  const odsLabel = String(odsCode || '').trim().toLowerCase();
  const nameLabel = String(gpName || '').trim();

  return rowLabel === 'total' && (!odsLabel || odsLabel === 'national') && !nameLabel;
}

export function parseOnlineConsultationsWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  requireSheet(workbook, 'Table 2', 'online consultations');

  const table2Raw = sheetRows(workbook, 'Table 2');
  const dataMonth = requireMonth(monthIn(table2Raw[9]?.[0]), 'online consultations');

  const headerRow = table2Raw[11] || [];
  const hasParticipationColumn = headerRow.length > 18 && String(headerRow[18] || '').toLowerCase().includes('participation');

  const practices = [];
  const nationalTotals = { totalSubmissions: 0, clinicalSubmissions: 0, adminSubmissions: 0, otherSubmissions: 0, totalPatients: 0, participatingPractices: 0 };

  for (let i = 12; i < table2Raw.length; i++) {
    const row = table2Raw[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] || '').trim();
    const gpName = String(row[2] || '').trim();

    if (!odsCode || !gpName || gpName.toLowerCase() === 'unmapped') continue;

    const submissions = Number(row[12]) || 0;
    const clinicalSubmissions = Number(row[13]) || 0;
    const adminSubmissions = Number(row[14]) || 0;
    const otherSubmissions = Number(row[15]) || 0;
    const listSize = Number(row[16]) || 0;
    const ratePer1000 = Number(row[17]) || 0;
    const rawParticipation = row[18];
    const participation = hasParticipationColumn
      ? (String(rawParticipation).trim() === '*' ? 1 : (Number(rawParticipation) || 0))
      : (submissions > 0 ? 1 : 0);

    const practiceData = {
      odsCode,
      gpName,
      pcnCode: String(row[3] || '').trim(),
      pcnName: String(row[4] || '').trim(),
      subICBCode: String(row[5] || '').trim(),
      subICBName: String(row[6] || '').trim(),
      icbCode: String(row[7] || '').trim(),
      icbName: String(row[8] || '').trim(),
      regionCode: String(row[9] || '').trim(),
      regionName: String(row[10] || '').trim(),
      suppliers: String(row[11] || '').split(',').map(s => s.trim()).filter(s => s),
      submissions,
      clinicalSubmissions,
      adminSubmissions,
      otherSubmissions,
      listSize,
      ratePer1000,
      participation,
      clinicalPct: submissions > 0 ? clinicalSubmissions / submissions : 0,
      adminPct: submissions > 0 ? adminSubmissions / submissions : 0,
      otherPct: submissions > 0 ? otherSubmissions / submissions : 0,
      // Per 1000 rates for each type
      clinicalPer1000: listSize > 0 ? (clinicalSubmissions / listSize) * 1000 : 0,
      adminPer1000: listSize > 0 ? (adminSubmissions / listSize) * 1000 : 0,
      otherPer1000: listSize > 0 ? (otherSubmissions / listSize) * 1000 : 0,
    };

    if (DATA_CORRECTIONS[odsCode]) Object.assign(practiceData, DATA_CORRECTIONS[odsCode]);

    practices.push(practiceData);

    if (participation === 1) {
      nationalTotals.totalSubmissions += submissions;
      nationalTotals.clinicalSubmissions += clinicalSubmissions;
      nationalTotals.adminSubmissions += adminSubmissions;
      nationalTotals.otherSubmissions += otherSubmissions;
      nationalTotals.totalPatients += listSize;
      nationalTotals.participatingPractices++;
    }
  }

  const national = {
    ...nationalTotals,
    avgSubmissionsPerPractice: nationalTotals.participatingPractices > 0 ? nationalTotals.totalSubmissions / nationalTotals.participatingPractices : 0,
    avgRatePer1000: nationalTotals.totalPatients > 0 ? (nationalTotals.totalSubmissions / nationalTotals.totalPatients) * 1000 : 0,
    clinicalPct: nationalTotals.totalSubmissions > 0 ? nationalTotals.clinicalSubmissions / nationalTotals.totalSubmissions : 0,
    adminPct: nationalTotals.totalSubmissions > 0 ? nationalTotals.adminSubmissions / nationalTotals.totalSubmissions : 0,
    otherPct: nationalTotals.totalSubmissions > 0 ? nationalTotals.otherSubmissions / nationalTotals.totalSubmissions : 0,
  };

  return { dataMonth, practices: requirePractices(practices, 'online consultations'), national };
}

/**
 * Patients Registered at a GP Practice: one row for each practice, all ages and
 * all sexes together.
 */
export function parsePopulationCsv(csvText) {
  const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0) {
    const [firstError] = parsed.errors;
    throw new Error(
      `The patient list-size file could not be read at row ${firstError.row ?? 'unknown'}: ${firstError.message}`,
    );
  }

  const practices = [];
  const seen = new Set();
  for (const row of parsed.data) {
    if (
      String(row.SEX || '').trim().toUpperCase() !== 'ALL'
      || String(row.AGE || '').trim().toUpperCase() !== 'ALL'
    ) {
      continue;
    }

    const odsCode = String(row.CODE || '').trim();
    const rawPatients = String(row.NUMBER_OF_PATIENTS ?? '').trim();
    const patients = Number(rawPatients);
    if (!odsCode) continue;
    if (!rawPatients || !Number.isFinite(patients) || patients < 0) {
      throw new Error(`The patient list-size file has an invalid figure for ${odsCode}.`);
    }
    if (seen.has(odsCode)) {
      throw new Error(`The patient list-size file lists ${odsCode} twice.`);
    }
    seen.add(odsCode);
    practices.push({ odsCode, postcode: String(row.POSTCODE || '').trim(), patients });
  }

  return {
    dataMonth: monthFromExtractDate(parsed.data[0]?.EXTRACT_DATE),
    practices: requirePractices(practices, 'patient list-size'),
  };
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** The list-size file gives the day its figures were taken: 2026-10-01 or 01OCT2026. */
export function monthFromExtractDate(value) {
  const text = String(value ?? '').trim();
  const numeric = /^(\d{4})-(\d{2})-\d{2}$/.exec(text);
  if (numeric) {
    const name = MONTH_NAMES[Number(numeric[2]) - 1];
    return name ? `${name} ${numeric[1]}` : null;
  }
  const named = /^\d{1,2}[\s/-]?([A-Z]{3})[A-Z]*[\s/-]?(\d{4})$/i.exec(text);
  const name = named && MONTH_NAMES.find((month) => month.slice(0, 3).toLowerCase() === named[1].toLowerCase());
  return name ? `${name} ${named[2]}` : null;
}

/** General Practice Workforce, practice level. The file itself has no month in it. */
export function parseWorkforceCsv(csvText, dataMonth) {
  const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0) {
    throw new Error(`The workforce file could not be read: ${parsed.errors[0].message}`);
  }
  const data = buildWorkforceDataset(parsed.data, requireMonth(dataMonth, 'workforce'));
  requirePractices(data.practices, 'workforce');
  return data;
}

/** The spreadsheet that explains each workforce column. */
export function parseWorkforceDefinitionsWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return parseWorkforceDefinitionsRows(XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }));
}
