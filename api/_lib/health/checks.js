// What CAIP checks about its database, and about everything the database needs to
// stay full and the site needs to stay up.
//
// A check says how things stand: `status` (ok, warning, critical, or unknown when
// it cannot tell), a `summary` for an administrator to read and, if something can
// be done about it, `advice`. Those drawn as a meter add `used`, `limit` and
// `reading`. To add a check, write its function and add a line to CHECKS.

import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import { formatBytes, formatDay, formatNumber, formatTime } from '../../../src/components/admin/portal/format.js';
import { CODE_ATTEMPTS } from '../auth/codes.js';
import { JOBS } from '../cron.js';
import { currentRelease } from '../national/published.js';
import { readCurrentRelease } from '../national/store.js';
import { NhsSiteError, REFUSED, tryDownload } from '../releases/nhsSite.js';
import { showCurrentRelease } from '../releases/runs.js';
import { getProviderNames, isEmailConfigured } from '../sendEmail.js';
import { readFault } from './faults.js';

const DAY = 24 * 60 * 60 * 1000;
const WARN_AT = 0.75;
const CRITICAL_AT = 0.9;
const GB = 1024 ** 3;

// What Neon allows and charges: https://neon.com/docs/introduction/plans, December
// 2026. The Free plan has limits and no prices. Paid plans have prices, in dollars,
// and no limits that CAIP could reach.
const FREE = { name: 'Free', storage: GB, computeHours: 100, transfer: 5 * GB };
const LAUNCH = { name: 'Launch', perComputeHour: 0.106, perStoredGb: 0.35 };
const COST_TO_MENTION = 25;

const ADVICE = {
  plan: 'Move to Neon’s Launch plan, which charges only for what is used. In Vercel, open Storage, choose caip-analytics, '
    + 'then Settings and Change Configuration.',
  cost: 'The more hours the database is awake, the more it costs. Vercel’s Storage page shows when that was, on the Usage tab.',
  key: 'Create a new key in Neon, limited to the caip-analytics project, and save it in Vercel as NEON_API_KEY.',
};

const ok = (summary, details) => ({ status: 'ok', summary, ...details });
const warning = (summary, details) => ({ status: 'warning', summary, ...details });
const critical = (summary, details) => ({ status: 'critical', summary, ...details });
const unknown = (summary, details) => ({ status: 'unknown', summary, ...details });

const storedBytes = async (db) => {
  // Neon counts every database in the project, including its own small ones.
  const { rows: [{ bytes }] } = await db.query(
    "SELECT sum(pg_database_size(oid))::bigint AS bytes FROM pg_database WHERE has_database_privilege(oid, 'CONNECT')",
  );
  return bytes;
};

const fullness = (share) => (share >= CRITICAL_AT && 'critical') || (share >= WARN_AT && 'warning') || 'ok';
const hours = (seconds) => seconds / 3600;
const inHours = (value) => `${value.toLocaleString('en-GB', { maximumFractionDigits: value < 10 ? 1 : 0 })} hours`;
const times = (count) => (count === 1 ? 'once' : `${formatNumber(count)} times`);

async function database({ db }) {
  const started = performance.now();
  await db.query('SELECT 1');
  return ok(`Answering in ${Math.round(performance.now() - started)} ms.`);
}

function plan({ plan: { name }, usage, usageProblem, isKeyRefused }) {
  if (isKeyRefused) {
    return warning(`${usageProblem} Compute hours and network transfer are not being watched.`, { advice: ADVICE.key });
  }
  if (usageProblem) return unknown(`Neon’s figures could not be read: ${usageProblem}`);
  if (!usage) return unknown(`${name} plan. CAIP needs a Neon API key to watch compute hours and network transfer.`);
  return ok(`${name} plan. This month’s use is counted until ${formatDay(usage.until)}.`);
}

async function storage({ db, plan: { storage: limit } }) {
  const used = await storedBytes(db);
  if (!limit) return ok(`${formatBytes(used)} stored.`, { used, reading: formatBytes(used) });
  const status = fullness(used / limit);
  return {
    status,
    summary: `${formatBytes(used)} of ${formatBytes(limit)} used. Nothing more can be saved once it is full.`,
    advice: status === 'ok' ? undefined : ADVICE.plan,
    used,
    limit,
    reading: `${formatBytes(used)} of ${formatBytes(limit)}`,
  };
}

/** Where a running total is heading, going by the last few days. Null until there is a day to go by. */
function forecast({ used, earlier, now, until }) {
  if (!earlier) return null;
  const perDay = Math.max(0, used - earlier.used) / ((now - earlier.at) / DAY);
  return { perDay, total: used + perDay * ((until - now) / DAY) };
}

/** Something the plan may allow only so much of each month. Neon suspends the database when it runs out. */
function allowance({ used, limit, earlier, now, until, write }) {
  if (!limit) return ok(`${write(used)} used this month.`, { used, reading: write(used) });
  const ahead = forecast({ used, earlier, now, until });
  const isShort = ahead !== null && ahead.total > limit && used < limit;
  const status = fullness(used / limit);
  return {
    status: status === 'ok' && isShort ? 'warning' : status,
    summary: [
      `${write(used)} of ${write(limit)} used this month.`,
      isShort && `At the rate of the last few days it runs out on ${formatDay(now + ((limit - used) / ahead.perDay) * DAY)}, `
        + 'and the database then stops until the month ends.',
      ahead !== null && !isShort && used < limit && `Heading for about ${write(ahead.total)} by the end of the month.`,
    ].filter(Boolean).join(' '),
    advice: status !== 'ok' || isShort ? ADVICE.plan : undefined,
    used,
    limit,
    reading: `${write(used)} of ${write(limit)}`,
  };
}

const NOT_WATCHED = 'Only Neon knows this, and CAIP could not ask.';

const computeUse = ({ usage, earlier, now }) => ({
  used: hours(usage.computeSeconds), now, until: usage.until,
  earlier: earlier && { at: earlier.at, used: hours(earlier.computeSeconds) },
});

function computeHours(context) {
  if (!context.usage) return unknown(NOT_WATCHED);
  return allowance({ ...computeUse(context), limit: context.plan.computeHours, write: inHours });
}

function networkTransfer({ plan: { transfer: limit }, usage, earlier, now }) {
  if (!usage) return unknown(NOT_WATCHED);
  return allowance({
    used: usage.transferBytes, limit, now, until: usage.until, write: formatBytes,
    earlier: earlier && { at: earlier.at, used: earlier.transferBytes },
  });
}

async function cost(context) {
  const { db, plan: { perComputeHour, perStoredGb }, usage } = context;
  if (!perComputeHour || !usage) return null;
  const use = computeUse(context);
  const ahead = forecast(use);
  const dollars = (ahead?.total ?? use.used) * perComputeHour + (await storedBytes(db) / GB) * perStoredGb;
  const summary = `About $${dollars.toFixed(2)} ${ahead ? 'for the whole month' : 'so far this month'}, by Neon’s published prices.`;
  return dollars > COST_TO_MENTION ? warning(summary, { advice: ADVICE.cost }) : ok(summary);
}

async function connections({ db }) {
  const { rows: [{ used, available }] } = await db.query(
    "SELECT sum(numbackends)::int AS used, current_setting('max_connections')::int AS available FROM pg_stat_database",
  );
  return { status: fullness(used / available), summary: `${formatNumber(used)} of ${formatNumber(available)} in use.` };
}

async function nationalData({ db }) {
  const release = await readCurrentRelease(db);
  if (!release) return critical('No month has been published, so the national dashboards are empty.');
  const files = new Set(Object.values(release.indexes)
    .flatMap((index) => index.match(/\/data\/[^"]+\.json/g) || [])
    .filter((path) => !path.endsWith('/index.json'))
    .map((path) => path.replace('/data/', '')));
  const { rows: missing } = await db.query(
    'SELECT path FROM unnest($1::text[]) AS wanted(path) WHERE NOT EXISTS (SELECT 1 FROM national.files WHERE files.path = wanted.path)',
    [[...files]],
  );
  const month = isoMonthToLabel(release.latestMonth);
  if (missing.length > 0) {
    return critical(`${month} is on the dashboards, but ${formatNumber(missing.length)} of their files are missing, starting with ${missing[0].path}.`, {
      advice: 'Go back to the release before this one on the National data page, then import the month again.',
    });
  }
  if ((await currentRelease())?.id !== release.id) {
    await showCurrentRelease();
    return ok(`${month} is on the dashboards. An older copy was still being shown, and has been put right.`);
  }
  return ok(`${month} is on the dashboards, with all ${formatNumber(files.size)} files in place.`);
}

async function nhsWebsite({ db, fetchImpl }) {
  const { rows } = await db.query(
    'SELECT month, file_url, file_problem FROM national.publications WHERE file_url IS NOT NULL OR file_problem IS NOT NULL ORDER BY month DESC',
  );
  const byHand = { advice: 'Nothing is lost: download each month’s files yourself and add them on the National data page.' };
  const [newest] = rows;
  if (rows.some(({ month, file_problem: problem }) => month === newest.month && problem === REFUSED)) return warning(REFUSED, byHand);
  const file = rows.find(({ file_url: url }) => url);
  if (!file) return unknown('CAIP has not found a file to try yet.');
  try {
    await tryDownload(file.file_url, { fetchImpl });
    return ok('CAIP can read its pages and download its files.');
  } catch (error) {
    if (!(error instanceof NhsSiteError)) throw error;
    return error.refused ? warning('NHS England’s website does not let CAIP download files.', byHand) : unknown(error.message);
  }
}

async function scheduledJobs() {
  const faults = await Promise.all(Object.entries(JOBS).map(async ([id, name]) => ({ name, ...await readFault(`job:${id}`) })));
  const failing = faults.filter((fault) => fault.times > 1);
  if (failing.length === 0) return ok('Each one is running as it should.');
  return warning(failing.map(({ name, times: count, since, message }) => (
    `${name} has failed ${times(count)} since ${formatTime(since)}: ${message}`
  )).join(' '), { advice: 'It is tried again each time it is due. If it keeps failing, Vercel’s logs say more.' });
}

const PROVIDERS = { resend: 'Resend', brevo: 'Brevo' };

async function email() {
  const names = getProviderNames();
  if (names.length === 0 && isEmailConfigured()) return ok('Emails are printed instead of sent on this computer.');
  if (names.length === 0) {
    return critical('No email service is set up, so nobody can sign in.', { advice: 'Save RESEND_API_KEY in Vercel.' });
  }
  const faults = await Promise.all(names.map(async (name) => ({ name: PROVIDERS[name], ...await readFault(`email:${name}`) })));
  const failing = faults.filter((fault) => fault.times);
  if (failing.length > 0) {
    const nobody = failing.length === names.length;
    return (nobody ? critical : warning)(
      failing.map(({ name, times: count, at, message }) => `${name} has turned email away ${times(count)}, last at ${formatTime(at)}: ${message}`).join(' '),
      { advice: nobody ? 'People cannot sign in without email. Check the account with the email service.' : 'The other service sent those emails instead. Check the account of the one that failed.' },
    );
  }
  const [first, second] = names.map((name) => PROVIDERS[name]);
  return ok(second ? `${first} sends CAIP’s email, and ${second} takes over if it fails.` : `${first} sends CAIP’s email. There is no second service to take over if it fails.`);
}

async function administratorSignIns({ db }) {
  const { rows } = await db.query(`
    SELECT codes.email, count(*)::int AS codes FROM app.sign_in_codes codes JOIN app.users people USING (email)
    WHERE people.role IN ('owner', 'admin') AND codes.failed_attempts >= $1 AND codes.created_at > now() - interval '1 day'
    GROUP BY codes.email ORDER BY 2 DESC`, [CODE_ATTEMPTS]);
  if (rows.length === 0) return ok('No sign of anyone guessing an administrator’s code.');
  return warning(
    `Wrong codes were entered until they stopped working for ${rows.map(({ email: address, codes }) => `${address} (${times(codes)})`).join(', ')} in the last day.`,
    { advice: 'If that was not them, tell them to check their NHSmail account. A code only ever works from that inbox.' },
  );
}

const CHECKS = [
  { id: 'database', name: 'Database', run: database },
  { id: 'plan', name: 'Neon plan', run: plan },
  { id: 'storage', name: 'Storage', run: storage },
  { id: 'compute', name: 'Compute hours', run: computeHours },
  { id: 'transfer', name: 'Network transfer', run: networkTransfer },
  { id: 'cost', name: 'Neon cost', run: cost },
  { id: 'connections', name: 'Connections', run: connections },
  { id: 'national-data', name: 'National data', run: nationalData },
  { id: 'nhs-website', name: 'NHS England’s website', run: nhsWebsite },
  { id: 'jobs', name: 'Scheduled jobs', run: scheduledJobs },
  { id: 'email', name: 'Email', run: email },
  { id: 'sign-in', name: 'Administrator sign-ins', run: administratorSignIns },
];

/** The plan called `name`. Neon's dearer plans differ from Launch in price only. */
export function planNamed(name, usage) {
  const held = name === 'free' ? FREE : { ...LAUNCH, name: name[0].toUpperCase() + name.slice(1) };
  return held.storage && usage?.storageLimit ? { ...held, storage: usage.storageLimit } : held;
}

/** Run every check. One that cannot be carried out does not stop the others. */
export async function runChecks(context) {
  const results = await Promise.all(CHECKS.map(async ({ id, name, run }) => {
    try {
      const result = await run(context);
      return result && { id, name, ...result };
    } catch (error) {
      console.error(`The “${name}” check could not be carried out:`, error);
      return { id, name, ...unknown('This could not be checked. It will be tried again.') };
    }
  }));
  return results.filter(Boolean);
}
