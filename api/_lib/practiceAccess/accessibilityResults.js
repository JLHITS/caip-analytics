const MAX_RULE_RESULTS = 40;

const simplifyResult = (result) => ({
  id: String(result?.id || '').slice(0, 100),
  impact: String(result?.impact || 'unknown').slice(0, 30),
  help: String(result?.help || result?.description || '').replace(/\s+/g, ' ').trim().slice(0, 300),
  count: Array.isArray(result?.nodes) ? result.nodes.length : 0,
  tags: Array.isArray(result?.tags) ? result.tags.slice(0, 8).map(String) : [],
});

export function summarizeAxeResults(results) {
  const violations = (results?.violations || []).slice(0, MAX_RULE_RESULTS).map(simplifyResult);
  const incomplete = (results?.incomplete || []).slice(0, MAX_RULE_RESULTS).map(simplifyResult);
  return {
    state: 'tested',
    violations,
    incomplete,
    passes: Array.isArray(results?.passes) ? results.passes.length : 0,
    violationNodeCount: violations.reduce((sum, result) => sum + result.count, 0),
    seriousOrCriticalCount: violations
      .filter((result) => ['serious', 'critical'].includes(result.impact))
      .reduce((sum, result) => sum + result.count, 0),
    manualChecks: [
      'Colour contrast requires review in a rendered browser.',
      'Keyboard order, responsive reflow and visual overlays require manual review.',
      'Third-party widgets and authenticated journeys were not executed.',
    ],
  };
}

export function buildUnableAccessibilityResult(
  reason = 'Static accessibility checks could not run.',
  code = 'accessibility_unavailable',
) {
  return {
    state: 'unable',
    code: String(code || 'accessibility_unavailable').slice(0, 80),
    reason: String(reason).replace(/\s+/g, ' ').trim().slice(0, 300),
    violations: [],
    incomplete: [],
    passes: 0,
    violationNodeCount: 0,
    seriousOrCriticalCount: 0,
    manualChecks: [
      'Automated accessibility checks could not complete for this page.',
      'Colour contrast, keyboard order and responsive layout require manual review.',
    ],
  };
}
