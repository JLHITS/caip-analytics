/**
 * Every GP practice, PCN and ICB in England, for people to say where they work.
 * Each is `{ code, name, place }`, where place is a practice's postcode or the
 * ICB a PCN belongs to.
 */

let request = null;

async function load() {
  const response = await fetch('/data/organisations.json');
  if (!response.ok) throw new Error(`The list of organisations could not be loaded (HTTP ${response.status}).`);
  const lists = await response.json();
  return Object.fromEntries(Object.entries(lists).map(([type, listed]) => [
    type,
    listed.map(([code, name, place = '']) => ({ code, name, place })).sort((a, b) => a.name.localeCompare(b.name)),
  ]));
}

/** `{ practice, pcn, icb }`, each in order of name. Downloaded once. */
export function loadOrganisations() {
  request ||= load().catch((error) => {
    request = null;
    throw error;
  });
  return request;
}

// "St Mary’s", "ST MARYS" and "St. Mary's" are the same place to anyone looking for it.
const plain = (text) => text.toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Practices or PCNs whose name, code or postcode matches what was typed, nearest first. */
export async function searchOrganisations(type, query, limit = 50) {
  const wanted = plain(query);
  if (wanted.length < 2) return [];
  const words = wanted.split(' ');
  const together = words.join('');

  const score = ({ code, name, place }) => {
    const plainName = plain(name);
    const postcode = type === 'practice' ? plain(place) : '';
    if (code.toLowerCase() === together) return 0;
    if (plainName.startsWith(wanted)) return 1;
    if (words.every((word) => ` ${plainName}`.includes(` ${word}`))) return 2;
    if (postcode.split(' ')[0] === together) return 2; // "NG2" is not looking for NG21.
    if (code.toLowerCase().startsWith(together) || postcode.replace(' ', '').startsWith(together)) return 3;
    return words.every((word) => plainName.includes(word)) ? 4 : null;
  };
  return (await loadOrganisations())[type]
    .map((organisation) => ({ organisation, score: score(organisation) }))
    .filter((found) => found.score !== null)
    .sort((a, b) => a.score - b.score) // Sorting keeps the order of names within a score.
    .slice(0, limit)
    .map(({ organisation }) => organisation);
}
