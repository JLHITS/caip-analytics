// /api/admin/national-data  The national datasets: what is held, what is due and
// what is being brought in.
//   GET   everything the portal shows
//   POST  { action, … }, one of the ACTIONS below

import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { recordAction } from '../_lib/auditLog.js';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { listMonths, listReleases, restoreRelease } from '../_lib/national/store.js';
import { datasetForFileName, datasetName, monthInText, plainFileName } from '../_lib/releases/datasets.js';
import { NhsSiteError, nhsAddress } from '../_lib/releases/nhsSite.js';
import {
  RunError, advanceRun, cancelRun, listRuns, openRun, publishRun, publishedMonth, readRun, retryFile, showCurrentRelease,
} from '../_lib/releases/runs.js';
import { lookForData, nextMonth, readPublications, saveFileLink, wakeScheduledCheck } from '../_lib/releases/watch.js';
import { readSettings } from '../_lib/settings.js';

async function readState(db) {
  const month = await nextMonth(db);
  const [latestMonth, publications, runs, releases, months, settings] = await Promise.all([
    publishedMonth(db), month ? readPublications(db, month) : [], listRuns(db), listReleases(db, { limit: 12 }), listMonths(db), readSettings(db),
  ]);
  return {
    latestMonth,
    nextMonth: month,
    publications,
    runs,
    releases: releases.map((release) => ({
      id: release.id, month: release.latest_month, note: release.note, publishedAt: release.published_at,
      publishedBy: release.published_by, isCurrent: release.is_current,
    })),
    months: months.map((row) => ({
      dataset: row.dataset, month: row.month, practices: row.practices, fileName: row.source_file, url: row.source_url,
      bytes: Number(row.source_bytes), importedAt: row.imported_at, importedBy: row.imported_by, isPublished: row.published,
    })),
    fetchAutomatically: settings.fetchAutomatically,
    publishAutomatically: settings.publishAutomatically,
  };
}

/** Save where files are, each recognised by the name NHS England gave it. */
async function addLinks(db, month, urls) {
  const files = urls.map((value) => {
    const { href, hostname, pathname } = nhsAddress(value);
    const fileName = decodeURIComponent(pathname.split('/').at(-1));
    if (hostname !== 'files.digital.nhs.uk') {
      throw new RunError('Use the link to the file itself, which starts https://files.digital.nhs.uk/. Right-click it on NHS England’s page to copy it.');
    }
    const dataset = datasetForFileName(fileName);
    if (!dataset) throw new RunError(`CAIP does not recognise ${fileName} as one of the files it needs.`);
    const named = monthInText(plainFileName(fileName));
    if (named && named !== month) throw new RunError(`${fileName} is for ${isoMonthToLabel(named)}, not ${isoMonthToLabel(month)}.`);
    return { dataset, month, url: href, fileName };
  });
  for (const file of files) await saveFileLink(db, file);
  return `Added ${files.map(({ dataset }) => datasetName(dataset).toLowerCase()).join(', ')}.`;
}

const ACTIONS = {
  // Look at GOV.UK and NHS England's website now.
  async check(db) {
    await lookForData(db, await nextMonth(db), { force: true });
  },

  async links(db, { urls }) {
    const wanted = (Array.isArray(urls) ? urls : []).map((url) => String(url).trim()).filter(Boolean).slice(0, 10);
    if (wanted.length === 0) throw new RunError('Paste at least one link.');
    return { message: await addLinks(db, await nextMonth(db), wanted) };
  },

  // Start bringing in the next month. `advance` then does the work, a file at a time.
  async fetch(db, _, admin) {
    const month = await nextMonth(db);
    const missing = (await readPublications(db, month)).filter(({ fileUrl }) => !fileUrl);
    if (missing.length > 0) {
      throw new RunError(`Nothing can be fetched until every dataset has a file. Still missing: ${missing.map(({ dataset }) => datasetName(dataset).toLowerCase()).join(', ')}.`, 409);
    }
    const runId = await openRun(db, { month, trigger: 'manual', startedBy: admin.email });
    await recordAction(db, admin, 'Started fetching national data', isoMonthToLabel(month));
    return { runId };
  },

  async advance(db, { runId }, admin) {
    const step = await advanceRun(db, runId, { by: admin.email });
    return { step, run: await readRun(db, runId) };
  },

  async retry(db, { runId, dataset }) {
    await retryFile(db, runId, dataset);
  },

  async publish(db, { runId }, admin) {
    await publishRun(db, runId, { admin });
  },

  async cancel(db, { runId }, admin) {
    const { month } = await cancelRun(db, runId);
    await recordAction(db, admin, 'Cancelled a national data import', isoMonthToLabel(month));
  },

  // Put an earlier release back on the dashboards.
  async restore(db, { releaseId }, admin) {
    const release = await restoreRelease(db, Number(releaseId));
    await showCurrentRelease();
    await recordAction(db, admin, 'Went back to an earlier release', `${isoMonthToLabel(release.latestMonth)} (release ${release.id})`);
  },
};

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') return res.status(200).json(await readState(db));
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'That request is not supported.' });
    }
    const action = Object.hasOwn(ACTIONS, req.body?.action) ? ACTIONS[req.body.action] : null;
    if (!action) return res.status(400).json({ error: 'That action is not supported.' });
    const result = await action(db, req.body, admin);
    await wakeScheduledCheck();
    return res.status(200).json(result || {});
  } catch (error) {
    if (error instanceof RunError) return res.status(error.status).json({ error: error.message });
    if (error instanceof NhsSiteError) return res.status(400).json({ error: error.message });
    console.error('National data request failed:', error);
    return res.status(500).json({ error: `That did not work. ${error.message}` });
  }
}
