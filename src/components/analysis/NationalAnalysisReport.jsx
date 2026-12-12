import React, { useId, useMemo, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, CalendarClock, CheckCircle2, ChevronDown, ChevronUp, Copy, History, Info, Lightbulb, Mail, Sparkles, TrendingUp } from 'lucide-react';
import {
  METRIC_SOURCES,
  buildAnalysisEvidence,
  formatEvidenceChange,
  formatEvidenceValue,
  matchAnalysisEvidence,
  parseAnalysisSections,
  remarkAnalysisFindings,
  restoreAnalysisEvidence,
} from '../../utils/nationalAnalysisPresentation';
import './national-analysis.css';

const sectionIcons = { strengths: CheckCircle2, improvement: TrendingUp, actions: Lightbulb, overview: Sparkles };
const CHANGES_SHOWN = 8;

function ordinal(value) {
  const rounded = Math.round(value);
  const mod100 = rounded % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[rounded % 10] || 'th');
  return `${rounded}${suffix}`;
}

function EvidenceChart({ metric, month, entityLabel, onOpenMetric }) {
  const percentile = Math.max(0, Math.min(100, metric.percentile));
  const value = metric.value.toLocaleString('en-GB', {
    minimumFractionDigits: metric.decimals,
    maximumFractionDigits: metric.decimals,
  });
  const source = onOpenMetric ? METRIC_SOURCES[metric.key] : null;
  return (
    <figure className="analysis-evidence" aria-label={metric.label}>
      <figcaption>
        <span className="sr-only">Related figure{month ? ` · ${month}` : ''}</span>
        {source ? (
          <button type="button" className="analysis-evidence-link" onClick={() => onOpenMetric(metric.key)} title={`See it in ${source.label}`}>
            <span>{metric.label}</span><ArrowUpRight size={14} aria-hidden="true" />
            <span className="sr-only">See it in {source.label}</span>
          </button>
        ) : metric.label}
      </figcaption>
      <span className="analysis-evidence-value">{value}<span>{metric.unit}</span></span>
      <div className="analysis-evidence-scale">
        <div className="analysis-evidence-track" role="img" aria-label={`${metric.label}: ${value}${metric.unit || ''}; ${ordinal(percentile)} national percentile. Scale from 0 to 100; midpoint 50.`}>
          <span style={{ width: `${percentile}%` }} />
        </div>
        <span className="analysis-evidence-rank"><span className="sr-only">{entityLabel} position</span> {ordinal(percentile)} percentile</span>
      </div>
    </figure>
  );
}

function EvidenceAside({ node, evidence, month, entityLabel, onOpenMetric }) {
  const keys = String(node.properties['data-metric-keys'] || node.properties.dataMetricKeys || '').split(',');
  return (
    <div className="analysis-evidence-stack" role="group" aria-label="Figures for this finding">
      {evidence.filter(metric => keys.includes(metric.key)).map(metric => (
        <EvidenceChart key={metric.key} metric={metric} month={month} entityLabel={entityLabel} onOpenMetric={onOpenMetric} />
      ))}
    </div>
  );
}

function ReportTable({ children }) {
  return <div className="analysis-table-scroll" tabIndex={0} role="region" aria-label="Analysis table"><table>{children}</table></div>;
}

function ReportLink({ href, children }) {
  return <a href={href} target={href?.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a>;
}

/** This month's figures beside those behind last month's analysis. */
function ChangesSection({ id, comparison, month, onOpenMetric, onOpenPrevious }) {
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? comparison.rows : comparison.rows.slice(0, CHANGES_SHOWN);
  return (
    <section id={id} className="analysis-changes" aria-labelledby={`${id}-title`}>
      <header className="analysis-changes-header">
        <div>
          <h3 id={`${id}-title`}>What changed since {comparison.month}</h3>
          <p>The figures behind this analysis beside those behind last month’s, biggest moves in national position first. A rise is not automatically better.</p>
        </div>
        {onOpenPrevious && (
          <button type="button" onClick={onOpenPrevious}><History size={16} aria-hidden="true" />Read the {comparison.month} analysis</button>
        )}
      </header>
      <div className="analysis-table-scroll" tabIndex={0} role="region" aria-label={`Figures compared with ${comparison.month}`}>
        <table>
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col" className="analysis-number">{comparison.month}</th>
              <th scope="col" className="analysis-number">{month || 'This month'}</th>
              <th scope="col" className="analysis-number">Change</th>
              <th scope="col" className="analysis-number">National percentile</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const source = onOpenMetric ? METRIC_SOURCES[row.key] : null;
              return (
                <tr key={row.key}>
                  <th scope="row">
                    {source
                      ? <button type="button" className="analysis-changes-link" onClick={() => onOpenMetric(row.key)} title={`See it in ${source.label}`}>{row.label}</button>
                      : row.label}
                  </th>
                  <td className="analysis-number">{formatEvidenceValue(row, row.previousValue)}</td>
                  <td className="analysis-number"><strong>{formatEvidenceValue(row, row.currentValue)}</strong></td>
                  <td className="analysis-number">{formatEvidenceChange(row)}</td>
                  <td className="analysis-number">
                    {ordinal(row.previousPercentile)} → <strong>{ordinal(row.currentPercentile)}</strong>
                    {row.percentileChange !== 0 && (
                      <span className="analysis-changes-move">{row.percentileChange > 0 ? '▲' : '▼'} {Math.abs(row.percentileChange)}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {comparison.rows.length > CHANGES_SHOWN && (
        <button type="button" className="analysis-changes-more" onClick={() => setShowAll(value => !value)} aria-expanded={showAll}>
          {showAll ? 'Show fewer figures' : `Show all ${comparison.rows.length} figures`}
        </button>
      )}
    </section>
  );
}

export default function NationalAnalysisReport({
  text,
  practiceName,
  odsCode,
  generatedAt,
  analysisMonth,
  metricMonth,
  metrics,
  nationalArrays,
  workforceMetrics,
  isStale = false,
  isMinimized = false,
  onToggleMinimized,
  onCopy,
  onEmail,
  onSchedule,
  // 'pcn' for a Primary Care Network's pooled analysis.
  entityType = 'practice',
  // Saved { key, value, percentile } figures, used instead of live metrics (an archived analysis).
  evidenceOverride = null,
  // { month, rows } from compareAnalysisEvidence: this month against last.
  comparison = null,
  // Open the dashboard tab that charts a figure.
  onOpenMetric,
  // Open last month's archived analysis.
  onOpenPrevious,
  previousMonth = null,
}) {
  const id = useId();
  const sections = useMemo(() => parseAnalysisSections(text), [text]);
  const isPcn = entityType === 'pcn';
  const entityLabel = isPcn ? 'PCN' : 'Practice';
  const monthMismatch = Boolean(analysisMonth && metricMonth && analysisMonth !== metricMonth);
  const evidence = useMemo(() => {
    if (monthMismatch) return [];
    if (evidenceOverride) return restoreAnalysisEvidence(evidenceOverride);
    return buildAnalysisEvidence(metrics, nationalArrays, workforceMetrics);
  }, [monthMismatch, evidenceOverride, metrics, nationalArrays, workforceMetrics]);
  const hasEvidence = matchAnalysisEvidence(text || '', evidence).length > 0;
  const components = useMemo(() => ({
    aside: props => <EvidenceAside {...props} evidence={evidence} month={metricMonth} entityLabel={entityLabel} onOpenMetric={onOpenMetric} />,
    table: ReportTable,
    a: ReportLink,
    // Section titles own the hierarchy; any headings inside are subheadings.
    h1: ({ children }) => <h4>{children}</h4>,
    h2: ({ children }) => <h4>{children}</h4>,
    h3: ({ children }) => <h4>{children}</h4>,
  }), [evidence, metricMonth, entityLabel, onOpenMetric]);
  const date = generatedAt ? new Date(generatedAt) : null;
  const formattedDate = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const titledSections = sections.filter(section => section.title);
  const showChanges = !monthMismatch && comparison?.rows?.length > 0;

  if (!text) return null;

  return (
    <article className="national-analysis" aria-label="CAIP Analysis report">
      <header className="analysis-report-header">
        <div className="analysis-report-heading">
          <span className="analysis-eyebrow"><Sparkles size={14} aria-hidden="true" />National demand & capacity</span>
          <h2>CAIP Analysis</h2>
          <p className="analysis-practice-name">{practiceName}</p>
          <div className="analysis-report-meta">
            {isPcn ? <span>Primary Care Network · pooled member practices</span> : odsCode && <span>{odsCode}</span>}
            {analysisMonth && <span>Analysis data: {analysisMonth}</span>}
            {formattedDate && <span>Generated {formattedDate}</span>}
          </div>
        </div>
        <div className="analysis-report-tools">
          {onSchedule && <button type="button" onClick={onSchedule}><CalendarClock size={16} aria-hidden="true" />Email me monthly</button>}
          {onEmail && <button type="button" onClick={onEmail}><Mail size={16} aria-hidden="true" />Email analysis</button>}
          {onOpenPrevious && previousMonth && !showChanges && (
            <button type="button" onClick={onOpenPrevious}><History size={16} aria-hidden="true" />{previousMonth} analysis</button>
          )}
          {onCopy && <button type="button" onClick={onCopy}><Copy size={16} aria-hidden="true" />Copy analysis</button>}
          {onToggleMinimized && (
            <button type="button" onClick={onToggleMinimized} aria-expanded={!isMinimized} aria-controls={`${id}-body`}>
              {isMinimized ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
              {isMinimized ? 'Expand' : 'Minimise'}
            </button>
          )}
        </div>
      </header>

      {isStale && (
        <div className="analysis-notice analysis-notice--stale" role="note">
          <Info size={18} aria-hidden="true" />
          <p><strong>Analysis may be outdated.</strong> The analysis model has been updated since this was generated. Contact your administrator for a refreshed analysis.</p>
        </div>
      )}

      <div id={`${id}-body`} hidden={isMinimized}>
        {titledSections.length > 1 && (
          <nav className="analysis-contents" aria-label="Analysis sections">
            {titledSections.map((section, index) => (
              <a key={section.key} href={`#${id}-${section.key}`}>
                <span className="analysis-contents-number">{String(index + 1).padStart(2, '0')}</span>
                <span>{section.title}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            ))}
          </nav>
        )}

        {monthMismatch ? (
          <div className="analysis-notice" role="note"><Info size={18} aria-hidden="true" /><p>This saved analysis uses {analysisMonth} data. Related charts are hidden because the selected data is for {metricMonth}.</p></div>
        ) : hasEvidence && (
          <div className="analysis-notice" role="note"><Info size={18} aria-hidden="true" /><p>Each dot shows the {entityLabel.toLowerCase()}’s national percentile{metricMonth ? ` for ${metricMonth}` : ''}. The centre mark is the 50th percentile. A higher value does not always mean better performance.{onOpenMetric ? ' Select a figure to explore the data.' : ''}</p></div>
        )}

        {showChanges && (
          <ChangesSection
            id={`${id}-changes`}
            comparison={comparison}
            month={analysisMonth}
            onOpenMetric={onOpenMetric}
            onOpenPrevious={onOpenPrevious}
          />
        )}

        <div className="analysis-report-sections">
          {sections.map(section => {
            const Icon = sectionIcons[section.theme];
            const sectionId = `${id}-${section.key}`;
            return (
              <section key={section.key} id={sectionId} className={`analysis-section analysis-section--${section.theme}`} aria-labelledby={section.title ? `${sectionId}-title` : undefined}>
                {section.title && (
                  <header className="analysis-section-header">
                    <span className="analysis-section-icon"><Icon size={21} aria-hidden="true" /></span>
                    <h3 id={`${sectionId}-title`}>{section.title}</h3>
                    <span className="analysis-section-number" aria-hidden="true">{String(titledSections.indexOf(section) + 1).padStart(2, '0')}</span>
                  </header>
                )}
                <div className="analysis-section-body">
                  <Markdown
                    remarkPlugins={[remarkGfm, [remarkAnalysisFindings, { evidence }]]}
                    remarkRehypeOptions={{ clobberPrefix: `${sectionId}-` }}
                    components={components}
                  >
                    {section.markdown}
                  </Markdown>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </article>
  );
}
