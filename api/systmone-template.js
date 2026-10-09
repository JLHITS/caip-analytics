import process from 'node:process';
import { requireAdmin } from './_lib/requireAdmin.js';
import { compileTemplate, expandTemplatePlan, templateInstructions } from './_lib/systmOneTemplate.js';
import { getQofContext, qofInstructions } from './_lib/qofCatalogue.js';
import { blueprintInstructions, getQofBlueprint, resolveBlueprintPlan, structuredTemplateSchema } from './_lib/qofTemplateBlueprint.js';

const TEST_MODELS = ['gpt-6.1-sol', 'gpt-6-luna'];
// Published standard USD prices per million tokens, checked 2026-10-09.
const PRICES = { 'gpt-6.1-sol': [2, 0.1, 10], 'gpt-6-luna': [0.1, 0.01, 0.5] };
export function generationUsage(data, model, durationMs) {
  const usage = data.usage;
  if (!usage || !Number.isInteger(usage.input_tokens) || !Number.isInteger(usage.output_tokens)) return null;
  const cachedInputTokens = Math.min(usage.input_tokens, Math.max(0, usage.input_tokens_details?.cached_tokens || 0));
  const prices = PRICES[model];
  return {
    model, inputTokens: usage.input_tokens, cachedInputTokens, outputTokens: usage.output_tokens,
    reasoningTokens: usage.output_tokens_details?.reasoning_tokens || 0, durationMs,
    // Output tokens already include reasoning; don't count it twice.
    estimatedCostUsd: prices ? ((usage.input_tokens - cachedInputTokens) * prices[0] + cachedInputTokens * prices[1] + usage.output_tokens * prices[2]) / 1_000_000 : null,
    pricingDate: '2026-10-09', pricingBasis: 'Standard token rates; excludes cache writes, retries, service tier premiums and taxes.',
  };
}

export function createTemplateHandler({ authenticate = requireAdmin, fetchImpl = fetch, env = process.env, logger = console } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!await authenticate(req, res)) return;
    let body;
    try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { /* handled below */ }
    const prompt = body?.prompt;
    if (typeof prompt !== 'string' || prompt.trim().length < 10 || prompt.length > 6000) return res.status(400).json({ error: 'Describe your template in 10–6,000 characters.' });
    if (body.model && body.model !== 'default' && !TEST_MODELS.includes(body.model)) return res.status(400).json({ error: 'Choose the configured model, Sol or Luna.' });
    const apiKey = env.OPENAI_KEY || env.OPENAI_API_KEY;
    if (!apiKey) return res.status(503).json({ error: 'The existing CAIP OpenAI connection is not configured on this server.' });
    const model = body.model && body.model !== 'default' ? body.model : env.SYSTMONE_TEMPLATE_MODEL || env.OPENAI_MODEL || 'gpt-5.4';
    const started = Date.now();
    try {
      const qofContext = getQofContext(prompt);
      const blueprint = getQofBlueprint(qofContext, prompt);
      const response = await fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(260_000),
        body: JSON.stringify({
          model,
          instructions: templateInstructions() + qofInstructions(qofContext, { structuredFields: true }) + blueprintInstructions(blueprint), input: prompt.trim(), store: false,
          reasoning: { effort: 'low' }, max_output_tokens: 18000,
          text: { format: { type: 'json_schema', name: 'systmone_template_plan', strict: true, schema: structuredTemplateSchema(blueprint, prompt) } },
        }),
      });
      if (!response.ok) {
        logger.error('SystmOne template OpenAI request failed:', { status: response.status, model, durationMs: Date.now() - started });
        return res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? 'The AI connection is busy. Please try again shortly.' : 'The AI connection could not complete this template. Please try again.' });
      }
      const data = await response.json();
      const usage = generationUsage(data, model, Date.now() - started);
      logger.info?.('SystmOne template generation usage:', { ...usage, model, status: data.status });
      if (data.output?.some((item) => item.content?.some((part) => part.type === 'refusal'))) return res.status(422).json({ error: 'This request could not be turned into a template. Please describe the clinical data entry fields you need.' });
      if (data.status !== 'completed') {
        const reason = data.incomplete_details?.reason;
        logger.error('SystmOne template generation incomplete:', { reason, model });
        return res.status(502).json({ error: reason === 'max_output_tokens' ? 'The template exceeded the AI output limit. Request fewer sections or one condition at a time.' : 'The AI stopped before the template was complete. Try fewer sections or a different model.', usage });
      }
      const text = data.output?.flatMap((item) => item.content || []).filter((part) => part.type === 'output_text').map((part) => part.text).join('');
      let template;
      try {
        const resolved = resolveBlueprintPlan(JSON.parse(text), blueprint);
        template = compileTemplate(expandTemplatePlan(resolved.plan), { prompt, qofContext });
        if (template.qof) template.qof.coverage = resolved.coverage;
      } catch {
        logger.error('SystmOne template plan failed validation.');
        return res.status(502).json({ error: 'The generated template did not pass validation. Please try again with a clearer or smaller request.' });
      }
      return res.status(200).json({ template, usage });
    } catch (error) {
      const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
      logger.error('SystmOne template generation failed:', { name: error.name, model, durationMs: Date.now() - started });
      return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'OpenAI did not finish within the 260-second limit. Try Luna or request fewer sections.' : 'The connection to OpenAI failed before the template could finish. Please try again.' });
    }
  };
}

export default createTemplateHandler();
