import jsPDF from 'jspdf';

export const PRACTICE_ACCESS_DISCLAIMER =
  'This automated report is intended to support local review and improvement. It is not an official compliance assessment. Some website content, external systems and time-dependent services may require manual checking.';

const asArray = (value) => (Array.isArray(value) ? value : []);

const numericScore = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const score = Number(value);
  return Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null;
};

const headlineScoreText = (report) => {
  const score = numericScore(report?.overallScore);
  return score === null
    ? 'Not scored — insufficient automated evidence'
    : `${score}/100 (${report?.scoreBand || 'Unbanded'})`;
};

const categoryScoreText = (category) => {
  const score = numericScore(category?.score);
  return score === null ? 'Not scored' : `${score} / 100`;
};

const textValue = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join('; ');
  if (typeof value === 'object') {
    const preferred = value.text || value.label || value.issue || value.message || value.title || value.checkName;
    if (preferred) return textValue(preferred);
    try {
      return JSON.stringify(value);
    } catch {
      return '[Structured evidence]';
    }
  }
  return String(value);
};

const normalizeStatus = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_|_$/g, '');

const STATUS_LABELS = {
  good: 'Good',
  needs_attention: 'Needs attention',
  significant_issue: 'Significant issue',
  manual_review: 'Manual review',
  unable_to_test: 'Unable to test',
  not_applicable: 'Not applicable',
};

const statusLabel = (value) => STATUS_LABELS[normalizeStatus(value)] || textValue(value) || 'Not stated';

const positiveItems = (report) => {
  const explicit = asArray(report?.positiveFindings);
  if (explicit.length) return explicit;
  return asArray(report?.findings)
    .filter((finding) => normalizeStatus(finding.status) === 'good')
    .map((finding) => finding.checkName || finding.explanation || finding.evidence)
    .filter(Boolean);
};

const formatInspectionDate = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return textValue(value);
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
    timeZoneName: 'short',
  });
};

const safeHttpUrl = (value) => {
  try {
    const parsed = new URL(String(value || ''));
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : '';
  } catch {
    return '';
  }
};

const filenameBase = (report) => {
  const practice = report?.validation?.practice || {};
  const raw = practice.odsCode || practice.name || 'practice';
  const safe = String(raw)
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `CAIP-Practice-Access-${safe || 'report'}`;
};

const downloadBlob = (content, filename, type) => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
};

const csvCell = (value) => {
  let text = textValue(value).replace(/\r\n?/g, '\n');
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function downloadPracticeAccessJson(report) {
  downloadBlob(
    JSON.stringify(report, null, 2),
    `${filenameBase(report)}.json`,
    'application/json;charset=utf-8',
  );
}

export function downloadPracticeAccessCsv(report) {
  const headers = [
    'Check ID',
    'Check name',
    'Category ID',
    'Category',
    'Status',
    'Importance',
    'Evidence',
    'Page URL',
    'Explanation',
    'Recommended action',
    'Manual verification required',
  ];

  const rows = asArray(report?.findings).map((finding) => [
    finding.id,
    finding.checkName,
    finding.category,
    finding.categoryLabel,
    statusLabel(finding.status),
    finding.importance,
    finding.evidence,
    finding.pageUrl,
    finding.explanation,
    finding.recommendedAction,
    finding.manualVerificationRequired ? 'Yes' : 'No',
  ]);

  const csv = [headers, ...rows]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n');

  downloadBlob(
    `\uFEFF${csv}`,
    `${filenameBase(report)}-findings.csv`,
    'text/csv;charset=utf-8',
  );
}

export function buildPracticeAccessActionList(report) {
  const practice = report?.validation?.practice || {};
  const actions = asArray(report?.priorityActions);
  const heading = [
    'CAIP Practice Access Inspector - priority actions',
    practice.name ? `Practice: ${practice.name}` : '',
    practice.odsCode ? `ODS code: ${practice.odsCode}` : '',
    `Practice Access Score: ${headlineScoreText(report)}`,
    '',
  ].filter((line, index) => line || index === 4);

  const actionLines = actions.length > 0
    ? actions.flatMap((action, index) => [
      `${index + 1}. ${textValue(action.issue) || 'Review finding'}`,
      action.whyItMatters ? `Why it matters: ${textValue(action.whyItMatters)}` : '',
      action.evidence ? `Evidence: ${textValue(action.evidence)}` : '',
      action.pageUrl ? `Page: ${textValue(action.pageUrl)}` : '',
      action.suggestedImprovement ? `Suggested improvement: ${textValue(action.suggestedImprovement)}` : '',
      action.impact ? `Impact: ${textValue(action.impact)}` : '',
      action.effort ? `Estimated effort: ${textValue(action.effort)}` : '',
      action.manualVerificationRequired ? 'Manual check required: Yes' : '',
      '',
    ].filter((line) => line !== '') || [''])
    : ['No priority actions were generated.', ''];

  return [...heading, ...actionLines, PRACTICE_ACCESS_DISCLAIMER].join('\n').trim();
}

export async function copyPracticeAccessActions(report) {
  const text = buildPracticeAccessActionList(report);
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('Copy was not available in this browser.');
}

const escapeHtml = (value) => textValue(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const htmlList = (items, emptyMessage = 'None recorded.') => {
  const values = asArray(items).map(textValue).filter(Boolean);
  if (values.length === 0) return `<p class="muted">${escapeHtml(emptyMessage)}</p>`;
  return `<ul>${values.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
};

const htmlLink = (value) => {
  const safe = safeHttpUrl(value);
  if (!safe) return escapeHtml(value || 'Not recorded');
  return `<a href="${escapeHtml(safe)}">${escapeHtml(safe)}</a>`;
};

const reportPrintHtml = (report) => {
  const validation = report?.validation || {};
  const practice = validation.practice || {};
  const pages = report?.pages || {};
  const summary = report?.executiveSummary || {};
  const categoryScores = asArray(report?.categoryScores);
  const actions = asArray(report?.priorityActions);
  const findings = asArray(report?.findings);
  const positives = positiveItems(report);
  const limitations = asArray(report?.limitations).length
    ? asArray(report.limitations)
    : asArray(summary.limitations);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(filenameBase(report))}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #0f172a; background: #fff; font: 10.5pt/1.45 Arial, sans-serif; }
    h1 { margin: 0 0 4px; color: #005eb8; font-size: 23pt; }
    h2 { margin: 22px 0 8px; padding-bottom: 5px; border-bottom: 2px solid #dbeafe; color: #1e3a8a; font-size: 15pt; }
    h3 { margin: 0 0 5px; font-size: 11.5pt; }
    p { margin: 4px 0; }
    ul { margin: 5px 0; padding-left: 20px; }
    li { margin: 3px 0; }
    a { color: #005eb8; overflow-wrap: anywhere; }
    .muted { color: #64748b; }
    .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px 18px; margin-top: 14px; }
    .meta div { break-inside: avoid; }
    .label { color: #64748b; font-size: 8.5pt; font-weight: bold; text-transform: uppercase; letter-spacing: .04em; }
    .score { margin: 16px 0; padding: 13px; border: 2px solid #93c5fd; border-radius: 10px; background: #eff6ff; }
    .score strong { color: #005eb8; font-size: 24pt; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
    .card { break-inside: avoid; margin: 8px 0; padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px; }
    .status { display: inline-block; margin-right: 5px; padding: 2px 6px; border-radius: 999px; background: #e2e8f0; font-size: 8.5pt; font-weight: bold; }
    .disclaimer { break-inside: avoid; margin-top: 20px; padding: 11px; border: 1px solid #fbbf24; border-radius: 8px; background: #fffbeb; }
    .footer { margin-top: 18px; color: #64748b; font-size: 8.5pt; text-align: center; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <header>
    <h1>Practice Access Inspector</h1>
    <p class="muted">CAIP improvement report</p>
    <div class="meta">
      <div><span class="label">Practice</span><br>${escapeHtml(practice.name || 'Unable to identify')}</div>
      <div><span class="label">ODS code</span><br>${escapeHtml(practice.odsCode || 'Not confirmed')}</div>
      <div><span class="label">Website</span><br>${htmlLink(report?.normalizedUrl || report?.submittedUrl)}</div>
      <div><span class="label">Validation</span><br>${escapeHtml(validation.label || validation.state || 'Not recorded')}</div>
      <div><span class="label">Inspected</span><br>${escapeHtml(formatInspectionDate(report?.inspectedAt))}</div>
      <div><span class="label">Pages checked</span><br>${escapeHtml(`${pages.succeeded ?? 0} of ${pages.attempted ?? 0}`)}</div>
    </div>
    <div class="score"><strong>${escapeHtml(headlineScoreText(report))}</strong></div>
  </header>

  <section>
    <h2>Executive summary</h2>
    <h3>What the website does well</h3>${htmlList(summary.strengths)}
    <h3>Priority issues to review</h3>${htmlList(summary.barriers)}
    <h3>Limitations</h3>${htmlList(limitations)}
  </section>

  <section>
    <h2>Category scores</h2>
    <div class="grid">${categoryScores.map((category) => `
      <div class="card"><h3>${escapeHtml(category.label || category.id)}</h3><strong>${escapeHtml(categoryScoreText(category))}</strong></div>
    `).join('')}</div>
  </section>

  <section>
    <h2>Priority actions</h2>
    ${actions.length ? actions.map((action, index) => `
      <article class="card">
        <h3>${index + 1}. ${escapeHtml(action.issue || 'Review finding')}</h3>
        ${action.whyItMatters ? `<p><b>Why it matters:</b> ${escapeHtml(action.whyItMatters)}</p>` : ''}
        ${action.evidence ? `<p><b>Evidence:</b> ${escapeHtml(action.evidence)}</p>` : ''}
        ${action.pageUrl ? `<p><b>Page:</b> ${htmlLink(action.pageUrl)}</p>` : ''}
        ${action.suggestedImprovement ? `<p><b>Suggested improvement:</b> ${escapeHtml(action.suggestedImprovement)}</p>` : ''}
        <p><b>Impact:</b> ${escapeHtml(action.impact || 'Not stated')} &nbsp; <b>Effort:</b> ${escapeHtml(action.effort || 'Not stated')}</p>
        ${action.manualVerificationRequired ? '<p><b>Manual verification required.</b></p>' : ''}
      </article>
    `).join('') : '<p class="muted">No priority actions were generated.</p>'}
  </section>

  <section>
    <h2>Detailed findings</h2>
    ${findings.length ? findings.map((finding) => `
      <article class="card">
        <h3>${escapeHtml(finding.checkName || finding.id || 'Finding')}</h3>
        <p><span class="status">${escapeHtml(statusLabel(finding.status))}</span> ${escapeHtml(finding.categoryLabel || finding.category || '')}</p>
        ${finding.evidence ? `<p><b>Evidence:</b> ${escapeHtml(finding.evidence)}</p>` : ''}
        ${finding.pageUrl ? `<p><b>Page:</b> ${htmlLink(finding.pageUrl)}</p>` : ''}
        ${finding.explanation ? `<p>${escapeHtml(finding.explanation)}</p>` : ''}
        ${finding.recommendedAction ? `<p><b>Recommended action:</b> ${escapeHtml(finding.recommendedAction)}</p>` : ''}
        ${finding.manualVerificationRequired ? '<p><b>Manual verification required.</b></p>' : ''}
      </article>
    `).join('') : '<p class="muted">No detailed findings were returned.</p>'}
  </section>

  <section><h2>Positive findings</h2>${htmlList(positives)}</section>
  <div class="disclaimer"><b>About this report</b><p>${escapeHtml(PRACTICE_ACCESS_DISCLAIMER)}</p></div>
  <p class="footer">Generated by CAIP Analytics · Tool ${escapeHtml(report?.toolVersion || 'version not recorded')} · Rules ${escapeHtml(report?.ruleSetVersion || 'version not recorded')}</p>
</body>
</html>`;
};

export function printPracticeAccessReport(report) {
  const printWindow = window.open('', '_blank', 'width=1000,height=800');
  if (!printWindow) {
    throw new Error('The print window was blocked. Allow pop-ups for CAIP and try again.');
  }
  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(reportPrintHtml(report));
  printWindow.document.close();
  window.setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 150);
}

const pdfSafeText = (value) => Array.from(
  textValue(value)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00b7/g, '-'),
  (character) => {
    const code = character.charCodeAt(0);
    return code < 32 && ![9, 10, 13].includes(code) ? ' ' : character;
  },
).join('');

export async function downloadPracticeAccessPdf(report) {
  const pdf = new jsPDF('portrait', 'mm', 'a4');
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 15;
  const usableWidth = pageWidth - margin * 2;
  const contentBottom = pageHeight - 17;
  let y = margin;

  const addPage = () => {
    pdf.addPage();
    y = margin;
  };

  const ensureSpace = (height) => {
    if (y + height > contentBottom) addPage();
  };

  const writeWrapped = (value, { size = 9.5, color = [51, 65, 85], indent = 0, gap = 2 } = {}) => {
    const text = pdfSafeText(value);
    if (!text) return;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(text, usableWidth - indent);
    const lineHeight = size * 0.42;
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      pdf.text(line, margin + indent, y);
      y += lineHeight;
    }
    y += gap;
  };

  const writeHeading = (value, level = 2) => {
    const size = level === 1 ? 22 : level === 2 ? 15 : 11;
    const gapBefore = level === 1 ? 0 : level === 2 ? 5 : 2;
    y += gapBefore;
    ensureSpace(size * 0.7 + 4);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(size);
    pdf.setTextColor(level === 1 ? 0 : 30, level === 1 ? 94 : 58, level === 1 ? 184 : 138);
    const lines = pdf.splitTextToSize(pdfSafeText(value), usableWidth);
    pdf.text(lines, margin, y);
    y += lines.length * size * 0.43 + 2;
  };

  const writeLabelValue = (label, value) => {
    const text = value === null || value === undefined || value === '' ? 'Not recorded' : textValue(value);
    writeWrapped(`${label}: ${text}`, { size: 9.5, gap: 1 });
  };

  const writeList = (items, emptyMessage = 'None recorded.') => {
    const values = asArray(items).map(textValue).filter(Boolean);
    if (!values.length) {
      writeWrapped(emptyMessage, { color: [100, 116, 139] });
      return;
    }
    values.forEach((item) => writeWrapped(`- ${item}`, { indent: 2, gap: 1 }));
  };

  const validation = report?.validation || {};
  const practice = validation.practice || {};
  const pages = report?.pages || {};
  const summary = report?.executiveSummary || {};

  writeHeading('Practice Access Inspector', 1);
  writeWrapped('CAIP improvement report', { size: 11, color: [71, 85, 105], gap: 5 });
  writeLabelValue('Practice', practice.name || 'Unable to identify');
  writeLabelValue('ODS code', practice.odsCode || 'Not confirmed');
  writeLabelValue('Website', report?.normalizedUrl || report?.submittedUrl);
  writeLabelValue('Validation', validation.label || validation.state);
  writeLabelValue('Inspected', formatInspectionDate(report?.inspectedAt));
  writeLabelValue('Pages checked', `${pages.succeeded ?? 0} of ${pages.attempted ?? 0}`);
  writeHeading(headlineScoreText(report), 2);
  writeWrapped('The Practice Access Score is a CAIP improvement indicator, not an official national rating.', {
    color: [71, 85, 105],
  });

  writeHeading('Executive summary', 2);
  writeHeading('What the website does well', 3);
  writeList(summary.strengths);
  writeHeading('Priority issues to review', 3);
  writeList(summary.barriers);
  writeHeading('Limitations', 3);
  writeList(asArray(report?.limitations).length ? report.limitations : summary.limitations);

  writeHeading('Category scores', 2);
  asArray(report?.categoryScores).forEach((category) => {
    writeLabelValue(category.label || category.id || 'Category', categoryScoreText(category));
  });

  writeHeading('Priority actions', 2);
  const actions = asArray(report?.priorityActions);
  if (!actions.length) writeWrapped('No priority actions were generated.', { color: [100, 116, 139] });
  actions.forEach((action, index) => {
    writeHeading(`${index + 1}. ${action.issue || 'Review finding'}`, 3);
    if (action.whyItMatters) writeLabelValue('Why it matters', action.whyItMatters);
    if (action.evidence) writeLabelValue('Evidence', action.evidence);
    if (action.pageUrl) writeLabelValue('Page', action.pageUrl);
    if (action.suggestedImprovement) writeLabelValue('Suggested improvement', action.suggestedImprovement);
    writeLabelValue('Impact', action.impact || 'Not stated');
    writeLabelValue('Estimated effort', action.effort || 'Not stated');
    if (action.manualVerificationRequired) writeWrapped('Manual verification required.', { color: [180, 83, 9] });
  });

  writeHeading('Detailed findings', 2);
  const findings = asArray(report?.findings);
  if (!findings.length) writeWrapped('No detailed findings were returned.', { color: [100, 116, 139] });
  findings.forEach((finding) => {
    writeHeading(finding.checkName || finding.id || 'Finding', 3);
    writeLabelValue('Status', statusLabel(finding.status));
    writeLabelValue('Category', finding.categoryLabel || finding.category);
    writeLabelValue('Importance', finding.importance);
    if (finding.evidence) writeLabelValue('Evidence', finding.evidence);
    if (finding.pageUrl) writeLabelValue('Page', finding.pageUrl);
    if (finding.explanation) writeWrapped(finding.explanation);
    if (finding.recommendedAction) writeLabelValue('Recommended action', finding.recommendedAction);
    if (finding.manualVerificationRequired) writeWrapped('Manual verification required.', { color: [180, 83, 9] });
  });

  writeHeading('Positive findings', 2);
  writeList(positiveItems(report));
  writeHeading('About this report', 2);
  writeWrapped(PRACTICE_ACCESS_DISCLAIMER, { color: [120, 53, 15] });
  writeLabelValue('Tool version', report?.toolVersion);
  writeLabelValue('Rule-set version', report?.ruleSetVersion);

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text('CAIP Analytics - Practice Access Inspector', margin, pageHeight - 6);
    pdf.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 6, { align: 'right' });
  }

  pdf.save(`${filenameBase(report)}.pdf`);
}
