// How sending an email to subscribers went, in words. `result` is the server's answer.

import { formatNumber } from '../portal/format.js';

const NAMED = 10;
const list = new Intl.ListFormat('en-GB');

export const people = (count) => `${formatNumber(count)} subscriber${count === 1 ? '' : 's'}`;

/** Who an email did not reach, or nothing if it reached everyone. */
export function describeMissed({ failed, remaining, failures }) {
  const names = failures.slice(0, NAMED).map(({ email }) => email);
  if (failed > NAMED) names.push(`${formatNumber(failed - NAMED)} more`);
  return [
    failed > 0 && `It couldn’t be delivered to ${list.format(names)}.`,
    remaining > 0 && `There wasn’t time to reach the other ${formatNumber(remaining)}.`,
  ].filter(Boolean).join(' ');
}

/** How it went, as a message for `useTask`. */
export function describeResult(result) {
  const { sent, targeted, failed, remaining, failures } = result;
  const reached = sent === 0 ? 'error' : 'warning';
  return {
    tone: failed + remaining > 0 ? reached : 'success',
    text: [
      `Sent to ${formatNumber(sent)} of ${people(targeted)}.`,
      describeMissed(result),
      sent === 0 && failures[0]?.error,
    ].filter(Boolean).join(' '),
  };
}
