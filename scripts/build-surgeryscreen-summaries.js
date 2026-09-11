/**
 * Build the SurgeryScreen practice summaries (public/surgeryscreen/v1/).
 *
 * Only practices listed in SURGERYSCREEN_PRACTICES get a file — ODS practice
 * codes and/or PCN codes (a PCN code enables all its practices), separated by
 * commas or spaces, e.g. "C82040, C84086" or "U12563". Set it in Vercel's
 * environment variables; it takes effect on the next deploy, which is also
 * when monthly data changes. Local override: --practices=C82040,U12563
 *
 * Reads the latest committed v2 artifacts, so it needs no network and runs in
 * well under a second. Never fails the caip build: problems are logged and the
 * index records them.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import {
  SURGERYSCREEN_INDEX_SCHEMA,
  SURGERYSCREEN_SUMMARY_VERSION,
  buildNationalRankings,
  buildPracticeSummary,
  parseEnabledCodes,
  resolveEnabledPractices,
} from './lib/surgeryScreenSummaries.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const outRoot = join(publicDir, 'surgeryscreen');
const outDir = join(outRoot, 'v1');

const readJson = (urlPath) => JSON.parse(
  readFileSync(join(publicDir, urlPath.replace(/^\//, '')), 'utf8'),
);

/** The latest month's artifact (trend or snapshot) for a v2 dataset. */
function latestArtifact(dataset, kind) {
  const index = readJson(`/data/v2/${dataset}/index.json`);
  const entry = index.months?.find((m) => m.id === index.latest);
  if (!entry?.[kind]?.url) throw new Error(`${dataset}: no ${kind} for latest month ${index.latest}`);
  return { month: index.latest, artifact: readJson(entry[kind].url) };
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const argSetting = process.argv.find((arg) => arg.startsWith('--practices='));
  const setting = argSetting ? argSetting.slice('--practices='.length) : process.env.SURGERYSCREEN_PRACTICES ?? '';
  const codes = parseEnabledCodes(setting);
  const generatedAt = new Date().toISOString();

  // Start clean, so a practice removed from the setting loses its file.
  rmSync(outRoot, { recursive: true, force: true });

  const index = {
    schema: SURGERYSCREEN_INDEX_SCHEMA,
    version: SURGERYSCREEN_SUMMARY_VERSION,
    generatedAt,
    practices: [],
    notFound: [],
    invalid: codes.invalid,
  };

  if (codes.practices.length === 0 && codes.pcns.length === 0) {
    writeJson(join(outDir, 'index.json'), index);
    console.log('SurgeryScreen summaries: SURGERYSCREEN_PRACTICES is empty — none built.');
    return;
  }

  const appointments = latestArtifact('appointments', 'trend');
  const telephony = latestArtifact('telephony', 'trend');
  const onlineConsultations = latestArtifact('online-consultations', 'trend');
  const workforce = latestArtifact('workforce', 'snapshot');
  const workforceByOds = new Map(
    (workforce.artifact.practices || []).map((practice) => [practice.odsCode, practice]),
  );

  // Practice → PCN, from every dataset (a practice can be missing from one).
  const pcnByPractice = new Map();
  const addPcns = (records) => Object.entries(records || {}).forEach(([ods, record]) => {
    if (!pcnByPractice.has(ods) || !pcnByPractice.get(ods)) pcnByPractice.set(ods, String(record[0] || ''));
  });
  workforceByOds.forEach((practice, ods) => pcnByPractice.set(ods, practice.pcnCode || ''));
  addPcns(appointments.artifact.records);
  addPcns(telephony.artifact.records);
  addPcns(onlineConsultations.artifact.records);

  const resolved = resolveEnabledPractices(codes, pcnByPractice);
  index.notFound = [...resolved.missing, ...resolved.emptyPcns];

  const summarise = (odsCode) => buildPracticeSummary(odsCode, {
    appointments: { month: appointments.month, record: appointments.artifact.records[odsCode] },
    telephony: { month: telephony.month, record: telephony.artifact.records[odsCode] },
    onlineConsultations: {
      month: onlineConsultations.month,
      record: onlineConsultations.artifact.records[odsCode],
    },
    workforce: { month: workforce.month, practice: workforceByOds.get(odsCode) },
    names: { pcnCode: pcnByPractice.get(odsCode) || null },
  }, generatedAt);

  // Every practice in England is summarised for the national rankings; only
  // enabled practices get a file.
  const allSummaries = new Map([...pcnByPractice.keys()].map((odsCode) => [odsCode, summarise(odsCode)]));
  const rankings = buildNationalRankings([...allSummaries.values()]);
  index.nationalPractices = allSummaries.size;

  resolved.odsCodes.forEach((odsCode) => {
    const summary = {
      ...allSummaries.get(odsCode),
      national: { area: 'England', rankings: rankings.get(odsCode) || {} },
    };
    writeJson(join(outDir, 'practices', `${odsCode}.json`), summary);
    index.practices.push({
      odsCode,
      practiceName: summary.practiceName,
      pcnName: summary.pcnName,
      latestMonth: summary.latestMonth,
    });
  });

  writeJson(join(outDir, 'index.json'), index);
  console.log(
    `SurgeryScreen summaries: built ${index.practices.length} practice file(s)`
    + (index.notFound.length ? `; not found in the data: ${index.notFound.join(', ')}` : '')
    + (index.invalid.length ? `; not valid codes: ${index.invalid.join(', ')}` : ''),
  );
}

try {
  main();
} catch (error) {
  // Never block a caip deploy over SurgeryScreen: log it and ship without summaries.
  console.error(`SurgeryScreen summaries were not built: ${error.message}`);
}
