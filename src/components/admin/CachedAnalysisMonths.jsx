import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Archive, CheckCircle, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth.js';

/**
 * The cached CAIP analyses month by month, for administrators. One month can be
 * archived (kept in history for "What changed since last month", and removed
 * from the cache so those practices get a fresh analysis) or deleted outright,
 * leaving every other month in place.
 */

const API = '/api/caip-admin';

async function call(path, options) {
  const response = await adminFetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

const formatDate = millis => (millis
  ? new Date(millis).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  : null);

function generatedRange(group) {
  const first = formatDate(group.firstGeneratedAt);
  const last = formatDate(group.lastGeneratedAt);
  if (!first) return '—';
  return first === last ? first : `${first} – ${last}`;
}

const monthName = month => month || 'No month recorded';

/**
 * @param {object} props
 * @param {*} [props.refreshToken] - reloads the months whenever it changes (the page's analysis list)
 * @param {Function} [props.onChanged] - called after a month is archived or deleted
 */
export default function CachedAnalysisMonths({ refreshToken = null, onChanged }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSummary(await call(`${API}?view=cached-months`));
      setLoadError('');
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshToken]);

  const act = async (action, month) => {
    if (confirm?.action !== action || confirm?.month !== month) {
      setConfirm({ action, month });
      setResult(null);
      return;
    }
    setConfirm(null);
    setBusy({ action, month });
    setResult(null);
    try {
      const { result: done } = await call(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: `${action}-month`, month }),
      });
      const name = monthName(month);
      setResult({
        type: 'success',
        message: action === 'archive'
          ? `Archived ${done.archived} ${name} analys${done.archived === 1 ? 'is' : 'es'}${done.cleared > done.archived ? ` (${done.cleared - done.archived} could not be archived and were removed)` : ''}. Those practices get a fresh analysis next time, with what changed since ${name}.`
          : `Deleted ${done.deleted} ${name} analys${done.deleted === 1 ? 'is' : 'es'}.`,
      });
      // The page reloads its analysis list, which brings a new refreshToken.
      if (onChanged) onChanged();
      else load();
    } catch (error) {
      setResult({ type: 'error', message: error.message });
    } finally {
      setBusy(null);
    }
  };

  const latest = summary?.latestDataMonth || null;
  const months = Array.isArray(summary?.months) ? summary.months : [];
  const comparison = summary?.comparison || null;
  const comparisonCached = comparison ? months.find(group => group.month === comparison.month) : null;

  return (
    <section className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4" aria-labelledby="cached-months-heading">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p id="cached-months-heading" className="text-sm font-semibold text-indigo-950">Analyses by month</p>
          <p className="mt-1 text-xs text-indigo-900/80">
            <strong>Archive</strong> keeps a month’s analyses for “What changed since last month” and takes them out of the cache, so those practices get a fresh analysis. <strong>Delete</strong> removes them for good. Other months are not touched.
          </p>
        </div>
        <button type="button" onClick={load} className="flex shrink-0 items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {comparison && latest && (
        comparisonCached && !comparison.archived ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            {latest} analyses compare with {comparison.month}, but none of {comparison.month} is archived yet.
            Archive the {comparisonCached.count} cached {comparison.month} analyses to show what changed as soon as those practices generate their {latest} analysis.
          </p>
        ) : (
          <p className="text-xs text-indigo-900/80">
            {latest} analyses compare with {comparison.month}: {comparison.archived == null ? 'archive count unavailable' : `${comparison.archived.toLocaleString('en-GB')} archived`}.
          </p>
        )
      )}

      {result && (
        <div className={`flex items-start gap-2 rounded-lg p-2.5 text-xs ${result.type === 'success' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`} role="status">
          {result.type === 'success' ? <CheckCircle size={14} className="mt-0.5 shrink-0" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" />}
          <span>{result.message}</span>
        </div>
      )}

      {loading && !summary ? (
        <p className="text-xs text-slate-500">Loading months…</p>
      ) : loadError ? (
        <p className="text-xs text-red-700">{loadError}</p>
      ) : months.length === 0 ? (
        <p className="text-xs text-slate-500">No analyses are cached.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Data month</th>
                <th className="px-3 py-2 text-right">Cached</th>
                <th className="hidden px-3 py-2 text-left sm:table-cell">Generated</th>
                <th className="px-3 py-2 text-right">Archived</th>
                <th className="px-3 py-2 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {months.map((group) => {
                const isLive = group.month === latest;
                const working = busy?.month === group.month;
                const confirming = confirm?.month === group.month ? confirm.action : null;
                return (
                  <tr key={group.month || 'none'} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2 text-slate-800">
                      <span className="font-medium">{monthName(group.month)}</span>
                      {isLive && <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">Live data</span>}
                      {group.scheduled > 0 && <span className="ml-2 text-[11px] text-slate-500">{group.scheduled} from monthly runs</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-800">{group.count.toLocaleString('en-GB')}</td>
                    <td className="hidden px-3 py-2 text-slate-500 sm:table-cell">{generatedRange(group)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">{group.archived == null ? '—' : group.archived.toLocaleString('en-GB')}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {group.month && (
                          <button
                            type="button"
                            onClick={() => act('archive', group.month)}
                            disabled={Boolean(busy)}
                            className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors disabled:opacity-40 ${confirming === 'archive' ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'border border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50'}`}
                          >
                            {working && busy.action === 'archive' ? <Loader2 size={12} className="animate-spin" /> : <Archive size={12} />}
                            {working && busy.action === 'archive' ? 'Archiving…' : confirming === 'archive' ? `Confirm: archive ${group.count}` : 'Archive'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => act('delete', group.month)}
                          disabled={Boolean(busy)}
                          className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors disabled:opacity-40 ${confirming === 'delete' ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-red-200 bg-white text-red-700 hover:bg-red-50'}`}
                        >
                          {working && busy.action === 'delete' ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          {working && busy.action === 'delete' ? 'Deleting…' : confirming === 'delete' ? `Confirm: delete ${group.count}` : 'Delete'}
                        </button>
                      </div>
                      {confirming && (
                        <p className={`mt-1 text-right text-[11px] ${confirming === 'delete' ? 'text-red-600' : 'text-indigo-700'}`}>
                          {confirming === 'delete' ? 'Click again to delete. This cannot be undone.' : 'Click again to archive.'}
                          {isLive ? ` These practices will need a new ${group.month} analysis.` : ''}
                        </p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
