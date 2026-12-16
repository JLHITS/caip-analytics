import { CATEGORY_DEFINITIONS, CRITERIA_BY_ID, SECTION_DEFINITIONS } from './criteria.js';

/**
 * How ratings become a result. NHS England's tool deliberately has no overall
 * score, so the headline is its own count of Well, Adequate and Inadequate.
 *
 * The progress score is CAIP's addition, for tracking one site over time. It
 * uses only the 50 NHS England usability items, all weighted equally:
 * Well = 1, Adequate = 0.5, Inadequate = 0. Items still waiting for a person
 * are left out and reported beside the score, never counted as passes.
 */

const POINTS = Object.freeze({ well: 1, adequate: 0.5, inadequate: 0 });
// With fewer ratings than this, a score would say more about what could not be
// checked than about the website.
export const MINIMUM_RATED_ITEMS = 30;

export const SCORE_BANDS = Object.freeze([
  Object.freeze({ minimum: 85, label: 'Strong' }),
  Object.freeze({ minimum: 70, label: 'Good' }),
  Object.freeze({ minimum: 50, label: 'Needs improvement' }),
  Object.freeze({ minimum: 0, label: 'Needs urgent improvement' }),
]);
const CRITICAL_CEILING = 'Needs improvement';

const NEGATIVE = new Set(['inadequate', 'fail']);
const SECTION_ORDER = Object.freeze({ patient: 0, technical: 1, contract: 2, compliance: 3, practice: 4, advisory: 5 });
const IMPORTANCE_ORDER = Object.freeze({ high: 0, medium: 1, low: 2 });

const tally = (findings, statuses) => {
  const counts = { total: findings.length };
  for (const status of [...statuses, 'to_check', 'not_applicable']) {
    counts[status] = findings.filter((finding) => finding.status === status).length;
  }
  return counts;
};

const progressScore = (findings) => {
  const rated = findings.filter((finding) => finding.status in POINTS);
  if (!rated.length) return null;
  return Math.round((rated.reduce((sum, finding) => sum + POINTS[finding.status], 0) / rated.length) * 100);
};

export function bandFor(score, { critical = false } = {}) {
  if (!Number.isFinite(score)) return 'Not scored';
  const index = SCORE_BANDS.findIndex((band) => score >= band.minimum);
  const ceiling = SCORE_BANDS.findIndex((band) => band.label === CRITICAL_CEILING);
  return SCORE_BANDS[critical ? Math.max(index, ceiling) : index].label;
}

/** Problems serious enough that a good average must not hide them. */
export function criticalIssues(findings) {
  return (findings || []).filter((finding) => NEGATIVE.has(finding.status) && CRITERIA_BY_ID[finding.id]?.critical);
}

export function summariseFindings(findings = []) {
  const inSection = (id) => findings.filter((finding) => CRITERIA_BY_ID[finding.id]?.section === id);
  const patient = inSection('patient');
  const practice = inSection('practice');
  const usability = [...patient, ...practice];
  const rated = usability.filter((finding) => finding.status in POINTS).length;
  const critical = criticalIssues(findings);
  const score = rated >= MINIMUM_RATED_ITEMS ? progressScore(usability) : null;
  return {
    usability: { ...tally(usability, ['well', 'adequate', 'inadequate']), rated },
    patient: { ...tally(patient, ['well', 'adequate', 'inadequate']), score: progressScore(patient) },
    practice: { ...tally(practice, ['well', 'adequate', 'inadequate']), score: progressScore(practice) },
    compliance: tally(inSection('compliance'), ['pass', 'fail']),
    contract: tally(inSection('contract'), ['pass', 'fail']),
    technical: tally(inSection('technical'), ['pass', 'fail']),
    advisory: tally(inSection('advisory'), ['found', 'not_found']),
    criticalIssues: critical.map((finding) => finding.id),
    overallScore: score,
    scoreBand: bandFor(score, { critical: critical.length > 0 }),
  };
}

export function categoryResults(findings = []) {
  return CATEGORY_DEFINITIONS.map((category) => {
    const items = findings.filter((finding) => CRITERIA_BY_ID[finding.id]?.category === category.id);
    const scale = SECTION_DEFINITIONS.find((section) => section.id === category.section).scale;
    const statuses = scale === 'rating' ? ['well', 'adequate', 'inadequate'] : scale === 'passfail' ? ['pass', 'fail'] : ['found', 'not_found'];
    return { id: category.id, label: category.label, section: category.section, scale, score: scale === 'rating' ? progressScore(items) : null, ...tally(items, statuses) };
  });
}

/**
 * What to fix first: critical faults, then Inadequate patient priorities, where
 * NHS England's advice is to start, then everything else by importance. A
 * compliance row is left out when the rated item it repeats is already listed.
 */
export function priorityFindings(findings = [], max = Infinity) {
  const negative = findings.filter((finding) => NEGATIVE.has(finding.status));
  const listed = new Set(negative.map((finding) => finding.id));
  return negative
    .filter((finding) => !(CRITERIA_BY_ID[finding.id]?.covers || []).some((id) => listed.has(id)))
    .sort((left, right) => {
      const a = CRITERIA_BY_ID[left.id];
      const b = CRITERIA_BY_ID[right.id];
      return Number(Boolean(b?.critical)) - Number(Boolean(a?.critical))
        || Number(b?.section === 'patient') - Number(a?.section === 'patient')
        || (IMPORTANCE_ORDER[a?.importance] ?? 9) - (IMPORTANCE_ORDER[b?.importance] ?? 9)
        || (SECTION_ORDER[a?.section] ?? 9) - (SECTION_ORDER[b?.section] ?? 9)
        || (a?.item || a?.row || 0) - (b?.item || b?.row || 0);
    })
    .slice(0, max);
}
