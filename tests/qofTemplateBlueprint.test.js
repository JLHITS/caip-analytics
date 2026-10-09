import test from 'node:test';
import assert from 'node:assert/strict';
import { getQofContext } from '../api/_lib/qofCatalogue.js';
import { getQofBlueprint, resolveBlueprintPlan, structuredTemplateSchema } from '../api/_lib/qofTemplateBlueprint.js';
import { compileTemplate, expandTemplatePlan, validateExport } from '../api/_lib/systmOneTemplate.js';

const plan = (fields) => ({ name: 'Diabetes review', description: 'Draft', category: 'Diabetes', summary: 'Review', assumptions: [], reviewNotes: [], pages: [{ name: 'Review', sections: [{ title: 'Care processes', fields }] }] });
const ref = (fieldId) => ({ type: 'catalogueField', fieldId });
const context = () => getQofContext('Create all diabetes QOF requirements');

test('field libraries cover all source clusters, check active curated concepts, and never choose an arbitrary broad-cluster concept', () => {
  const data = getQofContext('Create all QOF templates');
  const blueprint = getQofBlueprint(data, 'Create all QOF templates');
  for (const cluster of Object.keys(data.clusters)) assert.ok(Object.values(blueprint.fields).some((field) => field.qofClusterId === cluster), cluster);
  for (const field of Object.values(blueprint.fields)) {
    const cluster = data.clusters[field.qofClusterId];
    if (field.snomedCode) assert.ok(cluster.codes.some(([id, , active]) => id === field.snomedCode && active));
    if (cluster.kind === 'Drug Refset') assert.equal(field.snomedCode, '');
  }
  assert.equal(blueprint.fields['diabetes.foot.left'].snomedCode, '');
  assert.equal(blueprint.fields['diabetes.foot.right'].snomedCode, '');
  assert.equal(blueprint.fields['qof.CHD_COD'].snomedCode, '');
  assert.equal(blueprint.fields['diabetes.hba1c'].snomedCode, '999791000000106');
  const stale = context();
  stale.clusters.IFCCHBAM_COD = { ...stale.clusters.IFCCHBAM_COD, codes: [] };
  assert.throws(() => getQofBlueprint(stale, 'diabetes QOF'), /absent or inactive/);
  const future = context();
  future.source = { ...future.source, year: '2027/28' };
  assert.throws(() => getQofBlueprint(future, 'diabetes QOF'), /checklist needs review/);
});

test('structured schema restricts source bindings to field IDs and keeps non-code strings unconstrained', () => {
  const blueprint = getQofBlueprint(context(), 'diabetes QOF');
  const schema = structuredTemplateSchema(blueprint, 'diabetes QOF code: Xa1IZ');
  const variants = schema.$defs.control.anyOf;
  assert.deepEqual(variants[0].required, ['type', 'fieldId']);
  assert.ok(variants[0].properties.fieldId.enum.includes('diabetes.foot.right'));
  for (const variant of variants.slice(1)) {
    assert.equal(variant.properties.type.enum.includes('qofReadCode'), false);
    if (variant.properties.snomedCode) assert.deepEqual(variant.properties.snomedCode.enum, ['']);
    if (variant.properties.qofClusterId) assert.deepEqual(variant.properties.qofClusterId.enum, ['']);
    if (variant.properties.qofIndicators) assert.equal(variant.properties.qofIndicators.maxItems, 0);
    assert.equal(variant.properties.label?.enum, undefined);
  }
  assert.equal(schema.properties.name.enum, undefined);
  assert.equal(schema.properties.reviewNotes.maxItems, 36);
  assert.ok(variants[1].properties.code.enum.includes('Xa1IZ'));
  assert.equal(structuredTemplateSchema(getQofBlueprint(getQofContext('frailty'), 'frailty'), 'frailty').$defs.control.anyOf[0].properties.type.enum.includes('catalogueField'), false);
});

test('a missing right foot and other care processes are repaired deterministically, with immutable source requirements and valid XML', () => {
  const data = context();
  const blueprint = getQofBlueprint(data, 'diabetes QOF');
  const resolved = resolveBlueprintPlan(plan([ref('diabetes.foot.left'), ref('diabetes.hba1c')]), blueprint);
  assert.ok(resolved.coverage.addedFieldIds.includes('diabetes.foot.right'));
  assert.ok(resolved.coverage.addedFieldIds.includes('diabetes.bmi'));
  assert.deepEqual(resolved.coverage.selectedFieldIds, ['diabetes.foot.left', 'diabetes.hba1c']);
  assert.equal(resolved.coverage.addedFields.find((field) => field.id === 'diabetes.foot.right').label, 'Right foot risk classification');
  assert.equal(resolved.coverage.checklistVersion, 'England 2026/27 · Diabetes v51.1');
  assert.deepEqual(resolved.coverage.publishedIndicatorIds, data.indicators.map((indicator) => indicator.id));
  const compiled = compileTemplate(expandTemplatePlan(resolved.plan), { qofContext: data });
  assert.equal(validateExport(compiled.xml), true);
  assert.match(compiled.xml, /text="Left foot risk classification"/);
  assert.match(compiled.xml, /text="Right foot risk classification"/);
  assert.doesNotMatch(compiled.xml, /foot at low risk/);
  assert.ok(compiled.qof.codingReferences.some((field) => field.snomedCode === '999791000000106'));
  assert.match(compiled.xml, /79 years and under without moderate or severe frailty/);
  assert.ok(compiled.qof.indicators.find((item) => item.id === 'DM037').fields.length >= 9);
});

test('unknown IDs, binding overrides and raw model-authored source identifiers are rejected, including inside groups', () => {
  const blueprint = getQofBlueprint(context(), 'diabetes QOF');
  for (const field of [ref('not-a-source-field'), { ...ref('diabetes.hba1c'), snomedCode: '999999999' }, { type: 'qofReadCode', qofClusterId: 'IFCCHBAM_COD' }, { type: 'bp', snomedCode: '999791000000106' }, { type: 'readCode', qofIndicators: ['DM037'] }]) {
    assert.throws(() => resolveBlueprintPlan(plan([field]), blueprint));
    assert.throws(() => resolveBlueprintPlan(plan([{ type: 'tabGroup', label: 'Nested', children: [field] }]), blueprint));
  }
});

test('an explicit indicator or a non-QOF request does not trigger an unrelated full-diabetes checklist', () => {
  const data = context();
  const narrow = getQofBlueprint(data, 'Create DM014 education referral only');
  assert.deepEqual(narrow.requiredFields, ['diabetes.educationReferral']);
  assert.deepEqual(narrow.requestedIndicators.map((item) => item.id), ['DM014']);
  const plain = getQofBlueprint(data, 'Create a simple diabetes education template');
  assert.deepEqual(plain.requiredFields, []);
  assert.deepEqual(plain.requestedIndicators, []);
  const resolved = resolveBlueprintPlan(plan([ref('diabetes.educationReferral')]), narrow);
  assert.deepEqual(resolved.coverage.addedFieldIds, []);
});

test('all-area schemas, including a supplied CTV3 list, stay within the upstream enum limits without mutating the base schema', () => {
  const prompt = 'Create all QOF templates ' + Array.from({ length: 40 }, (_, index) => `code: X${String(index).padStart(4, '0')}`).join(' ');
  const blueprint = getQofBlueprint(getQofContext(prompt), prompt);
  const schema = structuredTemplateSchema(blueprint, prompt);
  let enums = 0;
  function check(node) {
    if (!node || typeof node !== 'object') return;
    if (node.enum) {
      enums += node.enum.length;
      if (node.enum.length > 250) assert.ok(node.enum.join('').length <= 15000);
    }
    Object.values(node).forEach((value) => Array.isArray(value) ? value.forEach(check) : check(value));
  }
  check(schema);
  assert.ok(enums <= 1000, `${enums} enum values`);
  const original = structuredTemplateSchema(getQofBlueprint(getQofContext('frailty'), 'frailty'), 'frailty');
  assert.equal(original.$defs.control.anyOf[0].properties.code.enum, undefined);
});
