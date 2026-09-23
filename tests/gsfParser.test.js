import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseGSFText,
  splitCodedEntry,
  interpretCodedEntry,
  generateSummary,
} from '../src/utils/gsfParser.js';

const REPORT = '*GSF Register All Patients (To Run)* - 2020 Version 1';

function toCsv(rows) {
  return rows.map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

// Shaped like the SystmOne breakdown in the guide: one row per coded entry,
// with linked-report columns prefixed by the report name
const HEADERS = [
  'NHS Number', 'First Name', 'Surname', 'Date of Birth',
  `${REPORT}: Read code`, `${REPORT}: Event date`, `${REPORT}: Event done by`,
  'Date of Death', 'Registered GP (GMS)', 'Registered Practice', 'Registration Status',
  'GSF Info - Patient carer: Relationship', 'GSF Info - Patient carer: Other person first name',
  'QOF Palliative Care Register: Strategic Reporting ID',
  'QOF - Cancer: Strategic Reporting ID',
  'GSF Info - ReSPECT Letter Scanned: Strategic Reporting ID',
];

function row({
  nhs = '999 000 1111', code = '', date = '', status = 'Current', dod = '',
  relationship = '', carerName = '', palliative = '', cancer = '', respect = '',
} = {}) {
  return [nhs, 'Ann', 'Example', '01/02/1940', code, date, 'Dr Test', dod, 'Dr GP', 'Test Practice', status,
    relationship, carerName, palliative, cancer, respect];
}

function parse(rows, headers = HEADERS) {
  return parseGSFText(toCsv([headers, ...rows]));
}

test('reads stage, CPR status and EPaCCS items from a report-prefixed Read code column', () => {
  const report = parse([
    row({ code: 'Gold standards framework prognostic indicator stage C (yellow) - weeks prognosis (XaZbD)', date: '12/03/2026', palliative: '8812', cancer: '8812', respect: '8812', relationship: 'Wife', carerName: 'Bob' }),
    row({ code: 'Not for attempted CPR (cardiopulmonary resuscitation) (XaZ9c)', date: '12/03/2026' }),
    row({ code: 'Has appointed person with personal welfare lasting power of attorney with authority for life sustaining decisions (Mental Capacity Act 2005) (XaYlh)' }),
    row({ code: 'Has ADRT (advance decision to refuse treatment) (Mental Capacity Act 2005) (XaYld)' }),
    row({ code: 'Consent given for sharing end of life care coordination record (XaaYI)' }),
    row({ code: 'Preferred place of death: home (XaJ3g)' }),
    row({ code: 'Preferred place of care - hospice (XaQU3)' }),
    row({ code: 'Issue of palliative care anticipatory medication box (XaPmq)' }),
    row({ code: 'DS 1500 Disability living allowance (terminal care) completed (9EB5.)' }),
    row({ code: 'NHS continuing healthcare fast track funding granted (XaXUe)' }),
    row({ code: 'Syringe driver commenced (XaIlh)' }),
  ]);

  assert.equal(report.format, 'systmone');
  assert.equal(report.patients.length, 1);
  const p = report.patients[0];
  assert.equal(p.nhsNumber, '9990001111');
  assert.equal(p.gsfStage, 'amber');
  assert.equal(p.resuscitationStatus, 'not_for_resus');
  assert.equal(p.lpa, true);
  assert.equal(p.adrt, true);
  assert.equal(p.epaccsSharing, true);
  assert.equal(p.preferredPlaceDeath1, 'home');
  assert.equal(p.ppdDiscussed, true);
  assert.equal(p.preferredPlaceCare, 'hospice');
  assert.equal(p.anticipatoryPrescribing, true);
  assert.equal(p.ds1500, true);
  assert.equal(p.fastTrack, 'granted');
  assert.equal(p.syringePump, 'commenced');
  assert.equal(p.onQofRegister, true);
  assert.deepEqual(p.diagnosisCategories, ['cancer']);
  assert.equal(p.respectScanned, true);
  assert.equal(p.informalCarer, 'Wife');
  assert.ok(!JSON.stringify(p).includes('Bob'), 'carer names are not kept');

  assert.equal(report.diagnostics.codedEntries, 11);
  assert.equal(report.diagnostics.recognisedEntries, 11);
  const summary = generateSummary(report);
  assert.equal(summary.indicatorRates.respect.count, 1);
  assert.equal(summary.indicatorRates.respect.available, true);
});

test('works with a plain "Read code" column holding bare codes', () => {
  const report = parse(
    [['1112223333', 'XaZbE', '01-Jan-26'], ['1112223333', 'Xa9tS', '02-Jan-26']],
    ['NHS Number', 'Read code', 'Event date'],
  );
  const p = report.patients[0];
  assert.equal(p.gsfStage, 'red');
  assert.equal(p.resuscitationStatus, 'for_resus');
});

test('the most recent code wins, whatever the row order', () => {
  const report = parse([
    row({ code: 'XaZbE', date: '01/06/2025' }),
    row({ code: 'XaZbA', date: '01/01/2025' }),
    row({ code: 'Not for resuscitation (Xa9tT)', date: '15 Mar 2026' }),
    row({ code: 'For resuscitation (Xa9tS)', date: '10 Mar 2026' }),
  ]);
  const p = report.patients[0];
  assert.equal(p.gsfStage, 'red');
  assert.equal(p.resuscitationStatus, 'not_for_resus');
});

test('"preferred" and "referred" do not read as a red GSF stage', () => {
  const report = parse([
    row({ code: 'Preferred place of death: home (XaJ3g)' }),
    row({ code: 'Referral to palliative care service (XaAex)' }),
    row({ code: 'Preferred place of care - home' }),
  ]);
  const p = report.patients[0];
  assert.equal(p.gsfStage, null);
  assert.equal(p.preferredPlaceDeath1, 'home');
  assert.equal(p.preferredPlaceCare, 'home');
});

test('reads descriptions when the export has no recognised code', () => {
  const report = parse([
    row({ nhs: '1000000001', code: 'Gold standards framework prognostic indicator stage D (red) - days prognosis' }),
    row({ nhs: '1000000001', code: 'Not for attempted CPR (cardiopulmonary resuscitation)' }),
    row({ nhs: '1000000002', code: 'For attempted cardiopulmonary resuscitation' }),
    row({ nhs: '1000000002', code: 'GSF prognostic indicator stage B (green)' }),
    row({ nhs: '1000000003', code: 'ReSPECT form completed (YA477)' }),
    row({ nhs: '1000000003', code: 'Gold Standards Framework prognostic indicator stage C (845751000000103)' }),
  ]);
  const byNhs = Object.fromEntries(report.patients.map((p) => [p.nhsNumber, p]));
  assert.equal(byNhs['1000000001'].gsfStage, 'red');
  assert.equal(byNhs['1000000001'].resuscitationStatus, 'not_for_resus');
  assert.equal(byNhs['1000000002'].resuscitationStatus, 'for_resus');
  assert.equal(byNhs['1000000002'].gsfStage, 'green');
  assert.equal(byNhs['1000000003'].respect, true);
  assert.equal(byNhs['1000000003'].gsfStage, 'amber');
});

test('a later withdrawal of consent removes the EPaCCS tick', () => {
  const report = parse([
    row({ code: 'XaaYJ', date: '01/02/2025' }),
    row({ code: 'XaaYI', date: '01/01/2025' }),
  ]);
  assert.equal(report.patients[0].epaccsSharing, false);
});

test('a "Date of death" code and place of death code mark the patient deceased', () => {
  const report = parse([
    row({ code: 'Date of death (XaJOG)', date: '03/04/2026' }),
    row({ code: 'Patient died at home (9491.)', date: '03/04/2026' }),
    row({ code: 'Preferred place of death: home (XaJ3g)', date: '01/01/2026' }),
  ]);
  const p = report.patients[0];
  assert.equal(p.registrationStatus, 'deceased');
  assert.equal(p.dateOfDeath.getFullYear(), 2026);
  assert.equal(p.actualPlaceDeath, 'home');
  assert.deepEqual(generateSummary(report).placeOfDeathMatch, { matched: 1, notMatched: 0, unknown: 0 });
});

test('a missing Read code column is flagged rather than shown as "not recorded"', () => {
  const headers = ['NHS Number', 'Surname', 'Registration Status', 'QOF Palliative Care Register: Strategic Reporting ID'];
  const report = parse([['2223334444', 'Example', 'Current', '991']], headers);
  assert.equal(report.patients.length, 1);
  assert.ok(report.warnings.some((w) => w.includes('Read code')));
  assert.equal(report.dataAvailable.lpa, false);
  assert.equal(report.dataAvailable.gsf_stage, false);
  assert.equal(report.dataAvailable.qof_register, true);
  assert.equal(report.dataAvailable.respect, false);
  const summary = generateSummary(report);
  assert.equal(summary.indicatorRates.lpa.available, false);
  assert.equal(summary.indicatorRates.qof_register.count, 1);
});

test('finds the header row below title lines', () => {
  const report = parseGSFText(toCsv([
    [REPORT],
    ['Breakdown run 01/09/2026'],
    ['NHS Number', 'Read code', 'Event date'],
    ['3334445555', 'XaZb7', '01/01/2026'],
  ]));
  assert.equal(report.patients.length, 1);
  assert.equal(report.patients[0].gsfStage, 'blue');
});

test('lists codes the tool does not use', () => {
  const report = parse([
    row({ code: 'Something unrelated (XaAAA)' }),
    row({ code: 'Something unrelated (XaAAA)' }),
    row({ code: 'On end of life care register (XaRFG)' }),
  ]);
  assert.equal(report.diagnostics.codedEntries, 3);
  assert.equal(report.diagnostics.recognisedEntries, 1);
  assert.deepEqual(report.diagnostics.unrecognised, [{ label: 'XaAAA - Something unrelated', count: 2 }]);
});

test('splits coded entries without mistaking words for codes', () => {
  assert.deepEqual(splitCodedEntry('Syringe driver commenced (XaIlh)'), { code: 'XaIlh', term: 'Syringe driver commenced' });
  assert.deepEqual(splitCodedEntry('9EB5. - DS 1500 completed'), { code: '9EB5.', term: 'DS 1500 completed' });
  assert.deepEqual(splitCodedEntry('Xaexh'), { code: 'Xaexh', term: '' });
  assert.equal(splitCodedEntry('GSF prognostic indicator stage B (green)').code, null);
  assert.equal(splitCodedEntry('Amber').code, null);
  assert.equal(interpretCodedEntry('Has anticipatory care plan (XaY56)').effects, null);
});
