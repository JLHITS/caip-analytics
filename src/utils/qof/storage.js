/**
 * A practice's own figures, kept in this browser only.
 *
 * Everything is saved as one record per practice, so saving one part can never
 * drop another.
 */
import { DEFAULT_PLAN } from './team.js';
import { INDICATOR_BY_CODE, QOF_YEAR } from './rules.js';

const VERSION = 1;
const PREFIX = 'caip-qof-compass:';
const LAST_KEY = `${PREFIX}last`;
const MAXIMUM_SNAPSHOTS = 36;
const keyFor = (odsCode) => `${PREFIX}${odsCode}`;

export const emptyRecord = () => ({
  version: VERSION,
  year: QOF_YEAR.id,
  listSize: null,
  registers: {},
  indicators: {},
  baselines: {},
  aspirationMonthly: null,
  upload: null,
  snapshots: [],
  prevalence: { mode: 'similar', fullPoints: false, custom: {} },
  plan: { ...DEFAULT_PLAN, rates: {}, visits: {}, patients: {}, roster: [] },
  updatedAt: null,
});

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const positive = (value) => Number.isFinite(value) && value >= 0;

/**
 * Rebuilds a record from storage, dropping anything malformed instead of failing.
 * Figures from an earlier QOF year are dropped too; the team and its costs stay.
 */
export function reviveRecord(raw) {
  const empty = emptyRecord();
  if (!isObject(raw) || raw.version !== VERSION) return empty;
  const keep = (source, test) => (isObject(source)
    ? Object.fromEntries(Object.entries(source).filter(([key, value]) => test(value, key)))
    : {});
  const revived = {
    ...empty,
    listSize: positive(raw.listSize) && raw.listSize > 0 ? raw.listSize : null,
    registers: keep(raw.registers, (item) => isObject(item) && positive(item.count)),
    indicators: keep(raw.indicators, (item, code) => INDICATOR_BY_CODE.has(code) && isObject(item) && positive(item.percentage) && item.percentage <= 100),
    baselines: keep(raw.baselines, (value) => positive(value) && value <= 100),
    aspirationMonthly: positive(raw.aspirationMonthly) ? raw.aspirationMonthly : null,
    upload: isObject(raw.upload) ? raw.upload : null,
    snapshots: Array.isArray(raw.snapshots) ? raw.snapshots.filter((item) => isObject(item) && item.at && positive(item.points)) : [],
    prevalence: {
      mode: ['similar', 'england', 'custom'].includes(raw.prevalence?.mode) ? raw.prevalence.mode : 'similar',
      fullPoints: raw.prevalence?.fullPoints === true,
      custom: keep(raw.prevalence?.custom, (value) => positive(value) && value <= 100),
    },
    plan: {
      mode: raw.plan?.mode === 'year' ? 'year' : 'gaps',
      saving: positive(raw.plan?.saving) ? Math.min(90, raw.plan.saving) : 0,
      months: positive(raw.plan?.months) ? raw.plan.months : undefined,
      rates: keep(raw.plan?.rates, positive),
      visits: keep(raw.plan?.visits, (value) => Array.isArray(value) && value.every((visit) => visit?.role && positive(visit.minutes))),
      patients: keep(raw.plan?.patients, positive),
      roster: Array.isArray(raw.plan?.roster) ? raw.plan.roster.filter((person) => person?.id && person.role && Array.isArray(person.skills) && positive(person.hoursPerWeek)) : [],
    },
    updatedAt: raw.updatedAt || null,
  };
  if (raw.year === QOF_YEAR.id) return revived;
  return { ...empty, plan: { ...revived.plan, patients: {}, months: undefined } };
}

export function loadRecord(odsCode) {
  try {
    return reviveRecord(JSON.parse(window.localStorage.getItem(keyFor(odsCode)) || 'null'));
  } catch {
    return emptyRecord();
  }
}

/** @returns false when the browser refused to save, so the page can say so. */
export function saveRecord(odsCode, record) {
  try {
    window.localStorage.setItem(keyFor(odsCode), JSON.stringify({ ...record, updatedAt: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

export function clearRecord(odsCode) {
  try {
    window.localStorage.removeItem(keyFor(odsCode));
  } catch { /* nothing was stored */ }
}

export const rememberPractice = (odsCode) => {
  try { window.localStorage.setItem(LAST_KEY, odsCode); } catch { /* a convenience only */ }
};
export const lastPractice = () => {
  try { return window.localStorage.getItem(LAST_KEY); } catch { return null; }
};

/** One snapshot a day: a second upload replaces the first. */
export function addSnapshot(snapshots, snapshot) {
  const day = snapshot.at.slice(0, 10);
  return [...snapshots.filter((item) => item.at.slice(0, 10) !== day), snapshot]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAXIMUM_SNAPSHOTS);
}

/** SystmOne's two sheets may be added one at a time. The 31 March one stays in use whichever comes last. */
export const keepsYearEnd = (record, result, at) => result.sheet === 'today'
  && record.upload?.sheet === 'yearEnd' && record.upload.at?.slice(0, 10) === at.slice(0, 10);

/** Folds an uploaded file into the record. Figures the file does not mention are kept. */
export function applyUpload(record, result, at) {
  if (keepsYearEnd(record, result, at)) return { ...record, upload: { ...record.upload, today: result.today } };
  const sameDay = record.upload?.at?.slice(0, 10) === at.slice(0, 10);
  const stamp = (items) => Object.fromEntries(
    Object.entries(items).map(([key, item]) => [key, { ...item, source: 'upload', at }]),
  );
  return {
    ...record,
    registers: { ...record.registers, ...stamp(result.registers) },
    indicators: { ...record.indicators, ...stamp(result.indicators) },
    upload: Object.keys(result.indicators).length > 0
      ? {
        at, headline: result.headline, indicators: Object.keys(result.indicators),
        sheet: result.sheet || null, today: result.today || (sameDay && record.upload.today) || null,
      }
      : record.upload,
  };
}
