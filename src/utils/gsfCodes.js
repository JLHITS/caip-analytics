// Codes behind the GSF Report (TPP SystmOne).
//
// This file has two jobs:
//   1. Document exactly what the bundled SystmOne report (src/assets/gsf.rpt)
//      searches for, so practices can check it against their own EPaCCS coding.
//   2. Tell the parser what each code means, so a coded entry in the export
//      becomes a GSF stage, a tick, a place, etc. in the tool.
//
// Descriptions are the CTV3 (Read v3) terms. Codes starting with "Y" are TPP
// local codes; TPP does not publish their descriptions, so they are listed
// without one. tests/gsfCodes.test.js checks the code lists below against the
// .rpt file, so update both together.

export const GSF_REPORT = {
  name: '*GSF Register All Patients (To Run)* - 2020 Version 1',
  folder: 'EPaCCS Register',
  // Main search: coded entries matched on exactly these codes
  exactCodes: [
    '6751.', '8GE9.', '9EB5.', 'X79rO', 'Xa9t5', 'XaINP', 'XaIlh', 'XaIlj', 'XaIsy', 'XaJOG',
    'XaKyh', 'XaLwc', 'XaMig', 'XaPmq', 'XaQIy', 'XaQjO', 'XaR4m', 'XaR4n', 'XaR4u', 'XaR4x',
    'XaR4y', 'XaRFG', 'XaVzA', 'XaY56', 'XaYld', 'XaYlh', 'XaYv4', 'XaZZn', 'XaZfO', 'XaZfP',
    'XaaYI', 'XaaYJ', 'XaaYK', 'XaaYM', 'Xaad6', 'XabEm', 'Xaexh', 'Y1016', 'Y1802', 'Y1fc1',
    'YA477', 'YA481', 'YA514',
  ],
  // Main search: coded entries matched on these codes and all of their child codes
  withChildCodes: ['Xa9tR', 'XaE4n', 'XaEKH', 'XaIpX', 'XaJv2', 'XaQTP', 'XaXUb', 'Y104a', 'Y104b'],
  // Linked reports the breakdown can include as columns
  childReports: [
    {
      name: 'QOF Palliative Care Register',
      finds: 'Patients on the QOF palliative care register (PALCARE)',
      column: 'QOF',
    },
    {
      name: 'QOF - Cancer, QOF - CKD, QOF - COPD, QOF - Dementia, QOF - Heart Failure',
      finds: 'Patients on each QOF disease register (CAN, CKD, COPD, DEM, HF)',
      column: 'Diagnosis breakdown',
    },
    {
      name: 'GSF Info - ReSPECT Letter Scanned',
      finds: 'Patients with a scanned letter of letter type ID 288466 (the ReSPECT form)',
      column: 'ReSPECT',
    },
    {
      name: 'GSF Info - Patient carer',
      finds: 'Patients with a carer relationship recorded',
      column: 'Carer Recorded',
    },
  ],
};

// One group per column (or dashboard indicator) in the tool
export const GSF_CODE_GROUPS = [
  { id: 'stage', column: 'Stage (RAG)', rule: 'The most recent GSF stage code (by Event date) sets the colour.' },
  { id: 'resus', column: 'Resus', rule: 'The most recent CPR status code wins. "Resuscitation discussed" codes fill the Resus Discussed indicator.' },
  { id: 'epaccs', column: 'EPaCCS', rule: 'Ticked when consent to share the end of life care coordination record is recorded. A later withdrawal removes the tick.' },
  { id: 'lpa', column: 'LPA', rule: 'Ticked when any of these codes is recorded.' },
  { id: 'adrt', column: 'ADRT', rule: 'Ticked when any of these codes is recorded.' },
  { id: 'respect', column: 'ReSPECT', rule: 'CTV3 has no ReSPECT code. Ticked when the patient is in the "GSF Info - ReSPECT Letter Scanned" linked report, or when a coded entry\'s description contains "ReSPECT".' },
  { id: 'ppc', column: 'PPC', rule: 'Shows the place from the most recent preferred place of care code.' },
  { id: 'ppd', column: 'PPD', rule: 'Shows the place from the most recent preferred place of death code. A recorded place or a discussion code fills the PPD Discussed indicator.' },
  { id: 'place_of_death', column: 'Actual Place of Death', rule: 'The most recent place of death code, compared with the PPD for deceased patients.' },
  { id: 'anticipatory', column: 'Ant. Meds', rule: 'Ticked when anticipatory medication is issued or prescribed.' },
  { id: 'ds1500', column: 'DS1500', rule: 'Ticked when the code is recorded, or a description mentions DS1500 or SR1 (which replaced DS1500).' },
  { id: 'fast_track', column: 'Fast Track', rule: 'Shows the most recent fast track status.' },
  { id: 'syringe', column: 'Syringe Pump', rule: 'Shows the most recent syringe driver code.' },
  { id: 'aware', column: 'Aware of Prognosis', rule: 'The most recent aware / unaware code wins.' },
  { id: 'carer', column: 'Carer Needs Assessed', rule: 'Carer Recorded comes from the "GSF Info - Patient carer" linked report; these codes cover carer assessments.' },
  { id: 'bereavement', column: 'Bereavement Support', rule: 'Ticked when the code is recorded.' },
  { id: 'death_discussed', column: 'Death Discussed at GSF', rule: 'Ticked when a GSF After Death Analysis is recorded.' },
  { id: 'hospice_at_home', column: 'Hospice at Home', rule: 'The SystmOne search does not look for this code, so the indicator only fills if you add it to the report.' },
  { id: 'other', column: 'Not shown as a column', rule: 'These codes bring a patient into the report but do not fill a column.' },
  { id: 'local', column: 'TPP local codes', rule: 'Descriptions are not published by TPP - check them in SystmOne. The tool reads their description if it mentions ReSPECT, a GSF stage, CPR status and so on.' },
];

// Every code the parser understands.
//   set:    patient fields the code sets
//   shows:  what appears in the tool
//   parent: the code in the search it is expected to come through under
export const GSF_CODES = [
  // GSF stage
  { code: 'XaJv2', group: 'stage', term: 'On gold standards palliative care framework', set: { onGsfRegister: true }, shows: 'No colour on its own' },
  { code: 'XaZb7', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework prognostic indicator stage A (blue) - year plus prognosis', set: { gsfStage: 'blue' }, shows: 'Blue' },
  { code: 'XaZbA', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework prognostic indicator stage B (green) - months prognosis', set: { gsfStage: 'green' }, shows: 'Green' },
  { code: 'XaZbD', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework prognostic indicator stage C (yellow) - weeks prognosis', set: { gsfStage: 'amber' }, shows: 'Amber' },
  { code: 'XaZbE', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework prognostic indicator stage D (red) - days prognosis', set: { gsfStage: 'red' }, shows: 'Red' },
  { code: 'XaX46', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework supportive care stage 3 - last days: category B - months prognosis', set: { gsfStage: 'green' }, shows: 'Green' },
  { code: 'XaR5A', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework supportive care stage 3 - last days: category C - weeks prognosis', set: { gsfStage: 'amber' }, shows: 'Amber' },
  { code: 'XaR5B', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework supportive care stage 3 - last days: category D - days prognosis', set: { gsfStage: 'red' }, shows: 'Red' },
  { code: 'XaR50', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework supportive care stage 1 - advancing disease', shows: 'No colour (no prognosis period)' },
  { code: 'XaR53', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework supportive care stage 2 - increasing decline', shows: 'No colour (no prognosis period)' },
  { code: 'XaZax', group: 'stage', parent: 'XaJv2', term: 'Gold standards framework prognostic indicator', shows: 'No colour on its own' },

  // CPR status
  { code: 'Xa9tR', group: 'resus', term: 'Resuscitation status', shows: 'No status on its own' },
  { code: 'Xa9tS', group: 'resus', parent: 'Xa9tR', term: 'For resuscitation', set: { resuscitationStatus: 'for_resus' }, shows: 'For CPR' },
  { code: 'XaZVX', group: 'resus', parent: 'Xa9tR', term: 'For attempted cardiopulmonary resuscitation', set: { resuscitationStatus: 'for_resus' }, shows: 'For CPR' },
  { code: 'Xa9tT', group: 'resus', parent: 'Xa9tR', term: 'Not for resuscitation', set: { resuscitationStatus: 'not_for_resus' }, shows: 'DNACPR' },
  { code: 'XaZ9c', group: 'resus', parent: 'Xa9tR', term: 'Not for attempted CPR (cardiopulmonary resuscitation)', set: { resuscitationStatus: 'not_for_resus' }, shows: 'DNACPR' },
  { code: 'XaLwc', group: 'resus', term: 'Resuscitation discussed with patient', set: { resuscitationDiscussed: true }, shows: 'Resus Discussed indicator' },
  { code: 'XaLwd', group: 'resus', term: 'Resuscitation discussed with carer', set: { resuscitationDiscussed: true }, shows: 'Resus Discussed indicator' },
  { code: 'XaZZn', group: 'resus', term: 'Not aware of do not attempt cardiopulmonary resuscitation clinical decision', shows: 'Not shown' },

  // EPaCCS sharing consent
  { code: 'XaaYI', group: 'epaccs', term: 'Consent given for sharing end of life care coordination record', set: { epaccsSharing: true }, shows: 'Tick' },
  { code: 'XaaYK', group: 'epaccs', term: 'Best interest decision taken (Mental Capacity Act 2005) for sharing end of life care coordination record', set: { epaccsSharing: true }, shows: 'Tick' },
  { code: 'XaaYL', group: 'epaccs', term: 'Consent given by legitimate patient representative for sharing end of life care coordination record', set: { epaccsSharing: true }, shows: 'Tick' },
  { code: 'XaaYM', group: 'epaccs', term: 'Consent given by appointed person with lasting power of attorney for personal welfare (Mental Capacity Act 2005) for sharing end of life care coordination record', set: { epaccsSharing: true }, shows: 'Tick' },
  { code: 'XaaYJ', group: 'epaccs', term: 'Withdrawal of consent for sharing end of life care coordination record', set: { epaccsSharing: false }, shows: 'No tick (if most recent)' },

  // Lasting power of attorney
  { code: 'XaYlh', group: 'lpa', term: 'Has appointed person with personal welfare lasting power of attorney with authority for life sustaining decisions (Mental Capacity Act 2005)', set: { lpa: true }, shows: 'Tick' },
  { code: 'XaYlg', group: 'lpa', term: 'Has appointed person with personal welfare lasting power of attorney (Mental Capacity Act 2005)', set: { lpa: true }, shows: 'Tick' },
  { code: 'XaOc5', group: 'lpa', term: 'Lasting power of attorney personal welfare', set: { lpa: true }, shows: 'Tick' },

  // Advance decision to refuse treatment
  { code: 'XaYld', group: 'adrt', term: 'Has ADRT (advance decision to refuse treatment) (Mental Capacity Act 2005)', set: { adrt: true }, shows: 'Tick' },
  { code: 'XaYv4', group: 'adrt', term: 'Has involved healthcare professional in discussion about ADRT (advance decision to refuse treatment) (Mental Capacity Act 2005)', set: { adrt: true }, shows: 'Tick' },
  { code: 'XaYle', group: 'adrt', term: 'Has advance decision to refuse life sustaining treatment (Mental Capacity Act 2005)', set: { adrt: true }, shows: 'Tick' },
  { code: 'XaVy8', group: 'adrt', term: 'Advance decision to refuse treatment signed', set: { adrt: true }, shows: 'Tick' },

  // Preferred place of care
  { code: 'XaQTP', group: 'ppc', term: 'Preferred place of care', shows: 'No place on its own' },
  { code: 'XaQTk', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - home', set: { preferredPlaceCare: 'home' }, shows: 'Home' },
  { code: 'XaQU3', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - hospice', set: { preferredPlaceCare: 'hospice' }, shows: 'Hospice' },
  { code: 'XaQU4', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - community hospital', set: { preferredPlaceCare: 'community_hospital' }, shows: 'Community Hospital' },
  { code: 'XaQU5', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - hospital', set: { preferredPlaceCare: 'hospital' }, shows: 'Hospital' },
  { code: 'XaQU7', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - nursing home', set: { preferredPlaceCare: 'nursing_home' }, shows: 'Nursing Home' },
  { code: 'XaR4l', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care residential (?AND?OR[care])', set: { preferredPlaceCare: 'residential_home' }, shows: 'Residential Home' },
  { code: 'XaaYt', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - care home', set: { preferredPlaceCare: 'care_home' }, shows: 'Care Home' },
  { code: 'Xaad6', group: 'ppc', parent: 'XaQTP', term: "Preferred place of care - relative's home", set: { preferredPlaceCare: 'relatives_home' }, shows: "Relative's Home" },
  { code: 'XaR4m', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - learning disability unit', set: { preferredPlaceCare: 'learning_disability_unit' }, shows: 'LD Unit' },
  { code: 'XaR4n', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - mental health unit', set: { preferredPlaceCare: 'mental_health_unit' }, shows: 'MH Unit' },
  { code: 'XaR4x', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - discussed with patient', shows: 'Not shown (no place)' },
  { code: 'XaR4y', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - discussed with family', shows: 'Not shown (no place)' },
  { code: 'XaR55', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - patient unable to express preference', shows: 'Not shown (no place)' },
  { code: 'XaR7D', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - patient declined to participate', shows: 'Not shown (no place)' },
  { code: 'XaX2M', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - discussion not appropriate', shows: 'Not shown (no place)' },
  { code: 'XaasH', group: 'ppc', parent: 'XaQTP', term: 'Preferred place of care - patient undecided', shows: 'Not shown (no place)' },

  // Preferred place of death
  { code: 'XaIpX', group: 'ppd', term: 'Preferred place of death', shows: 'No place on its own' },
  { code: 'Xa9t5', group: 'ppd', term: 'Preferences relating to death and dying', shows: 'Not shown' },
  { code: 'XaJ3g', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: home', set: { preferredPlaceDeath1: 'home', ppdDiscussed: true }, shows: 'Home' },
  { code: 'XaJ3h', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: hospice', set: { preferredPlaceDeath1: 'hospice', ppdDiscussed: true }, shows: 'Hospice' },
  { code: 'XaJ3i', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: community hospital', set: { preferredPlaceDeath1: 'community_hospital', ppdDiscussed: true }, shows: 'Community Hospital' },
  { code: 'XaJ3j', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: hospital', set: { preferredPlaceDeath1: 'hospital', ppdDiscussed: true }, shows: 'Hospital' },
  { code: 'XaJ3k', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: nursing home', set: { preferredPlaceDeath1: 'nursing_home', ppdDiscussed: true }, shows: 'Nursing Home' },
  { code: 'XaQiX', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: residential home', set: { preferredPlaceDeath1: 'residential_home', ppdDiscussed: true }, shows: 'Residential Home' },
  { code: 'XaVww', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: care home', set: { preferredPlaceDeath1: 'care_home', ppdDiscussed: true }, shows: 'Care Home' },
  { code: 'XaR4q', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: learning disability unit', set: { preferredPlaceDeath1: 'learning_disability_unit', ppdDiscussed: true }, shows: 'LD Unit' },
  { code: 'XaR4s', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: mental health unit', set: { preferredPlaceDeath1: 'mental_health_unit', ppdDiscussed: true }, shows: 'MH Unit' },
  { code: 'XaYsj', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: usual place of residence', set: { preferredPlaceDeath1: 'usual_residence', ppdDiscussed: true }, shows: 'Usual Residence' },
  { code: 'Xabkj', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: hospice community lodge', set: { preferredPlaceDeath1: 'hospice', ppdDiscussed: true }, shows: 'Hospice' },
  { code: 'XaIsy', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death discussed with patient', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XaIsx', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death discussed with significant other', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XaR4u', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: discussed with family', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XaQzq', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: patient unable to express preference', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XaQzt', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: patient undecided', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XafTD', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: no preference', set: { ppdDiscussed: true }, shows: 'PPD Discussed indicator' },
  { code: 'XaQzr', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: discussion not appropriate', shows: 'Not shown' },
  { code: 'XaXOt', group: 'ppd', parent: 'XaIpX', term: 'Preferred place of death: patient declined discussion', shows: 'Not shown' },

  // Actual place of death
  { code: 'XaEKH', group: 'place_of_death', term: 'Place of death', shows: 'No place on its own' },
  { code: '9491.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died at home', set: { actualPlaceDeath: 'home' }, shows: 'Home' },
  { code: '9493.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in nursing home', set: { actualPlaceDeath: 'nursing_home' }, shows: 'Nursing Home' },
  { code: '9494.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in residential institution NOS', set: { actualPlaceDeath: 'residential_home' }, shows: 'Residential Home' },
  { code: '9495.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in hospital', set: { actualPlaceDeath: 'hospital' }, shows: 'Hospital' },
  { code: '8HG..', group: 'place_of_death', parent: 'XaEKH', term: 'Died in hospital', set: { actualPlaceDeath: 'hospital' }, shows: 'Hospital' },
  { code: 'XaEK5', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in hospice', set: { actualPlaceDeath: 'hospice' }, shows: 'Hospice' },
  { code: 'Xabkk', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in hospice community lodge', set: { actualPlaceDeath: 'hospice' }, shows: 'Hospice' },
  { code: 'XaJ2g', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in community hospital', set: { actualPlaceDeath: 'community_hospital' }, shows: 'Community Hospital' },
  { code: 'XaVwv', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in care home', set: { actualPlaceDeath: 'care_home' }, shows: 'Care Home' },
  { code: 'Xaafy', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in usual place of residence', set: { actualPlaceDeath: 'usual_residence' }, shows: 'Usual Residence' },
  { code: 'Xac3V', group: 'place_of_death', parent: 'XaEKH', term: 'Died in learning disability unit', set: { actualPlaceDeath: 'learning_disability_unit' }, shows: 'LD Unit' },
  { code: 'Xac3W', group: 'place_of_death', parent: 'XaEKH', term: 'Died in mental health unit', set: { actualPlaceDeath: 'mental_health_unit' }, shows: 'MH Unit' },
  { code: '9496.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in street', set: { actualPlaceDeath: 'other' }, shows: 'Other' },
  { code: '9497.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in public place NOS', set: { actualPlaceDeath: 'other' }, shows: 'Other' },
  { code: 'XaJrK', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in GP surgery', set: { actualPlaceDeath: 'other' }, shows: 'Other' },
  { code: 'Xabh7', group: 'place_of_death', parent: 'XaEKH', term: 'Died in ambulance', set: { actualPlaceDeath: 'other' }, shows: 'Other' },
  { code: '949Z.', group: 'place_of_death', parent: 'XaEKH', term: 'Patient died in place NOS', set: { actualPlaceDeath: 'other' }, shows: 'Other' },
  { code: 'XaJOG', group: 'place_of_death', term: 'Date of death', eventDateAs: 'dateOfDeath', shows: 'Marks the patient deceased (date from Event date)' },

  // Anticipatory medication
  { code: 'XaPmq', group: 'anticipatory', term: 'Issue of palliative care anticipatory medication box', set: { anticipatoryPrescribing: true }, shows: 'Tick' },
  { code: 'XaaD3', group: 'anticipatory', term: 'Prescription of palliative care anticipatory medication', set: { anticipatoryPrescribing: true }, shows: 'Tick' },
  { code: 'XaY56', group: 'anticipatory', term: 'Has anticipatory care plan', shows: 'Not shown (a care plan, not medication)' },

  // DS1500
  { code: '9EB5.', group: 'ds1500', term: 'DS 1500 Disability living allowance (terminal care) completed', set: { ds1500: true }, shows: 'Tick' },

  // Fast track (NHS continuing healthcare)
  { code: 'XaXUb', group: 'fast_track', term: 'NHS continuing healthcare status', shows: 'No status on its own' },
  { code: 'XaXUd', group: 'fast_track', parent: 'XaXUb', term: 'NHS continuing healthcare fast track funding applied for', set: { fastTrack: 'applied' }, shows: 'Applied' },
  { code: 'XaXUe', group: 'fast_track', parent: 'XaXUb', term: 'NHS continuing healthcare fast track funding granted', set: { fastTrack: 'granted' }, shows: 'Granted' },
  { code: 'XaXUf', group: 'fast_track', parent: 'XaXUb', term: 'NHS continuing healthcare fast track funding refused', set: { fastTrack: 'refused' }, shows: 'Refused' },
  { code: 'XaaXZ', group: 'fast_track', parent: 'XaXUb', term: 'NHS continuing healthcare fast track funding withdrawn', set: { fastTrack: 'withdrawn' }, shows: 'Withdrawn' },

  // Syringe driver
  { code: 'XaIlh', group: 'syringe', term: 'Syringe driver commenced', set: { syringePump: 'commenced' }, shows: 'Commenced' },
  { code: 'XaIlj', group: 'syringe', term: 'Syringe driver discontinued', set: { syringePump: 'discontinued' }, shows: 'Discontinued' },

  // Aware of prognosis
  { code: 'XaQIy', group: 'aware', term: 'Aware of prognosis', set: { awareOfPrognosis: true }, shows: 'Tick' },
  { code: 'XaVzA', group: 'aware', term: 'Unaware of prognosis', set: { awareOfPrognosis: false }, shows: 'No tick (if most recent)' },

  // Carers
  { code: 'XaINP', group: 'carer', term: 'Assessment of needs of carer completed', set: { carerNeedsAssessed: true }, shows: 'Tick' },
  { code: 'XaQjO', group: 'carer', term: 'Assessment of needs offered to carer', shows: 'Not shown' },
  { code: 'XaMig', group: 'carer', term: "Referral for social services carer's assessment", shows: 'Not shown' },

  // Bereavement, GSF After Death Analysis, hospice at home
  { code: '6751.', group: 'bereavement', term: 'Bereavement counselling', set: { bereavementSupport: true }, shows: 'Tick' },
  { code: 'XabEm', group: 'death_discussed', term: 'Gold Standards Framework After Death Analysis Audit Tool', set: { deathDiscussedAtGsf: true }, shows: 'Tick' },
  { code: 'XaZLA', group: 'hospice_at_home', term: 'Hospice at home service', set: { hospiceAtHome: true }, shows: 'Tick' },

  // In the search but not shown as a column
  { code: 'XaRFG', group: 'other', term: 'On end of life care register', shows: 'Not shown' },
  { code: 'Xaexh', group: 'other', term: 'Palliative care not currently clinically indicated', shows: 'Not shown' },
  { code: '8GE9.', group: 'other', term: 'Respite care - procedure', shows: 'Not shown' },
  { code: 'XaKyh', group: 'other', term: 'Referral to benefits officer', shows: 'Not shown' },
  { code: 'XaZfO', group: 'other', term: 'Standard authorisation for deprivation of liberty under Mental Capacity Act 2005 given', shows: 'Not shown' },
  { code: 'XaZfP', group: 'other', term: 'Standard authorisation for deprivation of liberty under Mental Capacity Act 2005 declined', shows: 'Not shown' },
  { code: 'XaE4n', group: 'other', term: 'Under care of person', shows: 'Not shown' },
  { code: 'X79rO', group: 'other', term: 'Hospital', shows: 'Not shown' },

  // TPP local codes (descriptions not published)
  ...['Y1016', 'Y1802', 'Y1fc1', 'YA477', 'YA481', 'YA514', 'Y104a', 'Y104b'].map((code) => ({
    code, group: 'local', term: null, shows: 'Read from its description',
  })),
];

// Equivalent SNOMED CT concept IDs, in case an export shows those instead of CTV3
const SNOMED_TO_CTV3 = {
  '414937009': 'XaJv2',
  '845701000000104': 'XaZb7',
  '845721000000108': 'XaZbA',
  '845751000000103': 'XaZbD',
  '845771000000107': 'XaZbE',
  '518901000000101': 'XaR50',
  '518941000000103': 'XaR53',
  '519041000000106': 'XaR5A',
  '519061000000107': 'XaR5B',
  '450475007': 'XaZVX',
  '450476008': 'XaZ9c',
  '873341000000100': 'XaLwc',
  '526631000000108': 'XaRFG',
  '882921000000109': 'XaaYI',
  '882961000000101': 'XaaYK',
  '882981000000105': 'XaaYL',
  '883001000000106': 'XaaYM',
  '816301000000100': 'XaYld',
  '816321000000109': 'XaYle',
  '816361000000101': 'XaYlg',
  '816381000000105': 'XaYlh',
  '341051000000100': 'XaOc5',
  '505401000000102': 'XaQTk',
  '505431000000108': 'XaQU3',
  '505461000000103': 'XaQU4',
  '505491000000109': 'XaQU5',
  '505551000000102': 'XaQU7',
  '883161000000106': 'XaR4l',
  '518661000000109': 'XaR4m',
  '518681000000100': 'XaR4n',
  '518841000000107': 'XaR4x',
  '518861000000108': 'XaR4y',
  '518981000000106': 'XaR55',
  '520541000000100': 'XaR7D',
  '110481000000108': 'XaJ3g',
  '108401000000102': 'XaJ3h',
  '89751000000108': 'XaJ3i',
  '109401000000108': 'XaJ3j',
  '89761000000106': 'XaJ3k',
  '512071000000106': 'XaQiX',
  '710571000000101': 'XaVww',
  '518741000000100': 'XaR4q',
  '518771000000106': 'XaR4s',
  '819211000000102': 'XaYsj',
  '395687000': 'XaIsy',
  '518801000000109': 'XaR4u',
  '517111000000103': 'XaQzq',
  '517131000000106': 'XaQzr',
  '517161000000101': 'XaQzt',
  '766391000000108': 'XaXOt',
  '184293009': '9491.',
  '184295002': '9493.',
  '818961000000101': '9494.',
  '184297005': '9495.',
  '313372007': 'XaEK5',
  '89671000000108': 'XaJ2g',
  '698747008': 'XaVwv',
  '713050009': 'Xac3V',
  '713051008': 'Xac3W',
  '700215003': 'Xaafy',
  '366044004': '949Z.',
};

const CODE_INDEX = new Map(GSF_CODES.map((entry) => [entry.code, entry]));
const LOWER_CODE_INDEX = new Map();
for (const entry of GSF_CODES) {
  const key = entry.code.toLowerCase();
  // CTV3 codes are case-sensitive; only fall back to a case-insensitive match when it is unambiguous
  LOWER_CODE_INDEX.set(key, LOWER_CODE_INDEX.has(key) ? null : entry);
}

// Look up a CTV3 code (or SNOMED CT concept ID) the parser understands
export function findGsfCode(code) {
  const value = (code || '').toString().trim();
  if (!value) return null;
  if (CODE_INDEX.has(value)) return CODE_INDEX.get(value);
  if (SNOMED_TO_CTV3[value]) return CODE_INDEX.get(SNOMED_TO_CTV3[value]) || null;
  return LOWER_CODE_INDEX.get(value.toLowerCase()) || null;
}

// How the SystmOne search picks a code up, in plain English
export function describeSearchMatch(entry) {
  if (GSF_REPORT.exactCodes.includes(entry.code)) return 'Named in the search';
  if (GSF_REPORT.withChildCodes.includes(entry.code)) return 'Named in the search, with its child codes';
  if (entry.parent) return `Only as a child code of ${entry.parent}`;
  return 'Not in the search - read if present';
}

export function getGsfCodesByGroup() {
  return GSF_CODE_GROUPS.map((group) => ({
    ...group,
    codes: GSF_CODES.filter((entry) => entry.group === group.id),
  }));
}

const csvCell = (value) => {
  const text = value == null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// The full code list as CSV, for practices to compare with their own searches
export function buildGsfCodesCsv() {
  const rows = [['Tool column', 'Code', 'Description', 'How the SystmOne search finds it', 'Shows in the tool', 'Rule']];
  for (const group of getGsfCodesByGroup()) {
    for (const entry of group.codes) {
      rows.push([
        group.column,
        entry.code,
        entry.term || 'TPP local code - check in SystmOne',
        describeSearchMatch(entry),
        entry.shows,
        group.rule,
      ]);
    }
  }
  for (const child of GSF_REPORT.childReports) {
    rows.push([child.column, '', child.finds, `Linked report: ${child.name}`, 'Tick when the patient is in the linked report', '']);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
