import React, { useId, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, CalendarClock, CheckCircle2, ChevronDown, ChevronUp, Copy, Info, Lightbulb, Mail, Sparkles, TrendingUp } from 'lucide-react';
import {
  buildAnalysisEvidence,
  matchAnalysisEvidence,
  parseAnalysisSections,
  remarkAnalysisFindings,
} from '../../utils/nationalAnalysisPresentation';
import './national-analysis.css';

const sectionIcons = { strengths: CheckCircle2, improvement: TrendingUp, actions: Lightbulb, overview: Sparkles };

function ordinal(value) {
  const rounded = Math.round(value);
  const mod100 = rounded % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[rounded % 10] || 'th');
  return `${rounded}${suffix}`;
}

function EvidenceChart({ metric, month }) {
  const percentile = Math.max(0, Math.min(100, metric.percentile));
  const value = metric.value.toLocaleString('en-GB', {
    minimumFractionDigits: metric.decimals,
    maximumFractionDigits: metric.decimals,
  });
  const x = 12 + percentile * 2.96;
  return (
    <figure className="analysis-evidence" aria-label={metric.label}>
      <figcaption>
        <span className="analysis-evidence-context">Related figure{month ? ` · ${month}` : ''}</span>
        <span className="analysis-evidence-title">{metric.label}</span>
      </figcaption>
      <div className="analysis-evidence-values">
        <span className="analysis-evidence-value">{value}<span>{metric.unit}</span></span>
        <span className="analysis-evidence-rank">{ordinal(percentile)}<span>national percentile</span></span>
      </div>
      <svg viewBox="0 0 320 69" role="img" aria-label={`${metric.label}: ${value}${metric.unit || ''}; ${ordinal(percentile)} national percentile. Scale from 0 to 100; midpoint 50.`}>
        <rect x="12" y="14" width="296" height="12" rx="6" fill="#e2e8f0" />
        <rect x="12" y="14" width={percentile * 2.96} height="12" rx="6" fill="#a5b4fc" />
        {[0, 25, 50, 75, 100].map(tick => (
          <g key={tick}>
            <line x1={12 + tick * 2.96} x2={12 + tick * 2.96} y1="31" y2="36" stroke="#94a3b8" />
            <text x={12 + tick * 2.96} y="52" textAnchor="middle" fill="#64748b" fontSize="12">{tick}</text>
          </g>
        ))}
        <line x1="160" x2="160" y1="8" y2="30" stroke="#64748b" strokeDasharray="3 3" />
        <circle cx={x} cy="20" r="7" fill="#4338ca" stroke="white" strokeWidth="3" />
      </svg>
      <div className="analysis-evidence-legend"><span><i />Practice position</span><span>50 = national midpoint</span></div>
    </figure>
  );
}

function EvidenceAside({ node, evidence, month }) {
  const keys = String(node.properties['data-metric-keys'] || node.properties.dataMetricKeys || '').split(',');
  return (
    <aside className="analysis-evidence-stack" aria-label="Figures for this finding">
      {evidence.filter(metric => keys.includes(metric.key)).map(metric => <EvidenceChart key={metric.key} metric={metric} month={month} />)}
    </aside>
  );
}

function ReportTable({ children }) {
  return <div className="analysis-table-scroll" tabIndex={0} role="region" aria-label="Analysis table"><table>{children}</table></div>;
}

function ReportLink({ href, children }) {
  return <a href={href} target={href?.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a>;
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
}) {
  const id = useId();
  const sections = useMemo(() => parseAnalysisSections(text), [text]);
  const monthMismatch = Boolean(analysisMonth && metricMonth && analysisMonth !== metricMonth);
  const evidence = useMemo(
    () => monthMismatch ? [] : buildAnalysisEvidence(metrics, nationalArrays, workforceMetrics),
    [monthMismatch, metrics, nationalArrays, workforceMetrics],
  );
  const hasEvidence = matchAnalysisEvidence(text || '', evidence).length > 0;
  const components = useMemo(() => ({
    aside: props => <EvidenceAside {...props} evidence={evidence} month={metricMonth} />,
    table: ReportTable,
    a: ReportLink,
    // Section titles own the hierarchy; any headings inside are subheadings.
    h1: ({ children }) => <h4>{children}</h4>,
    h2: ({ children }) => <h4>{children}</h4>,
    h3: ({ children }) => <h4>{children}</h4>,
  }), [evidence, metricMonth]);
  const date = generatedAt ? new Date(generatedAt) : null;
  const formattedDate = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const titledSections = sections.filter(section => section.title);

  if (!text) return null;

  return (
    <article className="national-analysis" aria-label="CAIP Analysis report">
      <header className="analysis-report-header">
        <div className="analysis-report-heading">
          <span className="analysis-eyebrow"><Sparkles size={14} aria-hidden="true" />National demand & capacity</span>
          <h2>CAIP Analysis</h2>
          <p className="analysis-practice-name">{practiceName}</p>
          <div className="analysis-report-meta">
            {odsCode && <span>{odsCode}</span>}
            {analysisMonth && <span>Analysis data: {analysisMonth}</span>}
            {formattedDate && <span>Generated {formattedDate}</span>}
          </div>
        </div>
        <div className="analysis-report-tools">
          {onSchedule && <button type="button" onClick={onSchedule}><CalendarClock size={16} aria-hidden="true" />Email me monthly</button>}
          {onEmail && <button type="button" onClick={onEmail}><Mail size={16} aria-hidden="true" />Email analysis</button>}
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
          <div className="analysis-notice" role="note"><Info size={18} aria-hidden="true" /><p>Figures sit beside the findings they support. Percentiles show national position, not quality; interpret them alongside the analysis.</p></div>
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
