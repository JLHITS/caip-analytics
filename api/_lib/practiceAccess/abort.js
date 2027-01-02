/** What `operation` gives, or a rejection as soon as the visitor leaves or time runs out. */
export function awaitWithSignal(operation, signal) {
  if (!signal) return operation;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    Promise.resolve(operation).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}
