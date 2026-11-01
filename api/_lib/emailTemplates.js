// Modern, branded HTML email templates for CAIP Analytics.
// Inline CSS only (email clients strip <style>). Table-based layout for
// Outlook/Office 365 compatibility. Mobile-responsive via inline media-query
// fallbacks. Every template returns { subject, html, text }.

const BRAND = {
  brand: '#0065F8',        // CAIP.app brand blue — matches the logo and theme-color
  blue: '#005EB8',         // NHS Blue
  darkBlue: '#003087',     // NHS Dark Blue
  green: '#009639',        // NHS Green
  amber: '#ED8B00',        // NHS Amber
  purple: '#330072',       // NHS Purple
  aqua: '#00A9CE',         // NHS Aqua
  slate900: '#0f172a',
  slate700: '#334155',
  slate500: '#64748b',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
  slate100: '#f1f5f9',
  slate50: '#f8fafc',
  white: '#ffffff',
};

const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;

// Product identity, kept in step with index.html / site.webmanifest / the app header.
const PRODUCT_NAME = 'CAIP Analytics';
const PRODUCT_TAGLINE = 'Free data analytics to help you improve capacity and access in primary care';

/**
 * Absolute URL of the logo. Served from /public so it keeps a stable address —
 * bundled assets get content-hashed filenames, which would break every email
 * already in someone's inbox on the next deploy.
 */
function logoUrl(appUrl) {
  return `${(appUrl || 'https://caip.app').replace(/\/$/, '')}/email-logo.png`;
}

/* ----------------------------- Layout shell ----------------------------- */

// `width` is the widest the email grows; it stays fluid below that. Subscriber
// emails keep the classic 600px, while long reports can ask for more room.
function layout({ previewText = '', bodyHtml, footerHtml, accentColor, appUrl = 'https://caip.app', width = 600 }) {
  const accent = accentColor || BRAND.brand;
  const home = appUrl.replace(/\/$/, '');
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${PRODUCT_NAME}</title>
  <!--[if mso]>
  <style type="text/css">
    table, td, div, p, a { font-family: Arial, Helvetica, sans-serif !important; }
  </style>
  <![endif]-->
</head>
<body style="margin:0;padding:0;background:${BRAND.slate100};font-family:${FONT};color:${BRAND.slate900};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0px;overflow:hidden;font-size:1px;line-height:1px;color:${BRAND.slate100};opacity:0;">${previewText}</div>
  <div style="display:none;max-height:0px;overflow:hidden;">&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.slate100};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="max-width:${width}px;width:100%;">

          <!-- Header card: logo tile + wordmark, mirroring the in-app header.
               The wordmark is live text, so the header still reads correctly in
               clients that block remote images by default. -->
          <tr>
            <td style="padding:0 0 14px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.brand}" style="background:${BRAND.brand};background:linear-gradient(135deg,${BRAND.brand} 0%,${BRAND.blue} 55%,${BRAND.darkBlue} 100%);border-radius:14px;">
                <tr>
                  <td style="padding:20px 26px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="52" valign="middle" style="padding-right:14px;">
                          <a href="${home}" target="_blank" style="text-decoration:none;">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.white}" style="background:${BRAND.white};border-radius:12px;">
                              <tr>
                                <td align="center" valign="middle" style="padding:7px;line-height:0;">
                                  <img src="${logoUrl(appUrl)}" width="38" height="38" alt="${PRODUCT_NAME}"
                                       style="display:block;width:38px;height:38px;border:0;outline:none;text-decoration:none;" />
                                </td>
                              </tr>
                            </table>
                          </a>
                        </td>
                        <td valign="middle">
                          <a href="${home}" target="_blank" style="text-decoration:none;">
                            <div style="color:#ffffff;font-size:19px;font-weight:700;line-height:1.2;letter-spacing:-0.2px;">${PRODUCT_NAME}</div>
                            <div style="margin-top:4px;color:#ffffff;font-size:12px;line-height:1.45;opacity:0.88;">${PRODUCT_TAGLINE}</div>
                          </a>
                        </td>
                        <td align="right" valign="top" style="font-size:11px;font-weight:600;white-space:nowrap;padding-left:10px;">
                          <a href="${home}" target="_blank" style="color:#ffffff;text-decoration:none;opacity:0.8;">caip.app</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main body card -->
          <tr>
            <td style="background:${BRAND.white};border:1px solid ${BRAND.slate200};border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,0.04);">
              <!-- Accent stripe -->
              <div style="height:4px;background:${accent};border-radius:14px 14px 0 0;line-height:4px;font-size:0;">&nbsp;</div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:30px 32px 32px 32px;">
                    ${bodyHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${footerHtml ? `
          <!-- Footer -->
          <tr>
            <td style="padding:18px 28px 8px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size:12px;line-height:1.6;color:${BRAND.slate500};text-align:center;">
                    ${footerHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>` : ''}

          <!-- Brand signoff -->
          <tr>
            <td style="padding:14px 28px 0 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="font-size:11px;color:${BRAND.slate400};line-height:1.7;">
                    <a href="${home}" target="_blank" style="color:${BRAND.slate500};text-decoration:none;font-weight:600;">caip.app</a>
                    &nbsp;&middot;&nbsp; Built by Rushcliffe PCN &amp; Nottingham West PCN<br>
                    Free to use &middot; your data is processed locally in your browser<br>
                    <span style="color:${BRAND.slate400};">For decision support only &mdash; not clinical advice.</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/* ------------------------- Bulletproof button --------------------------- */

function button(label, href, color) {
  const bg = color || BRAND.blue;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0;">
  <tr>
    <td align="center" bgcolor="${bg}" style="border-radius:10px;background:${bg};">
      <a href="${href}" target="_blank" style="display:inline-block;padding:13px 24px;font-family:${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;letter-spacing:0.2px;">${label} &nbsp;&rarr;</a>
    </td>
  </tr>
</table>`;
}

function secondaryLink(label, href) {
  return `<a href="${href}" style="color:${BRAND.blue};text-decoration:none;font-weight:600;font-size:13px;">${label} &rarr;</a>`;
}

function divider() {
  return `<div style="height:1px;background:${BRAND.slate200};line-height:1px;font-size:0;margin:24px 0;">&nbsp;</div>`;
}

function infoTile({ label, value, accent }) {
  const c = accent || BRAND.blue;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-left:3px solid ${c};border-radius:8px;">
  <tr>
    <td style="padding:12px 14px;">
      <div style="font-size:11px;color:${BRAND.slate500};text-transform:uppercase;letter-spacing:0.5px;font-weight:600;">${label}</div>
      <div style="font-size:15px;color:${BRAND.slate900};font-weight:600;margin-top:3px;">${value}</div>
    </td>
  </tr>
</table>`;
}

function unsubscribeFooter({ appUrl, unsubscribeToken, email }) {
  const unsubUrl = `${appUrl}/?unsubscribe=${encodeURIComponent(unsubscribeToken)}&email=${encodeURIComponent(email)}`;
  return `You're receiving this because you subscribed to updates at <a href="${appUrl}" style="color:${BRAND.blue};text-decoration:none;font-weight:600;">CAIP&nbsp;Analytics</a>.<br>
<a href="${unsubUrl}" style="color:${BRAND.slate500};text-decoration:underline;">Unsubscribe</a>
&nbsp;&middot;&nbsp;
<a href="${appUrl}" style="color:${BRAND.slate500};text-decoration:underline;">Open the app</a>`;
}

/* ----------------------------- Verification ----------------------------- */

export function verificationEmail({ appUrl, verificationToken, summary }) {
  const confirmUrl = `${appUrl}/?verify=${encodeURIComponent(verificationToken)}`;

  const body = `
    <div style="font-size:13px;color:${BRAND.blue};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">One more step</div>
    <h1 style="margin:0 0 12px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">Confirm your subscription</h1>
    <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      Tap the button below to confirm you'd like to receive these updates from CAIP&nbsp;Analytics. The link expires after a single use.
    </p>

    ${summary ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-radius:10px;margin:0 0 24px 0;">
      <tr>
        <td style="padding:14px 18px;">
          <div style="font-size:11px;color:${BRAND.slate500};text-transform:uppercase;letter-spacing:0.6px;font-weight:600;margin-bottom:8px;">You'll receive</div>
          <div style="font-size:14px;line-height:1.7;color:${BRAND.slate900};">${summary}</div>
        </td>
      </tr>
    </table>` : ''}

    ${button('Confirm subscription', confirmUrl)}

    <p style="margin:24px 0 0 0;font-size:12px;line-height:1.6;color:${BRAND.slate500};">
      Button not working? Paste this link into your browser:<br>
      <a href="${confirmUrl}" style="color:${BRAND.blue};text-decoration:none;word-break:break-all;">${confirmUrl}</a>
    </p>

    ${divider()}

    <p style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.slate500};">
      <strong style="color:${BRAND.slate700};">Didn't ask to subscribe?</strong> No problem &mdash; just ignore this email and you won't hear from us.
    </p>
  `;

  return {
    subject: 'Confirm your CAIP Analytics subscription',
    html: layout({
      previewText: 'Confirm your subscription to CAIP Analytics — one click to activate.',
      bodyHtml: body,
      accentColor: BRAND.blue,
      appUrl,
    }),
    text: `Confirm your CAIP Analytics subscription\n\nOpen this link to confirm:\n${confirmUrl}\n\nIf you didn't ask to subscribe, ignore this email.`,
  };
}

/* ------------------------ Practice data release ------------------------ */

const DATASET_LABELS = {
  appointments: 'Appointments',
  telephony: 'Telephony',
  oc: 'Online Consultations',
  workforce: 'Workforce',
};

const DATASET_DESCRIPTORS = {
  appointments: 'booking-to-attendance trends, modes, DNA rates and benchmarks',
  telephony: 'call volumes, answer rates, IVR drop-off and wait times',
  oc: 'submission volumes, supplier mix, clinical/admin split and trends',
  workforce: 'GP, nurse and DPC headcount, FTE and skill-mix trends',
};

export function practiceDataEmail({
  appUrl, practiceName, odsCode, dataset, month,
  wantsAIAnalysis, unsubscribeToken, email,
}) {
  const datasetLabel = DATASET_LABELS[dataset] || dataset;
  const descriptor = DATASET_DESCRIPTORS[dataset] || 'the latest figures';
  const practiceLink = `${appUrl}/?practice=${encodeURIComponent(odsCode)}`;
  const analysisLink = `${practiceLink}&autoAnalyze=true`;

  const body = `
    <div style="font-size:13px;color:${BRAND.green};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">New data released</div>
    <h1 style="margin:0 0 14px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">
      ${month} ${datasetLabel} data is live
    </h1>
    <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      The latest ${datasetLabel.toLowerCase()} release for <strong style="color:${BRAND.slate900};">${practiceName}</strong> has just been published. Open CAIP&nbsp;Analytics to explore ${descriptor}.
    </p>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px 0;">
      <tr>
        <td width="50%" style="padding:0 6px 8px 0;" valign="top">
          ${infoTile({ label: 'Practice', value: `${practiceName}<br><span style="color:${BRAND.slate500};font-weight:500;font-size:13px;">${odsCode}</span>`, accent: BRAND.blue })}
        </td>
        <td width="50%" style="padding:0 0 8px 6px;" valign="top">
          ${infoTile({ label: 'Release', value: `${month}<br><span style="color:${BRAND.slate500};font-weight:500;font-size:13px;">${datasetLabel}</span>`, accent: BRAND.green })}
        </td>
      </tr>
    </table>

    ${wantsAIAnalysis ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:linear-gradient(135deg,#f5f3ff 0%,#eef2ff 100%);border:1px solid #ddd6fe;border-radius:12px;margin:0 0 22px 0;">
      <tr>
        <td style="padding:18px 20px;">
          <div style="font-size:11px;color:${BRAND.purple};font-weight:700;letter-spacing:0.6px;text-transform:uppercase;margin-bottom:6px;">&#10024; CAIP AI Analysis</div>
          <div style="font-size:14px;line-height:1.6;color:${BRAND.slate900};margin-bottom:14px;">
            One tap to generate a fresh AI-written summary of this month's figures, trends and benchmark position.
          </div>
          ${button('Generate my AI analysis', analysisLink, BRAND.purple)}
        </td>
      </tr>
    </table>

    <p style="margin:0 0 8px 0;font-size:13px;line-height:1.6;color:${BRAND.slate500};text-align:center;">
      Or just ${secondaryLink('view the data without AI analysis', practiceLink)}
    </p>
    ` : `
    ${button('View ' + datasetLabel + ' data', practiceLink)}

    <p style="margin:14px 0 0 0;font-size:12px;line-height:1.6;color:${BRAND.slate500};">
      Tip: in CAIP&nbsp;Analytics you can opt-in to AI-written summaries from the practice dashboard for a one-tap deep dive next month.
    </p>
    `}

    ${divider()}

    <p style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.slate500};">
      Data source: NHS England open data &middot; updated monthly. CAIP&nbsp;Analytics is for decision support only and does not constitute clinical advice.
    </p>
  `;

  return {
    subject: `${month} ${datasetLabel} data is now live for ${practiceName}`,
    html: layout({
      previewText: `${month} ${datasetLabel.toLowerCase()} data for ${practiceName} is ready to explore.`,
      bodyHtml: body,
      footerHtml: unsubscribeFooter({ appUrl, unsubscribeToken, email }),
      accentColor: BRAND.green,
      appUrl,
    }),
    text: `New ${datasetLabel} data for ${practiceName} (${odsCode})\n\nThe ${month} release has been published.\n\nView data: ${practiceLink}\n${wantsAIAnalysis ? `Generate AI analysis: ${analysisLink}\n` : ''}\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`,
  };
}

/* ------------------------------ News blast ----------------------------- */

export function newsBlastEmail({ appUrl, headline, newsBody, unsubscribeToken, email }) {
  const paragraphs = newsBody
    .split(/\n\n+/)
    .map(para => `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.7;color:${BRAND.slate700};">${para.replace(/\n/g, '<br>')}</p>`)
    .join('');

  const body = `
    <div style="font-size:13px;color:${BRAND.amber};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">&#128226; Platform update</div>
    <h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">${headline}</h1>

    ${paragraphs}

    <div style="margin-top:24px;">
      ${button('Open CAIP Analytics', appUrl)}
    </div>
  `;

  return {
    subject: headline,
    html: layout({
      previewText: headline,
      bodyHtml: body,
      footerHtml: unsubscribeFooter({ appUrl, unsubscribeToken, email }),
      accentColor: BRAND.amber,
      appUrl,
    }),
    text: `${headline}\n\n${newsBody}\n\nOpen CAIP Analytics: ${appUrl}\n\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`,
  };
}

/* ------------------------ Monthly update email ------------------------ */
/**
 * Single combined update email sent when a new month of NHS data lands.
 * Personalised by the subscriber's stored ODS code: the primary CTA opens
 * the National Demand & Capacity tool pre-loaded with their practice, and a
 * secondary CTA auto-generates a fresh AI analysis. Active news items from
 * caip.app are appended as a digest.
 *
 * @param {object} args
 * @param {string} args.appUrl
 * @param {string} args.month                 - e.g. "March 2026"
 * @param {string} args.practiceName          - subscriber's practice display name
 * @param {string} args.odsCode               - subscriber's ODS code
 * @param {Array<{headline:string,body:string}>} args.newsItems - active news, may be empty
 * @param {string} [args.unsubscribeToken]
 * @param {string} args.email                 - recipient
 */
export function monthlyUpdateEmail({
  appUrl,
  month,
  practiceName,
  odsCode,
  newsItems = [],
  unsubscribeToken,
  email,
}) {
  const hasPractice = !!odsCode;
  const safePracticeName = practiceName || odsCode || 'your practice';
  const practiceLink = hasPractice
    ? `${appUrl}/?practice=${encodeURIComponent(odsCode)}`
    : `${appUrl}/?dataSource=national`;
  const analysisLink = hasPractice ? `${practiceLink}&autoAnalyze=true` : null;

  const newsHtml = newsItems.length === 0 ? '' : `
    ${divider()}
    <div style="font-size:11px;color:${BRAND.amber};font-weight:700;letter-spacing:0.6px;text-transform:uppercase;margin-bottom:10px;">&#128226; Latest from caip.app</div>
    ${newsItems.map(item => `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-left:3px solid ${BRAND.amber};border-radius:8px;margin:0 0 10px 0;">
        <tr>
          <td style="padding:12px 14px;">
            <div style="font-size:14px;font-weight:700;color:${BRAND.slate900};line-height:1.4;">${escapeHtml(item.headline || '')}</div>
            <div style="margin-top:4px;font-size:13px;color:${BRAND.slate700};line-height:1.55;">${(item.body || '').split(/\n\n+/).map(p => escapeHtml(p).replace(/\n/g, '<br>')).join('<br><br>')}</div>
          </td>
        </tr>
      </table>
    `).join('')}
  `;

  const newsText = newsItems.length === 0 ? '' :
    '\n\nLatest from caip.app:\n' +
    newsItems.map(item => `- ${item.headline}\n  ${item.body.replace(/\n/g, '\n  ')}`).join('\n\n');

  const lead = hasPractice
    ? `The latest National Demand &amp; Capacity figures for <strong style="color:${BRAND.slate900};">${escapeHtml(safePracticeName)}</strong> are ready to explore &mdash; appointments, telephony, online consultations and workforce, all in one place.`
    : `The latest National Demand &amp; Capacity figures are ready to explore &mdash; appointments, telephony, online consultations and workforce, all in one place. We don&rsquo;t have a practice on file for your subscription, so this email links to the national tool. Add your practice next time you open the app to get a one-tap deep link straight to your dashboard.`;

  const tilesHtml = hasPractice ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px 0;">
      <tr>
        <td width="50%" style="padding:0 6px 8px 0;" valign="top">
          ${infoTile({ label: 'Practice', value: `${escapeHtml(safePracticeName)}<br><span style="color:${BRAND.slate500};font-weight:500;font-size:13px;">${escapeHtml(odsCode || '')}</span>`, accent: BRAND.blue })}
        </td>
        <td width="50%" style="padding:0 0 8px 6px;" valign="top">
          ${infoTile({ label: 'Data refreshed', value: `${month}<br><span style="color:${BRAND.slate500};font-weight:500;font-size:13px;">All datasets</span>`, accent: BRAND.green })}
        </td>
      </tr>
    </table>
  ` : `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px 0;">
      <tr>
        <td width="100%" style="padding:0 0 8px 0;" valign="top">
          ${infoTile({ label: 'Data refreshed', value: `${month}<br><span style="color:${BRAND.slate500};font-weight:500;font-size:13px;">All datasets</span>`, accent: BRAND.green })}
        </td>
      </tr>
    </table>
  `;

  const ctaLabel = hasPractice
    ? `Open ${escapeHtml(safePracticeName)} dashboard`
    : 'Open National Demand &amp; Capacity';

  const body = `
    <div style="font-size:13px;color:${BRAND.green};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">Data updated</div>
    <h1 style="margin:0 0 10px 0;font-size:26px;line-height:1.25;font-weight:700;color:${BRAND.slate900};">
      ${month} data is now live in CAIP&nbsp;Analytics
    </h1>
    <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      ${lead}
    </p>

    ${tilesHtml}

    <div style="margin:0 0 14px 0;">
      ${button(ctaLabel, practiceLink, BRAND.blue)}
    </div>

    ${analysisLink ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:linear-gradient(135deg,#f5f3ff 0%,#eef2ff 100%);border:1px solid #ddd6fe;border-radius:12px;margin:18px 0 4px 0;">
      <tr>
        <td style="padding:18px 20px;">
          <div style="font-size:11px;color:${BRAND.purple};font-weight:700;letter-spacing:0.6px;text-transform:uppercase;margin-bottom:6px;">&#10024; Instant AI analysis</div>
          <div style="font-size:14px;line-height:1.55;color:${BRAND.slate900};margin-bottom:12px;">
            One tap to generate a fresh AI-written summary of this month's figures, trends and benchmark position for your practice.
          </div>
          ${button('Generate my AI analysis', analysisLink, BRAND.purple)}
          <div style="margin-top:12px;font-size:11px;line-height:1.5;color:${BRAND.slate500};">
            Note: all CAIP AI analyses are reset when monthly data refreshes, so this will be a brand-new run on the latest figures.
          </div>
        </td>
      </tr>
    </table>
    ` : ''}

    ${newsHtml}
  `;

  const textParts = [
    `${month} data is now live in CAIP Analytics`,
    hasPractice
      ? `The latest National Demand & Capacity figures for ${safePracticeName} (${odsCode}) are ready.`
      : `The latest National Demand & Capacity figures are ready. (We don't have a practice on file for your subscription — this email links to the national tool.)`,
    `${hasPractice ? 'Open dashboard' : 'Open National Demand & Capacity'}: ${practiceLink}`,
  ];
  if (analysisLink) {
    textParts.push(`Generate AI analysis: ${analysisLink}`);
    textParts.push(`(All CAIP AI analyses reset when monthly data refreshes.)`);
  }
  const textBody = textParts.join('\n\n') + newsText +
    (unsubscribeToken && email
      ? `\n\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`
      : '');

  const subject = hasPractice
    ? `${month} data is live for ${safePracticeName}`
    : `${month} data is live in CAIP Analytics`;
  const previewText = hasPractice
    ? `${month} data for ${safePracticeName} is ready to explore in CAIP Analytics.`
    : `${month} data is ready to explore in CAIP Analytics.`;

  return {
    subject,
    html: layout({
      previewText,
      bodyHtml: body,
      footerHtml: unsubscribeToken && email ? unsubscribeFooter({ appUrl, unsubscribeToken, email }) : '',
      accentColor: BRAND.green,
      appUrl,
    }),
    text: textBody,
  };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Turn admin-authored plain text into paragraphs. Escaped first, so an admin
 * pasting an ampersand or angle bracket cannot break the markup.
 */
function textToParagraphs(raw, { size = 15, color = BRAND.slate700 } = {}) {
  return String(raw || '')
    .split(/\n\n+/)
    .map(para => para.trim())
    .filter(Boolean)
    .map(para =>
      `<p style="margin:0 0 14px 0;font-size:${size}px;line-height:1.7;color:${color};">${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/* --------------------------- CAIP.app Update --------------------------- */
/**
 * Free-text broadcast written in the admin panel, badged as a "CAIP.app
 * Update". Same shell, branding and footer as every other subscriber email —
 * only the body copy is authored by hand.
 *
 * @param {object} args
 * @param {string} args.appUrl
 * @param {string} args.heading      - headline shown at the top of the card
 * @param {string} args.bodyText     - plain text; blank lines separate paragraphs
 * @param {string} [args.ctaLabel]   - optional button label
 * @param {string} [args.ctaUrl]     - optional button target (defaults to appUrl)
 * @param {string} [args.subject]    - overrides the subject line
 * @param {string} [args.unsubscribeToken]
 * @param {string} args.email
 */
export function customUpdateEmail({
  appUrl,
  heading,
  bodyText,
  ctaLabel,
  ctaUrl,
  subject,
  unsubscribeToken,
  email,
}) {
  const safeHeading = String(heading || 'An update from CAIP.app').trim();
  const resolvedCtaUrl = (ctaUrl || appUrl || '').trim() || appUrl;
  const resolvedCtaLabel = (ctaLabel || '').trim();

  const body = `
    <div style="font-size:13px;color:${BRAND.brand};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">&#128233; CAIP.app Update</div>
    <h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">${escapeHtml(safeHeading)}</h1>

    ${textToParagraphs(bodyText)}

    ${resolvedCtaLabel ? `<div style="margin-top:24px;">${button(resolvedCtaLabel, resolvedCtaUrl, BRAND.blue)}</div>` : ''}
  `;

  const textCta = resolvedCtaLabel ? `\n\n${resolvedCtaLabel}: ${resolvedCtaUrl}` : `\n\nOpen CAIP Analytics: ${appUrl}`;

  return {
    subject: (subject || '').trim() || `CAIP.app Update — ${safeHeading}`,
    html: layout({
      previewText: safeHeading,
      bodyHtml: body,
      footerHtml: unsubscribeToken && email ? unsubscribeFooter({ appUrl, unsubscribeToken, email }) : '',
      accentColor: BRAND.blue,
      appUrl,
    }),
    text: `CAIP.app Update — ${safeHeading}\n\n${String(bodyText || '').trim()}${textCta}` +
      (unsubscribeToken && email
        ? `\n\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`
        : ''),
  };
}

/* ----------------------- News-only digest email ------------------------ */
/**
 * A round-up of hand-picked news items, for when several useful items have
 * been published and subscribers should hear about them outside the monthly
 * data cycle.
 *
 * @param {object} args
 * @param {string} args.appUrl
 * @param {Array<{headline:string, body:string}>} args.newsItems - the selected items
 * @param {string} [args.heading]  - headline above the list
 * @param {string} [args.intro]    - optional lead paragraph(s), plain text
 * @param {string} [args.subject]  - overrides the subject line
 * @param {string} [args.unsubscribeToken]
 * @param {string} args.email
 */
export function newsDigestEmail({
  appUrl,
  newsItems = [],
  heading,
  intro,
  subject,
  unsubscribeToken,
  email,
}) {
  const safeHeading = String(heading || "What's new on CAIP.app").trim();

  const itemsHtml = newsItems.map(item => `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-left:3px solid ${BRAND.amber};border-radius:8px;margin:0 0 12px 0;">
      <tr>
        <td style="padding:14px 16px;">
          <div style="font-size:15px;font-weight:700;color:${BRAND.slate900};line-height:1.4;">${escapeHtml(item.headline || '')}</div>
          <div style="margin-top:6px;font-size:14px;color:${BRAND.slate700};line-height:1.6;">${(item.body || '')
            .split(/\n\n+/)
            .map(p => escapeHtml(p.trim()).replace(/\n/g, '<br>'))
            .filter(Boolean)
            .join('<br><br>')}</div>
        </td>
      </tr>
    </table>
  `).join('');

  const body = `
    <div style="font-size:13px;color:${BRAND.amber};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">&#128226; CAIP.app News</div>
    <h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">${escapeHtml(safeHeading)}</h1>

    ${intro ? textToParagraphs(intro) : ''}

    ${itemsHtml}

    <div style="margin-top:22px;">
      ${button('Open CAIP Analytics', appUrl, BRAND.blue)}
    </div>
  `;

  const textItems = newsItems
    .map(item => `- ${item.headline}\n  ${String(item.body || '').replace(/\n/g, '\n  ')}`)
    .join('\n\n');

  return {
    subject: (subject || '').trim() || safeHeading,
    html: layout({
      previewText: newsItems[0]?.headline || safeHeading,
      bodyHtml: body,
      footerHtml: unsubscribeToken && email ? unsubscribeFooter({ appUrl, unsubscribeToken, email }) : '',
      accentColor: BRAND.amber,
      appUrl,
    }),
    text: `${safeHeading}\n\n${intro ? `${String(intro).trim()}\n\n` : ''}${textItems}\n\nOpen CAIP Analytics: ${appUrl}` +
      (unsubscribeToken && email
        ? `\n\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`
        : ''),
  };
}

/* -------------------- All-data release digest -------------------------- */

export function allDataReleaseEmail({ appUrl, dataset, month, unsubscribeToken, email }) {
  const datasetLabel = DATASET_LABELS[dataset] || dataset;
  const descriptor = DATASET_DESCRIPTORS[dataset] || 'the latest national figures';

  const body = `
    <div style="font-size:13px;color:${BRAND.aqua};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">National release</div>
    <h1 style="margin:0 0 14px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">
      ${month} ${datasetLabel} data has been published
    </h1>
    <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:${BRAND.slate700};">
      NHS England has released the latest ${datasetLabel.toLowerCase()} dataset. CAIP&nbsp;Analytics is updated with ${month} figures and ready to explore &mdash; including ${descriptor}.
    </p>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px 0;">
      <tr>
        <td width="50%" style="padding:0 6px 0 0;" valign="top">
          ${infoTile({ label: 'Dataset', value: datasetLabel, accent: BRAND.aqua })}
        </td>
        <td width="50%" style="padding:0 0 0 6px;" valign="top">
          ${infoTile({ label: 'Coverage', value: month, accent: BRAND.blue })}
        </td>
      </tr>
    </table>

    ${button('Open CAIP Analytics', appUrl)}

    ${divider()}

    <p style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.slate500};">
      Want practice-specific alerts instead of every release? Open the app, find your practice and tap the bell icon to subscribe just to that one.
    </p>
  `;

  return {
    subject: `${month} ${datasetLabel} data released`,
    html: layout({
      previewText: `${month} ${datasetLabel} data is live in CAIP Analytics.`,
      bodyHtml: body,
      footerHtml: unsubscribeFooter({ appUrl, unsubscribeToken, email }),
      accentColor: BRAND.aqua,
      appUrl,
    }),
    text: `${month} ${datasetLabel} data has been released.\n\nExplore in CAIP Analytics: ${appUrl}\n\nUnsubscribe: ${appUrl}/?unsubscribe=${unsubscribeToken}&email=${encodeURIComponent(email)}`,
  };
}

// Shared with analysisEmail.js so every CAIP email uses one shell and palette.
export { BRAND, FONT, button, escapeHtml, layout };
