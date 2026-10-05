import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import {
  analyzeTriageData,
  automationOutcomeOf,
  calculateCapacityNeeded,
  cleanValue,
  combineParsedFiles,
  countWeekdayOccurrences,
  formatPathwayLabel,
  parseDateValue,
  parseDurationMinutes,
  parseRapidHealthWorkbook,
  parseSlotType,
  parseTimeOfDay,
  workingDaysBetween,
} from '../src/utils/rapidHealthParser.js';

const NEW_HEADERS = ['', 'tenant_name', 'request_year', 'request_month', 'request_day', 'request_time', 'request_type',
  'admin_type', 'pathway', 'request_date', 'urgency', 'automated', 'reason_in_inbox', 'guideline_used', 'slot_type',
  'appointment_date', 'appointment_day', 'appointment_status', 'ae_override', 'patient_age',
  'age_between_created_and_invited', 'age_between_created_and_booking', 'age_between_created_and_scheduled',
  'age_between_created_and_processed', 'patient_selected_preferred_practitioner', 'channel', 'device_type', 'origin',
  'patient_preference'];

const D = "'-";

// Builds a 2026-layout row from the fields that matter; everything else is the "'-" placeholder
const newRow = (i, f) => [
  i, f.tenant ?? 'greenfields', '2026', 'Jul', f.day ?? 'Monday   ', f.time ?? '09:00', f.type ?? 'Medical',
  f.adminType ?? D, f.pathway ?? D, f.date ?? '06-Jul-26', f.urgency ?? D, f.automated ? 'True' : D,
  f.reason ?? D, f.guideline ?? D, f.slot ?? D, f.apptDate ?? D, D, f.status ?? D, f.ae ? 'True' : D,
  f.age ?? 40, f.invited ?? D, f.booking ?? D, f.scheduled ?? D, f.processed ?? '0 hour(s) 5 minute(s)',
  f.status ? 'True' : D, f.channel ?? 'PUBLIC', f.device ?? 'Phone', 'https://example.uk.rapidhealth.co.uk', D,
];

const workbookFrom = (rows) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return workbook;
};

const LEGACY_HEADERS = ['Tenant', 'Request date', 'Request year', 'Request month-year', 'Request month', 'Request day',
  'Request time', 'Request type', 'Admin type', 'Pathway', 'Urgency', 'Automated', 'Guideline used', 'Slot type',
  'Appointment date', 'Appointment day', 'Appointment status', 'Patient age', 'A&E override',
  'Age between created - invited', 'Age between created - booking', 'Age between created - scheduled',
  'Age between created - processed', 'Patient selected preferred practitioner'];

test('value helpers handle both extract conventions', () => {
  assert.equal(cleanValue("'-"), null);
  assert.equal(cleanValue('-'), null);
  assert.equal(cleanValue('  '), null);
  assert.equal(cleanValue('RED'), 'RED');

  assert.equal(parseDateValue('22-Jul-26').toISOString().slice(0, 10), '2026-07-22');
  assert.equal(parseDateValue('2026-07-13').toISOString().slice(0, 10), '2026-07-13');
  assert.equal(parseDateValue('03/09/2026').toISOString().slice(0, 10), '2026-09-03');
  assert.equal(parseDateValue(45992).toISOString().slice(0, 10), '2025-12-01');
  assert.equal(parseDateValue('31-Feb-26'), null);

  assert.equal(parseTimeOfDay('09:08'), 9 * 60 + 8);
  assert.equal(parseTimeOfDay(0.31805555555555554), 7 * 60 + 38);
  assert.equal(parseTimeOfDay('1:15 pm'), 13 * 60 + 15);

  assert.equal(parseDurationMinutes('0 hour(s) 12 minute(s)'), 12);
  assert.equal(parseDurationMinutes('67 hour(s) 5 minute(s)'), 67 * 60 + 5);
  assert.equal(parseDurationMinutes('0 hour(s) 1 minute(s) 30 second(s)'), 1.5);
  assert.equal(parseDurationMinutes('7 day(s)'), 7 * 1440);
  assert.equal(parseDurationMinutes("'-"), null);
});

test('slot types are normalised into role, modality and colour', () => {
  assert.deepEqual(parseSlotType('5. RH ACP F2F RED'), { label: 'RH ACP F2F RED', colour: 'RED', modality: 'Face to face', role: 'ACP' });
  assert.deepEqual(parseSlotType('9c. RH PHYSIO F2F YELLOW'), { label: 'RH PHYSIO F2F YELLOW', colour: 'YELLOW', modality: 'Face to face', role: 'Physio' });
  assert.equal(parseSlotType('3a. RH GP Phone YELLOW').modality, 'Telephone');
  assert.equal(parseSlotType('Shared care review').colour, null, 'colour words must match whole words only');
  assert.equal(parseSlotType('CHILD flu only').role, 'Other / unspecified');
  assert.equal(parseSlotType("'-"), null);
});

test('pathway labels keep their parent context', () => {
  assert.equal(formatPathwayLabel('Triage.Abdomen.Rectal_bleeding'), 'Abdomen › Rectal bleeding');
  assert.equal(formatPathwayLabel('Triage.MSK'), 'MSK');
  assert.equal(formatPathwayLabel('Form.U16.New_Medical_Problem'), 'Under 16 › New Medical Problem');
  assert.equal(formatPathwayLabel(null, 'U16'), 'Under 16 › Not specified');
});

test('working-day lead time treats weekend requests as starting Monday', () => {
  const d = (s) => parseDateValue(s);
  assert.equal(workingDaysBetween(d('2026-07-06'), d('2026-07-06')), 0); // Mon -> Mon
  assert.equal(workingDaysBetween(d('2026-07-10'), d('2026-07-13')), 1); // Fri -> Mon
  assert.equal(workingDaysBetween(d('2026-07-11'), d('2026-07-13')), 0); // Sat -> Mon
  assert.equal(workingDaysBetween(d('2026-07-06'), d('2026-07-13')), 5); // Mon -> next Mon
});

test('weekday occurrences skip closed weekdays but count every weekend day', () => {
  const datesWithData = new Set(['2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09', '2026-07-13']);
  // Fri 10th has no data (closure); range Mon 6th - Mon 13th
  const counts = countWeekdayOccurrences(parseDateValue('2026-07-06'), parseDateValue('2026-07-13'), datesWithData);
  assert.equal(counts.Monday, 2);
  assert.equal(counts.Friday, 1, 'zero-count days fall back to 1 to avoid divide-by-zero');
  assert.equal(counts.Saturday, 1);
  assert.equal(counts.Sunday, 1);
});

test('parses the 2026 extract and derives automation outcomes from reason_in_inbox', () => {
  const workbook = workbookFrom([
    NEW_HEADERS,
    newRow(0, { pathway: 'Triage.MSK', urgency: 'RED', automated: true, slot: '5. RH ACP F2F RED', apptDate: '2026-07-06', status: 'BOOKED', ae: true }),
    newRow(1, { pathway: 'Triage.MSK', urgency: 'RED', reason: 'NO_APPOINTMENTS', slot: 'RH GP F2F RED', apptDate: '2026-07-07', status: 'BOOKED', invited: '0 hour(s) 20 minute(s) 0 second(s)', booking: '0 hour(s) 50 minute(s)' }),
    newRow(2, { pathway: 'Triage.Skin.Rash', urgency: 'GREEN', reason: 'MAPPED_TO_INBOX', slot: 'RH ACP F2F RED', apptDate: '2026-07-06', status: 'BOOKED', invited: '0 hour(s) 10 minute(s) 0 second(s)' }),
    newRow(3, { pathway: 'Triage.Chest_Pain', urgency: 'BLACK', reason: 'MAPPED_TO_INBOX', channel: 'PRACTICE_F2F', device: 'Desktop' }),
    newRow(4, { pathway: 'Triage.Headache', urgency: 'AMBER', reason: 'NO_VALID_EMAIL_ON_RECORD', status: 'PENDING_BOOKING', age: 80, invited: '1 hour(s) 0 minute(s) 0 second(s)' }),
    newRow(5, { type: 'Admin', adminType: 'CHANGE_OF_CONTACT_DETAILS' }),
    newRow(6, { type: 'U16', adminType: 'CHANGE_OF_CONTACT_DETAILS', age: 5 }),
    newRow(7, { type: 'U16', pathway: 'Form.U16.New_Medical_Problem', reason: 'MAPPED_TO_INBOX', age: 5 }),
    newRow(8, { type: 'Patient Direct Booking', slot: 'RH ANP F2F YELLOW', apptDate: '2026-07-08', status: 'BOOKED', channel: 'PRACTICE_PHONE', device: 'Desktop', date: '07-Jul-26', day: 'Tuesday  ' }),
  ]);

  const parsed = parseRapidHealthWorkbook(workbook);
  assert.equal(parsed.format, 'rapidhealth-2026');
  assert.equal(parsed.rows.length, 9);
  assert.equal(parsed.capabilities.inboxReason, true);
  assert.equal(parsed.capabilities.channel, true);
  assert.equal(parsed.capabilities.patientPreference, false, 'an all-empty column is not a capability');

  const first = parsed.rows[0];
  assert.equal(first.requestDay, 'Monday');
  assert.equal(first.requestHour, 9);
  assert.equal(first.automated, true);
  assert.equal(first.aeOverride, true);
  assert.equal(first.slot.label, 'RH ACP F2F RED');
  assert.equal(parsed.rows[3].urgency, 'BLACK');

  assert.deepEqual(parsed.rows.slice(0, 5).map(automationOutcomeOf), ['automated', 'noAppointments', 'mappedToInbox', 'emergency', 'noValidEmail']);

  const combined = combineParsedFiles([parsed]);
  const a = analyzeTriageData(combined.rows, combined);
  assert.equal(a.totalSubmissions, 9);
  assert.equal(a.medicalSubmissions, 5);
  assert.equal(a.clinicalSubmissions, 6, 'Medical plus Under 16 clinical forms, excluding U16 contact-detail updates');
  assert.equal(a.urgencyCounts.BLACK, 1);
  assert.equal(a.totalUrgency, 5);
  assert.equal(a.demandByDayUrgency.Monday.total, 4, 'BLACK is excluded from the slot model');

  assert.equal(a.automationFunnel.outcomes.automated, 1);
  assert.equal(a.automationFunnel.outcomes.noAppointments, 1);
  assert.equal(a.automationFunnel.outcomes.noValidEmail, 1);
  assert.equal(a.automationFunnel.eligible, 3);
  assert.equal(Math.round(a.automationFunnel.potentialRate), 60);
  assert.equal(a.noAppointmentsHeatmap.Monday[9], 1);

  assert.equal(a.leadTimeByUrgency.RED.total, 2);
  assert.equal(a.leadTimeByUrgency.RED.sameDay, 1);
  assert.equal(a.leadTimeByUrgency.RED.pctWithinTarget, 50);

  assert.equal(a.slotColourMatch.automated.same, 1);
  assert.equal(a.slotColourMatch.clinician.moreUrgent, 1, 'GREEN request booked into a RED slot');
  assert.equal(a.nonAutomatedInboxData.outlierList[0].direction, 'upgraded');

  assert.equal(a.bookingJourney.invited, 3);
  assert.equal(a.bookingJourney.medianMinsInviteToBook, 30);
  assert.equal(a.bookingJourney.pending, 1);

  assert.equal(a.access.channelCounts.PUBLIC, 7);
  assert.equal(a.access.staffEntered, 2);
  assert.equal(a.contactDetails.contactUpdates, 2);
  assert.equal(a.appointmentMix.byRole.ACP, 2);
  assert.equal(a.slotTypeCounts['RH ACP F2F RED'], 2, 'numbered and un-numbered slot types merge');

  // Analysis must not hold per-request rows (shared via links)
  const json = JSON.stringify(a);
  assert.ok(!json.includes('greenfields-consult'));
  assert.ok(!('resolutionTimes' in a));
});

test('parses the legacy extract with Excel serial dates and time fractions', () => {
  const workbook = workbookFrom([
    LEGACY_HEADERS,
    ['Example', 45992, 2025, 45992, 'Dec', 'Monday   ', 0.375, 'Medical', '-', 'Triage.MSK', 'AMBER', true, 'MSK',
      'RH GP F2F AMBER', 45993, 'Tuesday  ', 'BOOKED', 50, '-', '-', '-', '1 day(s)', '0 hour(s) 2 minute(s)', true],
    ['Example', 45992, 2025, 45992, 'Dec', 'Monday   ', 0.4, 'Medical', '-', 'Triage.MSK', 'GREEN', '-', 'MSK',
      'RH GP F2F GREEN', 45999, 'Monday   ', 'BOOKED', 36, true, '2 hour(s) 32 minute(s)', '3 hour(s) 49 minute(s)', '7 day(s)', '2 hour(s) 32 minute(s)', true],
  ]);
  const parsed = parseRapidHealthWorkbook(workbook);
  assert.equal(parsed.format, 'rapidhealth-legacy');
  assert.equal(parsed.capabilities.inboxReason, false);
  assert.equal(parsed.rows[0].requestDate.toISOString().slice(0, 10), '2025-12-01');
  assert.equal(parsed.rows[0].requestHour, 9);
  assert.equal(parsed.rows[1].aeOverride, true);
  assert.equal(parsed.rows[1].minsToInvited, 152);

  const a = analyzeTriageData(parsed.rows, parsed);
  assert.equal(a.automationFunnel.outcomes.automated, 1);
  assert.equal(a.automationFunnel.outcomes.inboxUnknown, 1);
  assert.equal(a.leadTimeByUrgency.AMBER.pctWithinTarget, 100);
  assert.equal(a.leadTimeByUrgency.GREEN.pctWithinTarget, 100);
  assert.equal(a.months[0], 'December 2025');
});

test('rejects files that are not Rapid Health extracts', () => {
  const workbook = workbookFrom([['ID', 'ODS Code', 'Submitted'], [1, 'A12345', '01/01/2026']]);
  assert.throws(() => parseRapidHealthWorkbook(workbook), /does not match a Rapid Health Smart Triage extract/);
});

test('combining files drops rows repeated across overlapping extracts only', () => {
  const rowA = newRow(0, { pathway: 'Triage.MSK', urgency: 'RED' });
  const rowB = newRow(1, { pathway: 'Triage.MSK', urgency: 'GREEN', time: '10:00' });
  const fileOne = parseRapidHealthWorkbook(workbookFrom([NEW_HEADERS, rowA, rowA]));
  const fileTwo = parseRapidHealthWorkbook(workbookFrom([NEW_HEADERS, rowA, rowB]));
  const combined = combineParsedFiles([fileOne, fileTwo]);
  assert.equal(combined.rows.length, 3, 'identical rows inside one file are kept');
  assert.equal(combined.duplicatesRemoved, 1);
});

test('capacity model spreads demand to the day it must be seen', () => {
  const data = {
    weekdayOccurrences: { Monday: 2, Tuesday: 2, Wednesday: 2, Thursday: 2, Friday: 2, Saturday: 2, Sunday: 2 },
    demandByDayUrgency: {
      Monday: { RED: 4, AMBER: 2, YELLOW: 0, GREEN: 0 },
      Tuesday: { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0 },
      Wednesday: { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0 },
      Thursday: { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0 },
      Friday: { RED: 0, AMBER: 2, YELLOW: 0, GREEN: 2 },
      Saturday: { RED: 2, AMBER: 0, YELLOW: 0, GREEN: 0 },
      Sunday: { RED: 0, AMBER: 0, YELLOW: 0, GREEN: 0 },
    },
  };
  const closed = calculateCapacityNeeded(data, false);
  assert.equal(closed.Monday.rawRED, 2);
  assert.equal(closed.Tuesday.rawAMBER, 1);
  assert.equal(closed.Friday.rawRED, 1, 'Friday AMBER needs Friday capacity because Saturday is closed');
  assert.equal(closed.Friday.rawGREEN, 1, 'GREEN on Friday lands on the 5th open day: next Friday');

  const open = calculateCapacityNeeded(data, true);
  assert.equal(open.Monday.rawRED, 3, 'Saturday RED moves to Monday when weekend requests are accepted');

  // Dashboards shared before weekdayOccurrences existed fall back to numWeeks
  const legacy = calculateCapacityNeeded({ demandByDayUrgency: data.demandByDayUrgency, numWeeks: 4 }, false);
  assert.equal(legacy.Monday.rawRED, 1);
});
