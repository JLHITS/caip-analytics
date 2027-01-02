// What administrators are told as a month of data arrives.

import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import { datasetName, publicationPage } from './datasets.js';

const whole = (value) => Math.round(value).toLocaleString('en-GB');
const signed = (value, digits = 1) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}`;

/** A check's figure in words: “38,868,945 (+3.2%)” or “55.5% (−0.4 points)”. */
export function describeCheck({ isShare, value, change }) {
  if (value === null) return 'Missing';
  const figure = isShare ? `${value.toFixed(1)}%` : whole(value);
  return change === null ? figure : `${figure} (${signed(change)}${isShare ? ' points' : '%'})`;
}

// The one figure that best sums up each dataset.
const HEADLINES = {
  population: 'Registered patients',
  telephony: 'Calls received',
  'online-consultations': 'Submissions',
  workforce: 'Staff (full-time equivalent)',
  appointments: 'Appointments',
};

const portal = (text) => ({ text, section: 'data' });

export const publishedEmail = (run) => {
  const month = isoMonthToLabel(run.month);
  return {
    subject: `${month} data is live on CAIP`,
    tone: 'success',
    paragraphs: [`CAIP fetched and checked the ${month} files from NHS England and put them on the dashboards.`],
    table: {
      columns: ['Dataset', 'Practices', 'Total, and change on the month before'],
      rows: run.files.map(({ dataset, practices, checks }) => {
        const headline = checks.find(({ name }) => name === HEADLINES[dataset]);
        return [datasetName(dataset), whole(practices), `${describeCheck(headline)} ${HEADLINES[dataset].toLowerCase()}`];
      }),
    },
    after: [
      'Two things are left for you: read what NHS England says about the month and add a note if any figures are incomplete, '
      + 'then run the monthly CAIP Analyses.',
    ],
    link: portal('See the data'),
  };
};

export const reviewEmail = (run, failed) => {
  const month = isoMonthToLabel(run.month);
  return {
    subject: `${month} data is waiting for you to publish it`,
    tone: failed.length > 0 ? 'warning' : 'info',
    paragraphs: [
      failed.length > 0
        ? `Every ${month} file is in, but these figures moved further than they normally do. Nothing changes on the dashboards until you publish.`
        : `Every ${month} file is in and passed its checks. Nothing changes on the dashboards until you publish.`,
      ...(run.problem ? [`Publishing was tried and failed: ${run.problem}`] : []),
    ],
    table: failed.length > 0 ? {
      columns: ['Dataset', 'Figure', 'This month, and change on the one before'],
      rows: failed.map((check) => [datasetName(check.dataset), check.name, describeCheck(check)]),
    } : null,
    link: portal('Check and publish'),
  };
};

export const failedEmail = (run) => {
  const month = isoMonthToLabel(run.month);
  return {
    subject: `${month} data: a file could not be imported`,
    tone: 'warning',
    paragraphs: [`CAIP could not import everything for ${month}. The dashboards are unchanged.`],
    table: {
      columns: ['Dataset', 'What went wrong'],
      rows: run.files.filter(({ status }) => status === 'failed').map(({ dataset, problem }) => [datasetName(dataset), problem]),
    },
    link: portal('Open national data'),
  };
};

export const filesNeededEmail = (month, publications) => ({
  subject: `${isoMonthToLabel(month)} data is out: please add the files`,
  tone: 'info',
  paragraphs: [
    `NHS England has published every ${isoMonthToLabel(month)} dataset, but CAIP could not pick up these files by itself. `
    + 'Download each one from its page, then drop them all into the admin portal together. CAIP recognises, checks and imports them.',
  ],
  table: {
    columns: ['Dataset', 'Where to download it'],
    rows: publications.map(({ dataset, pageUrl }) => [
      datasetName(dataset), { text: 'NHS England page', url: pageUrl || publicationPage(dataset, month) },
    ]),
  },
  link: portal('Add the files'),
});

export const readyToFetchEmail = (month) => ({
  subject: `${isoMonthToLabel(month)} data is ready to fetch`,
  tone: 'info',
  paragraphs: [
    `NHS England has published every ${isoMonthToLabel(month)} dataset and CAIP has found all the files. `
    + 'Automatic fetching is switched off, so they are waiting for you.',
  ],
  link: portal('Fetch them now'),
});
