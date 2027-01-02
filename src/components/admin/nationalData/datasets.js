// What the portal calls each dataset, in the order NHS England's files are imported.

import { isoMonthToLabel } from '../../../data/appointmentTrendSchema.js';
import { formatNumber } from '../portal/format.js';

export const DATASETS = [
  { id: 'population', name: 'Patient list sizes' },
  { id: 'telephony', name: 'Telephony' },
  { id: 'online-consultations', name: 'Online consultations' },
  { id: 'workforce', name: 'Workforce' },
  { id: 'appointments', name: 'Appointments' },
];
export const datasetName = (id) => DATASETS.find((dataset) => dataset.id === id)?.name || id;
export const monthName = isoMonthToLabel;

const signed = (value) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(1)}`;

/** A check's figure: “38,868,945” or “55.5%”. */
export const checkValue = ({ isShare, value }) => (
  value === null ? 'Missing' : isShare ? `${value.toFixed(1)}%` : formatNumber(Math.round(value))
);
/** How far it moved: “+3.2%”, or “−0.4 points” for a share. */
export const checkChange = ({ isShare, change }) => (change === null ? '–' : `${signed(change)}${isShare ? ' points' : '%'}`);
/** What was expected, in the same terms. */
export const checkLimits = ({ isShare, change, previous, limits: [low, high] }) => {
  if (previous === null && isShare) return `${low}% or more`;
  return change === null ? 'No month to compare with' : `${signed(low)} to ${signed(high)}${isShare ? ' points' : '%'}`;
};
