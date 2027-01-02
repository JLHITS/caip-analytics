// What CAIP has used of its Neon plan this month, from Neon's own API. Only Neon
// knows the compute hours and the network transfer, and it needs a key to ask:
// NEON_API_KEY, which should be limited to CAIP's project (see docs/DATABASE.md).

import process from 'node:process';

const PROJECTS = 'https://console.neon.tech/api/v2/projects';

export class NeonKeyError extends Error {
  constructor() {
    super('Neon did not accept the API key.');
    this.name = 'NeonKeyError';
  }
}

/** Null when there is no key. */
export async function readNeonUsage({ env = process.env, fetchImpl = fetch } = {}) {
  const { NEON_API_KEY: key, NEON_PROJECT_ID: id } = env;
  if (!key || !id) return null;
  const response = await fetchImpl(`${PROJECTS}/${encodeURIComponent(id)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15_000),
  });
  if ([401, 403, 404].includes(response.status)) throw new NeonKeyError();
  if (!response.ok) throw new Error(`Neon answered with an error (${response.status}).`);
  const { project } = await response.json();
  return {
    // “free_v3” is the third edition of the Free plan.
    plan: project.owner?.subscription_type?.split('_')[0] || null,
    storageLimit: project.branch_logical_size_limit_bytes || null,
    computeSeconds: project.compute_time_seconds,
    transferBytes: project.data_transfer_bytes,
    from: Date.parse(project.consumption_period_start),
    until: Date.parse(project.consumption_period_end),
  };
}
