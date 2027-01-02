// When each month's data comes out, from GOV.UK's statistics calendar.
//
// NHS England announces every release there weeks ahead, and GOV.UK lists it
// again once it is out. Both lists are open to programs and need no key.

import { monthToDate } from '../national/records.js';
import { publicationPage, readTitle } from './datasets.js';

const API = 'https://www.gov.uk/api';
const AGENT = 'CAIP.app data importer (+https://caip.app)';
const LISTED = 200;

async function getJson(path, fetchImpl) {
  const response = await fetchImpl(`${API}${path}`, {
    headers: { 'User-Agent': AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GOV.UK answered ${response.status} for ${path.split('?')[0]}.`);
  return response.json();
}

const search = async (parameters, fetchImpl) => {
  const query = new URLSearchParams({ filter_organisations: 'nhs-england', count: String(LISTED), ...parameters });
  return (await getJson(`/search.json?${query}`, fetchImpl)).results;
};

/** The NHS page GOV.UK's own page links to. */
async function linkedPage(link, fetchImpl) {
  const { details } = await getJson(`/content${link}`, fetchImpl);
  return (details?.attachments || []).map(({ url }) => url)
    .find((url) => URL.canParse(url) && new URL(url).hostname === 'digital.nhs.uk') || null;
}

/** Every release GOV.UK lists for our datasets, newest month first. */
export async function readCalendar({ fetchImpl = fetch } = {}) {
  const [announced, published] = await Promise.all([
    search({
      filter_format: 'statistics_announcement',
      order: '-release_timestamp',
      fields: 'title,link,release_timestamp,statistics_announcement_state',
    }, fetchImpl),
    search({
      filter_content_store_document_type: 'official_statistics',
      order: '-public_timestamp',
      fields: 'title,link,public_timestamp',
    }, fetchImpl),
  ]);
  const releases = new Map();
  const releaseFor = (title) => {
    const about = readTitle(title);
    if (!about) return null;
    const key = `${about.dataset} ${about.month}`;
    if (!releases.has(key)) releases.set(key, { ...about, title, releaseAt: null, isConfirmed: false, isPublished: false, link: null });
    return releases.get(key);
  };
  // A release announced twice keeps the later date, which is listed first.
  announced.filter((item) => item.statistics_announcement_state !== 'cancelled').forEach((item) => {
    const release = releaseFor(item.title);
    if (!release || release.releaseAt) return;
    Object.assign(release, {
      releaseAt: item.release_timestamp, isConfirmed: item.statistics_announcement_state === 'confirmed', link: item.link,
    });
  });
  published.forEach((item) => {
    const release = releaseFor(item.title);
    if (!release || release.isPublished) return;
    Object.assign(release, { releaseAt: item.public_timestamp, isConfirmed: true, isPublished: true, link: item.link });
  });
  return [...releases.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** Bring national.publications up to date for `fromMonth` and every later month. */
export async function refreshCalendar(db, { fromMonth, fetchImpl = fetch }) {
  const releases = (await readCalendar({ fetchImpl })).filter(({ month }) => month >= fromMonth);
  const { rows } = await db.query(
    "SELECT dataset || ' ' || to_char(month, 'YYYY-MM') AS key FROM national.publications WHERE is_published",
  );
  const known = new Set(rows.map(({ key }) => key));
  await Promise.all(releases.map(async (release) => {
    const isNew = release.isPublished && !known.has(`${release.dataset} ${release.month}`);
    const page = isNew ? await linkedPage(release.link, fetchImpl).catch(() => null) : null;
    await db.query(
      `INSERT INTO national.publications AS held
         (dataset, month, title, release_at, date_confirmed, is_published, gov_uk_url, page_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8, $9))
       ON CONFLICT (dataset, month) DO UPDATE SET
         title = excluded.title, release_at = excluded.release_at, date_confirmed = excluded.date_confirmed,
         is_published = excluded.is_published, gov_uk_url = excluded.gov_uk_url,
         page_url = coalesce($8, held.page_url), checked_at = now()`,
      [
        release.dataset, monthToDate(release.month), release.title, release.releaseAt, release.isConfirmed,
        release.isPublished, `https://www.gov.uk${release.link}`, page, publicationPage(release.dataset, release.month),
      ],
    );
  }));
  return releases;
}
