// Loads, publishes and checks the national datasets from the command line.
//
//   npm run national -- load                  import every source file not yet held
//   npm run national -- load --replace        import them all again
//   npm run national -- load --only=telephony,workforce --months=2026-10
//   npm run national -- publish --through=2026-10
//   npm run national -- check                 rebuild every file from its rows and compare
//   npm run national -- status
//   npm run national -- setup --through=2026-10   load, then publish if nothing is yet
//
// The source files are in src/assets, where the months up to October 2026 were
// collected by hand. Later months arrive through the admin portal and are never
// added there. This command is for setting up a new database from scratch.
//
// DATABASE_URL says which database. `--cache=DIR` keeps compressed files between
// runs, because compressing the full history takes several minutes.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { monthLabelToIso } from '../src/data/appointmentTrendSchema.js';
import { inferMonthFromFilename, summarizeRoleMapping } from '../src/utils/workforceParser.js';
import { databaseUrl } from '../api/_lib/db/client.js';
import { buildMonthFiles, compressText } from '../api/_lib/national/files.js';
import {
  parseAppointmentsWorkbook,
  parseOnlineConsultationsWorkbook,
  parsePopulationCsv,
  parseTelephonyWorkbook,
  parseWorkforceCsv,
  parseWorkforceDefinitionsWorkbook,
} from '../api/_lib/national/parsers.js';
import { parseDeprivation, parseQofYear } from '../api/_lib/national/qof.js';
import {
  importDeprivation,
  importMonth,
  importPopulation,
  importQofYear,
  listMonths,
  listReleases,
  publishRelease,
  readSnapshot,
  saveWorkforceDefinitions,
} from '../api/_lib/national/store.js';
import { openDatabase } from './lib/localDatabase.js';
import { populationMonthFromFilename } from './lib/populationFiles.js';

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets');
const IMPORTED_BY = 'command line';

// Population first: telephony takes its list sizes from it.
const SOURCES = [
  {
    dataset: 'population',
    folder: 'population',
    extension: '.csv',
    // The name decides the month: PracPopFeb26.csv holds March's extract, because
    // February's was never collected, and February telephony has always used it.
    parse: (buffer, fileName) => ({
      ...parsePopulationCsv(buffer.toString('utf8')),
      dataMonth: populationMonthFromFilename(fileName),
    }),
  },
  { dataset: 'telephony', folder: 'telephony', extension: '.xlsx', parse: parseTelephonyWorkbook },
  { dataset: 'online-consultations', folder: 'oc', extension: '.xlsx', parse: parseOnlineConsultationsWorkbook },
  {
    dataset: 'workforce',
    folder: 'workforce',
    extension: '.csv',
    parse: (buffer, fileName) => parseWorkforceCsv(buffer.toString('utf8'), inferMonthFromFilename(fileName)),
  },
  { dataset: 'appointments', folder: 'appt', extension: '.xlsx', parse: parseAppointmentsWorkbook },
];

const option = (name) => {
  const found = process.argv.find((argument) => argument === `--${name}` || argument.startsWith(`--${name}=`));
  if (!found) return null;
  return found.includes('=') ? found.slice(found.indexOf('=') + 1) : true;
};
const list = (name) => (option(name) ? String(option(name)).split(',').map((item) => item.trim()) : null);

// Saves opening every workbook when only one month is wanted. Files named some
// other way are opened to find out.
const MONTH_IN_NAME = /(January|February|March|April|May|June|July|August|September|October|November|December)[ _-]+(\d{4})/;
const monthInName = (fileName) => {
  const match = MONTH_IN_NAME.exec(fileName);
  return match ? monthLabelToIso(`${match[1]} ${match[2]}`) : null;
};

const filesIn = (folder, extension) => readdirSync(join(ASSETS, folder))
  .filter((name) => name.toLowerCase().endsWith(extension))
  .map((fileName) => ({ fileName, path: join(ASSETS, folder, fileName) }));

const describeSource = (fileName, buffer) => ({
  fileName,
  url: null,
  sha256: createHash('sha256').update(buffer).digest('hex'),
  bytes: buffer.length,
});

/** Compression that remembers its results between runs, when `--cache` is given. */
function compressor() {
  const directory = option('cache');
  if (!directory) return compressText;
  mkdirSync(directory, { recursive: true });
  return async (text) => {
    const path = join(directory, `${createHash('sha256').update(text).digest('hex')}.br`);
    if (existsSync(path)) return readFileSync(path);
    const content = await compressText(text);
    writeFileSync(path, content);
    return content;
  };
}

/** Run `work` on every item, a few at a time, and stop at the first failure. */
async function inParallel(items, limit, work) {
  const waiting = [...items];
  await Promise.all(Array.from({ length: limit }, async () => {
    while (waiting.length > 0) {
      try {
        await work(waiting.shift());
      } catch (error) {
        waiting.length = 0;
        throw error;
      }
    }
  }));
}

async function load(db) {
  const only = list('only');
  const months = list('months');
  const compress = compressor();
  const held = new Map((await listMonths(db)).map((row) => [`${row.dataset} ${row.source_sha256}`, row.ready]));
  const wanted = (dataset) => !only || only.includes(dataset);

  for (const source of SOURCES.filter(({ dataset }) => wanted(dataset))) {
    // Nearly all the time goes on compression, which uses every processor.
    await inParallel(filesIn(source.folder, source.extension), availableParallelism(), async ({ fileName, path }) => {
      const named = monthInName(fileName);
      if (months && named && !months.includes(named)) return;
      const buffer = readFileSync(path);
      const origin = describeSource(fileName, buffer);
      if (!option('replace') && held.get(`${source.dataset} ${origin.sha256}`)) return;
      const started = Date.now();
      const monthData = source.parse(buffer, fileName);
      const month = monthLabelToIso(monthData.dataMonth);
      if (months && !months.includes(month)) return;
      const details = { source: origin, importedBy: IMPORTED_BY, compress };
      const result = source.dataset === 'population'
        ? await importPopulation(db, { month, practices: monthData.practices, ...details })
        : await importMonth(db, { dataset: source.dataset, monthData, ...details });
      console.log(`${source.dataset} ${month}: ${result.practices} practices in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    });
  }

  if (wanted('workforce')) {
    const [definitions] = filesIn('workforce', '.xlsx');
    await saveWorkforceDefinitions(db, {
      generatedAt: new Date().toISOString(),
      sourceFile: definitions.fileName,
      mapping: summarizeRoleMapping(),
      ...parseWorkforceDefinitionsWorkbook(readFileSync(definitions.path)),
    }, { compress });
    console.log('workforce: column definitions');
  }

  if (wanted('qof')) {
    for (const { fileName, path } of filesIn('qof', '.meta.json')) {
      const details = JSON.parse(readFileSync(path, 'utf8'));
      const csv = readFileSync(path.replace(/\.meta\.json$/, '.csv'), 'utf8');
      await importQofYear(db, parseQofYear(csv, details), { importedBy: IMPORTED_BY });
      console.log(`qof ${details.year}: ${details.practices} practices from ${fileName}`);
    }
    const deprivation = filesIn('qof', '.csv').filter(({ fileName }) => fileName.startsWith('practice-deprivation-')).at(-1);
    const edition = /practice-deprivation-(.+)\.csv$/.exec(deprivation.fileName)[1];
    await importDeprivation(db, parseDeprivation(readFileSync(deprivation.path, 'utf8')), { edition });
    console.log(`qof: deprivation scores (${edition})`);
  }
}

async function publish(db) {
  const throughMonth = option('through');
  if (!/^\d{4}-\d{2}$/.test(String(throughMonth))) throw new Error('Say which month to publish, such as --through=2026-10.');
  const release = await publishRelease(db, {
    throughMonth, publishedBy: IMPORTED_BY, note: String(option('note') || ''), compress: compressor(),
  });
  console.log(`Release ${release.id} is now current: every dataset up to ${release.latestMonth}.`);
}

/** Rebuild each month's files from its rows and compare them with what is published. */
async function check(db) {
  let problems = 0;
  const only = list('only');
  for (const { dataset, month } of await listMonths(db)) {
    if (dataset === 'population' || (only && !only.includes(dataset))) continue;
    const { files } = buildMonthFiles(dataset, await readSnapshot(db, dataset, month));
    const { rows } = await db.query(
      'SELECT path FROM national.files WHERE path = ANY($1::text[])',
      [files.map((file) => file.path)],
    );
    if (rows.length !== files.length) {
      problems += 1;
      console.error(`${dataset} ${month}: its files do not match its rows.`);
    }
  }
  if (problems > 0) throw new Error(`${problems} month(s) need importing again.`);
  console.log('Every month matches its published files.');
}

async function status(db) {
  const months = await listMonths(db);
  for (const dataset of SOURCES.map((source) => source.dataset)) {
    const held = months.filter((row) => row.dataset === dataset);
    const waiting = held.filter((row) => !row.published).map((row) => row.month);
    console.log(
      `${dataset.padEnd(21)}${held.length} months, ${held[0]?.month ?? '-'} to ${held.at(-1)?.month ?? '-'}`
      + `${waiting.length > 0 ? `; not published: ${waiting.join(', ')}` : ''}`,
    );
  }
  const [current] = (await listReleases(db)).filter((release) => release.is_current);
  console.log(current ? `Current release: ${current.id}, up to ${current.latest_month}.` : 'Nothing is published yet.');
}

/** For a database that has just been created. */
async function setup(db) {
  await load(db);
  const releases = await listReleases(db, { limit: 1 });
  if (releases.length > 0) console.log('A release is already published, so this one was left alone.');
  else await publish(db);
  await status(db);
}

const COMMANDS = { load, publish, check, status, setup };

async function main() {
  const command = COMMANDS[process.argv[2]];
  if (!command) throw new Error(`Choose one of: ${Object.keys(COMMANDS).join(', ')}.`);
  if (!databaseUrl()) throw new Error('Set DATABASE_URL first.');
  const db = await openDatabase(databaseUrl());
  try {
    await command(db);
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
