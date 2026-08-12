import test from 'node:test';
import assert from 'node:assert/strict';

import { OdsUnavailableError } from '../api/_lib/practiceAccess/errors.js';
import { normalizeOdsOrganisation } from '../api/_lib/practiceAccess/ods.js';
import {
  authoritativeWebsiteMatch,
  nameSimilarity,
  scorePracticeEvidence,
  validatePractice,
} from '../api/_lib/practiceAccess/validator.js';

const rawOrganisation = ({
  odsCode = 'A12345',
  name = 'Example Medical Practice',
  status = 'Active',
  country = 'ENGLAND',
  website = 'https://examplepractice.nhs.uk/',
  telephone = '0115 123 4567',
  postcode = 'NG1 1AA',
  roles = [
    { id: 'RO177', Status: 'Active', primaryRole: true },
    { id: 'RO76', Status: 'Active', primaryRole: false },
  ],
} = {}) => normalizeOdsOrganisation({
  Organisation: {
    Name: name,
    OrgId: { extension: odsCode },
    Status: status,
    GeoLoc: { Location: { AddrLn1: '1 Example Street', Town: 'Nottingham', PostCode: postcode, Country: country } },
    Contacts: { Contact: [
      ...(website ? [{ type: 'Website', value: website }] : []),
      ...(telephone ? [{ type: 'Telephone', value: telephone }] : []),
    ] },
    Roles: { Role: roles },
  },
});

const homepage = (overrides = {}) => ({
  title: 'Example Medical Practice - NHS GP surgery',
  headings: [{ level: 1, text: 'Example Medical Practice' }],
  postcodes: ['NG1 1AA'],
  phones: ['0115 123 4567'],
  publishedOdsCodes: [],
  signals: {
    registration: true,
    appointments: true,
    prescriptions: true,
    onlineConsultation: true,
  },
  ...overrides,
});

test('an exact active ODS domain match verifies a GP practice', async () => {
  const organisation = rawOrganisation();
  const progress = [];
  const result = await validatePractice({
    page: homepage({ publishedOdsCodes: ['A12345'] }),
    websiteUrl: 'https://www.examplepractice.nhs.uk/',
    odsClient: { async getOrganisation(code) { assert.equal(code, 'A12345'); return organisation; } },
    progress: (stage) => progress.push(stage),
  });

  assert.equal(result.state, 'verified');
  assert.equal(result.practice.odsCode, 'A12345');
  assert.equal(result.practice.name, 'Example Medical Practice');
  assert.equal(result.evidence.some((item) => /domain exactly matches/i.test(item)), true);
  assert.deepEqual(progress.map((stage) => stage.id), ['validation', 'validation']);
  assert.deepEqual(progress.at(-1), {
    id: 'validation',
    label: 'Verify practice',
    message: 'Practice verification completed.',
    completed: 1,
    total: 1,
  });
});

test('shared NHS hosts verify only the authoritative ODS practice path', async () => {
  const authoritativePath = 'https://www.nhs.uk/services/gp-surgery/practice-a';
  assert.equal(authoritativeWebsiteMatch(
    'https://www.nhs.uk/services/gp-surgery/practice-a/appointments',
    authoritativePath,
  ), true);
  assert.equal(authoritativeWebsiteMatch(
    'https://www.nhs.uk/services/gp-surgery/practice-b',
    authoritativePath,
  ), false);
  assert.equal(authoritativeWebsiteMatch('https://www.nhs.uk/', 'https://www.nhs.uk/'), false);

  const scopedOrganisation = rawOrganisation({ website: authoritativePath });
  const exact = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://www.nhs.uk/services/gp-surgery/practice-a/contact',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return scopedOrganisation; } },
  });
  assert.equal(exact.state, 'verified');

  const sibling = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://www.nhs.uk/services/gp-surgery/practice-b',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return scopedOrganisation; } },
  });
  assert.notEqual(sibling.state, 'verified');

  const sharedRootOrganisation = rawOrganisation({ website: 'https://www.nhs.uk/' });
  const sharedRoot = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://www.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return sharedRootOrganisation; } },
  });
  assert.notEqual(sharedRoot.state, 'verified');
});

test('matching name, postcode and telephone supports a likely practice result', async () => {
  const organisation = rawOrganisation({ website: '' });
  const result = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://new-example-site.nhs.uk/',
    odsClient: {
      async search({ postcode }) {
        assert.equal(postcode, 'NG1 1AA');
        return [{ odsCode: 'A12345', name: organisation.name, postcode: 'NG1 1AA' }];
      },
      async getOrganisation() { return organisation; },
    },
  });

  assert.equal(result.state, 'likely');
  assert.equal(result.confidenceScore >= 7, true);
  assert.equal(result.evidence.some((item) => /postcode/i.test(item)), true);
  assert.equal(result.evidence.some((item) => /telephone/i.test(item)), true);
  assert.equal(nameSimilarity('The Example Medical Practice', organisation.name), 1);
});

test('a copied one-token name and shared postcode cannot verify a different practice', async () => {
  const organisation = rawOrganisation({
    name: 'Oak Practice',
    website: '',
    telephone: '0161 999 9999',
    postcode: 'NG1 1AA',
  });
  const sharedPremisesPage = homepage({
    title: 'Oak Health Centre patient services',
    headings: [{ level: 1, text: 'Oak Health Centre' }],
    phones: ['0115 123 4567'],
    signals: { appointments: true, registration: true },
  });
  const evidence = scorePracticeEvidence({
    page: sharedPremisesPage,
    websiteUrl: 'https://shared-health-centre.example.org/',
    organisation,
  });
  assert.equal(evidence.nameSimilarity, 0.5);
  assert.equal(evidence.sharedNameTokens, 1);
  assert.equal(evidence.nameEvidenceEligible, false);
  assert.equal(evidence.strongNameMatch, false);
  assert.equal(evidence.score, 4);
  assert.equal(nameSimilarity('Oak', 'Oak Riverside'), 2 / 3);

  const result = await validatePractice({
    page: sharedPremisesPage,
    websiteUrl: 'https://shared-health-centre.example.org/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'unable');
});

test('inactive and non-GP ODS organisations cannot pass validation', async () => {
  const cases = [
    rawOrganisation({ status: 'Inactive' }),
    rawOrganisation({ roles: [{ id: 'RO197', Status: 'Active', primaryRole: true }] }),
  ];
  for (const organisation of cases) {
    const result = await validatePractice({
      page: homepage(),
      websiteUrl: 'https://examplepractice.nhs.uk/',
      odsCode: 'A12345',
      odsClient: { async getOrganisation() { return organisation; } },
    });
    assert.equal(result.state, 'unable');
    assert.match(result.reason, /not an active GP practice or branch/i);
  }
});

test('an unrelated commercial website is not silently accepted', async () => {
  let detailCalls = 0;
  const result = await validatePractice({
    page: homepage({
      title: 'Buy discounted trainers',
      headings: [{ level: 1, text: 'Online shoe sale' }],
      postcodes: [],
      phones: [],
      signals: {},
    }),
    websiteUrl: 'https://commercial-shop.co.uk/',
    odsClient: {
      async search() { return []; },
      async getOrganisation() { detailCalls += 1; return rawOrganisation(); },
    },
  });
  assert.equal(result.state, 'unable');
  assert.match(result.reason, /No plausible active GP practice record/i);
  assert.equal(detailCalls, 0);
});

test('ODS unavailability is explicit and remains unable to verify', async () => {
  const result = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://examplepractice.nhs.uk/',
    odsClient: {
      async search() { throw new OdsUnavailableError('synthetic outage'); },
    },
  });
  assert.equal(result.state, 'unable');
  assert.match(result.reason, /could not verify.*at the moment/i);
  assert.deepEqual(result.evidence, ['ODS verification was temporarily unavailable.']);
});

test('a user-provided valid ODS code can produce a likely fallback match', async () => {
  const organisation = rawOrganisation({ website: '' });
  const result = await validatePractice({
    page: homepage(),
    websiteUrl: 'https://new-example-site.nhs.uk/',
    odsCode: 'a12345',
    odsClient: { async getOrganisation(code) { assert.equal(code, 'A12345'); return organisation; } },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'A12345');
});

test('a valid but mismatched user-provided ODS code remains unable to verify', async () => {
  const organisation = rawOrganisation({
    name: 'Completely Different Surgery',
    website: 'https://different-surgery.nhs.uk/',
    telephone: '0161 999 9999',
    postcode: 'M1 1AA',
  });
  const page = homepage({
    title: 'Example Medical Practice',
    headings: [{ level: 1, text: 'Example Medical Practice' }],
    postcodes: ['NG1 1AA'],
    phones: ['0115 123 4567'],
  });
  const match = scorePracticeEvidence({
    page,
    websiteUrl: 'https://examplepractice.nhs.uk/',
    organisation,
  });
  assert.equal(match.score, 0);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://examplepractice.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'unable');
  assert.match(result.reason, /not enough public evidence/i);
});

test('a uniquely matching postcode and practice brand can verify a restricted NHS site when ODS contact data is stale', async () => {
  const organisation = rawOrganisation({
    odsCode: 'C82040',
    name: 'Orchard Surgery',
    website: '',
    telephone: '01509 674419',
    postcode: 'DE74 2EL',
  });
  const page = homepage({
    title: 'Contact',
    headings: [
      { level: 1, text: 'Orchard Surgery' },
      { level: 2, text: 'Kegworth' },
    ],
    postcodes: ['DE74 2EL'],
    phones: ['01509 672419'],
    signals: { appointments: true, registration: true },
  });
  const candidates = [{ odsCode: 'C82040', name: 'Orchard Surgery', postcode: 'DE74 2EL' }];
  const odsClient = {
    async search({ postcode }) { assert.equal(postcode, 'DE74 2EL'); return candidates; },
    async getOrganisation() { return organisation; },
  };

  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.orchardsurgery.nhs.uk/',
    odsClient,
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'C82040');
  assert.match(result.reason, /restricted NHS website/i);

  const commercial = await validatePractice({
    page,
    websiteUrl: 'https://orchard-surgery.co.uk/',
    odsClient,
  });
  assert.equal(commercial.state, 'unable');
});

test('sidebar and widget headings do not dilute a strong h1 name match', async () => {
  // Reproduces a real practice site (WordPress-templated, no ODS website of
  // record, address only on a subpage) where h2-h4 sidebar/CTA headings used
  // to drag an obvious h1 name match below the similarity threshold.
  const organisation = rawOrganisation({ name: 'Oak Lane Medical Centre', website: '' });
  const page = homepage({
    title: 'Home - Oak Lane Medical Centre',
    headings: [
      { level: 2, text: 'Get support from your GP' },
      { level: 1, text: 'Welcome to Oak Lane Medical Centre' },
      { level: 2, text: 'Primary Sidebar' },
      { level: 3, text: 'Service provided by' },
    ],
    postcodes: [],
  });

  const evidence = scorePracticeEvidence({
    page,
    websiteUrl: 'https://new-example-site.nhs.uk/',
    organisation,
  });
  assert.equal(evidence.nameSimilarity > 0.45, true);
  assert.equal(evidence.score, 5);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://new-example-site.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'likely');
});

test('restricted NHS fallback remains unable when a postcode does not identify one ODS candidate', async () => {
  const organisation = rawOrganisation({
    odsCode: 'C82040',
    name: 'Orchard Surgery',
    website: '',
    telephone: '01509 674419',
    postcode: 'DE74 2EL',
  });
  const page = homepage({
    title: 'Orchard Surgery',
    headings: [{ level: 1, text: 'Orchard Surgery' }],
    postcodes: ['DE74 2EL'],
    phones: [],
    signals: { appointments: true, registration: true },
  });
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.orchardsurgery.nhs.uk/',
    odsClient: {
      async search() {
        return [
          { odsCode: 'C82040', name: 'Orchard Surgery', postcode: 'DE74 2EL' },
          { odsCode: 'C82041', name: 'Orchard Branch', postcode: 'DE74 2EL' },
        ];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.equal(result.state, 'unable');
});
