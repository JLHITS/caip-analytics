import { callApi } from './api.js';

let request = null;

/**
 * What every page starts with: `{ signInRequired, news, totals }`, where totals
 * is `{ totalChecks, totalAnalyses }`. Asked for once, however many parts of the
 * page want it.
 */
export function getSite() {
  request ||= callApi('/api/site').catch((error) => {
    request = null;
    throw error;
  });
  return request;
}

/** Ask again next time, after an administrator changes something. */
export const forgetSite = () => { request = null; };
