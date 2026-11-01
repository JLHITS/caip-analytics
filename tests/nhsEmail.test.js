import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as browserModule from '../src/utils/nhsEmail.js';
import * as apiModule from '../api/_lib/nhsEmail.js';

const MODULES = [
  ['src/utils/nhsEmail.js', browserModule],
  ['api/_lib/nhsEmail.js', apiModule],
];

// Real-world NHS addresses. Organisational sub-domains of nhs.uk are as valid as
// NHSmail: Stoke-on-Trent, for example, has no nhs.net mailboxes at all.
const ACCEPTED = [
  'george.gilby@nhs.net',
  'george.gilby@stoke.nhs.uk',
  'a.person@uhnm.nhs.uk',
  'a.person@nhs.uk',
  'a.person@wales.nhs.uk',
  'a.person@nhs.scot',
  'a.person@belfasttrust.hscni.net',
  'a.person@cambridgeshire-and-peterborough.icb.nhs.uk',
  'MIXED.Case@STOKE.NHS.UK',
  '  padded@stoke.nhs.uk  ',
];

const REJECTED = [
  '',
  null,
  undefined,
  'not-an-email',
  'someone@gmail.com',
  'someone@notnhs.uk',
  'someone@nhs.uk.example.com',
  'someone@nhs.net.example.com',
  'someone@stoke.nhs.uk.evil.net',
  'someone@fakenhs.net',
  'someone@nhs.com',
  'someone@.nhs.uk',
  'someone@-bad.nhs.uk',
  'someone@bad-.nhs.uk',
  'two spaces@nhs.net',
  '@nhs.net',
  `${'a'.repeat(250)}@nhs.net`,
];

for (const [name, mod] of MODULES) {
  test(`${name} accepts NHS addresses, including organisation sub-domains`, () => {
    for (const email of ACCEPTED) {
      assert.equal(mod.isNhsEmail(email), true, `${email} should be accepted`);
    }
  });

  test(`${name} rejects non-NHS and look-alike addresses`, () => {
    for (const email of REJECTED) {
      assert.equal(mod.isNhsEmail(email), false, `${String(email)} should be rejected`);
    }
  });
}

// Emailed analyses are narrower than the general rule: NHSmail or nhs.uk only.
const ANALYSIS_RECIPIENTS_ACCEPTED = [
  'george.gilby@nhs.net',
  'george.gilby@stoke.nhs.uk',
  'a.person@nhs.uk',
  'a.person@cambridgeshire-and-peterborough.icb.nhs.uk',
  "pat.o'brien@nhs.net",
  'MIXED.Case@NHS.NET',
  '  padded@nhs.net  ',
];

const ANALYSIS_RECIPIENTS_REJECTED = [
  '',
  null,
  'someone@gmail.com',
  'a.person@nhs.scot',
  'a.person@belfasttrust.hscni.net',
  'someone@nhsxnet',
  'someone@nhsxuk',
  'someone@sub.nhs.net',
  'someone@nhs.uk.example.com',
  'someone@nhs.net.example.com',
  'someone@fakenhs.net',
  'a,b@nhs.net',
  'a;b@nhs.net',
  '"quoted"@nhs.net',
  'name <x@nhs.net>',
  'x@nhs.net,y@gmail.com',
  `${'a'.repeat(250)}@nhs.net`,
];

for (const [name, mod] of MODULES) {
  test(`${name} accepts only NHSmail and nhs.uk addresses for emailed analyses`, () => {
    for (const email of ANALYSIS_RECIPIENTS_ACCEPTED) {
      assert.equal(mod.isNhsNetOrUkEmail(email), true, `${email} should be accepted`);
    }
    for (const email of ANALYSIS_RECIPIENTS_REJECTED) {
      assert.equal(mod.isNhsNetOrUkEmail(email), false, `${String(email)} should be rejected`);
    }
  });
}

test('the browser and serverless copies stay in step', () => {
  assert.equal(browserModule.NHS_EMAIL_PATTERN.source, apiModule.NHS_EMAIL_PATTERN.source);
  assert.equal(browserModule.NHS_NET_OR_UK_EMAIL_PATTERN.source, apiModule.NHS_NET_OR_UK_EMAIL_PATTERN.source);
  assert.equal(browserModule.NHS_EMAIL_ERROR, apiModule.NHS_EMAIL_ERROR);
  assert.equal(browserModule.NHS_EMAIL_HINT, apiModule.NHS_EMAIL_HINT);
  assert.equal(browserModule.MAX_EMAIL_LENGTH, apiModule.MAX_EMAIL_LENGTH);

  // Only the module comment differs between the two copies.
  const strip = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    .replace(/^\/\*\*[\s\S]*?\*\/\r?\n/, '');
  assert.equal(strip('src/utils/nhsEmail.js'), strip('api/_lib/nhsEmail.js'));
});

test('the subscription store shares the same rule', async () => {
  const { isValidEmail } = await import('../api/_lib/subscriptionStore.js');
  assert.equal(isValidEmail('george.gilby@stoke.nhs.uk'), true);
  assert.equal(isValidEmail('george.gilby@nhs.net'), true);
  assert.equal(isValidEmail('someone@gmail.com'), false);
});
