import { getAppointmentSnapshot, loadAppointmentIndex } from '../data/nationalDataRepository.js';
import { loadPracticeList } from '../data/practiceList.js';
import { searchAppointmentPractices } from './parseNationalAppointments';

let latestMonth = null;

function loadLatestMonth() {
  latestMonth ||= loadAppointmentIndex()
    .then((index) => (index?.latest ? getAppointmentSnapshot(index.latest) : null))
    .catch((error) => { latestMonth = null; throw error; });
  return latestMonth;
}

/** Find practices by name, code, PCN or postcode in the latest published month. */
export async function searchPracticesByName(query, limit = 20) {
  // Postcodes and list sizes are a help, not a reason for the search to fail.
  const [snapshot, practiceList] = await Promise.all([loadLatestMonth(), loadPracticeList().catch(() => [])]);
  if (!snapshot?.practices?.length) return [];
  return searchAppointmentPractices(snapshot, query, limit).map((practice) => {
    const population = practiceList.find(({ odsCode }) => odsCode === practice.odsCode);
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
