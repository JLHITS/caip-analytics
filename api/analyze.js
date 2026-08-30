import { isEmailConfigured, sendEmail } from './_lib/sendEmail.js';

const ALERT_RECIPIENT = 'jason.gomez@nhs.net';

// Shown to the user for every failure. Deliberately generic — the real cause
// (billing, throttling, bad model) is operational detail they can't act on,
// and goes to the team by email instead.
const USER_FACING_ERROR =
  'AI Generation Error. The CAIP.app team have been notified and are looking into it. '
  + 'Please try again later, or open a saved analysis in the meantime.';

// Quota exhaustion makes every request fail, so an alert per click would flood
// the inbox. Warm serverless instances keep this map between invocations, which
// is enough to collapse a burst into roughly one email per stage per window.
// Every failure is still written to the Vercel function logs regardless.
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const lastAlertAt = new Map();

function shouldSendAlert(key) {
  const now = Date.now();
  const previous = lastAlertAt.get(key);
  if (previous && now - previous < ALERT_COOLDOWN_MS) return false;
  lastAlertAt.set(key, now);
  return true;
}

const escapeHtml = (value) => (
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
);

const clean = (value, maxLength = 300) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, maxLength);

function parsePractice(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const practice = {
    practiceName: clean(raw.practiceName),
    odsCode: clean(raw.odsCode, 20),
    pcn: clean(raw.pcn),
    icb: clean(raw.icb),
    month: clean(raw.month, 40),
  };
  return Object.values(practice).some(Boolean) ? practice : null;
}

/**
 * Email the team a failure report. Never throws — an alert that fails must not
 * turn a handled upstream error into an unhandled one.
 */
async function alertTeam({ stage, status, code, detail, practice, model, req }) {
  try {
    if (!isEmailConfigured()) {
      console.error('AI alert not sent: neither RESEND_API_KEY nor BREVO_API_KEY is set.');
      return;
    }
    if (!shouldSendAlert(`${stage}:${code || status || 'unknown'}`)) return;

    const rows = [
      ['Time (UTC)', new Date().toISOString()],
      ['Stage', stage],
      ['HTTP status', status],
      ['Error code', code],
      ['Model', model],
      ['Practice', practice?.practiceName],
      ['ODS code', practice?.odsCode],
      ['PCN', practice?.pcn],
      ['ICB', practice?.icb],
      ['Month analysed', practice?.month],
      ['Vercel request ID', req?.headers?.['x-vercel-id']],
      ['Deployment', process.env.VERCEL_ENV],
    ]
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([label, value]) => `
        <tr>
          <th style="text-align:left;padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#334155;white-space:nowrap;">${escapeHtml(label)}</th>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(value)}</td>
        </tr>
      `)
      .join('');

    const practiceLabel = practice?.practiceName || 'unknown practice';

    await sendEmail({
      to: ALERT_RECIPIENT,
      subject: clean(`[CAIP.app] AI analysis failed - ${code || status || stage} - ${practiceLabel}`, 180),
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a;">
          <h2 style="margin:0 0 16px;color:#005eb8;">CAIP.app AI Analysis Failure</h2>
          <p style="margin:0 0 16px;color:#475569;">
            A user tried to generate a CAIP AI analysis for
            <strong>${escapeHtml(practiceLabel)}</strong> and it failed.
            They were shown a generic error telling them the team have been notified.
          </p>
          <table style="border-collapse:collapse;margin-bottom:18px;">${rows}</table>
          <h3 style="margin:18px 0 8px;color:#1e293b;">Error returned</h3>
          <div style="white-space:pre-wrap;border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc;color:#0f172a;font-family:Consolas,monospace;font-size:13px;">${escapeHtml(detail || '(no detail returned)')}</div>
          <p style="margin:18px 0 0;font-size:12px;color:#94a3b8;">
            Further alerts for this same error are suppressed for ${ALERT_COOLDOWN_MS / 60000} minutes.
            All failures are logged in the Vercel function logs.
          </p>
        </div>
      `,
    });
  } catch (error) {
    console.error('AI alert email failed:', error.message);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.OPENAI_KEY;
  const model = process.env.OPENAI_MODEL || 'gpt-5.4';
  const reasoningEffort = process.env.OPENAI_REASONING_EFFORT || 'high';
  const maxOutputTokens = Number.parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '25000', 10);

  const { systemPrompt, userPrompt } = req.body || {};
  const practice = parsePractice(req.body?.practice);

  if (!apiKey) {
    await alertTeam({
      stage: 'config',
      detail: 'OPENAI_KEY is not set on the server, so no request was made to OpenAI.',
      practice,
      model,
      req,
    });
    return res.status(500).json({ error: USER_FACING_ERROR });
  }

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
      const code = errorData.error?.code || errorData.error?.type || '';
      const detail = errorData.error?.message || JSON.stringify(errorData).slice(0, 2000);

      console.error(`OpenAI API error (${status}) ${code}: ${detail}`);
      await alertTeam({ stage: 'openai_request', status, code, detail, practice, model, req });

      return res.status(status).json({ error: USER_FACING_ERROR });
    }

    const data = await response.json();
    const text = extractResponseText(data);

    if (data.status === 'incomplete') {
      const reason = data.incomplete_details?.reason || 'unknown';
      await alertTeam({
        stage: 'incomplete_response',
        status: 502,
        code: reason,
        detail: reason === 'max_output_tokens'
          ? `The response hit the ${maxOutputTokens} output-token ceiling before finishing. Raise OPENAI_MAX_OUTPUT_TOKENS or shorten the prompt.`
          : `OpenAI returned an incomplete response (reason: ${reason}).`,
        practice,
        model,
        req,
      });
      return res.status(502).json({ error: USER_FACING_ERROR });
    }

    if (data.status && data.status !== 'completed') {
      await alertTeam({
        stage: 'unexpected_status',
        status: 502,
        code: data.status,
        detail: `OpenAI returned status "${data.status}" instead of "completed".`,
        practice,
        model,
        req,
      });
      return res.status(502).json({ error: USER_FACING_ERROR });
    }

    if (!text) {
      await alertTeam({
        stage: 'empty_response',
        status: 500,
        code: 'no_text',
        detail: 'OpenAI returned a completed response containing no output text.',
        practice,
        model,
        req,
      });
      return res.status(500).json({ error: USER_FACING_ERROR });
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
    await alertTeam({
      stage: 'exception',
      status: 500,
      code: error.name || 'Error',
      detail: `${error.message}\n\n${error.stack || ''}`.trim(),
      practice,
      model,
      req,
    });
    return res.status(500).json({ error: USER_FACING_ERROR });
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
