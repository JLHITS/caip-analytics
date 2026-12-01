/**
 * Notes NHS England publishes alongside a month's data extracts. Each note is
 * shown at the top of the national dashboard tabs whose figures it affects, for
 * practices and PCNs alike.
 *
 * - month: the data month the note describes (e.g. 'August 2026').
 * - months: optional, every data month the note describes when NHS England
 *   flags several (defaults to [month]). The note is still shown only once.
 * - datasets: dashboard datasets affected — 'appointments', 'telephony',
 *   'online-consultations' and/or 'workforce'.
 * - summary: always shown. detail: optional, shown on request.
 * - affectedSuppliers: optional online consultation suppliers named by the note,
 *   matched against a practice's published supplier names.
 * - newSuppliers: optional online consultation suppliers the note says supplied
 *   data for the first time, matched the same way.
 */

export const NHS_DATA_DATASETS = Object.freeze([
  'appointments',
  'telephony',
  'online-consultations',
  'workforce',
]);

export const NHS_DATA_NOTES = Object.freeze([
  {
    id: '2026-04-oc-incomplete',
    month: 'April 2026',
    datasets: ['online-consultations'],
    title: 'Incomplete data for April 2026',
    summary: 'NHSE received partial submissions for April 2026 from EConsult, iPlato and Klinik, so data for practices using these systems will be incomplete.',
    affectedSuppliers: [/econsult/i, /iplato/i, /klinik/i],
  },
  {
    id: '2026-08-registered-patients',
    month: 'August 2026',
    datasets: ['appointments', 'telephony', 'online-consultations', 'workforce'],
    title: 'Reduction in total number of registered patients',
    summary: 'The total number of registered patients in England has declined by 198,600 in August 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
  },
  {
    id: '2026-08-oc-incomplete',
    month: 'August 2026',
    datasets: ['online-consultations'],
    title: 'Incomplete data submissions for August',
    summary: 'Incomplete data submissions for August 2026 were received from EConsult, EvergreenLife, iPlato, Rapid Health and Silicon Practice. Data for practices using these systems will be incomplete.',
    detail: 'NHSE’s September 2026 publication refreshed the national time series with the late August submissions: August now totals 8,177,451 submissions from 5,940 practices (originally 7,250,521 from 5,176), with no supplier still marked incomplete. The refresh covers national totals only, so the August practice figures shown here remain those from the original August release.',
    affectedSuppliers: [/econsult/i, /evergreen/i, /iplato/i, /rapid health/i, /silicon practice/i],
  },
  {
    id: '2026-09-registered-patients',
    month: 'September 2026',
    datasets: ['appointments', 'telephony', 'online-consultations', 'workforce'],
    title: 'Reduction in total number of registered patients',
    summary: 'The total number of registered patients in England has declined by 118,255 in September 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
  },
  {
    id: '2026-09-oc-new-suppliers',
    month: 'September 2026',
    datasets: ['online-consultations'],
    title: 'New suppliers',
    summary: 'Archvale Ltd and GP Triage have supplied data for the first time in September 2026. GP Triage have provided data back to May 2026.',
    detail: 'GP Triage’s earlier months are included only in NHSE’s refreshed national time series, so practice figures shown here for May to August 2026 do not include them.',
    newSuppliers: [/archvale/i, /gp triage/i],
  },
  {
    id: '2026-09-oc-incomplete',
    month: 'September 2026',
    datasets: ['online-consultations'],
    title: 'Incomplete data for September',
    summary: 'Partial submissions have been received from Rapid Health, GP Triage, Archvale Ltd and Silicon Practice for September 2026, so data for practices using these systems will be incomplete.',
    detail: 'NHSE’s October 2026 publication revised the national September total to 9,801,392 submissions from 5,965 practices (originally 9,729,087), and now lists only Archvale, GP Triage and Silicon Practice as partial. The revision covers national totals only, so the September practice figures shown here remain those from the original September release.',
    affectedSuppliers: [/rapid health/i, /gp triage/i, /archvale/i, /silicon practice/i],
  },
  {
    id: '2026-10-registered-patients',
    month: 'October 2026',
    datasets: ['appointments', 'telephony', 'online-consultations', 'workforce'],
    title: 'Reduction in total number of registered patients',
    summary: 'The total number of registered patients in England has declined by 105,684 in October 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
  },
  {
    id: '2026-10-oc-coverage',
    month: 'October 2026',
    months: ['July 2026', 'August 2026', 'September 2026', 'October 2026'],
    datasets: ['online-consultations'],
    title: 'Incomplete practice coverage',
    summary: 'NHSE is aware of a technical issue with one of its suppliers where data has not been included for all practices since July 2026, and is working with the affected supplier to rectify it.',
    detail: 'NHSE has not named the supplier, so practices it affects cannot be flagged individually. Figures for July to October 2026 may be understated for some practices.',
  },
  {
    id: '2026-10-oc-incomplete',
    month: 'October 2026',
    datasets: ['online-consultations'],
    title: 'Incomplete data for October',
    summary: 'Partial submissions have been received from GP Triage, OneAdvanced, Silicon Practice and Smart General Practice for October 2026, so data for practices using these systems will be incomplete.',
    affectedSuppliers: [/gp triage/i, /one\s*advanced|patchs/i, /silicon practice/i, /smart general practice/i],
  },
]);

const noteMonths = note => note.months || [note.month];

/**
 * Notes for any of `months` that affect any of `datasets`, in publication order.
 */
export function getNhsDataNotes({ months = [], datasets = NHS_DATA_DATASETS } = {}) {
  const monthSet = new Set(months.filter(Boolean));
  const datasetSet = new Set(datasets);
  return NHS_DATA_NOTES.filter(note => (
    noteMonths(note).some(month => monthSet.has(month))
    && note.datasets.some(dataset => datasetSet.has(dataset))
  ));
}

/**
 * The supplier names (from `suppliers`) that a month's notes flag as having
 * submitted incomplete data for `dataset`.
 */
export function getAffectedSuppliers({ month, dataset, suppliers = [] }) {
  return suppliersNamedBy('affectedSuppliers', { month, dataset, suppliers });
}

/**
 * The supplier names (from `suppliers`) that a month's notes say supplied
 * `dataset` data for the first time.
 */
export function getNewSuppliers({ month, dataset, suppliers = [] }) {
  return suppliersNamedBy('newSuppliers', { month, dataset, suppliers });
}

function suppliersNamedBy(field, { month, dataset, suppliers }) {
  const patterns = getNhsDataNotes({ months: [month], datasets: [dataset] })
    .flatMap(note => note[field] || []);
  return suppliers.filter(supplier => patterns.some(pattern => pattern.test(supplier)));
}
