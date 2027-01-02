// The emails that carry a six-digit code: to sign in, and to confirm a monthly
// analysis. The code comes first, then the latest from CAIP.
//
// Most NHS.net mail is read in Outlook. On Windows it ignores rounded corners,
// background pictures and the styles for phones, and it often blocks pictures
// until someone allows them. The email has to look right without any of them.
//
// The two pictures, in public/email, are the home page's own logo and wave.

import { escapeHtml, page } from './emailTemplates.js';
import { siteContent } from './site.js';

const NIGHT = '#061226';
const INK = '#0d1b34';
const AQUA = '#54eed2';
const MUTED = '#52627b';
const EDGE = '#dfe6ef';
const LINK = '#1258af';

const NEWS_ITEMS = 3;
const SNIPPET_LENGTH = 150;

const PHONE_STYLES = `
  <style type="text/css">
    @media only screen and (max-width:480px) {
      .hero { background-size:470px auto !important; }
      .side { padding-left:22px !important; padding-right:22px !important; }
      .code { font-size:40px !important; letter-spacing:7px !important; }
    }
  </style>`;

const oneLine = (text) => String(text || '').replace(/\s+/g, ' ').trim();
const isLong = (text) => oneLine(text).length > SNIPPET_LENGTH;

/** The start of some news, cut between words. */
function snippet(text) {
  const line = oneLine(text);
  if (!isLong(line)) return line;
  return `${line.slice(0, SNIPPET_LENGTH + 1).replace(/\s\S*$/, '').replace(/[\s.,;:–-]+$/, '')}…`;
}

const day = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
const newsUrl = (home, id) => `${home}/${id ? `?news=${encodeURIComponent(id)}` : ''}#caip-news`;
const link = (url, text, style = `color:${LINK};font-weight:600;`) => `<a href="${escapeHtml(url)}" target="_blank" style="text-decoration:none;${style}">${text}</a>`;

/** One run of digits, so that it can be copied, with a gap drawn in the middle. */
const spacedDigits = (code) => `${code.slice(0, 2)}<span style="letter-spacing:26px;">${code[2]}</span>${code.slice(3, 5)}<span style="letter-spacing:0;">${code[5]}</span>`;

const heroHtml = ({ home, label, heading, intro, code, minutes, note }) => `
  <tr>
    <td class="hero" bgcolor="${NIGHT}" style="background-color:${NIGHT};background-image:url(${home}/email/caip-wave.jpg);background-repeat:no-repeat;background-position:right top;background-size:600px auto;border-radius:20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td class="side" style="padding:28px 36px 0 36px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle"><a href="${home}" target="_blank"><img src="${home}/email/caip-mark.png" width="53" height="44" alt="" style="display:block;border:0;outline:none;" /></a></td>
                <td valign="middle" style="padding-left:11px;font-size:22px;line-height:28px;letter-spacing:-0.4px;color:#ffffff;">${link(home, '<strong>CAIP</strong>&nbsp;Analytics', 'color:#ffffff;')}</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr><td class="side" style="padding:36px 36px 0 36px;font-size:12px;line-height:18px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:${AQUA};">${escapeHtml(label)}</td></tr>
        <tr><td class="side" style="padding:6px 36px 0 36px;"><h1 style="margin:0;font-size:32px;line-height:40px;font-weight:700;letter-spacing:-0.6px;color:#ffffff;">${escapeHtml(heading)}</h1></td></tr>
        <tr><td class="side" style="padding:8px 36px 0 36px;font-size:16px;line-height:25px;color:#d3dff0;">${escapeHtml(intro)}</td></tr>
        <tr>
          <td class="side" style="padding:24px 36px 0 36px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;border-radius:16px;">
              <tr><td class="code" align="center" style="padding:24px 8px 0 8px;font-size:46px;line-height:56px;font-weight:700;letter-spacing:9px;color:${INK};">${spacedDigits(code)}</td></tr>
              <tr><td align="center" style="padding:4px 16px 24px 16px;font-size:14px;line-height:21px;color:${MUTED};">It works once and lasts ${minutes} minutes.</td></tr>
            </table>
          </td>
        </tr>
        <tr><td class="side" style="padding:20px 36px 30px 36px;font-size:13px;line-height:20px;color:#b4c5dd;">${escapeHtml(note)}</td></tr>
      </table>
    </td>
  </tr>`;

const newsHtml = (home, { id, headline, body, createdAt }) => `
  <tr>
    <td class="side" style="padding:18px 30px 18px 30px;border-top:1px solid ${EDGE};">
      <div style="font-size:12px;line-height:18px;color:${MUTED};">${day(createdAt)}</div>
      <div style="font-size:17px;line-height:24px;font-weight:700;color:${INK};">${link(newsUrl(home, id), escapeHtml(headline), `color:${INK};`)}</div>
      <div style="padding-top:4px;font-size:14px;line-height:22px;color:${MUTED};">${escapeHtml(snippet(body))}${isLong(body) ? ` ${link(newsUrl(home, id), 'Read&nbsp;more')}` : ''}</div>
    </td>
  </tr>`;

const latestHtml = (home, news, month) => `
  <tr><td height="16" style="font-size:0;line-height:16px;">&nbsp;</td></tr>
  <tr>
    <td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid ${EDGE};border-radius:20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td class="side" style="padding:22px 30px 16px 30px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="font-size:19px;line-height:26px;font-weight:700;letter-spacing:-0.3px;color:${INK};">Latest from CAIP</td>
                ${news.length ? `<td align="right" style="font-size:14px;line-height:26px;">${link(newsUrl(home), 'All&nbsp;updates')}</td>` : ''}
              </tr>
            </table>
          </td>
        </tr>
        ${news.map((item) => newsHtml(home, item)).join('')}
        ${month ? `
        <tr>
          <td class="side" bgcolor="#effcf9" style="padding:16px 30px 18px 30px;background-color:#effcf9;border-top:1px solid ${EDGE};border-radius:0 0 19px 19px;font-size:14px;line-height:22px;color:${INK};">
            <strong>${escapeHtml(month)}</strong> data is in National Demand &amp; Capacity. ${link(`${home}/national`, 'Open&nbsp;the&nbsp;dashboard')}
          </td>
        </tr>` : ''}
      </table>
    </td>
  </tr>`;

/** Trouble reading the news must never stop a code being sent. */
const latest = () => siteContent().catch((error) => {
  console.error(`A code was sent without the news: ${error.message}`);
  return { news: [] };
});
const newestFirst = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);

/**
 * All the words are plain text. The code stays out of the subject: it would show
 * on a shared screen, and nobody would open the email to see the news.
 */
async function codeEmail({ appUrl, subject, label, heading, intro, code, minutes, note }) {
  const home = appUrl.replace(/\/$/, '');
  const { news: all, latestMonth: month } = await latest();
  const news = [...all].sort(newestFirst).slice(0, NEWS_ITEMS);
  return {
    subject,
    html: page({
      appUrl,
      headHtml: PHONE_STYLES,
      previewText: escapeHtml(news.length ? `It lasts ${minutes} minutes. Also inside: ${news[0].headline}` : `It works once and lasts ${minutes} minutes.`),
      rowsHtml: heroHtml({ home, label, heading, intro, code, minutes, note }) + (news.length || month ? latestHtml(home, news, month) : ''),
    }),
    text: [
      `${heading}: ${code}`,
      `${intro} It works once and lasts ${minutes} minutes.`,
      note,
      ...(news.length || month ? ['LATEST FROM CAIP'] : []),
      ...news.map(({ headline, body, createdAt }) => `${headline} (${day(createdAt)})\n${snippet(body)}`),
      ...(news.length ? [`All updates: ${newsUrl(home)}`] : []),
      ...(month ? [`${month} data is in National Demand & Capacity: ${home}/national`] : []),
    ].join('\n\n'),
  };
}

/** The code is the only way in: there is no link to sign in with. */
export const signInCodeEmail = ({ appUrl, code, minutes }) => codeEmail({
  appUrl, code, minutes,
  subject: 'Your CAIP sign-in code',
  label: 'NHS.net sign-in',
  heading: 'Your sign-in code',
  intro: 'Enter this code on caip.app to sign in.',
  note: 'Never share this code. We will never ask you for it. If you didn’t ask to sign in, you can ignore this email.',
});

/** `practice` is its name and ODS code. */
export const confirmationCodeEmail = ({ appUrl, code, minutes, practice }) => codeEmail({
  appUrl, code, minutes,
  subject: 'Your CAIP confirmation code',
  label: 'Monthly CAIP Analysis',
  heading: 'Your confirmation code',
  intro: `Enter this code on caip.app to get a CAIP Analysis for ${practice} every month, when NHS England publishes new data.`,
  note: 'If you didn’t ask for this, you can ignore this email and nothing will be set up.',
});
