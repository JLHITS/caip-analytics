import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';

// Use the original v1.4 compiler in the same protected Node function as the
// admin check. No client-side interpreter, subprocess, CDN or second endpoint.
let ready;
async function initialise() {
  const { loadPyodide } = await import('pyodide');
  const indexURL = dirname(createRequire(import.meta.url).resolve('pyodide'));
  const python = await loadPyodide({ indexURL, stdout: () => {}, stderr: () => {} });
  for (const file of ['scripts/s1build.py', 'scripts/rptfile.py', 'scripts/s1check.py',
    'references/registers.json', 'references/clusters.tsv']) {
    const path = '/builder/' + file;
    python.FS.mkdirTree(dirname(path));
    python.FS.writeFile(path, await readFile(new URL('./builder/' + file, import.meta.url)));
  }
  return python.runPython(await readFile(new URL('./bridge.py', import.meta.url), 'utf8'));
}

export async function buildHandover(plan, address = '') {
  ready ??= initialise().catch(error => { ready = undefined; throw error; });
  const generate = await ready;
  // A synchronous call with a fresh temporary directory. No conversation state is shared.
  return JSON.parse(generate(JSON.stringify(plan), plan.unit === 'practice' ? address : ''));
}
