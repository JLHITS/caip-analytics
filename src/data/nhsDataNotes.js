/**
 * Notes NHS England publishes alongside a month's figures. Administrators add
 * them in the portal. Each is shown at the top of the national dashboard tabs
 * whose figures it affects, for practices and PCNs alike:
 *
 * - months: every data month the note describes, such as 'August 2026'.
 * - datasets: dashboard datasets affected.
 * - title and summary: always shown. detail: shown on request, or ''.
 * - affectedSystems: online consultation systems the note says sent incomplete
 *   data, by id in src/constants/ocSuppliers.js.
 * - newSystems: systems the note says supplied data for the first time.
 */

import { resolveOcSupplier } from '../constants/ocSuppliers.js';

const NOTES_URL = '/data/notes.json';

export const NHS_DATA_DATASETS = Object.freeze([
  'appointments',
  'telephony',
  'online-consultations',
  'workforce',
]);

let notes = [];

export const setNhsDataNotes = (next) => { notes = next; };

/**
 * Fetch the notes. The national dashboard waits for this before it opens, so
 * the functions below can answer straight away. It works without them if need be.
 */
export async function loadNhsDataNotes() {
  try {
    const response = await fetch(NOTES_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    setNhsDataNotes((await response.json()).notes);
  } catch (error) {
    console.warn('The NHS England data notes could not be loaded:', error);
  }
}

/**
 * Notes for any of `months` that affect any of `datasets`, in publication order.
 */
export function getNhsDataNotes({ months = [], datasets = NHS_DATA_DATASETS } = {}) {
  return notes.filter((note) => (
    note.months.some((month) => months.includes(month))
    && note.datasets.some((dataset) => datasets.includes(dataset))
  ));
}

/**
 * The supplier names (from `suppliers`) that a month's notes flag as having
 * submitted incomplete data for `dataset`.
 */
export function getAffectedSuppliers({ month, dataset, suppliers = [] }) {
  return suppliersNamedBy('affectedSystems', { month, dataset, suppliers });
}

/**
 * The supplier names (from `suppliers`) that a month's notes say supplied
 * `dataset` data for the first time.
 */
export function getNewSuppliers({ month, dataset, suppliers = [] }) {
  return suppliersNamedBy('newSystems', { month, dataset, suppliers });
}

function suppliersNamedBy(field, { month, dataset, suppliers }) {
  const systems = getNhsDataNotes({ months: [month], datasets: [dataset] }).flatMap((note) => note[field]);
  return suppliers.filter((supplier) => systems.includes(resolveOcSupplier(supplier).id));
}
