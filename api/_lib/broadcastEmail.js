// Turns an email written in the admin editor into HTML and plain text.
//
// The editor's preview and the send API both call this module, so what an
// administrator sees is what subscribers get. It must stay free of Node-only
// imports. The editor's document is JSON; only the block types, marks and
// addresses listed here can reach an email, and all text is escaped.
import { BRAND, escapeHtml, layout, unsubscribeFooter } from './emailTemplates.js';

/** Room for content inside the 600px card, after its padding and border. */
export const CONTENT_WIDTH = 534;
const MAX_EMAIL_CHARS = 200_000;
const MAX_NEWS_ITEMS = 20;

export const LABELS = {
  update: { text: 'CAIP.app Update', icon: '&#128233;', color: BRAND.brand, accent: BRAND.blue },
  news: { text: 'CAIP.app News', icon: '&#128226;', color: '#a55b00', accent: BRAND.amber },
};
export const TEXT_COLORS = { blue: '#005eb8', green: '#007f3b', red: '#b42318', amber: '#a55b00', grey: '#64748b' };
export const BUTTON_TONES = {
  blue: { background: '#005eb8', text: '#ffffff', border: '#005eb8' },
  navy: { background: '#003087', text: '#ffffff', border: '#003087' },
  green: { background: '#007f3b', text: '#ffffff', border: '#007f3b' },
  outline: { background: '#ffffff', text: '#005eb8', border: '#005eb8' },
};
export const BOX_TONES = {
  blue: { background: '#eff6ff', border: '#0065f8' },
  green: { background: '#ecfdf5', border: '#009639' },
  amber: { background: '#fffbeb', border: '#ed8b00' },
  grey: { background: '#f8fafc', border: '#94a3b8' },
};
export const PICTURE_SIZES = { small: 200, medium: 340, full: CONTENT_WIDTH };
const SIDE_PICTURE = 196;
const SIDE_GAP = 18;

const pick = (options, key, fallback) => (Object.hasOwn(options, key) ? options[key] : options[fallback]);
const alignment = (value) => (['center', 'right'].includes(value) ? value : 'left');
const children = (node) => (Array.isArray(node?.content) ? node.content : []);
const plain = (value) => String(value ?? '').trim();

/**
 * A safe, absolute link, or '' when the text isn't one. Accepts what people
 * type: a full address, "caip.app/qof-compass", a CAIP path or an email address.
 */
export function linkUrl(value, appUrl = 'https://caip.app') {
  const raw = plain(value);
  if (!raw || /\s/.test(raw)) return '';
  if (/^\/(?!\/)/.test(raw)) return `${appUrl}${raw}`;
  if (/^(mailto:|tel:)./i.test(raw)) return raw;
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(raw)) return `mailto:${raw}`;
  const candidate = /^https?:\/\//i.test(raw) ? raw : /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:].*)?$/i.test(raw) ? `https://${raw}` : '';
  try {
    const url = new URL(candidate);
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.href : '';
  } catch {
    return '';
  }
}

/** The absolute address of a picture: one stored by CAIP, or any https address. */
export function pictureUrl(value, appUrl = 'https://caip.app') {
  const raw = plain(value);
  if (/^\/email\/[a-z0-9-]+\.(png|jpg|gif)$/.test(raw) || /^\/api\/email-image\?id=[0-9a-f]{32}$/.test(raw)) return `${appUrl}${raw}`;
  if (!/^https:\/\/\S+$/i.test(raw)) return '';
  return linkUrl(raw);
}

/** Every node in the document, in reading order. */
function* walk(node) {
  yield node;
  for (const child of children(node)) yield* walk(child);
}

export const newsIdsIn = (doc) => [...walk(doc)].filter((node) => node?.type === 'newsItem').map((node) => plain(node.attrs?.newsId)).filter(Boolean);
export const picturesIn = (doc) => [...walk(doc)].filter((node) => node?.type === 'picture' || node?.type === 'pictureText');
const textIn = (node) => [...walk(node)].map((item) => (item?.type === 'text' ? item.text : '')).join('');

/** Something the administrator can put right. The message is shown as it is. */
export class EmailError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'EmailError';
    this.status = status;
  }
}

/** The fields an email is made of. Anything else in the request is dropped. */
export function readEmail(value) {
  const source = value && typeof value === 'object' ? value : {};
  const doc = source.doc?.type === 'doc' && Array.isArray(source.doc.content) ? source.doc : { type: 'doc', content: [] };
  if (JSON.stringify(doc).length > MAX_EMAIL_CHARS) throw new EmailError('This email is too long.');
  return {
    label: Object.hasOwn(LABELS, source.label) ? source.label : 'update',
    heading: plain(source.heading).slice(0, 200),
    subject: plain(source.subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
    previewText: plain(source.previewText).slice(0, 200),
    doc,
  };
}

/** What subscribers see as the subject when the administrator leaves it blank. */
export const subjectFor = (email) => plain(email.subject) || (email.label === 'news'
  ? plain(email.heading)
  : `${LABELS.update.text} — ${plain(email.heading)}`);

/**
 * What still needs attention. `error` stops the email being sent; `warning`
 * doesn't. `news` maps the ids of the news items that exist to the items.
 */
export function emailProblems(email, { news } = {}) {
  const problems = [];
  const error = (text) => problems.push({ level: 'error', text });
  const warning = (text) => problems.push({ level: 'warning', text });
  const nodes = [...walk(email.doc)];
  const pictures = picturesIn(email.doc);

  if (!plain(email.heading)) error('Add a headline.');
  if (!textIn(email.doc).trim() && !nodes.some((node) => ['picture', 'pictureText', 'newsItem'].includes(node?.type))) error('Write something in the email.');
  if (pictures.some((node) => !pictureUrl(node.attrs?.src))) error('One picture hasn’t loaded. Choose it again or remove it.');
  if (pictures.some((node) => plain(node.attrs?.href) && !linkUrl(node.attrs.href))) error('A picture’s link isn’t a web address.');

  const buttons = nodes.filter((node) => node?.type === 'emailButton');
  if (buttons.some((node) => !plain(node.attrs?.label))) error('A button has no words on it.');
  if (buttons.some((node) => !linkUrl(node.attrs?.href))) error('A button has no link, or its link isn’t a web address.');
  if (nodes.some((node) => (node?.marks || []).some((mark) => mark?.type === 'link' && !linkUrl(mark.attrs?.href)))) error('Some linked words don’t have a proper web address.');

  const newsIds = newsIdsIn(email.doc);
  if (newsIds.length > MAX_NEWS_ITEMS) error(`Use no more than ${MAX_NEWS_ITEMS} news items.`);
  if (news && newsIds.some((id) => !news.has(id))) error('A news item in this email has been deleted. Remove it.');

  const undescribed = pictures.filter((node) => !plain(node.attrs?.alt)).length;
  if (undescribed) warning(`${undescribed === 1 ? 'One picture has' : `${undescribed} pictures have`} no description. Many NHS inboxes hide pictures at first and show the description instead.`);
  if (subjectFor(email).length > 70) warning('The subject is long, so phones will cut it short.');
  return problems;
}

/* -------------------------------- Email HTML ------------------------------- */

const TEXT = `font-size:15px;line-height:1.7;color:${BRAND.slate700};`;

function inlineHtml(node, context) {
  return children(node).map((item) => {
    if (item?.type === 'hardBreak') return '<br>';
    if (item?.type !== 'text') return '';
    const marks = Object.fromEntries((item.marks || []).map((mark) => [mark?.type, mark?.attrs || {}]));
    let html = escapeHtml(item.text);
    if (marks.bold) html = `<strong>${html}</strong>`;
    if (marks.italic) html = `<em>${html}</em>`;
    if (marks.underline) html = `<u>${html}</u>`;
    const color = Object.values(TEXT_COLORS).find((value) => value === plain(marks.textStyle?.color).toLowerCase());
    const href = marks.link && linkUrl(marks.link.href, context.appUrl);
    if (href) return `<a href="${escapeHtml(href)}" target="_blank" style="color:${color || BRAND.blue};text-decoration:underline;">${html}</a>`;
    return color ? `<span style="color:${color};">${html}</span>` : html;
  }).join('');
}

function listHtml(node, context, nested = false) {
  const tag = node.type === 'orderedList' ? 'ol' : 'ul';
  const items = children(node).map((item) => {
    const parts = children(item).map((part, index) => {
      if (part?.type === 'bulletList' || part?.type === 'orderedList') return listHtml(part, context, true);
      return part?.type === 'paragraph' ? `${index ? '<br>' : ''}${inlineHtml(part, context)}` : '';
    });
    return `<li style="margin:0 0 6px 0;${TEXT}">${parts.join('')}</li>`;
  });
  return `<${tag} style="margin:${nested ? '6px 0 0 0' : '0 0 14px 0'};padding:0 0 0 24px;">${items.join('')}</${tag}>`;
}

/** The picture itself, linked if it has a link. `width` is the most room it may take. */
function imageHtml(attrs, width, { appUrl }) {
  const src = pictureUrl(attrs?.src, appUrl);
  if (!src) return '';
  const natural = Number(attrs.naturalWidth) || width;
  const shown = Math.min(width, Math.max(1, Math.round(natural)));
  const frame = attrs.frame ? `border:1px solid ${BRAND.slate200};` : 'border:0;';
  const image = `<img src="${escapeHtml(src)}" width="${shown}" alt="${escapeHtml(attrs.alt)}" style="display:inline-block;vertical-align:top;box-sizing:border-box;width:${shown}px;max-width:100%;height:auto;${frame}border-radius:10px;font-size:14px;line-height:1.5;color:${BRAND.slate700};" />`;
  const href = linkUrl(attrs.href, appUrl);
  return href ? `<a href="${escapeHtml(href)}" target="_blank" style="text-decoration:none;">${image}</a>` : image;
}

const captionHtml = (attrs) => (plain(attrs?.caption)
  ? `<div style="margin-top:8px;font-size:13px;line-height:1.5;color:${BRAND.slate500};">${escapeHtml(plain(attrs.caption))}</div>` : '');

const row = (cell) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cell}</tr></table>`;

function buttonHtml(attrs, { appUrl }) {
  const tone = pick(BUTTON_TONES, attrs?.tone, 'blue');
  const label = escapeHtml(plain(attrs?.label));
  const href = linkUrl(attrs?.href, appUrl);
  if (!label || !href) return '';
  return row(`<td align="${alignment(attrs.align)}" style="padding:6px 0 20px 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${tone.background}" style="border-radius:10px;background:${tone.background};border:1px solid ${tone.border};"><a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:14px;line-height:1.4;font-weight:700;color:${tone.text};text-decoration:none;border-radius:10px;">${label} &nbsp;&rarr;</a></td></tr></table></td>`);
}

/** Two columns that stack on a phone. Outlook on Windows gets a real table instead. */
function pictureTextHtml(node, context) {
  const wide = CONTENT_WIDTH - SIDE_PICTURE - SIDE_GAP;
  const right = node.attrs?.side === 'right';
  const column = (html, width) => `<div style="display:inline-block;width:100%;max-width:${width}px;vertical-align:top;font-size:15px;">${html}</div>`;
  const picture = column(`<div style="padding:4px ${right ? 0 : SIDE_GAP}px 14px ${right ? SIDE_GAP : 0}px;">${imageHtml(node.attrs, SIDE_PICTURE, context)}</div>`, SIDE_PICTURE + SIDE_GAP);
  const text = column(blocksHtml(children(node), context), wide);
  const columns = right ? [[text, wide], [picture, SIDE_PICTURE + SIDE_GAP]] : [[picture, SIDE_PICTURE + SIDE_GAP], [text, wide]];
  return `<div style="font-size:0;padding-bottom:6px;"><!--[if mso]><table role="presentation" width="${CONTENT_WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td width="${columns[0][1]}" valign="top"><![endif]-->${columns[0][0]}<!--[if mso]></td><td width="${columns[1][1]}" valign="top"><![endif]-->${columns[1][0]}<!--[if mso]></td></tr></table><![endif]--></div>`;
}

function newsHtml(item) {
  const body = plain(item.body).split(/\n\n+/).map((part) => escapeHtml(part.trim()).replace(/\n/g, '<br>')).filter(Boolean).join('<br><br>');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-left:3px solid ${BRAND.amber};border-radius:8px;margin:0 0 14px 0;"><tr><td style="padding:14px 16px;">
<div style="font-size:15px;font-weight:700;color:${BRAND.slate900};line-height:1.4;">${escapeHtml(plain(item.headline))}</div>
${body ? `<div style="margin-top:6px;font-size:14px;color:${BRAND.slate700};line-height:1.6;">${body}</div>` : ''}</td></tr></table>`;
}

function blockHtml(node, context) {
  const align = alignment(node?.attrs?.textAlign);
  switch (node?.type) {
    case 'paragraph': {
      const inner = inlineHtml(node, context);
      return inner ? `<p style="margin:0 0 14px 0;${TEXT}text-align:${align};">${inner}</p>` : '<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>';
    }
    case 'heading': {
      const big = Number(node.attrs?.level) !== 3;
      const inner = inlineHtml(node, context);
      return inner && `<h${big ? 2 : 3} style="margin:${big ? '10px 0 10px 0' : '6px 0 6px 0'};font-size:${big ? 19 : 16}px;line-height:1.35;font-weight:700;color:${BRAND.slate900};text-align:${align};">${inner}</h${big ? 2 : 3}>`;
    }
    case 'bulletList':
    case 'orderedList':
      return listHtml(node, context);
    case 'horizontalRule':
      return `<div style="height:1px;background:${BRAND.slate200};line-height:1px;font-size:0;margin:10px 0 24px 0;">&nbsp;</div>`;
    case 'picture': {
      const image = imageHtml(node.attrs, pick(PICTURE_SIZES, node.attrs?.size, 'full'), context);
      return image && row(`<td align="${alignment(node.attrs?.align)}" style="padding:4px 0 18px 0;">${image}${captionHtml(node.attrs)}</td>`);
    }
    case 'pictureText':
      return pictureTextHtml(node, context);
    case 'emailButton':
      return buttonHtml(node.attrs, context);
    case 'box': {
      const tone = pick(BOX_TONES, node.attrs?.tone, 'blue');
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${tone.background}" style="background:${tone.background};border-left:4px solid ${tone.border};border-radius:8px;margin:4px 0 18px 0;"><tr><td style="padding:16px 18px 4px 18px;">${blocksHtml(children(node), context)}</td></tr></table>`;
    }
    case 'newsItem': {
      const item = context.news?.get(plain(node.attrs?.newsId));
      return item ? newsHtml(item) : '';
    }
    default:
      return '';
  }
}

const isBlank = (node) => node?.type === 'paragraph' && !textIn(node).trim();

function blocksHtml(nodes, context) {
  const start = nodes.findIndex((node) => !isBlank(node));
  if (start < 0) return '';
  return nodes.slice(start, nodes.findLastIndex((node) => !isBlank(node)) + 1).map((node) => blockHtml(node, context)).join('\n');
}

/* -------------------------------- Plain text ------------------------------- */

function inlineText(node, appUrl) {
  return children(node).map((item) => {
    if (item?.type === 'hardBreak') return '\n';
    if (item?.type !== 'text') return '';
    const link = (item.marks || []).find((mark) => mark?.type === 'link');
    const href = link && linkUrl(link.attrs?.href, appUrl);
    return href && href !== item.text ? `${item.text} (${href})` : item.text;
  }).join('');
}

function blockText(node, context, indent = '') {
  const { appUrl } = context;
  switch (node?.type) {
    case 'paragraph':
    case 'heading':
      return inlineText(node, appUrl);
    case 'bulletList':
    case 'orderedList':
      return children(node).map((item, index) => {
        const mark = node.type === 'orderedList' ? `${index + 1}.` : '-';
        return `${indent}${mark} ${children(item).map((part) => blockText(part, context, `${indent}  `)).join('\n')}`;
      }).join('\n');
    case 'horizontalRule':
      return '----------';
    case 'picture':
    case 'pictureText': {
      const about = [plain(node.attrs?.alt) && `[Picture: ${plain(node.attrs.alt)}]`, plain(node.attrs?.caption), linkUrl(node.attrs?.href, appUrl)].filter(Boolean).join('\n');
      return [about, blocksText(children(node), context)].filter(Boolean).join('\n\n');
    }
    case 'emailButton': {
      const href = linkUrl(node.attrs?.href, appUrl);
      return href && `${plain(node.attrs?.label)}: ${href}`;
    }
    case 'box':
      return blocksText(children(node), context);
    case 'newsItem': {
      const item = context.news?.get(plain(node.attrs?.newsId));
      return item ? `${plain(item.headline)}\n${plain(item.body)}`.trim() : '';
    }
    default:
      return '';
  }
}

const blocksText = (nodes, context) => nodes.map((node) => blockText(node, context)).filter((text) => text.trim()).join('\n\n');

/**
 * The finished email.
 * @param {object} args
 * @param {object} args.email   what the administrator wrote (see readEmail)
 * @param {Map} [args.news]     news items by id
 * @param {string} args.appUrl  where CAIP is served; pictures and links use it
 * @param {string} [args.to]    the subscriber's address, for the unsubscribe link
 * @param {string} [args.unsubscribeToken]
 */
export function broadcastEmail({ email, news, appUrl, to, unsubscribeToken }) {
  const context = { appUrl, news };
  const label = LABELS[email.label] || LABELS.update;
  const canUnsubscribe = Boolean(unsubscribeToken && to);
  const bodyHtml = `
    <div style="font-size:13px;color:${label.color};font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">${label.icon} ${label.text}</div>
    <h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;font-weight:700;color:${BRAND.slate900};">${escapeHtml(email.heading)}</h1>
    ${blocksHtml(children(email.doc), context)}`;
  const text = [email.heading, blocksText(children(email.doc), context), `CAIP Analytics: ${appUrl}`,
    canUnsubscribe && `Unsubscribe: ${appUrl}/?unsubscribe=${encodeURIComponent(unsubscribeToken)}&email=${encodeURIComponent(to)}`];
  return {
    subject: subjectFor(email),
    html: layout({
      previewText: escapeHtml(email.previewText || email.heading),
      bodyHtml,
      footerHtml: canUnsubscribe ? unsubscribeFooter({ appUrl, unsubscribeToken, email: to }) : '',
      accentColor: label.accent,
      appUrl,
    }),
    text: text.filter(Boolean).join('\n\n'),
  };
}
