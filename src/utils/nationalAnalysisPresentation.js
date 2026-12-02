import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
// The explicit extension lets api/_lib/analysisEmail.js import this module under
// plain Node, so emailed reports are laid out by exactly the same rules.
import { calculatePercentile } from './caipAnalysisPrompt.js';

// Presentation only: the saved response, clinical prompt and metric calculations
// remain the source of truth. Never infer a finding or a value from prose.
const parser = unified().use(remarkParse).use(remarkGfm);

export function nodeText(node) {
  return node.value ?? (node.children || []).map(nodeText).join(' ');
}

function sectionTheme(title) {
  const key = title.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
  if (key === 'whats working well') return 'strengths';
  if (key === 'room for improvement') return 'improvement';
  if (/^actions\s*[/&]\s*considerations$/.test(key)) return 'actions';
  return null;
}

// Recognise only standalone section labels, including common AI variations.
// Leave sentences, nested lists and fenced code intact.
export function normalizeAnalysisMarkdown(text) {
  let fence = null;
  return String(text || '').replace(/\r\n?/g, '\n').split('\n').map(line => {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      return line;
    }
    if (fence || /^\s{4}/.test(line)) return line;
    const title = line.trim()
      .replace(/^#{1,6}\s*/, '')
      .replace(/^(?:[-*+•]\s+|\d+[.)]\s+)/, '')
      .replace(/[*_]/g, '')
      .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')
      .replace(/\s*[:#]+\s*$/, '').trim();
    if (sectionTheme(title)) return `\n## ${title}\n`;
    return line.replace(/^(\s*)•\s+/, '$1- ');
  }).join('\n');
}

export function parseAnalysisSections(text) {
  const markdown = normalizeAnalysisMarkdown(text);
  const tree = parser.parse(markdown);
  const hasCuratedSections = tree.children.some(node => node.type === 'heading' && sectionTheme(nodeText(node)));
  const definitions = tree.children.filter(node => node.type === 'definition' || node.type === 'footnoteDefinition')
    .map(node => markdown.slice(node.position.start.offset, node.position.end.offset)).join('\n');
  const sections = [];
  let current = { title: null, theme: 'overview', start: 0 };
  for (const node of tree.children) {
    if (node.type !== 'heading') continue;
    const title = nodeText(node);
    const theme = sectionTheme(title);
    if (!theme && (hasCuratedSections || node.depth > 2)) continue;
    const body = markdown.slice(current.start, node.position.start.offset).trim();
    if (current.title || body) sections.push({ ...current, markdown: body });
    current = { title, theme: theme || 'overview', start: node.position.end.offset };
  }
  const body = markdown.slice(current.start).trim();
  if (current.title || body) sections.push({ ...current, markdown: body });
  return sections.map((section, index) => ({
    ...section,
    key: `${section.theme}-${index}`,
    // Preserve reference links when their definitions live in another section.
    markdown: `${section.markdown}\n\n${definitions}`,
  }));
}

const perThousand = '(?:1,?000|thousand)';
const metricDefinitions = [
  { key: 'gpApptsPerCall', label: 'GP appointments per unit of demand', decimals: 2,
    match: /\bgp (?:appointments?|appts?) per (?:unit of )?(?:demand|call)/ },
  { key: 'gpApptsPer1000', label: 'GP appointments per 1,000 patients', decimals: 1,
    match: new RegExp(`\\bgp (?:appointments?|appts?) per ${perThousand}`) },
  { key: 'gpApptOrOCPerDayPct', label: 'GP appointments + medical OC per working day', unit: '%', decimals: 2,
    match: /\bgp\s*(?:\+|and|or|appointments?\s*(?:\+|and|or))\s*(?:medical\s+)?(?:oc\b|online consultation)|\bcombined gp\b/ },
  { key: 'gpApptPerDayPct', label: 'GP appointments per working day', unit: '%', decimals: 2,
    match: /\bgp(?: only)? (?:appointments?|activity|contact)(?: rate)? per (?:working )?day\b|\bgp only\b/ },
  { key: 'otherApptPerDayPct', label: 'Non-GP clinical appointments per working day', unit: '%', decimals: 2,
    match: /\bnon gp (?:clinical )?(?:appointments?|activity|contact)|\bother (?:staff|clinician) (?:appointments?|activity)/ },
  { key: 'dnaPct', label: 'Did not attend (DNA) rate', unit: '%', decimals: 2,
    match: /\bdna\b|\bdid not attend\b|\bmissed appointments?\b/ },
  { key: 'urgentSameDayPct', label: 'Clinically urgent appointments on the same day', unit: '%', decimals: 1,
    match: /\bclinically urgent\b|(?<!non )\burgent (?:appointments?|same day|access)\b|\bacute (?:access|consultations?)\b/ },
  { key: 'nonUrgentWithin7DaysPct', label: 'Non-urgent appointments within 7 days', unit: '%', decimals: 1,
    match: /\b(?:non urgent|routine)\b.{0,60}\b(?:7|seven) days?\b/ },
  { key: 'nonUrgentWithin14DaysPct', label: 'Non-urgent appointments within 14 days', unit: '%', decimals: 1,
    match: /\b(?:non urgent|routine)\b.{0,60}\b(?:(?:14|fourteen) days?|two weeks?)\b/ },
  { key: 'sameDayPct', label: 'All appointments booked for the same day', unit: '%', decimals: 1,
    match: /\bsame day (?:booking|booked|appointments?|percentage|proportion|share)\b|\bon the day booking\b/,
    exclude: /\b(?:urgent|acute)\b/ },
  { key: 'urgencyCoveragePct', label: 'Appointments with urgency recorded', unit: '%', decimals: 1,
    match: /\burgency (?:coding|coverage|recording)|\burgency recorded\b/ },
  { key: 'inboundCallsPer1000', label: 'Inbound calls per 1,000 patients', decimals: 1, availability: 'hasTelephonyData',
    match: /\binbound calls?\b|\bincoming calls?\b/ },
  { key: 'answeredCallsPer1000', label: 'Answered calls per 1,000 patients', decimals: 1, availability: 'hasTelephonyData',
    match: new RegExp(`\\banswered calls? per ${perThousand}`) },
  { key: 'missedCallsPer1000', label: 'Missed calls per 1,000 patients', decimals: 1, availability: 'hasTelephonyData',
    match: new RegExp(`\\bmissed calls? per ${perThousand}`) },
  { key: 'missedCallPct', label: 'Missed call rate', unit: '%', decimals: 2, availability: 'hasTelephonyData',
    match: /\b(?:missed|unanswered|abandoned) call (?:rate|percentage|proportion)|\b(?:calls? missed|missed calls?)\b/,
    exclude: new RegExp(`\\bmissed calls? per ${perThousand}`) },
  { key: 'ocPer1000', label: 'Online consultation requests per 1,000 patients', decimals: 1, availability: 'hasOCData',
    match: /\b(?:online consultations?|oc) (?:requests?|submissions?|volume|rate|per 1,?000)\b/ },
  { key: 'ocMedicalPct', label: 'Online consultations that are medical', unit: '%', decimals: 1, availability: 'hasOCData',
    match: /\b(?:medical|clinical) (?:oc|online consultation) (?:share|percentage|proportion)|\b(?:oc|online consultations?).{0,35}(?:are medical|medical share|medical percentage)|% (?:medical|clinical)\b/ },
  { key: 'patientsPerGpWte', label: 'Patients per GP WTE', decimals: 0,
    match: /\bpatients? per gp (?:wte|fte)\b|\bgp (?:wte|fte) ratio\b/ },
  { key: 'patientsPerClinicalWte', label: 'Patients per clinical WTE', decimals: 0,
    match: /\bpatients? per (?:all )?clinical (?:wte|fte)\b|\bclinical (?:wte|fte) ratio\b/ },
];

export function buildAnalysisEvidence(metrics, nationalArrays, workforceMetrics) {
  if (!metrics || !nationalArrays) return [];
  const per1000 = value => metrics.listSize > 0 && Number.isFinite(value) ? value / metrics.listSize * 1000 : null;
  const values = {
    ...metrics,
    inboundCallsPer1000: per1000(metrics.inboundCalls),
    answeredCallsPer1000: per1000(metrics.answeredCalls),
    ocPer1000: per1000(metrics.ocSubmissions),
    ocMedicalPct: metrics.ocSubmissions > 0 ? (metrics.ocClinicalSubmissions || 0) / metrics.ocSubmissions * 100 : null,
    patientsPerGpWte: workforceMetrics?.patientsPerGpWte,
    patientsPerClinicalWte: workforceMetrics?.patientsPerClinicalWte,
  };
  return metricDefinitions.flatMap(definition => {
    if (definition.availability && !metrics[definition.availability]) return [];
    const value = values[definition.key];
    if (!Number.isFinite(value)) return [];
    const percentile = calculatePercentile(value, nationalArrays[definition.key]);
    if (!Number.isFinite(percentile)) return [];
    return [{ ...definition, value, percentile }];
  });
}

// Rebuild evidence from bare { key, value, percentile } entries, as sent to the
// email endpoint. Labels, units and matching rules always come from the
// definitions above; unknown keys and non-numeric values are dropped.
export function restoreAnalysisEvidence(entries) {
  if (!Array.isArray(entries)) return [];
  const byKey = new Map(entries
    .filter(entry => typeof entry?.value === 'number' && Number.isFinite(entry.value)
      && typeof entry?.percentile === 'number' && Number.isFinite(entry.percentile))
    .map(entry => [entry.key, entry]));
  return metricDefinitions.flatMap(definition => {
    const entry = byKey.get(definition.key);
    if (!entry) return [];
    return [{ ...definition, value: entry.value, percentile: Math.max(0, Math.min(100, Math.round(entry.percentile))) }];
  });
}

export function matchAnalysisEvidence(text, evidence) {
  const normalized = text.toLowerCase().replace(/[\u2010-\u2015-]/g, ' ').replace(/\s+/g, ' ');
  return evidence.filter(metric => metric.match.test(normalized) && !metric.exclude?.test(normalized));
}

// Add evidence to whole findings (a paragraph or outer list item), never inside
// a paragraph and never to every nested bullet. This keeps the HTML semantic.
export function remarkAnalysisFindings({ evidence = [] } = {}) {
  return tree => {
    const shown = new Set();
    let heading = '';
    const wrapFinding = nodes => {
      const matches = matchAnalysisEvidence(`${heading} ${nodes.map(nodeText).join(' ')}`, evidence)
        .filter(metric => !shown.has(metric.key));
      matches.forEach(metric => shown.add(metric.key));
      return {
        type: 'analysisFinding',
        data: { hName: 'div', hProperties: { className: `analysis-finding${matches.length ? ' analysis-finding--with-evidence' : ''}` } },
        children: [
          { type: 'analysisProse', data: { hName: 'div', hProperties: { className: 'analysis-prose' } }, children: nodes },
          ...(matches.length ? [{ type: 'analysisEvidence', data: { hName: 'aside', hProperties: { 'data-metric-keys': matches.map(m => m.key).join(',') } }, children: [] }] : []),
        ],
      };
    };
    tree.children = tree.children.map(node => {
      if (node.type === 'heading') {
        heading = nodeText(node);
        return node;
      }
      if (node.type === 'paragraph' || node.type === 'blockquote') return wrapFinding([node]);
      if (node.type === 'list') return {
        ...node,
        spread: true,
        data: { hProperties: { className: 'analysis-findings-list' } },
        children: node.children.map(item => ({ ...item, spread: true, children: [wrapFinding(item.children)] })),
      };
      return node;
    });
  };
}

/* ------------------------------ Where figures live ------------------------------ */

// Kept in a constants module so the dashboard can use it without loading the
// markdown parser this module needs.
export { METRIC_SOURCES } from '../constants/caipMetricSources.js';

const formatNumber = (value, decimals) => Number(value).toLocaleString('en-GB', {
  minimumFractionDigits: decimals,
  maximumFractionDigits: decimals,
});

/** A figure's value as shown in the report, e.g. "30.62%" or "1,850". */
export function formatEvidenceValue(metric, value = metric.value) {
  return `${formatNumber(value, metric.decimals)}${metric.unit || ''}`;
}

/* ---------------------------- Month-on-month changes ---------------------------- */

/**
 * How each figure moved between the data behind last month's analysis and this
 * month's. Both sides are bare { key, value, percentile } entries (or full
 * evidence); only figures present in both are compared. Rows are ordered by the
 * size of the move in national position, the clearest signal of change.
 * Direction is reported neutrally: a higher value is not always better.
 */
export function compareAnalysisEvidence(previousEntries, currentEntries) {
  const previous = new Map(restoreAnalysisEvidence(previousEntries).map(metric => [metric.key, metric]));
  return restoreAnalysisEvidence(currentEntries).flatMap(metric => {
    const before = previous.get(metric.key);
    if (!before) return [];
    return [{
      key: metric.key,
      label: metric.label,
      unit: metric.unit || '',
      decimals: metric.decimals,
      previousValue: before.value,
      currentValue: metric.value,
      change: metric.value - before.value,
      previousPercentile: before.percentile,
      currentPercentile: metric.percentile,
      percentileChange: metric.percentile - before.percentile,
    }];
  }).sort((a, b) => {
    const byPosition = Math.abs(b.percentileChange) - Math.abs(a.percentileChange);
    if (byPosition) return byPosition;
    const relative = row => (row.previousValue ? Math.abs(row.change / row.previousValue) : Math.abs(row.change));
    return relative(b) - relative(a);
  });
}

/** "+2.4 pts", "−12.0" or "No change" for a comparison row's value change. */
export function formatEvidenceChange(row) {
  const magnitude = formatNumber(Math.abs(row.change), row.decimals);
  if (Number(magnitude.replace(/,/g, '')) === 0) return 'No change';
  return `${row.change > 0 ? '+' : '−'}${magnitude}${row.unit === '%' ? ' pts' : ''}`;
}

/* ------------------------------- At-a-glance digest ------------------------------ */

const LEAD_LABEL = /^(?:overall|summary|in summary|bottom line|headline|key message)\s*[:—–-]\s*/i;

function plainText(node) {
  return nodeText(node).replace(/\s+/g, ' ').replace(/\s+([,.;:!?%)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

function firstSentence(text, maxLength) {
  const sentence = text.split(/(?<=[.!?])\s+(?=[A-Z0-9“"‘'(])/)[0] || text;
  if (sentence.length <= maxLength) return sentence;
  const cut = sentence.slice(0, maxLength - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), maxLength * 0.6)).replace(/[\s,;:–—-]+$/, '')}…`;
}

function findingLead(blocks) {
  const paragraph = blocks.find(node => node.type === 'paragraph');
  if (!paragraph) return null;
  const text = plainText(paragraph);
  if (!text) return null;
  const opening = paragraph.children[0];
  if (opening?.type === 'strong') {
    const lead = plainText(opening).replace(/[\s:.,;–—-]+$/, '');
    if (lead.length >= 3 && lead.length <= 90) return { lead, text };
  }
  return { lead: firstSentence(text, 110), text };
}

/**
 * A short digest of a saved analysis for the dashboard: its opening summary
 * (when the analysis has one) and the lead of each finding in the three
 * sections. Quoted from the analysis, never inferred.
 */
export function summariseAnalysis(text) {
  const digest = { overall: null, strengths: [], improvements: [], actions: [] };
  if (!text) return digest;
  const targets = { strengths: digest.strengths, improvement: digest.improvements, actions: digest.actions };
  for (const section of parseAnalysisSections(text)) {
    const tree = parser.parse(section.markdown);
    if (section.theme === 'overview') {
      const paragraph = tree.children.find(node => node.type === 'paragraph');
      const opening = paragraph ? plainText(paragraph).replace(LEAD_LABEL, '') : '';
      if (!digest.overall && opening) digest.overall = firstSentence(opening, 240);
      continue;
    }
    const target = targets[section.theme];
    if (!target) continue;
    const lists = tree.children.filter(node => node.type === 'list');
    if (lists.length) {
      lists.forEach(list => list.children.forEach(item => {
        const lead = findingLead(item.children);
        if (lead) target.push(lead);
      }));
    } else {
      tree.children.filter(node => node.type === 'paragraph').forEach(node => {
        const lead = findingLead([node]);
        if (lead) target.push(lead);
      });
    }
  }
  return digest;
}
