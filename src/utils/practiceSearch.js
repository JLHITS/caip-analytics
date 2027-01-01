import { getAppointmentSnapshot, loadAppointmentIndex } from '../data/nationalDataRepository.js';
import { searchAppointmentPractices } from './parseNationalAppointments';
import { getPracticeByODS } from './pracPopUtils';

let latestMonth = null;

function loadLatestMonth() {
  latestMonth ||= loadAppointmentIndex()
    .then((index) => (index?.latest ? getAppointmentSnapshot(index.latest) : null))
    .catch((error) => { latestMonth = null; throw error; });
  return latestMonth;
}

/** Find practices by name, code, PCN or postcode in the latest published month. */
export async function searchPracticesByName(query, limit = 20) {
  const snapshot = await loadLatestMonth();
  if (!snapshot?.practices?.length) return [];
  return searchAppointmentPractices(snapshot, query, limit).map((practice) => {
    const population = getPracticeByODS(practice.odsCode);
    return {
      odsCode: practice.odsCode,
      practiceName: practice.gpName,
      pcnName: practice.pcnName || '',
      icbName: practice.subICBName || practice.icbName || '',
      postcode: population?.postcode || '',
      population: population?.population ?? practice.listSize ?? null,
    };
  });
}
