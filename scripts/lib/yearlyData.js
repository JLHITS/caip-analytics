// The national data that comes once a year or less: QOF results, deprivation
// scores and what each workforce column means. Somebody prepares it and adds it
// to src/assets, and the next production deployment brings it in from there.
// docs/QOF_COMPASS.md says how to add a year of QOF results.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseWorkforceDefinitionsWorkbook } from '../../api/_lib/national/parsers.js';
import { parseDeprivation, parseQofYear } from '../../api/_lib/national/qof.js';
import {
  importDeprivation, importQofYear, publishRelease, readCurrentRelease, saveWorkforceDefinitions,
} from '../../api/_lib/national/store.js';
import { summarizeRoleMapping } from '../../src/utils/workforceParser.js';

const text = (folder, name) => readFileSync(join(folder, name), 'utf8');
const namesIn = (folder, pattern) => readdirSync(folder).sort().flatMap((name) => pattern.exec(name) || []);

async function loadDefinitions(db, folder, { compress }) {
  const [name] = namesIn(folder, /^.+\.xlsx$/i);
  await saveWorkforceDefinitions(db, {
    sourceFile: name,
    mapping: summarizeRoleMapping(),
    ...parseWorkforceDefinitionsWorkbook(readFileSync(join(folder, name))),
  }, { compress });
}

async function loadDeprivation(db, folder, { replace, log }) {
  // The newest edition, such as imd2025 from practice-deprivation-imd2025.csv.
  const edition = namesIn(folder, /(?<=^practice-deprivation-).+(?=\.csv$)/).at(-1);
  const { rows: [held] } = await db.query('SELECT edition FROM national.practice_deprivation LIMIT 1');
  if (held?.edition === edition && !replace) return;
  await importDeprivation(db, parseDeprivation(text(folder, `practice-deprivation-${edition}.csv`)), { edition });
  log(`Deprivation scores: ${edition}`);
}

/** Returns whether any year was new or had changed. */
async function loadQofResults(db, folder, { importedBy, replace, log }) {
  const { rows } = await db.query('SELECT year, details FROM national.qof_years');
  const held = new Map(rows.map((row) => [row.year, row.details]));
  let changed = false;
  for (const year of namesIn(folder, /(?<=^qof-results-).+(?=\.meta\.json$)/)) {
    const details = JSON.parse(text(folder, `qof-results-${year}.meta.json`));
    if (isDeepStrictEqual(held.get(year), details) && !replace) continue;
    await importQofYear(db, parseQofYear(text(folder, `qof-results-${year}.csv`), details), { importedBy });
    log(`QOF ${year}: ${details.practices} practices`);
    changed = true;
  }
  return changed;
}

/**
 * Bring in whatever has changed. New QOF results go on the dashboards at once,
 * beside the month already showing, instead of waiting for the next one.
 */
export async function updateYearlyData(db, assets, { importedBy, compress, replace = false, log = console.log }) {
  const options = { importedBy, compress, replace, log };
  await loadDefinitions(db, join(assets, 'workforce'), options);
  await loadDeprivation(db, join(assets, 'qof'), options);
  const changed = await loadQofResults(db, join(assets, 'qof'), options);

  const release = await readCurrentRelease(db);
  if (!release) return;
  const shown = JSON.parse(release.indexes.qof).years.map(({ sourceSha256 }) => sourceSha256);
  const { rows: newest } = await db.query(
    "SELECT details ->> 'sourceSha256' AS source FROM national.qof_years ORDER BY year DESC LIMIT 2",
  );
  // The second question is for when an earlier attempt loaded them and then failed.
  if (!changed && newest.every(({ source }) => shown.includes(source))) {
    log('No new QOF results.');
    return;
  }
  await publishRelease(db, { throughMonth: release.latestMonth, publishedBy: importedBy, note: 'New QOF results', compress });
  log('The new QOF results are on the dashboards.');
}
