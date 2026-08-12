import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_AUDIT_DOM_ELEMENTS,
  MAX_AUDIT_HTML_BYTES,
  runAccessibilityAudit,
  sanitizeHtmlForAudit,
} from '../api/_lib/practiceAccess/accessibility.js';

const injectedAxeSource = `window.axe = {
  run: async () => ({
    violations: [{
      id: 'injected-rule',
      impact: 'serious',
      help: 'Injected axe source ran',
      nodes: [{}, {}],
      tags: ['test']
    }],
    incomplete: [],
    passes: [{}]
  })
};`;

test('accessibility sanitisation removes active and style elements before audit', () => {
  const sanitized = sanitizeHtmlForAudit(`<!doctype html><html><head>
    <style>body { display: none }</style>
    <link rel="stylesheet" href="https://assets.example/style.css">
    <meta http-equiv="refresh" content="0;url=https://example.com">
  </head><body onload="steal()"><script>steal()</script><p>Visible</p></body></html>`);

  assert.doesNotMatch(sanitized, /<style|rel="stylesheet"|http-equiv="refresh"|<script|onload=/i);
  assert.match(sanitized, />Visible</);
});

test('a cold accessibility worker receives its full active runtime budget after startup', {
  timeout: 15_000,
}, async () => {
  const result = await runAccessibilityAudit(
    '<!doctype html><html lang="en"><body><main><h1>Cold start</h1></main></body></html>',
    'https://examplepractice.nhs.uk/',
    // This active budget is much shorter than the observed cold module-load
    // time, so success proves startup did not consume it.
    { axeSource: injectedAxeSource, timeoutMs: 1_000 },
  );

  assert.equal(result.state, 'tested');
  assert.deepEqual(result.violations.map((violation) => violation.id), ['injected-rule']);
});

test('oversized accessibility HTML returns unable without starting an audit', async () => {
  const result = await runAccessibilityAudit(
    `<p>${'x'.repeat(MAX_AUDIT_HTML_BYTES)}</p>`,
    'https://examplepractice.nhs.uk/',
    { axeSource: injectedAxeSource },
  );

  assert.equal(result.state, 'unable');
  assert.equal(result.code, 'accessibility_html_limit');
  assert.match(result.reason, /HTML limit/i);
});

test('oversized accessibility DOM returns unable before axe runs', async () => {
  const elements = '<span>item</span>'.repeat(MAX_AUDIT_DOM_ELEMENTS + 1);
  const result = await runAccessibilityAudit(
    `<!doctype html><html><body>${elements}</body></html>`,
    'https://examplepractice.nhs.uk/',
    { axeSource: injectedAxeSource },
  );

  assert.equal(result.state, 'unable');
  assert.equal(result.code, 'accessibility_dom_limit');
  assert.match(result.reason, /DOM limit/i);
});

test('accessibility worker enforces a hard timeout and returns unable', async () => {
  // Warm the reusable worker so this assertion measures the per-page runtime
  // limit rather than operating-system thread/module startup time.
  await runAccessibilityAudit(
    '<!doctype html><html><body><p>Warm up</p></body></html>',
    'https://examplepractice.nhs.uk/',
    { axeSource: injectedAxeSource },
  );
  const startedAt = Date.now();
  const result = await runAccessibilityAudit(
    '<!doctype html><html><body><p>Waiting</p></body></html>',
    'https://examplepractice.nhs.uk/', {
      axeSource: 'window.axe = { run: () => new Promise(() => {}) };',
      timeoutMs: 75,
    },
  );

  assert.equal(result.state, 'unable');
  assert.equal(result.code, 'accessibility_timeout');
  assert.match(result.reason, /time limit/i);
  assert.equal(Date.now() - startedAt < 1_000, true);
});

test('accessibility worker preserves injected axe source testability', async () => {
  const result = await runAccessibilityAudit(
    '<!doctype html><html lang="en"><body><main><h1>Practice</h1></main></body></html>',
    'https://examplepractice.nhs.uk/',
    { axeSource: injectedAxeSource },
  );

  assert.equal(result.state, 'tested');
  assert.deepEqual(result.violations.map((violation) => violation.id), ['injected-rule']);
  assert.equal(result.violationNodeCount, 2);
  assert.equal(result.seriousOrCriticalCount, 2);
  assert.equal(result.passes, 1);
});

test('accessibility work is cancelled promptly when its inspection aborts', async () => {
  // Ensure cancellation is tested while a worker job is active rather than
  // while the worker is still loading.
  await runAccessibilityAudit(
    '<!doctype html><html><body><p>Warm up</p></body></html>',
    'https://examplepractice.nhs.uk/',
    { axeSource: injectedAxeSource },
  );
  const controller = new AbortController();
  const startedAt = Date.now();
  const pending = runAccessibilityAudit(
    '<!doctype html><html><body><p>Waiting</p></body></html>',
    'https://examplepractice.nhs.uk/', {
      axeSource: 'window.axe = { run: () => new Promise(() => {}) };',
      signal: controller.signal,
    },
  );
  setTimeout(() => controller.abort(new DOMException('Cancelled by test.', 'AbortError')), 50);

  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(Date.now() - startedAt < 1_000, true);
});
