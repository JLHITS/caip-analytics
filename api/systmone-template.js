import process from 'node:process';
import { requireAdmin } from './_lib/requireAdmin.js';
import { compileTemplate, TEMPLATE_SCHEMA, templateInstructions } from './_lib/systmOneTemplate.js';
import { getQofContext, qofInstructions } from './_lib/qofCatalogue.js';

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
    const apiKey = env.OPENAI_KEY || env.OPENAI_API_KEY;
    if (!apiKey) return res.status(503).json({ error: 'The existing CAIP OpenAI connection is not configured on this server.' });
    try {
      const qofContext = getQofContext(prompt);
      const response = await fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(260_000),
        body: JSON.stringify({
          model: env.SYSTMONE_TEMPLATE_MODEL || env.OPENAI_MODEL || 'gpt-5.4',
          instructions: templateInstructions() + qofInstructions(qofContext), input: prompt.trim(), store: false,
          reasoning: { effort: 'medium' }, max_output_tokens: 18000,
          text: { format: { type: 'json_schema', name: 'systmone_template_plan', strict: true, schema: TEMPLATE_SCHEMA } },
        }),
      });
      if (!response.ok) {
        logger.error('SystmOne template OpenAI request failed:', response.status);
        return res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? 'The AI connection is busy. Please try again shortly.' : 'The AI connection could not complete this template. Please try again.' });
      }
      const data = await response.json();
      if (data.output?.some((item) => item.content?.some((part) => part.type === 'refusal'))) return res.status(422).json({ error: 'This request could not be turned into a template. Please describe the clinical data entry fields you need.' });
      if (data.status !== 'completed') return res.status(502).json({ error: 'Generation stopped before the template was complete. Try a shorter request or fewer sections.' });
      const text = data.output?.flatMap((item) => item.content || []).filter((part) => part.type === 'output_text').map((part) => part.text).join('');
      let template;
      try { template = compileTemplate(JSON.parse(text), { prompt, qofContext }); } catch {
        logger.error('SystmOne template plan failed validation.');
        return res.status(502).json({ error: 'The generated template did not pass validation. Please try again with a clearer or smaller request.' });
      }
      return res.status(200).json({ template });
    } catch (error) {
      logger.error('SystmOne template generation failed:', error.name);
      return res.status(504).json({ error: 'Template generation could not finish. Please try again.' });
    }
  };
}

export default createTemplateHandler();
