import { today } from './dates.js';

// Every question the report chat can ask. The wording is fixed here. The only
// part that varies is the subject, which is quoted from the request itself.
const quote = text => '“' + text + '”';
const choose = (...options) => options.map((text, i) => `\n${i + 1}. ${text}`).join('');
const over = /\b(?:over|older than)\s+(\d{1,3})s?\b/i;
const lastYear = /\blast year\b/i;

const questions = {
  events: about => 'How many matching records' + (about ? ' for ' + quote(about) : '') + ' do you mean? For example, exactly one event, at least two events, or the first ever. Include the period for each.',
  population: about => about
    ? `What should I look for in the record for ${quote(about)}? For example, a condition, a register, an age range or a test result.`
    : 'Which patients should the report find? For example, everyone on the diabetes register, or women aged 50 to 70.',
  register: about => `Who should count for ${about ? quote(about) : 'the condition you named'}?` + choose(
    'Everyone on the QOF register on the day the report is run',
    'Anyone diagnosed, unless it was later recorded as resolved',
    'Anyone ever diagnosed, even if it was later resolved'),
  age: about => {
    const limit = Number(about?.match(over)?.[1]);
    if (limit) return `Should ${quote(about)} include people aged ${limit}?` + choose(`Yes, aged ${limit} and over`, `No, aged ${limit + 1} and over`);
    return (about ? `Which ages do you mean by ${quote(about)}?` : 'Which ages should the report include?') +
      ' Give the youngest and oldest age, for example 65 and over, or 18 to 64.';
  },
  period: about => {
    if (lastYear.test(about ?? '')) {
      const year = Number(today().slice(0, 4)) - 1;
      return `Which dates do you mean by ${quote(about)}?` + choose('The 12 months up to the day the report is run',
        'The last financial year, April to March', `The calendar year, 01/01/${year} to 31/12/${year}`);
    }
    return about
      ? `What period should I use for ${quote(about)}? For example, at any time, in the last 12 months or this financial year.`
      : 'Part of your request needs a period. Please give each part with its own dates, for example “stomach pain in the last 12 months, dementia at any time”.';
  },
  dates: about => `I couldn’t work out the dates for ${about ? quote(about) : 'part of your request'}. ` +
    'Please give a start and an end as day/month/year, for example 01/04/2026 to 30/09/2026. The end can be “today”.',
  result: about => `Which ${about ? quote(about) + ' results' : 'test results'} should count? ` +
    'Give the limit and its unit, for example HbA1c 48 mmol/mol or over, or BP over 140/90.',
  units: about => `Is your ${quote(about || 'HbA1c')} limit in mmol/mol? ` +
    'Reply “yes”, or give the limit in mmol/mol, for example 48 mmol/mol or over.',
  latest: about => `Which entry should I check for ${about ? quote(about) : 'the result you named'}?` +
    choose('Only the latest one', 'Any one that matches, even if a later one doesn’t'),
  missing: about => `What should happen to patients with no record of ${about ? quote(about) : 'the result you named'}?` +
    choose('Leave them out', 'Include them'),
  exclusions: about => (about ? `You asked to leave out ${quote(about)}. What in the record should count as that?` : 'Who should the report leave out?') +
    ' For example, a care home code in the last 12 months.',
  logic: about => `How should ${about ? quote(about) : 'the parts of your request'} fit together?` +
    choose('Patients must match all of them', 'Patients can match any one of them') +
    '\nIf it’s a mixture, spell it out, for example “diabetes, and either a smoker or BMI over 30”.',
  medication: about => (about ? `Which medicine do you mean by ${quote(about)}, and when should it have been issued?` : 'Which medicine should count, and when should it have been issued?') +
    ' For example, a statin issued in the last 6 months. I can check issues, but not current repeat templates.',
  cluster: about => (about ? `What should I search for to find ${quote(about)}?` : 'Which condition or symptom should I search for?') +
    ' Describe it in plain words, for example “stomach pain”. To pick the codes yourself, use Find individual codes above.',
  registration: about => (about ? `You mentioned ${quote(about)}. ` : '') +
    'Which registration statuses should the report cover? Tick Active, Deducted or Deceased above, then reply “done”.',
  scope: about => (about ? `You mentioned ${quote(about)}. ` : '') +
    'Will you run this at one GP practice, or at a hub or PCN? Check that Run at is set correctly above, then reply “done”.',
  finding: about => (about ? `What in the record should flag someone for ${quote(about)}?` : 'What in the record should flag someone for review?') +
    ' For example, a latest HbA1c of 48 mmol/mol or over.',
  known: () => 'Who should this case finder leave out? Usually that’s people already diagnosed, for example anyone on the diabetes register.',
  codelist: (about, role) => (role === 'exclude'
    ? 'Your attached list is set to “Exclude matches”, so the report will leave out patients with any of its codes.'
    : 'Your attached list is set to “Require a match”, so the report will find patients with any of its codes.') +
    ' Is that right, and over what period? For example, “yes, at any time” or “yes, in the last 12 months”. ' +
    'To use the list the other way round, start a new report.',
  // Asked only by the checks that follow planning.
  nolist: () => 'You mentioned a code list, but none is attached. Which condition or symptom should I search for instead? To use a list, attach it with the buttons above, then reply “done”.',
  repeat: about => `I have ${about ? quote(about) : 'the same criterion'} down more than once. How should it count? For example, “must have it in the last 12 months” or “leave them out”.`,
  limit: () => 'That’s more than one report can hold. The limit is 14 conditions, codes and results. Which ones matter most?',
};
export const questionKeys = Object.keys(questions);
export const question = (key, about, role) => questions[key](about || null, role);

// What the planner is told about each question it may choose.
export const asks = {
  events: 'the required number of matching events or count window is unclear',
  population: 'who to find is too vague to turn into criteria',
  register: 'a named condition could mean its QOF register, unresolved diagnosis or ever diagnosed',
  age: 'an age limit is unclear',
  period: 'one criterion needs a period and none was given for it',
  dates: 'a period was given for one criterion but its start or end is unclear',
  result: 'a measurement, limit or comparison is missing',
  units: 'an HbA1c limit has no unit',
  latest: 'a result could mean the latest or any one',
  missing: 'it is unclear whether patients with no such record count',
  exclusions: 'who to leave out is unclear',
  logic: 'AND or OR between criteria is unclear',
  medication: 'which medicine, or its issue period, is unclear',
  cluster: 'no clinical term was given to search for',
  registration: 'a requested registration status conflicts with registrationStatuses',
  scope: 'the place it will run conflicts with unit',
  finding: 'a case finder has no evidence to flag someone',
  known: 'a case finder does not say who to leave out',
  codelist: 'attachedList conflicts with the request',
};

const words = text => text.toLowerCase().match(/[a-z0-9]+/g)?.map(w => w.length > 3 ? w.replace(/s$/, '') : w) ?? [];
// True when every word came from the request, so nothing else is ever quoted or searched.
export function fromRequest(text, input) {
  const said = new Set(words(input));
  const own = words(text);
  return own.length > 0 && own.every(w => said.has(w));
}

// Clear-cut gaps are asked about before any AI call, one at a time.
const before = '(?:[a-z][\\w’\'-]* ){0,3}';
const gaps = [
  ['scope', /\b(?:hub|pcn|federation|multiple practices|across practices)\b/i],
  ['age', /\b(?:aged?\s+over|older than|over)\s+\d{1,3}s?\b(?!\s*(?:\/|\.|\d|mm|kg|mg|%|months?|days?|weeks?))/i,
    /\b(?:value|result|bp|pressure|bmi|hba1c|egfr|cholesterol|strictly|inclusive|exclude|include)\b/i],
  ['period', new RegExp(before + 'last year\\b', 'i'), /\b(?:rolling|financial|calendar|12 months)\b/i],
];
export function firstQuestion({ turns, unit }) {
  for (const [key, pattern, clear] of gaps) {
    if (key === 'scope' && unit !== 'practice') continue;
    for (const [i, { text, answerTo }] of turns.entries()) {
      // Run at is a setting, so a reply that still names a hub is checked again.
      if (answerTo === key && key !== 'scope') continue;
      if (turns.slice(i + 1).some(turn => turn.answerTo === key)) continue;
      const match = !clear?.test(text) && text.match(pattern);
      if (match) return { key, about: match[0].trim() };
    }
  }
  return null;
}
