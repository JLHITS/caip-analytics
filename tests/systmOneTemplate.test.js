import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { CALCULATIONS, CONTROL_TYPES, compileTemplate, crc32, expandTemplatePlan, TEMPLATE_GENERATION_SCHEMA, validateExport } from '../api/_lib/systmOneTemplate.js';

const field = (type, overrides = {}) => ({ type, label: type, code: '', options: [], qualifierHeader: '', qualifiers: [], qofClusterId: '', text: '', url: '', targetPage: null, questions: [], children: [], ...overrides });
const plan = (fields, overrides = {}) => ({ name: 'CAIP test', description: 'Test template', category: 'CAIP', summary: 'Review template', assumptions: [], reviewNotes: [], pages: [{ name: 'Review', sections: [{ title: 'Review details', fields }] }], ...overrides });
function xmlDocument(result) { return new JSDOM(result.xml.slice(result.xml.indexOf('<?xml')), { contentType: 'application/xml' }).window.document; }
const bindingPrompt = 'code: Xa1IZ code: Y241b code: S532. header: X75OA qualifier: X793b qualifier: X793f code: XabP5 https://www.tpp-uk.com';

test('source export establishes every supported control and the UTF-8 checksum convention', async () => {
  const source = await readFile(new URL('../SystmOneTemplates Test template.xml', import.meta.url), 'utf8');
  const xml = source.slice(source.indexOf('<?xml'));
  assert.equal(crc32(xml), 1545070736);
  assert.equal(validateExport(source), true);
  const doc = new JSDOM(xml, { contentType: 'application/xml' }).window.document;
  const demonstrated = new Set([...doc.querySelectorAll('[Cid]')].map((el) => el.tagName).filter((tag) => !['template', 'page'].includes(tag)));
  assert.deepEqual(new Set(CONTROL_TYPES), demonstrated);
  for (const [type, [, code]] of Object.entries(CALCULATIONS)) assert.equal(doc.querySelector(type).getAttribute('code'), code);
});

test('compact generated controls preserve all compiler behavior, including nested groups and coded selections', () => {
  const full = CONTROL_TYPES.map((type) => field(type, {
    snomedCode: '', qofIndicators: [], code: 'XabP5',
    options: [{ code: 'Xa1IZ', label: 'First' }], qualifierHeader: 'X75OA', qualifiers: ['X793b'],
    qofClusterId: 'ACE', url: 'https://www.tpp-uk.com', targetPage: 1, text: 'Information',
    questions: [{ text: 'Question', mandatory: true, answers: [{ text: 'Answer', score: 1, code: '' }] }],
    children: type === 'tabGroup' ? [field('bp', { snomedCode: '', qofIndicators: [] })] : [],
  }));
  const compact = (control) => {
    const variant = TEMPLATE_GENERATION_SCHEMA.$defs.control.anyOf.find((schema) => schema.properties.type.enum.includes(control.type));
    return Object.fromEntries(variant.required.map((key) => [key, key === 'children' ? control.children.map(compact) : control[key]]));
  };
  const compactPlan = plan(full.map(compact));
  const expanded = expandTemplatePlan(compactPlan);
  assert.equal(compileTemplate(expanded, { prompt: bindingPrompt }).xml, compileTemplate(plan(full), { prompt: bindingPrompt }).xml);
  const result = compileTemplate(expanded, { prompt: bindingPrompt });
  const doc = xmlDocument(result);
  for (const type of CONTROL_TYPES) assert.ok(doc.querySelector(type), type);
  assert.equal(validateExport(result.xml), true);
  assert.ok(JSON.stringify(compactPlan).length < JSON.stringify(plan(full)).length * 0.6);
});

test('all demonstrated controls serialize as strict XML with unique IDs and valid page references', () => {
  const fields = CONTROL_TYPES.map((type) => field(type, {
    code: type === 'readCode' ? '.....' : 'XabP5',
    options: [{ code: 'Xa1IZ', label: 'First' }, { code: 'Y241b', label: 'Second' }],
    qualifierHeader: 'X75OA', qualifiers: ['X793b', 'X793f'], qofClusterId: 'ACE',
    url: 'https://www.tpp-uk.com', targetPage: 2, text: 'Information',
    questions: [{ text: 'Question', mandatory: true, answers: [{ text: 'Answer', score: 1, code: '' }] }],
    children: type === 'tabGroup' ? [field('bp')] : [],
  }));
  const result = compileTemplate(plan(fields, { pages: [
    { name: 'Review', sections: [{ title: 'All controls', fields }] },
    { name: 'Follow-up', sections: [{ title: 'Next steps', fields: [field('bp')] }] },
  ] }), { prompt: `${bindingPrompt} code: XabP5` });
  const doc = xmlDocument(result);
  for (const type of CONTROL_TYPES) assert.ok(doc.querySelector(type), `missing ${type}`);
  const ids = [...doc.querySelectorAll('[Cid]')].map((el) => el.getAttribute('Cid'));
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(doc.querySelector('Icon').textContent, 'baby');
  assert.equal(validateExport(result.xml), true);
  assert.equal(result.validation.systmOneImportTested, false);
  for (const page of result.pages) {
    for (let index = 1; index < page.controls.length; index++) {
      const previous = page.controls[index - 1];
      const current = page.controls[index];
      if (previous.type !== 'pageLink' && current.type !== 'pageLink') assert.ok(current.y >= previous.y + previous.h, `${previous.type} overlaps ${current.type}`);
    }
  }
});

test('unknown codes cannot become coded entries or partially bound option lists', () => {
  const result = compileTemplate(plan([
    field('number', { label: 'Asthma control score', code: 'Ya13F' }),
    field('comboBox', { label: 'Inhaler technique', options: [{ code: 'Xa1IZ', label: 'Checked' }, { code: 'XXXXX', label: 'Not checked' }] }),
    field('qofReadCode', { label: 'Asthma QOF', qofClusterId: 'AST007' }),
    field('notes', { label: 'Action plan', code: 'Xa0aX' }),
  ]), { prompt: 'code: Xa1IZ' });
  const doc = xmlDocument(result);
  assert.equal(doc.querySelectorAll('readCode[code="....."]').length, 4);
  assert.equal(doc.querySelectorAll('number, comboBox, qofReadCode, notes').length, 0);
  assert.equal(result.issues.length, 4);
  assert.doesNotMatch(result.xml, /Ya13F|XXXXX|AST007|Xa0aX/);
});

test('supplied bindings survive, fixed calculation bindings cannot be relabelled or overridden', () => {
  const result = compileTemplate(plan([
    field('number', { label: 'Known value', code: 'Xa1IZ' }),
    field('bmi', { label: 'Pretend asthma score', code: 'WRONG' }),
    field('readCode', { label: 'Smoking status', code: '.....' }),
  ]), { prompt: bindingPrompt });
  const doc = xmlDocument(result);
  assert.equal(doc.querySelector('number').getAttribute('code'), 'Xa1IZ');
  assert.equal(doc.querySelector('bmi').getAttribute('code'), '22K..');
  assert.equal(doc.querySelector('bmi').getAttribute('text'), 'Calculated BMI');
  assert.equal(result.issues.length, 1);
});

test('XML metacharacters, non-ASCII and astral characters round-trip with a correct checksum', () => {
  const title = 'Review & <check> "quotes" — café 🩺';
  const result = compileTemplate(plan([field('formattedText', { text: title })], { name: title }));
  const doc = xmlDocument(result);
  assert.equal(doc.querySelector('Name').textContent, title);
  assert.equal([...doc.querySelectorAll('t')].at(-1).textContent, title);
  assert.equal(validateExport(result.xml), true);
  assert.throws(() => validateExport(result.xml.replace('café', 'cafe')), /checksum/);
});

test('automatic pagination carries section headings and resolves requested links after overflow', () => {
  const result = compileTemplate(plan([], { pages: [
    { name: 'Review', sections: [{ title: 'Clinical checks', fields: Array.from({ length: 38 }, () => field('bp')) }] },
    { name: 'Actions', sections: [{ title: 'Follow-up', fields: [field('pageLink', { label: 'Review', targetPage: 1 }), field('bp')] }] },
  ] }));
  assert.ok(result.pages.length > 2);
  assert.ok(result.pages[1].controls[0].text.includes('Clinical checks'));
  const doc = xmlDocument(result);
  const count = doc.querySelectorAll('template > page').length;
  for (const link of doc.querySelectorAll('pageLink')) assert.ok(Number(link.getAttribute('PageNumber')) >= 1 && Number(link.getAttribute('PageNumber')) <= count);
  assert.equal(result.pages.at(-1).controls.find((f) => f.label === 'Review').targetPage, 1);
  assert.ok(result.pages.every((page) => page.height <= 1120));
});

test('unsupported actions, nested groups, invalid links, oversized requests and XML controls are rejected', () => {
  assert.throws(() => compileTemplate(plan([field('quickAction')])));
  assert.throws(() => compileTemplate(plan([field('tabGroup', { children: [field('tabGroup', { children: [field('bp')] })] })])));
  assert.throws(() => compileTemplate(plan([field('pageLink', { targetPage: 9 })])));
  assert.throws(() => compileTemplate(plan([field('bp', { label: 'bad\u0000text' })])));
  assert.throws(() => compileTemplate(plan([field('bp', { label: 'bad\ud800text' })])));
  assert.throws(() => compileTemplate(plan([field('bp')], { name: 'x'.repeat(101) })));
});

test('hyperlinks require explicit HTTPS input; no unsafe scheme or invented URL is exported', () => {
  const result = compileTemplate(plan([
    field('hyperLink', { label: 'Bad link', url: 'javascript:alert(1)' }),
    field('hyperLink', { label: 'Invented link', url: 'https://invented.example' }),
    field('hyperLink', { label: 'TPP', url: 'https://www.tpp-uk.com' }),
  ]), { prompt: bindingPrompt });
  const doc = xmlDocument(result);
  assert.equal(doc.querySelectorAll('hyperLink').length, 1);
  assert.equal(doc.querySelector('hyperLink').getAttribute('URL'), 'https://www.tpp-uk.com');
  assert.equal(result.issues.length, 2);
});
