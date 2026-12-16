import test from 'node:test';
import assert from 'node:assert/strict';

import { OdsUnavailableError } from '../api/_lib/practiceAccess/errors.js';
import { normalizeOdsOrganisation } from '../api/_lib/practiceAccess/ods.js';
import {
  authoritativeWebsiteMatch,
  exactNameMatch,
  nameSearchQueries,
  nameSimilarity,
  pagePostcodes,
  scorePracticeEvidence,
  searchableName,
  selfDeclaredValidation,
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

test('a name-adjacent practice sharing a postcode reaches likely but never verified', async () => {
  // Softened matching accepts this deliberately: an ODS legal name and the
  // public trading name of the same building disagree far more often than two
  // unrelated practices share a postcode. The result stays `likely` so the
  // report shows the matched practice for the reader to sanity-check.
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
  assert.equal(evidence.sharedNameTokens, 1);
  assert.equal(evidence.strongNameMatch, false);
  assert.equal(evidence.partialNameMatch, true);
  assert.equal(evidence.exactPostcode, true);
  assert.equal(nameSimilarity('Oak', 'Oak Riverside'), 2 / 3);

  const result = await validatePractice({
    page: sharedPremisesPage,
    websiteUrl: 'https://shared-health-centre.example.org/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'A12345');
});

test('a trusted domain alone never verifies a practice without an identity link', async () => {
  // The nhs.uk trust bonus and candidate uniqueness are corroboration only.
  // Nothing on this page agrees with the record, so it must stay unable.
  const organisation = rawOrganisation({
    name: 'Completely Different Surgery',
    website: '',
    telephone: '0161 999 9999',
    postcode: 'M1 1AA',
  });
  const page = homepage({
    title: 'Patient services',
    headings: [{ level: 1, text: 'Patient services' }],
    postcodes: [],
    phones: [],
  });
  const evidence = scorePracticeEvidence({
    page,
    websiteUrl: 'https://a-practice-website.nhs.uk/',
    organisation,
    uniqueCandidate: true,
  });
  assert.equal(evidence.directIdentityLink, false);
  assert.equal(evidence.restrictedNhsHost, true);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://a-practice-website.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'unable');
  assert.equal(result.canSelfVerify, true);
});

test('a single distinctive name token and a matching domain support a likely match', async () => {
  // Most practice names reduce to one distinctive word once generic words are
  // removed, and their homepage often carries no postcode or telephone number.
  const organisation = rawOrganisation({ name: 'Hollybush Surgery', website: '', telephone: '' });
  const page = homepage({
    title: 'Welcome to Hollybush Surgery',
    headings: [{ level: 1, text: 'Hollybush Surgery' }],
    postcodes: [],
    phones: [],
  });
  const evidence = scorePracticeEvidence({
    page,
    websiteUrl: 'https://www.hollybushsurgery.nhs.uk/',
    organisation,
  });
  assert.equal(evidence.exactNameMatch, true);
  assert.equal(evidence.strongNameMatch, true);
  assert.equal(evidence.domainNameMatch, true);
  assert.equal(scorePracticeEvidence({
    page: homepage({ title: 'Hollybush Surgery Leeds', headings: [{ level: 1, text: 'Hollybush' }], postcodes: [], phones: [] }),
    websiteUrl: 'https://www.example.org/',
    organisation,
  }).distinctiveTokenNameMatch, true);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.hollybushsurgery.nhs.uk/',
    odsClient: {
      async search({ name }) {
        assert.equal(name, 'Hollybush Surgery');
        return [{ odsCode: 'A12345', name: 'Hollybush Surgery', postcode: 'NG1 1AA' }];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.equal(result.state, 'likely');
});

test('a supplied ODS code plus the exact practice name or postcode is enough', async () => {
  const validate = (organisation, page) => validatePractice({
    page,
    websiteUrl: 'https://www.example.org/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  // "Caen" is too short to count as a distinctive word on its own.
  const shortName = await validate(
    rawOrganisation({ name: 'CAEN MEDICAL CENTRE', website: '', telephone: '', postcode: 'EX33 1LR' }),
    homepage({ title: 'Caen Medical Centre', headings: [{ level: 1, text: 'Welcome' }], postcodes: [], phones: [] }),
  );
  assert.equal(shortName.state, 'likely');
  // ODS still lists some practices under a partner's name.
  const partnerName = await validate(
    rawOrganisation({ name: 'DR EXAMPLE & PARTNER', website: '', telephone: '', postcode: 'NG1 1AA' }),
    homepage({ title: 'Riverside Surgery', headings: [{ level: 1, text: 'Riverside Surgery' }], postcodes: ['NG1 1AA'], phones: [] }),
  );
  assert.equal(partnerName.state, 'likely');
  const unrelated = await validate(
    rawOrganisation({ name: 'DR EXAMPLE & PARTNER', website: '', telephone: '', postcode: 'NG1 1AA' }),
    homepage({ title: 'Riverside Surgery', headings: [{ level: 1, text: 'Riverside Surgery' }], postcodes: ['LS1 1AA'], phones: [] }),
  );
  assert.equal(unrelated.state, 'unable');
});

test('a generic name never counts as an exact practice match', () => {
  const organisation = rawOrganisation({ name: 'THE SURGERY', website: '', telephone: '' });
  const page = homepage({ title: 'The Surgery', headings: [{ level: 1, text: 'The Surgery' }], postcodes: [], phones: [] });
  assert.equal(exactNameMatch(page, organisation), false);
});

test('an ambiguous practice name is not accepted on name evidence alone', async () => {
  const organisation = rawOrganisation({
    odsCode: 'B11111',
    name: 'Church Street Surgery',
    website: '',
    telephone: '',
    postcode: 'LS1 1AA',
  });
  const page = homepage({
    title: 'Church Street Surgery',
    headings: [{ level: 1, text: 'Church Street Surgery' }],
    postcodes: [],
    phones: [],
  });
  const result = await validatePractice({
    page,
    websiteUrl: 'https://churchstreet-patients.example.org/',
    odsClient: {
      async search() {
        return [
          { odsCode: 'B11111', name: 'Church Street Surgery', postcode: 'LS1 1AA' },
          { odsCode: 'B22222', name: 'Church Street Surgery', postcode: 'PL4 9BB' },
        ];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.equal(result.state, 'unable');
});

test('a homepage postcode that finds no match falls through to the name route', async () => {
  const organisation = rawOrganisation({ name: 'Riverbank Medical Centre', website: '', telephone: '' });
  const page = homepage({
    title: 'Riverbank Medical Centre',
    headings: [{ level: 1, text: 'Riverbank Medical Centre' }],
    // A branch or nearby postcode that ODS does not hold for this practice.
    postcodes: ['LS1 4AB'],
    phones: [],
  });
  const queries = [];
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.riverbankmedical.nhs.uk/',
    odsClient: {
      async search(query) {
        queries.push(query.postcode || query.name);
        if (query.postcode) return [];
        return [{ odsCode: 'A12345', name: 'Riverbank Medical Centre', postcode: 'NG1 1AA' }];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.deepEqual(queries, ['LS1 4AB', 'Riverbank Medical Centre']);
  assert.equal(result.state, 'likely');
});

test('a stale ODS code published on a page falls through to ordinary discovery', async () => {
  // Practices publish PCN, CCG and predecessor codes. A page-published code
  // that does not match must not end the inspection.
  const staleOrganisation = rawOrganisation({
    odsCode: 'U12345',
    name: 'Some Primary Care Network',
    website: '',
    telephone: '0161 999 9999',
    postcode: 'M1 1AA',
    roles: [{ id: 'RO177', Status: 'Active', primaryRole: true }, { id: 'RO76', Status: 'Active', primaryRole: false }],
  });
  const organisation = rawOrganisation({ website: '' });
  const page = homepage({ publishedOdsCodes: ['U12345'] });
  const result = await validatePractice({
    page,
    websiteUrl: 'https://new-example-site.nhs.uk/',
    odsClient: {
      async search() { return [{ odsCode: 'A12345', name: organisation.name, postcode: 'NG1 1AA' }]; },
      async getOrganisation(code) { return code === 'U12345' ? staleOrganisation : organisation; },
    },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'A12345');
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
  // Only the restricted-domain trust bonus applies. No detail on the page
  // links it to this record, so no verdict can be reached.
  assert.equal(match.score, 2);
  assert.equal(match.directIdentityLink, false);
  assert.equal(match.signalCount, 0);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://examplepractice.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'unable');
  assert.match(result.reason, /not enough public evidence/i);
});

test('a matching postcode and practice brand identify a practice when ODS contact data is stale', async () => {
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

  // The same evidence on a non-nhs.uk domain is also accepted now. Plenty of
  // genuine practices publish on supplier .co.uk domains, and rejecting them
  // was blocking real practices rather than stopping impostors.
  const commercial = await validatePractice({
    page,
    websiteUrl: 'https://orchard-surgery.co.uk/',
    odsClient,
  });
  assert.equal(commercial.state, 'likely');
  assert.equal(commercial.confidenceScore < result.confidenceScore, true);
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
  assert.equal(evidence.strongNameMatch, true);
  assert.equal(evidence.score, 10);

  const result = await validatePractice({
    page,
    websiteUrl: 'https://new-example-site.nhs.uk/',
    odsCode: 'A12345',
    odsClient: { async getOrganisation() { return organisation; } },
  });
  assert.equal(result.state, 'likely');
});

test('a practice sharing its postcode with a branch record still identifies the practice', async () => {
  // A main practice and its own branch at one address is the ordinary case,
  // not an ambiguity that should stop the inspection.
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
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'C82040');
});

// Reproduces www.atherstonesurgery.co.uk, which was reported as Station Street
// Surgery: the homepage gave a car-park postcode that Station Street shares
// before its own address, which appears only in the title and footer.
const atherstone = rawOrganisation({
  odsCode: 'M84019',
  name: 'THE ATHERSTONE SURGERY',
  website: '',
  telephone: '01827 713664',
  postcode: 'CV9 1EU',
});
const stationStreet = rawOrganisation({
  odsCode: 'M84612',
  name: 'STATION STREET SURGERY',
  website: '',
  telephone: '01827 718631',
  postcode: 'CV9 1DB',
});
const atherstoneOds = (queries = []) => ({
  async search({ postcode, name }) {
    queries.push(postcode || name);
    if (postcode === 'CV9 1EU' || name === 'Atherstone Surgery') {
      return [{ odsCode: 'M84019', name: 'THE ATHERSTONE SURGERY', postcode: 'CV9 1EU' }];
    }
    if (postcode === 'CV9 1DB') return [{ odsCode: 'M84612', name: 'STATION STREET SURGERY', postcode: 'CV9 1DB' }];
    return [];
  },
  async getOrganisation(code) { return { M84019: atherstone, M84612: stationStreet }[code] || null; },
});

test('the address a page gives as its own is searched before postcodes it merely mentions', async () => {
  const page = homepage({
    title: 'The Atherstone Surgery - 1 Ratcliffe Road, Atherstone, Warwickshire, CV9 1EU',
    headings: [{ level: 1, text: 'Welcome To The Atherstone Surgery' }],
    postcodes: ['CV9 1BB', 'CV9 1DB', 'CV9 1EU'],
    phones: ['01827 713664', '02476 153546'],
  });
  assert.deepEqual(pagePostcodes(page), ['CV9 1EU', 'CV9 1BB', 'CV9 1DB']);

  const queries = [];
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.atherstonesurgery.co.uk/',
    odsClient: atherstoneOds(queries),
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'M84019');
  assert.equal(result.practice.name, 'THE ATHERSTONE SURGERY');
  assert.deepEqual(queries, ['CV9 1EU']);
});

test('a mentioned postcode never attributes a page to a differently named practice', async () => {
  // The page's own address is absent, so only the car-park postcode and the
  // heading are available. The name route must find the practice instead.
  const page = homepage({
    title: 'Home',
    headings: [{ level: 1, text: 'Welcome To The Atherstone Surgery' }],
    postcodes: ['CV9 1DB'],
    phones: ['02476 153546'],
  });
  const queries = [];
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.atherstonesurgery.co.uk/',
    odsClient: atherstoneOds(queries),
  });
  assert.deepEqual(queries, ['CV9 1DB', 'Atherstone Surgery']);
  assert.equal(result.practice.odsCode, 'M84019');

  // With no route to the named practice, asking for the ODS code is better
  // than a report attributed to Station Street Surgery.
  const unmatched = await validatePractice({
    page,
    websiteUrl: 'https://www.atherstonesurgery.co.uk/',
    odsClient: { ...atherstoneOds(), async search({ postcode }) {
      return postcode === 'CV9 1DB' ? [{ odsCode: 'M84612', name: 'STATION STREET SURGERY', postcode: 'CV9 1DB' }] : [];
    } },
  });
  assert.equal(unmatched.state, 'unable');
  assert.match(unmatched.reason, /names a different practice/i);
  assert.equal(unmatched.practice, null);
});

test('a differently named ODS record is still accepted on its own telephone number', async () => {
  // Practices often trade under a name that differs from their ODS legal
  // name. A matching telephone number ties the record to the page itself.
  const organisation = rawOrganisation({ name: 'Dr A Patel and Partners', website: '', postcode: 'NG1 1AA' });
  const page = homepage({
    title: 'Riverside Surgery',
    headings: [{ level: 1, text: 'Riverside Surgery' }],
    postcodes: ['NG7 2UH', 'NG1 1AA'],
    phones: ['0115 123 4567'],
  });
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.riversidesurgery.co.uk/',
    odsClient: {
      async search({ postcode }) {
        return postcode === 'NG1 1AA' ? [{ odsCode: 'A12345', name: organisation.name, postcode: 'NG1 1AA' }] : [];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'A12345');
});

test('the practice a page names is chosen from a health centre that houses several', async () => {
  // Reproduces Broken Cross Surgery, one of six practices at Waters Green
  // Medical Centre. Its first h1 is "Home Page", so candidates used to be
  // taken in ODS order and the first practice in the building was reported.
  const practices = ['HIGH STREET SURGERY', 'SOUTH PARK SURGERY', 'CUMBERLAND HOUSE SURGERY',
    'PARK LANE SURGERY', 'PARK GREEN SURGERY', 'BROKEN CROSS SURGERY']
    .map((name, index) => ({ odsCode: `N8100${index}`, name, postcode: 'SK11 6JL' }));
  const page = homepage({
    title: 'Broken Cross Surgery - Waters Green Medical Centre, Sunderland Street, Macclesfield, SK11 6JL | Tel: 01625 617300',
    headings: [{ level: 1, text: 'Home Page' }, { level: 1, text: 'Broken Cross Surgery' }],
    postcodes: ['SK11 6JL'],
    phones: ['01625 617300'],
  });
  assert.deepEqual(nameSearchQueries(page), ['Broken Cross Surgery']);
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.brokencrosssurgery.nhs.uk/',
    odsClient: {
      async search() { return practices; },
      async getOrganisation(code) {
        const summary = practices.find((practice) => practice.odsCode === code);
        return rawOrganisation({ odsCode: code, name: summary.name, website: '', telephone: '01625 400000', postcode: 'SK11 6JL' });
      },
    },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.name, 'BROKEN CROSS SURGERY');
});

test('a page without an h1 still matches the practice its title names', async () => {
  // Without an h1, scored name evidence draws on every heading and is diluted
  // by "Important messages" and similar. That must not read as a conflict.
  const organisation = rawOrganisation({ odsCode: 'G81031', name: 'THE HILL SURGERY', website: '', telephone: '', postcode: 'TN35 5BH' });
  const page = homepage({
    title: 'The Hill Surgery',
    headings: [
      { level: 2, text: 'Important messages' },
      { level: 2, text: 'Welcome to The Hill Surgery' },
      { level: 3, text: 'You can contact the surgery online to tell us about your medical problem' },
    ],
    postcodes: ['TN35 5BH', 'TN35 5ED'],
    phones: ['01424 755355'],
  });
  const result = await validatePractice({
    page,
    websiteUrl: 'https://www.thehillsurgery.nhs.uk/',
    odsClient: {
      async search({ postcode }) {
        return postcode === 'TN35 5BH' ? [{ odsCode: 'G81031', name: 'THE HILL SURGERY', postcode: 'TN35 5BH' }] : [];
      },
      async getOrganisation() { return organisation; },
    },
  });
  assert.equal(result.state, 'likely');
  assert.equal(result.practice.odsCode, 'G81031');
});

test('name searches drop greetings and address segments', () => {
  assert.equal(searchableName('Welcome To The Atherstone Surgery'), 'Atherstone Surgery');
  assert.equal(searchableName('Welcome to Oak Lane Medical Centre!'), 'Oak Lane Medical Centre');
  assert.equal(searchableName('Home Page'), '');
  assert.deepEqual(nameSearchQueries({
    title: 'Home · CHCP Practice',
    headings: [{ level: 1, text: 'Worried about your child?' }],
  }), ['CHCP Practice', 'Worried about your child?']);
});

test('a self-declaration replaces a failed match without claiming ODS verification', async () => {
  const failed = await validatePractice({
    page: homepage({ postcodes: [], phones: [] }),
    websiteUrl: 'https://not-in-ods.example.org/',
    odsClient: { async search() { return []; }, async getOrganisation() { return null; } },
  });
  assert.equal(failed.state, 'unable');
  assert.equal(failed.canSelfVerify, true);

  const declared = selfDeclaredValidation({
    declaration: { practiceName: 'Example Medical Practice', odsCode: 'a12345' },
    validation: failed,
    websiteUrl: 'https://not-in-ods.example.org/',
  });
  assert.equal(declared.state, 'self_declared');
  assert.equal(declared.selfDeclared, true);
  assert.equal(declared.automatedState, 'unable');
  assert.equal(declared.practice.name, 'Example Medical Practice');
  assert.equal(declared.practice.odsCode, 'A12345');
  assert.equal(declared.practice.status, 'Self-declared');
  assert.equal(declared.confidenceScore, 0);
  assert.equal(declared.evidence.some((item) => /recorded for administrator review/i.test(item)), true);
});
