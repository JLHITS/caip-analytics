import test from 'node:test';
import assert from 'node:assert/strict';

import {
  scoreBand,
  scoreCategory,
  scoreFindings,
} from '../api/_lib/practiceAccess/scoring.js';
import { CATEGORY_DEFINITIONS } from '../api/_lib/practiceAccess/constants.js';

const category = { id: 'access_routes', label: 'Access routes', weight: 15 };
const finding = (status, importance = 'high', overrides = {}) => ({
  id: `${status}-${importance}`,
  category: category.id,
  status,
  importance,
  ...overrides,
});

test('a serious access failure materially reduces its category score', () => {
  const result = scoreCategory([
    finding('good'),
    finding('significant_issue', 'high'),
  ], category);

  assert.equal(result.score, 62);
  assert.equal(result.materialPenalty, 38);
  assert.equal(result.scoredChecks, 2);
});

test('many low-importance observations cannot outweigh a serious access failure', () => {
  const minorFindings = Array.from({ length: 20 }, (_, index) => finding(
    'needs_attention',
    'low',
    { id: `minor-${index}` },
  ));
  const minor = scoreCategory(minorFindings, category);
  const serious = scoreCategory([finding('significant_issue', 'high')], category);

  assert.equal(minor.minorPenalty, 12);
  assert.equal(minor.score, 88);
  assert.equal(serious.score < minor.score, true);
});

test('manual, unable and not-applicable checks are neutral rather than automatic failures', () => {
  const neutralOnly = scoreCategory([
    finding('manual_review'),
    finding('unable_to_test'),
    finding('not_applicable'),
  ], category);
  assert.equal(neutralOnly.score, null);
  assert.equal(neutralOnly.neutralChecks, 3);
  assert.equal(neutralOnly.scoredChecks, 0);

  const alongsideGood = scoreCategory([
    finding('good'),
    finding('manual_review'),
    finding('unable_to_test'),
  ], category);
  assert.equal(alongsideGood.score, 100);
});

test('calculated score remains deterministic when thin coverage withholds the headline score', () => {
  const categories = [
    { id: 'identity_trust', label: 'Identity', weight: 1 },
    { id: 'access_routes', label: 'Access', weight: 3 },
    { id: 'online_services', label: 'Online', weight: 50 },
  ];
  const result = scoreFindings([
    finding('significant_issue', 'high', { id: 'identity', category: 'identity_trust' }),
    finding('good', 'high', { id: 'access', category: 'access_routes' }),
    finding('unable_to_test', 'high', { id: 'online', category: 'online_services' }),
  ], { categories });

  assert.equal(result.categoryScores[0].score, 62);
  assert.equal(result.categoryScores[1].score, 100);
  assert.equal(result.categoryScores[2].score, null);
  assert.equal(result.calculatedOverallScore, 91);
  assert.equal(result.overallScore, null);
  assert.equal(result.scoreBand, 'Not scored');
  assert.equal(result.coverage.headlineScoreAvailable, false);
  assert.deepEqual(result.coverage.failures, [
    'insufficient_scored_category_weight',
    'required_categories_unscored',
  ]);
  assert.equal(result.methodology.manualAndUnableAreNeutral, true);
  assert.deepEqual(result.methodology.coverage, result.coverage);
});

test('headline score is available at the inclusive coverage thresholds', () => {
  const categories = [
    { id: 'identity_trust', label: 'Identity', weight: 30 },
    { id: 'access_routes', label: 'Access', weight: 20 },
    { id: 'urgent_out_of_hours', label: 'Urgent', weight: 20 },
    { id: 'digital_inclusion', label: 'Inclusion', weight: 20 },
    { id: 'online_services', label: 'Online', weight: 10 },
  ];
  const result = scoreFindings([
    finding('good', 'high', { id: 'access', category: 'access_routes' }),
    finding('good', 'high', { id: 'urgent', category: 'urgent_out_of_hours' }),
    finding('good', 'high', { id: 'inclusion', category: 'digital_inclusion' }),
    finding('good', 'high', { id: 'online', category: 'online_services' }),
    finding('manual_review', 'high', { id: 'identity-1', category: 'identity_trust' }),
    finding('unable_to_test', 'high', { id: 'identity-2', category: 'identity_trust' }),
    finding('manual_review', 'high', { id: 'identity-3', category: 'identity_trust' }),
    finding('unable_to_test', 'high', { id: 'identity-4', category: 'identity_trust' }),
  ], { categories });

  assert.equal(result.coverage.observedChecks, 4);
  assert.equal(result.coverage.applicableChecks, 8);
  assert.equal(result.coverage.observedCheckRatio, 0.5);
  assert.equal(result.coverage.scoredCategoryWeight, 70);
  assert.equal(result.coverage.totalCategoryWeight, 100);
  assert.equal(result.coverage.scoredCategoryWeightRatio, 0.7);
  assert.equal(result.coverage.requiredCategoriesScored, true);
  assert.equal(result.coverage.headlineScoreAvailable, true);
  assert.equal(result.calculatedOverallScore, 100);
  assert.equal(result.overallScore, 100);
  assert.equal(result.scoreBand, 'Strong');
});

test('each coverage requirement independently withholds the headline score', () => {
  const categories = [
    { id: 'identity_trust', label: 'Identity', weight: 20 },
    { id: 'access_routes', label: 'Access', weight: 20 },
    { id: 'urgent_out_of_hours', label: 'Urgent', weight: 20 },
    { id: 'digital_inclusion', label: 'Inclusion', weight: 20 },
    { id: 'online_services', label: 'Online', weight: 20 },
  ];
  const requiredObserved = [
    finding('good', 'high', { id: 'access', category: 'access_routes' }),
    finding('good', 'high', { id: 'urgent', category: 'urgent_out_of_hours' }),
    finding('good', 'high', { id: 'inclusion', category: 'digital_inclusion' }),
  ];
  const cases = [
    {
      expectedFailure: 'insufficient_observed_checks',
      findings: [
        ...requiredObserved,
        finding('good', 'high', { id: 'online', category: 'online_services' }),
        ...Array.from({ length: 5 }, (_, index) => finding('manual_review', 'high', {
          id: `identity-manual-${index}`,
          category: 'identity_trust',
        })),
      ],
    },
    {
      expectedFailure: 'insufficient_scored_category_weight',
      findings: [
        ...requiredObserved,
        finding('manual_review', 'high', { id: 'identity-manual', category: 'identity_trust' }),
        finding('unable_to_test', 'high', { id: 'online-unable', category: 'online_services' }),
      ],
    },
    {
      expectedFailure: 'required_categories_unscored',
      findings: [
        finding('good', 'high', { id: 'identity', category: 'identity_trust' }),
        finding('good', 'high', { id: 'access', category: 'access_routes' }),
        finding('good', 'high', { id: 'urgent', category: 'urgent_out_of_hours' }),
        finding('good', 'high', { id: 'online', category: 'online_services' }),
        finding('manual_review', 'high', { id: 'inclusion-manual', category: 'digital_inclusion' }),
      ],
    },
  ];

  for (const item of cases) {
    const result = scoreFindings(item.findings, { categories });
    assert.equal(Number.isFinite(result.calculatedOverallScore), true);
    assert.equal(result.overallScore, null);
    assert.equal(result.scoreBand, 'Not scored');
    assert.equal(result.coverage.headlineScoreAvailable, false);
    assert.equal(result.coverage.failures.includes(item.expectedFailure), true);
  }
});

test('a technically clean report with critical categories unobserved cannot be labelled Strong', () => {
  const observedCategories = new Set([
    'identity_trust',
    'accessibility_usability',
    'technical_health',
    'content_quality',
  ]);
  const findings = CATEGORY_DEFINITIONS.map((definition) => finding(
    observedCategories.has(definition.id) ? 'good' : 'manual_review',
    'high',
    { id: definition.id, category: definition.id },
  ));
  const result = scoreFindings(findings);

  assert.equal(result.calculatedOverallScore, 100);
  assert.equal(result.overallScore, null);
  assert.equal(result.scoreBand, 'Not scored');
  assert.equal(result.coverage.headlineScoreAvailable, false);
  assert.equal(result.coverage.observedCheckRatio, 0.4);
  assert.deepEqual(
    result.coverage.requiredCategories.filter((item) => !item.scored).map((item) => item.id),
    ['access_routes', 'urgent_out_of_hours', 'digital_inclusion'],
  );
});

test('scores remain in range and bands have stable boundary behaviour', () => {
  const result = scoreCategory(Array.from({ length: 10 }, (_, index) => finding(
    'significant_issue',
    'high',
    { id: `serious-${index}` },
  )), category);
  assert.equal(result.score, 0);
  assert.deepEqual(
    [100, 85, 84, 70, 69, 50, 49, 0].map((score) => scoreBand(score)),
    [
      'Strong',
      'Strong',
      'Generally good',
      'Generally good',
      'Improvement needed',
      'Improvement needed',
      'Significant access concerns',
      'Significant access concerns',
    ],
  );
  assert.equal(scoreBand(null), 'Not scored');
});
