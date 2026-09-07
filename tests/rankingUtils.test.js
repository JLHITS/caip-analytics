import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateTopPercentage, getCompetitionRank } from '../src/utils/rankingUtils.js';
import { isValidPracticeOdsCode } from '../src/utils/odsCodes.js';
import {
  calculateOCNationalRanking,
  calculateOCICBRanking,
} from '../src/utils/parseOnlineConsultations.js';
import { calculateNationalRanking } from '../src/utils/telephonyAnalysis.js';

test('top percentage follows rank position and never displays top zero percent', () => {
  assert.equal(calculateTopPercentage(1372, 5999), 23);
  assert.equal(calculateTopPercentage(1, 5999), 1);
  assert.equal(calculateTopPercentage(null, 5999), null);
});

test('competition ranking gives equal values equal ranks', () => {
  const peers = [
    { odsCode: 'A00001', value: 10 },
    { odsCode: 'A00002', value: 8 },
    { odsCode: 'A00003', value: 8 },
    { odsCode: 'A00004', value: 5 },
  ];
  assert.equal(getCompetitionRank(peers, 'A00002', p => p.value), 2);
  assert.equal(getCompetitionRank(peers, 'A00003', p => p.value), 2);
  assert.equal(getCompetitionRank(peers, 'MISSING', p => p.value), null);
});

test('competition ranking uses the requested entity identifier', () => {
  const peers = [
    { odsCode: 'U12345', pcnCode: 'U99999', value: 10 },
    { odsCode: 'A00001', pcnCode: 'U12345', value: 20 },
  ];

  assert.equal(getCompetitionRank(peers, 'U12345', p => p.value), 2);
  assert.equal(getCompetitionRank(peers, 'U12345', p => p.value, 'desc', p => p.pcnCode), 1);
});

test('online consultation rankings report top share and withhold ineligible ranks', () => {
  const practices = [
    { odsCode: 'A00001', icbCode: 'ICB1', participation: 1, ratePer1000: 30 },
    { odsCode: 'A00002', icbCode: 'ICB1', participation: 1, ratePer1000: 20 },
    { odsCode: 'A00003', icbCode: 'ICB1', participation: 1, ratePer1000: 10 },
    { odsCode: 'A00004', icbCode: 'ICB1', participation: 0, ratePer1000: 0 },
  ];
  assert.deepEqual(calculateOCNationalRanking(practices[1], practices), {
    rank: 2,
    total: 3,
    percentile: 67,
  });
  assert.equal(calculateOCICBRanking(practices[3], practices).rank, null);
  assert.equal(calculateOCICBRanking(practices[3], practices).percentile, null);
});

test('telephony rankings exclude zero-activity rows and preserve ties', () => {
  const practices = [
    { odsCode: 'A00001', inboundCalls: 100, missedPct: 0.05 },
    { odsCode: 'A00002', inboundCalls: 100, missedPct: 0.05 },
    { odsCode: 'A00003', inboundCalls: 100, missedPct: 0.10 },
    { odsCode: 'footnote', inboundCalls: 0, missedPct: 0 },
  ];
  assert.deepEqual(calculateNationalRanking(practices[1], practices), {
    rank: 1,
    total: 3,
    percentile: '33.3',
  });
  assert.equal(calculateNationalRanking(practices[3], practices).rank, null);
});

test('practice ODS validation rejects spreadsheet notes', () => {
  assert.equal(isValidPracticeOdsCode('P82001'), true);
  assert.equal(isValidPracticeOdsCode('** footnote'), false);
  assert.equal(isValidPracticeOdsCode('National'), false);
});
