export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.OPENAI_KEY;
  const model = process.env.OPENAI_MODEL || 'gpt-5.4';
  const reasoningEffort = process.env.OPENAI_REASONING_EFFORT || 'high';
  const maxOutputTokens = Number.parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '25000', 10);

  if (!apiKey) {
    return res.status(500).json({ error: 'OpenAI API key not configured on server.' });
  }

  const { systemPrompt, userPrompt } = req.body;

  if (!systemPrompt && !userPrompt) {
    return res.status(400).json({ error: 'systemPrompt or userPrompt is required.' });
  }

  try {
    const requestBody = {
      model,
      input: userPrompt || systemPrompt,
      store: true,
      reasoning: { effort: reasoningEffort },
    };

    if (systemPrompt) {
      requestBody.instructions = systemPrompt;
    }

    if (Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
      requestBody.max_output_tokens = maxOutputTokens;
    }

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const status = response.status;

      if (status === 429) {
        const code = errorData.error?.code || '';
        const detail = errorData.error?.message || '';
        console.error('OpenAI 429:', code, detail);

        // OpenAI returns 429 for both true rate limits and exhausted billing quota.
        return res.status(429).json({
          error: code === 'insufficient_quota'
            ? `OpenAI quota exhausted — check billing/credits on the API account. ${detail}`.trim()
            : `Rate limit reached. Please wait a moment before trying again. ${detail}`.trim(),
        });
      }

      return res.status(status).json({
        error: errorData.error?.message || `OpenAI API error (${status})`,
      });
    }

    const data = await response.json();
    const text = extractResponseText(data);

    if (data.status === 'incomplete') {
      const reason = data.incomplete_details?.reason || 'unknown';
      return res.status(502).json({
        error: reason === 'max_output_tokens'
          ? 'AI analysis ran out of output tokens before completing. Increase OPENAI_MAX_OUTPUT_TOKENS or reduce the prompt.'
          : `AI analysis was incomplete (${reason}).`,
      });
    }

    if (data.status && data.status !== 'completed') {
      return res.status(502).json({ error: `AI analysis did not complete (${data.status}).` });
    }

    if (!text) {
      return res.status(500).json({ error: 'No response generated from AI.' });
    }

    // Return cache usage info if available
    const usage = data.usage || {};
    return res.status(200).json({
      text,
      cached: (
        usage.input_tokens_details?.cached_tokens > 0 ||
        usage.prompt_tokens_details?.cached_tokens > 0
      ),
    });
  } catch (error) {
    console.error('OpenAI API error:', error.message);
    return res.status(500).json({ error: `Analysis failed: ${error.message}` });
  }
}

function extractResponseText(data) {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const parts = [];

  for (const item of data.output || []) {
    if (item?.type !== 'message' && item?.role !== 'assistant') continue;

    for (const content of item.content || []) {
      if (
        (content?.type === 'output_text' || content?.type === 'text') &&
        typeof content.text === 'string'
      ) {
        parts.push(content.text);
      }
    }
  }

  return parts.join('\n').trim();
}
