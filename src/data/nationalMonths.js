import { loadAppointmentIndex } from './nationalDataRepository.js';
import { loadNhsDataNotes } from './nhsDataNotes.js';
import {
  loadOnlineConsultationsIndex,
  loadTelephonyIndex,
  loadWorkforceIndex,
} from './supplementalDataRepository.js';

/**
 * Every month the national dashboard covers, oldest first: ['April 2023', …].
 * The notes about those months are ready too by the time this answers.
 */
export async function loadNationalMonths() {
  // The dashboard asks for these next. Starting them now means it has no wait,
  // and if one fails the tab it belongs to says so.
  Promise.allSettled([loadTelephonyIndex(), loadOnlineConsultationsIndex(), loadWorkforceIndex()]);
  const [index] = await Promise.all([loadAppointmentIndex(), loadNhsDataNotes()]);
  return index.months.map(({ label }) => label);
}
