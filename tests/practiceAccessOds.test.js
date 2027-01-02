import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { createTestDatabase } from './helpers/testDatabase.js';
import { setSharedCache } from '../api/_lib/sharedCache.js';
import {
  OdsClient,
  normalizeOdsCode,
  normalizeOdsOrganisation,
  normalizeOdsSearchResults,
  resetOdsThrottleForTests,
} from '../api/_lib/practiceAccess/ods.js';

const organisationPayload = ({
  odsCode = 'A12345',
  name = 'Example Medical Practice',
  status = 'Active',
  country = 'ENGLAND',
  roles = [
    { id: 'RO177', Status: 'Active', primaryRole: true },
    { id: 'RO76', Status: 'Active', primaryRole: false },
  ],
  website = 'https://examplepractice.nhs.uk/',
} = {}) => ({
  Organisation: {
    Name: name,
    OrgId: { extension: odsCode },
    Status: status,
    orgRecordClass: 'RC1',
    GeoLoc: {
      Location: {
        AddrLn1: '1 Example Street',
        Town: 'Nottingham',
        PostCode: 'NG1 1AA',
        Country: country,
      },
    },
    Contacts: {
      Contact: [
        { type: 'Website', value: website },
        { type: 'Telephone', value: '0115 123 4567' },
      ],
    },
    Roles: { Role: roles },
  },
});

let db;
before(async () => { db = await createTestDatabase(); });
beforeEach(async () => {
  resetOdsThrottleForTests();
  setSharedCache(db.cache);
  db.cache.values.clear();
  await db.exec('TRUNCATE app.rate_limits');
});

const LIMITS = { maxOdsBytes: 750_000 };
const answering = (answer) => {
  const calls = [];
  return {
    calls,
    limits: LIMITS,
    async request(url, options) { calls.push({ url, options }); return answer(); },
  };
};
const found = () => ({ status: 200, ok: true, body: JSON.stringify(organisationPayload()) });
const isUnavailable = (error) => error?.code === 'ods_unavailable' && error.retryable === true && error.status === 503;

test('ODS organisation normalization identifies an active English GP practice', () => {
  const organisation = normalizeOdsOrganisation(organisationPayload());
  assert.equal(organisation.odsCode, 'A12345');
  assert.equal(organisation.name, 'Example Medical Practice');
  assert.equal(organisation.status, 'Active');
  assert.equal(organisation.isActiveGpPractice, true);
  assert.equal(organisation.isActiveBranch, false);
  assert.equal(organisation.isEngland, true);
  assert.equal(organisation.postcodeKey, 'NG11AA');
  assert.deepEqual(organisation.websites, ['https://examplepractice.nhs.uk/']);
  assert.deepEqual(organisation.telephoneKeys, ['01151234567']);
});

test('ODS role and status normalization distinguishes branch, inactive and non-GP organisations', () => {
  const branch = normalizeOdsOrganisation(organisationPayload({
    roles: [{ id: 'RO96', Status: 'Active', primaryRole: true }],
  }));
  assert.equal(branch.isActiveBranch, true);
  assert.equal(branch.isActiveGpPractice, false);

  const inactive = normalizeOdsOrganisation(organisationPayload({ status: 'Inactive' }));
  assert.equal(inactive.isActiveGpPractice, false);

  const hospital = normalizeOdsOrganisation(organisationPayload({
    roles: [{ id: 'RO197', Status: 'Active', primaryRole: true }],
  }));
  assert.equal(hospital.isActiveGpPractice, false);
  assert.equal(hospital.isActiveBranch, false);

  const outsideEngland = normalizeOdsOrganisation(organisationPayload({ country: 'WALES' }));
  assert.equal(outsideEngland.isEngland, false);
  assert.equal(normalizeOdsCode(' *** '), null);
  assert.equal(normalizeOdsCode(' a12345 '), 'A12345');
});

test('ODS search results are bounded to valid organisation codes', () => {
  assert.deepEqual(normalizeOdsSearchResults({
    Organisations: [
      { Name: 'Example Practice', OrgId: 'A12345', Status: 'Active', PostCode: 'NG1 1AA', PrimaryRoleId: 'RO177' },
      { Name: 'Missing code', OrgId: '', Status: 'Active' },
    ],
  }), [{
    name: 'Example Practice',
    odsCode: 'A12345',
    status: 'Active',
    postcode: 'NG1 1AA',
    primaryRoleId: 'RO177',
  }]);
});

test('ODS client keeps the normalized answer for a week and does not ask again', async () => {
  const lifetimes = [];
  setSharedCache({ ...db.cache, set: (key, value, { ttl }) => { lifetimes.push(ttl); return db.cache.set(key, value); } });
  const httpClient = answering(found);
  const client = new OdsClient({ httpClient, db, delay: async () => {} });

  const first = await client.getOrganisation('a12345');
  const second = await client.getOrganisation('A12345');
  assert.equal(first.isActiveGpPractice, true);
  assert.deepEqual(second, first);
  assert.equal(httpClient.calls.length, 1);
  const [{ url, options }] = httpClient.calls;
  assert.match(url, /\/organisations\/A12345\?_format=json$/);
  assert.equal(options.accept, 'application/json');
  assert.deepEqual(options.allowedRedirectOrigins, ['https://directory.spineservices.nhs.uk/ORD/2-0-0']);
  assert.deepEqual(lifetimes, [7 * 24 * 60 * 60]);
  const cachedValue = JSON.parse([...db.cache.values.values()][0]);
  assert.equal(cachedValue.Organisation, undefined);
  assert.equal(cachedValue.odsCode, 'A12345');
  assert.equal(cachedValue.isActiveGpPractice, true);
});

test('a search is kept for six hours, even one that finds nobody', async () => {
  const lifetimes = [];
  setSharedCache({ ...db.cache, set: (key, value, { ttl }) => { lifetimes.push(ttl); return db.cache.set(key, value); } });
  const httpClient = answering(() => ({ status: 200, ok: true, body: JSON.stringify({ Organisations: [] }) }));
  const client = new OdsClient({ httpClient, db, delay: async () => {} });

  assert.deepEqual(await client.search({ postcode: 'NG1 1AA' }), []);
  assert.deepEqual(await client.search({ postcode: 'NG1 1AA' }), []);
  assert.deepEqual(await client.search({ name: 'abc' }), [], 'too short to search for');
  assert.equal(httpClient.calls.length, 1);
  assert.deepEqual(lifetimes, [6 * 60 * 60]);
});

test('ODS service failures and unreadable payloads become retryable availability errors', async () => {
  const unavailable = new OdsClient({
    db, delay: async () => {}, httpClient: answering(() => { throw new Error('connection reset'); }),
  });
  await assert.rejects(unavailable.getOrganisation('A12345'), isUnavailable);

  const unreadable = new OdsClient({
    db, delay: async () => {}, httpClient: answering(() => ({ status: 200, ok: true, body: '<html>not json</html>' })),
  });
  await assert.rejects(unreadable.getOrganisation('A12345'), isUnavailable);
  assert.equal(db.cache.values.size, 0);
});

test('ODS client treats a mocked 404 as no organisation and never calls for an invalid code', async () => {
  const httpClient = answering(() => ({ status: 404, ok: false, body: '' }));
  const client = new OdsClient({ db, delay: async () => {}, httpClient });
  assert.equal(await client.getOrganisation('A12345'), null);
  assert.equal(await client.getOrganisation('not valid!'), null);
  assert.equal(httpClient.calls.length, 1);
});

test('ODS requests wait for their turn when other inspections are asking too', async () => {
  const fill = () => db.query(`
    INSERT INTO app.rate_limits (key, count, resets_at) VALUES ('inspect:directory:all', 4, now() + interval '1 minute')
    ON CONFLICT (key) DO UPDATE SET count = 4`);
  await fill();
  const waits = [];
  const httpClient = answering(found);
  const client = new OdsClient({
    httpClient,
    db,
    now: () => 1_000,
    delay: async (milliseconds) => {
      waits.push(milliseconds);
      if (waits.length === 2) await db.query('TRUNCATE app.rate_limits');
    },
  });
  assert.equal((await client.getOrganisation('A12345')).odsCode, 'A12345');
  assert.equal(httpClient.calls.length, 1);
  assert.equal(waits.length, 2);
  assert.ok(waits.every((milliseconds) => milliseconds >= 1_000), 'it waits for as long as it was told to');

  await fill();
  const crowded = new OdsClient({ httpClient, db, delay: async () => {} });
  await assert.rejects(crowded.getOrganisation('B12345'), isUnavailable);
  assert.equal(httpClient.calls.length, 1, 'the directory is never asked out of turn');
});

test('the directory is not asked if its limit cannot be checked, but what is already known is used', async () => {
  const httpClient = answering(found);
  const broken = { query: async () => { throw new Error('fetch failed'); } };
  await new OdsClient({ httpClient, db, delay: async () => {} }).getOrganisation('A12345');

  const client = new OdsClient({ httpClient, db: broken, delay: async () => {} });
  assert.equal((await client.getOrganisation('A12345')).odsCode, 'A12345');
  await assert.rejects(client.getOrganisation('B12345'), isUnavailable);
  assert.equal(httpClient.calls.length, 1);
});

test('a visitor who leaves stops the wait for the directory', async () => {
  const controller = new AbortController();
  const left = new DOMException('The client disconnected.', 'AbortError');
  const client = new OdsClient({
    db: { query: () => new Promise(() => {}) }, delay: async () => {}, httpClient: answering(found),
  });
  const asked = client.getOrganisation('A12345', { signal: controller.signal });
  controller.abort(left);
  await assert.rejects(asked, (error) => error === left);
});
