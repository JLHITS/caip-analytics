import process from 'node:process';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { clusters } from '../_lib/reportMaker/planner.js';
import { today } from '../_lib/reportMaker/dates.js';
import { createDictionary, phrase, searchTerms } from '../_lib/reportMaker/terms.js';
import { buildHandover } from '../_lib/reportMaker/builder.js';
import { clinicalPlan } from '../_lib/clinical/compile.js';
import { ClinicalError, definition, ensure, issues, topicId } from '../_lib/clinical/rules.js';
import { approve, current, currentSql, save, suspend, usage, view } from '../_lib/clinical/store.js';
import { monitorOne, observe } from '../_lib/clinical/monitor.js';
import { research, candidates } from '../_lib/clinical/research.js';

async function verify(body, dictionary) {
  for (const set of body.sets) {
    if (set.system !== 'ctv3') continue;
    let index;
    try {
      index = await dictionary();
    } catch {
      throw new ClinicalError('Cannot verify the pinned CTV3 dictionary. Try again later.', 503);
    }
    ensure(
      set.entries.every((e) => index.get(e.code)?.term === e.term),
      'Use exact CTV3 codes and matching dictionary descriptions in ' + set.key + '.',
    );
  }
}

export function knowledgeHandler({
  fetchImpl = fetch,
  dictionary = createDictionary(),
  build = buildHandover,
  env = process.env,
} = {}) {
  return async (req, res) => {
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();
    try {
      if (req.method === 'GET') {
        const topic = req.query?.topic;
        if (topic) {
          ensure(topicId.safeParse(topic).success, 'Invalid definition.');
          const history = await db.query(
            'SELECT * FROM app.clinical_definitions WHERE topic=$1 ORDER BY revision DESC LIMIT 40',
            [topic],
          );
          return res.status(200).json({ history: history.rows });
        }
        const [latest, totals] = await Promise.all([db.query(currentSql), usage(db)]);
        return res
          .status(200)
          .json({
            definitions: latest.rows.map(view),
            totals,
            today: today(),
            clusters: [...clusters].map(([key, c]) => ({ key, description: c.description })),
          });
      }
      ensure(req.method === 'POST', 'Use GET or POST.', 405);
      const data = req.body;
      ensure(data && JSON.stringify(data).length <= 85000, 'Choose a smaller definition.');
      const { action, topic, revision } = data;
      if (action === 'dictionary') {
        ensure(phrase.safeParse(data.query).success, 'Search for a short clinical term.');
        let index;
        try {
          index = await dictionary();
        } catch {
          throw new ClinicalError('The pinned dictionary is unavailable.', 503);
        }
        return res.status(200).json({ ...searchTerms(index, data.query), groups: candidates([data.query]) });
      }
      ensure(topicId.safeParse(topic).success && Number.isInteger(revision), 'Choose a definition and version.');
      let row;
      if (action === 'validate') {
        const parsed = definition.safeParse(data.body);
        ensure(parsed.success, 'Invalid field — ' + parsed.error?.issues[0].path.join('.'));
        const { cases, issues } = view({ body: parsed.data });
        return res.status(200).json({ cases, issues });
      }
      if (action === 'save') row = await save(db, actor, data);
      else {
        row = await current(db, topic);
        ensure(
          row && row.revision === revision,
          'The definition changed. Refresh to review the latest version.',
          409,
        );
        if (action === 'monitor') row = await monitorOne(db, row, { fetchImpl, actor });
        else if (action === 'suspend') row = await suspend(db, actor, topic, revision);
        else if (action === 'research') {
          ensure(data.confirmTitle === row.body.title, 'Confirm the public topic before starting research.');
          row = await research(db, actor, row, { key: env.OPENAI_KEY || env.OPENAI_API_KEY, fetchImpl });
        } else if (action === 'approve') {
          ensure(
            row.state === 'draft' && data.attested === true,
            'Review a draft and confirm the clinical checks.',
          );
          const errors = issues(definition.parse(row.body));
          ensure(!errors.length, errors[0]);
          ensure(
            row.observation?.length && row.observation.every((s, i) => s.digest && s.digest === data.digests?.[i]),
            'Check the guidance and review the results before approval.',
          );
          await verify(row.body, dictionary);
          const { plan, terms } = clinicalPlan(
            row,
            { mode: row.body.invitation ? 'exactly' : 'none', days: 7, when: 'today', n: 1 },
            'practice',
            today(),
          );
          // Offline round trip. No clinical file is returned to the reviewer.
          const test = await build(plan, '', ['active'], terms);
          ensure(
            test.manifest?.definition_check === 'matched' &&
              !test.manifest.gaps?.length &&
              !test.manifest.incomplete,
            'SystmOne definition checks failed. Review the draft.',
          );
          row = await approve(db, actor, data, await observe(row.body, fetchImpl));
        } else throw new ClinicalError('Unknown action.');
      }
      return res.status(200).json({ definition: view(row) });
    } catch (error) {
      if (error instanceof ClinicalError) return res.status(error.status).json({ error: error.message });
      return res
        .status(500)
        .json({ error: 'The clinical knowledge operation failed. Refresh and check the latest version.' });
    }
  };
}
export default knowledgeHandler();
