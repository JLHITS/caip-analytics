import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { History, X } from 'lucide-react';

const NationalAnalysisReport = lazy(() => import('./NationalAnalysisReport'));

/**
 * Last month's CAIP Analysis, read-only, laid out like the current one with the
 * figures it was written from. Analyses are archived when an administrator
 * confirms the next month's data refresh.
 */
export default function PreviousAnalysisDialog({ analysis, practiceName, odsCode, entityType = 'practice', onClose }) {
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${analysis.month} CAIP Analysis`}
        className="mx-auto max-w-5xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-lg">
          <History size={18} className="shrink-0 text-indigo-600" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-slate-700">
            <strong className="text-slate-900">Last month’s analysis</strong>, written from {analysis.month} data.
            The current analysis is on the Analysis tab.
          </p>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close last month’s analysis"
          >
            <X size={18} />
          </button>
        </div>
        <Suspense fallback={<div className="rounded-xl bg-white p-6 text-slate-600" role="status">Loading analysis…</div>}>
          <NationalAnalysisReport
            text={analysis.analysis}
            practiceName={practiceName}
            odsCode={odsCode}
            generatedAt={analysis.generatedAt}
            analysisMonth={analysis.month}
            metricMonth={analysis.month}
            evidenceOverride={analysis.evidence}
            entityType={entityType}
          />
        </Suspense>
      </div>
    </div>
  );
}
