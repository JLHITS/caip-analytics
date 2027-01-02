// Emails to administrators about running CAIP. One layout serves them all:
// a heading, a few sentences, an optional table and a button into the portal.

import { adminEmails } from './auth/accounts.js';
import { BRAND, button, escapeHtml, layout } from './emailTemplates.js';
import { getAppUrl, isEmailConfigured, sendBatch } from './sendEmail.js';

const COLOURS = { info: BRAND.brand, success: BRAND.green, warning: BRAND.amber, critical: '#B42318' };

const paragraph = (text) => `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">${escapeHtml(text)}</p>`;

function tableHtml({ columns, rows }) {
  const cell = (tag, value, style = '') => `<${tag} align="left" valign="top" style="padding:9px 12px;border-bottom:1px solid ${BRAND.slate200};font-size:13px;line-height:1.5;${style}">${value}</${tag}>`;
  const content = (value) => (value?.url
    ? `<a href="${escapeHtml(value.url)}" style="color:${BRAND.blue};font-weight:600;">${escapeHtml(value.text)}</a>`
    : escapeHtml(value ?? ''));
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${BRAND.slate200};border-bottom:0;border-radius:8px;margin:0 0 20px 0;">
    <tr>${columns.map((name) => cell('th', escapeHtml(name), `background:${BRAND.slate50};color:${BRAND.slate700};font-weight:700;`)).join('')}</tr>
    ${rows.map((row) => `<tr>${row.map((value) => cell('td', content(value), `color:${BRAND.slate900};`)).join('')}</tr>`).join('\n')}
  </table>`;
}

/**
 * `tone` is info, success, warning or critical. A table cell is text, or
 * `{ text, url }` for a link.
 */
export function adminEmail({ subject, heading = subject, tone = 'info', paragraphs, table, link, after = [], appUrl }) {
  const url = `${appUrl}/admin/${link.section}`;
  const plain = (value) => (value?.url ? `${value.text} ${value.url}` : value);
  return {
    subject,
    html: layout({
      previewText: escapeHtml(paragraphs[0]),
      accentColor: COLOURS[tone],
      appUrl,
      bodyHtml: `
        <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">${escapeHtml(heading)}</h1>
        ${paragraphs.map(paragraph).join('\n')}
        ${table ? tableHtml(table) : ''}
        ${after.map(paragraph).join('\n')}
        ${button(escapeHtml(link.text), url, BRAND.blue)}`,
      footerHtml: 'You are receiving this because you are a CAIP administrator.',
    }),
    text: [
      heading, ...paragraphs,
      ...(table ? [table.rows.map((row) => row.map(plain).filter(Boolean).join(' | ')).join('\n')] : []),
      ...after, `${link.text}: ${url}`,
    ].join('\n\n'),
  };
}

/** Send the same email to each of these addresses. Returns how many it reached. */
export async function emailPeople(people, details) {
  if (people.length === 0 || !isEmailConfigured()) return 0;
  const message = adminEmail({ appUrl: getAppUrl(), ...details });
  const { sent, failures } = await sendBatch(people.map((email) => ({ email })), ({ email }) => ({ to: email, ...message }));
  failures.forEach(({ error }) => console.error(`An administrator could not be emailed: ${error}`));
  return sent;
}

/** Send the same email to every administrator. Returns how many it reached. */
export const emailAdministrators = async (db, details) => emailPeople(await adminEmails(db), details);
