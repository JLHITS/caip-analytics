import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {
  OC_SUPPLIERS,
  formatOcSystems,
  isOcPlaceholderSupplier,
  practiceOcSystems,
  resolveOcSupplier,
  summariseOcSuppliers,
} from '../src/constants/ocSuppliers.js';
import { getAffectedSuppliers, getNewSuppliers } from '../src/constants/nhsDataNotes.js';

// Every company name NHS England has published in the collection so far.
const PUBLISHED_NAMES = [
  'ACCURX LIMITED', 'ECONSULT HEALTH LIMITED', 'TPP', 'THE PHOENIX PARTNERSHIP', 'OneAdvanced Limited',
  'PATCHS HEALTH LIMITED', 'CONTINUUM HEALTH LIMITED', 'SILICON PRACTICE LTD', 'RAPID HEALTH',
  'EVERGREEN HEALTH SOLUTIONS', 'Blinx Healthcare', 'Klinik Healthcare Solutions UK Ltd',
  'KLINIK HEALTHCARE SOLUTIONS UK LIMITED', 'Klinik healthcare solutions UK Ltd', 'Engage Health Systems Limited',
  'GP TRIAGE', 'IPLATO HEALTHCARE LTD.', 'ARCHVALE LTD', 'Smart General Practice Ltd',
  'EMIS HEALTH SECONDARY CARE', 'AIRE LOGIC LIMITED', 'PATIENTS KNOW BEST LIMITED', 'SENSELY UK LIMITED',
  'SUBSTRAKT HEALTH LTD', 'AT TECHNOLOGY SERVICES LIMITED', 'DOCTORLINK LIMITED', 'Doctaly',
];

test('practices see product names, not the company NHS England publishes', () => {
  assert.equal(resolveOcSupplier('SILICON PRACTICE LTD').product, 'FootFall');
  assert.equal(resolveOcSupplier('SILICON PRACTICE LTD').company, 'Silicon Practice');
  assert.equal(resolveOcSupplier('OneAdvanced Limited').product, 'PATCHS');
  assert.equal(resolveOcSupplier('OneAdvanced Limited').company, 'OneAdvanced');
  const products = Object.fromEntries([
    'ACCURX LIMITED', 'TPP', 'CONTINUUM HEALTH LIMITED', 'RAPID HEALTH', 'EVERGREEN HEALTH SOLUTIONS',
    'Blinx Healthcare', 'IPLATO HEALTHCARE LTD.', 'Smart General Practice Ltd',
  ].map(name => [name, resolveOcSupplier(name).product]));
  assert.deepEqual(products, {
    'ACCURX LIMITED': 'Accurx Patient Triage',
    TPP: 'TPP SystmConnect',
    'CONTINUUM HEALTH LIMITED': 'Anima',
    'RAPID HEALTH': 'Rapid Health Smart Triage',
    'EVERGREEN HEALTH SOLUTIONS': 'askmyGP',
    'Blinx Healthcare': 'PACO',
    'IPLATO HEALTHCARE LTD.': 'myGP Triage',
    'Smart General Practice Ltd': 'SMARTconsult',
  });
});

test('every system reporting in September 2026 has a logo', () => {
  for (const name of ['ACCURX LIMITED', 'ECONSULT HEALTH LIMITED', 'TPP', 'OneAdvanced Limited', 'CONTINUUM HEALTH LIMITED',
    'SILICON PRACTICE LTD', 'RAPID HEALTH', 'EVERGREEN HEALTH SOLUTIONS', 'Blinx Healthcare',
    'Klinik Healthcare Solutions UK Ltd', 'Engage Health Systems Limited', 'GP TRIAGE', 'IPLATO HEALTHCARE LTD.',
    'ARCHVALE LTD', 'Smart General Practice Ltd']) {
    assert.ok(resolveOcSupplier(name).logo, `${name} has no logo`);
  }
});

test('renamed and re-spelt companies resolve to one system', () => {
  assert.equal(resolveOcSupplier('PATCHS HEALTH LIMITED').id, resolveOcSupplier('OneAdvanced Limited').id);
  assert.equal(resolveOcSupplier('THE PHOENIX PARTNERSHIP').id, resolveOcSupplier('TPP').id);
  const klinik = new Set(['Klinik Healthcare Solutions UK Ltd', 'KLINIK HEALTHCARE SOLUTIONS UK LIMITED', 'Klinik healthcare solutions UK Ltd']
    .map(name => resolveOcSupplier(name).id));
  assert.equal(klinik.size, 1);
});

test('every published company resolves to a readable system name', () => {
  for (const name of PUBLISHED_NAMES) {
    const system = resolveOcSupplier(name);
    assert.ok(system.product && system.company, name);
    assert.doesNotMatch(system.product, /\b(?:LIMITED|LTD)\b/i, `${name} -> ${system.product}`);
    // Brands such as PATCHS are capitalised on purpose; only the fallback for
    // an unlisted company must not keep NHS England's capitals.
    if (!system.match) assert.notEqual(system.product, system.product.toUpperCase(), `${name} should be tidied`);
  }
  // An unlisted company still appears, tidied rather than shouted.
  assert.deepEqual(
    (({ product, company, logo }) => ({ product, company, logo }))(resolveOcSupplier('NEW TRIAGE COMPANY LIMITED')),
    { product: 'New Triage Company', company: 'New Triage Company', logo: null },
  );
  assert.equal(resolveOcSupplier('GP TRIAGE').product, 'GP Triage');
});

test('placeholders are not systems', () => {
  for (const name of ['No Data', 'No data', 'None/Unknown', ' no data ']) {
    assert.equal(isOcPlaceholderSupplier(name), true, name);
  }
  assert.equal(isOcPlaceholderSupplier('ACCURX LIMITED'), false);
  assert.deepEqual(practiceOcSystems({ suppliers: ['No Data'] }), []);
});

test('the registry has unique ids and every logo it names is shipped', () => {
  const ids = OC_SUPPLIERS.map(supplier => supplier.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const supplier of OC_SUPPLIERS.filter(entry => entry.logo)) {
    assert.match(supplier.logo, /^\/oc-suppliers\/[a-z0-9-]+\.(?:svg|png|webp)$/, supplier.id);
    const file = new URL(`../public${supplier.logo}`, import.meta.url);
    assert.ok(existsSync(file), `${supplier.logo} is missing`);
    if (supplier.logo.endsWith('.svg')) {
      const svg = readFileSync(file, 'utf8');
      assert.doesNotMatch(svg, /<script|\son\w+\s*=|href\s*=\s*["']https?:/i, `${supplier.logo} must be inert`);
    }
  }
});

test('a month summary counts each practice once per system, most practices first', () => {
  const practices = [
    { suppliers: ['ACCURX LIMITED'], pcnCode: 'P1', icbCode: 'I1' },
    { suppliers: ['ACCURX LIMITED', 'SILICON PRACTICE LTD'], pcnCode: 'P1', icbCode: 'I1' },
    { suppliers: ['PATCHS HEALTH LIMITED', 'OneAdvanced Limited'], pcnCode: 'P2', icbCode: 'I2' },
    { suppliers: ['No Data'], pcnCode: 'P3', icbCode: 'I2' },
    { suppliers: [], pcnCode: 'P3', icbCode: 'I2' },
  ];
  const summary = summariseOcSuppliers(practices);

  assert.equal(summary.practicesWithSystem, 3);
  assert.equal(summary.practicesWithoutData, 1);
  // Ties are broken alphabetically by product name.
  assert.deepEqual(summary.suppliers.map(s => [s.id, s.practiceCount, s.pcnCount, s.icbCount]), [
    ['accurx', 2, 1, 1],
    ['footfall', 1, 1, 1],
    ['patchs', 1, 1, 1],
  ]);
  assert.equal(Math.round(summary.suppliers[0].sharePct), 67);
  assert.deepEqual(summary.suppliers.find(s => s.id === 'patchs').publishedNames, ['OneAdvanced Limited', 'PATCHS HEALTH LIMITED']);
});

test('system names join naturally', () => {
  const systems = practiceOcSystems({ suppliers: ['SILICON PRACTICE LTD', 'OneAdvanced Limited'] });
  assert.equal(formatOcSystems(systems.slice(0, 1)), 'PATCHS');
  assert.equal(formatOcSystems(systems), 'PATCHS and FootFall');
  assert.equal(formatOcSystems([]), '');
});

test('NHS England notes mark September 2026’s new and incomplete suppliers', () => {
  const suppliers = ['ARCHVALE LTD', 'GP TRIAGE', 'SILICON PRACTICE LTD', 'ACCURX LIMITED'];
  const args = { month: 'September 2026', dataset: 'online-consultations', suppliers };
  assert.deepEqual(getNewSuppliers(args), ['ARCHVALE LTD', 'GP TRIAGE']);
  assert.deepEqual(getAffectedSuppliers(args), ['ARCHVALE LTD', 'GP TRIAGE', 'SILICON PRACTICE LTD']);
  assert.deepEqual(getNewSuppliers({ ...args, month: 'August 2026' }), []);
});
