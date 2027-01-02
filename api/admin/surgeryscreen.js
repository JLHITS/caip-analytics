// /api/admin/surgeryscreen  Whose figures SurgeryScreen's displays can show.
//   GET                   every practice and PCN chosen, with what was found for it
//   POST { add: code }
//   POST { remove: code }

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { readSettings, saveSetting } from '../_lib/settings.js';
import { refreshSurgeryScreen, surgeryScreenFiles } from '../_lib/surgeryScreen/published.js';
import { parseEnabledCodes } from '../_lib/surgeryScreen/summaries.js';

const SETTING = 'surgeryScreenPractices';
const readCodes = async (db) => parseEnabledCodes((await readSettings(db))[SETTING]);

async function chosen(db) {
  const { practices, pcns, invalid } = await readCodes(db);
  const summaries = Object.values((await surgeryScreenFiles()).practices);
  return [...pcns, ...practices, ...invalid].map((code) => {
    const isPcn = pcns.includes(code);
    const found = summaries.filter(({ odsCode, pcnCode }) => (isPcn ? pcnCode : odsCode) === code);
    return {
      code,
      isPcn,
      name: (isPcn ? found[0]?.pcnName : found[0]?.practiceName) || null,
      practices: found.length,
      latestMonth: found.map(({ latestMonth }) => latestMonth).sort().at(-1) || null,
    };
  });
}

async function change(db, admin, { add, remove }) {
  const { practices, pcns, invalid } = await readCodes(db);
  const codes = new Set([...pcns, ...practices, ...invalid]);
  if (add) codes.add(add);
  codes.delete(remove);
  await saveSetting(db, admin, SETTING, [...codes].join(', '));
  await refreshSurgeryScreen();
}

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'POST') {
      const add = String(req.body?.add || '').trim().toUpperCase();
      const remove = String(req.body?.remove || '').trim().toUpperCase();
      const { practices, pcns } = parseEnabledCodes(add);
      if (add ? ![...practices, ...pcns].includes(add) : !remove) {
        return res.status(400).json({ error: 'Choose a practice or PCN from the list.' });
      }
      await change(db, admin, { add, remove });
    } else if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'That request is not supported.' });
    }
    return res.status(200).json({ chosen: await chosen(db) });
  } catch (error) {
    console.error('The SurgeryScreen practices could not be read or changed:', error);
    return res.status(500).json({ error: 'The list of practices could not be read or changed. Please try again.' });
  }
}
