import { CATEGORY_DEFINITIONS } from './constants.js';

export const DEFAULT_SCORING_CONFIG = Object.freeze({
  penalties: Object.freeze({
    significant_issue: Object.freeze({ high: 38, medium: 30, low: 18 }),
    needs_attention: Object.freeze({ high: 22, medium: 14, low: 7 }),
  }),
  neutralStatuses: Object.freeze(['manual_review', 'unable_to_test', 'not_applicable']),
  observedStatuses: Object.freeze(['good', 'needs_attention', 'significant_issue']),
  maxLowImportancePenaltyPerCategory: 12,
  headlineCoverage: Object.freeze({
    minimumObservedCheckRatio: 0.5,
    minimumScoredCategoryWeightRatio: 0.7,
    requiredCategoryIds: Object.freeze([
      'access_routes',
      'urgent_out_of_hours',
      'digital_inclusion',
    ]),
  }),
  bands: Object.freeze([
    { minimum: 85, label: 'Strong' },
    { minimum: 70, label: 'Generally good' },
    { minimum: 50, label: 'Improvement needed' },
    { minimum: 0, label: 'Significant access concerns' },
  ]),
});

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const ratio = (numerator, denominator) => (denominator > 0 ? numerator / denominator : 0);

export function scoreCategory(findings, category, config = DEFAULT_SCORING_CONFIG) {
  const relevant = findings.filter((finding) => finding.category === category.id);
  let materialPenalty = 0;
  let minorPenalty = 0;
  let scoredChecks = 0;
  let neutralChecks = 0;

  for (const finding of relevant) {
    if (config.neutralStatuses.includes(finding.status)) {
      neutralChecks += 1;
      continue;
    }
    scoredChecks += 1;
    const penalty = Number(config.penalties?.[finding.status]?.[finding.importance] || 0);
    if (finding.importance === 'low') minorPenalty += penalty;
    else materialPenalty += penalty;
  }
  minorPenalty = Math.min(config.maxLowImportancePenaltyPerCategory, minorPenalty);
  const score = scoredChecks ? Math.round(clamp(100 - materialPenalty - minorPenalty, 0, 100)) : null;
  return {
    id: category.id,
    label: category.label,
    weight: category.weight,
    score,
    scoredChecks,
    neutralChecks,
    materialPenalty,
    minorPenalty,
  };
}

export function scoreBand(score, config = DEFAULT_SCORING_CONFIG) {
  if (!Number.isFinite(score)) return 'Not scored';
  return config.bands.find((band) => score >= band.minimum)?.label || 'Not scored';
}

export function scoreFindings(findings, {
  categories = CATEGORY_DEFINITIONS,
  config = DEFAULT_SCORING_CONFIG,
} = {}) {
  const observedStatuses = config.observedStatuses || DEFAULT_SCORING_CONFIG.observedStatuses;
  const headlineCoverage = {
    ...DEFAULT_SCORING_CONFIG.headlineCoverage,
    ...(config.headlineCoverage || {}),
  };
  const categoryScores = categories.map((category) => scoreCategory(findings, category, config));
  const scored = categoryScores.filter((category) => Number.isFinite(category.score));
  const weightTotal = scored.reduce((sum, category) => sum + category.weight, 0);
  const totalCategoryWeight = categoryScores.reduce((sum, category) => sum + category.weight, 0);
  const calculatedOverallScore = weightTotal
    ? Math.round(scored.reduce((sum, category) => sum + category.score * category.weight, 0) / weightTotal)
    : null;
  const configuredCategoryIds = new Set(categories.map((category) => category.id));
  const relevantFindings = findings.filter((finding) => configuredCategoryIds.has(finding.category));
  const applicableChecks = relevantFindings.filter((finding) => finding.status !== 'not_applicable');
  const observedChecks = applicableChecks.filter((finding) => observedStatuses.includes(finding.status));
  const observedCheckRatio = ratio(observedChecks.length, applicableChecks.length);
  const scoredCategoryWeightRatio = ratio(weightTotal, totalCategoryWeight);
  const requiredCategories = headlineCoverage.requiredCategoryIds.map((id) => ({
    id,
    scored: categoryScores.some((category) => category.id === id && Number.isFinite(category.score)),
  }));
  const requiredCategoriesScored = requiredCategories.every((category) => category.scored);
  const coverageFailures = [];
  if (observedCheckRatio < headlineCoverage.minimumObservedCheckRatio) {
    coverageFailures.push('insufficient_observed_checks');
  }
  if (scoredCategoryWeightRatio < headlineCoverage.minimumScoredCategoryWeightRatio) {
    coverageFailures.push('insufficient_scored_category_weight');
  }
  if (!requiredCategoriesScored) coverageFailures.push('required_categories_unscored');
  const headlineScoreAvailable = Number.isFinite(calculatedOverallScore) && coverageFailures.length === 0;
  const coverage = {
    headlineScoreAvailable,
    observedChecks: observedChecks.length,
    applicableChecks: applicableChecks.length,
    observedCheckRatio,
    minimumObservedCheckRatio: headlineCoverage.minimumObservedCheckRatio,
    scoredCategoryWeight: weightTotal,
    totalCategoryWeight,
    scoredCategoryWeightRatio,
    minimumScoredCategoryWeightRatio: headlineCoverage.minimumScoredCategoryWeightRatio,
    requiredCategories,
    requiredCategoriesScored,
    failures: coverageFailures,
  };
  const overallScore = headlineScoreAvailable ? calculatedOverallScore : null;
  return {
    overallScore,
    scoreBand: scoreBand(overallScore, config),
    calculatedOverallScore,
    categoryScores,
    coverage,
    methodology: {
      model: 'deterministic-weighted-categories',
      manualAndUnableAreNeutral: true,
      lowImportancePenaltyCap: config.maxLowImportancePenaltyPerCategory,
      coverage,
    },
  };
}
