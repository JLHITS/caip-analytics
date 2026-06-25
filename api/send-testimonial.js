const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const RECIPIENT = { email: 'jason.gomez@nhs.net', name: 'Jason Gomez' };
const SENDER = { email: 'noreply@caip.app', name: 'CAIP.app Testimonials' };

const cleanText = (value, maxLength = 1000) => (
  String(value || '')
    .replace(/\r/g, '')
    .trim()
    .slice(0, maxLength)
);

const escapeHtml = (value) => (
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
);

const formatRows = (entries) => entries
  .filter(([, value]) => value !== undefined && value !== null && value !== '')
  .map(([label, value]) => `
    <tr>
      <th style="text-align:left;padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#334155;">${escapeHtml(label)}</th>
      <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(value)}</td>
    </tr>
  `)
  .join('');

const starRow = (stars) => {
  const n = Math.max(0, Math.min(5, Math.round(Number(stars) || 0)));
  return `${'★'.repeat(n)}${'☆'.repeat(5 - n)} (${n}/5)`;
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Brevo API key not configured on server.' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const stars = Math.max(1, Math.min(5, Math.round(Number(body.stars) || 0)));
  const text = cleanText(body.text, 10000);
  const name = cleanText(body.name, 200);
  const role = cleanText(body.role, 200);
  const displayConsent = Boolean(body.displayConsent);

  if (!text) {
    return res.status(400).json({ error: 'Testimonial text is required.' });
  }

  const subject = `[CAIP.app] New testimonial - ${stars}/5${name ? ` from ${name}` : ''}`
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 180);

  const htmlContent = `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a;">
      <h2 style="margin:0 0 16px;color:#005eb8;">New CAIP.app testimonial</h2>
      <table style="border-collapse:collapse;margin-bottom:18px;">
        ${formatRows([
          ['Rating', starRow(stars)],
          ['Name', name || 'Not provided'],
          ['Role / practice', role || 'Not provided'],
          ['Display publicly?', displayConsent ? 'Yes — consented to public display' : 'No — private feedback only'],
        ])}
      </table>

      <h3 style="margin:18px 0 8px;color:#1e293b;">Testimonial</h3>
      <div style="white-space:pre-wrap;border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc;color:#0f172a;">${escapeHtml(text)}</div>

      <p style="margin:18px 0 0;color:#64748b;font-size:13px;">
        View all testimonials in the admin panel &rarr; Testimonials tab.
      </p>
    </div>
  `;

  const payload = {
    sender: SENDER,
    to: [RECIPIENT],
    subject,
    htmlContent,
  };

  try {
    const response = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('Brevo API error:', response.status, errorData);
      return res.status(response.status).json({
        error: errorData.message || `Brevo API error (${response.status})`,
      });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Testimonial notification send error:', error.message);
    return res.status(500).json({ error: `Notification failed: ${error.message}` });
  }
}
