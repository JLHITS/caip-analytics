import { loadAppointmentIndex } from '../../../data/nationalDataRepository.js';

/** Every month of national data, such as "October 2026", the newest first. */
export const loadMonths = async () => (await loadAppointmentIndex()).months.map(({ label }) => label).reverse();
