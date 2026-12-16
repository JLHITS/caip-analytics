import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, CheckCircle2, Clock3, Download, Eye, MessageSquare,
  RefreshCw, ShieldAlert, ThumbsDown, ThumbsUp, UserCheck, Users, XCircle,
} from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth.js';
import { summarisePracticeAccessAnalytics } from '../../utils/practiceAccessAdminAnalytics.js';
import { inAnalyticsRange, resolveAnalyticsRange } from '../../utils/adminDashboardAnalytics.js';

const WINDOWS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'all', label: 'All time' },
];

const EVENT_LABELS = {
  tool_opened: 'Tool opened',
  inspection_started: 'Inspection started',
  inspection_completed: 'Inspection completed',
  inspection_failed: 'Inspection failed',
  inspection_cancelled: 'Inspection cancelled',
  validation_failed: 'Validation stopped',
  self_verification_used: 'Self-verified by user',
  report_viewed: 'Report viewed',
  report_engaged: 'Report engaged',
  scroll_depth: 'Scroll milestone',
  section_viewed: 'Report section viewed',
  export_used: 'Export used',
  new_inspection_started: 'New inspection',
  feedback_prompt_shown: 'Feedback prompt shown',
  feedback_dismissed: 'Feedback dismissed',
  feedback_submitted: 'Feedback submitted',
};

const asDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const formatDateTime = (value) => {
  const date = asDate(value);
  return date ? date.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }) : '—';
};

const number = (value) => Number(value || 0).toLocaleString('en-GB');
const percent = (numerator, denominator) => denominator
  ? `${Math.round((numerator / denominator) * 100)}%`
  : '—';
const shortId = (value) => value ? `${String(value).slice(0, 12)}…` : '—';

function Metric({ icon, label, value, detail, tone = 'blue' }) {
  const tones = {
    blue: 'border-blue-200 bg-blue-50 text-blue-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    red: 'border-red-200 bg-red-50 text-red-700',
    purple: 'border-purple-200 bg-purple-50 text-purple-700',
  };
  return (
    <div className={`rounded-xl border p-3 ${tones[tone] || tones.blue}`}>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
        {React.createElement(icon, { size: 14, 'aria-hidden': true })} {label}
      </div>
      <p className="text-2xl font-bold text-slate-900">{value}</p>
      {detail && <p className="mt-0.5 text-[11px] text-slate-600">{detail}</p>}
    </div>
  );
}

function BreakdownCard({ title, items }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h4>
      {items.length ? (
        <dl className="mt-2 space-y-1.5 text-xs">
          {items.slice(0, 8).map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3">
              <dt className="min-w-0 truncate text-slate-600" title={item.label}>{item.label}</dt>
              <dd className="shrink-0 font-bold tabular-nums text-slate-900">{number(item.count)}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="mt-2 text-xs text-slate-500">No data yet</p>}
    </div>
  );
}

export default function PracticeAccessAnalytics({ dateRange, refreshKey } = {}) {
  const [events, setEvents] = useState([]);
  const [feedback, setFeedback] = useState([]);
  const [selfVerifications, setSelfVerifications] = useState([]);
  const [truncated, setTruncated] = useState({ events: false, feedback: false });
  const [volatile, setVolatile] = useState(false);
  const [windowDays, setWindowDays] = useState('30');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(() => new Date());

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await adminFetch('/api/practice-access-events');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Practice Website Inspector analytics could not be loaded.');
      setEvents(Array.isArray(data.events) ? data.events : []);
      setFeedback(Array.isArray(data.feedback) ? data.feedback : []);
      setSelfVerifications(Array.isArray(data.selfVerifications) ? data.selfVerifications : []);
      setTruncated(data.truncated || { events: false, feedback: false });
      setVolatile(data.volatile === true);
      setLoadedAt(new Date());
    } catch (loadError) {
      setError(loadError?.message || 'Practice Website Inspector analytics could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh, refreshKey]);

  const localRange = useMemo(() => resolveAnalyticsRange({ timeframe: windowDays === 'all' ? 'all' : `${windowDays}d`, now: loadedAt }), [windowDays, loadedAt]);
  const activeRange = dateRange || localRange;
  const inWindow = useCallback(record => inAnalyticsRange(record.createdAt, activeRange), [activeRange]);

  const visibleEvents = useMemo(() => events.filter(inWindow), [events, inWindow]);
  const visibleFeedback = useMemo(() => feedback.filter(inWindow), [feedback, inWindow]);
  const visibleSelfVerifications = useMemo(
    () => selfVerifications.filter(inWindow),
    [selfVerifications, inWindow],
  );
  // Repeat use of one address is the signal worth surfacing: a practice
  // self-verifying its own site once looks nothing like a scripted sweep.
  const selfVerificationsByAddress = useMemo(() => {
    const counts = new Map();
    visibleSelfVerifications.forEach((record) => {
      const key = record.ipAddress || 'unknown';
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [visibleSelfVerifications]);

  const analytics = useMemo(
    () => summarisePracticeAccessAnalytics(visibleEvents, visibleFeedback),
    [visibleEvents, visibleFeedback],
  );

  return (
    <section className="admin-inspector min-w-0 space-y-4 rounded-2xl border border-blue-200 bg-gradient-to-br from-white to-blue-50/40 p-4" aria-labelledby="practice-access-analytics-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="practice-access-analytics-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Activity size={18} className="text-blue-700" aria-hidden="true" /> Practice Website Inspector
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Anonymous browser and session IDs show repeat use without collecting accounts, full URLs or browser
            fingerprints. IP addresses are recorded only for self-verified inspections, listed separately below.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!dateRange && <select
            value={windowDays}
            onChange={(event) => setWindowDays(event.target.value)}
            aria-label="Practice Website Inspector analytics timeframe"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            {WINDOWS.map((window) => <option key={window.value} value={window.value}>{window.label}</option>)}
          </select>}
          <button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {dateRange && <p className="text-xs text-slate-600">Uses the dashboard reporting period. National organisation filters do not apply to inspector events.</p>}
      {!activeRange.valid && <p role="alert" className="text-sm text-red-700">Choose a valid reporting period to see inspector activity.</p>}

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {volatile && (
        <p className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-800">
          Preview mode is using temporary in-memory analytics. It is suitable for testing this flow, but records may disappear when the preview function restarts.
        </p>
      )}
      {(truncated.events || truncated.feedback || truncated.selfVerifications) && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          This view has reached its safe response limit and shows the newest retained records. Older records remain in Firestore until their retention date.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Metric icon={Users} label="Browsers" value={number(analytics.uniqueVisitors)} detail={`${number(analytics.uniqueSessions)} sessions`} />
        <Metric icon={Activity} label="Started" value={number(analytics.starts)} detail="inspections" tone="purple" />
        <Metric icon={CheckCircle2} label="Completed" value={number(analytics.completed)} detail={`${percent(analytics.completed, analytics.starts)} completion`} tone="green" />
        <Metric icon={XCircle} label="Stopped" value={number(analytics.failed)} detail="failed or validation stopped" tone="red" />
        <Metric icon={Eye} label="Engaged" value={number(analytics.engaged)} detail={`${analytics.averageDuration}s average`} tone="amber" />
        <Metric icon={Download} label="Exports" value={number(analytics.exports)} detail="all report formats" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <BreakdownCard title="Sections viewed" items={analytics.sectionBreakdown} />
        <BreakdownCard title="Scroll milestones" items={analytics.scrollBreakdown} />
        <BreakdownCard title="Export formats" items={analytics.exportBreakdown} />
        <BreakdownCard title="Stops by reason" items={analytics.failureBreakdown} />
        <BreakdownCard title="Report outcomes" items={analytics.statusBreakdown} />
        <BreakdownCard title="Live and cached" items={analytics.cacheBreakdown} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 xl:col-span-2">
          <h4 className="mb-2 text-sm font-bold text-slate-800">Practices and websites inspected</h4>
          <div className="max-h-72 overflow-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label="Inspected practices and websites">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Practice / website</th>
                  <th className="px-3 py-2 text-right">Browsers</th>
                  <th className="px-3 py-2 text-right">Completed</th>
                  <th className="px-3 py-2 text-right">Stopped</th>
                  <th className="px-3 py-2 text-right">Avg score</th>
                  <th className="px-3 py-2 text-left">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {analytics.practiceRows.length === 0 && <tr><td colSpan={6} className="px-3 py-5 text-center text-slate-500">No inspected websites in this window.</td></tr>}
                {analytics.practiceRows.slice(0, 100).map((row) => (
                  <tr key={row.key} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-800">{row.practiceName || row.domain || row.odsCode}</p>
                      <p className="text-[11px] text-slate-500">{[row.odsCode, row.domain].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="px-3 py-2 text-right">{number(row.visitors)}</td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-700">{number(row.completed)}</td>
                    <td className="px-3 py-2 text-right text-red-700">{number(row.failures)}</td>
                    <td className="px-3 py-2 text-right">{row.averageScore ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDateTime(row.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <h4 className="mb-2 text-sm font-bold text-slate-800">Interaction funnel</h4>
          <dl className="space-y-2 text-xs">
            {analytics.eventBreakdown.map((item) => (
              <div key={item.type} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <dt className="text-slate-600">{EVENT_LABELS[item.type] || item.type}</dt>
                <dd className="font-bold text-slate-800">{number(item.count)}</dd>
              </div>
            ))}
            {analytics.eventBreakdown.length === 0 && <p className="py-4 text-center text-slate-500">No interactions yet.</p>}
          </dl>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><MessageSquare size={15} aria-hidden="true" /> Feedback</h4>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800"><ThumbsUp size={13} aria-hidden="true" /> {number(analytics.useful)} useful</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-800"><ThumbsDown size={13} aria-hidden="true" /> {number(analytics.notUseful)} not useful</span>
          <span className="text-xs text-slate-500">{percent(analytics.useful, analytics.useful + analytics.notUseful)} useful · {number(analytics.dismissals)} dismissed</span>
        </div>
        <div className="max-h-80 overflow-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label="Inspector feedback">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-600">
              <tr><th className="px-3 py-2 text-left">Rating</th><th className="px-3 py-2 text-left">Anonymous feedback</th><th className="px-3 py-2 text-left">Report</th><th className="px-3 py-2 text-left">Recorded</th><th className="px-3 py-2 text-left">Email</th></tr>
            </thead>
            <tbody>
              {visibleFeedback.length === 0 && <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-500">No feedback in this window.</td></tr>}
              {visibleFeedback.map((item) => (
                <tr key={item.feedbackId || item.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-semibold">
                    {item.usefulness === 'useful'
                      ? <span className="inline-flex items-center gap-1 text-emerald-700"><ThumbsUp size={13} aria-hidden="true" /> Useful</span>
                      : <span className="inline-flex items-center gap-1 text-red-700"><ThumbsDown size={13} aria-hidden="true" /> Not useful</span>}
                  </td>
                  <td className="max-w-md whitespace-pre-wrap px-3 py-2 text-slate-700">{item.feedback || <span className="italic text-slate-400">Rating only</span>}</td>
                  <td className="px-3 py-2 text-slate-600">
                    <p>{item.practiceName || item.domain || item.odsCode || 'Not recorded'}</p>
                    <p title={item.visitorId} className="text-[11px] text-slate-400">Browser {shortId(item.visitorId)}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDateTime(item.createdAt)}</td>
                  <td className="px-3 py-2 text-slate-500">{item.hasText ? (item.emailStatus || 'pending') : 'not requested'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <UserCheck size={15} aria-hidden="true" /> Self-verified inspections
          </h4>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">
            {number(visibleSelfVerifications.length)} in this window
          </span>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-slate-600">
          These inspections ran after a user confirmed the practice themselves because automated NHS organisation
          matching failed. The request IP address is retained here for abuse review only, is not shown in any report or
          analytics event, and is deleted after 180 days.
        </p>
        <div className="max-h-80 overflow-auto rounded-lg border border-amber-200 bg-white" tabIndex={0} role="region" aria-label="Self-verified inspections">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-amber-100/70 text-slate-700">
              <tr>
                <th className="px-3 py-2 text-left">When</th>
                <th className="px-3 py-2 text-left">Declared practice</th>
                <th className="px-3 py-2 text-left">Website</th>
                <th className="px-3 py-2 text-left">Why matching failed</th>
                <th className="px-3 py-2 text-left">IP address</th>
                <th className="px-3 py-2 text-left">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {visibleSelfVerifications.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-5 text-center text-slate-500">No self-verified inspections in this window.</td></tr>
              )}
              {visibleSelfVerifications.slice(0, 200).map((record) => {
                const repeats = selfVerificationsByAddress.get(record.ipAddress || 'unknown') || 0;
                return (
                  <tr key={record.selfVerificationId || record.id} className="border-t border-amber-100 align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDateTime(record.createdAt)}</td>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-800">{record.declaredPracticeName || 'Not recorded'}</p>
                      {record.declaredOdsCode && <p className="text-[11px] text-slate-500">ODS {record.declaredOdsCode}</p>}
                    </td>
                    <td className="max-w-xs break-all px-3 py-2 text-slate-600">{record.domain || record.normalizedUrl || '—'}</td>
                    <td className="max-w-xs px-3 py-2 text-slate-500">{record.automatedReason || record.automatedState || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-700">
                      {record.ipAddress || '—'}
                      {repeats > 1 && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-red-100 px-1 py-0.5 font-sans text-[10px] font-bold text-red-800">
                          <ShieldAlert size={10} aria-hidden="true" /> ×{repeats}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                      {record.outcome || 'started'}
                      {Number.isFinite(Number(record.overallScore)) && record.overallScore !== null && (
                        <span className="ml-1 text-slate-400">({record.overallScore})</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <h4 className="mb-2 text-sm font-bold text-slate-800">Recent interaction detail</h4>
        <div className="max-h-80 overflow-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label="Recent inspector interactions">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-600">
              <tr><th className="px-3 py-2 text-left">When</th><th className="px-3 py-2 text-left">Interaction</th><th className="px-3 py-2 text-left">Practice / website</th><th className="px-3 py-2 text-left">Anonymous use</th><th className="px-3 py-2 text-left">Detail</th></tr>
            </thead>
            <tbody>
              {visibleEvents.length === 0 && <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-500">No interactions in this window.</td></tr>}
              {visibleEvents.slice(0, 150).map((event) => {
                const detail = [
                  event.source && `source ${event.source}`,
                  event.status && `status ${event.status}`,
                  event.section && `section ${event.section}`,
                  event.exportFormat && `export ${event.exportFormat}`,
                  Number.isFinite(Number(event.scrollDepth)) && `scroll ${event.scrollDepth}%`,
                  Number.isFinite(Number(event.durationSeconds)) && `${event.durationSeconds}s`,
                ].filter(Boolean).join(' · ');
                return (
                  <tr key={event.eventId || event.id} className="border-t border-slate-100 align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDateTime(event.createdAt)}</td>
                    <td className="px-3 py-2 font-semibold text-slate-800">{EVENT_LABELS[event.eventType] || event.eventType}</td>
                    <td className="px-3 py-2 text-slate-600">
                      <p>{event.practiceName || event.domain || event.odsCode || 'Not yet resolved'}</p>
                      <p className="text-[11px] text-slate-400">{[event.odsCode, event.domain].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      <p title={event.visitorId}>Browser {shortId(event.visitorId)}</p>
                      <p title={event.sessionId} className="text-[11px] text-slate-400">Session {shortId(event.sessionId)}</p>
                    </td>
                    <td className="px-3 py-2 text-slate-500">{detail || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="flex items-center gap-1 text-[11px] leading-relaxed text-slate-400">
        <Clock3 size={12} aria-hidden="true" /> Interaction history begins with this release. Free text stays in the administrator-only feedback store and is emailed only when supplied.
      </p>
    </section>
  );
}
