// The files SurgeryScreen's waiting-room displays read: one for each enabled
// practice and an index of them (docs/SURGERYSCREEN_INTEGRATION.md).
//
// They are worked out from the published national data the first time they are
// asked for, then kept until the data or the list of practices changes.

import { invalidateByTag } from '@vercel/functions';
import { getDb } from '../db/client.js';
import { currentRelease, publishedJson } from '../national/published.js';
import { readSettings } from '../settings.js';
import { clearCache, remember } from '../sharedCache.js';
import {
  SURGERYSCREEN_INDEX_SCHEMA,
  SURGERYSCREEN_SUMMARY_VERSION,
  buildNationalRankings,
  buildPracticeSummary,
  parseEnabledCodes,
  resolveEnabledPractices,
} from './summaries.js';

export const SURGERYSCREEN_TAG = 'surgeryscreen';
const KEY = 'surgeryscreen';
const DAY = 24 * 60 * 60;

/** The newest month of a dataset: its compact trend file or its full snapshot. */
async function newest(release, dataset, kind) {
  const index = JSON.parse(release.indexes[dataset]);
  const entry = index.months.find(({ id }) => id === index.latest);
  return { month: index.latest, file: await publishedJson(entry[kind].url) };
}

async function build() {
  const release = await currentRelease();
  const { surgeryScreenPractices } = await readSettings(getDb());
  const codes = parseEnabledCodes(surgeryScreenPractices);
  const index = {
    schema: SURGERYSCREEN_INDEX_SCHEMA,
    version: SURGERYSCREEN_SUMMARY_VERSION,
    generatedAt: release.publishedAt,
    practices: [],
    notFound: [],
    invalid: codes.invalid,
  };
  if (codes.practices.length === 0 && codes.pcns.length === 0) return { index, practices: {} };

  const [appointments, telephony, onlineConsultations, workforce] = await Promise.all([
    newest(release, 'appointments', 'trend'),
    newest(release, 'telephony', 'trend'),
    newest(release, 'online-consultations', 'trend'),
    newest(release, 'workforce', 'snapshot'),
  ]);
  const workforceByOds = new Map(workforce.file.practices.map((practice) => [practice.odsCode, practice]));

  // Practice → PCN, from every dataset (a practice can be missing from one).
  const pcnByPractice = new Map([...workforceByOds].map(([odsCode, practice]) => [odsCode, practice.pcnCode || '']));
  for (const { file } of [appointments, telephony, onlineConsultations]) {
    for (const [odsCode, record] of Object.entries(file.records)) {
      if (!pcnByPractice.get(odsCode)) pcnByPractice.set(odsCode, String(record[0] || ''));
    }
  }
  const enabled = resolveEnabledPractices(codes, pcnByPractice);

  // Every practice in England is summarised, because the rankings compare them
  // all. Only the enabled ones are kept.
  const summaries = new Map([...pcnByPractice].map(([odsCode, pcnCode]) => [odsCode, buildPracticeSummary(odsCode, {
    appointments: { month: appointments.month, record: appointments.file.records[odsCode] },
    telephony: { month: telephony.month, record: telephony.file.records[odsCode] },
    onlineConsultations: { month: onlineConsultations.month, record: onlineConsultations.file.records[odsCode] },
    workforce: { month: workforce.month, practice: workforceByOds.get(odsCode) },
    names: { pcnCode: pcnCode || null },
  }, release.publishedAt)]));
  const rankings = buildNationalRankings([...summaries.values()]);
  const practices = Object.fromEntries(enabled.odsCodes.map((odsCode) => [odsCode, {
    ...summaries.get(odsCode),
    national: { area: 'England', rankings: rankings.get(odsCode) || {} },
  }]));

  return {
    index: {
      ...index,
      notFound: [...enabled.missing, ...enabled.emptyPcns],
      nationalPractices: summaries.size,
      practices: Object.values(practices).map(({ odsCode, practiceName, pcnName, latestMonth }) => (
        { odsCode, practiceName, pcnName, latestMonth }
      )),
    },
    practices,
  };
}

/** `{ index, practices }`, where practices maps each enabled practice code to its summary. */
export const surgeryScreenFiles = () => remember(KEY, DAY, build);

/** Call after publishing national data or changing the list of practices. */
export async function refreshSurgeryScreen() {
  await clearCache(KEY);
  await invalidateByTag(SURGERYSCREEN_TAG).catch((error) => {
    console.warn(`The CDN was not cleared: ${error.message}`);
  });
}
