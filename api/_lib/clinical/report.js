import { today } from '../reportMaker/dates.js';
import { invitationMention, numberOf, statedCounts } from '../reportMaker/events.js';
import { signReview, readReview } from '../reportMaker/terms.js';
import { ensure, issues, usable } from './rules.js';
import { activity, current, currentSql } from './store.js';
import { clinicalPlan } from './compile.js';

export const needsClinical = (text) =>
  /\b(?:in)?eligib(?:le|ility)\b|\b(?:qualif(?:y|ies|ied)|(?:over)?due (?:a |an |their |for )|recall (?:criteria|list)|entitled to|meet(?:s|ing)? (?:the )?(?:criteria|guidelines)|should (?:be invited|receive|get|have)|according to (?:nice|ukhsa|nhs|green book))\b/i.test(
    text,
  );

const normal = (s) =>
  ' ' +
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim() +
  ' ';

export function invitationOptions(text) {
  const invite = invitationMention(text);
  const counted = statedCounts(text)[0];
  const first = /\bfirst(?: ever| recorded)? invit/i.test(text);
  const window = text
    .toLowerCase()
    .match(/\b(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week)s?\b/);
  const days = window ? numberOf(window[1]) * (window[2] === 'week' ? 7 : 1) : /\btoday\b/i.test(text) ? 1 : null;
  return {
    mode: !invite ? 'none' : first ? 'first' : counted?.op || 'at least',
    n: counted?.n ?? 1,
    days: invite ? days : 1,
    when: /\b(?:when invited|at (?:the )?(?:time of )?invit|on (?:the )?invit)/i.test(text)
      ? 'invitation'
      : 'today',
  };
}

const supported = new Set(
  (
    'please can could would you i like want need create build generate make give report reports shows showing display which everyone person patient both also specifically filter include including currently just then identify how many check status criteria under show list get select search find me only patients registered current all gms people who are is were was for has have had sent given received been with having and that those in of the during last past previous within days day week weeks today now currently as on at a an to be date when time ' +
    'eligible eligibility qualify qualifies criteria meet meeting due programme vaccine vaccines vaccination vaccinations jab dose first ever recorded codes events exactly single only once one two three four five six seven eight nine ten least more than most invite invites invitation invitations invited'
  ).split(' '),
);

function limitations(text, body, initial) {
  let rest = normal(text);
  for (const a of [...body.aliases].sort((a, b) => b.length - a.length)) rest = rest.replaceAll(normal(a), ' ');
  const numbers = rest.match(/\d+/g) || [];
  const unsupported = rest
    .trim()
    .split(/ +/)
    .filter(Boolean)
    .some((w) => !supported.has(w) && !/^\d+$/.test(w));
  const multiple = /\bor\b|\bno\b|[<>=]|\b(?:not|without|never|except|excluding)\b/i.test(text);
  if (/\b(?:second|third|2nd|3rd|booster|next dose|zero|0)\b/i.test(text))
    return 'This needs a separate dose or count definition. Choose the correct programme before building.';
  if (
    (rest.match(/\b(?:days?|weeks?)\b/g) || []).length > 1 ||
    (initial.mode === 'first' && statedCounts(text).length) ||
    unsupported ||
    multiple ||
    numbers.length > (initial.mode === 'none' ? 0 : 2) ||
    statedCounts(text).length > 1 ||
    numbers.some(
      (n) => !new RegExp('\\b' + n + '\\s+(?:days?|weeks?|(?:recorded )?invit(?:es?|ations?))\\b', 'i').test(rest),
    )
  ) {
    return 'This request includes extra criteria or wording I cannot safely combine. Try one programme and an optional invitation count in days or weeks.';
  }
  if (initial.mode === 'none' && statedCounts(text).length)
    return 'Event counts in a clinical review require an invitation.';
  if (initial.mode !== 'none' && !body.invitation) return 'This definition has no reviewed invitation mapping.';
  if (initial.mode === 'none' && /\b(?:day|days|week|weeks|when|ever)\b/i.test(text))
    return 'A time window needs a specific invitation event.';
}

export async function clinicalReport({ db, admin, request, choice, signingKey, build, source }) {
  const day = today();
  const text = request.turns.map((t) => t.text).join(' ');
  const matches = (await db.query(currentSql)).rows.filter((row) =>
    row.body.aliases.some((a) => normal(text).includes(normal(a))),
  );
  const initial = invitationOptions(text);
  if (matches.length !== 1) {
    await activity(db, 'Unsupported eligibility');
    return {
      clinical: {
        message: matches.length
          ? 'Choose one programme at a time.'
          : 'There is no matching clinical definition yet. An administrator can research the guidance and review a new definition. No patient list was generated.',
      },
    };
  }
  const [row] = matches;
  const { topic, revision, body, state, reason } = row;
  const message =
    request.attachment || (request.statuses && request.statuses.join() !== 'active')
      ? 'Use active GMS registrations only, without a separate code attachment.'
      : limitations(text, body, initial);
  const problems = issues(body);
  const active = !!usable(row) && !problems.length && !message;
  if (!choice) {
    await activity(
      db,
      message ? 'Unsupported eligibility' : active ? 'Eligibility reviews' : 'Blocked eligibility',
      topic,
    );
    return {
      clinical: {
        topic,
        revision,
        day,
        body,
        state,
        reason,
        message,
        initial,
        active,
        problems,
        ticket: active ? signReview(signingKey, admin.id, request, { topic, revision, day }) : undefined,
      },
    };
  }
  const ticket = readReview(signingKey, admin.id, request, choice.ticket);
  ensure(
    active && ticket.topic === topic && ticket.revision === revision && ticket.day === day,
    'This definition is no longer available for this review. Submit your request again.',
    409,
  );
  ensure((initial.mode === 'none') === (choice.mode === 'none'), 'Confirm whether to count invitations.');
  const { plan, terms, filename } = clinicalPlan(row, choice, request.unit, day);
  const result = await build(plan, source, ['active'], terms);
  ensure(
    !result.manifest.incomplete &&
      !result.manifest.gaps?.length &&
      (request.unit === 'practice' ? result.rpt && result.manifest.definition_check === 'matched' : !result.rpt),
    'The complete report could not be verified. No file was released.',
    502,
  );
  const latest = await current(db, topic);
  ensure(
    latest?.revision === revision && usable(latest) && today() === day,
    'Approval changed. Start again.',
    409,
  );
  await activity(db, 'Clinical reports', topic);
  return { report: { ...result, filename, summary: plan.question, purpose: plan.purpose, completion: [] } };
}
