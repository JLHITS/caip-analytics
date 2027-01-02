import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Load something when the section opens. `reload()` asks again and keeps what is
 * on screen meanwhile. Pass a `load` that does not change on every render.
 */
export function useLoad(load) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setState((before) => ({ ...before, loading: true, error: '' }));
    try {
      const data = await load();
      if (request === latest.current) setState({ data, error: '', loading: false });
    } catch (error) {
      if (request === latest.current) setState((before) => ({ ...before, error: error.message, loading: false }));
    }
  }, [load]);

  useEffect(() => {
    reload();
    return () => { latest.current += 1; };
  }, [reload]);

  return { ...state, reload };
}

/**
 * Run one change at a time and remember how it went:
 *
 *   const task = useTask();
 *   task.run('delete-4', async () => { await …; return 'Deleted.'; });
 *
 * `busy` is the name of the change under way, and `message` what to tell the
 * administrator: `{ tone, text }`. Work that only partly succeeded can return
 * that itself, with the tone `warning`.
 */
export function useTask() {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const run = useCallback(async (name, work) => {
    setBusy(name);
    setMessage(null);
    try {
      const done = await work();
      if (done) setMessage(typeof done === 'string' ? { tone: 'success', text: done } : done);
      return true;
    } catch (error) {
      setMessage({ tone: 'error', text: error.message });
      return false;
    } finally {
      setBusy('');
    }
  }, []);

  return { busy, message, run, clear: useCallback(() => setMessage(null), []) };
}
