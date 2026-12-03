import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, AlertTriangle, Archive, CalendarClock, CheckCircle, Loader2, Mail, Play,
  RefreshCw, XCircle,
} from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth.js';
import AiModelCard from './AiModelCard.jsx';
import { COMPLETION_WINDOW_LABELS as WINDOW_LABELS } from '../../utils/caipSchedule';

/**
 * Monthly scheduled CAIP Analyses, for administrators.
 *
 * After a national data refresh is deployed, the administrator confirms it
 * here. That moves earlier months' cached analyses into history (so practices can read
 * last month's and see what changed), queues one OpenAI background job per
 * scheduled practice or PCN, plus optionally the most-viewed practices, and as
 * each finishes, emails it to its subscribers. Progress is collected by a cron
 * every 15 minutes, or on demand.
 */

const DEFAULT_POPULAR_COUNT = 25;
const MAX_POPULAR_COUNT = 500;

const API = '/api/caip-admin';

const RUN_STATUS_STYLES = {
  running: 'bg-blue-100 text-blue-800',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-slate-200 text-slate-700',
  superseded: 'bg-slate-200 text-slate-700',
};

const JOB_STATUS = {
  queued: { label: 'Queued', tone: 'bg-slate-100 text-slate-700' },
  submitting: { label: 'Submitting', tone: 'bg-slate-100 text-slate-700' },
  submitted: { label: 'With OpenAI', tone: 'bg-blue-100 text-blue-800' },
  notifying: { label: 'Emailing', tone: 'bg-indigo-100 text-indigo-800' },
  completed: { label: 'Emailed', tone: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Failed', tone: 'bg-red-100 text-red-700' },
  skipped: { label: 'Skipped', tone: 'bg-amber-100 text-amber-800' },
  cancelled: { label: 'Cancelled', tone: 'bg-slate-200 text-slate-600' },
};

async function call(method, body) {
  const response = await adminFetch(API, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.code = data.code;
    throw error;
  }
  return data;
}

const formatDateTime = (millis) => (millis
  ? new Date(millis).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '—');

const formatNumber = value => Number(value || 0).toLocaleString('en-GB');

/** Loads the AI configuration on its own, for tabs that only need the model readout. */
export function AiModelPanel() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    adminFetch(`${API}?view=config`)
      .then(response => response.json().then(data => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (ok) setConfig(data.config);
        else setError(data.error || 'Could not read the AI configuration.');
      })
      .catch(() => { if (!cancelled) setError('Could not read the AI configuration.'); });
    return () => { cancelled = true; };
  }, []);
  if (error) return <p className="text-xs text-amber-700">{error}</p>;
  return config ? <AiModelCard config={config} /> : <p className="text-xs text-slate-500">Loading AI configuration…</p>;
}

function Notice({ result }) {
  if (!result) return null;
  const success = result.type === 'success';
  return (
    <div className={`flex items-start gap-2 rounded-lg p-2.5 text-xs ${success ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`} role="status">
      {success ? <CheckCircle size={14} className="mt-0.5 shrink-0" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" />}
      <span>{result.message}</span>
    </div>
  );
}

export default function CaipMonthlyRuns() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [checkedLive, setCheckedLive] = useState(false);
  const [runAgain, setRunAgain] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);
  // How many of the most-viewed practices to prepare in advance; starts from last run's choice.
  const [popularCount, setPopularCount] = useState(null);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      setOverview(await call('GET'));
      setLoadError('');
    } catch (error) {
      setLoadError(error.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const effectivePopularCount = popularCount ?? overview?.runs?.find(item => typeof item.popularRequested === 'number')?.popularRequested ?? DEFAULT_POPULAR_COUNT;
  const popularPreview = useMemo(() => {
    if (!overview) return [];
    const scheduled = new Set((overview.schedules || []).map(schedule => schedule.odsCode));
    return (overview.popularPractices || [])
      .slice(0, effectivePopularCount)
      .filter(item => !scheduled.has(item.odsCode));
  }, [overview, effectivePopularCount]);

  const running = overview?.currentRun?.status === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load({ quiet: true });
    }, 30_000);
    return () => clearInterval(timer);
  }, [running, load]);

  const advance = async () => {
    setBusy('advance');
    setResult(null);
    try {
      const { result: tick } = await call('POST', { action: 'advance' });
      const message = tick.idle ? 'Nothing is running.'
        : tick.locked ? 'Another check is already in progress; try again in a minute.'
          : `Submitted ${tick.submitted}, reused ${tick.reused}, finished ${tick.completed}, emailed ${tick.notified}, failed ${tick.failed}.`;
      setResult({ type: 'success', message });
    } catch (error) {
      setResult({ type: 'error', message: error.message });
    } finally {
      setBusy('');
      load({ quiet: true });
    }
  };

  const startRun = async () => {
    const month = overview?.latestDataMonth?.label;
    setBusy('start');
    setResult(null);
    try {
      const { run } = await call('POST', { action: 'start-run', month, force: runAgain, popularCount: effectivePopularCount });
      setConfirming(false);
      setCheckedLive(false);
      setRunAgain(false);
      const archived = `Archived ${run.archivedAnalyses ?? run.deletedAnalyses} of last month’s analyses`;
      const queued = `${run.scheduledPracticeCount ?? run.practiceCount} scheduled + ${run.popularPracticeCount || 0} most viewed`;
      setResult({
        type: 'success',
        message: `${run.month} confirmed. ${archived} and queued ${run.practiceCount} analyses (${queued}; ${run.subscriberCount} subscriber${run.subscriberCount === 1 ? '' : 's'}). Submitting to OpenAI…`,
      });
      await load({ quiet: true });
      if (run.practiceCount > 0) {
        const { result: tick } = await call('POST', { action: 'advance' });
        setResult({
          type: 'success',
          message: `${run.month} confirmed: ${archived}; ${tick.submitted || 0} of ${run.practiceCount} analyses (${queued}) submitted to OpenAI${tick.reused ? `, ${tick.reused} reused` : ''}. Subscribers are emailed as each analysis finishes; progress is checked every 15 minutes.`,
        });
      }
    } catch (error) {
      setResult({ type: 'error', message: error.message });
    } finally {
      setBusy('');
      load({ quiet: true });
    }
  };

  const cancelRun = async () => {
    if (!confirmCancel) { setConfirmCancel(true); return; }
    setBusy('cancel');
    setResult(null);
    try {
      const { result: cancelled } = await call('POST', { action: 'cancel-run', runId: overview.currentRun.id });
      setResult({ type: 'success', message: `Run cancelled; ${cancelled.cancelledJobs} unfinished job(s) stopped.` });
    } catch (error) {
      setResult({ type: 'error', message: error.message });
    } finally {
      setBusy('');
      setConfirmCancel(false);
      load({ quiet: true });
    }
  };

  const removeSubscription = async (subscriptionId) => {
    if (confirmRemove !== subscriptionId) { setConfirmRemove(subscriptionId); return; }
    setBusy(`remove:${subscriptionId}`);
    try {
      await call('POST', { action: 'remove-subscription', subscriptionId });
      setResult({ type: 'success', message: 'Subscriber removed.' });
    } catch (error) {
      setResult({ type: 'error', message: error.message });
    } finally {
      setBusy('');
      setConfirmRemove(null);
      load({ quiet: true });
    }
  };

  if (loading && !overview) {
    return <p className="py-6 text-center text-sm text-slate-500"><Loader2 size={16} className="mr-2 inline animate-spin" />Loading monthly runs…</p>;
  }
  if (loadError && !overview) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <AlertTriangle size={14} className="shrink-0 text-amber-600" />
        <p className="text-sm text-amber-800">{loadError}</p>
      </div>
    );
  }

  const latest = overview.latestDataMonth;
  const run = overview.currentRun;
  const counts = run?.counts || {};
  const existing = overview.latestRunForMonth;
  const needsRunAgain = Boolean(existing);
  const canStart = Boolean(latest?.label) && overview.config.apiKeyConfigured && checkedLive && (!needsRunAgain || runAgain);

  return (
    <div className="space-y-5">
      <AiModelCard config={overview.config} />

      {/* Confirm the data refresh */}
      <div className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
              <CalendarClock size={15} aria-hidden="true" />
              Monthly data refresh
            </p>
            <p className="mt-1 text-xs text-indigo-900/80">
              Live data month on caip.app: <strong>{latest?.label || 'unavailable'}</strong>
              {latest?.error ? ` (${latest.error})` : ''}
            </p>
          </div>
          <button onClick={() => load()} className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[
            ['Scheduled practices & PCNs', overview.totals.practices],
            ['Subscribers', overview.totals.subscribers],
            ['Cached analyses', overview.analysesCount ?? '—'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-indigo-100 bg-white p-2.5 text-center">
              <p className="text-xl font-bold text-slate-900">{value}</p>
              <p className="text-[11px] text-slate-500">{label}</p>
            </div>
          ))}
        </div>

        {latest?.label && (needsRunAgain ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900" data-testid="monthly-run-status">
            <CheckCircle size={14} className="mt-0.5 shrink-0" />
            <span>
              <strong>{latest.label} is confirmed</strong> ({existing.status === 'running' ? 'analyses in progress' : 'all done'}).
              Nothing to do until NHS England’s next data is live on caip.app; this panel will ask again then.
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-1.5 rounded-lg border border-indigo-200 bg-white p-2.5 text-xs text-indigo-950" data-testid="monthly-run-status">
            <CalendarClock size={14} className="mt-0.5 shrink-0 text-indigo-600" />
            <span>
              <strong>Once for {latest.label}:</strong> its data is live but the monthly analyses haven’t been sent.
              Confirm below and the rest is automatic. You’re asked once per data month, not every time you sign in.
              Practices can still generate their own analysis on the dashboard at any time.
            </span>
          </p>
        ))}

        {!confirming ? (
          <button
            onClick={() => { setConfirming(true); setResult(null); }}
            disabled={!latest?.label || Boolean(busy)}
            className={needsRunAgain
              ? 'inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40'
              : 'inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40'}
          >
            <Play size={14} />
            {needsRunAgain ? `Run ${latest.label} again…` : `Confirm ${latest?.label || 'data'} refresh & run monthly analyses`}
          </button>
        ) : (
          <div className="space-y-3 rounded-lg border border-indigo-200 bg-white p-3">
            <p className="text-sm font-semibold text-slate-800">This will:</p>
            <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-700">
              <li>Move the cached CAIP analyses from earlier months into history, so every practice gets one written from {latest.label} data while last month’s stays readable, with what changed. Analyses already written from {latest.label} data stay as they are.</li>
              <li>Queue {overview.totals.practices} scheduled practice{overview.totals.practices === 1 ? '' : 's'} and PCNs, plus {popularPreview.length} of the most-viewed practices, with <span className="font-mono">{overview.config.scheduled.model}</span> in background mode ({WINDOW_LABELS[overview.config.scheduled.completionWindow]}).</li>
              <li>{needsRunAgain
                ? `Regenerate every analysis, even those already written from ${latest.label} data.`
                : `Send, rather than pay for again, any ${latest.label} analysis a practice has already generated on the dashboard.`}</li>
              <li>Email each of the {overview.totals.subscribers} subscriber{overview.totals.subscribers === 1 ? '' : 's'} as their analysis finishes, and email you a summary at the end. Most-viewed practices are only prepared, not emailed.</li>
            </ol>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
              <label className="flex flex-wrap items-center gap-2">
                <span>Also prepare the</span>
                <input
                  type="number"
                  min={0}
                  max={MAX_POPULAR_COUNT}
                  step={1}
                  value={effectivePopularCount}
                  onChange={event => setPopularCount(Math.max(0, Math.min(MAX_POPULAR_COUNT, Math.floor(Number(event.target.value) || 0))))}
                  className="w-20 rounded border border-slate-300 px-2 py-1 text-right"
                  aria-label="Number of most-viewed practices to prepare"
                />
                <span>most-viewed practices (opened in the last 60 days), so most visitors find an analysis waiting.</span>
              </label>
              <p className="mt-1.5 text-slate-500">
                Adds {popularPreview.length} not already scheduled
                {popularPreview.length > 0 && <>: {popularPreview.slice(0, 6).map(item => item.practiceName).join(', ')}{popularPreview.length > 6 ? ` and ${popularPreview.length - 6} more` : ''}</>}.
              </p>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={checkedLive} onChange={event => setCheckedLive(event.target.checked)} className="mt-0.5" />
              I’ve checked the {latest.label} data is live and correct on caip.app.
            </label>
            {needsRunAgain && (
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={runAgain} onChange={event => setRunAgain(event.target.checked)} className="mt-0.5" />
                Run again: cancel the existing {latest.label} run and generate fresh analyses.
              </label>
            )}
            {!overview.config.apiKeyConfigured && <p className="text-xs text-red-700">OPENAI_KEY is not set, so nothing can be generated.</p>}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={startRun}
                disabled={!canStart || Boolean(busy)}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                {busy === 'start' ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
                {busy === 'start' ? 'Working…' : `Archive analyses & prepare ${overview.totals.practices + popularPreview.length} analyses`}
              </button>
              <button
                onClick={() => { setConfirming(false); setCheckedLive(false); setRunAgain(false); }}
                disabled={busy === 'start'}
                className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        <Notice result={result} />
      </div>

      {/* Current run */}
      {run && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800">
              {run.month} run{' '}
              <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${RUN_STATUS_STYLES[run.status] || 'bg-slate-100 text-slate-700'}`}>{run.status}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {run.status === 'running' && (
                <>
                  <button
                    onClick={advance}
                    disabled={Boolean(busy)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    {busy === 'advance' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    Check progress now
                  </button>
                  <button
                    onClick={cancelRun}
                    disabled={Boolean(busy)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${confirmCancel ? 'bg-red-600 text-white' : 'border border-red-300 text-red-700 hover:bg-red-50'}`}
                  >
                    <XCircle size={12} /> {confirmCancel ? 'Confirm cancel' : 'Cancel run'}
                  </button>
                </>
              )}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Started {formatDateTime(run.createdAt)}{run.triggeredBy ? ` by ${run.triggeredBy}` : ''}
            {run.completedAt ? ` · finished ${formatDateTime(run.completedAt)}` : ''}
            {' · '}{run.model} · {WINDOW_LABELS[run.completionWindow] || run.completionWindow}
          </p>
          {run.lastError && <p className="text-xs text-red-700">{run.lastError}</p>}

          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              ['Queued', (counts.queued || 0) + (counts.submitting || 0)],
              ['With OpenAI', counts.submitted || 0],
              ['Emailing', counts.notifying || 0],
              ['Done', counts.completed || 0],
              ['Failed', counts.failed || 0],
              ['Skipped', counts.skipped || 0],
            ].map(([label, value]) => (
              <span key={label} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">{label}: <strong>{value}</strong></span>
            ))}
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">Emails sent: <strong>{run.emailsSent || 0}</strong></span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">
              Tokens in/out: <strong>{formatNumber(run.usage?.inputTokens)} / {formatNumber(run.usage?.outputTokens)}</strong>
            </span>
          </div>

          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Practice</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-left">Submitted</th>
                  <th className="px-3 py-2 text-left">Finished</th>
                  <th className="px-3 py-2 text-left">Emails</th>
                  <th className="px-3 py-2 text-left">Detail</th>
                </tr>
              </thead>
              <tbody>
                {(run.jobs || []).length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-500">No practices were scheduled for this run.</td></tr>
                )}
                {(run.jobs || []).map(job => (
                  <tr key={job.odsCode} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2">
                      <span className="text-slate-800">{job.practiceName}</span>
                      <span className="ml-1.5 font-mono text-slate-400">{job.odsCode}</span>
                      {job.reason === 'popular' && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">most viewed</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${JOB_STATUS[job.status]?.tone || 'bg-slate-100 text-slate-700'}`}>
                        {JOB_STATUS[job.status]?.label || job.status}
                      </span>
                      {job.reused && <span className="ml-1 text-slate-500">reused</span>}
                      {job.windowFallback && <span className="ml-1 text-amber-700" title={job.windowError || ''}>full price</span>}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{formatDateTime(job.submittedAt)}</td>
                    <td className="px-3 py-2 text-slate-500">{formatDateTime(job.completedAt)}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {job.reason === 'popular' && !job.emailsSent ? '—' : job.emailsSent || 0}{job.emailsFailed ? <span className="text-red-600"> ({job.emailsFailed} failed)</span> : null}
                    </td>
                    <td className="max-w-xs px-3 py-2 text-slate-500">{job.error || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Scheduled practices */}
      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Mail size={14} className="text-indigo-600" /> Scheduled practices &amp; PCNs ({overview.schedules.length})
        </p>
        {overview.schedules.length === 0 ? (
          <p className="text-xs text-slate-500">No practice has set up a monthly analysis yet. Practices sign up from the “Email me monthly” button on their dashboard.</p>
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Practice</th>
                  <th className="px-3 py-2 text-left">Subscribers</th>
                  <th className="px-3 py-2 text-left">Last analysis</th>
                </tr>
              </thead>
              <tbody>
                {overview.schedules.map(schedule => (
                  <tr key={schedule.odsCode} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2">
                      <span className="text-slate-800">{schedule.practiceName}</span>
                      <span className="ml-1.5 font-mono text-slate-400">{schedule.odsCode}</span>
                    </td>
                    <td className="px-3 py-2">
                      <ul className="space-y-1">
                        {schedule.subscribers.map(subscriber => (
                          <li key={subscriber.id} className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-700">{subscriber.email}</span>
                            <button
                              onClick={() => removeSubscription(subscriber.id)}
                              disabled={Boolean(busy)}
                              className={`rounded px-1.5 py-0.5 text-[11px] ${confirmRemove === subscriber.id ? 'bg-red-600 text-white' : 'text-red-600 hover:bg-red-50'}`}
                            >
                              {busy === `remove:${subscriber.id}` ? 'Removing…' : confirmRemove === subscriber.id ? 'Confirm remove' : 'Remove'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="px-3 py-2 text-slate-500">{schedule.lastRunMonth || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent runs */}
      {overview.runs.length > 0 && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold text-slate-800">Recent runs</p>
          <ul className="divide-y divide-slate-100 text-xs">
            {overview.runs.map(item => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium text-slate-800">{item.month}</span>
                <span className={`rounded-full px-2 py-0.5 ${RUN_STATUS_STYLES[item.status] || 'bg-slate-100 text-slate-700'}`}>{item.status}</span>
                <span className="text-slate-500">
                  {formatDateTime(item.createdAt)} · {item.counts?.completed || 0}/{item.practiceCount || 0} completed
                  {item.popularPracticeCount ? ` (${item.popularPracticeCount} most viewed)` : ''}
                  {item.counts?.failed ? ` · ${item.counts.failed} failed` : ''} · {item.archivedAnalyses ?? item.deletedAnalyses ?? 0} analyses archived
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
