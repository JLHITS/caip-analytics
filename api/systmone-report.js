import { getDb } from './_lib/db/client.js';
import { clinicalReport, needsClinical } from './_lib/clinical/report.js';
import { ClinicalError } from './_lib/clinical/rules.js';
import { activity } from './_lib/clinical/store.js';
import { estimateUsage } from './_lib/reportMaker/cost.js';
import { statedCounts, invitationMention, isInvitation } from './_lib/reportMaker/events.js';
import process from 'node:process';
import { requireAdmin } from './_lib/auth/guards.js';
import { clusters, decisionSchema, MODEL, modelRequest, requestSchema, variantRequest } from './_lib/reportMaker/planner.js';
import { firstQuestion, fromRequest, question } from './_lib/reportMaker/questions.js';
import {
  TermError, createDictionary, termLookup, phrase, searchTerms, resolvePick, signReview, readReview,
} from './_lib/reportMaker/terms.js';
import { Clarify, makePlan, describeWindow } from './_lib/reportMaker/plan.js';
import { buildHandover } from './_lib/reportMaker/builder.js';
import { createLists, ListError, lookupSchema } from './_lib/reportMaker/openCodelists.js';
import { inputWarning, privacyWarning, scopeWarning } from '../src/utils/reportRequest.js';

const declines = {
  unrelated: scopeWarning,
  identifiable: privacyWarning,
  unsupported: 'That combination is outside the verified builder. Try one register or a simpler set of recorded criteria. I cannot produce payment claims or official indicators.',
};
const unavailable = 'The report service could not finish. Please try again shortly.';
const tooComplex = 'I couldn’t verify the complete report. Try a smaller search with explicit criteria. No file was released.';

export { estimateUsage };

// Per-instance burst protection. requireAdmin checks the current session and role.
const bursts = new Map();
function admit(uid) {
  const now = Date.now();
  for (const [id, value] of bursts) if (value.until <= now) bursts.delete(id);
  const bucket = bursts.get(uid) ?? { until: now + 60000, requests: 0 };
  bursts.set(uid, bucket);
  return ++bucket.requests <= 12;
}

// One code review per term and role. Periods for the same term share its codes.
function reviewGroups(decision, lookups, input) {
  const groups = new Map();
  for (const term of lookups) {
    const role = decision.excludeAny.includes(term) ? 'exclude' : 'include';
    const key = role + ' ' + term.lookup.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: term.lookup, role, terms: [] });
    groups.get(key).terms.push(term);
  }
  return [...groups.values()].map(group => {
    const { role, terms } = group;
    const either = role === 'exclude' || decision.allOf.some(any => terms.every(t => any.includes(t)));
    return { ...group, detail: [...new Set(terms.map(t => (t.count ? t.count.op + ' ' + t.count.n : t.which) + ' matching code' + describeWindow(t, input)))].join(either ? ', or ' : ', and also ') };
  });
}

export function createReportHandler({ authenticate = requireAdmin, fetchImpl = fetch, env = process.env,
  database, build = buildHandover, lists = createLists(), dictionary = createDictionary(), allow = admit, logger = console } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    const error = (status, message, usage) => res.status(status).json({ error: message, usage });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return error(405, 'Method not allowed.');
    }
    const admin = await authenticate(req, res);
    if (!admin) return;
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return error(415, 'Send a JSON request.');
    if (Number(req.headers['content-length']) > 32000) return error(413, 'Please shorten the report request.');
    let body;
    try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { /* rejected below */ }
    const lookupError = err => err instanceof ListError
      ? error(422, err.message)
      : error(503, 'OpenCodelists could not be reached or verified. Retry shortly. No list was applied.');
    const track = async (event, usage) => {
      if (!database) return;
      try { await activity(database(), event, '', usage?.gbp || 0); }
      catch { logger.error('Report totals unavailable'); }
    };
    const key = env.OPENAI_KEY || env.OPENAI_API_KEY;
    const termFailure = err => error(err instanceof TermError ? 422 : 503,
      err instanceof TermError ? err.message : 'Individual codes could not be checked. Please retry.');
    if (body?.lookup === 'terms') {
      const query = termLookup.safeParse(body);
      if (!query.success) return error(400, 'Use a short clinical term or code without personal details.');
      if (!allow('terms:' + admin.id)) return error(429, 'Please wait a minute before another code search.');
      try {
        const index = await dictionary();
        const { query: term, expand } = query.data;
        let usage, variants = [];
        if (expand && key) {
          try {
            const response = await fetchImpl('https://api.openai.com/v1/responses', {
              method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
              signal: AbortSignal.timeout(20000), body: JSON.stringify(variantRequest(term)),
            });
            if (response.ok) {
              const data = await response.json();
              usage = estimateUsage(data.usage);
              await track('Dictionary suggestions', usage);
              const message = data.output?.flatMap(i => i.content || []).find(p => p.type === 'output_text');
              if (data.status === 'completed' && message) {
                const choices = JSON.parse(message.text)?.variants;
                if (Array.isArray(choices)) variants = choices.slice(0, 6).filter(s => phrase.safeParse(s).success);
              }
            }
          } catch { /* A direct dictionary search can still succeed. */ }
        }
        const results = searchTerms(index, term, variants);
        return res.status(200).json({ ...results, literalOnly: !!expand && !variants.length, usage });
      } catch (err) {
        return termFailure(err);
      }
    }
    if (body?.lookup !== undefined) {
      const lookup = lookupSchema.safeParse(body);
      if (!lookup.success) return error(400, 'Choose a published CTV3 version.');
      if (!allow(admin.id)) return error(429, 'Please wait a minute before looking up another list.');
      try {
        return res.status(200).json(await lists.browse(lookup.data));
      } catch (err) {
        return lookupError(err);
      }
    }
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'statuses')) {
      return error(400, 'Choose at least one valid registration status. Each status can be selected once.');
    }
    if (!parsed.success || parsed.data.turns[0].answerTo !== null) return error(400, 'Send 1–8 report messages of up to 1,500 characters each.');
    for (const turn of parsed.data.turns) {
      const warning = inputWarning(turn.text) || inputWarning(turn.about || '');
      if (warning) return error(422, warning);
    }
    // Name what each question is about. Logs keep the kind of question only.
    const clarify = (key, about, usage) => {
      logger.info?.('Report clarification', { question: key, named: !!about });
      return res.status(200).json({ ask: key, about: about || null, question: question(key, about, parsed.data.attachment?.role), usage });
    };
    const initial = firstQuestion(parsed.data);
    if (initial) return clarify(initial.key, initial.about);
    const source = parsed.data.unit === 'practice' ? env.SYSTMONE_SOURCE_ADDRESS : undefined;
    if (parsed.data.unit === 'practice' && env.VERCEL_ENV === 'production' && !source?.trim()) {
      return error(503, 'The practice import environment is not configured. Please contact the CAIP administrator.');
    }
    if (!key && !env.REPORT_REVIEW_SECRET) return error(503, 'The CAIP OpenAI connection is unavailable.');
    if (!allow(admin.id)) return error(429, 'Please wait a minute before requesting another report.');

    const { confirm, clinical, ...request } = parsed.data;
    const signingKey = env.REPORT_REVIEW_SECRET || key;
    const input = request.turns.map(t => t.text).join('\n');
    if (needsClinical(input) || clinical) {
      if (!database || confirm || !needsClinical(input)) return error(422, 'Clinical review is required for this request.');
      try {
        const output = await clinicalReport({ db: database(), admin, request, choice: clinical, signingKey, build, source });
        return res.status(200).json(output);
      } catch (err) {
        if (err instanceof TermError) return termFailure(err);
        if (err instanceof ClinicalError) return error(err.status, err.message);
        logger.error('Clinical review unavailable');
        return error(503,'Clinical review could not be completed. No file was released.');
      }
    }
    if (!key) return error(503, 'The CAIP OpenAI connection is unavailable.');
    const resolve = async (choice, name, role) =>
      resolvePick(choice.placeholder ? null : await dictionary(), choice, name, role);
    let attached;
    if (parsed.data.attachment) {
      try {
        const a = request.attachment;
        attached = a.kind === 'individual' ? await resolve(a.pick, a.label, a.role) : await lists.resolve(a);
      } catch (err) {
        return request.attachment.kind === 'individual' ? termFailure(err) : lookupError(err);
      }
    }
    let usage;
    let stage = 'request';
    try {
      let decision;
      if (confirm) {
        decision = decisionSchema.parse({ decision: readReview(signingKey, admin.id, request, confirm.ticket) }).decision;
      } else {
        const response = await fetchImpl('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify(modelRequest(parsed.data)),
        });
        if (!response.ok) {
          logger.error('Report planner unavailable', { status: response.status, model: MODEL });
          return error(response.status === 429 ? 429 : 502, unavailable);
        }
        const data = await response.json();
        usage = estimateUsage(data.usage);
        await track('Planner requests', usage);
        if (usage) logger.info?.('Report planner token usage', usage);
        stage = 'validate';
        if (data.status !== 'completed') return error(502, tooComplex, usage);
        const content = data.output.flatMap(item => item.content || []);
        if (content.some(part => part.type === 'refusal')) return error(422, scopeWarning, usage);
        const messages = content.filter(part => part.type === 'output_text');
        if (messages.length !== 1) return error(502, tooComplex, usage);
        decision = decisionSchema.parse(JSON.parse(messages[0].text)).decision;
      }
      if (decision.decline) {
        if (decision.decline === 'unsupported') await track('Unsupported reports');
        logger.info?.('Report declined', { reason: decision.decline });
        return error(422, declines[decision.decline], usage);
      }
      if (decision.ask) {
        const about = decision.about?.trim();
        return clarify(decision.ask, about && fromRequest(about, input) && !inputWarning(about) ? about : null, usage);
      }
      // Keep the original structured shape in the signed review ticket.
      const original = decision;
      const unpack = t => t.event ? { ...t.event, count: t.count } : t;
      decision = { ...original, allOf: original.allOf.map(group => group.map(unpack)), excludeAny: original.excludeAny.map(unpack) };
      const criteria = [...decision.allOf.flat(), ...decision.excludeAny];
      const invitation = invitationMention(input);
      const requested = statedCounts(input);
      const invitationCriteria = criteria.filter(t => {
        if (t.code) return isInvitation(clusters.get(t.code)?.description);
        if (t.lookup) return invitationMention(t.lookup);
        return t.list && attached?.terms?.length && attached.terms.every(([, term]) => isInvitation(term));
      });
      if (invitation && (!invitationCriteria.length ||
          (requested.length === 1 && !invitationCriteria.some(t => t.count)))) return clarify('events', null, usage);
      if (requested.some(c => !criteria.some(t => t.count?.op === c.op && t.count.n === c.n))) return clarify('events', null, usage);
      const lookups = criteria.filter(t => t.lookup);
      if (lookups.some(t => !phrase.safeParse(t.lookup).success || !fromRequest(t.lookup, input))) return clarify('cluster', null, usage);
      const groups = reviewGroups(decision, lookups, input);
      if (lookups.length && !confirm) {
        if (lookups.length > 14) return clarify('limit', null, usage);
        let index;
        try { index = await dictionary(); } catch (err) {
          if (!(err instanceof TermError)) throw err;
        }
        const items = groups.map(({ name, role, detail, terms }) => ({
          name, role, detail,
          ...(terms.some(t => t.count || invitationCriteria.includes(t)) ? { requireCodes: true } : {}),
          results: index ? searchTerms(index, name, [...new Set(terms.flatMap(t => t.variants))]) : null,
        }));
        // Search suggestions never need to travel in the confirmation ticket.
        for (const t of [...original.allOf.flat(), ...original.excludeAny]) if ((t.event || t).lookup) (t.event || t).variants = [];
        logger.info?.('Report code review', { count: items.length, available: !!index });
        return res.status(200).json({ review: { ticket: signReview(signingKey, admin.id, request, original), items }, usage });
      }
      if (confirm && groups.length !== confirm.picks.length) return error(400, 'Review every code group before building.');
      const selections = new Map();
      for (const [i, { name, role, terms }] of groups.entries()) {
        for (const term of terms) {
          const selection = await resolve(confirm.picks[i], name, role);
          if (term.count && selection.placeholder) return error(422, 'Select the exact codes to count.');
          if (invitationCriteria.includes(term) && (!selection.terms?.length || selection.terms.some(([,s])=>!isInvitation(s)))) {
            return error(422,'Choose only recorded invitations. Remove diagnoses, doses, non-response and refusal entries.');
          }
          selections.set(term, selection);
        }
      }
      const { plan, filename, completion } = makePlan(decision, request, attached, selections);
      stage = 'build';
      // Names for the chosen codes, shown only in the Report Information diagram.
      const terms = Object.fromEntries([attached, ...selections.values()].flatMap(s => s?.terms ?? []));
      const result = await build(plan, source, request.statuses, terms);
      if (plan.unit === 'practice' && (!result.rpt || result.manifest.definition_check !== 'matched' || result.manifest.gaps.length)) {
        return error(502, tooComplex, usage);
      }
      if (completion.length && (!result.manifest.incomplete ||
          JSON.stringify(result.manifest.completion_required) !== JSON.stringify(completion))) {
        return error(502, tooComplex, usage);
      }
      if (plan.unit === 'hub' && result.rpt) return error(502, tooComplex, usage);
      logger.info?.('Report completed', { placeholders: completion.length, file: !!result.rpt });
      return res.status(200).json({ report: { ...result, filename, summary: plan.question, purpose: plan.purpose, completion }, usage });
    } catch (err) {
      if (err instanceof TermError) return termFailure(err);
      if (err instanceof Clarify) return clarify(err.message, err.about, usage);
      logger.error('Report maker stopped', { stage, model: MODEL });
      const timedOut = ['TimeoutError', 'AbortError'].includes(err.name);
      return error(timedOut ? 504 : 502, stage === 'request' ? unavailable : tooComplex, usage);
    }
  };
}

export default createReportHandler({ database: getDb });
