import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildOnlineConsultationsSnapshot,
  buildOnlineConsultationsTrendArtifact,
  buildTelephonySnapshot,
  buildTelephonyTrendArtifact,
  buildWorkforceSnapshot,
  hydrateOnlineConsultationsTrendRecord,
  hydrateTelephonyTrendRecord,
  validateOnlineConsultationsSnapshot,
  validateOnlineConsultationsTrendArtifact,
  validateTelephonySnapshot,
  validateTelephonyTrendArtifact,
  validateWorkforceSnapshot,
} from '../src/data/supplementalDataSchema.js';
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
  verifySupplementalArtifacts,
} from '../scripts/lib/supplementalArtifacts.js';

const telephonyPractice = ({
  odsCode,
  inboundCalls,
  answered,
  endedDuringIVR,
  callbackRequested,
  missed,
  callbackMade,
  listSize,
}) => ({
  odsCode,
  gpName: `${odsCode} Surgery`,
  pcnCode: 'PCN001',
  pcnName: 'Example PCN',
  subICBCode: 'SUB1',
  subICBName: 'Example Sub-ICB',
  icbCode: 'ICB1',
  icbName: 'Example ICB',
  regionCode: 'REG1',
  regionName: 'Example Region',
  ...(listSize === undefined ? {} : { listSize }),
  inboundCalls,
  answered,
  answeredPct: inboundCalls > 0 ? answered / inboundCalls : 0,
  endedDuringIVR,
  endedDuringIVRPct: inboundCalls > 0 ? endedDuringIVR / inboundCalls : 0,
  callbackRequested,
  callbackRequestedPct: inboundCalls > 0 ? callbackRequested / inboundCalls : 0,
  missed,
  missedPct: inboundCalls > 0 ? missed / inboundCalls : 0,
  callbackMade,
  callbackMadePct: callbackRequested > 0 ? callbackMade / callbackRequested : 0,
  waitTimeData: {
    lessThan1Min: 25,
    lessThan1MinPct: 0.25,
    oneToTwoMin: 75,
    oneToTwoMinPct: 0.75,
  },
  missedWaitData: null,
});

function makeTelephonyMonth(label = 'June 2026') {
  return {
    dataMonth: label,
    practices: [
      telephonyPractice({
        odsCode: 'B00002',
        listSize: 0,
        inboundCalls: 0,
        answered: 0,
        endedDuringIVR: 0,
        callbackRequested: 0,
        missed: 0,
        callbackMade: 0,
      }),
      telephonyPractice({
        odsCode: 'A00001',
        inboundCalls: 100,
        answered: 70,
        endedDuringIVR: 10,
        callbackRequested: 10,
        missed: 10,
        callbackMade: 8,
      }),
      telephonyPractice({
        odsCode: 'C00003',
        inboundCalls: null,
        answered: null,
        endedDuringIVR: null,
        callbackRequested: null,
        missed: null,
        callbackMade: null,
      }),
    ],
    national: {
      inboundCalls: 100,
      answered: 70,
      answeredPct: 0.7,
      endedDuringIVR: 10,
      endedDuringIVRPct: 0.1,
      callbackRequested: 10,
      callbackRequestedPct: 0.1,
      missed: 10,
      missedPct: 0.1,
      callbackMade: 8,
      callbackMadePct: 0.8,
    },
  };
}

const onlineConsultationsPractice = ({
  odsCode,
  listSize,
  submissions,
  clinicalSubmissions,
  adminSubmissions,
  otherSubmissions,
  participation,
}) => ({
  odsCode,
  gpName: `${odsCode} Surgery`,
  pcnCode: 'PCN001',
  pcnName: 'Example PCN',
  subICBCode: 'SUB1',
  subICBName: 'Example Sub-ICB',
  icbCode: 'ICB1',
  icbName: 'Example ICB',
  regionCode: 'REG1',
  regionName: 'Example Region',
  suppliers: ['Supplier One'],
  listSize,
  submissions,
  clinicalSubmissions,
  adminSubmissions,
  otherSubmissions,
  participation,
  ratePer1000: listSize > 0 ? (submissions / listSize) * 1000 : 0,
  clinicalPct: submissions > 0 ? clinicalSubmissions / submissions : 0,
  adminPct: submissions > 0 ? adminSubmissions / submissions : 0,
  otherPct: submissions > 0 ? otherSubmissions / submissions : 0,
  clinicalPer1000: listSize > 0 ? (clinicalSubmissions / listSize) * 1000 : 0,
  adminPer1000: listSize > 0 ? (adminSubmissions / listSize) * 1000 : 0,
  otherPer1000: listSize > 0 ? (otherSubmissions / listSize) * 1000 : 0,
});

function makeOnlineConsultationsMonth(label = 'June 2026') {
  return {
    dataMonth: label,
    practices: [
      onlineConsultationsPractice({
        odsCode: 'B00002',
        listSize: 0,
        submissions: 0,
        clinicalSubmissions: 0,
        adminSubmissions: 0,
        otherSubmissions: 0,
        participation: 0,
      }),
      onlineConsultationsPractice({
        odsCode: 'A00001',
        listSize: 1000,
        submissions: 100,
        clinicalSubmissions: 70,
        adminSubmissions: 20,
        otherSubmissions: 10,
        participation: 1,
      }),
      onlineConsultationsPractice({
        odsCode: 'C00003',
        listSize: null,
        submissions: null,
        clinicalSubmissions: null,
        adminSubmissions: null,
        otherSubmissions: null,
        participation: null,
      }),
    ],
    national: {
      totalSubmissions: 100,
      clinicalSubmissions: 70,
      adminSubmissions: 20,
      otherSubmissions: 10,
      totalPatients: 1000,
      participatingPractices: 1,
      avgSubmissionsPerPractice: 100,
      avgRatePer1000: 100,
      clinicalPct: 0.7,
      adminPct: 0.2,
      otherPct: 0.1,
    },
  };
}

function makeWorkforceMonth(label = 'June 2026') {
  const practice = (odsCode) => ({
    odsCode,
    gpName: `${odsCode} Surgery`,
    pcnCode: 'PCN001',
    pcnName: 'Example PCN',
    subICBCode: 'SUB1',
    subICBName: 'Example Sub-ICB',
    icbCode: 'ICB1',
    icbName: 'Example ICB',
    regionCode: 'REG1',
    regionName: 'Example Region',
    listSize: 1000,
    dataQuality: { gpSource: 'NHS source' },
    workforce: {
      month: label,
      records: [
        {
          practiceCode: odsCode,
          month: label,
          roleGroup: 'GP - Total',
          wte: 2.5,
          headcount: 3,
          sourceFields: { wteColumns: ['GP_FTE'], headcountColumns: ['GP_HC'] },
        },
        {
          practiceCode: odsCode,
          month: label,
          roleGroup: 'Nurses - Total',
          wte: 0,
          headcount: null,
          sourceFields: { wteColumns: ['NURSE_FTE'], headcountColumns: ['NURSE_HC'] },
        },
      ],
      totals: {
        totalWte: 2.5,
        totalWteGP: 2.5,
        totalWteClinical: 2.5,
        totalWteNonClinical: 0,
        totalHeadcount: 3,
      },
    },
  });
  return {
    dataMonth: label,
    practices: [practice('B00002'), practice('A00001')],
    national: { intentionally: 'not shipped to the browser' },
  };
}

test('telephony compact records derive fractions while preserving zero and null', () => {
  const month = makeTelephonyMonth();
  const population = new Map([['A00001', { listSize: 1000 }]]);
  const snapshot = buildTelephonySnapshot(month, { populationByOds: population });
  const reordered = buildTelephonySnapshot(
    { ...month, practices: [...month.practices].reverse() },
    { populationByOds: population },
  );
  const trend = buildTelephonyTrendArtifact(snapshot);

  assert.deepEqual(validateTelephonySnapshot(snapshot), []);
  assert.deepEqual(validateTelephonyTrendArtifact(trend), []);
  assert.equal(JSON.stringify(snapshot), JSON.stringify(reordered));
  assert.deepEqual(Object.keys(trend.records), ['A00001', 'B00002', 'C00003']);
  assert.equal(snapshot.practices[0].waitTimeData.lessThan1Min, 25);

  const populated = hydrateTelephonyTrendRecord('A00001', trend.records.A00001);
  assert.equal(populated.listSize, 1000);
  assert.equal(populated.answeredPct, 0.7);
  assert.equal(populated.endedDuringIVRPct, 0.1);
  assert.equal(populated.callbackRequestedPct, 0.1);
  assert.equal(populated.missedPct, 0.1);
  assert.equal(populated.callbackMadePct, 0.8);
  assert.equal(populated.inboundCallsPer1000, 100);

  const zero = hydrateTelephonyTrendRecord('B00002', trend.records.B00002);
  assert.equal(zero.inboundCalls, 0);
  assert.equal(zero.missedPct, 0);
  assert.equal(zero.callbackMadePct, 0);
  assert.equal(zero.inboundCallsPer1000, 0);

  const missing = hydrateTelephonyTrendRecord('C00003', trend.records.C00003);
  assert.equal(missing.inboundCalls, null);
  assert.equal(missing.missedPct, null);
  assert.equal(missing.inboundCallsPer1000, null);
});

test('online-consultation compact records reproduce all rates from additive counts', () => {
  const month = makeOnlineConsultationsMonth();
  const snapshot = buildOnlineConsultationsSnapshot(month, {
    getListSize: (practice) => (practice.odsCode === 'C00003' ? null : undefined),
  });
  const trend = buildOnlineConsultationsTrendArtifact(snapshot);

  assert.deepEqual(validateOnlineConsultationsSnapshot(snapshot), []);
  assert.deepEqual(validateOnlineConsultationsTrendArtifact(trend), []);
  assert.deepEqual(Object.keys(trend.records), ['A00001', 'B00002', 'C00003']);

  const populated = hydrateOnlineConsultationsTrendRecord('A00001', trend.records.A00001);
  assert.equal(populated.totalSubmissions, 100);
  assert.equal(populated.ratePer1000, 100);
  assert.equal(populated.clinicalPct, 0.7);
  assert.equal(populated.adminPct, 0.2);
  assert.equal(populated.otherPct, 0.1);
  assert.equal(populated.clinicalPer1000, 70);

  const zero = hydrateOnlineConsultationsTrendRecord('B00002', trend.records.B00002);
  assert.equal(zero.submissions, 0);
  assert.equal(zero.ratePer1000, 0);
  assert.equal(zero.clinicalPct, 0);
  assert.equal(zero.participation, 0);

  const missing = hydrateOnlineConsultationsTrendRecord('C00003', trend.records.C00003);
  assert.equal(missing.submissions, null);
  assert.equal(missing.ratePer1000, null);
  assert.equal(missing.clinicalPct, null);
  assert.equal(missing.participation, null);
});

test('workforce client snapshots remove repeated source metadata without losing metrics', () => {
  const source = makeWorkforceMonth();
  const snapshot = buildWorkforceSnapshot(source);

  assert.deepEqual(validateWorkforceSnapshot(snapshot), []);
  assert.deepEqual(snapshot.practices.map((practice) => practice.odsCode), ['A00001', 'B00002']);
  assert.equal(Object.hasOwn(snapshot, 'national'), false);
  const practice = snapshot.practices[0];
  assert.equal(practice.gpName, 'A00001 Surgery');
  assert.equal(practice.pcnCode, 'PCN001');
  assert.equal(practice.icbCode, 'ICB1');
  assert.equal(practice.listSize, 1000);
  assert.equal(Object.hasOwn(practice, 'dataQuality'), false);
  assert.equal(Object.hasOwn(practice, 'subICBCode'), false);
  assert.equal(Object.hasOwn(practice, 'regionCode'), false);
  assert.equal(Object.hasOwn(practice.workforce, 'month'), false);
  assert.deepEqual(practice.workforce.records[0], {
    roleGroup: 'GP - Total',
    wte: 2.5,
    headcount: 3,
  });
  assert.equal(practice.workforce.records[1].wte, 0);
  assert.equal(practice.workforce.records[1].headcount, null);
  assert.deepEqual(practice.workforce.totals, source.practices[1].workforce.totals);
  assert.ok(source.practices[0].workforce.records[0].sourceFields);
});

test('supplemental publisher writes hashed per-month files and atomically merges indexes', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'caip-supplemental-artifacts-'));
  const outputDirectory = join(temporaryRoot, 'data');
  const v2Directory = join(outputDirectory, 'v2');
  mkdirSync(v2Directory, { recursive: true });
  writeFileSync(join(v2Directory, 'manifest.json'), JSON.stringify({
    schema: 'caip.app/national-data-manifest',
    version: 1,
    apiContractVersion: 1,
    generatedAt: '2026-08-01T00:00:00.000Z',
    datasets: { appointments: { index: '/data/v2/appointments/index.json' } },
  }), 'utf8');

  try {
    const telephonyBuild = createTelephonyArtifactBuild(outputDirectory);
    stageTelephonyMonth(telephonyBuild, {
      monthData: makeTelephonyMonth('June 2026'),
      populationByOds: { A00001: 1000 },
    });
    stageTelephonyMonth(telephonyBuild, {
      monthData: makeTelephonyMonth('May 2026'),
      populationByOds: { A00001: 1000 },
    });
    const telephonyResult = finalizeTelephonyArtifactBuild(telephonyBuild, {
      generatedAt: '2026-08-02T12:00:00.000Z',
    });

    const onlineConsultationsBuild = createOnlineConsultationsArtifactBuild(outputDirectory);
    stageOnlineConsultationsMonth(onlineConsultationsBuild, {
      monthData: makeOnlineConsultationsMonth('June 2026'),
    });
    finalizeOnlineConsultationsArtifactBuild(onlineConsultationsBuild, {
      generatedAt: '2026-08-02T12:00:00.000Z',
    });

    const workforceBuild = createWorkforceArtifactBuild(outputDirectory);
    stageWorkforceMonth(workforceBuild, { monthData: makeWorkforceMonth('June 2026') });
    finalizeWorkforceArtifactBuild(workforceBuild, {
      generatedAt: '2026-08-02T12:00:00.000Z',
    });

    assert.deepEqual(
      telephonyResult.index.months.map((entry) => entry.id),
      ['2026-05', '2026-06'],
    );
    assert.equal(telephonyResult.index.latest, '2026-06');
    assert.equal(telephonyResult.index.months[1].national.callbackMadePct, 0.8);
    telephonyResult.index.months.forEach((entry) => {
      assert.match(entry.snapshot.url, /\/snapshots\/\d{4}-\d{2}\.[a-f0-9]{12}\.json$/);
      assert.match(entry.trend.url, /\/trends\/\d{4}-\d{2}\.[a-f0-9]{12}\.json$/);
    });

    const manifest = JSON.parse(readFileSync(join(v2Directory, 'manifest.json'), 'utf8'));
    assert.deepEqual(Object.keys(manifest.datasets).sort(), [
      'appointments',
      'online-consultations',
      'telephony',
      'workforce',
    ]);
    assert.equal(manifest.datasets.telephony.latest, '2026-06');
    assert.equal(manifest.datasets.workforce.trendSchema, undefined);

    const verification = verifySupplementalArtifacts(outputDirectory);
    assert.deepEqual(verification.errors, []);

    const incompleteBuild = createTelephonyArtifactBuild(outputDirectory);
    stageTelephonyMonth(incompleteBuild, {
      monthData: makeTelephonyMonth('June 2026'),
      populationByOds: { A00001: 1000 },
    });
    assert.throws(
      () => finalizeTelephonyArtifactBuild(incompleteBuild),
      /would remove historical month\(s\): 2026-05/,
    );
    abortSupplementalArtifactBuild(incompleteBuild);

    const telephonyIndexPath = join(v2Directory, 'telephony', 'index.json');
    const invalidIndex = JSON.parse(readFileSync(telephonyIndexPath, 'utf8'));
    invalidIndex.apiContractVersion = 99;
    invalidIndex.storageSchemas.snapshot.id = 'caip.app/wrong-snapshot';
    writeFileSync(telephonyIndexPath, JSON.stringify(invalidIndex), 'utf8');
    const invalidManifest = JSON.parse(readFileSync(join(v2Directory, 'manifest.json'), 'utf8'));
    invalidManifest.version = 99;
    writeFileSync(join(v2Directory, 'manifest.json'), JSON.stringify(invalidManifest), 'utf8');
    const invalidVerification = verifySupplementalArtifacts(outputDirectory);
    assert.ok(invalidVerification.errors.some((error) => error.includes('API contract version is invalid')));
    assert.ok(invalidVerification.errors.some((error) => error.includes('snapshot storage schema is invalid')));
    assert.ok(invalidVerification.errors.some((error) => error.includes('Root manifest version is invalid')));
    assert.equal(existsSync(join(outputDirectory, 'telephony.json')), false);
    assert.equal(existsSync(join(outputDirectory, 'online-consultations.json')), false);
    assert.equal(existsSync(join(outputDirectory, 'workforce.json')), false);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
