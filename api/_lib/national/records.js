// Turns one month of a national dataset into database rows, and back again.
//
// The dashboards were built around a JSON snapshot for each month. The database
// stores the same facts in typed columns. `toRows` and `toSnapshot` are exact
// opposites: a month read back from the database gives the same JSON, byte for
// byte, as the one that went in. tests/nationalRecords.test.js holds that line.

import { createHash } from 'node:crypto';
import {
  APPOINTMENT_TREND_LAYOUTS,
  isoMonthToLabel,
  summariseBookingWait,
  summariseModes,
  summariseStaff,
  summariseStatus,
  summariseUrgencyWait,
} from '../../../src/data/appointmentTrendSchema.js';
import {
  ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
  SUPPLEMENTAL_SCHEMA_VERSION,
  TELEPHONY_SNAPSHOT_SCHEMA_ID,
  WORKFORCE_SNAPSHOT_SCHEMA_ID,
} from '../../../src/data/supplementalDataSchema.js';
import { ROLE_MAPPINGS } from '../../../src/utils/workforceSchema.js';

const INTEGER = 'integer';
const DECIMAL = 'double precision';

/** Month ids are '2026-10' in files and URLs, and '2026-10-01' in the database. */
export const monthToDate = (month) => `${month}-01`;
export const dateToMonth = (date) => String(date).slice(0, 7);

// Practice details ---------------------------------------------------------------

const DETAIL_FIELDS = Object.freeze({
  name: 'gpName',
  supplier: 'supplier',
  pcn_code: 'pcnCode',
  pcn_name: 'pcnName',
  sub_icb_code: 'subICBCode',
  sub_icb_name: 'subICBName',
  icb_code: 'icbCode',
  icb_name: 'icbName',
  region_code: 'regionCode',
  region_name: 'regionName',
});

export const DETAIL_COLUMNS = Object.freeze(['ods_code', ...Object.keys(DETAIL_FIELDS)]);

export function detailsOf(practice) {
  const values = [practice.odsCode, ...Object.values(DETAIL_FIELDS).map((field) => practice[field] ?? null)];
  const hash = createHash('md5').update(JSON.stringify(values)).digest('hex');
  return {
    fingerprint: hash.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
    values,
  };
}

// Column lists ---------------------------------------------------------------------

/** One column: its name, its type, and where its value sits in the snapshot. */
const column = (name, type, read) => ({ name, type, read });

const block = (field, prefix, type, names) => Object.entries(names).map(([key, name]) => (
  column(`${prefix}${name}`, type, (practice) => practice[field]?.[key] ?? null)
));

const readBlock = (row, prefix, names) => {
  const entries = Object.entries(names).map(([key, name]) => [key, row[`${prefix}${name}`]]);
  return entries.every(([, value]) => value === null) ? null : Object.fromEntries(entries);
};

/** NHS England's category headings, cut to 32 characters as they publish them. */
export const CATEGORY_COLUMNS = Object.freeze({
  'General Consultation Acute': 'general_acute',
  'General Consultation Routine': 'general_routine',
  'Planned Clinics': 'planned_clinics',
  'Planned Clinical Procedure': 'planned_procedure',
  'Unplanned Clinical Activity': 'unplanned_activity',
  'Walk-in': 'walk_in',
  'Clinical Triage': 'clinical_triage',
  'Home Visit': 'home_visit',
  'Care Home Visit': 'care_home_visit',
  'Group Consultation and Group Edu': 'group_consultation',
  'Structured Medication Review': 'medication_review',
  'Patient contact during Care Home': 'care_home_contact',
  'Care Home Needs Assessment & Per': 'care_home_assessment',
  'Social Prescribing Service': 'social_prescribing',
  'Service provided by organisation': 'service_by_organisation',
  'Non-contractual chargeable work': 'non_contractual',
  'Care Related Encounter bu': 'care_related_encounter',
  'Inconsistent Mapping': 'inconsistent_mapping',
  Unmapped: 'unmapped',
});

const WAIT_COLUMNS = Object.freeze({
  sameDay: 'same_day',
  oneDay: '1_day',
  twoToSevenDays: '2_to_7_days',
  eightToFourteenDays: '8_to_14_days',
  fifteenToTwentyOneDays: '15_to_21_days',
  twentyTwoToTwentyEightDays: '22_to_28_days',
  moreThan28Days: 'over_28_days',
  unknown: 'unknown',
});
const URGENCY_COLUMNS = Object.freeze({
  publishedSameDayPct: 'published_same_day_pct',
  publishedWithin7Pct: 'published_within_7_days_pct',
  publishedWithin14Pct: 'published_within_14_days_pct',
});
const MODE_COLUMNS = Object.freeze({
  faceToFace: 'face_to_face', homeVisit: 'home_visit', telephone: 'telephone', video: 'video', unknown: 'unknown',
});
const STAFF_COLUMNS = Object.freeze({
  gpAppointments: 'gp', otherStaffAppointments: 'other', unknownStaff: 'unknown',
});
const STATUS_COLUMNS = Object.freeze({ attended: 'attended', dna: 'dna', unknownStatus: 'unknown' });

const urgencyColumns = (field, prefix) => [
  ...block(field, prefix, INTEGER, WAIT_COLUMNS),
  ...block(field, prefix, DECIMAL, URGENCY_COLUMNS),
];

const TELEPHONY_COLUMNS = Object.freeze({
  inboundCalls: ['inbound_calls', INTEGER],
  answered: ['answered', INTEGER],
  answeredPct: ['answered_share', DECIMAL],
  endedDuringIVR: ['ended_during_ivr', INTEGER],
  endedDuringIVRPct: ['ended_during_ivr_share', DECIMAL],
  callbackRequested: ['callback_requested', INTEGER],
  callbackRequestedPct: ['callback_requested_share', DECIMAL],
  missed: ['missed', INTEGER],
  missedPct: ['missed_share', DECIMAL],
  callbackMade: ['callback_made', INTEGER],
  callbackMadePct: ['callback_made_share', DECIMAL],
});

const withShares = (names) => Object.fromEntries(Object.entries(names).flatMap(([key, name]) => [
  [key, name],
  [`${key}Pct`, `${name}_share`],
]));
const ANSWER_WAIT_COLUMNS = Object.freeze(withShares({
  lessThan1Min: 'answer_wait_under_1_min',
  oneToTwoMin: 'answer_wait_1_to_2_min',
  twoToThreeMin: 'answer_wait_2_to_3_min',
  threeToFourMin: 'answer_wait_over_3_min',
  durationLessThan1Min: 'duration_under_1_min',
  durationOneToTwoMin: 'duration_1_to_2_min',
  durationTwoToFiveMin: 'duration_2_to_5_min',
  durationFivePlusMin: 'duration_over_5_min',
}));
const MISSED_WAIT_COLUMNS = Object.freeze(withShares({
  lessThan1Min: 'missed_wait_under_1_min',
  oneToTwoMin: 'missed_wait_1_to_2_min',
  twoToThreeMin: 'missed_wait_2_to_3_min',
  threeToFourMin: 'missed_wait_over_3_min',
}));
const TIME_OF_DAY_COLUMNS = Object.freeze({
  totalInbound: 'all_day_inbound',
  totalAnswered: 'all_day_answered',
  totalWithin2MinPct: 'all_day_within_2_min_share',
  coreInbound: 'core_hours_inbound',
  coreAnswered: 'core_hours_answered',
  coreWithin2MinPct: 'core_hours_within_2_min_share',
  peakInbound: 'morning_peak_inbound',
  peakAnswered: 'morning_peak_answered',
  peakWithin2MinPct: 'morning_peak_within_2_min_share',
});

const mixedBlock = (field, names) => Object.entries(names).map(([key, name]) => (
  column(name, name.endsWith('_share') ? DECIMAL : INTEGER, (practice) => practice[field]?.[key] ?? null)
));

const ROLE_GROUPS = Object.freeze(ROLE_MAPPINGS.map((mapping) => mapping.roleGroup));

const WORKFORCE_TOTAL_COLUMNS = Object.freeze({
  arrsOtherHeadcount: 'arrs_other_headcount',
  arrsOtherWte: 'arrs_other_wte',
  totalHeadcount: 'total_headcount',
  totalHeadcountARRS: 'total_arrs_headcount',
  totalHeadcountClinical: 'total_clinical_headcount',
  totalHeadcountGP: 'total_gp_headcount',
  totalHeadcountNonClinical: 'total_non_clinical_headcount',
  totalWte: 'total_wte',
  totalWteARRS: 'total_arrs_wte',
  totalWteARRSRoles: 'total_arrs_roles_wte',
  totalWteClinical: 'total_clinical_wte',
  totalWteGP: 'total_gp_wte',
  totalWteNonClinical: 'total_non_clinical_wte',
});

const roleRecord = (practice, roleGroup) => (
  practice.workforce.records.find((record) => record.roleGroup === roleGroup)
);

// The datasets -----------------------------------------------------------------------

const supplementalHeader = (schema, month) => {
  const label = isoMonthToLabel(month);
  return { schema, version: SUPPLEMENTAL_SCHEMA_VERSION, month, label, dataMonth: label };
};

const share = (part, whole) => (whole > 0 ? part / whole : 0);
const perThousand = (part, whole) => (whole > 0 ? (part / whole) * 1000 : 0);

const RECORDS = Object.freeze({
  appointments: {
    table: 'national.appointments',
    columns: [
      column('list_size', INTEGER, (practice) => practice.listSize),
      column('total_appointments', INTEGER, (practice) => practice.totalAppointments),
      column('appointments_per_1000', DECIMAL, (practice) => practice.appointmentsPer1000),
      ...block('categoryBreakdown', 'category_', INTEGER, CATEGORY_COLUMNS),
      ...block('bookingWait', 'wait_', INTEGER, WAIT_COLUMNS),
      ...block('appointmentModes', 'mode_', INTEGER, MODE_COLUMNS),
      ...block('staffBreakdown', 'staff_', INTEGER, STAFF_COLUMNS),
      ...block('appointmentStatus', 'status_', INTEGER, STATUS_COLUMNS),
      ...urgencyColumns('urgentBookingWait', 'urgent_'),
      ...urgencyColumns('nonUrgentBookingWait', 'non_urgent_'),
    ],
    check(snapshot) {
      const known = Object.keys(CATEGORY_COLUMNS);
      const published = snapshot.national?.categoryHeaders || [];
      const added = published.filter((label) => !known.includes(label));
      const missing = known.filter((label) => !published.includes(label));
      if (added.length > 0 || missing.length > 0) {
        throw new Error(
          'NHS England has changed the appointment categories'
          + `${added.length > 0 ? `; new: ${added.join(', ')}` : ''}`
          + `${missing.length > 0 ? `; no longer listed: ${missing.join(', ')}` : ''}.`
          + ' The database columns need to change before this month can be used.',
        );
      }
    },
    toSnapshot({ month, national, rows }) {
      const hasUrgencyTables = Object.hasOwn(national || {}, 'urgentBookingWait');
      const urgency = (row, prefix) => {
        const counts = readBlock(row, prefix, WAIT_COLUMNS);
        return counts && summariseUrgencyWait({
          ...counts,
          ...Object.fromEntries(Object.entries(URGENCY_COLUMNS).map(([key, name]) => [key, row[`${prefix}${name}`]])),
        });
      };
      return {
        dataMonth: isoMonthToLabel(month),
        practices: rows.map((row) => ({
          odsCode: row.ods_code,
          gpName: row.name,
          supplier: row.supplier,
          pcnCode: row.pcn_code,
          pcnName: row.pcn_name,
          subICBCode: row.sub_icb_code,
          subICBName: row.sub_icb_name,
          totalAppointments: row.total_appointments,
          listSize: row.list_size,
          appointmentsPer1000: row.appointments_per_1000,
          categoryBreakdown: readBlock(row, 'category_', CATEGORY_COLUMNS),
          bookingWait: summariseBookingWait(readBlock(row, 'wait_', WAIT_COLUMNS)),
          ...(hasUrgencyTables ? {
            urgentBookingWait: urgency(row, 'urgent_'),
            nonUrgentBookingWait: urgency(row, 'non_urgent_'),
          } : {}),
          appointmentModes: summariseModes(readBlock(row, 'mode_', MODE_COLUMNS)),
          staffBreakdown: summariseStaff(readBlock(row, 'staff_', STAFF_COLUMNS)),
          appointmentStatus: summariseStatus(readBlock(row, 'status_', STATUS_COLUMNS)),
          // Only practices whose ICB had to be corrected carry one here.
          ...(row.icb_code === null ? {} : { icbCode: row.icb_code, icbName: row.icb_name }),
        })),
        national,
      };
    },
  },

  telephony: {
    table: 'national.telephony',
    columns: [
      column('list_size', INTEGER, (practice) => practice.listSize ?? null),
      ...Object.entries(TELEPHONY_COLUMNS).map(([key, [name, type]]) => (
        column(name, type, (practice) => practice[key])
      )),
      ...mixedBlock('waitTimeData', ANSWER_WAIT_COLUMNS),
      ...mixedBlock('missedWaitData', MISSED_WAIT_COLUMNS),
      column('has_time_of_day', 'boolean', (practice) => Boolean(practice.timeOfDayData)),
      ...mixedBlock('timeOfDayData', TIME_OF_DAY_COLUMNS),
    ],
    toSnapshot({ month, national, rows }) {
      const monthHasTimeOfDay = rows.some((row) => row.has_time_of_day);
      const timeOfDay = (row) => Object.fromEntries(
        Object.entries(TIME_OF_DAY_COLUMNS).map(([key, name]) => [key, row[name]]),
      );
      return {
        ...supplementalHeader(TELEPHONY_SNAPSHOT_SCHEMA_ID, month),
        practices: rows.map((row) => ({
          odsCode: row.ods_code,
          gpName: row.name,
          pcnCode: row.pcn_code,
          pcnName: row.pcn_name,
          subICBCode: row.sub_icb_code,
          subICBName: row.sub_icb_name,
          icbCode: row.icb_code,
          icbName: row.icb_name,
          regionCode: row.region_code,
          regionName: row.region_name,
          ...Object.fromEntries(Object.entries(TELEPHONY_COLUMNS).map(([key, [name]]) => [key, row[name]])),
          waitTimeData: readBlock(row, '', ANSWER_WAIT_COLUMNS),
          missedWaitData: readBlock(row, '', MISSED_WAIT_COLUMNS),
          ...(monthHasTimeOfDay ? { timeOfDayData: row.has_time_of_day ? timeOfDay(row) : null } : {}),
          listSize: row.list_size,
        })),
        national,
      };
    },
  },

  'online-consultations': {
    table: 'national.online_consultations',
    columns: [
      column('list_size', INTEGER, (practice) => practice.listSize),
      column('suppliers', 'text[]', (practice) => practice.suppliers),
      column('submissions', INTEGER, (practice) => practice.submissions),
      column('clinical_submissions', INTEGER, (practice) => practice.clinicalSubmissions),
      column('admin_submissions', INTEGER, (practice) => practice.adminSubmissions),
      column('other_submissions', INTEGER, (practice) => practice.otherSubmissions),
      column('rate_per_1000', DECIMAL, (practice) => practice.ratePer1000),
      column('participation', 'smallint', (practice) => practice.participation),
    ],
    toSnapshot({ month, national, rows }) {
      return {
        ...supplementalHeader(ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID, month),
        practices: rows.map((row) => ({
          odsCode: row.ods_code,
          gpName: row.name,
          pcnCode: row.pcn_code,
          pcnName: row.pcn_name,
          subICBCode: row.sub_icb_code,
          subICBName: row.sub_icb_name,
          icbCode: row.icb_code,
          icbName: row.icb_name,
          regionCode: row.region_code,
          regionName: row.region_name,
          suppliers: row.suppliers,
          submissions: row.submissions,
          clinicalSubmissions: row.clinical_submissions,
          adminSubmissions: row.admin_submissions,
          otherSubmissions: row.other_submissions,
          listSize: row.list_size,
          ratePer1000: row.rate_per_1000,
          participation: row.participation,
          clinicalPct: share(row.clinical_submissions, row.submissions),
          adminPct: share(row.admin_submissions, row.submissions),
          otherPct: share(row.other_submissions, row.submissions),
          clinicalPer1000: perThousand(row.clinical_submissions, row.list_size),
          adminPer1000: perThousand(row.admin_submissions, row.list_size),
          otherPer1000: perThousand(row.other_submissions, row.list_size),
        })),
        national,
      };
    },
  },

  workforce: {
    table: 'national.workforce',
    columns: [
      column('list_size', INTEGER, (practice) => practice.listSize),
      ...ROLE_GROUPS.flatMap((roleGroup) => [
        column(`${roleGroup.toLowerCase()}_wte`, DECIMAL, (practice) => roleRecord(practice, roleGroup)?.wte ?? null),
        column(`${roleGroup.toLowerCase()}_headcount`, INTEGER, (practice) => (
          roleRecord(practice, roleGroup)?.headcount ?? null
        )),
      ]),
      ...Object.entries(WORKFORCE_TOTAL_COLUMNS).map(([key, name]) => (
        column(name, name.endsWith('_wte') ? DECIMAL : INTEGER, (practice) => practice.workforce.totals[key] ?? null)
      )),
    ],
    toSnapshot({ month, rows }) {
      return {
        ...supplementalHeader(WORKFORCE_SNAPSHOT_SCHEMA_ID, month),
        practices: rows.map((row) => ({
          odsCode: row.ods_code,
          gpName: row.name,
          pcnCode: row.pcn_code,
          pcnName: row.pcn_name,
          icbCode: row.icb_code ?? '',
          icbName: row.icb_name ?? '',
          listSize: row.list_size,
          workforce: {
            // A practice that sent nothing for a role has no record for it. WTE is
            // always present when there is one.
            records: ROLE_GROUPS
              .filter((roleGroup) => row[`${roleGroup.toLowerCase()}_wte`] !== null)
              .map((roleGroup) => ({
                roleGroup,
                wte: row[`${roleGroup.toLowerCase()}_wte`],
                headcount: row[`${roleGroup.toLowerCase()}_headcount`],
              })),
            totals: Object.fromEntries(
              Object.entries(WORKFORCE_TOTAL_COLUMNS).map(([key, name]) => [key, row[name]]),
            ),
          },
        })),
      };
    },
  },
});

/** The four datasets behind the national dashboards, in the order people see them. */
export const DASHBOARD_DATASETS = Object.freeze(Object.keys(RECORDS));

export function recordsFor(dataset) {
  const records = RECORDS[dataset];
  if (!records) throw new Error(`Unknown national dataset: ${dataset}`);
  return records;
}

/** The layout check keeps the percentage helpers and the columns in step. */
export const WAIT_FIELDS_MATCH_SCHEMA = (
  JSON.stringify(Object.keys(WAIT_COLUMNS)) === JSON.stringify(APPOINTMENT_TREND_LAYOUTS.wait)
);
