import React from 'react';
import { ArrowRight, CheckCircle2, Lightbulb, Sparkles, TrendingUp } from 'lucide-react';

const COLUMNS = [
  { key: 'strengths', title: 'Working well', Icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50 ring-emerald-100' },
  { key: 'improvements', title: 'Room for improvement', Icon: TrendingUp, tone: 'text-amber-700 bg-amber-50 ring-amber-100' },
  { key: 'actions', title: 'First actions', Icon: Lightbulb, tone: 'text-indigo-700 bg-indigo-50 ring-indigo-100' },
];
const LEADS_PER_COLUMN = 2;

/**
 * The saved CAIP Analysis in brief, at the top of the Overview tab: its opening
 * summary, the first findings of each section (quoted, never inferred) and the
 * biggest moves since last month, with a way into the full report.
 */
export default function AnalysisAtAGlance({
  digest,
  month,
  selectedMonth,
  entityLabel = 'practice',
  changes = [],
  previousMonth = null,
  onOpen,
}) {
  if (!digest) return null;
  const hasFindings = COLUMNS.some(column => digest[column.key].length > 0);
  if (!digest.overall && !hasFindings) return null;
  const otherMonth = month && selectedMonth && month !== selectedMonth;

  return (
    <section
      aria-labelledby="analysis-at-a-glance-title"
      className="relative overflow-hidden rounded-xl border border-indigo-100 bg-gradient-to-br from-white via-white to-indigo-50/60 p-5 shadow-sm"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="shrink-0 rounded-lg bg-gradient-to-br from-purple-500 to-indigo-600 p-2 text-white shadow-sm">
            <Sparkles size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 id="analysis-at-a-glance-title" className="text-base font-bold text-slate-800">CAIP Analysis at a glance</h3>
            <p className="text-xs text-slate-500">
              AI reading of this {entityLabel}’s figures{month ? `, ${month} data` : ''}
              {otherMonth ? ` (you’re viewing ${selectedMonth})` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700"
        >
          Read the full analysis
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>

      {digest.overall && (
        <p className="mt-4 text-[15px] leading-relaxed text-slate-800">{digest.overall}</p>
      )}

      {hasFindings && (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {COLUMNS.map((column) => {
            const { key, title, tone } = column;
            const Icon = column.Icon;
            const items = digest[key];
            if (!items.length) return null;
            return (
              <div key={key} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
                <p className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <span className={`inline-flex h-6 w-6 items-center justify-center rounded-md ring-1 ${tone}`}>
                    <Icon size={14} aria-hidden="true" />
                  </span>
                  {title}
                  <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{items.length}</span>
                </p>
                <ul className="mt-2 space-y-1.5">
                  {items.slice(0, LEADS_PER_COLUMN).map(item => (
                    <li key={item.text} className="text-sm leading-snug text-slate-700" title={item.text}>{item.lead}</li>
                  ))}
                </ul>
                {items.length > LEADS_PER_COLUMN && (
                  <p className="mt-1.5 text-xs text-slate-600">+{items.length - LEADS_PER_COLUMN} more in the report</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {changes.length > 0 && previousMonth && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">Biggest moves since {previousMonth}:</span>
          {changes.map(row => (
            <span key={row.key} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-700">
              {row.label}
              <span className="font-semibold text-slate-900">
                {row.percentileChange > 0 ? '▲' : row.percentileChange < 0 ? '▼' : '•'} {Math.abs(row.percentileChange)}
              </span>
              <span className="text-slate-600">pctl</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
