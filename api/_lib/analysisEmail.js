// Branded email version of the CAIP Analysis report.
//
// Sections, finding boundaries and which figure belongs to which finding all come
// from src/utils/nationalAnalysisPresentation.js, the module the on-page report
// uses, so the two cannot drift apart. Only the markup differs: mail clients
// need tables and inline styles, and the percentile charts are drawn as table
// bars because Outlook and Gmail do not render SVG.

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import {
  formatEvidenceChange,
  formatEvidenceValue,
  matchAnalysisEvidence,
  parseAnalysisSections,
  remarkAnalysisFindings,
  restoreAnalysisEvidence,
} from '../../src/utils/nationalAnalysisPresentation.js';
import { BRAND, FONT, button, escapeHtml, layout } from './emailTemplates.js';

const parser = unified().use(remarkParse).use(remarkGfm);

// Report palette, matching src/components/analysis/national-analysis.css.
const INDIGO = '#4338ca';
const INK = BRAND.slate900;
const BODY = BRAND.slate700;
const MUTED = BRAND.slate500;
const RULE = '#edf0f4';

// The report is wider than the 600px subscriber emails so that, as on the page,
// figures can sit beside the findings they support. At 880px a finding inside a
// section list has 744px to work with, which holds both columns below.
const EMAIL_WIDTH = 880;
const PROSE_COLUMN_WIDTH = 440;
const FIGURE_COLUMN_WIDTH = 280;
// Findings without figures keep a readable measure, like the page's 80ch cap.
const PROSE_MAX_WIDTH = 680;
// Three contents tiles across the 814px body: two carry a 10px gap, the last none.
const CONTENTS_TILE_WIDTH = 264;
const CONTENTS_GAP = 10;

// The lucide icons used on the page cannot travel in an email, so each section
// tile carries a text glyph that every mail client's fonts include.
const SECTION_STYLES = {
  strengths: { accent: '#047857', tint: '#ecfdf5', glyph: '&#10003;' },
  improvement: { accent: '#b45309', tint: '#fffbeb', glyph: '&#8599;' },
  actions: { accent: INDIGO, tint: '#eef2ff', glyph: '&#8594;' },
  overview: { accent: '#475569', tint: BRAND.slate100, glyph: '&#10022;' },
};

// The analysis text is model output held in a publicly writable collection, so
// only links to NHS, GOV.UK and CAIP pages stay clickable. Any other link keeps
// its words but loses its address.
const TRUSTED_LINK_HOST = /(?:^|\.)(?:nhs\.uk|nhs\.net|gov\.uk|caip\.app)$/i;

// Raw HTML and reference definitions render nothing, as with react-markdown.
const SILENT_NODES = new Set(['html', 'definition']);

function trustedHref(url) {
  try {
    const parsed = new URL(String(url || ''));
    return parsed.protocol === 'https:' && TRUSTED_LINK_HOST.test(parsed.hostname) ? parsed.href : null;
  } catch {
    return null;
  }
}

function clean(value, maxLength) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function ordinal(value) {
  const rounded = Math.round(value);
  const mod100 = rounded % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[rounded % 10] || 'th');
  return `${rounded}${suffix}`;
}

function formatValue(metric) {
  return metric.value.toLocaleString('en-GB', {
    minimumFractionDigits: metric.decimals,
    maximumFractionDigits: metric.decimals,
  });
}

function formatDate(value) {
  const date = typeof value?.toDate === 'function' ? value.toDate() : value instanceof Date ? value : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' });
}

const spacer = height => `<div style="height:${height}px;line-height:${height}px;font-size:0;">&nbsp;</div>`;

const msoOnly = html => `<!--[if mso]>${html}<![endif]-->`;

/**
 * Columns that sit side by side when the email is wide enough and wrap onto
 * their own lines on a phone, with no media queries. Outlook for Windows
 * ignores inline-block, so it gets a ghost table with the same widths. Each
 * column's padding sits inside its width, so gaps never push a column over.
 */
function hybridColumns(columns) {
  const cells = columns.map(({ width, padding = '0', html }) => (
    `${msoOnly(`<td width="${width}" valign="top">`)}`
    + `<div style="display:inline-block;width:100%;max-width:${width}px;vertical-align:top;">`
    + `<div style="padding:${padding};">${html}</div></div>`
    + `${msoOnly('</td>')}`
  )).join('');
  return `${msoOnly('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>')}${cells}${msoOnly('</tr></table>')}`;
}

const definitionKey = identifier => String(identifier || '').toLowerCase();

function collectDefinitions(tree) {
  const definitions = new Map();
  for (const node of tree.children) {
    if (node.type === 'definition') definitions.set(definitionKey(node.identifier), node.url);
  }
  return definitions;
}

function evidenceForFinding(node, ctx) {
  const aside = node.children.find(child => child.type === 'analysisEvidence');
  const keys = String(aside?.data?.hProperties?.['data-metric-keys'] || '').split(',');
  return ctx.evidence.filter(metric => keys.includes(metric.key));
}

/* ------------------------------ HTML rendering ------------------------------ */

function inlineHtml(nodes, ctx) {
  return (nodes || []).map(node => {
    switch (node.type) {
      case 'text':
        return escapeHtml(node.value);
      case 'strong':
        return `<strong style="font-weight:700;color:${INK};">${inlineHtml(node.children, ctx)}</strong>`;
      case 'emphasis':
        return `<em style="font-style:italic;">${inlineHtml(node.children, ctx)}</em>`;
      case 'delete':
        return `<s>${inlineHtml(node.children, ctx)}</s>`;
      case 'inlineCode':
        return `<code style="font-family:Consolas,Menlo,monospace;font-size:13px;background:${BRAND.slate100};border-radius:4px;padding:1px 4px;">${escapeHtml(node.value)}</code>`;
      case 'break':
        return '<br>';
      case 'link':
      case 'linkReference': {
        const href = trustedHref(node.type === 'link' ? node.url : ctx.definitions.get(definitionKey(node.identifier)));
        const label = inlineHtml(node.children, ctx);
        return href
          ? `<a href="${escapeHtml(href)}" target="_blank" style="color:${INDIGO};text-decoration:underline;">${label}</a>`
          : label;
      }
      case 'image':
      case 'imageReference':
        return escapeHtml(node.alt);
      case 'footnoteReference':
        return `<sup style="font-size:11px;line-height:0;">[${escapeHtml(node.label || node.identifier)}]</sup>`;
      case 'html':
        return '';
      default:
        return node.children ? inlineHtml(node.children, ctx) : escapeHtml(node.value);
    }
  }).join('');
}

function listHtml(node, ctx, last) {
  const tag = node.ordered ? 'ol' : 'ul';
  const start = node.ordered && node.start > 1 ? ` start="${node.start}"` : '';
  const items = node.children.map(item => {
    const checkbox = typeof item.checked === 'boolean' ? (item.checked ? '&#9745; ' : '&#9744; ') : '';
    // The li colour styles the marker; the inner div restores the body colour.
    return `<li style="margin:6px 0 0 0;padding:0 0 0 4px;color:${BRAND.slate400};"><div style="color:${BODY};">${checkbox}${blocksHtml(item.children, ctx, { tight: !node.spread && !item.spread })}</div></li>`;
  }).join('');
  return `<${tag}${start} style="margin:10px 0 ${last ? 0 : 12}px 0;padding:0 0 0 22px;">${items}</${tag}>`;
}

function tableHtml(node, ctx, last) {
  const align = node.align || [];
  const lastRow = node.children.length - 1;
  const rows = node.children.map((row, rowIndex) => {
    const cells = row.children.map((cell, cellIndex) => {
      const tag = rowIndex === 0 ? 'th' : 'td';
      const textAlign = align[cellIndex] || 'left';
      const tone = rowIndex === 0 ? `background:${BRAND.slate50};font-weight:700;color:${INK};` : `color:${BODY};`;
      const rule = rowIndex === lastRow ? '' : `border-bottom:1px solid ${BRAND.slate200};`;
      return `<${tag} align="${textAlign}" style="padding:10px 12px;text-align:${textAlign};vertical-align:top;${rule}${tone}">${inlineHtml(cell.children, ctx)}</${tag}>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return `<div style="overflow-x:auto;margin:16px 0 ${last ? 0 : 16}px 0;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border:1px solid ${BRAND.slate200};border-radius:10px;font-size:13px;line-height:1.5;">${rows}</table></div>`;
}

function blockHtml(node, ctx, { last = false, first = false, tight = false } = {}) {
  const gap = last ? 0 : 12;
  switch (node.type) {
    case 'paragraph':
      // Tight list items carry bare text, exactly as react-markdown renders them.
      return tight
        ? inlineHtml(node.children, ctx)
        : `<p style="margin:0 0 ${gap}px 0;font-size:15px;line-height:1.7;color:${BODY};">${inlineHtml(node.children, ctx)}</p>`;
    case 'heading':
      // Section titles own the hierarchy, so headings inside are subheadings.
      return `<h4 style="margin:${first ? 0 : 18}px 0 6px 0;font-size:15px;line-height:1.5;font-weight:700;color:${INK};">${inlineHtml(node.children, ctx)}</h4>`;
    case 'list':
      return listHtml(node, ctx, last);
    case 'blockquote':
      return `<blockquote style="margin:0 0 ${gap}px 0;padding:0 0 0 16px;border-left:3px solid #cbd5e1;color:#475569;">${blocksHtml(node.children, ctx)}</blockquote>`;
    case 'code':
      return `<pre style="margin:0 0 ${gap}px 0;padding:14px;background:${BRAND.slate50};border-radius:8px;font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:${INK};">${escapeHtml(node.value)}</pre>`;
    case 'thematicBreak':
      return `<div style="height:1px;background:${BRAND.slate200};line-height:1px;font-size:0;margin:18px 0;">&nbsp;</div>`;
    case 'table':
      return tableHtml(node, ctx, last);
    case 'footnoteDefinition':
      return `<div style="margin:12px 0 0 0;font-size:12px;line-height:1.6;color:${MUTED};"><sup>[${escapeHtml(node.label || node.identifier)}]</sup> ${blocksHtml(node.children, ctx, { tight: true })}</div>`;
    default:
      return node.children ? blocksHtml(node.children, ctx, { tight }) : '';
  }
}

function blocksHtml(nodes, ctx, { tight = false } = {}) {
  const visible = (nodes || []).filter(node => !SILENT_NODES.has(node.type));
  return visible.map((node, index) => blockHtml(node, ctx, {
    first: index === 0,
    last: index === visible.length - 1,
    tight,
  })).join('');
}

function evidenceCardHtml(metric, month) {
  const percentile = metric.percentile;
  const cell = (color, width) => `<td${width ? ` width="${width}"` : ''} height="10" bgcolor="${color}" style="background:${color};font-size:0;line-height:0;">&nbsp;</td>`;
  const bar = [
    percentile > 0 ? cell('#a5b4fc', `${percentile}%`) : '',
    cell(INDIGO, '4'),
    percentile < 100 ? cell(BRAND.slate200) : '',
  ].join('');
  const scale = `font-size:11px;line-height:1.5;color:${MUTED};`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.slate50}" style="background:${BRAND.slate50};border:1px solid ${BRAND.slate200};border-radius:12px;border-collapse:separate;">
  <tr>
    <td style="padding:16px 18px 12px 18px;">
      <div style="font-size:11px;line-height:1.5;letter-spacing:0.4px;color:${MUTED};">Related figure${month ? ` &middot; ${escapeHtml(month)}` : ''}</div>
      <div style="font-size:13px;line-height:1.5;font-weight:700;color:${INK};">${escapeHtml(metric.label)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
        <tr>
          <td valign="bottom" style="font-size:28px;line-height:1.1;font-weight:700;letter-spacing:-0.5px;color:${INK};">${escapeHtml(formatValue(metric))}${metric.unit ? `<span style="font-size:16px;font-weight:400;color:${MUTED};">${escapeHtml(metric.unit)}</span>` : ''}</td>
          <td valign="bottom" align="right" style="font-size:18px;line-height:1.2;font-weight:700;color:${INDIGO};">${ordinal(percentile)}<div style="margin-top:3px;font-size:11px;font-weight:400;color:${MUTED};">national percentile</div></td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border-radius:5px;">
        <tr>${bar}</tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px;">
        <tr>
          <td style="${scale}">0</td>
          <td align="center" style="${scale}">50 = national midpoint</td>
          <td align="right" style="${scale}">100</td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function findingHtml(node, ctx, ruled) {
  const prose = blocksHtml(node.children.find(child => child.type === 'analysisProse')?.children, ctx);
  const cards = evidenceForFinding(node, ctx)
    .map((metric, index) => `${index ? spacer(10) : ''}${evidenceCardHtml(metric, ctx.evidenceMonth)}`)
    .join('');
  // Figures sit beside the finding when there is room and beneath it on a
  // phone; the prose column's bottom padding is the gap once they stack.
  const content = cards
    ? hybridColumns([
      { width: PROSE_COLUMN_WIDTH, padding: '0 24px 16px 0', html: prose },
      { width: FIGURE_COLUMN_WIDTH, html: cards },
    ])
    : `<div style="max-width:${PROSE_MAX_WIDTH}px;">${prose}</div>`;
  return `<div style="padding:20px 0;color:${BODY};${ruled ? `border-top:1px solid ${RULE};` : ''}">${content}</div>`;
}

// A table rather than <ul>/<ol>: a list marker beside side-by-side columns
// drifts above the text in some clients, while a marker cell sharing the
// prose's padding, size and line height always lines up with its first line.
function findingsListHtml(node, ctx, ruled) {
  const start = node.ordered ? (node.start ?? 1) : null;
  const rows = node.children.map((item, index) => {
    const finding = item.children.find(child => child.type === 'analysisFinding');
    const rule = index || ruled ? `border-top:1px solid ${RULE};` : '';
    const marker = node.ordered ? `${start + index}.` : '&bull;';
    return `<tr>
  <td width="28" valign="top" style="width:28px;padding:20px 0 0 0;${rule}font-size:15px;line-height:1.7;font-weight:700;color:${ctx.accent};">${marker}</td>
  <td valign="top" style="${rule}">${finding ? findingHtml(finding, ctx, false) : ''}</td>
</tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

function sectionBodyHtml(tree, ctx) {
  let previous = null;
  return tree.children.filter(node => !SILENT_NODES.has(node.type)).map(node => {
    const isFindingsList = node.type === 'list' && node.data?.hProperties?.className === 'analysis-findings-list';
    const kind = node.type === 'analysisFinding' ? 'finding' : isFindingsList ? 'list' : node.type;
    const ruled = previous === kind && (kind === 'finding' || kind === 'list');
    const isFirst = previous === null;
    previous = kind;
    if (kind === 'finding') return findingHtml(node, ctx, ruled);
    if (kind === 'list') return findingsListHtml(node, ctx, ruled);
    if (node.type === 'heading') {
      return `<h4 style="margin:${isFirst ? 20 : 22}px 0 0 0;font-size:16px;line-height:1.5;font-weight:700;color:${INK};">${inlineHtml(node.children, ctx)}</h4>`;
    }
    return `<div style="padding:12px 0;">${blockHtml(node, ctx, { last: true })}</div>`;
  }).join('');
}

function sectionHtml(section, number, ctx) {
  const style = SECTION_STYLES[section.theme] || SECTION_STYLES.overview;
  const sectionCtx = { ...ctx, accent: style.accent, definitions: collectDefinitions(section.tree) };
  const header = section.title ? `
    <tr>
      <td style="padding:16px 20px;border-bottom:1px solid ${BRAND.slate200};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="40" valign="middle">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="40" height="40" align="center" valign="middle" bgcolor="${style.tint}" style="width:40px;height:40px;background:${style.tint};border-radius:11px;color:${style.accent};font-size:19px;font-weight:700;line-height:40px;">${style.glyph}</td>
                </tr>
              </table>
            </td>
            <td valign="middle" style="padding-left:12px;font-size:18px;line-height:1.35;font-weight:700;letter-spacing:-0.2px;color:${INK};">${escapeHtml(section.title)}</td>
            <td width="36" valign="middle" align="right" style="font-size:20px;line-height:1;color:#cbd5e1;">${String(number).padStart(2, '0')}</td>
          </tr>
        </table>
      </td>
    </tr>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${BRAND.slate200};border-radius:14px;border-collapse:separate;">
  ${header}
  <tr>
    <td style="padding:0 20px;font-family:${FONT};font-size:15px;line-height:1.7;color:${BODY};">${sectionBodyHtml(section.tree, sectionCtx)}</td>
  </tr>
</table>`;
}

function noticeHtml(content, { background, border, color }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${background}" style="background:${background};border:1px solid ${border};border-radius:10px;border-collapse:separate;">
  <tr><td style="padding:12px 16px;font-size:13px;line-height:1.6;color:${color};">${content}</td></tr>
</table>`;
}

// Section tiles across the top, as on the page, three to a row when there is
// room and one per line on a phone.
function contentsHtml(titled) {
  const tile = (section, index) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${BRAND.slate200};border-radius:12px;border-collapse:separate;">
  <tr>
    <td style="padding:14px 16px;font-size:13px;line-height:1.5;font-weight:600;color:${BODY};">
      <span style="color:#4f46e5;">${String(index + 1).padStart(2, '0')}</span>&nbsp;&nbsp; ${escapeHtml(section.title)}
    </td>
  </tr>
</table>`;
  const rows = [];
  for (let start = 0; start < titled.length; start += 3) {
    const row = titled.slice(start, start + 3);
    rows.push(hybridColumns(row.map((section, offset) => {
      const last = offset === row.length - 1;
      return {
        width: CONTENTS_TILE_WIDTH + (last ? 0 : CONTENTS_GAP),
        padding: `0 ${last ? 0 : CONTENTS_GAP}px ${CONTENTS_GAP}px 0`,
        html: tile(section, start + offset),
      };
    })));
  }
  return `<div style="margin:0 0 10px 0;font-size:11px;line-height:1.5;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">In this analysis</div>${rows.join('')}`;
}

// This month's figures beside those behind last month's analysis.
function changesHtml(changes, month) {
  const cell = (content, { align = 'right', strong = false, first = false } = {}) => (
    `<td align="${align}" style="padding:10px 12px;text-align:${align};vertical-align:top;${first ? '' : `border-top:1px solid ${BRAND.slate200};`}${strong ? `font-weight:700;color:${INK};` : `color:${BODY};`}">${content}</td>`
  );
  const head = content => `<th align="right" style="padding:10px 12px;text-align:right;background:${BRAND.slate50};font-weight:700;color:${INK};">${content}</th>`;
  const rows = changes.rows.map(row => `<tr>
  ${cell(escapeHtml(row.label), { align: 'left', strong: true })}
  ${cell(escapeHtml(formatEvidenceValue(row, row.previousValue)))}
  ${cell(escapeHtml(formatEvidenceValue(row, row.currentValue)), { strong: true })}
  ${cell(escapeHtml(formatEvidenceChange(row)))}
  ${cell(`${ordinal(row.previousPercentile)} &rarr; ${ordinal(row.currentPercentile)}`)}
</tr>`).join('');
  return `<div style="font-size:11px;line-height:1.5;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">What changed since ${escapeHtml(changes.month)}</div>
<p style="margin:6px 0 0 0;font-size:13px;line-height:1.6;color:#475569;">The figures behind this analysis beside last month&rsquo;s, biggest moves in national position first. A rise is not automatically better.</p>
<div style="overflow-x:auto;margin:12px 0 0 0;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border:1px solid ${BRAND.slate200};border-radius:10px;font-size:13px;line-height:1.5;">
<tr><th align="left" style="padding:10px 12px;text-align:left;background:${BRAND.slate50};font-weight:700;color:${INK};">Figure</th>${head(escapeHtml(changes.month))}${head(escapeHtml(month || 'Now'))}${head('Change')}${head('National percentile')}</tr>
${rows}
</table></div>`;
}

function changesText(changes, month) {
  return [
    `WHAT CHANGED SINCE ${changes.month.toUpperCase()}`,
    ...changes.rows.map(row => `- ${row.label}: ${formatEvidenceValue(row, row.previousValue)} → ${formatEvidenceValue(row, row.currentValue)} (${formatEvidenceChange(row)}; ${ordinal(row.previousPercentile)} → ${ordinal(row.currentPercentile)} national percentile${month ? `, ${month}` : ''})`),
  ].join('\n');
}

function newsHtml(items) {
  const entries = items.map((item, index) => `<div style="${index ? `margin-top:14px;padding-top:14px;border-top:1px solid ${RULE};` : ''}">
  <div style="font-size:14px;line-height:1.5;font-weight:700;color:${INK};">${escapeHtml(item.headline)}</div>
  ${item.body ? `<div style="margin-top:4px;font-size:13px;line-height:1.6;color:${BODY};">${escapeHtml(item.body)}</div>` : ''}
</div>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fffbeb" style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;border-collapse:separate;">
  <tr><td style="padding:16px 18px;">
    <div style="margin:0 0 10px 0;font-size:11px;line-height:1.5;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#92400e;">CAIP.app news</div>
    ${entries}
  </td></tr>
</table>`;
}

/* --------------------------- Plain-text rendering --------------------------- */

function inlineText(nodes, ctx) {
  return (nodes || []).map(node => {
    switch (node.type) {
      case 'text':
      case 'inlineCode':
        return node.value;
      case 'break':
        return '\n';
      case 'link':
      case 'linkReference': {
        const href = trustedHref(node.type === 'link' ? node.url : ctx.definitions.get(definitionKey(node.identifier)));
        const label = inlineText(node.children, ctx);
        return href && href !== label ? `${label} (${href})` : label;
      }
      case 'image':
      case 'imageReference':
        return node.alt || '';
      case 'footnoteReference':
        return `[${node.label || node.identifier}]`;
      case 'html':
        return '';
      default:
        return node.children ? inlineText(node.children, ctx) : (node.value || '');
    }
  }).join('');
}

function evidenceText(metric) {
  return `> ${metric.label}: ${formatValue(metric)}${metric.unit || ''} (${ordinal(metric.percentile)} national percentile)`;
}

function blocksText(nodes, ctx) {
  return (nodes || []).filter(node => !SILENT_NODES.has(node.type)).flatMap(node => {
    switch (node.type) {
      case 'paragraph':
      case 'heading':
        return [inlineText(node.children, ctx)];
      case 'analysisFinding': {
        const prose = node.children.find(child => child.type === 'analysisProse');
        return [...blocksText(prose?.children, ctx), ...evidenceForFinding(node, ctx).map(evidenceText)];
      }
      case 'list':
        return [node.children.map((item, index) => {
          const marker = node.ordered ? `${(node.start ?? 1) + index}. ` : '- ';
          return marker + blocksText(item.children, ctx).join('\n').replace(/\n/g, '\n   ');
        }).join('\n')];
      case 'blockquote':
        return blocksText(node.children, ctx).map(line => `> ${line}`);
      case 'code':
        return [node.value];
      case 'table':
        return [node.children.map(row => row.children.map(cell => inlineText(cell.children, ctx)).join(' | ')).join('\n')];
      case 'thematicBreak':
        return ['---'];
      default:
        return node.children ? blocksText(node.children, ctx) : [];
    }
  });
}

/* --------------------------------- Template -------------------------------- */

/**
 * Build the analysis email.
 *
 * @param {object} args
 * @param {string} args.appUrl
 * @param {string} args.recipient      - address the email is going to
 * @param {string} args.practiceName
 * @param {string} args.odsCode
 * @param {string} [args.month]        - data month the analysis describes
 * @param {Date|{toDate: Function}} [args.generatedAt]
 * @param {string} args.text           - the saved analysis markdown
 * @param {Array<{key, value, percentile}>} [args.evidence] - figures for `evidenceMonth`
 * @param {string} [args.evidenceMonth]
 * @param {boolean} [args.isStale]     - generated by an older prompt version
 * @returns {{ subject: string, html: string, text: string }}
 */
export function analysisEmail({
  appUrl,
  recipient,
  practiceName,
  odsCode,
  month,
  generatedAt,
  text,
  evidence = [],
  evidenceMonth = null,
  isStale = false,
  // Set for the monthly scheduled delivery: { unsubscribeUrl }.
  subscription = null,
  // 'pcn' when the analysis describes a Primary Care Network.
  entityType = 'practice',
  // { month, rows } from compareAnalysisEvidence: this month against last.
  changes = null,
  // Active CAIP.app news items ({ headline, body }) for monthly subscribers.
  newsItems = [],
}) {
  const home = String(appUrl || 'https://caip.app').replace(/\/$/, '');
  const ods = clean(odsCode, 20);
  const practice = clean(practiceName, 160) || ods;
  const dataMonth = clean(month, 40);
  const generated = formatDate(generatedAt);
  const practiceLink = `${home}/?practice=${encodeURIComponent(ods)}`;
  const entity = entityType === 'pcn' ? 'PCN' : 'practice';
  const changeSet = changes?.rows?.length ? { month: clean(changes.month, 40), rows: changes.rows } : null;
  const news = (Array.isArray(newsItems) ? newsItems : [])
    .map(item => ({ headline: clean(item?.headline, 200), body: clean(item?.body, 1200) }))
    .filter(item => item.headline);
  const figures = restoreAnalysisEvidence(evidence);
  const hasFigures = matchAnalysisEvidence(String(text || ''), figures).length > 0;

  const sections = parseAnalysisSections(text).map(section => {
    const tree = parser.parse(section.markdown);
    remarkAnalysisFindings({ evidence: figures })(tree);
    return { ...section, tree };
  });
  const titled = sections.filter(section => section.title);
  const ctx = { evidence: figures, evidenceMonth: clean(evidenceMonth, 40) || null, definitions: new Map() };

  const meta = [ods, dataMonth && `Analysis data: ${dataMonth}`, generated && `Generated ${generated}`].filter(Boolean);
  const staleText = 'The analysis model has been updated since this was generated. Contact your administrator for a refreshed analysis.';
  const figuresText = 'Figures sit beside the findings they support. Percentiles show national position, not quality; interpret them alongside the analysis.';
  const aiText = 'Written by AI from published NHS England data using the CAIP team’s curated prompt. This feature is in beta: analysis quality may vary and should be validated by clinical leads.';
  const monthlyText = `NHS England has published ${dataMonth || 'new'} data, so CAIP has refreshed this ${entity}’s analysis. You’ll get the next one automatically when the following month’s data is released.`;
  const unsubscribeUrl = subscription?.unsubscribeUrl ? String(subscription.unsubscribeUrl) : null;

  const sectionsHtml = sections.map((section, index) => {
    const number = titled.indexOf(section) + 1;
    return `${index ? spacer(18) : ''}${sectionHtml(section, number, ctx)}`;
  }).join('');

  const body = `
    <div style="font-size:11px;line-height:1.5;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:${INDIGO};">&#10022;&nbsp; National demand &amp; capacity</div>
    <h1 style="margin:10px 0 6px 0;font-size:28px;line-height:1.15;font-weight:800;letter-spacing:-0.6px;color:${INK};">CAIP Analysis</h1>
    <p style="margin:0;font-size:17px;line-height:1.5;color:#475569;">${escapeHtml(practice)}</p>
    ${meta.length ? `<p style="margin:12px 0 0 0;font-size:12px;line-height:1.6;color:${MUTED};">${meta.map(escapeHtml).join(' &nbsp;&middot;&nbsp; ')}</p>` : ''}

    ${subscription ? `${spacer(20)}${noticeHtml(`<strong>Your monthly analysis.</strong> ${escapeHtml(monthlyText)}`, { background: '#f0fdf4', border: '#bbf7d0', color: '#166534' })}` : ''}
    ${isStale ? `${spacer(20)}${noticeHtml(`<strong>Analysis may be outdated.</strong> ${staleText}`, { background: '#fffbeb', border: '#fde68a', color: '#92400e' })}` : ''}
    ${changeSet ? `${spacer(22)}${changesHtml(changeSet, dataMonth)}` : ''}
    ${titled.length > 1 ? `${spacer(22)}${contentsHtml(titled)}` : ''}
    ${hasFigures ? `<p style="margin:18px 2px 0 2px;font-size:12px;line-height:1.7;color:#475569;">&#9432;&nbsp; ${figuresText}</p>` : ''}

    ${spacer(20)}
    ${sectionsHtml}

    ${spacer(24)}
    ${noticeHtml(`<strong>AI-generated analysis.</strong> ${aiText}`, { background: '#eef2ff', border: '#c7d2fe', color: '#3730a3' })}

    ${spacer(22)}
    ${button(`Open this ${entity} in CAIP Analytics`, practiceLink, INDIGO)}
    ${news.length ? `${spacer(26)}${newsHtml(news)}` : ''}
  `;

  const footerHtml = subscription
    ? `Sent to <strong style="color:${BRAND.slate700};">${escapeHtml(recipient)}</strong> because you set up a monthly CAIP Analysis for this ${entity} on
<a href="${home}" style="color:${BRAND.blue};text-decoration:none;font-weight:600;">caip.app</a>.<br>
${unsubscribeUrl ? `<a href="${escapeHtml(unsubscribeUrl)}" style="color:${BRAND.slate500};text-decoration:underline;">Stop these monthly emails</a>` : ''}`
    : `Sent to <strong style="color:${BRAND.slate700};">${escapeHtml(recipient)}</strong> because this address was entered on
<a href="${home}" style="color:${BRAND.blue};text-decoration:none;font-weight:600;">caip.app</a> to receive this analysis.<br>
If you weren't expecting it, you can ignore this email. You have not been added to any mailing list.`;

  const textParts = [
    'CAIP Analysis',
    `${practice} (${ods})`,
    meta.slice(1).join(' · '),
    subscription ? `Your monthly analysis. ${monthlyText}` : '',
    isStale ? `Analysis may be outdated. ${staleText}` : '',
    changeSet ? changesText(changeSet, dataMonth) : '',
    ...sections.map(section => {
      const sectionCtx = { ...ctx, definitions: collectDefinitions(section.tree) };
      const content = blocksText(section.tree.children, sectionCtx).join('\n\n');
      if (!section.title) return content;
      const heading = `${String(titled.indexOf(section) + 1).padStart(2, '0')}  ${section.title.toUpperCase()}`;
      return `${heading}\n${'-'.repeat(heading.length)}\n\n${content}`;
    }),
    aiText,
    `Open this ${entity} in CAIP Analytics: ${practiceLink}`,
    news.length ? ['CAIP.APP NEWS', ...news.map(item => `${item.headline}${item.body ? `\n${item.body}` : ''}`)].join('\n\n') : '',
    subscription
      ? `Sent to ${recipient} because you set up a monthly CAIP Analysis for this ${entity} on caip.app.${unsubscribeUrl ? ` Stop these monthly emails: ${unsubscribeUrl}` : ''}`
      : `Sent to ${recipient} because this address was entered on caip.app to receive this analysis. If you weren't expecting it, you can ignore this email.`,
  ];

  return {
    subject: subscription && dataMonth
      ? `Your ${dataMonth} CAIP Analysis: ${practice} (${ods})`
      : `CAIP Analysis: ${practice} (${ods})`,
    html: layout({
      previewText: escapeHtml(`AI demand & capacity analysis for ${practice}${dataMonth ? `, ${dataMonth} data` : ''}.`),
      bodyHtml: body,
      footerHtml,
      accentColor: INDIGO,
      appUrl: home,
      width: EMAIL_WIDTH,
    }),
    text: textParts.filter(Boolean).join('\n\n'),
  };
}
