import { callPrivateApi } from '../../utils/account.js';
import { useTask } from './portal/hooks.js';

const API = '/api/caip-admin';

export const loadAnalyses = () => callPrivateApi(`${API}?view=analyses`);
export const loadRuns = () => callPrivateApi(`${API}?view=runs`);

/**
 * `useTask` for a panel of saved analyses or monthly runs. `change(name, request,
 * describe)` sends the request, brings the page up to date, and shows the
 * administrator what `describe` makes of the answer.
 */
export function useChange(reload) {
  const { run, ...task } = useTask();
  const change = (name, request, describe) => run(name, async () => {
    try {
      return describe(await callPrivateApi(API, request));
    } finally {
      await reload();
    }
  });
  return { ...task, change };
}
