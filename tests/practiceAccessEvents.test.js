import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMemoryPracticeAccessAnalytics,
  createPracticeAccessEventsHandler,
  normalizeEventPayload,
  normalizeFeedbackPayload,
} from '../api/practice-access-events.js';
import {
  MemoryInspectionStore,
  clearMemoryInspectionStore,
} from '../api/_lib/practiceAccess/store.js';

function responseRecorder() {
  let statusCode = 200;
  let body;
  const headers = {};
  return {
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
    setHeader(name, value) { headers[String(name).toLowerCase()] = String(value); },
    result() { return { status: statusCode, body, headers }; },
  };
}

const request = (body, overrides = {}) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    host: 'caip.app',
    origin: 'https://caip.app',
    'sec-fetch-site': 'same-origin',
    ...overrides.headers,
  },
  body,
  ...Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== 'headers')),
});

const identity = {
  visitorId: 'visitor_abcdefgh',
  sessionId: 'session_abcdefgh',
};

async function invoke(handler, req) {
  const res = responseRecorder();
  await handler(req, res);
  return res.result();
}

function fakeFirestore() {
  const collections = new Map();
  const values = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const snapshot = (value) => ({ exists: value !== undefined, data: () => value });
  const ref = (name, id) => ({
    name,
    id,
    async create(data) {
      const map = values(name);
      if (map.has(id)) throw Object.assign(new Error('already exists'), { code: 6 });
      map.set(id, { ...data });
    },
    async set(data, options = {}) {
      const map = values(name);
      map.set(id, options.merge ? { ...(map.get(id) || {}), ...data } : { ...data });
    },
  });
  return {
    collections,
    collection(name) {
      return {
        doc(id) { return ref(name, id); },
        orderBy() {
          return {
            limit(limit) {
              return {
                async get() {
                  const docs = [...values(name).entries()]
                    .sort(([, left], [, right]) => (right.createdAt || 0) - (left.createdAt || 0))
                    .slice(0, limit)
                    .map(([id, data]) => ({ id, data: () => data }));
                  return { docs };
                },
              };
            },
          };
        },
      };
    },
    async runTransaction(callback) {
      return callback({
        async get(documentRef) { return snapshot(values(documentRef.name).get(documentRef.id)); },
        set(documentRef, data, options = {}) {
          const map = values(documentRef.name);
          map.set(documentRef.id, options.merge ? { ...(map.get(documentRef.id) || {}), ...data } : { ...data });
        },
      });
    },
  };
}

beforeEach(() => clearMemoryPracticeAccessAnalytics());
afterEach(() => clearMemoryPracticeAccessAnalytics());

test('normalizers accept only allow-listed privacy-safe analytics fields', () => {
  const event = normalizeEventPayload({
    type: 'event',
    eventId: 'event_abcdefgh',
    eventType: 'inspection_completed',
    ...identity,
    inspectionId: 'inspection_abcdefgh',
    odsCode: ' c12345 ',
    practiceName: ' Orchard Surgery\n ',
    domain: 'https://www.orchardsurgery.nhs.uk/private?patient=1',
    overallScore: 109,
    scrollDepth: 88.8,
    arbitrarySecret: 'must not survive',
    fullUrl: 'https://example.test/?token=secret',
  });

  assert.equal(event.odsCode, 'C12345');
  assert.equal(event.practiceName, 'Orchard Surgery');
  assert.equal(event.domain, 'www.orchardsurgery.nhs.uk');
  assert.equal(event.overallScore, 100);
  assert.equal(event.scrollDepth, 89);
  assert.equal('arbitrarySecret' in event, false);
  assert.equal('fullUrl' in event, false);

  assert.throws(() => normalizeEventPayload({ ...identity, eventType: 'made_up' }), /not supported/);
  assert.throws(() => normalizeFeedbackPayload({ ...identity, feedbackId: 'feedback_abcdefgh', usefulness: 'maybe' }), /useful or not_useful/);
});

test('event writes are idempotent and admin reads return anonymous records', async () => {
  const handler = createPracticeAccessEventsHandler({
    getDb: () => null,
    isProduction: () => false,
    requireAdminFn: async () => ({ uid: 'admin' }),
  });
  const payload = {
    type: 'event', eventId: 'event_abcdefgh', eventType: 'report_viewed', ...identity,
    inspectionId: 'inspection_abcdefgh', domain: 'www.orchardsurgery.nhs.uk',
  };

  assert.equal((await invoke(handler, request(payload))).status, 201);
  const retry = await invoke(handler, request(payload));
  assert.equal(retry.status, 200);
  assert.equal(retry.body.duplicate, true);

  const list = await invoke(handler, { method: 'GET', headers: {} });
  assert.equal(list.status, 200);
  assert.equal(list.body.events.length, 1);
  assert.equal(list.body.events[0].visitorId, identity.visitorId);
  assert.equal(list.body.events[0].domain, 'www.orchardsurgery.nhs.uk');
  assert.equal(list.body.volatile, true);
  assert.equal('ip' in list.body.events[0], false);
  assert.equal('userAgent' in list.body.events[0], false);
});

test('feedback rating is stored first and email is sent once only when text is added', async () => {
  const emails = [];
  const handler = createPracticeAccessEventsHandler({
    getDb: () => null,
    isProduction: () => false,
    requireAdminFn: async () => ({ uid: 'admin' }),
    sendEmailFn: async (message) => { emails.push(message); return { id: 'mail-1' }; },
  });
  const base = {
    type: 'feedback', feedbackId: 'feedback_abcdefgh', usefulness: 'useful', ...identity,
    inspectionId: 'inspection_abcdefgh', practiceName: 'Orchard Surgery', odsCode: 'C12345',
    domain: 'www.orchardsurgery.nhs.uk',
  };

  const rating = await invoke(handler, request(base));
  assert.equal(rating.status, 201);
  assert.equal(rating.body.emailSent, false);
  assert.equal(emails.length, 0);

  const text = await invoke(handler, request({ ...base, feedback: 'Clear and practical.' }));
  assert.equal(text.status, 200);
  assert.equal(text.body.emailSent, true);
  assert.equal(emails.length, 1);
  assert.match(emails[0].text, /Clear and practical/);
  assert.equal(emails[0].to.email, 'jason.gomez@nhs.net');

  const retry = await invoke(handler, request({ ...base, feedback: 'Clear and practical.' }));
  assert.equal(retry.body.emailSent, false);
  assert.equal(emails.length, 1);

  const list = await invoke(handler, { method: 'GET', headers: {} });
  assert.equal(list.body.feedback.length, 1);
  assert.equal(list.body.feedback[0].feedback, 'Clear and practical.');
  assert.equal(list.body.feedback[0].emailStatus, 'sent');
  assert.equal(list.body.events.filter((event) => event.eventType === 'feedback_submitted').length, 1);
});

test('durable Firestore path transactionally claims one textual-feedback email', async () => {
  const db = fakeFirestore();
  const emails = [];
  let tick = 1_800_000_000_000;
  const handler = createPracticeAccessEventsHandler({
    getDb: () => db,
    isProduction: () => true,
    requireAdminFn: async () => ({ uid: 'admin' }),
    sendEmailFn: async (message) => { emails.push(message); return { id: 'mail-durable' }; },
    serverTimestamp: () => new Date(tick += 1_000),
    timestampFromMillis: (value) => new Date(value),
    now: () => tick,
    rateLimitSalt: 'test-practice-access-rate-salt',
  });
  const base = {
    type: 'feedback', feedbackId: 'feedback_durable1', usefulness: 'useful', ...identity,
    inspectionId: 'inspection_durable1',
  };

  assert.equal((await invoke(handler, request(base))).body.emailSent, false);
  assert.equal((await invoke(handler, request({ ...base, feedback: 'Helpful priorities.' }))).body.emailSent, true);
  assert.equal((await invoke(handler, request({ ...base, feedback: 'Helpful priorities.' }))).body.emailSent, false);
  assert.equal(emails.length, 1);

  const stored = db.collections.get('practiceAccessFeedback').get(base.feedbackId);
  assert.equal(stored.emailStatus, 'sent');
  assert.equal(stored.feedback, 'Helpful priorities.');
  assert.ok(stored.expiresAt instanceof Date);
  assert.equal(db.collections.get('practiceAccessEvents').size, 1);
});

test('a failed textual-feedback email can be retried without duplicate concurrent claims', async () => {
  let attempts = 0;
  const handler = createPracticeAccessEventsHandler({
    getDb: () => null,
    isProduction: () => false,
    requireAdminFn: async () => ({ uid: 'admin' }),
    sendEmailFn: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary Brevo failure');
      return { id: 'mail-2' };
    },
  });
  const body = {
    type: 'feedback', feedbackId: 'feedback_retry01', usefulness: 'not_useful', feedback: 'Needs more explanation.',
    ...identity,
  };

  const first = await invoke(handler, request(body));
  assert.equal(first.status, 503);
  assert.equal(first.body.stored, true);
  assert.equal(first.body.retryable, true);
  assert.match(first.body.error, /saved.*email notification.*retry/i);

  const second = await invoke(handler, request(body));
  assert.equal(second.status, 200);
  assert.equal(second.body.emailSent, true);
  assert.equal(attempts, 2);

  const third = await invoke(handler, request(body));
  assert.equal(third.body.emailSent, false);
  assert.equal(attempts, 2);
});

test('public writes enforce JSON, same-origin requests and durable production storage', async () => {
  const preview = createPracticeAccessEventsHandler({ getDb: () => null, isProduction: () => false });
  const payload = { type: 'event', eventType: 'tool_opened', ...identity };

  const wrongContentType = await invoke(preview, request(payload, { headers: { 'content-type': 'text/plain' } }));
  assert.equal(wrongContentType.status, 415);

  const crossOrigin = await invoke(preview, request(payload, { headers: { origin: 'https://evil.example' } }));
  assert.equal(crossOrigin.status, 403);

  const production = createPracticeAccessEventsHandler({ getDb: () => null, isProduction: () => true });
  const unavailable = await invoke(production, request(payload));
  assert.equal(unavailable.status, 500);
  assert.match(unavailable.body.error, /could not be recorded/i);
});

test('written feedback email attempts use a durable network rate limit', async () => {
  const db = fakeFirestore();
  const base = {
    type: 'feedback', usefulness: 'useful', feedback: 'A short comment.', ...identity,
  };
  const makeHandler = () => createPracticeAccessEventsHandler({
    getDb: () => db,
    isProduction: () => true,
    sendEmailFn: async () => ({ id: 'mail' }),
    serverTimestamp: () => new Date('2026-08-12T12:00:00.000Z'),
    timestampFromMillis: (value) => new Date(value),
    now: () => Date.parse('2026-08-12T12:00:00.000Z'),
    rateLimitSalt: 'test-practice-access-rate-salt',
    textFeedbackRateLimit: 2,
  });

  for (const suffix of ['limit01', 'limit02']) {
    clearMemoryPracticeAccessAnalytics();
    const result = await invoke(makeHandler(), request({ ...base, feedbackId: `feedback_${suffix}` }));
    assert.equal(result.status, 201);
  }

  clearMemoryPracticeAccessAnalytics();
  const blocked = await invoke(makeHandler(), request({ ...base, feedbackId: 'feedback_limit03' }));
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /too many written feedback/i);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
});

test('self-verification records reach the admin view but never an unauthenticated caller', async () => {
  clearMemoryInspectionStore();
  const store = new MemoryInspectionStore();
  await store.saveSelfVerification('sv-admin-1', {
    domain: 'www.orchardsurgery.nhs.uk',
    declaredPracticeName: 'Orchard Surgery',
    declaredOdsCode: 'C82040',
    automatedState: 'unable',
    automatedReason: 'There was not enough public evidence.',
    ipAddress: '198.51.100.25',
    userAgent: 'Synthetic browser',
    outcome: 'complete',
    overallScore: 61,
  });

  const refused = await invoke(createPracticeAccessEventsHandler({
    getDb: () => null,
    isProduction: () => false,
    requireAdminFn: async (req, res) => { res.status(401).json({ error: 'Unauthorised.' }); return null; },
  }), { method: 'GET', headers: {} });
  assert.equal(refused.status, 401);
  assert.equal(refused.body.selfVerifications, undefined);

  const list = await invoke(createPracticeAccessEventsHandler({
    getDb: () => null,
    isProduction: () => false,
    requireAdminFn: async () => ({ uid: 'admin' }),
  }), { method: 'GET', headers: {} });
  assert.equal(list.status, 200);
  assert.equal(list.body.selfVerifications.length, 1);
  const [record] = list.body.selfVerifications;
  assert.equal(record.declaredPracticeName, 'Orchard Surgery');
  assert.equal(record.ipAddress, '198.51.100.25');
  assert.equal(record.automatedReason, 'There was not enough public evidence.');
  assert.equal(record.outcome, 'complete');
  assert.equal(typeof record.createdAt, 'string');
  clearMemoryInspectionStore();
});
