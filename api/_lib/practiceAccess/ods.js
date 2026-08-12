/* global process */
import { createHash } from 'node:crypto';
import { ODS_BASE_URL } from './constants.js';
import { OdsUnavailableError } from './errors.js';

const DETAIL_TTL_MS = 7 * 24 * 60 * 60_000;
const SEARCH_TTL_MS = 6 * 60 * 60_000;
const MIN_REQUEST_GAP_MS = 250;
const ODS_CODE_PATTERN = /^[A-Z0-9]{3,10}$/;
let nextOdsRequestAt = 0;

const arrayify = (value) => {
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
};

const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const upper = (value) => text(value).toUpperCase();
const digits = (value) => text(value).replace(/\D/g, '');
const postcodeKey = (value) => upper(value).replace(/\s/g, '');

export function normalizeOdsCode(value) {
  const code = upper(value);
  return ODS_CODE_PATTERN.test(code) ? code : null;
}

export function isActiveGpPractice(organisation) {
  const roles = arrayify(organisation?.roles);
  const active = roles.filter((role) => upper(role.status) === 'ACTIVE');
  const hasPrimaryPractice = active.some((role) => role.id === 'RO177' && role.primaryRole === true);
  const hasGeneralMedical = active.some((role) => role.id === 'RO76');
  return hasPrimaryPractice && hasGeneralMedical;
}

export function isActiveGpBranch(organisation) {
  return arrayify(organisation?.roles).some((role) => (
    role.id === 'RO96' && role.primaryRole === true && upper(role.status) === 'ACTIVE'
  ));
}

export function normalizeOdsOrganisation(payload) {
  const source = payload?.Organisation || payload || {};
  const location = source?.GeoLoc?.Location || {};
  const contacts = arrayify(source?.Contacts?.Contact).map((contact) => ({
    type: text(contact?.type, 40).toLowerCase(),
    value: text(contact?.value, 1_000),
  })).filter((contact) => contact.type && contact.value);
  const roles = arrayify(source?.Roles?.Role).map((role) => ({
    id: upper(role?.id),
    status: text(role?.Status, 40),
    primaryRole: role?.primaryRole === true || String(role?.primaryRole).toLowerCase() === 'true',
  })).filter((role) => role.id);

  const organisation = {
    name: text(source?.Name, 300),
    odsCode: normalizeOdsCode(source?.OrgId?.extension || source?.OrgId),
    status: text(source?.Status, 40),
    recordClass: text(source?.orgRecordClass || source?.OrgRecordClass, 40),
    address: {
      lines: [location?.AddrLn1, location?.AddrLn2, location?.AddrLn3]
        .map((line) => text(line, 200)).filter(Boolean),
      town: text(location?.Town, 120),
      postcode: text(location?.PostCode || source?.PostCode, 20),
      country: upper(location?.Country),
    },
    contacts,
    websites: contacts.filter((contact) => ['website', 'web', 'url', 'http', 'https', 'internet'].includes(contact.type))
      .map((contact) => contact.value),
    telephones: contacts.filter((contact) => ['tel', 'telephone', 'phone'].includes(contact.type))
      .map((contact) => contact.value),
    roles,
    relationships: arrayify(source?.Rels?.Rel).map((relationship) => ({
      id: upper(relationship?.id),
      status: text(relationship?.Status, 40),
      targetOdsCode: normalizeOdsCode(relationship?.Target?.OrgId?.extension),
      targetRoleId: upper(relationship?.Target?.PrimaryRoleId?.id),
    })),
  };

  organisation.isActiveGpPractice = upper(organisation.status) === 'ACTIVE'
    && isActiveGpPractice(organisation);
  organisation.isActiveBranch = upper(organisation.status) === 'ACTIVE'
    && isActiveGpBranch(organisation);
  organisation.isEngland = organisation.address.country === 'ENGLAND';
  organisation.postcodeKey = postcodeKey(organisation.address.postcode);
  organisation.telephoneKeys = organisation.telephones.map(digits).filter((value) => value.length >= 6);
  return organisation;
}

export function normalizeOdsSearchResults(payload) {
  return arrayify(payload?.Organisations).map((entry) => ({
    name: text(entry?.Name, 300),
    odsCode: normalizeOdsCode(entry?.OrgId),
    status: text(entry?.Status, 40),
    postcode: text(entry?.PostCode, 20),
    primaryRoleId: upper(entry?.PrimaryRoleId),
  })).filter((entry) => entry.odsCode);
}

// Cache only the normalized, bounded structures used by the matcher. The
// versioned prefix prevents older raw ORD payloads from being read after a
// deployment of this representation.
const cacheKey = (value) => `ods-normalized-v1-${createHash('sha256').update(value).digest('hex')}`;

const awaitWithSignal = (operation, signal) => {
  if (!signal) return operation;
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => {
      signal.removeEventListener('abort', onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
};

const abortableDelay = (milliseconds, signal) => new Promise((resolve, reject) => {
  if (milliseconds <= 0) {
    resolve();
    return;
  }
  const finish = () => {
    signal?.removeEventListener('abort', onAbort);
    resolve();
  };
  const timer = setTimeout(finish, milliseconds);
  const onAbort = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    reject(signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
  };
  signal?.addEventListener('abort', onAbort, { once: true });
});

export class OdsClient {
  constructor({ httpClient, store, now = () => Date.now(), delay = abortableDelay } = {}) {
    if (!httpClient) throw new TypeError('OdsClient requires a safe HTTP client.');
    this.httpClient = httpClient;
    this.store = store;
    this.now = now;
    this.delay = delay;
  }

  async getOrganisation(rawCode, { signal } = {}) {
    const code = normalizeOdsCode(rawCode);
    if (!code) return null;
    const path = `/organisations/${encodeURIComponent(code)}?_format=json`;
    return this.#getJson(path, DETAIL_TTL_MS, signal, normalizeOdsOrganisation);
  }

  async search({ postcode, name, limit = 12, signal } = {}) {
    const params = new URLSearchParams({
      Status: 'Active',
      Roles: 'RO177,RO76,RO96',
      Limit: String(Math.max(1, Math.min(20, Number(limit) || 12))),
      _format: 'json',
    });
    if (postcodeKey(postcode).length >= 5) params.set('PostCode', text(postcode, 20));
    else if (text(name).length >= 4) params.set('Name', text(name, 120));
    else return [];
    return this.#getJson(`/organisations?${params}`, SEARCH_TTL_MS, signal, normalizeOdsSearchResults);
  }

  async #getJson(path, ttlMs, signal, normalize) {
    const key = cacheKey(path);
    try {
      const cached = await awaitWithSignal(this.store?.getOdsCache?.(key), signal);
      if (cached !== null && cached !== undefined) return cached;
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      if (process.env.NODE_ENV === 'production') throw new OdsUnavailableError(error.message);
    }

    const observedNow = this.now();
    const reservedAt = Math.max(observedNow, nextOdsRequestAt);
    nextOdsRequestAt = reservedAt + MIN_REQUEST_GAP_MS;
    const waitMs = Math.max(0, reservedAt - observedNow);
    if (waitMs) await this.delay(waitMs, signal);

    if (this.store?.durable) {
      try {
        const shortRate = await awaitWithSignal(
          this.store.consumeRateLimit({ key: 'ods-api-short', limit: 4, windowMs: 1_000 }),
          signal,
        );
        if (!shortRate.allowed) throw new OdsUnavailableError('ODS short-window request throttle reached.');
        const minuteRate = await awaitWithSignal(
          this.store.consumeRateLimit({ key: 'ods-api-minute', limit: 240, windowMs: 60_000 }),
          signal,
        );
        if (!minuteRate.allowed) throw new OdsUnavailableError('ODS request throttle reached.');
      } catch (error) {
        if (signal?.aborted) throw signal.reason || error;
        if (error instanceof OdsUnavailableError) throw error;
        throw new OdsUnavailableError(error.message);
      }
    }

    let response;
    try {
      response = await this.httpClient.request(`${ODS_BASE_URL}${path}`, {
        method: 'GET',
        maxBytes: this.httpClient.limits.maxOdsBytes,
        accept: 'application/json',
        allowedRedirectOrigins: [ODS_BASE_URL],
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') throw error;
      throw new OdsUnavailableError(error.message);
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new OdsUnavailableError(`ODS returned HTTP ${response.status}.`);

    let value;
    try {
      value = normalize(JSON.parse(response.body));
    } catch {
      throw new OdsUnavailableError('ODS returned an unreadable response.');
    }
    try {
      await awaitWithSignal(this.store?.setOdsCache?.(key, value, ttlMs), signal);
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      if (process.env.NODE_ENV === 'production') throw new OdsUnavailableError(error.message);
    }
    return value;
  }
}

export function resetOdsThrottleForTests() {
  nextOdsRequestAt = 0;
}
