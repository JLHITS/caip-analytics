// The NHS England publications behind each month of national data, and how to
// recognise them: on GOV.UK's calendar, on the NHS website and when uploaded.

import { isoMonthToLabel, monthLabelToIso } from '../../../src/data/appointmentTrendSchema.js';

const PAGES = 'https://digital.nhs.uk/data-and-information/publications/statistical';
const MONTH = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i;

/** In the order they are imported: telephony takes its list sizes from the first. */
export const RELEASE_DATASETS = Object.freeze([
  {
    id: 'population',
    name: 'Patient list sizes',
    publication: 'Patients Registered at a GP Practice',
    page: 'patients-registered-at-a-gp-practice',
    file: /^gp reg pat prac all\b.*\.(csv|zip)$/,
  },
  {
    id: 'telephony',
    name: 'Telephony',
    publication: 'Cloud Based Telephony Data in General Practice',
    page: 'cloud-based-telephony-data-in-general-practice',
    file: /telephony.*summary.*\.xlsx$/,
  },
  {
    id: 'online-consultations',
    name: 'Online consultations',
    publication: 'Submissions via Online Consultation Systems in General Practice',
    page: 'submissions-via-online-consultation-systems-in-general-practice',
    file: /^submissions via (oc|online consultation)s?\b.*\.xlsx$/,
  },
  {
    id: 'workforce',
    name: 'Workforce',
    publication: 'General Practice Workforce',
    page: 'general-and-personal-medical-services',
    // Its pages are named after the day the staff were counted: 30-november-2026.
    namedByDay: true,
    file: /^gpwpracticecsv.*\.zip$|practice level detailed.*\.(csv|zip)$/,
  },
  {
    id: 'appointments',
    name: 'Appointments',
    publication: 'Appointments in General Practice',
    page: 'appointments-in-general-practice',
    file: /annex ?1 practice level.*\.xlsx$/,
  },
]);

export const RELEASE_DATASET_IDS = Object.freeze(RELEASE_DATASETS.map(({ id }) => id));
export const releaseDataset = (id) => RELEASE_DATASETS.find((dataset) => dataset.id === id) || null;
export const datasetName = (id) => releaseDataset(id)?.name || id;

/** '2026-12' and 1 give '2027-01'. */
export function addMonths(month, count) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

/** The data month named in a title or file name, such as '2026-11', or null. */
export function monthInText(text) {
  const match = MONTH.exec(String(text ?? '').replace(/_/g, ' '));
  return match ? monthLabelToIso(`${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()} ${match[2]}`) : null;
}

/** Which dataset and month a publication's title is about, or null. */
export function readTitle(title) {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const dataset = RELEASE_DATASETS.find(({ publication }) => text.startsWith(publication.toLowerCase()));
  const month = monthInText(title);
  return dataset && month ? { dataset: dataset.id, month } : null;
}

/** The NHS page for a month. Its address has followed the same pattern for years. */
export function publicationPage(id, month) {
  const { page, namedByDay } = releaseDataset(id);
  const name = isoMonthToLabel(month).toLowerCase().replace(' ', '-');
  if (!namedByDay) return `${PAGES}/${page}/${name}`;
  const [year, number] = month.split('-').map(Number);
  return `${PAGES}/${page}/${new Date(Date.UTC(year, number, 0)).getUTCDate()}-${name}`;
}

/** File names reach us with underscores, encoded spaces and several kinds of dash. */
export function plainFileName(name) {
  let text = String(name ?? '').split(/[\\/]/).at(-1);
  try { text = decodeURIComponent(text); } catch { /* A stray % is just a character. */ }
  return text.replace(/[+_\u2010-\u2015-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Which dataset a file belongs to, going by the name NHS England gave it. */
export function datasetForFileName(name) {
  const plain = plainFileName(name).replace(/^\d+ (?=general practice)/, '');
  return RELEASE_DATASETS.find(({ file }) => file.test(plain))?.id || null;
}
