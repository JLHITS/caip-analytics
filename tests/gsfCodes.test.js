import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  GSF_REPORT,
  GSF_CODES,
  GSF_CODE_GROUPS,
  findGsfCode,
  describeSearchMatch,
  buildGsfCodesCsv,
} from '../src/utils/gsfCodes.js';

// The .rpt is a serialised SystmOne report; its code search is stored as
// "false~<exact codes>~<codes with children>~~~..."
const rpt = readFileSync(new URL('../src/assets/gsf.rpt', import.meta.url)).toString('latin1');

function rptCodeLists() {
  const match = rpt.match(/false~([^~]+)~([^~]+)~~~/);
  assert.ok(match, 'code search found in gsf.rpt');
  return { exact: match[1].split(';'), withChildren: match[2].split(';') };
}

test('documented code lists match the SystmOne report file', () => {
  const { exact, withChildren } = rptCodeLists();
  assert.deepEqual(GSF_REPORT.exactCodes, exact);
  assert.deepEqual(GSF_REPORT.withChildCodes, withChildren);
});

test('every code in the SystmOne search is documented', () => {
  for (const code of [...GSF_REPORT.exactCodes, ...GSF_REPORT.withChildCodes]) {
    const entry = findGsfCode(code);
    assert.ok(entry, `${code} is documented`);
    assert.equal(entry.code, code);
    assert.match(describeSearchMatch(entry), /^Named in the search/);
  }
});

test('linked reports named in the documentation exist in the report file', () => {
  for (const name of ['QOF Palliative Care Register', 'QOF - Cancer', 'QOF - CKD', 'QOF - COPD', 'QOF - Dementia',
    'QOF - Heart Failure', 'GSF Info - ReSPECT Letter Scanned', 'GSF Info - Patient carer', '288466', GSF_REPORT.name]) {
    assert.ok(rpt.includes(name), `${name} is in gsf.rpt`);
  }
});

test('code table is consistent', () => {
  const groupIds = new Set(GSF_CODE_GROUPS.map((g) => g.id));
  const seen = new Set();
  for (const entry of GSF_CODES) {
    assert.ok(!seen.has(entry.code), `${entry.code} listed once`);
    seen.add(entry.code);
    assert.ok(groupIds.has(entry.group), `${entry.code} has a known group`);
    assert.ok(entry.shows, `${entry.code} says what it shows`);
    if (entry.group !== 'local') assert.ok(entry.term, `${entry.code} has a description`);
    if (entry.parent) assert.ok(GSF_REPORT.withChildCodes.includes(entry.parent), `${entry.code} parent is searched with children`);
  }
});

test('code lookup is case-sensitive first and accepts SNOMED CT IDs', () => {
  assert.equal(findGsfCode('XaZbD').set.gsfStage, 'amber');
  assert.equal(findGsfCode('845771000000107').code, 'XaZbE');
  assert.equal(findGsfCode('xazbd').code, 'XaZbD');
  assert.equal(findGsfCode('XaAAA'), null);
});

test('code list CSV has one row per code plus linked reports', () => {
  const lines = buildGsfCodesCsv().split('\r\n');
  assert.equal(lines.length, 1 + GSF_CODES.length + GSF_REPORT.childReports.length);
  assert.ok(lines[0].startsWith('Tool column,Code,Description'));
  assert.ok(lines.some((line) => line.includes('XaZbE') && line.includes('Only as a child code of XaJv2')));
});
