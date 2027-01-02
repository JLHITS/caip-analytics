import { useCallback, useEffect, useState } from 'react';
import { callPrivateApi } from '../../../utils/account';
import { useLoad } from '../portal/hooks';

/** Where to ask for a selection: see api/admin/usage.js. */
function addressOf({ range, ...selection }) {
  const period = range && { ...(range.allTime ? {} : { from: range.start }), to: range.end };
  return `/api/admin/usage?${new URLSearchParams({ ...selection, ...period })}`;
}

/**
 * The figures for a selection: what to `show`, with its `range`, and its
 * `dimension` and filters where they apply. Pass one that does not change on
 * every render.
 *
 * While new figures load, or if a refresh fails, `figures` are the last ones that
 * arrived. They hold the `selection` they are for.
 */
export function useFigures(selection) {
  const load = useCallback(
    async () => ({ ...await callPrivateApi(addressOf(selection)), selection }),
    [selection],
  );
  const { data, loading, error, reload } = useLoad(load);
  // If these could not be loaded, the last ones must not pass for them.
  const misleading = error && data && addressOf(data.selection) !== addressOf(selection);
  return { figures: misleading ? null : data, loading, error, reload };
}

/** What is being typed, once the typing pauses. A field that is emptied counts at once. */
export function useSettled(value) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), value ? 300 : 0);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
