import { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import Card from '../ui/Card';
import AuditComparison from './AuditComparison';
import CriterionList from './CriterionList';
import PracticeAccessFeedbackPrompt from './PracticeAccessFeedbackPrompt';
import PriorityActions from './PriorityActions';
import ReportExports from './ReportExports';
import ReportHeadline from './ReportHeadline';
import ReviewDetails from './ReviewDetails';
import SimpleSurgeryPromo from './SimpleSurgeryPromo';
import { PRACTICE_ACCESS_EVENT_TYPES, trackPracticeAccessEvent } from '../../utils/practiceAccessAnalytics';
import { NHSE_TOOL_REFERENCE, NHSE_TOOL_URL } from '../../utils/practiceWebsite/criteria';
import { REPORT_NOTICE } from '../../utils/practiceWebsite/exports';
import { auditResult, compareAudits, reviewedFindings } from '../../utils/practiceWebsite/review';
import { Button, PageLink } from './shared';

const REPORT_ENGAGEMENT_DELAY_MS = 8_000;
const REPORT_ENGAGEMENT_SCROLL_PX = 160;
const REPORT_SCROLL_DEPTHS = [25, 50, 75, 100];

function useReportAnalytics(report, reportRef) {
  const viewedAtRef = useRef(0);
  const viewedReportIdRef = useRef('');
  const engagedRef = useRef(false);
  const dwellReadyRef = useRef(false);
  const scrollReadyRef = useRef(false);
  const scrollDepthsRef = useRef(new Set());
  const sectionsRef = useRef(new Set());

  useEffect(() => {
    const reportId = String(report?.inspectionId || report?.reportId || report?.normalizedUrl || 'report');
    if (viewedReportIdRef.current === reportId) return;
    viewedReportIdRef.current = reportId;
    viewedAtRef.current = Date.now();
    void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.REPORT_VIEWED, { report });
  }, [report]);

  useEffect(() => {
    const tryRecordEngagement = () => {
      if (engagedRef.current || !dwellReadyRef.current || !scrollReadyRef.current) return;
      engagedRef.current = true;
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.REPORT_ENGAGED, {
        report,
        durationSeconds: Math.max(0, Math.round((Date.now() - viewedAtRef.current) / 1_000)),
      });
    };

    const dwellTimer = window.setTimeout(() => {
      dwellReadyRef.current = true;
      tryRecordEngagement();
    }, REPORT_ENGAGEMENT_DELAY_MS);

    const handleScroll = () => {
      const scrollTop = Math.max(
        Number(window.scrollY || window.pageYOffset || 0),
        Number(document.documentElement?.scrollTop || 0),
      );
      if (scrollTop >= REPORT_ENGAGEMENT_SCROLL_PX) {
        scrollReadyRef.current = true;
        tryRecordEngagement();
      }

      const scrollable = Math.max(
        0,
        Number(document.documentElement?.scrollHeight || 0),
        Number(document.body?.scrollHeight || 0),
      );
      const scrollRange = Math.max(0, scrollable - Number(window.innerHeight || 0));
      if (scrollRange <= 0) return;
      const depth = Math.min(100, Math.max(0, Math.round((scrollTop / scrollRange) * 100)));
      REPORT_SCROLL_DEPTHS.forEach((threshold) => {
        if (depth < threshold || scrollDepthsRef.current.has(threshold)) return;
        scrollDepthsRef.current.add(threshold);
        void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.SCROLL_DEPTH, {
          report,
          scrollDepth: threshold,
        });
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => {
      window.clearTimeout(dwellTimer);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [report]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !reportRef.current) return undefined;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const section = entry.target.getAttribute('data-report-section');
        if (!section || sectionsRef.current.has(section)) return;
        sectionsRef.current.add(section);
        void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.SECTION_VIEWED, { report, section });
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.01 });

    reportRef.current.querySelectorAll('[data-report-section]').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [report, reportRef]);
}

function Notice({ title, children }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950" role="status">
      <p className="font-bold">{title}</p>
      <p className="mt-1">{children}</p>
    </div>
  );
}

function PagesRead({ pages }) {
  const items = pages?.items || [];
  if (!items.length) return null;
  return (
    <details data-report-section="pages" className="rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
        Pages read ({items.length})
      </summary>
      <ul className="space-y-1.5 border-t border-slate-200 px-4 py-3 text-sm">
        {items.map((page) => <li key={page.url}><PageLink url={page.url} /></li>)}
      </ul>
    </details>
  );
}

/** An inspection, the review a person adds to it, and what has changed since last time. */
export default function InspectionReport({
  audit,
  previous = null,
  earlier = [],
  saveProblem = '',
  onRate,
  onReviewChange,
  onChoosePrevious,
  onOpenPreviousFile,
  onFreshCheck,
  onNewInspection,
  onExport,
}) {
  const { report, review } = audit;
  const reportRef = useRef(null);
  useReportAnalytics(report, reportRef);

  const result = useMemo(() => auditResult(audit), [audit]);
  const comparison = useMemo(() => (previous ? compareAudits(previous, audit) : null), [previous, audit]);
  const previousFindings = useMemo(
    () => (previous ? new Map(reviewedFindings(previous).map((finding) => [finding.id, finding])) : null),
    [previous],
  );

  return (
    <article ref={reportRef} className="mx-auto max-w-5xl space-y-8" aria-label="Practice Website Inspector report">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button quiet icon={ArrowLeft} onClick={onNewInspection}>Your audits and new inspection</Button>
        <p className="text-sm text-slate-600" role="status">{saveProblem || 'Saved in this browser'}</p>
      </div>

      {report.status === 'partial' && (
        <Notice title="Some pages could not be read">Checks that depend on them are marked “Needs a person” and are not counted as problems.</Notice>
      )}
      {report.validation?.selfDeclared && (
        <Notice title="You confirmed this practice yourself">{report.validation.reason || 'It was not matched to NHS organisation data.'}</Notice>
      )}

      <ReportHeadline report={report} summary={result.summary} waiting={result.waiting} provisional={result.provisional} onFreshCheck={onFreshCheck} />

      <div className="no-print">
        <ReportExports audit={audit} previous={previous} onExport={onExport} />
      </div>

      <PriorityActions priorities={result.priorities} />
      <AuditComparison comparison={comparison} previous={previous} earlier={earlier} onChoose={onChoosePrevious} onOpenFile={onOpenPreviousFile} />
      <CriterionList findings={result.findings} previousFindings={previousFindings} onRate={onRate} />
      <ReviewDetails review={review} onChange={onReviewChange} />

      <section data-report-section="limitations" aria-labelledby="limitations-heading">
        <Card className="p-5">
          <h2 id="limitations-heading" className="text-lg font-bold text-slate-900">About this report</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
            {(report.limitations?.length ? report.limitations : [REPORT_NOTICE]).map((item) => <li key={item}>{item}</li>)}
          </ul>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">
            The usability, compliance and optional checks follow the <PageLink url={NHSE_TOOL_URL}>{NHSE_TOOL_REFERENCE}</PageLink>.
            Contains public sector information licensed under the Open Government Licence v3.0.
          </p>
          <p className="mt-3 text-xs text-slate-500">
            Inspector version {report.toolVersion || 'not recorded'}, rules version {report.ruleSetVersion || 'not recorded'}, inspection {report.inspectionId || 'not recorded'}.
          </p>
        </Card>
      </section>

      <PagesRead pages={report.pages} />
      <PracticeAccessFeedbackPrompt report={report} />
      <SimpleSurgeryPromo scoreBand={result.summary.scoreBand} />
    </article>
  );
}
