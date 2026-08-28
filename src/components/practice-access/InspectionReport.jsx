import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Flag,
  Globe2,
  Info,
  Loader2,
  MapPin,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import Card from '../ui/Card';
import PracticeAccessFeedbackPrompt from './PracticeAccessFeedbackPrompt';
import {
  PRACTICE_ACCESS_EVENT_TYPES,
  trackPracticeAccessEvent,
  trackSimpleSurgeryClick,
} from '../../utils/practiceAccessAnalytics';
import {
  PRACTICE_ACCESS_DISCLAIMER,
  copyPracticeAccessActions,
  downloadPracticeAccessCsv,
  downloadPracticeAccessJson,
  downloadPracticeAccessPdf,
  printPracticeAccessReport,
} from '../../utils/practiceAccessExports';

const STATUS_META = {
  good: {
    label: 'Good',
    chip: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
    iconClass: 'text-emerald-600',
  },
  needs_attention: {
    label: 'Needs attention',
    chip: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertCircle,
    iconClass: 'text-amber-600',
  },
  significant_issue: {
    label: 'Significant issue',
    chip: 'bg-red-50 text-red-800 border-red-200',
    icon: AlertTriangle,
    iconClass: 'text-red-600',
  },
  manual_review: {
    label: 'Manual review',
    chip: 'bg-violet-50 text-violet-800 border-violet-200',
    icon: Flag,
    iconClass: 'text-violet-600',
  },
  unable_to_test: {
    label: 'Unable to test',
    chip: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Info,
    iconClass: 'text-slate-500',
  },
  not_applicable: {
    label: 'Not applicable',
    chip: 'bg-slate-50 text-slate-600 border-slate-200',
    icon: Info,
    iconClass: 'text-slate-400',
  },
};

const FILTER_STATUSES = ['significant_issue', 'needs_attention', 'manual_review', 'good', 'unable_to_test', 'not_applicable'];
const REPORT_ENGAGEMENT_DELAY_MS = 8_000;
const REPORT_ENGAGEMENT_SCROLL_PX = 160;
const REPORT_SCROLL_DEPTHS = [25, 50, 75, 100];

const asArray = (value) => (Array.isArray(value) ? value : []);

const normalizeToken = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_|_$/g, '');

const displayValue = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join('; ');
  if (typeof value === 'object') {
    const preferred = value.text || value.label || value.message || value.issue || value.title || value.description || value.checkName;
    if (preferred) return displayValue(preferred);
    try {
      return JSON.stringify(value);
    } catch {
      return 'Structured evidence recorded';
    }
  }
  return String(value);
};

const safeHttpUrl = (value) => {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
};

const formatDateTime = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return displayValue(value);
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

const timeContextText = (value) => {
  if (!value) return '';
  if (typeof value !== 'object' || Array.isArray(value)) return displayValue(value);
  const parts = [
    value.label,
    value.observedAt || value.inspectedAt || value.localTime,
    value.timezone,
    value.insideCoreHours === true ? 'Inside configured core hours' : '',
    value.insideCoreHours === false ? 'Outside configured core hours' : '',
    value.requiresRepeatedTesting ? 'Ongoing availability requires repeated testing' : '',
  ].map(displayValue).filter(Boolean);
  return parts.join(' · ');
};

const scoreTone = (score) => {
  if (score === null || score === undefined || score === '') {
    return { ring: 'border-slate-200', text: 'text-slate-700', bar: 'bg-slate-400', bg: 'bg-slate-50' };
  }
  const number = Number(score);
  if (!Number.isFinite(number)) return { ring: 'border-slate-200', text: 'text-slate-700', bar: 'bg-slate-400', bg: 'bg-slate-50' };
  if (number >= 85) return { ring: 'border-emerald-200', text: 'text-emerald-700', bar: 'bg-emerald-500', bg: 'bg-emerald-50' };
  if (number >= 70) return { ring: 'border-blue-200', text: 'text-blue-700', bar: 'bg-blue-500', bg: 'bg-blue-50' };
  if (number >= 50) return { ring: 'border-amber-200', text: 'text-amber-700', bar: 'bg-amber-500', bg: 'bg-amber-50' };
  return { ring: 'border-red-200', text: 'text-red-700', bar: 'bg-red-500', bg: 'bg-red-50' };
};

function StatusBadge({ status }) {
  const key = normalizeToken(status);
  const meta = STATUS_META[key] || {
    label: displayValue(status) || 'Not stated',
    chip: 'bg-slate-50 text-slate-700 border-slate-200',
    icon: Info,
    iconClass: 'text-slate-500',
  };
  const Icon = meta.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.chip}`}>
      <Icon size={12} className={meta.iconClass} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function EvidenceBlock({ evidence }) {
  const values = Array.isArray(evidence) ? evidence : evidence ? [evidence] : [];
  if (!values.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Evidence</p>
      <ul className="mt-1.5 space-y-1 text-sm leading-relaxed text-slate-700">
        {values.map((item, index) => <li key={`${displayValue(item)}-${index}`}>{displayValue(item)}</li>)}
      </ul>
    </div>
  );
}

function PageLink({ url, className = '' }) {
  const safeUrl = safeHttpUrl(url);
  if (!safeUrl) return url ? <span className={`break-all ${className}`}>{displayValue(url)}</span> : null;
  return (
    <a
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex max-w-full items-center gap-1 break-all text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 ${className}`}
    >
      <span className="break-all">{safeUrl}</span>
      <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function CategoryScore({ category }) {
  const hasScore = category?.score !== null && category?.score !== undefined && category?.score !== '';
  const score = hasScore ? Number(category.score) : Number.NaN;
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null;
  const tone = scoreTone(safeScore);
  return (
    <div className={`rounded-xl border p-3.5 ${tone.ring} ${tone.bg}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold leading-tight text-slate-800">{category?.label || category?.id || 'Category'}</p>
        <p className={`shrink-0 text-sm font-bold tabular-nums ${tone.text}`}>{safeScore ?? '—'}/100</p>
      </div>
      {safeScore !== null ? (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80"
          role="progressbar"
          aria-label={`${category?.label || category?.id || 'Category'} score`}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={safeScore}
        >
          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${safeScore}%` }} />
        </div>
      ) : (
        <div className="mt-2 h-1.5 rounded-full bg-white/80" aria-hidden="true" />
      )}
    </div>
  );
}

function PriorityAction({ action, index }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-bold leading-snug text-slate-900">{action.issue || 'Review finding'}</h3>
            <div className="flex flex-wrap gap-1.5">
              {action.impact && (
                <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-700">
                  {displayValue(action.impact)} impact
                </span>
              )}
              {action.effort && (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {displayValue(action.effort)} effort
                </span>
              )}
            </div>
          </div>

          {action.whyItMatters && <p className="mt-2 text-sm leading-relaxed text-slate-600">{displayValue(action.whyItMatters)}</p>}
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <EvidenceBlock evidence={action.evidence} />
            {action.suggestedImprovement && (
              <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">Suggested improvement</p>
                <p className="mt-1.5 text-sm leading-relaxed text-blue-950">{displayValue(action.suggestedImprovement)}</p>
              </div>
            )}
          </div>
          {(action.pageUrl || action.manualVerificationRequired) && (
            <div className="mt-3 flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
              <PageLink url={action.pageUrl} />
              {action.manualVerificationRequired && (
                <span className="inline-flex items-center gap-1 font-semibold text-violet-700">
                  <Flag size={12} aria-hidden="true" /> Manual check required
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function FindingCard({ finding }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {finding.categoryLabel || finding.category || 'Uncategorised'}
          </p>
          <h3 className="mt-0.5 font-bold leading-snug text-slate-900">{finding.checkName || finding.id || 'Finding'}</h3>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          <StatusBadge status={finding.status} />
          {finding.importance && (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              {displayValue(finding.importance)} importance
            </span>
          )}
        </div>
      </div>

      {finding.explanation && <p className="mt-3 text-sm leading-relaxed text-slate-600">{displayValue(finding.explanation)}</p>}
      <div className="mt-3">
        <EvidenceBlock evidence={finding.evidence} />
      </div>
      {finding.recommendedAction && (
        <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/60 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">Recommended action</p>
          <p className="mt-1 text-sm leading-relaxed text-blue-950">{displayValue(finding.recommendedAction)}</p>
        </div>
      )}
      {(finding.pageUrl || finding.manualVerificationRequired) && (
        <div className="mt-3 flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
          <PageLink url={finding.pageUrl} />
          {finding.manualVerificationRequired && (
            <span className="inline-flex items-center gap-1 font-semibold text-violet-700">
              <Flag size={12} aria-hidden="true" /> Manual verification required
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function ExportActions({ report, onExport }) {
  const [working, setWorking] = useState('');
  const [message, setMessage] = useState('');

  const run = async (id, action, successMessage) => {
    setWorking(id);
    setMessage('');
    try {
      await action();
      onExport?.(id);
      setMessage(successMessage);
    } catch (error) {
      setMessage(error?.message || 'That export could not be created. Please try again.');
    } finally {
      setWorking('');
    }
  };

  const actions = [
    { id: 'print', label: 'Print', icon: Printer, action: () => printPracticeAccessReport(report), success: 'Print view opened.' },
    { id: 'pdf', label: 'PDF', icon: Download, action: () => downloadPracticeAccessPdf(report), success: 'PDF downloaded.' },
    { id: 'json', label: 'JSON', icon: FileJson, action: () => downloadPracticeAccessJson(report), success: 'JSON findings downloaded.' },
    { id: 'csv', label: 'CSV', icon: FileSpreadsheet, action: () => downloadPracticeAccessCsv(report), success: 'CSV findings downloaded.' },
    { id: 'copy', label: 'Copy actions', icon: Clipboard, action: () => copyPracticeAccessActions(report), success: 'Priority actions copied.' },
  ];

  return (
    <div className="no-print">
      <div className="flex flex-wrap items-center gap-2" aria-label="Report exports">
        {actions.map((action) => {
          const Icon = action.icon;
          const isWorking = working === action.id;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => run(action.id, action.action, action.success)}
              disabled={Boolean(working)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              {isWorking ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />}
              {action.label}
            </button>
          );
        })}
      </div>
      <p className="mt-2 min-h-4 text-xs text-slate-500" role="status" aria-live="polite">{message}</p>
    </div>
  );
}

function PagesChecked({ pages }) {
  const items = asArray(pages?.items);
  if (!items.length) return null;
  return (
    <details data-report-section="pages" className="rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
        <span>Pages checked ({items.length})</span>
        <ChevronDown size={16} className="text-slate-400" aria-hidden="true" />
      </summary>
      <ul className="border-t border-slate-100 px-4 py-3 space-y-2">
        {items.map((page, index) => {
          const url = typeof page === 'string' ? page : page?.url || page?.pageUrl || page?.finalUrl;
          const status = typeof page === 'object' ? page?.status || page?.httpStatus || page?.outcome : '';
          return (
            <li key={`${url || 'page'}-${index}`} className="flex flex-col gap-1 text-xs sm:flex-row sm:items-start sm:justify-between">
              <PageLink url={url} className="min-w-0" />
              {status !== '' && <span className="shrink-0 font-medium text-slate-500">{displayValue(status)}</span>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const SIMPLE_SURGERY_FREE_URL = 'https://www.simplesurgery.co/free';
const SIMPLE_SURGERY_BUY_URL = 'https://www.simplesurgery.co/buy';
const SIMPLE_SURGERY_DEMO_URL = 'https://demo.simplesurgery.co';

// Shown after the report has ended, never inside the findings or priority
// actions. Simple Surgery is built to the same NHS England guidance the rule
// set checks against, so it is offered here as one way to fix the report
// rather than as a recommendation carried by any individual finding. The
// exports build their own HTML from the report data, so this block stays out
// of the PDF, print and CSV/JSON outputs a practice may circulate as evidence.
function SimpleSurgeryPromo({ report }) {
  const handleClick = (destination) => {
    trackSimpleSurgeryClick({ destination, scoreBand: report?.scoreBand });
  };

  return (
    <section
      data-report-section="simple-surgery"
      aria-labelledby="simple-surgery-heading"
      className="print:hidden"
    >
      <Card className="border-teal-200 bg-teal-50/60 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="hidden shrink-0 rounded-xl bg-teal-100 p-2 text-teal-700 sm:block">
            <Globe2 size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-700">
              Starting again instead
            </p>
            <h2 id="simple-surgery-heading" className="mt-1 text-xl font-bold text-slate-900">
              Simple Surgery — a practice website that already meets all of this
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">
              Fixing an old website one finding at a time is slow. Simple Surgery is a free,
              open-source website template for NHS GP practices, built to the same NHS England
              guidance this report checks against — so it arrives passing these checks rather
              than needing to be brought up to them.
            </p>

            <ul className="mt-4 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
              <li className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">Edited in plain English.</strong>{' '}
                  One password and simple forms — no training day, no rich text editor to fight.
                  A receptionist can close the surgery for a training afternoon in under a minute.
                </span>
              </li>
              <li className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">Stays current on its own.</strong>{' '}
                  National NHS news refreshes hourly, and notices and closures disappear on the
                  date you set.
                </span>
              </li>
              <li className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">Every expected page drafted.</strong>{' '}
                  Appointments, prescriptions, registration, complaints, privacy, accessibility
                  and the patient charter, written at a reading age of 9 to 11.
                </span>
              </li>
              <li className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-teal-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">Accessible by design.</strong>{' '}
                  Built and tested to WCAG 2.2 AA, above the 2.1 AA legal minimum, with no
                  pop-ups, overlays or PDFs.
                </span>
              </li>
            </ul>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-teal-200 bg-white p-4">
                <p className="text-sm font-bold text-slate-900">Build it yourself — free</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  The template is open source under the MIT licence. Deploy it yourself, own the
                  source code, and host it wherever you like. Roughly an hour end to end with the
                  step-by-step guide.
                </p>
              </div>
              <div className="rounded-xl border border-teal-200 bg-white p-4">
                <p className="text-sm font-bold text-slate-900">Or have it hosted — £199 a year</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Domain, hosting, SSL and email support included. No setup fee, cancel any time —
                  against the £495 or more many practices pay for a website nobody enjoys editing.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a
                href={SIMPLE_SURGERY_FREE_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleClick('free')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                Make your own, free
                <ExternalLink size={14} aria-hidden="true" />
              </a>
              <a
                href={SIMPLE_SURGERY_BUY_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleClick('buy')}
                className="inline-flex items-center gap-2 rounded-lg border border-teal-300 bg-white px-4 py-2 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                Hosted for £199 a year
                <ExternalLink size={14} aria-hidden="true" />
              </a>
              <a
                href={SIMPLE_SURGERY_DEMO_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleClick('demo')}
                className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-teal-800 underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                See a sample website
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>

            <p className="mt-4 border-t border-teal-200 pt-3 text-xs leading-relaxed text-slate-500">
              Simple Surgery is another product from the maker of CAIP Analytics. It is an
              independent product and is not affiliated with, endorsed by or supplied by NHS
              England or the NHS. It does not influence this report: the checks above are scored
              the same way whoever built the website, and using it does not make a practice
              compliant — the practice remains responsible for its own website and its accuracy.
            </p>
          </div>
        </div>
      </Card>
    </section>
  );
}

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

export default function InspectionReport({ report, onNewInspection, onExport }) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const reportRef = useRef(null);
  useReportAnalytics(report, reportRef);

  const validation = report?.validation || {};
  const practice = validation.practice || {};
  const pages = report?.pages || {};
  const summary = report?.executiveSummary || {};
  const findings = asArray(report?.findings);
  const actions = asArray(report?.priorityActions);
  const positives = asArray(report?.positiveFindings).length
    ? asArray(report.positiveFindings)
    : findings
      .filter((finding) => normalizeToken(finding.status) === 'good')
      .map((finding) => finding.checkName || finding.explanation || finding.evidence)
      .filter(Boolean);
  const limitations = asArray(report?.limitations).length ? asArray(report.limitations) : asArray(summary.limitations);
  const hasOverallScore = report?.overallScore !== null
    && report?.overallScore !== undefined
    && report?.overallScore !== '';
  const overallScore = hasOverallScore ? Number(report.overallScore) : Number.NaN;
  const safeOverallScore = Number.isFinite(overallScore) ? Math.max(0, Math.min(100, Math.round(overallScore))) : null;
  const overallTone = scoreTone(safeOverallScore);

  const categories = (() => {
    const byId = new Map();
    findings.forEach((finding) => {
      const id = normalizeToken(finding.category || finding.categoryLabel || 'uncategorised');
      if (!byId.has(id)) byId.set(id, finding.categoryLabel || finding.category || 'Uncategorised');
    });
    return Array.from(byId, ([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  })();

  const statusCounts = findings.reduce((counts, finding) => {
    const key = normalizeToken(finding.status);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const manualCheckCount = findings.filter((finding) => finding.manualVerificationRequired === true).length;

  const filteredFindings = findings.filter((finding) => {
    if (statusFilter !== 'all' && normalizeToken(finding.status) !== statusFilter) return false;
    if (categoryFilter !== 'all' && normalizeToken(finding.category || finding.categoryLabel || 'uncategorised') !== categoryFilter) return false;
    return true;
  });

  const summaryPriorities = asArray(summary.priorityActions).length
    ? asArray(summary.priorityActions).slice(0, 3)
    : actions.slice(0, 3).map((action) => action.issue);
  const websiteUrl = safeHttpUrl(report?.normalizedUrl || report?.submittedUrl);
  const validationState = normalizeToken(validation.state);
  const selfDeclared = validation.selfDeclared === true || validationState === 'self_declared';
  const validationTone = validationState === 'verified'
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : selfDeclared
      ? 'bg-slate-100 text-slate-700 border-slate-300'
      : 'bg-amber-50 text-amber-800 border-amber-200';
  const practicePostcode = practice.postcode || practice.address?.postcode || '';
  const practiceAddress = practice.address && typeof practice.address === 'object'
    ? [
      ...asArray(practice.address.lines),
      practice.address.town,
      practice.address.postcode || practicePostcode,
    ].map(displayValue).filter(Boolean).join(', ')
    : displayValue(practice.address);

  return (
    <article ref={reportRef} className="space-y-6" aria-label="Practice Access Inspector report">
      {report?.status === 'partial' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4" role="status">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
            <div>
              <p className="font-bold text-amber-900">Partial inspection</p>
              <p className="mt-1 text-sm leading-relaxed text-amber-800">
                Some pages or checks could not be completed. Available findings are shown below and unavailable checks are kept distinct from issues.
              </p>
            </div>
          </div>
        </div>
      )}

      {selfDeclared && (
        <div className="rounded-xl border border-slate-300 bg-slate-50 p-4" role="status">
          <div className="flex items-start gap-3">
            <Info size={20} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
            <div>
              <p className="font-bold text-slate-800">Self-verified practice</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                {validation.reason || 'The practice identity was confirmed by the person requesting this report rather than matched to NHS organisation data.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <Card className="overflow-hidden border-2 border-blue-200 bg-gradient-to-br from-blue-50 via-white to-indigo-50 p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${validationTone}`}>
                <ShieldCheck size={12} aria-hidden="true" />
                {validation.label || (validationState === 'verified' ? 'Verified GP practice' : 'Likely GP practice')}
              </span>
              {report?.cached && (
                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600">Recent cached inspection</span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {practice.name || 'Practice website report'}
            </h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              {practice.odsCode && <span><strong className="text-slate-700">ODS:</strong> {practice.odsCode}</span>}
              {practicePostcode && (
                <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" /> {practicePostcode}</span>
              )}
              {websiteUrl && (
                <span className="inline-flex min-w-0 items-center gap-1"><Globe2 size={13} aria-hidden="true" /> <PageLink url={websiteUrl} /></span>
              )}
            </div>
            {practiceAddress && <p className="mt-2 text-xs text-slate-500">{practiceAddress}</p>}
          </div>

          <div className={`flex min-w-[180px] items-center gap-4 rounded-2xl border p-4 ${overallTone.ring} ${overallTone.bg}`}>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Practice Access Score</p>
              {safeOverallScore !== null ? (
                <>
                  <p className={`mt-0.5 text-4xl font-bold tabular-nums ${overallTone.text}`}>
                    {safeOverallScore}<span className="text-base text-slate-400">/100</span>
                  </p>
                  <p className={`text-sm font-semibold ${overallTone.text}`}>{report?.scoreBand || 'Not scored'}</p>
                </>
              ) : (
                <>
                  <p className={`mt-1 text-xl font-bold ${overallTone.text}`}>Not scored</p>
                  <p className="mt-1 max-w-[190px] text-xs leading-snug text-slate-600">
                    Insufficient automated evidence for a reliable headline score.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-blue-100 pt-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs font-medium text-slate-500">Inspected</dt>
            <dd className="mt-0.5 font-semibold text-slate-800">{formatDateTime(report?.inspectedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Pages inspected</dt>
            <dd className="mt-0.5 font-semibold text-slate-800">{pages.succeeded ?? 0} of {pages.attempted ?? 0}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Manual checks</dt>
            <dd className="mt-0.5 font-semibold text-slate-800">{manualCheckCount}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Inspection ID</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-slate-700" title={report?.inspectionId || ''}>{report?.inspectionId || 'Not recorded'}</dd>
          </div>
        </dl>

        {timeContextText(report?.timeContext) && (
          <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-700">Time-dependent checks:</strong> {timeContextText(report.timeContext)}
          </p>
        )}
      </Card>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start gap-3">
          <Info size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-amber-900">About this automated report</h2>
            <p className="mt-1 text-sm leading-relaxed text-amber-900/90">{PRACTICE_ACCESS_DISCLAIMER}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <ExportActions report={report} onExport={onExport} />
        <button
          type="button"
          onClick={onNewInspection}
          className="no-print inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
          <RotateCcw size={15} aria-hidden="true" />
          Inspect another website
        </button>
      </div>

      <section data-report-section="summary" aria-labelledby="executive-summary-heading">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles size={20} className="text-indigo-600" aria-hidden="true" />
          <h2 id="executive-summary-heading" className="text-xl font-bold text-slate-900">Executive summary</h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-emerald-200 bg-emerald-50/50 p-5">
            <h3 className="flex items-center gap-2 font-bold text-emerald-900"><CheckCircle2 size={17} aria-hidden="true" /> What the website does well</h3>
            {asArray(summary.strengths).length ? (
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-emerald-950">
                {asArray(summary.strengths).map((item, index) => <li key={`${displayValue(item)}-${index}`} className="flex gap-2"><span aria-hidden="true">•</span><span>{displayValue(item)}</span></li>)}
              </ul>
            ) : <p className="mt-3 text-sm text-emerald-800">No strengths summary was returned.</p>}
          </Card>
          <Card className="border-red-200 bg-red-50/50 p-5">
            <h3 className="flex items-center gap-2 font-bold text-red-900"><AlertTriangle size={17} aria-hidden="true" /> Priority issues to review</h3>
            {asArray(summary.barriers).length ? (
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-red-950">
                {asArray(summary.barriers).map((item, index) => <li key={`${displayValue(item)}-${index}`} className="flex gap-2"><span aria-hidden="true">•</span><span>{displayValue(item)}</span></li>)}
              </ul>
            ) : <p className="mt-3 text-sm text-red-800">No major barriers were summarised.</p>}
          </Card>
        </div>
        {summaryPriorities.length > 0 && (
          <Card className="mt-4 border-blue-200 bg-blue-50/50 p-5">
            <h3 className="font-bold text-blue-950">Three highest-priority actions</h3>
            <ol className="mt-3 grid gap-2 text-sm text-blue-950 md:grid-cols-3">
              {summaryPriorities.map((item, index) => (
                <li key={`${displayValue(item)}-${index}`} className="flex gap-2 rounded-lg bg-white/80 p-3">
                  <span className="font-bold text-blue-700">{index + 1}.</span><span>{displayValue(item)}</span>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </section>

      <section data-report-section="categories" aria-labelledby="category-scores-heading">
        <h2 id="category-scores-heading" className="mb-3 text-xl font-bold text-slate-900">Category scores</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {asArray(report?.categoryScores).map((category) => <CategoryScore key={category.id || category.label} category={category} />)}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Scores are CAIP improvement indicators weighted by likely patient impact. They are not official NHS England, ICB, CQC or contractual ratings.
        </p>
      </section>

      <section data-report-section="actions" aria-labelledby="priority-actions-heading">
        <h2 id="priority-actions-heading" className="mb-3 text-xl font-bold text-slate-900">Priority actions</h2>
        {actions.length ? (
          <div className="space-y-3">{actions.map((action, index) => <PriorityAction key={`${action.issue || 'action'}-${index}`} action={action} index={index} />)}</div>
        ) : (
          <Card className="p-5 text-sm text-slate-600">No priority actions were generated by this inspection.</Card>
        )}
      </section>

      <section data-report-section="findings" aria-labelledby="findings-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="findings-heading" className="text-xl font-bold text-slate-900">Detailed findings and evidence</h2>
            <p className="mt-1 text-sm text-slate-500">Each result keeps the observed evidence separate from its explanation and recommendation.</p>
          </div>
          <p className="text-sm font-medium text-slate-600" role="status" aria-live="polite">
            Showing {filteredFindings.length} of {findings.length}
          </p>
        </div>

        <fieldset className="no-print mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-600">Filter findings</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              aria-pressed={statusFilter === 'all'}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${statusFilter === 'all' ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
            >
              All ({findings.length})
            </button>
            {FILTER_STATUSES.map((status) => {
              const meta = STATUS_META[status];
              const count = statusCounts[status] || 0;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  aria-pressed={statusFilter === status}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${statusFilter === status ? 'border-blue-600 bg-blue-600 text-white' : `${meta.chip} hover:brightness-95`}`}
                >
                  {meta.label} ({count})
                </button>
              );
            })}
          </div>
          <div className="mt-3 max-w-sm">
            <label htmlFor="practice-access-category-filter" className="block text-xs font-semibold text-slate-600">Category</label>
            <select
              id="practice-access-category-filter"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <option value="all">All categories</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
            </select>
          </div>
        </fieldset>

        <div className="mt-4 space-y-3">
          {filteredFindings.map((finding, index) => <FindingCard key={finding.id || `${finding.checkName}-${index}`} finding={finding} />)}
          {filteredFindings.length === 0 && (
            <Card className="p-6 text-center">
              <p className="font-semibold text-slate-700">No findings match these filters.</p>
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setCategoryFilter('all'); }}
                className="mt-2 text-sm font-semibold text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                Clear filters
              </button>
            </Card>
          )}
        </div>
      </section>

      <section data-report-section="positives" aria-labelledby="positive-findings-heading">
        <Card className="border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 p-5">
          <h2 id="positive-findings-heading" className="flex items-center gap-2 text-xl font-bold text-emerald-950">
            <Sparkles size={20} aria-hidden="true" /> Positive findings
          </h2>
          {positives.length ? (
            <ul className="mt-3 grid gap-2 text-sm leading-relaxed text-emerald-950 md:grid-cols-2">
              {positives.map((item, index) => (
                <li key={`${displayValue(item)}-${index}`} className="flex gap-2 rounded-lg border border-emerald-100 bg-white/70 p-3">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{displayValue(item)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-emerald-800">No positive findings were returned.</p>}
        </Card>
      </section>

      {limitations.length > 0 && (
        <section data-report-section="limitations" aria-labelledby="limitations-heading">
          <Card className="bg-slate-50 p-5">
            <h2 id="limitations-heading" className="text-lg font-bold text-slate-800">Scan limitations and manual checks</h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-600">
              {limitations.map((item, index) => <li key={`${displayValue(item)}-${index}`} className="flex gap-2"><span aria-hidden="true">•</span><span>{displayValue(item)}</span></li>)}
            </ul>
          </Card>
        </section>
      )}

      <PagesChecked pages={pages} />

      <PracticeAccessFeedbackPrompt
        key={report?.inspectionId || report?.normalizedUrl || 'practice-access-report'}
        report={report}
      />

      <SimpleSurgeryPromo report={report} />

      <footer className="rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-500">
        <p>Tool version: {report?.toolVersion || 'not recorded'} · Rule-set version: {report?.ruleSetVersion || 'not recorded'}</p>
      </footer>
    </article>
  );
}
