import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';
import { CRITERIA, CRITERIA_BY_ID, NHSE_TOOL_REFERENCE, SECTION_DEFINITIONS, STATUS_LABELS } from './criteria.js';
import { PRIORITY_STATUSES, auditPractice, auditResult, compareAudits, reviewedFindings } from './review.js';

/**
 * Everything a person can take away from an audit. Print and PDF are drawn from
 * one document model, so the two can never say different things.
 */

export const REPORT_TITLE = 'Practice Website Inspector';
export const REPORT_NOTICE = 'This report supports local review. It is not an official compliance assessment and is not endorsed by NHS England.';
const SCORE_NOTICE = 'The progress score is CAIP’s own, for tracking one website over time. NHS England’s tool has no overall score.';
const ATTRIBUTION = `Checks follow the ${NHSE_TOOL_REFERENCE}. Contains public sector information licensed under the Open Government Licence v3.0.`;

const asArray = (value) => (Array.isArray(value) ? value : []);

export const formatDate = (value, { time = false } = {}) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return 'Not recorded';
  return date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

const statusText = (finding) => `${STATUS_LABELS[finding.status] || finding.status}${finding.provisional ? ' (provisional)' : ''}`;
const ratedBy = (finding) => {
  if (finding.reviewed) return 'Person';
  return finding.status === 'to_check' ? 'Not rated yet' : 'Inspector';
};
const ratingCounts = (counts) => `${counts.well} Well, ${counts.adequate} Adequate, ${counts.inadequate} Inadequate${counts.to_check ? `, ${counts.to_check} not rated yet` : ''}`;
const passCounts = (counts) => `${counts.pass} Pass, ${counts.fail} Fail${counts.to_check ? `, ${counts.to_check} not rated yet` : ''}`;
export const scoreText = (summary) => (summary.overallScore == null ? 'Not scored yet' : `${summary.overallScore} out of 100 (${summary.scoreBand})`);

function auditFacts(audit, { summary }) {
  const { report, review } = audit;
  const practice = auditPractice(report);
  return [
    ['Practice', practice.name || 'Not confirmed'],
    ['ODS code', practice.odsCode || 'Not confirmed'],
    ['Website', report.normalizedUrl || report.submittedUrl || ''],
    ['Supplier or template', review.supplier || 'Not recorded'],
    ['Date of inspection', formatDate(report.inspectedAt, { time: true })],
    ['Reviewed by', review.reviewer || 'Not recorded'],
    ['Checked on a phone', review.testedOnPhone ? 'Yes' : 'No'],
    ['Pages read', `${report.pages?.succeeded ?? 0} of ${report.pages?.attempted ?? 0}`],
    ['Patient priorities (36)', ratingCounts(summary.patient)],
    ['Practice priorities (14)', ratingCounts(summary.practice)],
    ['Compliance requirements', passCounts(summary.compliance)],
    ['Newer contract requirements', passCounts(summary.contract)],
    ['Links, safety and accessibility code', passCounts(summary.technical)],
    ['CAIP progress score', scoreText(summary)],
  ];
}

// ---- Files ------------------------------------------------------------------

export function filenameFor(audit, extension) {
  const practice = auditPractice(audit.report);
  const name = String(practice.odsCode || practice.name || practice.host || 'audit').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const date = String(audit.report.inspectedAt || '').slice(0, 10);
  return `Practice-Website-Audit-${[name, date].filter(Boolean).join('-')}.${extension}`;
}

function download(content, filename, type) {
  const href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
}

// A leading =, +, - or @ would run as a formula when the file is opened.
const csvCell = (value) => {
  const text = String(value ?? '').replace(/\r\n?/g, '\n');
  return `"${(/^\s*[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};
const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;

export function downloadAuditJson(audit) {
  download(JSON.stringify(audit, null, 2), filenameFor(audit, 'json'), 'application/json;charset=utf-8');
}

export function auditRows(audit) {
  return [
    ['Check', 'Section', 'Task', 'Requirement', 'Rating', 'Rated by', 'Automatic rating', 'Evidence', 'Reviewer’s note', 'Page', 'Who can fix it', 'What to do'],
    ...reviewedFindings(audit).map((finding) => {
      const criterion = CRITERIA_BY_ID[finding.id];
      return [
        finding.id,
        SECTION_DEFINITIONS.find((section) => section.id === criterion.section).label,
        criterion.categoryLabel,
        criterion.title,
        statusText(finding),
        ratedBy(finding),
        STATUS_LABELS[finding.automaticStatus],
        finding.evidence,
        finding.note,
        finding.pageUrl,
        criterion.owner,
        ['inadequate', 'adequate', 'fail'].includes(finding.status) ? criterion.action : '',
      ];
    }),
  ];
}

export function downloadAuditCsv(audit) {
  download(toCsv(auditRows(audit)), filenameFor(audit, 'csv'), 'text/csv;charset=utf-8');
}

/** One row per audit and one column per check, for comparing many practices. */
export function auditsOverviewRows(audits) {
  return [
    ['Practice', 'ODS code', 'Website', 'Inspected', 'Supplier or template', 'Reviewed by', 'Well', 'Adequate', 'Inadequate', 'Not rated yet',
      'Compliance passes', 'Compliance fails', 'CAIP progress score', ...CRITERIA.map((criterion) => `${criterion.id} ${criterion.title}`)],
    ...audits.map((audit) => {
      const { findings, summary } = auditResult(audit);
      const practice = auditPractice(audit.report);
      const byId = new Map(findings.map((finding) => [finding.id, finding]));
      return [
        practice.name, practice.odsCode, audit.report.normalizedUrl, formatDate(audit.report.inspectedAt), audit.review.supplier, audit.review.reviewer,
        summary.usability.well, summary.usability.adequate, summary.usability.inadequate, summary.usability.to_check,
        summary.compliance.pass, summary.compliance.fail, summary.overallScore ?? '',
        ...CRITERIA.map((criterion) => (byId.has(criterion.id) ? statusText(byId.get(criterion.id)) : '')),
      ];
    }),
  ];
}

export function downloadAuditsOverview(audits) {
  download(toCsv(auditsOverviewRows(audits)), 'Practice-Website-Audits.csv', 'text/csv;charset=utf-8');
}

// ---- Spreadsheet ------------------------------------------------------------

const sheet = (rows, widths) => {
  const result = XLSX.utils.aoa_to_sheet(rows);
  result['!cols'] = widths.map((wch) => ({ wch }));
  return result;
};

const CHANGE_LABELS = { improved: 'Improved', worse: 'Worse', notComparable: 'Not rated both times', same: 'No change' };

export function comparisonRows(comparison) {
  return [
    ['Change', 'Check', 'Requirement', 'Last time', 'Now', 'Evidence now', 'Evidence last time', 'Note last time'],
    ...Object.keys(CHANGE_LABELS).flatMap((group) => comparison[group].map((change) => [
      CHANGE_LABELS[group], change.id, change.checkName, STATUS_LABELS[change.from], STATUS_LABELS[change.to],
      change.evidence, change.previousEvidence, change.previousNote,
    ])),
  ];
}

/** The same columns and order as NHS England's "Web Audit" sheet, with CAIP's beside them. */
export function buildAuditWorkbook(audit, previous = null) {
  const result = auditResult(audit);
  const mark = (finding, status) => (finding.status === status ? 'X' : '');
  const inScale = (scale) => result.findings.filter((finding) => CRITERIA_BY_ID[finding.id].scale === scale);
  const common = (finding) => [statusText(finding), ratedBy(finding), finding.evidence, finding.note, finding.pageUrl || '', CRITERIA_BY_ID[finding.id].owner, CRITERIA_BY_ID[finding.id].action || ''];
  const commonHeadings = ['Rating', 'Rated by', 'Evidence', 'Notes', 'Page', 'Who can fix it', 'What to do'];
  const commonWidths = [20, 14, 60, 40, 40, 20, 50];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet([
    [REPORT_TITLE], [], ...auditFacts(audit, result), [], [REPORT_NOTICE], [SCORE_NOTICE], [ATTRIBUTION],
  ], [36, 70]), 'Summary');
  XLSX.utils.book_append_sheet(workbook, sheet([
    ['Stakeholder', 'Item no.', 'Tasks and priorities', 'Requirement', 'Well', 'Adequate', 'Inadequate', ...commonHeadings],
    ...inScale('rating').map((finding) => {
      const criterion = CRITERIA_BY_ID[finding.id];
      return [criterion.section === 'patient' ? 'Patient priorities' : 'Practice priorities', criterion.item, criterion.categoryLabel, criterion.title,
        mark(finding, 'well'), mark(finding, 'adequate'), mark(finding, 'inadequate'), ...common(finding)];
    }),
  ], [20, 8, 34, 44, 8, 10, 11, ...commonWidths]), 'Web Audit');
  XLSX.utils.book_append_sheet(workbook, sheet([
    ['Section', 'Check', 'Requirement', 'Pass', 'Fail', ...commonHeadings],
    ...inScale('passfail').map((finding) => {
      const criterion = CRITERIA_BY_ID[finding.id];
      return [criterion.categoryLabel, criterion.row || finding.id, criterion.title, mark(finding, 'pass'), mark(finding, 'fail'), ...common(finding)];
    }),
  ], [36, 14, 50, 8, 8, ...commonWidths]), 'Compliance and links');
  XLSX.utils.book_append_sheet(workbook, sheet([
    ['Requirement', ...commonHeadings.slice(0, 5)],
    ...inScale('advisory').map((finding) => [CRITERIA_BY_ID[finding.id].title, ...common(finding).slice(0, 5)]),
  ], [50, ...commonWidths.slice(0, 5)]), 'Optional extras');
  if (audit.review.priorities.length) {
    XLSX.utils.book_append_sheet(workbook, sheet([
      ['Local priority', 'Status'], ...audit.review.priorities.map((item) => [item.title, PRIORITY_STATUSES[item.status]]),
    ], [80, 16]), 'Local priorities');
  }
  if (previous) {
    XLSX.utils.book_append_sheet(workbook, sheet(comparisonRows(compareAudits(previous, audit)), [18, 14, 44, 14, 14, 60, 60, 40]), 'Changes since last audit');
  }
  return workbook;
}

export function downloadAuditWorkbook(audit, previous = null) {
  const content = XLSX.write(buildAuditWorkbook(audit, previous), { bookType: 'xlsx', type: 'array' });
  download(new Blob([content], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filenameFor(audit, 'xlsx'));
}

// ---- Document shared by print and PDF ----------------------------------------

const heading = (level, text) => ({ type: 'heading', level, text });
const paragraph = (text) => ({ type: 'paragraph', text });

export function buildAuditDocument(audit, previous = null) {
  const result = auditResult(audit);
  const { findings, summary, priorities } = result;
  const blocks = [heading(1, REPORT_TITLE), paragraph(REPORT_NOTICE), { type: 'facts', rows: auditFacts(audit, result) }, paragraph(SCORE_NOTICE)];
  if (audit.report.validation?.selfDeclared) {
    blocks.push(paragraph('The practice was confirmed by the person who ran this inspection, not matched to NHS organisation data.'));
  }

  blocks.push(heading(2, 'What to fix'));
  if (!priorities.length) blocks.push(paragraph('Nothing was rated Inadequate or Fail.'));
  priorities.forEach((finding, index) => {
    const criterion = CRITERIA_BY_ID[finding.id];
    blocks.push({
      type: 'item',
      title: `${index + 1}. ${criterion.title}`,
      rows: [['Found', finding.evidence], ['What to do', criterion.action], ['Who can fix it', criterion.owner], ['Reviewer’s note', finding.note], ['Page', finding.pageUrl]],
    });
  });

  if (audit.review.priorities.length) {
    blocks.push(heading(2, 'Local priorities'), { type: 'facts', rows: audit.review.priorities.map((item) => [item.title, PRIORITY_STATUSES[item.status]]) });
  }

  if (previous) {
    const comparison = compareAudits(previous, audit);
    blocks.push(
      heading(2, `Changes since ${formatDate(previous.report.inspectedAt)}`),
      paragraph(`${comparison.improved.length} improved, ${comparison.worse.length} got worse and ${comparison.same.length} did not change.`),
    );
    for (const [group, label] of [['improved', 'Improved'], ['worse', 'Worse']]) {
      if (!comparison[group].length) continue;
      blocks.push(heading(3, label), { type: 'facts', rows: comparison[group].map((change) => [change.checkName, `${STATUS_LABELS[change.from]} to ${STATUS_LABELS[change.to]}`]) });
    }
  }

  for (const section of SECTION_DEFINITIONS) {
    const inSection = findings.filter((finding) => finding.section === section.id);
    if (!inSection.length) continue;
    const counts = summary[section.id];
    const total = section.scale === 'rating' ? ratingCounts(counts) : section.scale === 'passfail' ? passCounts(counts) : `${counts.found} found`;
    blocks.push(heading(2, section.label), paragraph(`${section.description} ${total}.`));
    for (const finding of inSection) {
      blocks.push({
        type: 'item',
        title: `${CRITERIA_BY_ID[finding.id].title}: ${statusText(finding)}`,
        rows: [['Found', finding.evidence], ['Reviewer’s note', finding.note], ['Page', finding.pageUrl]],
      });
    }
  }
  blocks.push(heading(2, 'Limits of this report'));
  blocks.push({ type: 'list', items: asArray(audit.report.limitations) }, paragraph(ATTRIBUTION));
  blocks.push(paragraph(`Inspector version ${audit.report.toolVersion || 'not recorded'}, rules version ${audit.report.ruleSetVersion || 'not recorded'}.`));
  return blocks.map((block) => (block.type === 'item' ? { ...block, rows: block.rows.filter(([, value]) => value) } : block));
}

// ---- Print ------------------------------------------------------------------

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const HTML_BLOCKS = {
  heading: (block) => `<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`,
  paragraph: (block) => `<p>${escapeHtml(block.text)}</p>`,
  facts: (block) => `<table>${block.rows.map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</table>`,
  item: (block) => `<div class="item"><h3>${escapeHtml(block.title)}</h3>${block.rows.map(([label, value]) => `<p><b>${escapeHtml(label)}:</b> ${escapeHtml(value)}</p>`).join('')}</div>`,
  list: (block) => `<ul>${block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
};

export function auditHtml(audit, previous = null) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(filenameFor(audit, 'pdf').replace(/\.pdf$/, ''))}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { margin: 0; color: #0f172a; font: 10.5pt/1.45 Arial, sans-serif; }
    h1 { margin: 0 0 6px; color: #005eb8; font-size: 22pt; }
    h2 { margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #dbeafe; color: #003087; font-size: 15pt; break-after: avoid; }
    h3 { margin: 0 0 3px; font-size: 11pt; break-after: avoid; }
    p { margin: 3px 0; overflow-wrap: anywhere; }
    table { width: 100%; margin: 10px 0; border-collapse: collapse; }
    th, td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { width: 42%; font-weight: bold; }
    .item { margin: 8px 0; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 6px; break-inside: avoid; }
  </style>
</head>
<body>${buildAuditDocument(audit, previous).map((block) => HTML_BLOCKS[block.type](block)).join('\n')}</body>
</html>`;
}

export function printAudit(audit, previous = null) {
  const view = window.open('', '_blank', 'width=1000,height=800');
  if (!view) throw new Error('The print window was blocked. Allow pop-ups for CAIP and try again.');
  view.opener = null;
  view.document.open();
  view.document.write(auditHtml(audit, previous));
  view.document.close();
  window.setTimeout(() => {
    view.focus();
    view.print();
  }, 150);
}

// ---- PDF --------------------------------------------------------------------

// The built-in PDF fonts have no curly quotes, dashes or ellipsis.
const PDF_REPLACEMENTS = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '·': '-', '•': '-' };
const pdfText = (value) => String(value ?? '').replace(/[‘’“”–—…·•]/g, (character) => PDF_REPLACEMENTS[character])
  .replace(/[^\n\x20-\x7E\u00A0-\u00FF]/g, ' ');

const INK = [30, 41, 59];
const QUIET = [71, 85, 105];
const BLUE = [0, 94, 184];

export function buildAuditPdf(audit, previous = null) {
  const pdf = new jsPDF('portrait', 'mm', 'a4');
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 15;
  let y = margin + 4;

  const write = (value, { size = 9.5, bold = false, colour = INK, indent = 0, after = 1.5, keep = 0 } = {}) => {
    const text = pdfText(value);
    if (!text.trim()) return;
    const lineHeight = size * 0.45;
    pdf.setFontSize(size);
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = pdf.splitTextToSize(text, width - margin * 2 - indent);
    if (y + lineHeight * lines.length + keep > height - 18 && lines.length < 12) {
      pdf.addPage();
      y = margin + 4;
    }
    pdf.setTextColor(...colour);
    for (const line of lines) {
      if (y > height - 18) {
        pdf.addPage();
        y = margin + 4;
      }
      pdf.text(line, margin + indent, y);
      y += lineHeight;
    }
    y += after;
  };

  const draw = {
    heading: ({ level, text }) => {
      y += level === 1 ? 0 : 4;
      write(text, { size: [0, 20, 14, 11][level], bold: true, colour: level === 3 ? INK : BLUE, after: 2.5, keep: 14 });
    },
    paragraph: ({ text }) => write(text, { colour: QUIET, after: 2 }),
    facts: ({ rows }) => {
      rows.forEach(([label, value]) => write(`${label}: ${value}`, { after: 1 }));
      y += 2;
    },
    item: ({ title, rows }) => {
      write(title, { size: 10, bold: true, after: 0.8, keep: 8 });
      rows.forEach(([label, value]) => write(`${label}: ${value}`, { size: 9, colour: QUIET, indent: 3, after: 0.6 }));
      y += 2;
    },
    list: ({ items }) => items.forEach((item) => write(`- ${item}`, { indent: 2, after: 1 })),
  };
  buildAuditDocument(audit, previous).forEach((block) => draw[block.type](block));

  const total = pdf.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...QUIET);
    pdf.text(`CAIP Analytics - ${REPORT_TITLE}`, margin, height - 8);
    pdf.text(`Page ${page} of ${total}`, width - margin, height - 8, { align: 'right' });
  }
  return pdf;
}

export function downloadAuditPdf(audit, previous = null) {
  buildAuditPdf(audit, previous).save(filenameFor(audit, 'pdf'));
}

// ---- Copy -------------------------------------------------------------------

export function actionListText(audit) {
  const { priorities } = auditResult(audit);
  const practice = auditPractice(audit.report);
  const owners = [...new Set(priorities.map((finding) => CRITERIA_BY_ID[finding.id].owner))];
  return [
    `Website actions for ${practice.name || practice.host}${practice.odsCode ? ` (${practice.odsCode})` : ''}`,
    `Inspected on ${formatDate(audit.report.inspectedAt)}`,
    ...owners.flatMap((owner) => [
      '', `${owner}:`,
      ...priorities.filter((finding) => CRITERIA_BY_ID[finding.id].owner === owner).map((finding) => {
        const criterion = CRITERIA_BY_ID[finding.id];
        return `- ${criterion.title}. ${finding.evidence} ${criterion.action}${finding.pageUrl ? ` ${finding.pageUrl}` : ''}${finding.note ? ` Note: ${finding.note}` : ''}`;
      }),
    ]),
    ...(priorities.length ? [] : ['', 'Nothing was rated Inadequate or Fail.']),
    '', REPORT_NOTICE,
  ].join('\n');
}

export async function copyActionList(audit) {
  if (!navigator.clipboard?.writeText) throw new Error('Copying is not available in this browser. Download the PDF instead.');
  await navigator.clipboard.writeText(actionListText(audit));
}
