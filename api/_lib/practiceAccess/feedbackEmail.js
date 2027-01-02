import { escapeHtml } from '../emailTemplates.js';

const RECIPIENT = { email: 'jason.gomez@nhs.net', name: 'Jason Gomez' };

/** The email that passes a visitor's comment on. `feedback` is its row in the database. */
export function feedbackEmail(feedback) {
  const rating = feedback.usefulness === 'useful' ? 'Useful' : 'Not useful';
  const details = [
    ['Rating', rating],
    ['Practice', feedback.practice_name || 'Not recorded'],
    ['ODS code', feedback.ods_code || 'Not recorded'],
    ['Website domain', feedback.domain || 'Not recorded'],
    ['Inspection ID', feedback.inspection_id || 'Not recorded'],
    ['Anonymous browser ID', feedback.visitor_id],
  ];
  const rows = details.map(([label, value]) => `<tr><th style="padding:6px 10px;text-align:left;border-bottom:1px solid #e2e8f0;color:#334155">${escapeHtml(label)}</th><td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#475569">${escapeHtml(value)}</td></tr>`).join('');
  return {
    to: RECIPIENT,
    subject: `[CAIP.app] Practice Website Inspector feedback - ${rating}`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a"><h2 style="color:#005eb8">Practice Website Inspector feedback</h2><table style="border-collapse:collapse;margin-bottom:18px">${rows}</table><h3>Anonymous feedback</h3><div style="white-space:pre-wrap;border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc">${escapeHtml(feedback.comment)}</div><p style="font-size:12px;color:#64748b">This message contains no account identity, IP address or full browser user-agent.</p></div>`,
    text: `Practice Website Inspector feedback\n\n${details.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\nFeedback:\n${feedback.comment}`,
    headers: { 'X-CAIP-Feedback-ID': feedback.id },
  };
}
