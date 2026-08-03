import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPOINTMENT_TREND_SCHEMA_ID,
  APPOINTMENT_TREND_SCHEMA_VERSION,
  buildAppointmentTrendArtifact,
} from '../src/data/appointmentTrendSchema.js';
import {
  APPOINTMENT_V2_INDEX_URL,
  clearNationalDataRepository,
  getAppointmentSnapshot,
  getPcnAppointmentSeries,
  getPracticeAppointmentSeries,
  loadAppointmentIndex,
} from '../src/data/nationalDataRepository.js';

const originalFetch = globalThis.fetch;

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

function makePractice({
  odsCode = 'A00001',
  pcnCode = 'PCN001',
  listSize = 1000,
  totalAppointments = 100,
  gpAppointments = 60,
  otherStaffAppointments = 30,
  unknownStaff = 10,
  attended = 85,
  dna = 5,
  unknownStatus = 10,
} = {}) {
  return {
    odsCode,
    pcnCode,
    listSize,
    totalAppointments,
    categoryBreakdown: {
      'General Consultation Acute': totalAppointments * 0.3,
      'General Consultation Routine': totalAppointments * 0.4,
      'Care Home Visit': totalAppointments * 0.05,
      'Inconsistent Mapping': totalAppointments * 0.02,
      Unmapped: totalAppointments * 0.03,
    },
    bookingWait: { ...WAIT_COUNTS },
    appointmentModes: {
      faceToFace: totalAppointments * 0.5,
      homeVisit: totalAppointments * 0.05,
      telephone: totalAppointments * 0.3,
      video: totalAppointments * 0.05,
      unknown: totalAppointments * 0.1,
    },
    staffBreakdown: { gpAppointments, otherStaffAppointments, unknownStaff },
    appointmentStatus: { attended, dna, unknownStatus },
    urgentBookingWait: null,
    nonUrgentBookingWait: null,
  };
}

function makeMonth(label, practices = [makePractice()]) {
  return { dataMonth: label, practices, national: {} };
}

function buildFixture(monthData, position) {
  const artifact = buildAppointmentTrendArtifact(monthData);
  const hash = position.toString(16).padStart(64, '0');
  const snapshotUrl = `/data/v2/appointments/snapshots/${artifact.month}.${hash.slice(0, 12)}.json`;
  const trendUrl = `/data/v2/appointments/trends/${artifact.month}.${hash.slice(0, 12)}.json`;
  const snapshotBytes = JSON.stringify(monthData).length;
  const trendBytes = JSON.stringify(artifact).length;

  return {
    artifact,
    snapshot: monthData,
    entry: {
      id: artifact.month,
      label: artifact.label,
      availability: artifact.availability,
      snapshot: {
        url: snapshotUrl,
        sha256: hash,
        bytes: snapshotBytes,
        gzipBytes: Math.max(1, Math.floor(snapshotBytes / 2)),
        records: monthData.practices.length,
        schemaVersion: 1,
      },
      trend: {
        url: trendUrl,
        sha256: hash,
        bytes: trendBytes,
        gzipBytes: Math.max(1, Math.floor(trendBytes / 2)),
        records: Object.keys(artifact.records).length,
        schemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
      },
    },
  };
}

function buildIndex(fixtures) {
  const entries = fixtures.map((fixture) => fixture.entry);
  return {
    schema: 'caip.app/national-data-index',
    version: 1,
    apiContractVersion: 1,
    dataset: 'appointments',
    storageSchema: APPOINTMENT_TREND_SCHEMA_ID,
    storageSchemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
    generatedAt: '2026-08-02T12:00:00.000Z',
    latest: entries[entries.length - 1].id,
    totals: {
      months: entries.length,
      records: entries.reduce((sum, entry) => sum + entry.trend.records, 0),
      bytes: entries.reduce((sum, entry) => sum + entry.trend.bytes, 0),
      gzipBytes: entries.reduce((sum, entry) => sum + entry.trend.gzipBytes, 0),
    },
    months: entries,
  };
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

function routeMap(fixtures, index = buildIndex(fixtures)) {
  const routes = new Map([[APPOINTMENT_V2_INDEX_URL, jsonResponse(index)]]);
  fixtures.forEach((fixture) => {
    routes.set(fixture.entry.trend.url, jsonResponse(fixture.artifact));
    routes.set(fixture.entry.snapshot.url, jsonResponse(fixture.snapshot));
  });
  return routes;
}

function installRoutes(routes) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const key = String(url);
    calls.push({ url: key, signal: options.signal });
    const route = routes.get(key);
    if (!route) return jsonResponse({ error: 'not found' }, 404);
    return typeof route === 'function' ? route(options) : route;
  };
  return calls;
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Timed out waiting for test condition');
}

beforeEach(() => {
  clearNationalDataRepository();
});

afterEach(() => {
  clearNationalDataRepository();
  globalThis.fetch = originalFetch;
});

test('practice series hydrates only the requested entity and preserves caller month order', async () => {
  const april = buildFixture(makeMonth('April 2026', [makePractice({ totalAppointments: 80 })]), 1);
  const may = buildFixture(makeMonth('May 2026', [makePractice({ totalAppointments: 120 })]), 2);
  const fixtures = [april, may];
  const calls = installRoutes(routeMap(fixtures));
  const progress = [];

  const result = await getPracticeAppointmentSeries({
    odsCode: 'a00001',
    months: ['May 2026', '2026-04'],
    onProgress: (completed, total, point) => progress.push({ completed, total, point }),
  });

  assert.deepEqual(result.entity, { type: 'practice', id: 'A00001' });
  assert.deepEqual(result.requestedMonths, [
    { id: '2026-05', label: 'May 2026' },
    { id: '2026-04', label: 'April 2026' },
  ]);
  assert.deepEqual(result.series.map(({ status, id, month, label }) => (
    { status, id, month, label }
  )), [
    { status: 'ok', id: '2026-05', month: '2026-05', label: 'May 2026' },
    { status: 'ok', id: '2026-04', month: '2026-04', label: 'April 2026' },
  ]);
  assert.equal(result.points[0].record.odsCode, 'A00001');
  assert.equal(result.points[0].record.totalAppointments, 120);
  assert.equal(result.points[0].record.appointmentsPer1000, 120);
  assert.equal(result.gaps.length, 0);
  assert.equal(progress.length, 2);
  assert.deepEqual(progress.at(-1) && {
    completed: progress.at(-1).completed,
    total: progress.at(-1).total,
  }, { completed: 2, total: 2 });
  assert.equal(calls.some((call) => call.url.includes('/appointments/snapshots/')), false);
});

test('PCN series hydrates and aggregates matching members only', async () => {
  const fixture = buildFixture(makeMonth('June 2026', [
    makePractice({
      odsCode: 'A00001',
      pcnCode: 'PCN001',
      listSize: 100,
      totalAppointments: 10,
      gpAppointments: 6,
      otherStaffAppointments: 3,
      unknownStaff: 1,
      attended: 8,
      dna: 1,
      unknownStatus: 1,
    }),
    makePractice({
      odsCode: 'B00002',
      pcnCode: 'PCN001',
      listSize: 200,
      totalAppointments: 30,
      gpAppointments: 10,
      otherStaffAppointments: 15,
      unknownStaff: 5,
      attended: 20,
      dna: 5,
      unknownStatus: 5,
    }),
    makePractice({
      odsCode: 'Z99999',
      pcnCode: 'OTHER',
      listSize: 9000,
      totalAppointments: 900,
    }),
  ]), 3);
  installRoutes(routeMap([fixture]));

  const result = await getPcnAppointmentSeries({
    pcnCode: 'pcn001',
    months: ['2026-06'],
  });
  const aggregate = result.points[0].record;

  assert.equal(result.points[0].month, '2026-06');
  assert.equal(result.points[0].label, 'June 2026');
  assert.equal(aggregate.odsCode, 'PCN-PCN001');
  assert.equal(aggregate.memberCount, 2);
  assert.deepEqual(aggregate.memberOdsCodes, ['A00001', 'B00002']);
  assert.equal(aggregate.listSize, 300);
  assert.equal(aggregate.totalAppointments, 40);
  assert.equal(aggregate.staffBreakdown.gpAppointments, 16);
  assert.equal(aggregate.staffBreakdown.otherStaffAppointments, 18);
  assert.equal(aggregate.staffBreakdown.unknownStaff, 6);
  assert.equal(aggregate.appointmentStatus.attended, 28);
  assert.equal(aggregate.appointmentStatus.dna, 6);
  assert.equal(aggregate.appointmentStatus.unknownStatus, 6);
});

test('overlapping PCN ranges reuse successful entity-month projections', async () => {
  const april = buildFixture(makeMonth('April 2026'), 17);
  const may = buildFixture(makeMonth('May 2026'), 18);
  const june = buildFixture(makeMonth('June 2026'), 19);
  const fixtures = [april, may, june];
  const calls = installRoutes(routeMap(fixtures));

  const first = await getPcnAppointmentSeries({
    pcnCode: 'PCN001',
    months: ['2026-04', '2026-05'],
  });
  const extended = await getPcnAppointmentSeries({
    pcnCode: 'PCN001',
    months: ['2026-05', '2026-06'],
  });

  assert.deepEqual(first.points.map((point) => point.month), ['2026-04', '2026-05']);
  assert.deepEqual(extended.points.map((point) => point.month), ['2026-05', '2026-06']);
  assert.equal(calls.filter((call) => call.url === april.entry.trend.url).length, 1);
  assert.equal(calls.filter((call) => call.url === may.entry.trend.url).length, 1);
  assert.equal(calls.filter((call) => call.url === june.entry.trend.url).length, 1);
});

test('missing, failed and invalid trend slices become explicit retryable gaps without snapshot fallback', async () => {
  const may = buildFixture(makeMonth('May 2026'), 4);
  const june = buildFixture(makeMonth('June 2026'), 5);
  const routes = routeMap([may, june]);
  routes.set(may.entry.trend.url, jsonResponse({ error: 'temporary' }, 503));
  routes.set(june.entry.trend.url, jsonResponse({ ...june.artifact, version: 999 }));
  const calls = installRoutes(routes);

  const failed = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['April 2026', 'May 2026', 'June 2026'],
  });

  assert.deepEqual(failed.gaps.map((gap) => ({
    month: gap.month,
    label: gap.label,
    code: gap.error.code,
  })), [
    { month: '2026-04', label: 'April 2026', code: 'month-not-indexed' },
    { month: '2026-05', label: 'May 2026', code: 'http-error' },
    { month: '2026-06', label: 'June 2026', code: 'invalid-trend-artifact' },
  ]);
  assert.equal(calls.some((call) => call.url.includes('/appointments/snapshots/')), false);

  routes.set(may.entry.trend.url, jsonResponse(may.artifact));
  routes.set(june.entry.trend.url, jsonResponse(june.artifact));
  const retried = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['2026-05', '2026-06'],
  });

  assert.equal(retried.gaps.length, 0);
  assert.equal(retried.points.length, 2);
  assert.equal(calls.filter((call) => call.url === may.entry.trend.url).length, 2);
  assert.equal(calls.filter((call) => call.url === june.entry.trend.url).length, 2);
  assert.equal(calls.some((call) => call.url.includes('/appointments/snapshots/')), false);
});

test('a transient partial gap retries only that month and reuses successful projections', async () => {
  const april = buildFixture(makeMonth('April 2026'), 20);
  const may = buildFixture(makeMonth('May 2026'), 21);
  const routes = routeMap([april, may]);
  routes.set(may.entry.trend.url, jsonResponse({ error: 'temporary' }, 503));
  const calls = installRoutes(routes);

  const partial = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['2026-04', '2026-05'],
  });
  assert.deepEqual(partial.points.map((point) => point.month), ['2026-04']);
  assert.deepEqual(partial.gaps.map((gap) => gap.month), ['2026-05']);

  routes.set(may.entry.trend.url, jsonResponse(may.artifact));
  const retried = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['2026-04', '2026-05'],
  });

  assert.equal(retried.gaps.length, 0);
  assert.deepEqual(retried.points.map((point) => point.month), ['2026-04', '2026-05']);
  assert.equal(calls.filter((call) => call.url === april.entry.trend.url).length, 1);
  assert.equal(calls.filter((call) => call.url === may.entry.trend.url).length, 2);
});

test('deterministic entity absence is cached without caching transient artifact failures', async () => {
  const fixture = buildFixture(makeMonth('June 2026'), 22);
  const calls = installRoutes(routeMap([fixture]));

  const first = await getPracticeAppointmentSeries({
    odsCode: 'MISSING',
    months: ['2026-06'],
  });
  const second = await getPracticeAppointmentSeries({
    odsCode: 'MISSING',
    months: ['2026-06'],
  });

  assert.equal(first.gaps[0].error.code, 'practice-not-found');
  assert.equal(second.gaps[0].error.code, 'practice-not-found');
  assert.equal(calls.filter((call) => call.url === fixture.entry.trend.url).length, 1);
});

test('trend fetches deduplicate in flight and one subscriber can abort safely', async () => {
  const fixture = buildFixture(makeMonth('June 2026'), 6);
  const routes = routeMap([fixture]);
  let resolveTrend;
  let underlyingSignal;
  let trendCalls = 0;
  const pendingTrend = new Promise((resolve) => {
    resolveTrend = resolve;
  });
  routes.set(fixture.entry.trend.url, async ({ signal }) => {
    trendCalls += 1;
    underlyingSignal = signal;
    return pendingTrend;
  });
  installRoutes(routes);
  await loadAppointmentIndex();

  const survivor = getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['2026-06'],
  });
  const controller = new AbortController();
  const cancelled = getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['June 2026'],
    signal: controller.signal,
  });
  const cancellation = assert.rejects(cancelled, { name: 'AbortError' });

  await waitFor(() => trendCalls === 1);
  controller.abort('component unmounted');
  await cancellation;
  assert.equal(underlyingSignal.aborted, false);

  resolveTrend(jsonResponse(fixture.artifact));
  const result = await survivor;
  assert.equal(result.points.length, 1);
  assert.equal(trendCalls, 1);
});

test('full appointment snapshots use a two-entry LRU and accept labels or ISO months', async () => {
  const april = buildFixture(makeMonth('April 2026'), 7);
  const may = buildFixture(makeMonth('May 2026'), 8);
  const june = buildFixture(makeMonth('June 2026'), 9);
  const fixtures = [april, may, june];
  const calls = installRoutes(routeMap(fixtures));

  const firstApril = await getAppointmentSnapshot('April 2026');
  await getAppointmentSnapshot('2026-05');
  await getAppointmentSnapshot('June 2026');
  const reloadedApril = await getAppointmentSnapshot('2026-04');

  assert.equal(firstApril.dataMonth, 'April 2026');
  assert.equal(reloadedApril.dataMonth, 'April 2026');
  assert.notStrictEqual(reloadedApril, firstApril);
  assert.equal(calls.filter((call) => call.url === april.entry.snapshot.url).length, 2);
  assert.equal(calls.filter((call) => call.url === may.entry.snapshot.url).length, 1);
  assert.equal(calls.filter((call) => call.url === june.entry.snapshot.url).length, 1);
});

test('trend loading enforces a maximum of four concurrent artifact requests', async () => {
  const labels = [
    'January 2026',
    'February 2026',
    'March 2026',
    'April 2026',
    'May 2026',
    'June 2026',
  ];
  const fixtures = labels.map((label, index) => buildFixture(makeMonth(label), index + 10));
  const routes = routeMap(fixtures);
  let active = 0;
  let maximumActive = 0;

  fixtures.forEach((fixture) => {
    routes.set(fixture.entry.trend.url, async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return jsonResponse(fixture.artifact);
    });
  });
  installRoutes(routes);

  const result = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: labels,
    concurrency: 99,
  });

  assert.equal(result.points.length, labels.length);
  assert.equal(maximumActive, 4);
});

test('clearing during final progress invalidates the outer series operation', async () => {
  const fixture = buildFixture(makeMonth('June 2026'), 23);
  const calls = installRoutes(routeMap([fixture]));
  let cleared = false;

  await assert.rejects(
    getPracticeAppointmentSeries({
      odsCode: 'A00001',
      months: ['2026-06'],
      onProgress: (completed, total) => {
        if (!cleared && completed === total) {
          cleared = true;
          clearNationalDataRepository();
        }
      },
    }),
    { name: 'AbortError' },
  );

  const retried = await getPracticeAppointmentSeries({
    odsCode: 'A00001',
    months: ['2026-06'],
  });
  assert.equal(retried.points.length, 1);
  assert.equal(calls.filter((call) => call.url === APPOINTMENT_V2_INDEX_URL).length, 2);
  assert.equal(calls.filter((call) => call.url === fixture.entry.trend.url).length, 2);
});

test('the index schema and contract version are validated before artifacts load', async () => {
  const fixture = buildFixture(makeMonth('June 2026'), 16);
  const invalidIndex = { ...buildIndex([fixture]), apiContractVersion: 2 };
  const calls = installRoutes(routeMap([fixture], invalidIndex));

  await assert.rejects(
    loadAppointmentIndex(),
    (error) => error?.code === 'invalid-index' && /API contract version/.test(error.message),
  );
  assert.deepEqual(calls.map((call) => call.url), [APPOINTMENT_V2_INDEX_URL]);
});

test('the index rejects duplicate and non-month-bound snapshot and trend URLs', async () => {
  const april = buildFixture(makeMonth('April 2026'), 24);
  const may = buildFixture(makeMonth('May 2026'), 25);
  const invalidIndex = buildIndex([april, may]);
  invalidIndex.months[1] = {
    ...invalidIndex.months[1],
    snapshot: {
      ...invalidIndex.months[1].snapshot,
      url: invalidIndex.months[0].snapshot.url,
    },
    trend: {
      ...invalidIndex.months[1].trend,
      url: invalidIndex.months[0].trend.url,
      sha256: invalidIndex.months[0].trend.sha256,
    },
  };
  const calls = installRoutes(routeMap([april, may], invalidIndex));

  await assert.rejects(
    loadAppointmentIndex(),
    (error) => (
      error?.code === 'invalid-index'
      && error.errors.includes('months[1].snapshot.url must be unique')
      && error.errors.includes('months[1].trend.url must be unique')
      && error.errors.some((message) => (
        message.startsWith('months[1].snapshot.url must be /data/v2/appointments/snapshots/2026-05.')
      ))
      && error.errors.some((message) => (
        message.startsWith('months[1].trend.url must be /data/v2/appointments/trends/2026-05.')
      ))
    ),
  );
  assert.deepEqual(calls.map((call) => call.url), [APPOINTMENT_V2_INDEX_URL]);
});
