// Small made-up months in exactly the shape the file readers produce.

import {
  summariseBookingWait,
  summariseModes,
  summariseStaff,
  summariseStatus,
  summariseUrgencyWait,
} from '../../src/data/appointmentTrendSchema.js';
import { CATEGORY_COLUMNS } from '../../api/_lib/national/records.js';
import { TIME_OF_DAY_FIELDS } from '../../src/utils/telephonyTimeOfDay.js';
import { buildWorkforceDataset } from '../../src/utils/workforceParser.js';
import { ROLE_MAPPINGS } from '../../src/utils/workforceSchema.js';

export const SAMPLE_CODES = Object.freeze(['A00001', 'B00002', 'C00003']);

/** The same three practices and more like them, up to `count`. */
export const sampleCodes = (count) => [
  ...SAMPLE_CODES,
  ...Array.from({ length: count - 3 }, (_, index) => `D${String(index + 4).padStart(5, '0')}`),
];

// Ten practices to a network. The third practice belongs to none.
const networkOf = (odsCode) => `U0000${Math.ceil(Number(odsCode.slice(1)) / 10)}`;
const names = (odsCode) => ({
  gpName: `${odsCode} SURGERY`,
  pcnCode: odsCode === 'C00003' ? 'UNMAPPED' : networkOf(odsCode),
  pcnName: odsCode === 'C00003' ? 'UNMAPPED' : 'EXAMPLE PCN',
});
const geography = {
  subICBCode: '00A',
  subICBName: 'Example Sub-ICB',
  icbCode: 'QAA',
  icbName: 'Example ICB',
  regionCode: 'Y00',
  regionName: 'Example Region',
};

const waits = (scale) => ({
  sameDay: 41 * scale, oneDay: 7 * scale, twoToSevenDays: 19 * scale, eightToFourteenDays: 11 * scale,
  fifteenToTwentyOneDays: 5 * scale, twentyTwoToTwentyEightDays: 3 * scale, moreThan28Days: 2 * scale, unknown: scale,
});
const urgency = (scale) => summariseUrgencyWait({
  ...waits(scale), publishedSameDayPct: 46.067415730337075, publishedWithin7Pct: 75.28089887640449, publishedWithin14Pct: null,
});

export function appointmentsMonth(label, { codes = SAMPLE_CODES, urgent = true, scale = 1 } = {}) {
  const categories = Object.keys(CATEGORY_COLUMNS);
  return {
    dataMonth: label,
    practices: codes.map((odsCode, index) => {
      const size = scale * (index + 1);
      const listSize = 7001 + index;
      return {
        odsCode,
        gpName: names(odsCode).gpName,
        supplier: 'TPP',
        pcnCode: names(odsCode).pcnCode,
        pcnName: names(odsCode).pcnName,
        subICBCode: geography.subICBCode,
        subICBName: geography.subICBName,
        totalAppointments: 89 * size,
        listSize,
        appointmentsPer1000: ((89 * size) / listSize) * 1000,
        categoryBreakdown: Object.fromEntries(categories.map((name, position) => [name, position * size])),
        bookingWait: summariseBookingWait(waits(size)),
        ...(urgent ? { urgentBookingWait: urgency(size), nonUrgentBookingWait: index === 2 ? null : urgency(size * 2) } : {}),
        appointmentModes: summariseModes({ faceToFace: 50 * size, homeVisit: 2, telephone: 31 * size, video: 0, unknown: 3 }),
        staffBreakdown: summariseStaff({ gpAppointments: 43 * size, otherStaffAppointments: index === 1 ? 0 : 29, unknownStaff: 1 }),
        appointmentStatus: summariseStatus({ attended: 80 * size, dna: 4 * size, unknownStatus: 5 }),
      };
    }),
    national: {
      totalAppointments: 1000,
      listSize: 20000,
      appointmentsPer1000: 50,
      categoryBreakdown: Object.fromEntries(categories.map((name) => [name, 1])),
      categoryHeaders: categories,
      bookingWait: summariseBookingWait(waits(10)),
      ...(urgent ? { urgentBookingWait: urgency(10), nonUrgentBookingWait: urgency(20) } : {}),
      appointmentModes: null,
      staffBreakdown: null,
      appointmentStatus: null,
    },
  };
}

const withShare = (fields, total) => Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => [
  [key, value], [`${key}Pct`, Number((value / total).toFixed(4))],
]));

export function telephonyMonth(label, { codes = SAMPLE_CODES, timeOfDay = true, scale = 1 } = {}) {
  return {
    dataMonth: label,
    practices: codes.map((odsCode, index) => {
      const calls = 1000 * scale * (index + 1);
      const part = (share) => Math.round(calls * share);
      return {
        odsCode,
        ...names(odsCode),
        ...geography,
        ...withShare({
          inboundCalls: calls, answered: part(0.7), endedDuringIVR: part(0.1), callbackRequested: part(0.05), missed: part(0.15), callbackMade: part(0.04),
        }, calls),
        waitTimeData: withShare({
          lessThan1Min: 300, oneToTwoMin: 200, twoToThreeMin: 100, threeToFourMin: 100,
          durationLessThan1Min: 150, durationOneToTwoMin: 250, durationTwoToFiveMin: 200, durationFivePlusMin: 100,
        }, 700),
        missedWaitData: index === 1 ? null : withShare({
          lessThan1Min: 60, oneToTwoMin: 40, twoToThreeMin: 30, threeToFourMin: 20,
        }, 150),
        ...(timeOfDay ? {
          timeOfDayData: index === 2 ? null : Object.fromEntries(
            TIME_OF_DAY_FIELDS.map((field, position) => [field, field.endsWith('Pct') ? 0.5312 : 100 + position]),
          ),
        } : {}),
      };
    }).map((practice) => {
      // Every other count is a share of these calls.
      delete practice.inboundCallsPct;
      return practice;
    }),
    national: {
      inboundCalls: 6000, answered: 4200, answeredPct: 0.7, endedDuringIVR: 600, endedDuringIVRPct: 0.1,
      callbackRequested: 300, callbackRequestedPct: 0.05, missed: 900, missedPct: 0.15, callbackMade: 240, callbackMadePct: 0.04,
    },
  };
}

export function onlineConsultationsMonth(label, { codes = SAMPLE_CODES, scale = 1 } = {}) {
  return {
    dataMonth: label,
    practices: codes.map((odsCode, index) => {
      const submissions = index === 2 ? 0 : 310 * scale * (index + 1);
      const listSize = 7001 + index;
      const clinical = Math.round(submissions * 0.7);
      const admin = Math.round(submissions * 0.2);
      const other = Math.round(submissions * 0.1);
      const share = (value) => (submissions > 0 ? value / submissions : 0);
      const rate = (value) => (value / listSize) * 1000;
      return {
        odsCode,
        ...names(odsCode),
        ...geography,
        suppliers: index === 1 ? ['ACCURX', 'TPP, "SystmOne"'] : ['ACCURX'],
        submissions,
        clinicalSubmissions: clinical,
        adminSubmissions: admin,
        otherSubmissions: other,
        listSize,
        ratePer1000: rate(submissions),
        participation: index === 2 ? 0 : 1,
        clinicalPct: share(clinical),
        adminPct: share(admin),
        otherPct: share(other),
        clinicalPer1000: rate(clinical),
        adminPer1000: rate(admin),
        otherPer1000: rate(other),
      };
    }),
    national: {
      totalSubmissions: 930, clinicalSubmissions: 651, adminSubmissions: 186, otherSubmissions: 93, totalPatients: 14003,
      participatingPractices: 2, avgSubmissionsPerPractice: 465, avgRatePer1000: 66.41, clinicalPct: 0.7, adminPct: 0.2, otherPct: 0.1,
    },
  };
}

export function workforceMonth(label, { codes = SAMPLE_CODES } = {}) {
  const rows = codes.map((odsCode, index) => ({
    PRAC_CODE: odsCode,
    PRAC_NAME: names(odsCode).gpName,
    PCN_CODE: networkOf(odsCode),
    PCN_NAME: 'EXAMPLE PCN',
    ICB_CODE: index === 2 ? '' : 'QAA',
    ICB_NAME: index === 2 ? '' : 'Example ICB',
    TOTAL_PATIENTS: String(7001 + index),
    // The third practice sent nothing for most roles.
    ...Object.fromEntries(ROLE_MAPPINGS.slice(0, index === 2 ? 3 : undefined).flatMap((mapping, position) => [
      [mapping.wteFields[0], String(1.0666666 + position / 7)],
      ...(mapping.headcountFields[0] && position !== 4 ? [[mapping.headcountFields[0], String(position + 1)]] : []),
    ])),
  }));
  return buildWorkforceDataset(rows, label);
}

export const populationPractices = ({ codes = SAMPLE_CODES } = {}) => codes.map((odsCode, index) => ({
  odsCode, postcode: `AA${index + 1} 1AA`, patients: 7001 + index,
}));

export const sampleSource = (fileName) => ({ fileName, url: null, sha256: 'f'.repeat(64), bytes: 1234 });
