// Every GP practice, PCN and ICB in the newest figures, for people to say where
// they work when they register.

import { getDb } from '../db/client.js';
import { remember } from '../sharedCache.js';

const DAY = 24 * 60 * 60;

const newest = (dataset) => `
  SELECT practice.* FROM national.${dataset} figures
  JOIN national.practice_details practice ON practice.id = figures.details_id
  WHERE figures.month = (SELECT max(month) FROM national.${dataset})`;

// Each gives a code, a name, and where that is. Only the workforce figures say
// which ICB a practice is in, and a few practices are in one dataset but not both.
const LISTS = {
  practice: `
    SELECT DISTINCT ON (listed.ods_code) listed.ods_code AS code, listed.name, people.postcode AS place
    FROM (${newest('appointments')} UNION ALL ${newest('workforce')}) listed
    LEFT JOIN national.population people
      ON people.ods_code = listed.ods_code AND people.month = (SELECT max(month) FROM national.population)
    ORDER BY listed.ods_code`,
  pcn: `
    SELECT DISTINCT ON (listed.pcn_code) listed.pcn_code AS code, listed.pcn_name AS name, listed.icb_name AS place
    FROM (${newest('workforce')}) listed
    WHERE listed.pcn_code ~ '^U[0-9]{5}$' ORDER BY listed.pcn_code, nullif(listed.icb_code, '')`,
  icb: `
    SELECT DISTINCT ON (listed.icb_code) listed.icb_code AS code, listed.icb_name AS name, NULL AS place
    FROM (${newest('workforce')}) listed
    WHERE listed.icb_code <> '' ORDER BY listed.icb_code`,
};

async function load() {
  const db = getDb();
  const lists = await Promise.all(Object.entries(LISTS).map(async ([type, sql]) => {
    const { rows } = await db.query(sql);
    if (rows.length === 0) throw new Error(`There are no organisations of the type "${type}" in the database.`);
    return [type, rows.map(({ code, name, place }) => (place ? [code, name, place] : [code, name]))];
  }));
  return JSON.stringify(Object.fromEntries(lists));
}

/** `{ practice, pcn, icb }`, each a list of `[code, name, postcode or ICB]`, as JSON text. */
export const organisations = () => remember('national:organisations', DAY, load);

/** One of them as it is kept with an account, `{ type, code, name }`, or null. */
export async function findOrganisation(type, code) {
  const lists = JSON.parse(await organisations());
  const found = Object.hasOwn(lists, type) && lists[type].find(([listed]) => listed === code);
  return found ? { type, code, name: found[1] } : null;
}
