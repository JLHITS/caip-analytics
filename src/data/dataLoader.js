/**
 * Loader for the optional workforce data dictionary.
 *
 * National appointment, telephony, online-consultation, and workforce records
 * are served exclusively through the versioned v2 repositories. Keeping their
 * retired monolith loaders here would leave callable APIs that point at files
 * which no longer exist and could accidentally restore the mobile memory issue.
 */

import { AsyncRequestCache, createAbortError } from './cachePrimitives.js';

const WORKFORCE_DEFINITIONS_URL = '/data/workforce-definitions.json';
const LFS_PREFIX = 'version https://git-lfs.github.com/spec/v1';

let workforceDefinitions = null;

const definitionRequests = new AsyncRequestCache({
  shouldCache: (value) => Boolean(value),
});

const throwIfAborted = (signal) => {
  if (signal?.aborted) throw createAbortError(signal.reason);
};

const isUnavailableBody = (text) => {
  const trimmed = text.trim().toLowerCase();
  return trimmed.startsWith(LFS_PREFIX)
    || trimmed.startsWith('<!doctype')
    || trimmed.startsWith('<html');
};

const fetchDefinitions = async ({ signal } = {}) => {
  throwIfAborted(signal);
  const response = await fetch(
    WORKFORCE_DEFINITIONS_URL,
    signal ? { signal } : undefined,
  );
  if (!response.ok) return null;

  const text = await response.text();
  throwIfAborted(signal);
  if (isUnavailableBody(text)) return null;

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export async function loadWorkforceDefinitions({ signal } = {}) {
  throwIfAborted(signal);
  if (workforceDefinitions) return workforceDefinitions;

  const result = await definitionRequests.get(
    WORKFORCE_DEFINITIONS_URL,
    ({ signal: requestSignal }) => fetchDefinitions({ signal: requestSignal }),
    { signal },
  );
  throwIfAborted(signal);
  if (result) workforceDefinitions = result;
  return result;
}

export function clearDataCache() {
  definitionRequests.clear({ abortInFlight: true });
  workforceDefinitions = null;
}

export default {
  loadWorkforceDefinitions,
  clearDataCache,
};
