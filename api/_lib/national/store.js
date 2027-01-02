// Keeps the national datasets in the database and publishes them.
//
// Importing a month saves its rows and builds its files. Nobody sees it until
// `publishRelease` writes a new index for every dataset and makes them current in
// one step, so the dashboards never show one dataset a month ahead of another.

import { insertRows } from '../db/bulkInsert.js';
import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import {
  buildFile,
  buildManifest,
  buildMonthFiles,
  buildMonthlyIndex,
  buildSnapshot,
  compressText,
  monthOf,
  monthlyManifestEntry,
  sha256,
} from './files.js';
import { buildQofFiles, qofManifestEntry, withPointsTotal } from './qof.js';
import {
  DASHBOARD_DATASETS,
  DETAIL_COLUMNS,
  dateToMonth,
  detailsOf,
  monthToDate,
  recordsFor,
} from './records.js';

export const PRACTICE_LIST_SCHEMA_ID = 'caip.app/practice-list';
export const WORKFORCE_DEFINITIONS_PATH = 'workforce-definitions.json';
const PRACTICE_LIST_LAYOUT = Object.freeze(['odsCode', 'postcode', 'listSize']);

// Files ------------------------------------------------------------------------------

/** Save files that are not already held. Returns how many were new. */
export async function saveFiles(db, dataset, month, files, { compress = compressText } = {}) {
  const { rows } = await db.query(
    'SELECT path FROM national.files WHERE path = ANY($1::text[])',
    [files.map((file) => file.path)],
  );
  const held = new Set(rows.map((row) => row.path));
  const added = files.filter((file) => !held.has(file.path));
  const compressed = await Promise.all(added.map((file) => compress(file.text, file)));
  for (const [index, file] of added.entries()) {
    const content = compressed[index];
    await db.query(
      `INSERT INTO national.files (path, dataset, kind, month, sha256, bytes, brotli_bytes, content)
       VALUES ($1, $2, $3, $4, $5, $6, $7, decode($8, 'base64'))
       ON CONFLICT (path) DO NOTHING`,
      [
        file.path, dataset, file.kind, month && monthToDate(month), file.sha256,
        new TextEncoder().encode(file.text).length, content.length, content.toString('base64'),
      ],
    );
  }
  return added.length;
}

/** A published file, still compressed, or null. */
export async function readFile(db, path) {
  // As base64 text: bytea would arrive as hex, half as long again.
  const { rows: [row] } = await db.query(
    `SELECT sha256, bytes, translate(encode(content, 'base64'), E'\\n', '') AS content
     FROM national.files WHERE path = $1`,
    [path],
  );
  return row || null;
}

/** The explanations of each workforce column. One file, replaced in place if it has changed. */
export async function saveWorkforceDefinitions(db, definitions, { compress = compressText } = {}) {
  const text = JSON.stringify(definitions);
  const content = await compress(text, { path: WORKFORCE_DEFINITIONS_PATH });
  await db.query(
    `INSERT INTO national.files (path, dataset, kind, sha256, bytes, brotli_bytes, content)
     VALUES ($1, 'workforce', 'definitions', $2, $3, $4, decode($5, 'base64'))
     ON CONFLICT (path) DO UPDATE SET
       sha256 = excluded.sha256, bytes = excluded.bytes,
       brotli_bytes = excluded.brotli_bytes, content = excluded.content, created_at = now()
     WHERE files.sha256 <> excluded.sha256`,
    [
      WORKFORCE_DEFINITIONS_PATH, sha256(text), new TextEncoder().encode(text).length,
      content.length, content.toString('base64'),
    ],
  );
}

// Practice-level rows ------------------------------------------------------------------

async function saveDetails(tx, practices) {
  const distinct = new Map();
  const fingerprints = practices.map((practice) => {
    const details = detailsOf(practice);
    distinct.set(details.fingerprint, details);
    return details.fingerprint;
  });
  await insertRows(
    tx,
    'national.practice_details',
    [{ name: 'fingerprint', type: 'uuid' }, ...DETAIL_COLUMNS.map((name) => ({ name, type: 'text' }))],
    // In the same order every time, so that two imports at once cannot each hold
    // a row the other is waiting for.
    [...distinct.values()]
      .sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : 1))
      .map((details) => [details.fingerprint, ...details.values]),
    'ON CONFLICT (fingerprint) DO NOTHING',
  );
  const { rows } = await tx.query(
    'SELECT id, fingerprint FROM national.practice_details WHERE fingerprint = ANY($1::uuid[])',
    [[...distinct.keys()]],
  );
  const ids = new Map(rows.map((row) => [row.fingerprint, row.id]));
  return fingerprints.map((fingerprint) => ids.get(fingerprint));
}

async function recordMonth(tx, { dataset, month, practices, nationalTotals = null, source, importedBy }) {
  await tx.query(
    `INSERT INTO national.dataset_months
       (dataset, month, practices, national_totals, source_file, source_url, source_sha256, source_bytes, imported_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (dataset, month) DO UPDATE SET
       practices = excluded.practices, national_totals = excluded.national_totals,
       source_file = excluded.source_file, source_url = excluded.source_url,
       source_sha256 = excluded.source_sha256, source_bytes = excluded.source_bytes,
       imported_by = excluded.imported_by, imported_at = now(), index_entry = NULL`,
    [
      dataset, monthToDate(month), practices, nationalTotals && JSON.stringify(nationalTotals),
      source.fileName, source.url || null, source.sha256, source.bytes, importedBy,
    ],
  );
}

/** Read one month back exactly as it was imported, or null if it is not held. */
export async function readSnapshot(db, dataset, month) {
  const records = recordsFor(dataset);
  const date = monthToDate(month);
  const { rows: [held] } = await db.query(
    'SELECT national_totals FROM national.dataset_months WHERE dataset = $1 AND month = $2',
    [dataset, date],
  );
  if (!held) return null;
  const columns = [
    ...DETAIL_COLUMNS.map((name) => `details.${name}`),
    ...records.columns.map((column) => `figures.${column.name}`),
  ];
  const { rows } = await db.query(
    `SELECT ${columns.join(', ')}
     FROM ${records.table} figures
     JOIN national.practice_details details ON details.id = figures.details_id
     WHERE figures.month = $1
     ORDER BY figures.position`,
    [date],
  );
  return records.toSnapshot({ month, national: held.national_totals, rows });
}

/**
 * Save one month of a dashboard dataset and build its files. Importing a month
 * again replaces it. Everything happens or nothing does.
 */
export async function importMonth(db, {
  dataset, monthData, source, importedBy, compress,
}) {
  const records = recordsFor(dataset);
  const month = monthOf(monthData);
  const enrichment = dataset === 'telephony'
    ? { populationByOds: await listSizesFor(db, month) }
    : {};
  const snapshot = buildSnapshot(dataset, monthData, enrichment);
  records.check?.(snapshot);
  const date = monthToDate(month);

  const built = await db.transaction(async (tx) => {
    await tx.query(`DELETE FROM ${records.table} WHERE month = $1`, [date]);
    const detailIds = await saveDetails(tx, snapshot.practices);
    await insertRows(
      tx,
      records.table,
      [
        { name: 'ods_code', type: 'text' },
        { name: 'month', type: 'date' },
        { name: 'position', type: 'smallint' },
        { name: 'details_id', type: 'integer' },
        ...records.columns,
      ],
      snapshot.practices.map((practice, position) => [
        practice.odsCode, date, position, detailIds[position],
        ...records.columns.map((column) => column.read(practice)),
      ]),
    );
    await recordMonth(tx, {
      dataset, month, practices: snapshot.practices.length, nationalTotals: snapshot.national, source, importedBy,
    });

    // The proof that nothing was lost: what the database gives back must be what
    // went in, to the last digit. The files are then built from the database's copy.
    const saved = await readSnapshot(tx, dataset, month);
    if (JSON.stringify(saved) !== JSON.stringify(snapshot)) {
      throw new Error(`${isoMonthToLabel(month)} ${dataset} did not read back from the database exactly as published.`);
    }
    return buildMonthFiles(dataset, saved);
  });

  await saveMonthFiles(db, dataset, month, built, { compress });
  return { month, practices: snapshot.practices.length, entry: built.entry, snapshot };
}

// Compressing takes longer than everything else, so it happens outside the
// transaction. Until the index entry is written the month cannot be published.
async function saveMonthFiles(db, dataset, month, { entry, files }, options) {
  await saveFiles(db, dataset, month, files, options);
  await db.query(
    'UPDATE national.dataset_months SET index_entry = $3 WHERE dataset = $1 AND month = $2',
    [dataset, monthToDate(month), JSON.stringify(entry)],
  );
}

// Patient list sizes ---------------------------------------------------------------------

async function listSizesFor(db, month) {
  const { rows } = await db.query(
    'SELECT ods_code, patients FROM national.population WHERE month = $1',
    [monthToDate(month)],
  );
  if (rows.length === 0) {
    throw new Error(
      `Telephony needs the patient list sizes for ${isoMonthToLabel(month)}. Import those first.`,
    );
  }
  return new Map(rows.map((row) => [row.ods_code, row.patients]));
}

/** Save one month of list sizes, and the practice list the lookup box uses. */
export async function importPopulation(db, {
  month, practices, source, importedBy, compress,
}) {
  const date = monthToDate(month);
  const list = {
    schema: PRACTICE_LIST_SCHEMA_ID,
    version: 1,
    month,
    label: isoMonthToLabel(month),
    layout: PRACTICE_LIST_LAYOUT,
    practices: practices
      .map((practice) => [practice.odsCode, practice.postcode, practice.patients])
      .sort((a, b) => a[0].localeCompare(b[0])),
  };
  const { file, descriptor } = buildFile({
    folder: 'population/practices', stem: month, kind: 'practices', value: list, records: practices.length, schemaVersion: 1,
  });
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM national.population WHERE month = $1', [date]);
    await insertRows(
      tx,
      'national.population',
      [
        { name: 'ods_code', type: 'text' },
        { name: 'month', type: 'date' },
        { name: 'postcode', type: 'text' },
        { name: 'patients', type: 'integer' },
      ],
      practices.map((practice) => [practice.odsCode, date, practice.postcode, practice.patients]),
    );
    await recordMonth(tx, { dataset: 'population', month, practices: practices.length, source, importedBy });
  });
  const entry = { id: month, label: list.label, practices: descriptor };
  await saveMonthFiles(db, 'population', month, { entry, files: [file] }, { compress });
  return { month, practices: practices.length, entry };
}

// QOF ------------------------------------------------------------------------------------

const MEASURES = Object.freeze(['numerator', 'denominator', 'pcas', 'points']);

export async function importQofYear(db, { meta, practices }, { importedBy }) {
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO national.qof_years (year, details, imported_by) VALUES ($1, $2, $3)
       ON CONFLICT (year) DO UPDATE SET
         details = excluded.details, imported_by = excluded.imported_by, imported_at = now()`,
      [meta.year, JSON.stringify(meta), importedBy],
    );
    await tx.query('DELETE FROM national.qof_results WHERE year = $1', [meta.year]);
    await insertRows(
      tx,
      'national.qof_results',
      [
        { name: 'ods_code', type: 'text' },
        { name: 'year', type: 'text' },
        { name: 'sub_icb_code', type: 'text' },
        { name: 'list_size', type: 'integer' },
        { name: 'registers', type: 'jsonb' },
        { name: 'cohorts', type: 'jsonb' },
        { name: 'indicators', type: 'jsonb' },
      ],
      [...practices].map(([odsCode, record]) => [
        odsCode, meta.year, record.subIcbCode, record.listSize,
        JSON.stringify(record.registers), JSON.stringify(record.cohorts),
        JSON.stringify(Object.fromEntries(Object.entries(record.indicators).map(
          ([code, indicator]) => [code, MEASURES.map((measure) => indicator[measure])],
        ))),
      ]),
    );
  });
}

export async function importDeprivation(db, scores, { edition }) {
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM national.practice_deprivation');
    await insertRows(
      tx,
      'national.practice_deprivation',
      [
        { name: 'ods_code', type: 'text' },
        { name: 'imd_score', type: 'double precision' },
        { name: 'edition', type: 'text' },
      ],
      [...scores].map(([odsCode, score]) => [odsCode, score, edition]),
    );
  });
}

async function readQofReleases(db) {
  const { rows: years } = await db.query(
    'SELECT year, details FROM national.qof_years ORDER BY year DESC LIMIT 2',
  );
  const releases = [];
  for (const { year, details } of years.reverse()) {
    const { rows } = await db.query(
      `SELECT ods_code, sub_icb_code, list_size, registers, cohorts, indicators
       FROM national.qof_results WHERE year = $1 ORDER BY ods_code`,
      [year],
    );
    releases.push({
      meta: details,
      practices: new Map(rows.map((row) => [row.ods_code, withPointsTotal({
        subIcbCode: row.sub_icb_code,
        listSize: row.list_size,
        registers: row.registers,
        cohorts: row.cohorts,
        indicators: Object.fromEntries(Object.entries(row.indicators).map(([code, values]) => [
          code, Object.fromEntries(MEASURES.map((measure, index) => [measure, values[index]])),
        ])),
      }, details)])),
    });
  }
  return releases;
}

async function buildQof(db, { populationMonth, organisationMonth }) {
  const releases = await readQofReleases(db);
  const { rows: scores } = await db.query('SELECT ods_code, imd_score FROM national.practice_deprivation');
  const { rows: lists } = await db.query(
    'SELECT ods_code, postcode, patients FROM national.population WHERE month = $1',
    [monthToDate(populationMonth)],
  );
  const { rows: organisations } = await db.query(
    `SELECT details.* FROM national.online_consultations figures
     JOIN national.practice_details details ON details.id = figures.details_id
     WHERE figures.month = $1`,
    [monthToDate(organisationMonth)],
  );
  return buildQofFiles({
    releases,
    deprivation: new Map(scores.map((row) => [row.ods_code, row.imd_score])),
    population: {
      month: populationMonth,
      practices: new Map(lists.map((row) => [row.ods_code, { listSize: row.patients, postcode: row.postcode }])),
    },
    organisations: new Map(organisations.map((row) => [row.ods_code, {
      gpName: row.name,
      pcnCode: row.pcn_code,
      pcnName: row.pcn_name,
      subICBCode: row.sub_icb_code,
      subICBName: row.sub_icb_name,
      icbCode: row.icb_code,
      icbName: row.icb_name,
    }])),
  });
}

// Releases -------------------------------------------------------------------------------

/** Every month held, with whether the dashboards are showing it. */
export async function listMonths(db) {
  const { rows } = await db.query(`
    SELECT held.dataset, held.month, held.practices, held.source_file, held.source_url, held.source_sha256,
           held.source_bytes, held.imported_at, held.imported_by, held.index_entry IS NOT NULL AS ready,
           coalesce(held.month <= (current.latest || '-01')::date, false) AS published
    FROM national.dataset_months held
    LEFT JOIN (
      SELECT indexes.dataset, indexes.latest
      FROM national.release_indexes indexes
      JOIN national.releases releases ON releases.id = indexes.release_id AND releases.is_current
      WHERE indexes.dataset <> 'qof'
    ) current ON current.dataset = held.dataset
    ORDER BY held.dataset, held.month
  `);
  return rows.map((row) => ({ ...row, month: dateToMonth(row.month) }));
}

const practiceListIndex = (entry, generatedAt) => ({
  schema: 'caip.app/national-data-index',
  version: 1,
  apiContractVersion: 1,
  dataset: 'population',
  storageSchemas: { practices: { id: PRACTICE_LIST_SCHEMA_ID, version: 1 } },
  generatedAt,
  latest: entry.id,
  label: entry.label,
  practices: entry.practices,
});

/**
 * Put every month up to and including `throughMonth` on the dashboards, for all
 * datasets at once.
 */
export async function publishRelease(db, {
  throughMonth, publishedBy, note = '', generatedAt = new Date().toISOString(), compress,
}) {
  const { rows } = await db.query(
    'SELECT dataset, month, index_entry FROM national.dataset_months WHERE month <= $1 ORDER BY month',
    [monthToDate(throughMonth)],
  );
  const entriesOf = (dataset) => {
    const months = rows.filter((row) => row.dataset === dataset);
    const unfinished = months.filter((row) => !row.index_entry).map((row) => isoMonthToLabel(dateToMonth(row.month)));
    if (unfinished.length > 0) {
      throw new Error(`The ${dataset} files for ${unfinished.join(', ')} were not finished. Import them again.`);
    }
    if (dateToMonth(months.at(-1)?.month || '') !== throughMonth) {
      throw new Error(`${isoMonthToLabel(throughMonth)} ${dataset} data has not been imported yet.`);
    }
    return months.map((row) => row.index_entry);
  };

  const indexes = DASHBOARD_DATASETS.map((dataset) => {
    const index = buildMonthlyIndex(dataset, entriesOf(dataset), generatedAt);
    return { dataset, index, describe: (hash) => monthlyManifestEntry(dataset, index, hash) };
  });

  const population = practiceListIndex(entriesOf('population').at(-1), generatedAt);
  indexes.push({
    dataset: 'population',
    index: population,
    describe: (hash) => ({ index: '/data/v2/population/index.json', indexSha256: hash, latest: population.latest }),
  });

  const qof = await buildQof(db, { populationMonth: throughMonth, organisationMonth: throughMonth });
  await saveFiles(db, 'qof', null, qof.files, { compress });
  const qofIndex = qof.buildIndex(generatedAt);
  indexes.push({ dataset: 'qof', index: qofIndex, describe: (hash) => qofManifestEntry(qofIndex, hash) });

  return db.transaction(async (tx) => {
    await assertNoMonthsLost(tx, indexes);
    await tx.query('UPDATE national.releases SET is_current = false WHERE is_current');
    const { rows: [release] } = await tx.query(
      `INSERT INTO national.releases (latest_month, note, published_at, published_by, is_current)
       VALUES ($1, $2, $3, $4, true) RETURNING id, published_at`,
      [monthToDate(throughMonth), note, generatedAt, publishedBy],
    );
    for (const { dataset, index, describe } of indexes) {
      const text = JSON.stringify(index);
      const hash = sha256(text);
      await tx.query(
        `INSERT INTO national.release_indexes (release_id, dataset, latest, index_json, index_sha256, manifest_entry)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [release.id, dataset, index.latest, text, hash, JSON.stringify(describe(hash))],
      );
    }
    return { id: release.id, latestMonth: throughMonth, publishedAt: release.published_at };
  });
}

// A dashboard must never quietly lose history it was showing yesterday.
async function assertNoMonthsLost(tx, indexes) {
  const { rows } = await tx.query(`
    SELECT indexes.dataset, indexes.index_json
    FROM national.release_indexes indexes
    JOIN national.releases releases ON releases.id = indexes.release_id
    WHERE releases.is_current
  `);
  for (const row of rows) {
    const next = indexes.find((item) => item.dataset === row.dataset)?.index;
    const before = (JSON.parse(row.index_json).months || []).map((entry) => entry.id);
    const after = new Set((next?.months || []).map((entry) => entry.id));
    const lost = before.filter((month) => !after.has(month));
    if (lost.length > 0) {
      throw new Error(
        `Publishing would remove ${lost.map(isoMonthToLabel).join(', ')} from ${row.dataset}. `
        + 'To go back to an earlier month, restore an earlier release instead.',
      );
    }
  }
}

export async function listReleases(db, { limit = 20 } = {}) {
  const { rows } = await db.query(
    `SELECT id, latest_month, note, published_at, published_by, is_current
     FROM national.releases ORDER BY id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((row) => ({ ...row, latest_month: dateToMonth(row.latest_month) }));
}

/** Make an earlier release the one the dashboards show. */
export async function restoreRelease(db, id) {
  return db.transaction(async (tx) => {
    const { rows: [release] } = await tx.query(
      'SELECT id, latest_month FROM national.releases WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!release) throw new Error('That release does not exist.');
    await tx.query('UPDATE national.releases SET is_current = false WHERE is_current');
    await tx.query('UPDATE national.releases SET is_current = true WHERE id = $1', [id]);
    return { id: release.id, latestMonth: dateToMonth(release.latest_month) };
  });
}

/** Everything the dashboards need to know about the current release, or null. */
export async function readCurrentRelease(db) {
  const { rows } = await db.query(`
    SELECT releases.id, releases.latest_month, releases.published_at,
           indexes.dataset, indexes.index_json, indexes.manifest_entry
    FROM national.releases releases
    JOIN national.release_indexes indexes ON indexes.release_id = releases.id
    WHERE releases.is_current
  `);
  if (rows.length === 0) return null;
  const order = [...DASHBOARD_DATASETS, 'qof', 'population'];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.dataset) - order.indexOf(b.dataset));
  return {
    id: rows[0].id,
    latestMonth: dateToMonth(rows[0].latest_month),
    publishedAt: rows[0].published_at.toISOString(),
    indexes: Object.fromEntries(sorted.map((row) => [row.dataset, row.index_json])),
    manifest: JSON.stringify(buildManifest(
      Object.fromEntries(sorted.map((row) => [row.dataset, row.manifest_entry])),
      rows[0].published_at.toISOString(),
    )),
  };
}
