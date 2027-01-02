// Date windows in SystmOne include both ends. A day means a calendar date.
export const lastDays = (days) =>
  days === 1 ? { ask: 'date', on: 'today' } : { ask: 'date', between: [{ 'days ago': days - 1 }, 'today'] };

const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const numberOf = (text) => (words.includes(text) ? words.indexOf(text) : Number(text));

export const invitationMention = (text) => /\binvit(?:e[ds]?|ations?|ing)\b/i.test(text);
export const isInvitation = (term) =>
  invitationMention(term) &&
  !/\b(?:declin\w*|refus\w*|unsent|failed|without|non[- ]?respon\w*|no|not|never|cancell\w*|reject\w*|exclud\w*|contraindicat\w*|exception\w*)\b/i.test(
    term,
  );

export function statedCounts(text) {
  const normal = text
    .toLowerCase()
    .replace(/\bsingle\b/g, 'one')
    .replace(
      /\b(once|twice|thrice)\b/g,
      (w) => ({ once: 'one time', twice: 'two times', thrice: 'three times' })[w],
    );
  return [
    ...normal.matchAll(
      /\b(?:(exactly|only|at least|more than|at most|no more than)\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?!days?|weeks?|months?|years?|hours?|mg|mmol)(?:[a-z-]+[ ]+){0,3}(?:invites?|invitations?|entries|visits?|events?|occasions?|records?|times?|consultations?|appointments?|codes?|doses?|tests?|readings?|results?)\b/g,
    ),
  ].map(([, op, n]) => ({
    op:
      op === 'at least' || op === 'more than'
        ? 'at least'
        : ['no more than', 'at most'].includes(op)
          ? 'at most'
          : 'exactly',
    n: numberOf(n) + (op === 'more than' ? 1 : 0),
  }));
}

// Count in the same clinical set and date window on both sides. The compiler
// supports > N. Exactly N means >= N and NOT > N, including when N is one.
export function counted(add, where, label, count) {
  const { op, n } = count;
  const atLeast =
    op === 'at most'
      ? null
      : add(
          'TEST',
          'At least ' + n + ' • ' + label,
          n === 1 ? where : [...where, { ask: 'more than', matches: n - 1 }],
        );
  if (op === 'at least') return atLeast;
  const over = add('EX', 'More than ' + n + ' • ' + label, [...where, { ask: 'more than', matches: n }]);
  return add('COUNT', op + ' ' + n + ' • ' + label, [], {
    ...(atLeast ? { 'in all': atLeast } : {}),
    'not in': over,
  });
}
