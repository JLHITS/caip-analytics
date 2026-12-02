/**
 * Where each CAIP Analysis figure is charted on the national dashboard.
 */

// The dashboard tab (and appointments sub-tab) that charts each figure, so a
// figure beside a finding can open the fuller picture behind it.
export const METRIC_SOURCES = Object.freeze({
  gpApptsPerCall: { tab: 'appointments', subTab: 'overview', label: 'Appointments overview' },
  gpApptsPer1000: { tab: 'appointments', subTab: 'gp-metrics', label: 'GP metrics' },
  gpApptOrOCPerDayPct: { tab: 'appointments', subTab: 'gp-metrics', label: 'GP metrics' },
  gpApptPerDayPct: { tab: 'appointments', subTab: 'gp-metrics', label: 'GP metrics' },
  otherApptPerDayPct: { tab: 'appointments', subTab: 'other-staff', label: 'Other staff' },
  dnaPct: { tab: 'appointments', subTab: 'dna', label: 'DNA rates' },
  sameDayPct: { tab: 'appointments', subTab: 'booking', label: 'Booking waits' },
  urgentSameDayPct: { tab: 'appointments', subTab: 'clinically-urgent', label: 'Clinically urgent' },
  nonUrgentWithin7DaysPct: { tab: 'appointments', subTab: 'clinically-urgent', label: 'Clinically urgent' },
  nonUrgentWithin14DaysPct: { tab: 'appointments', subTab: 'clinically-urgent', label: 'Clinically urgent' },
  urgencyCoveragePct: { tab: 'appointments', subTab: 'clinically-urgent', label: 'Clinically urgent' },
  inboundCallsPer1000: { tab: 'telephony', label: 'Telephony' },
  answeredCallsPer1000: { tab: 'telephony', label: 'Telephony' },
  missedCallsPer1000: { tab: 'telephony', label: 'Telephony' },
  missedCallPct: { tab: 'telephony', label: 'Telephony' },
  ocPer1000: { tab: 'online-consultations', label: 'Online consultations' },
  ocMedicalPct: { tab: 'online-consultations', label: 'Online consultations' },
  patientsPerGpWte: { tab: 'workforce', label: 'Workforce' },
  patientsPerClinicalWte: { tab: 'workforce', label: 'Workforce' },
});
