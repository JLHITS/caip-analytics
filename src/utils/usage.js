// Counts how CAIP is used. Nothing waits for these, and a failure only means that
// something goes uncounted.

/** Send a count to the server. It carries on if the page is closed meanwhile. */
export async function count(path, details) {
  try {
    await fetch(path, {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details),
    });
  } catch {
    // Offline, perhaps.
  }
}

/** A practice was looked up in the national dashboards. */
export const recordLookUp = ({ odsCode, practiceName, pcnName, icbName }) => (
  count('/api/usage', { event: 'look-up', odsCode, practiceName, pcnName, icbName })
);

/** Something was done in a local tool. */
export const recordToolUse = ({ tool, action, surface, source, system }) => (
  count('/api/usage', { event: 'tool', tool, action, surface, source, system })
);
