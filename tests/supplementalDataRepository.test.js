import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
  ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
  SUPPLEMENTAL_SCHEMA_VERSION,
  TELEPHONY_SNAPSHOT_SCHEMA_ID,
  TELEPHONY_TREND_SCHEMA_ID,
  WORKFORCE_SNAPSHOT_SCHEMA_ID,
  buildOnlineConsultationsSnapshot,
  buildOnlineConsultationsTrendArtifact,
  buildTelephonySnapshot,
  buildTelephonyTrendArtifact,
  buildWorkforceSnapshot,
  summariseOnlineConsultationsNational,
  summariseTelephonyNational,
} from '../src/data/supplementalDataSchema.js';
import {
  ONLINE_CONSULTATIONS_V2_INDEX_URL,
  TELEPHONY_V2_INDEX_URL,
  WORKFORCE_V2_INDEX_URL,
  clearSupplementalDataRepository,
  getTelephonySnapshot,
  loadOnlineConsultationsDataSet,
  loadTelephonyDataSet,
  loadTelephonyIndex,
  loadWorkforceDataSet,
} from '../src/data/supplementalDataRepository.js';

const originalFetch = globalThis.fetch;

const DATASET_SCHEMAS = Object.freeze({
  telephony: Object.freeze({
    snapshot: TELEPHONY_SNAPSHOT_SCHEMA_ID,
    trend: TELEPHONY_TREND_SCHEMA_ID,
  }),
  'online-consultations': Object.freeze({
    snapshot: ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
    trend: ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
  }),
  workforce: Object.freeze({ snapshot: WORKFORCE_SNAPSHOT_SCHEMA_ID }),
});

function makeTelephonyFixture(label, position, {
  gpName = `${label} Surgery`,
  listSize = 1000,
  inboundCalls = 100,
} = {}) {
  const source = {
    dataMonth: label,
    practices: [{
      odsCode: 'A00001',
      gpName,
      pcnCode: 'PCN001',
      pcnName: 'Example PCN',
      subICBCode: 'SUB1',
      subICBName: 'Example Sub-ICB',
      icbCode: 'ICB1',
      icbName: 'Example ICB',
      regionCode: 'REG1',
      regionName: 'Example Region',
      listSize,
      inboundCalls,
      answered: inboundCalls * 0.7,
      endedDuringIVR: inboundCalls * 0.1,
      callbackRequested: inboundCalls * 0.1,
      missed: inboundCalls * 0.1,
      callbackMade: inboundCalls * 0.08,
      waitTimeData: { lessThan1Min: 20, lessThan1MinPct: 0.2 },
      missedWaitData: { lessThan1Min: 5, lessThan1MinPct: 0.5 },
    }],
    national: {
      inboundCalls,
      answered: inboundCalls * 0.7,
      endedDuringIVR: inboundCalls * 0.1,
      callbackRequested: inboundCalls * 0.1,
      missed: inboundCalls * 0.1,
      callbackMade: inboundCalls * 0.08,
    },
  };
  const snapshot = buildTelephonySnapshot(source);
  const trend = buildTelephonyTrendArtifact(snapshot);
  return makeFixture('telephony', snapshot, trend, position, summariseTelephonyNational(snapshot.national));
}

function makeOnlineConsultationsFixture(label, position, {
  gpName = `${label} Surgery`,
  listSize = 1000,
  submissions = 100,
} = {}) {
  const source = {
    dataMonth: label,
    practices: [{
      odsCode: 'A00001',
      gpName,
      pcnCode: 'PCN001',
      pcnName: 'Example PCN',
      subICBCode: 'SUB1',
      subICBName: 'Example Sub-ICB',
      icbCode: 'ICB1',
      icbName: 'Example ICB',
      regionCode: 'REG1',
      regionName: 'Example Region',
      suppliers: ['Example Supplier'],
      listSize,
      submissions,
      clinicalSubmissions: submissions * 0.7,
      adminSubmissions: submissions * 0.2,
      otherSubmissions: submissions * 0.1,
      participation: 1,
    }],
    national: {
      totalSubmissions: submissions,
      clinicalSubmissions: submissions * 0.7,
      adminSubmissions: submissions * 0.2,
      otherSubmissions: submissions * 0.1,
      totalPatients: listSize,
      participatingPractices: 1,
    },
  };
  const snapshot = buildOnlineConsultationsSnapshot(source);
  const trend = buildOnlineConsultationsTrendArtifact(snapshot);
  return makeFixture(
    'online-consultations',
    snapshot,
    trend,
    position,
    summariseOnlineConsultationsNational(snapshot.national),
  );
}

function makeWorkforceFixture(label, position) {
  const snapshot = buildWorkforceSnapshot({
    dataMonth: label,
    practices: [{
      odsCode: 'A00001',
      gpName: `${label} Surgery`,
      pcnCode: 'PCN001',
      pcnName: 'Example PCN',
      icbCode: 'ICB1',
      icbName: 'Example ICB',
      listSize: 1000,
      workforce: {
        records: [{ roleGroup: 'GP - Total', wte: 2.5, headcount: 3 }],
        totals: { totalWte: 2.5, totalWteGP: 2.5, totalHeadcount: 3 },
      },
    }],
  });
  return makeFixture('workforce', snapshot, null, position, undefined);
}

function makeFixture(dataset, snapshot, trend, position, national) {
  const hash = position.toString(16).padStart(64, '0');
  const snapshotBytes = JSON.stringify(snapshot).length;
  const entry = {
    id: snapshot.month,
    label: snapshot.label,
    snapshot: {
      url: `/data/v2/${dataset}/snapshots/${snapshot.month}.${hash.slice(0, 12)}.json`,
      sha256: hash,
      bytes: snapshotBytes,
      gzipBytes: Math.max(1, Math.floor(snapshotBytes / 2)),
      records: snapshot.practices.length,
      schemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    },
  };
  if (trend) {
    const trendBytes = JSON.stringify(trend).length;
    entry.trend = {
      url: `/data/v2/${dataset}/trends/${trend.month}.${hash.slice(0, 12)}.json`,
      sha256: hash,
      bytes: trendBytes,
      gzipBytes: Math.max(1, Math.floor(trendBytes / 2)),
      records: Object.keys(trend.records).length,
      schemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    };
    entry.national = national;
  }
  return { dataset, snapshot, trend, entry };
}

function buildIndex(dataset, fixtures) {
  const schema = DATASET_SCHEMAS[dataset];
  const entries = fixtures.map((fixture) => fixture.entry);
  const totalsFor = (kind) => ({
    records: entries.reduce((sum, entry) => sum + entry[kind].records, 0),
    bytes: entries.reduce((sum, entry) => sum + entry[kind].bytes, 0),
    gzipBytes: entries.reduce((sum, entry) => sum + entry[kind].gzipBytes, 0),
  });
  return {
    schema: 'caip.app/national-data-index',
    version: 1,
    apiContractVersion: 1,
    dataset,
    storageSchemas: {
      snapshot: { id: schema.snapshot, version: SUPPLEMENTAL_SCHEMA_VERSION },
      ...(schema.trend
        ? { trend: { id: schema.trend, version: SUPPLEMENTAL_SCHEMA_VERSION } }
        : {}),
    },
    generatedAt: '2026-08-02T12:00:00.000Z',
    latest: entries[entries.length - 1].id,
    totals: {
      months: entries.length,
      snapshot: totalsFor('snapshot'),
      ...(schema.trend ? { trend: totalsFor('trend') } : {}),
    },
    months: entries,
  };
}

function indexUrlFor(dataset) {
  return {
    telephony: TELEPHONY_V2_INDEX_URL,
    'online-consultations': ONLINE_CONSULTATIONS_V2_INDEX_URL,
    workforce: WORKFORCE_V2_INDEX_URL,
  }[dataset];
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

function routeMap(dataset, fixtures, index = buildIndex(dataset, fixtures)) {
  const routes = new Map([[indexUrlFor(dataset), jsonResponse(index)]]);
  fixtures.forEach((fixture) => {
    routes.set(fixture.entry.snapshot.url, jsonResponse(fixture.snapshot));
    if (fixture.trend) routes.set(fixture.entry.trend.url, jsonResponse(fixture.trend));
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
  clearSupplementalDataRepository();
});

afterEach(() => {
  clearSupplementalDataRepository();
  globalThis.fetch = originalFetch;
});

test('telephony history is chronological, compact, identity-enriched and full for selected month', async () => {
  const april = makeTelephonyFixture('April 2026', 1, {
    gpName: 'Old Name',
    listSize: 900,
    inboundCalls: 90,
  });
  const may = makeTelephonyFixture('May 2026', 2, {
    gpName: 'Selected Name',
    listSize: 1000,
    inboundCalls: 120,
  });
  const routes = routeMap('telephony', [april, may]);
  const calls = installRoutes(routes);
  const progress = [];

  const result = await loadTelephonyDataSet({
    selectedMonth: '2026-05',
    onProgress: (completed, total) => progress.push({ completed, total }),
  });

  assert.deepEqual(result.months, ['April 2026', 'May 2026']);
  assert.equal(result.latest, 'May 2026');
  assert.equal(result.selectedMonth, 'May 2026');
  assert.deepEqual(Object.keys(result.dataByMonth), ['April 2026', 'May 2026']);
  assert.equal(result.partial, false);
  assert.deepEqual(result.gaps, []);

  const compact = result.dataByMonth['April 2026'];
  const selected = result.dataByMonth['May 2026'];
  assert.deepEqual(Object.keys(compact), ['dataMonth', 'dataKind', 'practices', 'national', 'populationMap']);
  assert.equal(compact.dataKind, 'trend');
  assert.equal(selected.dataKind, 'snapshot');
  assert.equal(compact.practices[0].gpName, 'Selected Name');
  assert.equal(compact.practices[0].inboundCallsPer1000, 100);
  assert.equal(Object.hasOwn(compact.practices[0], 'waitTimeData'), false);
  assert.equal(compact.populationMap.A00001, 900);
  assert.equal(selected.practices[0].gpName, 'Selected Name');
  assert.equal(selected.practices[0].waitTimeData.lessThan1Min, 20);
  assert.equal(selected.populationMap.A00001, 1000);
  assert.deepEqual(progress[0], { completed: 0, total: 2 });
  assert.deepEqual(progress[progress.length - 1], { completed: 2, total: 2 });

  assert.equal(calls.filter((call) => call.url === april.entry.trend.url).length, 1);
  assert.equal(calls.filter((call) => call.url === may.entry.snapshot.url).length, 1);
  assert.equal(calls.some((call) => call.url === april.entry.snapshot.url), false);
  assert.equal(calls.some((call) => call.url === may.entry.trend.url), false);
  assert.equal(calls.every((call) => call.url.startsWith('/data/v2/')), true);
});

test('online-consultation history uses supplied identities without copying stale metrics', async () => {
  const april = makeOnlineConsultationsFixture('April 2026', 3, {
    gpName: 'April Snapshot Name',
    listSize: 800,
    submissions: 40,
  });
  const may = makeOnlineConsultationsFixture('May 2026', 4, {
    gpName: 'May Snapshot Name',
    listSize: 1000,
    submissions: 100,
  });
  installRoutes(routeMap('online-consultations', [april, may]));

  const result = await loadOnlineConsultationsDataSet({
    selectedMonth: 'May 2026',
    identitySnapshot: {
      practices: [{
        odsCode: 'A00001',
        gpName: 'Canonical Practice',
        pcnName: 'Canonical PCN',
        icbCode: 'ICB9',
        icbName: 'Canonical ICB',
      }],
    },
  });

  const compact = result.dataByMonth['April 2026'].practices[0];
  const selected = result.dataByMonth['May 2026'].practices[0];
  assert.equal(compact.gpName, 'Canonical Practice');
  assert.equal(compact.pcnName, 'Canonical PCN');
  assert.equal(compact.icbCode, 'ICB9');
  assert.equal(compact.ratePer1000, 50);
  assert.equal(Object.hasOwn(compact, 'suppliers'), false);
  assert.equal(selected.gpName, 'Canonical Practice');
  assert.deepEqual(selected.suppliers, ['Example Supplier']);
  assert.equal(result.dataByMonth['April 2026'].populationMap.A00001, 800);
});

test('a selected month before publication keeps compact history without creating a gap', async () => {
  const april = makeOnlineConsultationsFixture('April 2026', 21);
  const may = makeOnlineConsultationsFixture('May 2026', 22);
  const calls = installRoutes(routeMap('online-consultations', [april, may]));

  const result = await loadOnlineConsultationsDataSet({ selectedMonth: 'April 2023' });

  assert.equal(result.selectedMonth, 'April 2023');
  assert.equal(result.selectedMonthPublished, false);
  assert.equal(result.snapshotMonth, 'May 2026');
  assert.deepEqual(result.gaps, []);
  assert.deepEqual(Object.keys(result.dataByMonth), ['April 2026', 'May 2026']);
  assert.equal(result.dataByMonth['April 2023'], undefined);
  assert.equal(result.dataByMonth['May 2026'].dataKind, 'snapshot');
  assert.equal(calls.filter(call => call.url === may.entry.snapshot.url).length, 1);
  assert.equal(calls.some(call => call.url.includes('2023-04')), false);
});

test('invalid indexes fail before any snapshot or trend request', async () => {
  const june = makeTelephonyFixture('June 2026', 5);
  const invalidIndex = {
    ...buildIndex('telephony', [june]),
    storageSchemas: {
      snapshot: { id: 'wrong-schema', version: 1 },
      trend: { id: TELEPHONY_TREND_SCHEMA_ID, version: 1 },
    },
  };
  const calls = installRoutes(routeMap('telephony', [june], invalidIndex));

  await assert.rejects(
    loadTelephonyIndex(),
    (error) => error?.code === 'invalid-index' && /snapshot storage schema/.test(error.message),
  );
  assert.deepEqual(calls.map((call) => call.url), [TELEPHONY_V2_INDEX_URL]);
});

test('invalid or unavailable compact months produce retryable partial results without legacy fallback', async () => {
  const april = makeTelephonyFixture('April 2026', 6);
  const may = makeTelephonyFixture('May 2026', 7);
  const routes = routeMap('telephony', [april, may]);
  routes.set(april.entry.trend.url, jsonResponse({ ...april.trend, layout: ['invalid'] }));
  const calls = installRoutes(routes);

  const partial = await loadTelephonyDataSet({ selectedMonth: 'May 2026' });
  assert.equal(partial.partial, true);
  assert.deepEqual(Object.keys(partial.dataByMonth), ['May 2026']);
  assert.deepEqual(partial.gaps.map((gap) => ({
    month: gap.month,
    label: gap.label,
    kind: gap.kind,
    code: gap.error.code,
  })), [{
    month: '2026-04',
    label: 'April 2026',
    kind: 'trend',
    code: 'invalid-trend-artifact',
  }]);

  routes.set(april.entry.trend.url, jsonResponse(april.trend));
  const retried = await loadTelephonyDataSet({ selectedMonth: 'May 2026' });
  assert.equal(retried.partial, false);
  assert.deepEqual(Object.keys(retried.dataByMonth), ['April 2026', 'May 2026']);
  assert.equal(calls.filter((call) => call.url === april.entry.trend.url).length, 2);
  assert.equal(calls.some((call) => call.url === '/data/telephony.json'), false);
  assert.equal(calls.some((call) => /\.xlsx(?:\?|$)/.test(call.url)), false);
});

test('shared trend work survives one dataset subscriber aborting', async () => {
  const april = makeTelephonyFixture('April 2026', 8);
  const may = makeTelephonyFixture('May 2026', 9);
  const routes = routeMap('telephony', [april, may]);
  let resolveTrend;
  let trendSignal;
  let trendCalls = 0;
  const pendingTrend = new Promise((resolve) => {
    resolveTrend = resolve;
  });
  routes.set(april.entry.trend.url, async ({ signal }) => {
    trendCalls += 1;
    trendSignal = signal;
    return pendingTrend;
  });
  installRoutes(routes);
  await loadTelephonyIndex();

  const survivor = loadTelephonyDataSet({ selectedMonth: 'May 2026' });
  const controller = new AbortController();
  const cancelled = loadTelephonyDataSet({
    selectedMonth: '2026-05',
    signal: controller.signal,
  });
  const cancellation = assert.rejects(cancelled, { name: 'AbortError' });

  await waitFor(() => trendCalls === 1);
  controller.abort('component unmounted');
  await cancellation;
  assert.equal(trendSignal.aborted, false);

  resolveTrend(jsonResponse(april.trend));
  const result = await survivor;
  assert.equal(result.partial, false);
  assert.equal(trendCalls, 1);
});

test('each dataset full-snapshot cache evicts after one completed month', async () => {
  const april = makeTelephonyFixture('April 2026', 10);
  const may = makeTelephonyFixture('May 2026', 11);
  const calls = installRoutes(routeMap('telephony', [april, may]));

  const firstApril = await getTelephonySnapshot('April 2026');
  await getTelephonySnapshot('2026-05');
  const reloadedApril = await getTelephonySnapshot('2026-04');

  assert.equal(firstApril.dataMonth, 'April 2026');
  assert.notStrictEqual(reloadedApril, firstApril);
  assert.equal(calls.filter((call) => call.url === april.entry.snapshot.url).length, 2);
  assert.equal(calls.filter((call) => call.url === may.entry.snapshot.url).length, 1);
});

test('supplemental history loading caps all artifact work at four requests', async () => {
  const labels = [
    'January 2026',
    'February 2026',
    'March 2026',
    'April 2026',
    'May 2026',
    'June 2026',
  ];
  const fixtures = labels.map((label, index) => makeTelephonyFixture(label, index + 12));
  const routes = routeMap('telephony', fixtures);
  let active = 0;
  let maximumActive = 0;
  fixtures.forEach((fixture) => {
    const url = fixture.entry.id === '2026-06'
      ? fixture.entry.snapshot.url
      : fixture.entry.trend.url;
    const value = fixture.entry.id === '2026-06' ? fixture.snapshot : fixture.trend;
    routes.set(url, async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return jsonResponse(value);
    });
  });
  installRoutes(routes);

  const result = await loadTelephonyDataSet({ concurrency: 99 });
  assert.equal(Object.keys(result.dataByMonth).length, labels.length);
  assert.equal(maximumActive, 4);
});

test('clearing during final progress invalidates the outer supplemental load', async () => {
  const april = makeTelephonyFixture('April 2026', 20);
  const routes = routeMap('telephony', [april]);
  const calls = installRoutes(routes);
  let cleared = false;

  await assert.rejects(
    loadTelephonyDataSet({
      onProgress: (completed, total) => {
        if (!cleared && completed === total) {
          cleared = true;
          clearSupplementalDataRepository();
        }
      },
    }),
    error => error?.name === 'AbortError',
  );

  const reloaded = await loadTelephonyDataSet();
  assert.equal(reloaded.partial, false);
  assert.equal(calls.filter(call => call.url === TELEPHONY_V2_INDEX_URL).length, 2);
  assert.equal(calls.filter(call => call.url === april.entry.snapshot.url).length, 2);
});

test('workforce chooses the requested month or deterministically falls back to latest', async () => {
  const april = makeWorkforceFixture('April 2026', 18);
  const may = makeWorkforceFixture('May 2026', 19);
  const calls = installRoutes(routeMap('workforce', [april, may]));

  const fallback = await loadWorkforceDataSet({ month: 'March 2026' });
  assert.deepEqual(fallback.months, ['April 2026', 'May 2026']);
  assert.equal(fallback.latest, 'May 2026');
  assert.equal(fallback.requestedMonth, 'March 2026');
  assert.equal(fallback.effectiveMonth, 'May 2026');
  assert.equal(fallback.fallback, true);
  assert.deepEqual(Object.keys(fallback.dataByMonth), ['May 2026']);
  assert.deepEqual(fallback.gaps, []);

  const defaultLatest = await loadWorkforceDataSet();
  assert.equal(defaultLatest.requestedMonth, null);
  assert.equal(defaultLatest.effectiveMonth, 'May 2026');
  assert.equal(defaultLatest.fallback, false);
  assert.equal(calls.filter((call) => call.url === may.entry.snapshot.url).length, 1);
  assert.equal(calls.some((call) => call.url === april.entry.snapshot.url), false);
  assert.equal(calls.every((call) => call.url.startsWith('/data/v2/')), true);
});
