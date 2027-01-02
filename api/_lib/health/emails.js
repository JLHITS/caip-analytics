// What administrators are told about the health of the site.

import { formatTime } from '../../../src/components/admin/portal/format.js';

const link = { text: 'Open database health', section: 'database' };

export const attentionEmail = (problems) => ({
  subject: problems.length === 1
    ? `CAIP needs attention: ${problems[0].name}`
    : `CAIP needs attention: ${problems.length} things to look at`,
  tone: problems.some(({ status }) => status === 'critical') ? 'critical' : 'warning',
  paragraphs: ['A regular health check found something for an administrator to look at. You will only be emailed about it again if it gets worse.'],
  table: {
    columns: ['What', 'What was found', 'What to do'],
    rows: problems.map(({ name, summary, advice }) => [name, summary, advice]),
  },
  link,
});

export const outageEmail = ({ since, isSuspended }) => ({
  subject: isSuspended ? 'CAIP’s database has been suspended by Neon' : 'CAIP’s database is not answering',
  tone: 'critical',
  paragraphs: [
    isSuspended
      ? 'Neon has stopped the database because this month’s compute hours or network transfer have run out. It starts again on the first '
        + 'of next month, or as soon as the plan is changed: in Vercel, open Storage, choose caip-analytics, then Settings and Change Configuration. '
        + 'The Launch plan has no such limit and charges only for what is used.'
      : `The database could not be reached at ${formatTime(since)} and still cannot be. Neon’s status page, neonstatus.com, says whether it is having a fault.`,
    'Until the database is back, people cannot sign in, and shared dashboards, CAIP Analyses and this portal do not work. '
    + 'The national dashboards carry on from saved copies for now.',
  ],
  after: ['CAIP keeps trying every half hour, and will email you once the database answers again.'],
  link,
});

export const recoveredEmail = ({ since }) => ({
  subject: 'CAIP’s database is working again',
  tone: 'success',
  paragraphs: [`The database is answering again. It had been out of reach since ${formatTime(since)}.`],
  link,
});
