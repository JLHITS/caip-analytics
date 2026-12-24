/**
 * Pre-process XLSX files to JSON for faster runtime loading
 * Run with: node scripts/preprocess-data.js
 *
 * This script converts the large XLSX files to optimized JSON,
 * reducing load time by 10-20x in the browser.
 */

import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import process from 'node:process';
import {
  inferMonthFromFilename,
  buildWorkforceDataset,
  parseWorkforceDefinitionsRows,
  summarizeRoleMapping,
} from '../src/utils/workforceParser.js';
import { parseUrgencyWaitTable } from '../src/utils/gpadUrgencyTables.js';
import { parseTimeOfDayTable } from '../src/utils/telephonyTimeOfDay.js';
import {
  abortAppointmentTrendBuild,
  createAppointmentTrendBuild,
  finalizeAppointmentTrendBuild,
  stageAppointmentTrendMonth,
  verifyAppointmentTrendArtifacts,
} from './lib/appointmentTrendArtifacts.js';
import {
  abortSupplementalArtifactBuild,
  createOnlineConsultationsArtifactBuild,
  createTelephonyArtifactBuild,
  createWorkforceArtifactBuild,
  finalizeOnlineConsultationsArtifactBuild,
  finalizeTelephonyArtifactBuild,
  finalizeWorkforceArtifactBuild,
  stageOnlineConsultationsMonth,
  stageTelephonyMonth,
  stageWorkforceMonth,
  verifySupplementalDatasetArtifacts,
} from './lib/supplementalArtifacts.js';
import {
  PREPROCESS_DATASETS,
  parsePreprocessOptions,
  preprocessUsage,
} from './lib/preprocessOptions.js';
import { writeBuildInputFingerprint } from './lib/buildInputFingerprint.js';
import { populationMonthFromFilename } from './lib/populationFiles.js';
import { publishQofArtifacts, verifyQofArtifacts } from './lib/qofArtifacts.js';
import { isValidPracticeOdsCode } from '../src/utils/odsCodes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = join(__dirname, '..');
const ASSETS_DIR = join(ROOT_DIR, 'src', 'assets');
const OUTPUT_DIR = join(ROOT_DIR, 'public', 'data');

let preprocessOptions;
try {
  preprocessOptions = parsePreprocessOptions(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  console.error(preprocessUsage());
  process.exit(1);
}

if (preprocessOptions.help) {
  console.log(preprocessUsage());
  process.exit(0);
}

// Ensure output directory exists
if (!existsSync(OUTPUT_DIR)) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
}

console.log(`Starting preprocessing for: ${preprocessOptions.datasets.join(', ')}\n`);

// Every source file that failed to parse. A single failure must fail the build:
// the index files are rebuilt from scratch each run, so silently skipping a file
// publishes an index with that month missing. The app then defaults to a month it
// cannot load and practice search returns nothing, with no error shown to the user.
// This is exactly what happened to the June 2026 appointments file on 31 July 2026.
const failures = [];

function recordFailure(dataset, file, err) {
  failures.push({ dataset, file, message: err?.message || String(err) });
  console.error(`  ✗ ${dataset}: failed to parse ${file}: ${err?.message || err}`);
}

// Sheets the appointment parser actually reads. Restricting the parse keeps peak
// heap and build time down - the workbook also carries Title/Data Quality/2b/2c/3b/3c
// sheets we never touch, which is roughly a third of all rows.
const APPOINTMENT_SHEETS = [
  'Table 1', 'Table 2a', 'Table 2d', 'Table 2e', 'Table 3a', 'Table 4', 'Table 5', 'Table 6',
];

// ============================================
// APPOINTMENTS DATA
// ============================================

function parseAppointmentsFile(filePath) {
  const buffer = readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: 'buffer', sheets: APPOINTMENT_SHEETS });

  // Extract month from Table 1 title
  const table1Sheet = workbook.Sheets['Table 1'];
  const table1Raw = XLSX.utils.sheet_to_json(table1Sheet, { header: 1 });

  let dataMonth = 'Unknown';
  for (let i = 0; i < Math.min(15, table1Raw.length); i++) {
    const row = table1Raw[i];
    if (row && row[0]) {
      const titleText = String(row[0]);
      const monthMatch = titleText.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/);
      if (monthMatch) {
        dataMonth = `${monthMatch[1]} ${monthMatch[2]}`;
        break;
      }
    }
  }

  // Parse Table 1: Summary data
  const { practices: table1Practices, national: table1National } = parseTable1(table1Raw);

  // Parse Table 2a: Booking wait times
  const table2aSheet = workbook.Sheets['Table 2a'];
  const table2aRaw = table2aSheet ? XLSX.utils.sheet_to_json(table2aSheet, { header: 1 }) : [];
  const { data: bookingWaitData, national: bookingWaitNational } = parseTable2a(table2aRaw);

  // Parse Table 2d / 2e: clinically urgent and non-clinically urgent booking waits.
  // Published from the June 2026 release onwards; earlier months return empty maps.
  const table2dSheet = workbook.Sheets['Table 2d'];
  const table2dRaw = table2dSheet ? XLSX.utils.sheet_to_json(table2dSheet, { header: 1 }) : [];
  const { data: urgentWaitData, national: urgentWaitNational } = parseUrgencyWaitTable(table2dRaw, 'urgent');

  const table2eSheet = workbook.Sheets['Table 2e'];
  const table2eRaw = table2eSheet ? XLSX.utils.sheet_to_json(table2eSheet, { header: 1 }) : [];
  const { data: nonUrgentWaitData, national: nonUrgentWaitNational } = parseUrgencyWaitTable(table2eRaw, 'nonUrgent');

  // Parse Table 3a: Appointment categories
  const table3aSheet = workbook.Sheets['Table 3a'];
  const table3aRaw = table3aSheet ? XLSX.utils.sheet_to_json(table3aSheet, { header: 1 }) : [];
  const { data: categoryData, national: categoryNational, categories: categoryHeaders } = parseTable3a(table3aRaw);

  // Parse Table 4: Appointment modes
  const table4Sheet = workbook.Sheets['Table 4'];
  const table4Raw = table4Sheet ? XLSX.utils.sheet_to_json(table4Sheet, { header: 1 }) : [];
  const { data: modesData, national: modesNational } = parseTable4(table4Raw);

  // Parse Table 5: Staff breakdown
  const table5Sheet = workbook.Sheets['Table 5'];
  const table5Raw = table5Sheet ? XLSX.utils.sheet_to_json(table5Sheet, { header: 1 }) : [];
  const { data: staffData, national: staffNational } = parseTable5(table5Raw);

  // Parse Table 6: Appointment status
  const table6Sheet = workbook.Sheets['Table 6'];
  const table6Raw = table6Sheet ? XLSX.utils.sheet_to_json(table6Sheet, { header: 1 }) : [];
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

  // Apply data corrections
  const DATA_CORRECTIONS = {
    'C82040': { icbCode: 'QT1', icbName: 'NHS NOTTINGHAM AND NOTTINGHAMSHIRE INTEGRATED CARE BOARD' }
  };

  const correctedPractices = practices.map(practice => {
    if (DATA_CORRECTIONS[practice.odsCode]) {
      return { ...practice, ...DATA_CORRECTIONS[practice.odsCode] };
    }
    return practice;
  });

  return {
    dataMonth,
    practices: correctedPractices,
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

function parseTelephonyFile(filePath) {
  const buffer = readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: 'buffer' });

  const table3Sheet = workbook.Sheets['Table 3'];
  const table3Raw = XLSX.utils.sheet_to_json(table3Sheet, { header: 1 });
  const monthPattern = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/;

  let dataMonth = 'October 2025';
  const titleRow = table3Raw.find((row) => monthPattern.test(String(row?.[0] || '')));
  if (titleRow) {
    const monthMatch = String(titleRow[0]).match(monthPattern);
    if (monthMatch) dataMonth = `${monthMatch[1]} ${monthMatch[2]}`;
  }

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
  const table5Sheet = workbook.Sheets['Table 5'];
  const table5Raw = table5Sheet ? XLSX.utils.sheet_to_json(table5Sheet, { header: 1 }) : [];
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
  const enrichedPractices = practices.map(p => ({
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

function parsePopulationFile(filePath, filename) {
  const csvText = readFileSync(filePath, 'utf-8');
  const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0) {
    const firstError = parsed.errors[0];
    throw new Error(
      `${filename} CSV parse failed on row ${firstError.row ?? 'unknown'}: ${firstError.message}`,
    );
  }

  const populationByOds = {};
  for (const row of parsed.data) {
    if (
      String(row.SEX || '').trim().toUpperCase() !== 'ALL'
      || String(row.AGE || '').trim().toUpperCase() !== 'ALL'
    ) {
      continue;
    }

    const odsCode = String(row.CODE || '').trim();
    const rawPopulation = String(row.NUMBER_OF_PATIENTS ?? '').trim();
    const population = Number(rawPopulation);
    if (!odsCode) continue;
    if (!rawPopulation || !Number.isFinite(population) || population < 0) {
      throw new Error(`${filename} has an invalid population for ${odsCode}`);
    }
    if (Object.prototype.hasOwnProperty.call(populationByOds, odsCode)) {
      throw new Error(`${filename} contains duplicate all-patient row for ${odsCode}`);
    }
    populationByOds[odsCode] = population;
  }

  if (Object.keys(populationByOds).length === 0) {
    throw new Error(`${filename} contains no SEX=ALL, AGE=ALL population rows`);
  }
  return populationByOds;
}

function loadTelephonyPopulationByMonth() {
  const populationDir = join(ASSETS_DIR, 'population');
  if (!existsSync(populationDir)) {
    throw new Error(`Population directory is missing: ${populationDir}`);
  }

  const files = readdirSync(populationDir)
    .filter((filename) => filename.toLowerCase().endsWith('.csv'));
  const populationByMonth = {};
  for (const filename of files) {
    const month = populationMonthFromFilename(filename);
    if (populationByMonth[month]) {
      throw new Error(`Multiple population files resolve to ${month}`);
    }
    populationByMonth[month] = parsePopulationFile(join(populationDir, filename), filename);
  }

  if (files.length === 0) throw new Error('No telephony population CSVs were found');
  return populationByMonth;
}

// ============================================
// ONLINE CONSULTATIONS DATA
// ============================================

function parseOCFile(filePath) {
  const buffer = readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: 'buffer' });

  const table2Sheet = workbook.Sheets['Table 2'];
  const table2Raw = XLSX.utils.sheet_to_json(table2Sheet, { header: 1 });

  let dataMonth = 'Unknown';
  const titleRow = table2Raw[9];
  if (titleRow && titleRow[0]) {
    const monthMatch = String(titleRow[0]).match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/);
    if (monthMatch) dataMonth = `${monthMatch[1]} ${monthMatch[2]}`;
  }

  const headerRow = table2Raw[11] || [];
  const hasParticipationColumn = headerRow.length > 18 && String(headerRow[18] || '').toLowerCase().includes('participation');

  const DATA_CORRECTIONS = {
    'C82040': { icbCode: 'QT1', icbName: 'NHS NOTTINGHAM AND NOTTINGHAMSHIRE INTEGRATED CARE BOARD' }
  };

  const practices = [];
  let nationalTotals = { totalSubmissions: 0, clinicalSubmissions: 0, adminSubmissions: 0, otherSubmissions: 0, totalPatients: 0, participatingPractices: 0 };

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

  return { dataMonth, practices, national };
}

// ============================================
// MAIN PROCESSING
// ============================================

const removeLegacyAppointmentSnapshots = (directory) => {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
      unlinkSync(join(directory, entry.name));
    }
  }
  if (readdirSync(directory).length === 0) rmdirSync(directory);
};

const generatedAt = new Date().toISOString();
const processedCounts = {};

if (preprocessOptions.includes('appointments')) {
  console.log('Processing Appointments data...');
  const apptDir = join(ASSETS_DIR, 'appt');
  const apptFiles = readdirSync(apptDir).filter(f => f.endsWith('.xlsx'));
  const apptOutputDir = join(OUTPUT_DIR, 'appointments');
  const appointmentsIndex = {
    months: [],
    files: {},
    metadata: { generatedAt },
  };
  let appointmentTrendBuild = null;

  try {
    appointmentTrendBuild = createAppointmentTrendBuild(OUTPUT_DIR);
    for (const file of apptFiles) {
      try {
        const filePath = join(apptDir, file);
        const data = parseAppointmentsFile(filePath);
        const snapshotSerialized = JSON.stringify(data);
        appointmentsIndex.months.push(data.dataMonth);

        const trendEntry = stageAppointmentTrendMonth(appointmentTrendBuild, {
          monthData: data,
          snapshotSerialized,
        });
        appointmentsIndex.files[data.dataMonth] = trendEntry.snapshot.url.replace(/^\/data\//, '');
        console.log(
          `  - ${data.dataMonth} - ${data.practices.length} practices, `
          + `${(trendEntry.trend.bytes / 1024 / 1024).toFixed(2)} MiB trend slice`,
        );
      } catch (err) {
        recordFailure('appointments', file, err);
      }
    }

    if (!failures.some((failure) => failure.dataset === 'appointments')) {
      const { index } = finalizeAppointmentTrendBuild(appointmentTrendBuild, {
        generatedAt,
        allowedRemovedMonths: preprocessOptions.allowedRemovedMonths.appointments,
      });
      writeFileSync(
        join(OUTPUT_DIR, 'appointments-index.json'),
        JSON.stringify(appointmentsIndex),
        'utf-8',
      );
      removeLegacyAppointmentSnapshots(apptOutputDir);
      console.log(
        `  Saved appointments index and v2 trend index (${appointmentsIndex.months.length} months, `
        + `${(index.totals.bytes / 1024 / 1024).toFixed(2)} MiB raw, `
        + `${(index.totals.gzipBytes / 1024 / 1024).toFixed(2)} MiB gzip)\n`,
      );

      if (preprocessOptions.verify) {
        const verification = verifyAppointmentTrendArtifacts(OUTPUT_DIR);
        if (verification.errors.length > 0) {
          throw new Error(`Published v2 verification failed: ${verification.errors.join('; ')}`);
        }
        console.log('  Verified published appointment v2 artifacts\n');
      }
    } else {
      abortAppointmentTrendBuild(appointmentTrendBuild);
    }
  } catch (err) {
    abortAppointmentTrendBuild(appointmentTrendBuild);
    recordFailure('appointments', 'v2 artifact publication', err);
  }
  processedCounts.appointments = appointmentsIndex.months.length;
}

// Process Telephony
if (preprocessOptions.includes('telephony')) {
  console.log('Processing Telephony data...');
  const telephonyDir = join(ASSETS_DIR, 'telephony');
  const telephonyFiles = existsSync(telephonyDir)
    ? readdirSync(telephonyDir).filter(f => f.endsWith('.xlsx'))
    : [];
  let telephonyBuild = null;

  try {
    const populationByMonth = loadTelephonyPopulationByMonth();
    telephonyBuild = createTelephonyArtifactBuild(OUTPUT_DIR);

    for (const file of telephonyFiles) {
      try {
        const filePath = join(telephonyDir, file);
        const data = parseTelephonyFile(filePath);
        const populationByOds = populationByMonth[data.dataMonth];
        if (!populationByOds) {
          throw new Error(`No matching population CSV was found for ${data.dataMonth}`);
        }
        const entry = stageTelephonyMonth(telephonyBuild, { monthData: data, populationByOds });
        console.log(
          `  - ${data.dataMonth} - ${data.practices.length} practices, `
          + `${(entry.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB snapshot, `
          + `${(entry.trend.bytes / 1024 / 1024).toFixed(2)} MiB trend slice`,
        );
      } catch (err) {
        recordFailure('telephony', file, err);
      }
    }

    if (!failures.some((failure) => failure.dataset === 'telephony')) {
      const { index } = finalizeTelephonyArtifactBuild(telephonyBuild, {
        generatedAt,
        allowedRemovedMonths: preprocessOptions.allowedRemovedMonths.telephony,
      });
      processedCounts.telephony = index.months.length;
      console.log(
        `  Saved telephony v2 index (${index.months.length} months, `
        + `${(index.totals.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB snapshots, `
        + `${(index.totals.trend.bytes / 1024 / 1024).toFixed(2)} MiB trends)\n`,
      );

      if (preprocessOptions.verify) {
        const verification = verifySupplementalDatasetArtifacts(OUTPUT_DIR, 'telephony');
        if (verification.errors.length > 0) {
          throw new Error(`Published v2 verification failed: ${verification.errors.join('; ')}`);
        }
        console.log('  Verified published telephony v2 artifacts\n');
      }
    } else {
      abortSupplementalArtifactBuild(telephonyBuild);
    }
  } catch (err) {
    abortSupplementalArtifactBuild(telephonyBuild);
    recordFailure('telephony', 'v2 artifact publication', err);
  }
  processedCounts.telephony ??= telephonyBuild?.entries.length || 0;
}

// Process Online Consultations
if (preprocessOptions.includes('online-consultations')) {
  console.log('Processing Online Consultations data...');
  const ocDir = join(ASSETS_DIR, 'oc');
  const ocFiles = existsSync(ocDir)
    ? readdirSync(ocDir).filter(f => f.endsWith('.xlsx'))
    : [];
  let onlineConsultationsBuild = null;

  try {
    onlineConsultationsBuild = createOnlineConsultationsArtifactBuild(OUTPUT_DIR);
    for (const file of ocFiles) {
      try {
        const filePath = join(ocDir, file);
        const data = parseOCFile(filePath);
        const entry = stageOnlineConsultationsMonth(onlineConsultationsBuild, { monthData: data });
        console.log(
          `  - ${data.dataMonth} - ${data.practices.length} practices, `
          + `${(entry.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB snapshot, `
          + `${(entry.trend.bytes / 1024 / 1024).toFixed(2)} MiB trend slice`,
        );
      } catch (err) {
        recordFailure('online-consultations', file, err);
      }
    }

    if (!failures.some((failure) => failure.dataset === 'online-consultations')) {
      const { index } = finalizeOnlineConsultationsArtifactBuild(
        onlineConsultationsBuild,
        {
          generatedAt,
          allowedRemovedMonths: preprocessOptions.allowedRemovedMonths['online-consultations'],
        },
      );
      processedCounts['online-consultations'] = index.months.length;
      console.log(
        `  Saved online-consultations v2 index (${index.months.length} months, `
        + `${(index.totals.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB snapshots, `
        + `${(index.totals.trend.bytes / 1024 / 1024).toFixed(2)} MiB trends)\n`,
      );

      if (preprocessOptions.verify) {
        const verification = verifySupplementalDatasetArtifacts(
          OUTPUT_DIR,
          'online-consultations',
        );
        if (verification.errors.length > 0) {
          throw new Error(`Published v2 verification failed: ${verification.errors.join('; ')}`);
        }
        console.log('  Verified published online-consultations v2 artifacts\n');
      }
    } else {
      abortSupplementalArtifactBuild(onlineConsultationsBuild);
    }
  } catch (err) {
    abortSupplementalArtifactBuild(onlineConsultationsBuild);
    recordFailure('online-consultations', 'v2 artifact publication', err);
  }
  processedCounts['online-consultations'] ??= onlineConsultationsBuild?.entries.length || 0;
}

// ============================================
// WORKFORCE DATA
// ============================================

function parseWorkforceDefinitionsFile(filePath) {
  const buffer = readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  return parseWorkforceDefinitionsRows(rows);
}

if (preprocessOptions.includes('workforce')) {
  console.log('Processing Workforce data...');
  const workforceDir = join(ASSETS_DIR, 'workforce');
  const workforceFiles = existsSync(workforceDir)
    ? readdirSync(workforceDir).filter(f => f.toLowerCase().endsWith('.csv'))
    : [];
  const workforceDefinitionFile = existsSync(workforceDir)
    ? readdirSync(workforceDir).find(f => f.toLowerCase().endsWith('.xlsx'))
    : null;

  if (workforceDefinitionFile) {
    try {
      const definitionsPath = join(workforceDir, workforceDefinitionFile);
      const definitions = parseWorkforceDefinitionsFile(definitionsPath);
      const definitionsOutput = {
        generatedAt,
        sourceFile: workforceDefinitionFile,
        mapping: summarizeRoleMapping(),
        ...definitions,
      };
      writeFileSync(
        join(OUTPUT_DIR, 'workforce-definitions.json'),
        JSON.stringify(definitionsOutput),
        'utf-8'
      );
      console.log('  ✓ workforce-definitions.json');
    } catch (err) {
      recordFailure('workforce', workforceDefinitionFile, err);
    }
  } else {
    recordFailure(
      'workforce',
      'workforce definitions XLSX',
      new Error('No workforce definitions XLSX was found'),
    );
  }

  let workforceBuild = null;
  try {
    workforceBuild = createWorkforceArtifactBuild(OUTPUT_DIR);
    for (const file of workforceFiles) {
      try {
        const filePath = join(workforceDir, file);
        const csvText = readFileSync(filePath, 'utf-8');
        const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
        if (parsed.errors.length > 0) {
          throw new Error(`CSV parse failed: ${parsed.errors[0].message}`);
        }
        const month = inferMonthFromFilename(file);
        if (!month) throw new Error(`Could not infer a data month from ${file}`);
        const data = buildWorkforceDataset(parsed.data, month);
        const entry = stageWorkforceMonth(workforceBuild, { monthData: data });
        console.log(
          `  - ${month} - ${data.practices.length} practices, `
          + `${(entry.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB client snapshot`,
        );
      } catch (err) {
        recordFailure('workforce', file, err);
      }
    }

    if (!failures.some((failure) => failure.dataset === 'workforce')) {
      const { index } = finalizeWorkforceArtifactBuild(workforceBuild, {
        generatedAt,
        allowedRemovedMonths: preprocessOptions.allowedRemovedMonths.workforce,
      });
      processedCounts.workforce = index.months.length;
      console.log(
        `  Saved workforce v2 index (${index.months.length} months, `
        + `${(index.totals.snapshot.bytes / 1024 / 1024).toFixed(2)} MiB snapshots)\n`,
      );

      if (preprocessOptions.verify) {
        const verification = verifySupplementalDatasetArtifacts(OUTPUT_DIR, 'workforce');
        if (verification.errors.length > 0) {
          throw new Error(`Published v2 verification failed: ${verification.errors.join('; ')}`);
        }
        console.log('  Verified published workforce v2 artifacts\n');
      }
    } else {
      abortSupplementalArtifactBuild(workforceBuild);
    }
  } catch (err) {
    abortSupplementalArtifactBuild(workforceBuild);
    recordFailure('workforce', 'v2 artifact publication', err);
  }
  processedCounts.workforce ??= workforceBuild?.entries.length || 0;
}

// ============================================
// QOF RESULTS
// ============================================

// Runs last: practice names and PCNs come from the online-consultations
// snapshot published above, so the tool never needs its own practice list.
if (preprocessOptions.includes('qof')) {
  console.log('Processing QOF results...');
  try {
    const { index } = publishQofArtifacts({
      outputDirectory: OUTPUT_DIR,
      assetsDirectory: ASSETS_DIR,
      generatedAt,
    });
    processedCounts.qof = index.years.length;
    console.log(
      `  Saved QOF v2 index (${index.years.map((year) => year.label).join(' and ')}, `
      + `${index.directory.records} open practices, ${Object.keys(index.shards).length} sub-ICB files)\n`,
    );
    if (preprocessOptions.verify) {
      const verification = verifyQofArtifacts(OUTPUT_DIR);
      if (verification.errors.length > 0) {
        throw new Error(`Published v2 verification failed: ${verification.errors.slice(0, 5).join('; ')}`);
      }
      console.log('  Verified published QOF v2 artifacts\n');
    }
  } catch (err) {
    recordFailure('qof', 'v2 artifact publication', err);
  }
}

// Summary
console.log('='.repeat(50));
console.log('Preprocessing complete!');
for (const dataset of preprocessOptions.datasets) {
  const period = dataset === 'qof' ? 'years' : 'months';
  console.log(`  ${dataset}: ${processedCounts[dataset] || 0} ${period}`);
}
console.log('='.repeat(50));

// Fail the build rather than publish an index with a month silently missing.
if (failures.length > 0) {
  console.error(`\n${'='.repeat(50)}`);
  console.error(`PREPROCESSING FAILED: ${failures.length} source file(s) could not be parsed.`);
  console.error('The generated index files would be missing these months, which breaks');
  console.error('practice lookup for any month the app defaults to. Fix the source files');
  console.error('or the parser before deploying.\n');
  failures.forEach(({ dataset, file, message }) => {
    console.error(`  [${dataset}] ${file}`);
    console.error(`      ${message}`);
  });
  console.error('='.repeat(50));
  process.exit(1);
}

const processedEveryDataset = (
  preprocessOptions.datasets.length === PREPROCESS_DATASETS.length
  && PREPROCESS_DATASETS.every((dataset) => preprocessOptions.includes(dataset))
);
if (processedEveryDataset && preprocessOptions.verify) {
  try {
    const manifest = JSON.parse(readFileSync(join(OUTPUT_DIR, 'v2', 'manifest.json'), 'utf8'));
    const manifestDatasets = Object.keys(manifest.datasets || {}).sort();
    const expectedDatasets = [...PREPROCESS_DATASETS].sort();
    if (JSON.stringify(manifestDatasets) !== JSON.stringify(expectedDatasets)) {
      throw new Error(
        `Root manifest dataset set is invalid: ${manifestDatasets.join(', ') || '(none)'}`,
      );
    }
    const fingerprint = writeBuildInputFingerprint(ROOT_DIR);
    console.log(`Recorded national-data input fingerprint ${fingerprint.sha256.slice(0, 12)}.`);
  } catch (error) {
    console.error(`Failed to record national-data input fingerprint: ${error.message}`);
    process.exit(1);
  }
} else if (!processedEveryDataset) {
  console.log('Partial preprocessing completed; the all-dataset input fingerprint was not updated.');
} else {
  console.log('All datasets were processed without --verify; the input fingerprint was not updated.');
}
