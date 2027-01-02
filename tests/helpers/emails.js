// With EMAIL_LOG_ONLY set, emails are printed instead of sent.

import process from 'node:process';

process.env.EMAIL_LOG_ONLY = '1';

/** Every email sent while `work` runs, as `{ to, subject, text }`. */
export async function emailsDuring(t, work) {
  const printed = t.mock.method(console, 'log', () => {});
  const result = await work();
  const emails = printed.mock.calls.map(({ arguments: [text] }) => /Email to (.*)\nSubject: (.*)\n\n([^]*)\n---/.exec(text))
    .filter(Boolean).map(([, to, subject, text]) => ({ to, subject, text }));
  printed.mock.restore();
  return { result, emails };
}
