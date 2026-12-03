// Emails for monthly scheduled CAIP Analyses: the confirmation code, the
// "you're set up" message, and the administrator's run summary. The monthly
// analysis itself is the branded report from analysisEmail.js.

import { BRAND, button, escapeHtml, layout } from './emailTemplates.js';

const INDIGO = '#4338ca';

const clean = (value, maxLength = 160) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);

function practiceLabel(practiceName, odsCode) {
  const name = clean(practiceName);
  const ods = clean(odsCode, 20);
  return name && name !== ods ? `${name} (${ods})` : ods;
}

/** Where a person stops their monthly analysis. The GET shows a confirmation page. */
export function scheduleUnsubscribeUrl(appUrl, token) {
  return `${String(appUrl).replace(/\/$/, '')}/api/caip-schedule?unsubscribe=${encodeURIComponent(token)}`;
}

export function scheduleCodeEmail({ appUrl, code, practiceName, odsCode, expiresMinutes = 15 }) {
  const practice = practiceLabel(practiceName, odsCode);
  const digits = String(code).split('').map(escapeHtml).join('&#8202;');
  const body = `
    <div style="font-size:13px;color:${INDIGO};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">Monthly CAIP Analysis</div>
    <h1 style="margin:0 0 12px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">Your confirmation code</h1>
    <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      Enter this code on caip.app to start receiving a CAIP Analysis for <strong>${escapeHtml(practice)}</strong>
      every month, when NHS England publishes new data.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
      <tr>
        <td style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;padding:16px 28px;font-family:Consolas,Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:8px;color:${INDIGO};">${digits}</td>
      </tr>
    </table>
    <p style="margin:0;font-size:13px;line-height:1.6;color:${BRAND.slate500};">
      The code expires in ${expiresMinutes} minutes. If you didn’t ask for this, ignore this email and nothing will be set up.
    </p>
  `;
  return {
    subject: `${code} is your CAIP Analytics confirmation code`,
    html: layout({
      previewText: escapeHtml(`Your code to set up a monthly CAIP Analysis for ${practice}.`),
      bodyHtml: body,
      accentColor: INDIGO,
      appUrl,
    }),
    text: [
      'Monthly CAIP Analysis',
      `Your confirmation code is ${code}.`,
      `Enter it on caip.app to receive a CAIP Analysis for ${practice} every month, when NHS England publishes new data.`,
      `The code expires in ${expiresMinutes} minutes. If you didn't ask for this, ignore this email.`,
    ].join('\n\n'),
  };
}

const FIRST_ANALYSIS_TEXT = {
  'sent-now': 'This month’s analysis is already ready, so we’ve emailed it to you separately.',
  'in-progress': 'This month’s analysis is being prepared now. It usually arrives within a few hours.',
  'next-release': 'Your first analysis will arrive after NHS England’s next monthly data release. Until then you can generate this month’s on CAIP.app at any time.',
};

export function scheduleWelcomeEmail({ appUrl, recipient, practiceName, odsCode, unsubscribeUrl, joinedExisting, firstAnalysis }) {
  const home = String(appUrl).replace(/\/$/, '');
  const practice = practiceLabel(practiceName, odsCode);
  const entity = String(odsCode || '').startsWith('PCN-') ? 'PCN' : 'practice';
  const first = FIRST_ANALYSIS_TEXT[firstAnalysis] || FIRST_ANALYSIS_TEXT['next-release'];
  const joined = joinedExisting
    ? `This ${entity} already had a monthly analysis set up, so you’ve been added to it. Everyone on it receives the same analysis.`
    : '';
  const practiceLink = `${home}/?practice=${encodeURIComponent(clean(odsCode, 20))}`;

  const body = `
    <div style="font-size:13px;color:${INDIGO};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">You’re all set</div>
    <h1 style="margin:0 0 12px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">Monthly CAIP Analysis confirmed</h1>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      Each month, when NHS England publishes new appointment, telephony, online consultation and workforce data,
      CAIP will write a fresh analysis of <strong>${escapeHtml(practice)}</strong> and email it to you, with what changed since
      the month before and any CAIP.app news. It’s the only monthly email from CAIP.app you need.
    </p>
    ${joined ? `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">${escapeHtml(joined)}</p>` : ''}
    <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">${escapeHtml(first)}</p>
    ${button(`Open this ${entity} in CAIP Analytics`, practiceLink, INDIGO)}
  `;
  const footerHtml = `Sent to <strong style="color:${BRAND.slate700};">${escapeHtml(recipient)}</strong> because this address confirmed a monthly CAIP Analysis on
<a href="${home}" style="color:${BRAND.blue};text-decoration:none;font-weight:600;">caip.app</a>.<br>
<a href="${escapeHtml(unsubscribeUrl)}" style="color:${BRAND.slate500};text-decoration:underline;">Stop these monthly emails</a>`;

  return {
    subject: `Monthly CAIP Analysis set up for ${practice}`,
    html: layout({
      previewText: escapeHtml(`You'll receive a CAIP Analysis for ${practice} every month.`),
      bodyHtml: body,
      footerHtml,
      accentColor: INDIGO,
      appUrl: home,
    }),
    text: [
      'Monthly CAIP Analysis confirmed',
      `Each month, when NHS England publishes new data, CAIP will write a fresh analysis of ${practice} and email it to you.`,
      joined,
      first,
      `Open this ${entity}: ${practiceLink}`,
      `Stop these monthly emails: ${unsubscribeUrl}`,
    ].filter(Boolean).join('\n\n'),
  };
}

const STATUS_LABELS = {
  completed: 'Emailed',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
};

export function runSummaryEmail({ appUrl, run, jobs }) {
  const home = String(appUrl).replace(/\/$/, '');
  const counts = run.counts || {};
  const problems = jobs.filter(job => ['failed', 'skipped'].includes(job.status) || (job.emailFailures || []).length > 0);
  const rows = [
    ['Data month', run.month],
    ['Practices and PCNs', run.practiceCount],
    ['Scheduled by subscribers', run.scheduledPracticeCount ?? run.practiceCount],
    ['Most viewed, prepared in advance', run.popularPracticeCount || 0],
    ['Analyses completed', counts.completed || 0],
    ['Last month’s analyses archived', run.archivedAnalyses ?? '—'],
    ['Failed', counts.failed || 0],
    ['Skipped (not in data)', counts.skipped || 0],
    ['Emails sent', run.emailsSent || 0],
    ['Emails failed', run.emailsFailed || 0],
    ['Model', run.model],
    ['Completion window', run.completionWindow],
    ['Tokens (input / output)', `${(run.usage?.inputTokens || 0).toLocaleString('en-GB')} / ${(run.usage?.outputTokens || 0).toLocaleString('en-GB')}`],
  ].map(([label, value]) => `
    <tr>
      <th style="text-align:left;padding:6px 10px;border-bottom:1px solid ${BRAND.slate200};color:${BRAND.slate700};white-space:nowrap;">${escapeHtml(label)}</th>
      <td style="padding:6px 10px;border-bottom:1px solid ${BRAND.slate200};color:${BRAND.slate700};">${escapeHtml(value ?? '—')}</td>
    </tr>`).join('');

  const problemRows = problems.slice(0, 50).map(job => `
    <li style="margin:0 0 6px 0;">${escapeHtml(practiceLabel(job.practiceName, job.odsCode))}: ${escapeHtml(STATUS_LABELS[job.status] || job.status)}${job.error ? ` — ${escapeHtml(clean(job.error, 300))}` : ''}${(job.emailFailures || []).length ? ` — ${job.emailFailures.length} email(s) not delivered` : ''}</li>`).join('');

  const body = `
    <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">Monthly CAIP run finished: ${escapeHtml(run.month)}</h1>
    <table style="border-collapse:collapse;margin:0 0 18px 0;font-size:14px;">${rows}</table>
    ${problemRows ? `<h2 style="margin:0 0 8px 0;font-size:16px;color:${BRAND.slate900};">Needs attention</h2><ul style="margin:0 0 18px 18px;padding:0;font-size:14px;color:${BRAND.slate700};">${problemRows}</ul>` : ''}
    ${button('Open the admin panel', `${home}/admin`, INDIGO)}
  `;
  return {
    subject: `[CAIP.app] Monthly CAIP run ${run.month}: ${counts.completed || 0}/${run.practiceCount || 0} completed${problems.length ? `, ${problems.length} need attention` : ''}`,
    html: layout({ previewText: escapeHtml(`Monthly CAIP run for ${run.month} finished.`), bodyHtml: body, accentColor: INDIGO, appUrl: home }),
    text: `Monthly CAIP run finished: ${run.month}. ${counts.completed || 0} of ${run.practiceCount || 0} analyses completed; ${counts.failed || 0} failed.`,
  };
}
