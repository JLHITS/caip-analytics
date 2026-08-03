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
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  APPOINTMENT_TREND_LAYOUTS,
  buildAppointmentTrendArtifact,
  hydrateAppointmentTrendRecord,
  isoMonthToLabel,
  monthLabelToIso,
  validateAppointmentTrendArtifact,
} from '../src/data/appointmentTrendSchema.js';
import { calculatePracticeMetrics } from '../src/utils/demandCapacityMetrics.js';
import { summariseUrgencyWait } from '../src/utils/gpadUrgencyTables.js';
import { aggregateAppointmentRecord } from '../src/utils/pcnAggregation.js';
import {
  abortAppointmentTrendBuild,
  createAppointmentTrendBuild,
  finalizeAppointmentTrendBuild,
  stageAppointmentTrendMonth,
  verifyAppointmentTrendArtifacts,
} from '../scripts/lib/appointmentTrendArtifacts.js';
import { sha256Hex } from '../scripts/lib/artifactWriter.js';

const WAIT_COUNTS = Object.freeze({
  sameDay: 20,
  oneDay: 10,
  twoToSevenDays: 20,
  eightToFourteenDays: 10,
  fifteenToTwentyOneDays: 10,
  twentyTwoToTwentyEightDays: 10,
  moreThan28Days: 10,
  unknown: 10,
});

const ZERO_WAIT_COUNTS = Object.freeze(Object.fromEntries(
  APPOINTMENT_TREND_LAYOUTS.wait.map((key) => [key, 0]),
));

function summariseBookingWait(raw) {
  const total = APPOINTMENT_TREND_LAYOUTS.wait.reduce((sum, key) => sum + raw[key], 0);
  const pct = (value) => (total > 0 ? (value / total) * 100 : 0);
  return {
    ...raw,
    total,
    sameDayPct: pct(raw.sameDay),
    oneToSevenDaysPct: pct(raw.oneDay + raw.twoToSevenDays),
    eightToFourteenDaysPct: pct(raw.eightToFourteenDays),
    fifteenToTwentyOneDaysPct: pct(raw.fifteenToTwentyOneDays),
    twentyTwoToTwentyEightDaysPct: pct(raw.twentyTwoToTwentyEightDays),
    twentyEightPlusDaysPct: pct(raw.moreThan28Days),
    withinWeekPct: pct(raw.sameDay + raw.oneDay + raw.twoToSevenDays),
  };
}

function makePractice({ odsCode = 'A00001', pcnCode = 'PCN001', urgency = true } = {}) {
  const modes = { faceToFace: 50, homeVisit: 5, telephone: 30, video: 5, unknown: 10 };
  const staff = { gpAppointments: 60, otherStaffAppointments: 30, unknownStaff: 10 };
  const status = { attended: 85, dna: 5, unknownStatus: 10 };
  const practice = {
    odsCode,
    pcnCode,
    listSize: 1000,
    totalAppointments: 100,
    appointmentsPer1000: 100,
    categoryBreakdown: {
      'General Consultation Acute': 30,
      'General Consultation Routine': 40,
      'Care Home Visit': 5,
      'Inconsistent Mapping': 2,
      'Unmapped': 3,
    },
    bookingWait: summariseBookingWait(WAIT_COUNTS),
    appointmentModes: {
      ...modes,
      total: 100,
      faceToFacePct: 50,
      homeVisitPct: 5,
      telephonePct: 30,
      videoPct: 5,
    },
    staffBreakdown: {
      ...staff,
      total: 100,
      gpPct: 60,
      otherStaffPct: 30,
      gpToOtherRatio: 2,
    },
    appointmentStatus: {
      ...status,
      total: 100,
      attendedPct: 85,
      dnaPct: 5,
    },
  };

  if (urgency) {
    // NHS publishes literal 0% values for some rows whose count buckets total 0.
    // Those must remain 0 rather than being hydrated as "not published" (null).
    practice.urgentBookingWait = summariseUrgencyWait(ZERO_WAIT_COUNTS, { sameDay: 0 });
    practice.nonUrgentBookingWait = summariseUrgencyWait(
      ZERO_WAIT_COUNTS,
      { within7: 0, within14: 0 },
    );
  }
  return practice;
}

function makeMonth(label, { urgency = true, reverse = false } = {}) {
  const practices = [
    makePractice({ odsCode: 'A00001', urgency }),
    makePractice({ odsCode: 'B00002', urgency }),
  ];
  return {
    dataMonth: label,
    practices: reverse ? practices.reverse() : practices,
    national: urgency
      ? {
          urgentBookingWait: summariseUrgencyWait(ZERO_WAIT_COUNTS),
          nonUrgentBookingWait: summariseUrgencyWait(ZERO_WAIT_COUNTS),
        }
      : {},
  };
}

test('appointment trend packing is deterministic, chronological and preserves null blocks', () => {
  const month = makeMonth('January 2025', { urgency: false, reverse: true });
  // A missing block and a present all-zero block have deliberately different meanings.
  month.practices[0].bookingWait = null;
  const artifact = buildAppointmentTrendArtifact(month);
  const reordered = buildAppointmentTrendArtifact({
    ...month,
    practices: [...month.practices].reverse(),
  });

  assert.equal(monthLabelToIso('January 2025'), '2025-01');
  assert.equal(isoMonthToLabel('2025-01'), 'January 2025');
  assert.equal(artifact.month, '2025-01');
  assert.deepEqual(Object.keys(artifact.records), ['A00001', 'B00002']);
  assert.equal(JSON.stringify(artifact), JSON.stringify(reordered));
  assert.deepEqual(validateAppointmentTrendArtifact(artifact), []);
  assert.equal(artifact.availability.urgentBookingWait, false);
  assert.equal(hydrateAppointmentTrendRecord('B00002', artifact.records.B00002).bookingWait, null);
  assert.equal(
    hydrateAppointmentTrendRecord('A00001', artifact.records.A00001).bookingWait.total,
    100,
  );
});

test('hydrated practice metrics retain NHS published zero urgency headlines', () => {
  const month = makeMonth('June 2026');
  const full = month.practices[0];
  const artifact = buildAppointmentTrendArtifact(month);
  const hydrated = hydrateAppointmentTrendRecord(full.odsCode, artifact.records[full.odsCode]);

  assert.equal(hydrated.urgentBookingWait.total, 0);
  assert.equal(hydrated.urgentBookingWait.publishedSameDayPct, 0);
  assert.equal(hydrated.urgentBookingWait.sameDayPct, 0);
  assert.equal(hydrated.nonUrgentBookingWait.publishedWithin7Pct, 0);
  assert.equal(hydrated.nonUrgentBookingWait.within7DaysPct, 0);
  assert.equal(hydrated.nonUrgentBookingWait.within14DaysPct, 0);

  const fullMetrics = calculatePracticeMetrics(full, null, null, full.listSize, month.dataMonth);
  const hydratedMetrics = calculatePracticeMetrics(
    hydrated,
    null,
    null,
    hydrated.listSize,
    month.dataMonth,
  );
  assert.deepEqual(hydratedMetrics, fullMetrics);
});

test('PCN pooled appointment metrics are identical after compact hydration', () => {
  const month = makeMonth('June 2026');
  const artifact = buildAppointmentTrendArtifact(month);
  const hydratedMembers = Object.entries(artifact.records).map(([odsCode, record]) => (
    hydrateAppointmentTrendRecord(odsCode, record)
  ));
  const meta = { pcnCode: 'PCN001', pcnName: 'Test PCN' };

  const fullAggregate = aggregateAppointmentRecord(month.practices, meta);
  const hydratedAggregate = aggregateAppointmentRecord(hydratedMembers, meta);
  assert.deepEqual(hydratedAggregate, fullAggregate);
});

test('publisher rejects appointment months missing a core metric block', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'caip-appointment-core-blocks-'));
  const build = createAppointmentTrendBuild(join(temporaryRoot, 'data'));
  const month = makeMonth('June 2026');
  month.practices.forEach((practice) => {
    practice.bookingWait = null;
  });

  try {
    assert.throws(
      () => stageAppointmentTrendMonth(build, {
        monthData: month,
        snapshotUrl: '/data/appointments/June_2026.json',
        snapshotSerialized: JSON.stringify(month),
      }),
      /missing core appointment data: bookingWait/,
    );
  } finally {
    abortAppointmentTrendBuild(build);
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('publisher writes hashed slices before a manifest/index pair that verifies from disk', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'caip-appointment-trends-'));
  const outputDirectory = join(temporaryRoot, 'data');
  const snapshotDirectory = join(outputDirectory, 'appointments');
  mkdirSync(snapshotDirectory, { recursive: true });

  try {
    const months = [
      makeMonth('January 2025', { urgency: false }),
      makeMonth('June 2026'),
    ];
    const build = createAppointmentTrendBuild(outputDirectory);

    for (const month of months) {
      const snapshotSerialized = JSON.stringify(month);
      const snapshotFile = `${month.dataMonth.replace(' ', '_')}.json`;
      writeFileSync(join(snapshotDirectory, snapshotFile), snapshotSerialized, 'utf8');
      stageAppointmentTrendMonth(build, {
        monthData: month,
        snapshotUrl: `/data/appointments/${snapshotFile}`,
        snapshotSerialized,
      });
    }

    const { index, manifest } = finalizeAppointmentTrendBuild(build, {
      generatedAt: '2026-08-02T12:00:00.000Z',
    });
    assert.deepEqual(index.months.map((entry) => entry.id), ['2025-01', '2026-06']);
    assert.equal(index.latest, '2026-06');
    index.months.forEach((entry) => {
      assert.match(entry.snapshot.url, new RegExp(
        `/data/v2/appointments/snapshots/${entry.id}\\.[a-f0-9]{12}\\.json$`,
      ));
      assert.match(entry.trend.url, new RegExp(`${entry.id}\\.[a-f0-9]{12}\\.json$`));
      assert.equal(existsSync(join(
        outputDirectory,
        ...entry.trend.url.replace('/data/', '').split('/'),
      )), true);
    });

    const indexSerialized = readFileSync(
      join(outputDirectory, 'v2', 'appointments', 'index.json'),
      'utf8',
    );
    assert.equal(manifest.datasets.appointments.indexSha256, sha256Hex(indexSerialized));
    assert.deepEqual(verifyAppointmentTrendArtifacts(outputDirectory).errors, []);

    const incompleteBuild = createAppointmentTrendBuild(outputDirectory);
    const latestMonth = months.at(-1);
    stageAppointmentTrendMonth(incompleteBuild, {
      monthData: latestMonth,
      snapshotUrl: '/data/appointments/June_2026.json',
      snapshotSerialized: JSON.stringify(latestMonth),
    });
    assert.throws(
      () => finalizeAppointmentTrendBuild(incompleteBuild),
      /would remove historical month\(s\): 2025-01/,
    );
    abortAppointmentTrendBuild(incompleteBuild);

    // The verifier checks immutable file hashes, byte counts and source parity.
    const firstTrendPath = join(
      outputDirectory,
      ...index.months[0].trend.url.replace('/data/', '').split('/'),
    );
    writeFileSync(firstTrendPath, `${readFileSync(firstTrendPath, 'utf8')} `, 'utf8');
    assert.ok(
      verifyAppointmentTrendArtifacts(outputDirectory).errors
        .some((error) => error.includes('SHA-256 differs from index')),
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
