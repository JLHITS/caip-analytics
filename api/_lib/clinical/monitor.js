import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { markNotified, raiseAlert } from '../alerts.js';
import { emailAdministrators } from '../adminEmails.js';
import { recordAction } from '../auditLog.js';
import { today } from '../reportMaker/dates.js';
import { change, currentSql } from './store.js';
import { ensure, trusted } from './rules.js';

async function inspect(url, fetchImpl) {
  ensure(trusted(url), 'Choose a public guidance page.');
  try {
    const response = await fetchImpl(url, {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(8500),
      headers: { Accept: 'text/html', 'User-Agent': 'CAIP guidance monitor (+https://caip.app)' },
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw new Error();
    let bytes = 0;
    const parts = [];
    for await (const part of response.body) {
      if ((bytes += part.length) > 2200000) throw new Error();
      parts.push(part);
    }
    const $ = load(Buffer.concat(parts).toString('utf8'));
    $('script,style,nav,form,aside,footer,header,svg,noscript,.govuk-breadcrumbs,[hidden]').remove();
    const article = $('main').first().length ? $('main').first() : $('article').first();
    const text = article.text().replace(/\s+/g, ' ').trim();
    if (text.length < 150 || /captcha|access denied|verify you are human/i.test(text)) throw new Error();
    const links = article
      .find('a[href]')
      .map((_, el) => $(el).attr('href').split(/[?#]/)[0])
      .get()
      .sort();
    const digest = createHash('sha256')
      .update(JSON.stringify([text, links]))
      .digest('hex');
    const title = $('h1').first().text().trim().slice(0, 160) || $('title').text().trim().slice(0, 160);
    return { url, title, digest };
  } catch {
    return { url, error: 'Could not verify this guidance page.' };
  }
}
export const observe = (body, fetchImpl = fetch) => Promise.all(body.sources.map((u) => inspect(u, fetchImpl)));

export async function monitorOne(db, row, { fetchImpl = fetch, notify = emailAdministrators, actor = null } = {}) {
  const { topic, revision } = row;
  const observed = await observe(row.body, fetchImpl);
  const failed = observed.some((s) => !s.digest);
  const outcome = await change(db, actor, topic, revision, null, async (tx, latest) => {
    const changed =
      latest.state === 'approved' &&
      observed.some((s, i) => s.digest && s.digest !== latest.baseline?.[i]?.digest);
    const stale = Date.now() - new Date(latest.checked_at).getTime() >= 48 * 3600000;
    const reason =
      latest.body.until < today()
        ? 'Review deadline reached'
        : changed
          ? 'Source content changed'
          : failed && stale
            ? 'No verified source check in 48 hours'
            : null;
    const stop = latest.state === 'approved' && !!reason;
    if (stop)
      await recordAction(tx, null, 'Clinical knowledge • automatic suspension', topic, { revision, reason });
    return (
      await tx.query(
        `UPDATE app.clinical_definitions SET observation=$3::jsonb,
      checked_at=CASE WHEN $4 THEN checked_at ELSE now() END,
      state=CASE WHEN $5 THEN 'suspended' ELSE state END,reason=CASE WHEN $5 THEN $6 ELSE reason END
      WHERE topic=$1 AND revision=$2 RETURNING *`,
        [topic, revision, JSON.stringify(observed), failed, stop, reason],
      )
    ).rows[0];
  });
  if (outcome.state === 'suspended') {
    const key = 'clinical:' + topic;
    const message =
      outcome.body.title + ' v' + revision + ' • ' + outcome.reason + '. Clinical report generation is on hold.';
    if (await raiseAlert(db, { key, level: 'critical', message })) {
      const sent = await notify(db, {
        subject: 'CAIP clinical definition suspended',
        tone: 'critical',
        paragraphs: [
          message,
          'Review the guidance, recheck the local code sets and approve a new version before use.',
        ],
        link: { section: 'clinical-knowledge', text: 'Review clinical knowledge' },
      });
      if (sent) await markNotified(db, [key]);
    }
  }
  return outcome;
}

export async function monitor(db, options = {}) {
  const { rows } = await db.query(`SELECT * FROM (${currentSql}) d WHERE state='approved'
    OR (state='suspended' AND EXISTS (SELECT 1 FROM app.alerts WHERE key='clinical:'||d.topic AND notified_at IS NULL AND resolved_at IS NULL))
    ORDER BY checked_at NULLS FIRST LIMIT 36`);
  const results = [];
  for (let i = 0; i < rows.length; i += 3) {
    results.push(...(await Promise.allSettled(rows.slice(i, i + 3).map((row) => monitorOne(db, row, options)))));
  }
  if (results.some((r) => r.status === 'rejected'))
    throw new Error('One or more clinical source checks could not be saved.');
  return rows.length
    ? { checked: rows.length, suspended: results.filter((r) => r.value.state === 'suspended').length }
    : { idle: true };
}
