import test from 'node:test';
import assert from 'node:assert/strict';

import {
  compareAnalysisEvidence,
  formatEvidenceChange,
  formatEvidenceValue,
  summariseAnalysis,
} from '../src/utils/nationalAnalysisPresentation.js';
import { METRIC_SOURCES } from '../src/constants/caipMetricSources.js';
import { analysisHistoryId, previousMonthLabel } from '../src/utils/caipAnalysisHistory.js';
import { buildCAIPUserPrompt, CAIP_USER_PROMPT_TEMPLATE } from '../src/utils/caipAnalysisPrompt.js';

const ANALYSIS = `**Overall:** A practice under clear telephony strain, with constrained GP capacity. Demand is rising.

## Whats working well
- **Non-urgent access within 14 days:** 89.0% (70th percentile) is well above England.
- The **DNA rate** of 4.83% sits near the national middle.

## Room for improvement
- **Missed call rate:** 30.6% (98th percentile) shows a telephony bottleneck.
- **GP appointments per 1000 patients:** 190 (24th percentile).
- **Same-day booking:** 34.6%.

## Actions / Considerations
1. **Add call-handling capacity** in the 8am–10am peak.
2. Review GP session allocation against demand, starting with Monday mornings when demand peaks every week across the practice and the network.`;

test('the digest quotes the opening summary and the lead of every finding', () => {
  const digest = summariseAnalysis(ANALYSIS);
  assert.equal(digest.overall, 'A practice under clear telephony strain, with constrained GP capacity.');
  assert.deepEqual(digest.strengths.map(item => item.lead), [
    'Non-urgent access within 14 days',
    'The DNA rate of 4.83% sits near the national middle.',
  ]);
  assert.deepEqual(digest.improvements.map(item => item.lead), ['Missed call rate', 'GP appointments per 1000 patients', 'Same-day booking']);
  assert.equal(digest.actions[0].lead, 'Add call-handling capacity');
  assert.ok(digest.actions[1].lead.endsWith('…'), 'long findings are shortened');
  assert.ok(digest.actions[1].lead.length <= 110);
  assert.match(digest.improvements[0].text, /^Missed call rate: 30\.6% \(98th percentile\)/);
});

test('the digest copes with analyses that have no opening summary or no lists', () => {
  const digest = summariseAnalysis('Whats working well\nThe DNA rate is low.\n\nRoom for improvement\n- Calls are missed.');
  assert.equal(digest.overall, null);
  assert.deepEqual(digest.strengths.map(item => item.lead), ['The DNA rate is low.']);
  assert.deepEqual(digest.improvements.map(item => item.lead), ['Calls are missed.']);
  assert.deepEqual(summariseAnalysis(''), { overall: null, strengths: [], improvements: [], actions: [] });
});

test('figures are compared month on month, biggest moves in national position first', () => {
  const previous = [
    { key: 'dnaPct', value: 5.1, percentile: 60 },
    { key: 'missedCallPct', value: 30.62, percentile: 98 },
    { key: 'gpApptsPer1000', value: 190.04, percentile: 24 },
    { key: 'unknownMetric', value: 1, percentile: 1 },
  ];
  const current = [
    { key: 'dnaPct', value: 5.1, percentile: 60 },
    { key: 'missedCallPct', value: 22.4, percentile: 85 },
    { key: 'gpApptsPer1000', value: 201.5, percentile: 31 },
    { key: 'sameDayPct', value: 40, percentile: 50 },
  ];
  const rows = compareAnalysisEvidence(previous, current);
  assert.deepEqual(rows.map(row => row.key), ['missedCallPct', 'gpApptsPer1000', 'dnaPct']);
  assert.equal(rows[0].label, 'Missed call rate');
  assert.equal(rows[0].percentileChange, -13);
  assert.equal(formatEvidenceChange(rows[0]), '−8.22 pts');
  assert.equal(formatEvidenceChange(rows[1]), '+11.5');
  assert.equal(formatEvidenceChange(rows[2]), 'No change');
  assert.equal(formatEvidenceValue(rows[0], rows[0].previousValue), '30.62%');
  assert.deepEqual(compareAnalysisEvidence(null, current), []);
});

test('every figure the report can show links to a dashboard tab', () => {
  const keys = compareAnalysisEvidence(
    Object.keys(METRIC_SOURCES).map(key => ({ key, value: 1, percentile: 1 })),
    Object.keys(METRIC_SOURCES).map(key => ({ key, value: 2, percentile: 2 })),
  ).map(row => row.key);
  assert.deepEqual(keys.sort(), Object.keys(METRIC_SOURCES).sort());
  Object.values(METRIC_SOURCES).forEach(source => {
    assert.ok(['appointments', 'telephony', 'online-consultations', 'workforce'].includes(source.tab));
  });
});

test('archived analyses are keyed by code and data month', () => {
  assert.equal(analysisHistoryId('A81002', 'October 2026'), 'A81002_2026-10');
  assert.equal(analysisHistoryId('PCN-U00351', 'January 2027'), 'PCN-U00351_2027-01');
  assert.equal(analysisHistoryId('A81002', 'Oct 26'), null);
  assert.equal(previousMonthLabel('November 2026'), 'October 2026');
  assert.equal(previousMonthLabel('January 2027'), 'December 2026');
  assert.equal(previousMonthLabel('nonsense'), null);
});

test('the practice prompt is unchanged by PCN support, and the PCN prompt adds its context and members', () => {
  const params = {
    practiceName: 'EXAMPLE',
    listSize: 10000,
    metrics: { gpApptsPer1000: 200, hasTelephonyData: false, hasOCData: false },
    nationalArrays: { gpApptsPer1000: [100, 200, 300] },
    historicalMetrics: {},
    workforceMetrics: null,
    hasTelephonyData: false,
    hasOCData: false,
  };
  const practice = buildCAIPUserPrompt(params);
  assert.equal(buildCAIPUserPrompt({ ...params, entityType: 'practice' }), practice);
  assert.ok(CAIP_USER_PROMPT_TEMPLATE.startsWith("Analyse this GP practice's demand"));
  assert.match(practice, /Practice name: EXAMPLE/);
  assert.match(practice, /Telephony data is not available for this practice/);
  assert.doesNotMatch(practice, /PCN|MEMBER PRACTICES/);

  const pcn = buildCAIPUserPrompt({
    ...params,
    practiceName: 'EXAMPLE PCN',
    entityType: 'pcn',
    memberSummaries: [
      { odsCode: 'A00001', name: 'ONE', listSize: 6000, gpApptsPer1000: 210, gpApptPerDayPct: 0.95, dnaPct: 4.2, sameDayPct: 40, missedCallPct: null, ocPer1000: 55.25, patientsPerGpWte: 1800 },
      { odsCode: 'A00002', name: 'TWO', listSize: 4000, gpApptsPer1000: null, gpApptPerDayPct: null, dnaPct: null, sameDayPct: null, missedCallPct: 12.5, ocPer1000: null, patientsPerGpWte: null },
    ],
  });
  assert.match(pcn, /^Analyse this Primary Care Network's \(PCN\) demand and capacity/);
  assert.match(pcn, /PCN name: EXAMPLE PCN\n- Member practices: 2\n- Combined list size: 10,000/);
  assert.match(pcn, /Telephony data is not available for this PCN/);
  assert.match(pcn, /- ONE \(A00001\): list size 6,000; GP appointments per 1000 210\.0; .*missed call rate N\/A; online consultations per 1000 55\.3; patients per GP WTE 1800/);
  assert.match(pcn, /- TWO \(A00002\): list size 4,000; GP appointments per 1000 N\/A;.*missed call rate 12\.50%/);
  assert.doesNotMatch(pcn, /\{\{|Practice name:/);
  // Everything after the opening context is the practice prompt, word for word.
  const tail = practice.slice(practice.indexOf('DATA AVAILABILITY'), practice.indexOf('- Note: Telephony'));
  assert.ok(pcn.includes(tail));
});
