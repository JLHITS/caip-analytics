/**
 * The 2026/27 Quality and Outcomes Framework in England, as data.
 *
 * Checked against the GMS Statement of Financial Entitlements (SFE) Directions
 * 2026, amendments 1 to 4, and NHS England's QOF guidance (November 2026).
 * See docs/QOF_COMPASS.md before changing a number.
 */

export const QOF_YEAR = Object.freeze({ id: '2026-27', label: '2026/27', startYear: 2026, closes: '31 March 2027' });

/** £ per point (SFE Section 6(8)) and England's average list (SFE Section 3(19)). */
export const POINT_VALUE = 227.95;
export const ENGLAND_AVERAGE_LIST = 10295;
/** The year before, needed to work out this year's monthly aspiration payments. */
export const PREVIOUS_POINT_VALUE = 225.49;
export const ASPIRATION_SHARE = 0.8;

/** £ rates that do not depend on how many patients are on a disease register. */
export const FLAT = 'FLAT';
export const CERVICAL = 'CERVICAL';

/** Areas in display order. `team` is a starting point for the staffing view, not guidance. */
export const AREAS = Object.freeze({
  CVD: { name: 'Cardiovascular disease', short: 'Cardiovascular', team: { role: 'NURSE', minutes: 15 } },
  CHOL: { name: 'Cholesterol', short: 'Cholesterol', team: { role: 'PHARMACIST', minutes: 15 } },
  HYP: { name: 'High blood pressure', short: 'Hypertension', team: { role: 'NURSE', minutes: 15 } },
  DM: { name: 'Diabetes', short: 'Diabetes', team: { role: 'NURSE', minutes: 20 } },
  AST: { name: 'Asthma', short: 'Asthma', team: { role: 'NURSE', minutes: 20 } },
  COPD: { name: 'COPD', short: 'COPD', team: { role: 'NURSE', minutes: 20 } },
  AF: { name: 'Atrial fibrillation', short: 'AF', team: { role: 'PHARMACIST', minutes: 15 } },
  HF: { name: 'Heart failure', short: 'Heart failure', team: { role: 'PHARMACIST', minutes: 15 } },
  CHD: { name: 'Coronary heart disease', short: 'CHD', team: { role: 'NURSE', minutes: 15 } },
  STIA: { name: 'Stroke and TIA', short: 'Stroke', team: { role: 'NURSE', minutes: 15 } },
  DEM: { name: 'Dementia', short: 'Dementia', team: { role: 'NURSE', minutes: 30 } },
  MH: { name: 'Severe mental illness', short: 'Mental illness', team: { role: 'GP', minutes: 30 } },
  NDH: { name: 'Pre-diabetes', short: 'Pre-diabetes', team: { role: 'HCA', minutes: 15 } },
  SMOK: { name: 'Smoking', short: 'Smoking', publicHealth: true, team: { role: 'ADMIN', minutes: 5 } },
  BP: { name: 'Blood pressure checks', short: 'BP checks', publicHealth: true, team: { role: 'ADMIN', minutes: 5 } },
  OB: { name: 'Obesity', short: 'Obesity', publicHealth: true, team: { role: 'ADMIN', minutes: 5 } },
  VI: { name: 'Vaccinations', short: 'Vaccinations', publicHealth: true, team: { role: 'NURSE', minutes: 15 } },
  CS: { name: 'Cervical screening', short: 'Cervical', publicHealth: true, team: { role: 'NURSE', minutes: 15 } },
});

/**
 * One row per indicator.
 *
 * pays      which register sets the £ per point (or FLAT / CERVICAL)
 * from      last year's indicator(s) that measured the same thing. Two codes
 *           are pooled: patients achieved ÷ patients eligible across both.
 * related   last year's nearest measure when there is no true predecessor
 * estimate  this tool's own starting figure where England has published none
 * window    months before 31 March in which the record counts
 * steady    counts people as they are diagnosed, so it does not build through the year
 * cohort    judged on people who reach an age this year, so it cannot be caught up later
 * needsEligible  patient numbers need the practice's own count of eligible patients
 * approximate    the rules changed, so patient numbers are close but not exact
 */
const define = (code, area, title, points, lower, upper, pays, extra = {}) => Object.freeze({
  code, area, title, points, lower, upper, pays, window: 12, from: [code], ...extra,
});

export const INDICATORS = Object.freeze([
  define('CD001', 'CVD', 'Blood pressure 140/90 or less, aged 79 or under', 41, 40, 90, 'CD', {
    from: ['CHD015', 'STIA014'], approximate: true,
    change: 'New. Replaces CHD015 and STIA014, and leaves out people with moderate or severe frailty.',
    tip: 'Start with people whose latest reading is 141 to 150. A home average under 135/85 counts.',
  }),
  define('CD002', 'CVD', 'Blood pressure 150/90 or less, aged 80 or over', 20, 46, 90, 'CD', {
    from: ['CHD016', 'STIA015'], approximate: true,
    change: 'New. Replaces CHD016 and STIA015, and leaves out people with moderate or severe frailty.',
    tip: 'Start with people whose latest reading is 151 to 160. A home average under 145/85 counts.',
  }),
  define('CHOL003', 'CHOL', 'On a statin or other lipid treatment', 20, 70, 95, 'CHOL', {
    window: 6, change: 'Down from 38 points to 20.',
    tip: 'Search heart disease, stroke, PAD and CKD registers for people with no lipid-lowering prescription since 1 October.',
  }),
  define('CHOL004', 'CHOL', 'Cholesterol at target', 44, 20, 50, 'CHOL2', {
    tip: 'Target is LDL 2.0 or less, or non-HDL 2.6 or less if there is no LDL. People just above it are the best candidates for a higher dose or an add-on.',
  }),
  define('HYP010', 'HYP', 'Blood pressure 140/90 or less, aged 79 or under', 38, 40, 85, 'HYP', {
    from: ['HYP008'], approximate: true,
    change: 'Replaces HYP008. People with moderate or severe frailty are now left out.',
    tip: 'Recall anyone without a reading since 1 April, then people whose latest is 141 to 150. A home average under 135/85 counts.',
  }),
  define('HYP011', 'HYP', 'Blood pressure 150/90 or less, aged 80 or over', 14, 40, 85, 'HYP', {
    from: ['HYP009'], approximate: true,
    change: 'Replaces HYP009. People with moderate or severe frailty are now left out.',
    tip: 'Recall anyone without a reading since 1 April, then people whose latest is 151 to 160. A home average under 145/85 counts.',
  }),
  define('DM036', 'DM', 'Blood pressure 140/90 or less, aged 79 or under', 27, 38, 90, 'DM', {
    tip: 'Check blood pressure at every diabetes contact. A home average under 135/85 counts.',
  }),
  define('DM020', 'DM', 'HbA1c 58 or less, no frailty', 17, 35, 75, 'DM', {
    tip: 'Find anyone without an HbA1c since 1 April first, then review people at 59 to 64.',
  }),
  define('DM021', 'DM', 'HbA1c 75 or less, with frailty', 10, 52, 92, 'DM', {
    tip: 'Mostly a recording gap: most people with frailty already meet the looser target once tested.',
  }),
  define('DM037', 'DM', 'All eight care processes done', 10, 35, 75, 'DM', {
    from: [], related: 'DM012', estimate: 45, approximate: true,
    change: 'New. Replaces the foot check (DM012). All eight checks are needed for a patient to count.',
    tip: 'Urine albumin and the foot check are usually the ones missing. Run them at the same visit as bloods and blood pressure.',
  }),
  define('DM034', 'DM', 'Statin, no cardiovascular disease', 8, 50, 90, 'DM', {
    window: 6, change: 'Up from 4 points to 8.',
    tip: 'Aged 40 and over. Record a cardiovascular risk score: type 2 patients under 10% are left out.',
  }),
  define('DM035', 'DM', 'Statin, with cardiovascular disease', 8, 50, 90, 'DM', {
    window: 6, change: 'Up from 2 points to 8.',
    tip: 'A different lipid treatment counts if a statin was declined or unsuitable and that is coded.',
  }),
  define('DM014', 'DM', 'Structured education after diagnosis', 11, 40, 90, 'DM', {
    steady: true,
    tip: 'Refer at diagnosis. The referral has to be coded within nine months.',
  }),
  define('DM006', 'DM', 'ACE inhibitor or ARB for kidney disease', 3, 57, 97, 'DM', {
    window: 6,
    tip: 'A handful of patients. Check that anyone unsuitable has that coded.',
  }),
  define('AST015', 'AST', 'Yearly asthma review', 20, 45, 70, 'AST', {
    from: ['AST007'], change: 'Renumbered from AST007. The register now starts at age 5.',
    tip: 'Control, exacerbations, inhaler technique and a written plan all have to be recorded.',
  }),
  define('AST014', 'AST', 'Objective test at diagnosis', 15, 45, 80, 'AST', {
    from: ['AST012'], steady: true,
    change: 'Renumbered from AST012. The register now starts at age 5.',
    tip: 'Spirometry, FeNO or peak flow between three months before and three months after diagnosis.',
  }),
  define('COPD010', 'COPD', 'Yearly COPD review', 9, 50, 90, 'COPD', {
    tip: 'Record the number of exacerbations and the MRC breathlessness score.',
  }),
  define('AF006', 'AF', 'Stroke risk score', 12, 40, 95, 'AF', {
    change: 'Full points now need 95%, up from 90%.',
    tip: 'Only people without an earlier score of 2 or more need rescoring each year.',
  }),
  define('AF008', 'AF', 'On an anticoagulant', 12, 70, 95, 'AF', {
    window: 6, tip: 'Needs a prescription since 1 October. Check people whose repeat has lapsed.',
  }),
  define('HF009', 'HF', 'All four heart failure treatments', 12, 20, 50, 'HFLVSD', {
    from: [], estimate: 15, approximate: true, window: 6,
    change: 'New. Replaces HF003 and HF006.',
    tip: 'Reduced ejection fraction only. Most people are already on two or three of the four, so look for the missing one.',
  }),
  define('HF007', 'HF', 'Yearly heart failure review', 7, 50, 90, 'HF', {
    tip: 'Record functional capacity (NYHA class) and a medication review.',
  }),
  define('HF008', 'HF', 'Diagnosis confirmed by echo or specialist', 6, 50, 90, 'HF', {
    steady: true,
    tip: 'Applies to people diagnosed since April 2023. Often an uncoded echo report.',
  }),
  define('CHD005', 'CHD', 'On antiplatelet or anticoagulant', 7, 56, 96, 'CHD', {
    tip: 'Over-the-counter aspirin counts if it is recorded this year.',
  }),
  define('STIA007', 'STIA', 'On antiplatelet or anticoagulant', 4, 57, 97, 'STIA', {
    tip: 'Applies to non-haemorrhagic stroke and TIA. Check the stroke type is coded.',
  }),
  define('DEM004', 'DEM', 'Care plan reviewed', 14, 35, 70, 'DEM', {
    tip: 'Plan the review with the carer where there is one, and use the care plan review code.',
  }),
  define('MH011', 'MH', 'Cholesterol checked', 7, 50, 90, 'MH', { tip: 'Add to the yearly bloods with HbA1c.' }),
  define('MH012', 'MH', 'Blood glucose or HbA1c checked', 7, 50, 90, 'MH', { tip: 'Add to the yearly bloods with lipids.' }),
  define('MH002', 'MH', 'Care plan', 5, 40, 90, 'MH', {
    tip: 'One yearly review can cover the care plan and all five physical checks.',
  }),
  define('MH003', 'MH', 'Blood pressure checked', 3, 50, 90, 'MH', { tip: 'Take it whenever the patient attends.' }),
  define('MH006', 'MH', 'BMI recorded', 3, 50, 90, 'MH', { tip: 'Weigh whenever the patient attends.' }),
  define('MH007', 'MH', 'Alcohol use recorded', 3, 50, 90, 'MH', { tip: 'Can be asked by text or phone.' }),
  define('NDH003', 'NDH', 'Yearly HbA1c or glucose', 20, 50, 90, 'NDH', {
    from: ['NDH002'], change: 'Up from 18 points to 20. Now includes people who had gestational diabetes.',
    tip: 'A blood test with no appointment. Move anyone now in the diabetic range to the diabetes register.',
  }),
  define('SMOK002', 'SMOK', 'Smoking status, long-term conditions', 25, 50, 90, 'SMOK1', {
    tip: 'A bulk text can close most of this. The status has to be recorded since 1 April.',
  }),
  define('SMOK004', 'SMOK', 'Support offered to smokers', 12, 40, 90, FLAT, {
    window: 24, tip: 'Offer support by text to everyone coded as a current smoker, then code the offer.',
  }),
  define('BP002', 'BP', 'Blood pressure in the last 5 years, aged 45 or over', 15, 50, 90, FLAT, {
    window: 60,
    tip: 'Waiting-room machines and pharmacy readings both count once recorded.',
  }),
  define('OB005', 'OB', 'Weight-loss medicine discussion', 13, 50, 80, 'OB', {
    from: [], estimate: 60, needsEligible: true,
    change: 'New. Covers people who meet the NHS England eligibility criteria for weight-loss medicines.',
    tip: 'Run your clinical system’s OB005 search to find who is eligible. The discussion, the medicine offer and the referral for support all need recording.',
  }),
  define('OB004', 'OB', 'Referred to weight management', 5, 10, 30, 'OB', {
    from: [], estimate: 20, approximate: true,
    change: 'New. Takes over from the weight management enhanced service.',
    tip: 'The referral has to be coded within 90 days of the BMI.',
  }),
  define('VI001', 'VI', 'Babies: three doses by 8 months', 18, 89, 96, FLAT, {
    cohort: true, improvement: { from: 5, to: 18 },
    tip: 'Children cannot catch up once they pass the age limit, so chase the second and third doses early.',
  }),
  define('VI002', 'VI', 'MMR first dose by 18 months', 18, 86, 96, FLAT, {
    cohort: true, improvement: { from: 5, to: 23 },
    tip: 'Children cannot catch up once they pass the age limit, so chase non-attenders before 18 months.',
  }),
  define('VI003', 'VI', 'Pre-school booster and two MMR by 5', 18, 81, 96, FLAT, {
    cohort: true, improvement: { from: 5, to: 30 },
    tip: 'There is time to act between the invitation at 3 years 4 months and the fifth birthday.',
  }),
  define('VI004', 'VI', 'Shingles vaccine by 79', 10, 50, 60, FLAT, {
    cohort: true,
    tip: 'Doses have to be given before the 80th birthday. Search for 79-year-olds first.',
  }),
  define('CS005', 'CS', 'Screened in the last 3½ years, aged 25 to 49', 7, 45, 80, CERVICAL, {
    window: 42,
    tip: 'Phone people who have not responded to two letters, and offer evening appointments.',
  }),
  define('CS006', 'CS', 'Screened in the last 5½ years, aged 50 to 64', 4, 45, 80, CERVICAL, {
    window: 66,
    tip: 'Check that past hysterectomies are coded, as those patients are not eligible.',
  }),
]);

export const INDICATOR_BY_CODE = new Map(INDICATORS.map((indicator) => [indicator.code, indicator]));
export const TOTAL_POINTS = INDICATORS.reduce((sum, indicator) => sum + indicator.points, 0);

/** Last year's code -> this year's, for reading older reports. */
export const SUCCESSOR_BY_CODE = new Map(INDICATORS.flatMap((indicator) => (
  indicator.from.filter((code) => code !== indicator.code).map((code) => [code, indicator.code])
)));

/** The register that set the £ for each of last year's indicators (same SFE rules). */
export const PREVIOUS_PAYS = Object.freeze({
  AF006: 'AF', AF008: 'AF', AST007: 'AST', AST012: 'AST', BP002: FLAT, CHD005: 'CHD', CHD015: 'CHD',
  CHD016: 'CHD', CHOL003: 'CHOL', CHOL004: 'CHOL2', COPD010: 'COPD', CS005: CERVICAL, CS006: CERVICAL,
  DEM004: 'DEM', DM006: 'DM', DM012: 'DM', DM014: 'DM', DM020: 'DM', DM021: 'DM', DM034: 'DM', DM035: 'DM',
  DM036: 'DM', HF003: 'HFLVSD', HF006: 'HFLVSD', HF007: 'HF', HF008: 'HF', HYP008: 'HYP', HYP009: 'HYP',
  MH002: 'MH', MH003: 'MH', MH006: 'MH', MH007: 'MH', MH011: 'MH', MH012: 'MH', NDH002: 'NDH',
  SMOK002: 'SMOK1', SMOK004: FLAT, STIA007: 'STIA', STIA014: 'STIA', STIA015: 'STIA',
  VI001: FLAT, VI002: FLAT, VI003: FLAT, VI004: FLAT,
});

/** Registers people can be missing from. `pays` marks the ones that carry money this year. */
export const REGISTERS = Object.freeze({
  HYP: { name: 'High blood pressure', pays: true, find: 'Three or more raised readings, or two or more blood pressure medicines, with no diagnosis.' },
  DM: { name: 'Diabetes', pays: true, find: 'Two HbA1c results of 48 or more, or a diabetes medicine, with no diagnosis.' },
  CKD: { name: 'Chronic kidney disease', pays: true, find: 'Two eGFR results under 60 at least 90 days apart with no stage 3 to 5 code.' },
  NDH: { name: 'Pre-diabetes', pays: true, find: 'An HbA1c of 42 to 47 with no pre-diabetes code. Gestational diabetes counts from this year.' },
  AST: { name: 'Asthma', pays: true, find: 'Regular inhalers in the last year with no diagnosis, or an “asthma resolved” code that needs checking.' },
  COPD: { name: 'COPD', pays: true, find: 'Smokers and ex-smokers over 35 on long-acting inhalers, or an FEV1/FVC ratio under 0.7.' },
  CHD: { name: 'Coronary heart disease', pays: true, find: 'A past heart attack, stent or bypass, or a nitrate on repeat, with no heart disease code.' },
  STIA: { name: 'Stroke and TIA', pays: true, find: 'Hospital letters for stroke or TIA, or clopidogrel with no reason recorded.' },
  PAD: { name: 'Peripheral arterial disease', pays: true, find: 'An ankle-brachial index under 0.9, claudication, or vascular surgery with no code.' },
  AF: { name: 'Atrial fibrillation', pays: true, find: 'An anticoagulant with no reason recorded, or an ECG report of AF with no code.' },
  HF: { name: 'Heart failure', pays: true, find: 'Loop diuretics with a raised NT-proBNP, or an echo showing heart failure, with no code.' },
  HFLVSD: { name: 'Heart failure, reduced ejection fraction', pays: true, subsetOf: 'HF', find: 'Heart failure patients whose echo shows an ejection fraction of 40% or less but have no code for it.' },
  DEM: { name: 'Dementia', pays: true, find: 'Memory clinic letters, dementia medicines or care home residents with no diagnosis.' },
  MH: { name: 'Severe mental illness', pays: true, find: 'Lithium, antipsychotics or depot injections with no matching diagnosis.' },
  OB: { name: 'Obesity', pays: true, find: 'No BMI this year. The register needs a BMI recorded in the last 12 months.' },
  DEP: { name: 'Depression', find: 'Long-term antidepressants with no diagnosis.' },
  CAN: { name: 'Cancer', find: 'Hospital letters confirming cancer since April 2003 with no code.' },
  RA: { name: 'Rheumatoid arthritis', find: 'Methotrexate or similar medicines with no diagnosis.' },
  EP: { name: 'Epilepsy', find: 'Epilepsy medicines with no diagnosis, leaving out other uses such as pain.' },
  LD: { name: 'Learning disability', find: 'Special school or social care letters with no code. Being on the register brings a yearly health check.' },
  OST: { name: 'Osteoporosis', find: 'A fragility fracture since age 50 with no code.' },
  PC: { name: 'Palliative care', find: 'People in their last year of life who are not on the register.' },
});
export const REGISTER_KEYS = Object.freeze(Object.keys(REGISTERS));

/**
 * Registers that join several conditions, so people with two are counted once.
 * NHS England publishes no count for them.
 *
 *   CHOL2  worked out exactly: CHOL004 leaves nobody out except haemorrhagic
 *          strokes, so its eligible patients plus adjustments are the register.
 *          `share` is England's figure, used when a practice has no CHOL004.
 *   CHOL   CHOL2 plus people whose only condition is CKD, about 7 in 10 of the
 *          CKD register (from CHOL003, allowing for the diabetics it leaves out)
 *   CD     an estimate of the overlap between heart disease and stroke. The same
 *          factor applies to England, so it cancels out of the £ per point.
 */
export const COMBINED_REGISTERS = Object.freeze({
  CD: { name: 'Heart disease or stroke', parts: ['CHD', 'STIA'], share: 0.95 },
  CHOL2: { name: 'Heart disease, stroke or PAD', parts: ['CHD', 'STIA', 'PAD'], share: 0.872, measuredBy: 'CHOL004' },
  CHOL: { name: 'Heart disease, stroke, PAD or CKD', builtOn: 'CHOL2', parts: ['CKD'], share: 0.7 },
});

/** Taken from an indicator's own eligible patients, because no register is published. */
export const PROXY_REGISTERS = Object.freeze({
  SMOK1: { name: 'Any long-term condition', indicators: ['SMOK002'] },
  [CERVICAL]: { name: 'Women aged 25 to 64', indicators: ['CS005', 'CS006'] },
});

/**
 * Visits that close several gaps at once. Each `apart` list holds indicators no
 * patient can be in together, so their gaps add up; the busiest list is the
 * fewest patients who could need the visit.
 */
export const VISITS = Object.freeze([
  {
    id: 'bp', title: 'Blood pressure check', summary: 'One reading can count for up to three indicators.',
    codes: ['HYP010', 'HYP011', 'CD001', 'CD002', 'DM036'],
    apart: [['HYP010', 'HYP011'], ['HYP010', 'CD002'], ['CD001', 'HYP011'], ['CD001', 'CD002'], ['DM036', 'HYP011'], ['DM036', 'CD002']],
  },
  {
    id: 'diabetes', title: 'Diabetes review', summary: 'HbA1c, kidneys and all eight care processes together.',
    codes: ['DM020', 'DM021', 'DM037', 'DM006'],
    apart: [['DM020', 'DM021'], ['DM037'], ['DM006']],
  },
  {
    id: 'lipids', title: 'Lipid review', summary: 'Start, switch or increase treatment. Suits a pharmacist.',
    codes: ['CHOL003', 'CHOL004', 'DM034', 'DM035'],
    apart: [['CHOL003', 'DM034'], ['CHOL004', 'DM034'], ['DM034', 'DM035']],
  },
  {
    id: 'smi', title: 'Mental illness health check', summary: 'One yearly check covers all six.',
    codes: ['MH002', 'MH003', 'MH006', 'MH007', 'MH011', 'MH012'],
    apart: [['MH002'], ['MH003'], ['MH006'], ['MH007'], ['MH011'], ['MH012']],
  },
  {
    id: 'breathing', title: 'Asthma or COPD review', summary: 'Yearly review with inhaler check.',
    codes: ['AST015', 'COPD010'], apart: [['AST015'], ['COPD010']],
  },
  {
    id: 'heart-failure', title: 'Heart failure review', summary: 'Yearly review and treatment check.',
    codes: ['HF007', 'HF009', 'HF008'], apart: [['HF007'], ['HF009'], ['HF008']],
  },
]);

/** Within an area, the indicators no patient can be in together (see VISITS). */
export const AREA_APART = Object.freeze({
  CVD: [['CD001', 'CD002']],
  HYP: [['HYP010', 'HYP011']],
  DM: [['DM020', 'DM021'], ['DM034', 'DM035'], ['DM036'], ['DM037'], ['DM014'], ['DM006']],
  VI: [['VI001', 'VI002', 'VI003', 'VI004']],
  CS: [['CS005', 'CS006']],
});

/** £ an hour including employer costs. Starting points for the staffing view; practices enter their own. */
export const ROLES = Object.freeze({
  GP: { name: 'GP', rate: 120, workforce: ['GP_PARTNER', 'GP_SALARIED', 'GP_LOCUM'] },
  NURSE: { name: 'Practice nurse', rate: 40, workforce: ['NURSE'] },
  HCA: { name: 'Healthcare assistant', rate: 20, workforce: ['HCA'] },
  PHARMACIST: { name: 'Clinical pharmacist', rate: 60, workforce: ['PHARMACIST'] },
  ADMIN: { name: 'Admin team', rate: 15, workforce: ['ADMIN', 'RECEPTION'] },
});
export const ROLE_SKILLS = Object.freeze({
  GP: ['MH', 'DEM'],
  NURSE: ['AST', 'CHD', 'COPD', 'CS', 'CVD', 'DEM', 'DM', 'HF', 'HYP', 'NDH', 'STIA', 'VI'],
  HCA: ['BP', 'CVD', 'HYP', 'NDH', 'SMOK'],
  PHARMACIST: ['AF', 'CHOL', 'HF', 'HYP'],
  ADMIN: ['BP', 'OB', 'SMOK'],
});

/** What an indicator's points are paid on, in words. */
export const payerName = (key) => (
  REGISTERS[key]?.name || COMBINED_REGISTERS[key]?.name || PROXY_REGISTERS[key]?.name || 'List size only'
);
