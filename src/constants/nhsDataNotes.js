/**
 * Notes NHS England publishes alongside a month's data extracts. Each note is
 * shown at the top of the national dashboard tabs whose figures it affects, for
 * practices and PCNs alike.
 *
 * - month: the data month the note describes (e.g. 'August 2026').
 * - datasets: dashboard datasets affected — 'appointments', 'telephony',
 *   'online-consultations' and/or 'workforce'.
 * - summary: always shown. detail: optional, shown on request.
 * - affectedSuppliers: optional online consultation suppliers named by the note,
 *   matched against a practice's published supplier names.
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
    detail: 'Since production of August’s data, NHSE has received complete August submissions from EvergreenLife, iPlato and Silicon Practice. These will be included in a refreshed time series when September’s data is published, along with any other August data received prior to production of September’s publication.',
    affectedSuppliers: [/econsult/i, /evergreen/i, /iplato/i, /rapid health/i, /silicon practice/i],
  },
]);

/**
 * Notes for any of `months` that affect any of `datasets`, in publication order.
 */
export function getNhsDataNotes({ months = [], datasets = NHS_DATA_DATASETS } = {}) {
  const monthSet = new Set(months.filter(Boolean));
  const datasetSet = new Set(datasets);
  return NHS_DATA_NOTES.filter(note => (
    monthSet.has(note.month) && note.datasets.some(dataset => datasetSet.has(dataset))
  ));
}

/**
 * The supplier names (from `suppliers`) that a month's notes flag as having
 * submitted incomplete data for `dataset`.
 */
export function getAffectedSuppliers({ month, dataset, suppliers = [] }) {
  const patterns = getNhsDataNotes({ months: [month], datasets: [dataset] })
    .flatMap(note => note.affectedSuppliers || []);
  return suppliers.filter(supplier => patterns.some(pattern => pattern.test(supplier)));
}
