/**
 * Every GP practice in England with its postcode and number of registered
 * patients, from the newest Patients Registered at a GP Practice figures.
 */

const INDEX_URL = '/data/v2/population/index.json';

let request = null;

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The practice list could not be loaded (HTTP ${response.status}).`);
  return response.json();
}

async function load() {
  const index = await fetchJson(INDEX_URL);
  const list = await fetchJson(index.practices.url);
  return list.practices.map(([odsCode, postcode, population]) => ({
    odsCode, postcode: postcode || '', population,
  }));
}

/** The whole list, in order of practice code. Downloaded once. */
export function loadPracticeList() {
  request ||= load().catch((error) => {
    request = null;
    throw error;
  });
  return request;
}

/** Practices whose code or postcode contains the search text. */
export async function searchPracticeList(query, limit = 50) {
  if (!query || query.length < 2) return [];
  const wanted = query.toUpperCase();
  const practices = await loadPracticeList();
  return practices
    .filter(({ odsCode, postcode }) => (
      odsCode.toUpperCase().includes(wanted) || postcode.toUpperCase().includes(wanted)
    ))
    .slice(0, limit);
}
