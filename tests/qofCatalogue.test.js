import test from 'node:test';
import assert from 'node:assert/strict';
import { getQofContext, QOF_CATALOGUE, qofInstructions } from '../api/_lib/qofCatalogue.js';
import { compileTemplate, validateExport } from '../api/_lib/systmOneTemplate.js';

const now = new Date('2026-10-09T12:00:00Z');
const context = (prompt) => getQofContext(prompt, { now });
const field = (overrides) => ({ type: 'qofReadCode', label: 'Clinical field', code: '', snomedCode: '', qofIndicators: [], options: [], qualifiers: [], qualifierHeader: '', qofClusterId: '', text: '', url: '', targetPage: null, questions: [], children: [], ...overrides });
const plan = (fields) => ({ name: 'Diabetes review', category: 'Diabetes', description: 'Review', summary: 'A review starting point', assumptions: [], reviewNotes: [], pages: [{ name: 'Care processes', sections: [{ title: 'Measurements', fields }] }] });

test('official snapshot covers every current QOF area, indicator and register with full code sets and provenance', () => {
  assert.equal(Object.keys(QOF_CATALOGUE.rulesets).length, 19);
  assert.equal(Object.values(QOF_CATALOGUE.rulesets).flatMap((area) => area.indicators).length, 43);
  assert.equal(Object.values(QOF_CATALOGUE.rulesets).flatMap((area) => area.registers).length, 34);
  assert.equal(Object.keys(QOF_CATALOGUE.clusters).length, 347);
  for (const area of Object.values(QOF_CATALOGUE.rulesets)) {
    for (const indicator of area.indicators) {
      assert.ok(indicator.description);
      assert.ok(indicator.logic.some((part) => part.part === 'Numerator'), indicator.id);
      assert.ok(indicator.logic.some((part) => part.part === 'Denominator'), indicator.id);
      for (const id of indicator.clusters) assert.ok(QOF_CATALOGUE.clusters[id], `${indicator.id}: ${id}`);
    }
    for (const id of area.clusters) assert.ok(QOF_CATALOGUE.clusters[id]);
  }
  for (const cluster of Object.values(QOF_CATALOGUE.clusters)) {
    assert.match(cluster.refsetId, /^\d{6,18}$/);
    for (const [code, term, active] of cluster.codes) {
      assert.equal(typeof code, 'string');
      assert.match(code, /^\d{6,18}$/);
      assert.ok(term);
      assert.equal(typeof active, 'boolean');
    }
  }
  assert.equal(QOF_CATALOGUE.codeSnapshotDate, '2026-12-11');
  assert.equal(QOF_CATALOGUE.snomedReleaseDate, '2026-11-18');
  assert.equal(QOF_CATALOGUE.outputMappingDate, '2026-12-08');
});

test('diabetes retrieves all eight current indicators, their time windows and eight care processes without user-supplied codes', () => {
  const data = context('Create me a diabetes template');
  assert.deepEqual(data.areas, ['Diabetes']);
  assert.deepEqual(data.indicators.map((item) => item.id), ['DM006', 'DM014', 'DM020', 'DM021', 'DM034', 'DM035', 'DM036', 'DM037']);
  assert.match(data.indicators.find((item) => item.id === 'DM037').description, /foot examination.*albumin:creatinine.*eGFR/);
  assert.match(data.indicators.find((item) => item.id === 'DM020').description, /58 mmol\/mol.*12 months/);
  assert.match(data.indicators.find((item) => item.id === 'DM021').description, /75 mmol\/mol/);
  assert.match(data.indicators.find((item) => item.id === 'DM014').description, /9 months/);
  assert.equal(data.modelContext.clusters.BMI_COD.candidateConcepts[0].code, '60621009');
  assert.match(qofInstructions(data), /OFFICIAL_QOF_SOURCE_JSON/);
  assert.match(qofInstructions(data), /NOT a fixed SNOMED concept/);
});

test('compact model context preserves every substantive rule cell in order for all 19 areas', () => {
  const data = context('Create all QOF templates');
  const compact = data.modelContext;
  for (const area of compact.rulesets) {
    const original = QOF_CATALOGUE.rulesets[area.name];
    assert.deepEqual(area.registers, original.registers);
    for (const indicator of area.indicators) {
      const source = original.indicators.find((item) => item.id === indicator.id);
      assert.equal(indicator.description, source.description);
      assert.equal(indicator.population, source.population);
      assert.deepEqual(indicator.clusters, source.clusters);
      for (const part of indicator.logic) {
        const rows = source.logic.find((item) => item.part === part.part).rows
          .filter((row) => row[0] !== 'Rule number' && !/^End of /i.test(row[0])).map((row) => row.filter((cell) => cell.trim()));
        assert.deepEqual(part.clauses.map((id) => compact.ruleClauses[id]), rows, `${indicator.id} ${part.part}`);
      }
    }
  }
  assert.ok(JSON.stringify(compact).length < 410000);
  for (const cluster of Object.values(compact.clusters)) {
    assert.ok(cluster.candidateConcepts.length <= 8);
    if (cluster.kind === 'Drug Refset') assert.deepEqual(cluster.candidateConcepts, []);
  }
});

test('condition/indicator retrieval avoids substring collisions, applies nation/year limits and reports a stale release', () => {
  assert.deepEqual(context('Create a non-diabetic hyperglycaemia QOF review').areas, ['Non-diabetic hyperglycaemia']);
  assert.deepEqual(context('Create an AF006 template').areas, ['Atrial fibrillation']);
  assert.deepEqual(context('Create a safety review').areas, []);
  assert.equal(context('Create all QOF templates').areas.length, 19);
  for (const prompt of ['Create a diabetes QOF template for Wales', 'Create a diabetes QOF template for 2025/26']) {
    const data = context(prompt);
    assert.equal(data.areas.length, 0);
    assert.ok(data.notices.length);
  }
  assert.match(getQofContext('diabetes', { now: new Date('2027-04-01') }).notices.join(), /outside its reporting year/);
});

test('compiler produces real QOF cluster selectors, validates SNOMED references and never mislabels them as fixed XML bindings', () => {
  const data = context('Create all diabetes QOF requirements');
  const result = compileTemplate(plan([
    field({ qofClusterId: 'BMI_COD', snomedCode: '60621009', type: 'bmi', label: 'BMI', qofIndicators: ['DM037'] }),
    field({ qofClusterId: 'APCR_COD', snomedCode: '1023491000000104', label: 'Urine ACR', qofIndicators: ['DM037'] }),
    field({ qofClusterId: 'CHOL2_COD', snomedCode: '853681000000104', type: 'number', label: 'Total cholesterol', qofIndicators: ['DM037'] }),
  ]), { qofContext: data });
  assert.equal(validateExport(result.xml), true);
  assert.match(result.xml, /<bmi[^>]*code="22K\.\."/);
  assert.match(result.xml, /qofClusterId="APCR"/);
  assert.match(result.xml, /qofClusterId="CHOL2"/);
  assert.doesNotMatch(result.xml, /code="1023491000000104"/);
  assert.equal(result.qof.codingReferences[1].snomedCode, '1023491000000104');
  assert.equal(result.qof.codingReferences[1].snomedTerm, 'Urine albumin:creatinine ratio (observable entity)');
  assert.equal(result.qof.codingReferences[1].binding, 'cluster selector');
  assert.equal(result.qof.codingReferences[1].label, result.pages[0].controls[2].label);
  assert.equal(result.qof.indicators.find((item) => item.id === 'DM037').fields.length, 3);
  assert.equal(result.qof.indicators.find((item) => item.id === 'DM006').fields.length, 0);
  assert.ok(result.qof.clusters.APCR_COD.activeConcepts.length > 1);
  assert.match(result.reviewNotes.join(), /require a SystmOne import test/);
  assert.match(result.reviewNotes.join(), /No data entry fields were linked.*DM006/);
});

test('inactive, invented, wrong-cluster and drug SNOMED references are discarded; indicator IDs cannot become cluster IDs', () => {
  const data = context('diabetes');
  const inactive = data.clusters.BMI_COD.codes.find((row) => !row[2]);
  assert.ok(inactive);
  const drug = data.clusters.ACE_COD.codes.find((row) => row[2]);
  const result = compileTemplate(plan([
    field({ qofClusterId: 'BMI_COD', snomedCode: inactive[0] }),
    field({ qofClusterId: 'BMI_COD', snomedCode: '1023491000000104' }),
    field({ qofClusterId: 'BMI_COD', snomedCode: '999999999999999999' }),
    field({ qofClusterId: 'ACE_COD', snomedCode: drug[0] }),
    field({ qofClusterId: 'DM037', snomedCode: '60621009' }),
  ]), { qofContext: data });
  assert.ok(result.qof.codingReferences.every((reference) => !reference.snomedCode));
  assert.doesNotMatch(result.xml, /qofClusterId="DM037"/);
  assert.match(result.xml, /qofClusterId="ACE"/);
  assert.ok(result.issues.filter((issue) => /discarded/.test(issue.reason)).length >= 4);
  assert.throws(() => compileTemplate(plan([field({ type: 'readCode', code: '.....' })]), { qofContext: data }), /source-backed QOF coding/);
});
