import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  RefreshCw, Download, Activity, Sparkles, Building2, Network, Stethoscope,
  TrendingUp, Calendar, Filter, X, AlertTriangle, Clock,
} from 'lucide-react';
import {
  listUsageEvents,
  listAnalysisEvents,
  listPracticeUsage,
  listAllAnalyses,
  getLifetimeStats,
} from '../../utils/caipAnalysisStorage';
import { NHS_BLUE, NHS_PURPLE } from '../../constants/colors';
import PracticeAccessAnalytics from './PracticeAccessAnalytics.jsx';

/* ------------------------------------------------------------------ *
 * Date helpers
 * ------------------------------------------------------------------ */
const DAY_MS = 86400000;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TIMEFRAME_PRESETS = [
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: '12m', label: '12 months', days: 365 },
  { key: 'all', label: 'All time', days: null },
  { key: 'custom', label: 'Custom', days: null },
];

const pad = (n) => String(n).padStart(2, '0');
const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = (v) => (v?.toDate?.() || (v ? new Date(v) : null));

function pickGranularity(start, end) {
  const spanD = Math.max(1, (end - start) / DAY_MS);
  return spanD <= 31 ? 'day' : spanD <= 182 ? 'week' : 'month';
}

function bucketKey(date, granularity) {
  const d = new Date(date);
  if (granularity === 'month') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (granularity === 'week') {
    const offset = (d.getDay() + 6) % 7; // days since Monday
    const monday = new Date(d);
    monday.setDate(d.getDate() - offset);
    monday.setHours(0, 0, 0, 0);
    return toISODate(monday);
  }
  return toISODate(d);
}

function bucketLabel(date, granularity) {
  const d = new Date(date);
  if (granularity === 'month') return `${MONTHS_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  return `${pad(d.getDate())} ${MONTHS_SHORT[d.getMonth()]}`;
}

function buildBuckets(start, end, granularity) {
  const buckets = [];
  const cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  if (granularity === 'week') {
    const offset = (cur.getDay() + 6) % 7;
    cur.setDate(cur.getDate() - offset);
  } else if (granularity === 'month') {
    cur.setDate(1);
  }
  let guard = 0;
  while (cur <= end && guard < 1000) {
    buckets.push({ key: bucketKey(cur, granularity), label: bucketLabel(cur, granularity) });
    if (granularity === 'day') cur.setDate(cur.getDate() + 1);
    else if (granularity === 'week') cur.setDate(cur.getDate() + 7);
    else cur.setMonth(cur.getMonth() + 1);
    guard += 1;
  }
  return buckets;
}

const fmtDate = (d) => {
  if (!d) return '—';
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const num = (n) => Number(n || 0).toLocaleString();

/* ------------------------------------------------------------------ *
 * Small presentational helpers
 * ------------------------------------------------------------------ */
const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate' }) => {
  const tones = {
    blue: 'from-blue-50 to-blue-100/40 border-blue-200 text-blue-700',
    purple: 'from-purple-50 to-purple-100/40 border-purple-200 text-purple-700',
    emerald: 'from-emerald-50 to-emerald-100/40 border-emerald-200 text-emerald-700',
    amber: 'from-amber-50 to-amber-100/40 border-amber-200 text-amber-700',
    slate: 'from-slate-50 to-slate-100/40 border-slate-200 text-slate-700',
  };
  return (
    <div className={`bg-gradient-to-br ${tones[tone]} border rounded-xl p-3.5`}>
      <div className="flex items-center gap-1.5 mb-1">
        {Icon && <Icon size={13} className="opacity-70" />}
        <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
      </div>
      <p className="text-2xl font-bold text-slate-800 leading-tight">{value}</p>
      {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
};

const DIMENSIONS = [
  { key: 'icb', label: 'ICB', field: 'icbName', icon: Building2 },
  { key: 'pcn', label: 'PCN', field: 'pcnName', icon: Network },
  { key: 'practice', label: 'Practice', field: 'practiceName', icon: Stethoscope },
];

const LOCAL_TOOLS = [
  { key: 'triage', label: 'Triage Analysis' },
  { key: 'follow_up', label: 'Follow Up Rate Analysis' },
  { key: 'gsf', label: 'GSF Report' },
  { key: 'local_demand_capacity', label: 'Local Demand & Capacity' },
  { key: 'practice_access', label: 'Practice Access Inspector' },
];

const AdminDashboard = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [usageEvents, setUsageEvents] = useState([]);
  const [analysisEvents, setAnalysisEvents] = useState([]);
  const [analysesCache, setAnalysesCache] = useState([]);
  const [practiceUsage, setPracticeUsage] = useState([]);
  const [lifetime, setLifetime] = useState({ totalChecks: 0, totalAnalyses: 0 });

  // Controls — default to All time so the dashboard is populated from the
  // cumulative counters immediately (per-event history fills in over time).
  const [timeframe, setTimeframe] = useState('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [icbFilter, setIcbFilter] = useState('');
  const [pcnFilter, setPcnFilter] = useState('');
  const [practiceQuery, setPracticeQuery] = useState('');
  const [dimension, setDimension] = useState('icb');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [usage, analyses, practices, cache, life] = await Promise.all([
        listUsageEvents(),
        listAnalysisEvents(),
        listPracticeUsage().catch(() => []),
        listAllAnalyses().catch(() => []),
        getLifetimeStats(),
      ]);
      setUsageEvents(usage);
      setAnalysisEvents(analyses);
      setPracticeUsage(practices);
      setAnalysesCache(cache);
      setLifetime(life);
    } catch {
      setError('Failed to load analytics. Check Firestore read permissions for usageEvents / analysisEvents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const isAllTime = timeframe === 'all';

  // odsCode -> { pcnName, icbName, name } so cache analyses (which don't store
  // PCN/ICB) can be attributed to a network / ICB.
  const practiceMeta = useMemo(() => {
    const m = new Map();
    practiceUsage.forEach(p => m.set(p.odsCode, {
      pcnName: p.pcnName || '', icbName: p.icbName || '', name: p.gpName || p.odsCode,
    }));
    return m;
  }, [practiceUsage]);

  // Local-tool actions use the same deployed append-only collection as
  // national look-ups, but are explicitly typed. Legacy records have no type
  // and remain national look-ups for backwards compatibility.
  const nationalUsageEvents = useMemo(
    () => usageEvents.filter(e => e.eventType !== 'local_tool'),
    [usageEvents],
  );
  const localToolEvents = useMemo(
    () => usageEvents.filter(e => e.eventType === 'local_tool'),
    [usageEvents],
  );

  // Per-event stream (used for bounded/custom windows)
  const allEvents = useMemo(() => ([
    ...nationalUsageEvents.map(e => ({
      kind: 'check', odsCode: e.odsCode || '', practiceName: e.gpName || '',
      pcnName: e.pcnName || '', icbName: e.icbName || '', createdAt: e.createdAt || null,
    })),
    ...analysisEvents.map(e => ({
      kind: 'analysis', odsCode: e.odsCode || '', practiceName: e.practiceName || '',
      pcnName: e.pcnName || '', icbName: e.icbName || '', createdAt: e.createdAt || null,
    })),
  ]), [nationalUsageEvents, analysisEvents]);

  // Earliest activity across every source (for the All-time range + chart)
  const earliestActivity = useMemo(() => {
    let min = null;
    const consider = (v) => { const d = toDate(v); if (d && (!min || d < min)) min = d; };
    allEvents.forEach(e => consider(e.createdAt));
    localToolEvents.forEach(e => consider(e.createdAt));
    practiceUsage.forEach(p => consider(p.lastUsed));
    analysesCache.forEach(a => consider(a.generatedAt));
    return min;
  }, [allEvents, localToolEvents, practiceUsage, analysesCache]);

  // Resolve the active date range
  const { rangeStart, rangeEnd, rangeValid } = useMemo(() => {
    const end = new Date();
    if (timeframe === 'custom') {
      const start = customStart ? new Date(`${customStart}T00:00:00`) : null;
      const ce = customEnd ? new Date(`${customEnd}T23:59:59.999`) : end;
      return { rangeStart: start, rangeEnd: ce, rangeValid: !!start && ce >= start };
    }
    if (timeframe === 'all') {
      return { rangeStart: earliestActivity || new Date(end.getTime() - 365 * DAY_MS), rangeEnd: end, rangeValid: true };
    }
    const preset = TIMEFRAME_PRESETS.find(p => p.key === timeframe);
    return { rangeStart: new Date(end.getTime() - (preset?.days || 30) * DAY_MS), rangeEnd: end, rangeValid: true };
  }, [timeframe, customStart, customEnd, earliestActivity]);

  const localEventsInWindow = useMemo(() => {
    if (isAllTime) return localToolEvents;
    if (!rangeValid || !rangeStart) return [];
    return localToolEvents.filter(e => (
      e.createdAt && e.createdAt >= rangeStart && e.createdAt <= rangeEnd
    ));
  }, [isAllTime, localToolEvents, rangeStart, rangeEnd, rangeValid]);

  const localToolKpis = useMemo(() => {
    const count = (action, surface = '') => localEventsInWindow.filter(e => (
      e.action === action && (!surface || e.surface === surface)
    )).length;
    return {
      opens: count('opened'),
      analyses: count('analysis_completed'),
      rptDownloads: count('rpt_downloaded'),
      rptMain: count('rpt_downloaded', 'main'),
      rptGuide: count('rpt_downloaded', 'guide'),
      exports: count('report_exported'),
    };
  }, [localEventsInWindow]);

  const localToolBreakdown = useMemo(() => LOCAL_TOOLS.map(tool => {
    const events = localEventsInWindow.filter(e => e.tool === tool.key);
    const actionCount = (action) => events.filter(e => e.action === action).length;
    const opens = actionCount('opened');
    const analyses = actionCount('analysis_completed');
    const rptDownloads = actionCount('rpt_downloaded');
    const exports = actionCount('report_exported');
    const other = events.length - opens - analyses - rptDownloads - exports;
    const lastActive = events.reduce(
      (latest, event) => (!latest || event.createdAt > latest ? event.createdAt : latest),
      null,
    );
    return { ...tool, opens, analyses, rptDownloads, exports, other, lastActive };
  }), [localEventsInWindow]);

  const passFilters = useCallback((r) => {
    if (icbFilter && r.icbName !== icbFilter) return false;
    if (pcnFilter && r.pcnName !== pcnFilter) return false;
    if (practiceQuery) {
      const q = practiceQuery.toLowerCase();
      if (!(`${r.practiceName} ${r.odsCode}`.toLowerCase().includes(q))) return false;
    }
    return true;
  }, [icbFilter, pcnFilter, practiceQuery]);

  // Unified record set for the active window. Each record has a `weight`
  // (look-ups can carry a cumulative count); analyses always weight 1.
  //  - All time  → cumulative practiceUsage counts + current analyses cache
  //                (authoritative all-time figures we already hold).
  //  - Bounded   → the per-event logs filtered to the window (accurate, and
  //                accrues going forward).
  const records = useMemo(() => {
    const recs = [];
    if (isAllTime) {
      practiceUsage.forEach(p => {
        const rec = {
          kind: 'check', odsCode: p.odsCode, practiceName: p.gpName || p.odsCode,
          pcnName: p.pcnName || '', icbName: p.icbName || '',
          date: toDate(p.lastUsed), weight: p.count || 0,
        };
        if (rec.weight > 0 && passFilters(rec)) recs.push(rec);
      });
      analysesCache.forEach(a => {
        const meta = practiceMeta.get(a.odsCode) || {};
        const rec = {
          kind: 'analysis', odsCode: a.odsCode, practiceName: a.practiceName || meta.name || a.odsCode,
          pcnName: meta.pcnName || '', icbName: meta.icbName || '',
          date: toDate(a.generatedAt), weight: 1,
        };
        if (passFilters(rec)) recs.push(rec);
      });
    } else {
      if (!rangeValid || !rangeStart) return [];
      allEvents.forEach(e => {
        if (!e.createdAt || e.createdAt < rangeStart || e.createdAt > rangeEnd) return;
        if (!passFilters(e)) return;
        recs.push({ ...e, date: e.createdAt, weight: 1 });
      });
    }
    return recs;
  }, [isAllTime, practiceUsage, analysesCache, practiceMeta, allEvents, rangeStart, rangeEnd, rangeValid, passFilters]);

  // KPIs for the selected window
  const kpis = useMemo(() => {
    let checks = 0, analyses = 0;
    const practices = new Set(), icbs = new Set(), pcns = new Set();
    records.forEach(r => {
      if (r.kind === 'check') checks += r.weight; else analyses += 1;
      if (r.odsCode) practices.add(r.odsCode);
      if (r.icbName) icbs.add(r.icbName);
      if (r.pcnName) pcns.add(r.pcnName);
    });
    return { checks, analyses, practices: practices.size, icbs: icbs.size, pcns: pcns.size };
  }, [records]);

  // Filter dropdown options
  const icbOptions = useMemo(() => {
    const set = new Set();
    practiceUsage.forEach(p => p.icbName && set.add(p.icbName));
    allEvents.forEach(e => e.icbName && set.add(e.icbName));
    return [...set].sort();
  }, [practiceUsage, allEvents]);

  const pcnOptions = useMemo(() => {
    const set = new Set();
    const add = (icb, pcn) => { if (pcn && (!icbFilter || icb === icbFilter)) set.add(pcn); };
    practiceUsage.forEach(p => add(p.icbName, p.pcnName));
    allEvents.forEach(e => add(e.icbName, e.pcnName));
    return [...set].sort();
  }, [practiceUsage, allEvents, icbFilter]);

  const activeDim = DIMENSIONS.find(d => d.key === dimension) || DIMENSIONS[0];

  // Breakdown by the selected dimension
  const breakdown = useMemo(() => {
    const map = new Map();
    records.forEach(r => {
      const name = r[activeDim.field] || 'Unknown';
      const cur = map.get(name) || { name, checks: 0, analyses: 0, lastActive: null };
      if (r.kind === 'check') cur.checks += r.weight; else cur.analyses += 1;
      if (r.date && (!cur.lastActive || r.date > cur.lastActive)) cur.lastActive = r.date;
      map.set(name, cur);
    });
    return [...map.values()]
      .map(r => ({ ...r, total: r.checks + r.analyses }))
      .sort((a, b) => b.total - a.total);
  }, [records, activeDim]);

  // Cumulative all-time look-ups from practiceUsage (timeframe-independent)
  const cumulative = useMemo(() => {
    const map = new Map();
    practiceUsage.forEach(p => {
      if (icbFilter && p.icbName !== icbFilter) return;
      if (pcnFilter && p.pcnName !== pcnFilter) return;
      if (practiceQuery) {
        const q = practiceQuery.toLowerCase();
        if (!(`${p.gpName} ${p.odsCode}`.toLowerCase().includes(q))) return;
      }
      const name = activeDim.field === 'icbName' ? (p.icbName || 'Unknown')
        : activeDim.field === 'pcnName' ? (p.pcnName || 'Unknown')
          : (p.gpName || p.odsCode || 'Unknown');
      const cur = map.get(name) || { name, checks: 0, lastUsed: null };
      cur.checks += (p.count || 0);
      const lu = toDate(p.lastUsed);
      if (lu && (!cur.lastUsed || lu > cur.lastUsed)) cur.lastUsed = lu;
      map.set(name, cur);
    });
    return [...map.values()].sort((a, b) => b.checks - a.checks);
  }, [practiceUsage, activeDim, icbFilter, pcnFilter, practiceQuery]);

  // Time-series chart data
  const timeSeries = useMemo(() => {
    let start = rangeStart;
    let end = rangeEnd;
    if (isAllTime) {
      let min = null;
      records.forEach(r => { if (r.date && (!min || r.date < min)) min = r.date; });
      start = min || rangeStart;
      end = new Date();
    }
    if (!rangeValid || !start) return { labels: [], checks: [], analyses: [], granularity: 'day' };
    const granularity = pickGranularity(start, end);
    const buckets = buildBuckets(start, end, granularity);
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    const checks = new Array(buckets.length).fill(0);
    const analyses = new Array(buckets.length).fill(0);
    records.forEach(r => {
      if (!r.date) return;
      const i = idx.get(bucketKey(r.date, granularity));
      if (i === undefined) return;
      if (r.kind === 'check') checks[i] += r.weight; else analyses[i] += 1;
    });
    return { labels: buckets.map(b => b.label), checks, analyses, granularity };
  }, [records, isAllTime, rangeStart, rangeEnd, rangeValid]);

  const hasTimeSeries = timeSeries.checks.some(Boolean) || timeSeries.analyses.some(Boolean);

  const timeSeriesData = {
    labels: timeSeries.labels,
    datasets: [
      { label: 'Data look-ups', data: timeSeries.checks, backgroundColor: NHS_BLUE, borderRadius: 3, maxBarThickness: 28 },
      { label: 'AI analyses', data: timeSeries.analyses, backgroundColor: NHS_PURPLE, borderRadius: 3, maxBarThickness: 28 },
    ],
  };

  const breakdownChartData = {
    labels: breakdown.slice(0, 12).map(r => r.name),
    datasets: [
      { label: 'Data look-ups', data: breakdown.slice(0, 12).map(r => r.checks), backgroundColor: NHS_BLUE, borderRadius: 3 },
      { label: 'AI analyses', data: breakdown.slice(0, 12).map(r => r.analyses), backgroundColor: NHS_PURPLE, borderRadius: 3 },
    ],
  };

  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, padding: 14, font: { size: 11 } } },
      tooltip: {
        backgroundColor: 'rgba(255,255,255,0.95)', titleColor: '#1e293b', bodyColor: '#475569',
        borderColor: '#e2e8f0', borderWidth: 1, padding: 10,
      },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 }, maxRotation: 60, minRotation: 0 } },
      y: { stacked: true, beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', precision: 0 } },
    },
  };

  const horizontalBarOptions = {
    ...barOptions,
    indexAxis: 'y',
    scales: {
      x: { stacked: true, beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', precision: 0 } },
      y: { stacked: true, grid: { display: false }, ticks: { color: '#475569', font: { size: 11 } } },
    },
  };

  const clearFilters = () => { setIcbFilter(''); setPcnFilter(''); setPracticeQuery(''); };
  const hasFilters = icbFilter || pcnFilter || practiceQuery;

  const exportBreakdown = () => {
    const header = `${activeDim.label}\tData look-ups\tAI analyses\tTotal\tLast active`;
    const rows = breakdown.map(r => [r.name, r.checks, r.analyses, r.total, fmtDate(r.lastActive)].join('\t'));
    const content = [header, ...rows].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `caip-usage-${activeDim.key}-${timeframe}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const rangeSummary = timeframe === 'custom' && !rangeValid
    ? 'Choose a start date'
    : `${fmtDate(rangeStart)} – ${fmtDate(rangeEnd)}`;

  return (
    <div className="space-y-5">
      {/* Lifetime running totals (never reset on the monthly cache clear) */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Lifetime totals (since launch)</p>
          <button onClick={fetchAll} className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={Activity} tone="blue" label="Data look-ups" value={num(lifetime.totalChecks)} sub="Running total" />
          <StatCard icon={Sparkles} tone="purple" label="AI analyses" value={num(lifetime.totalAnalyses)} sub="Running total — survives resets" />
          <StatCard icon={Stethoscope} tone="emerald" label="Practices tracked" value={num(practiceUsage.length)} sub="Distinct practices" />
          <StatCard icon={Building2} tone="amber" label="ICBs reached" value={num(icbOptions.length)} sub="Distinct ICBs" />
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
          <AlertTriangle size={14} className="text-amber-600 shrink-0" />
          <p className="text-sm text-amber-700">{error}</p>
        </div>
      )}

      {/* Timeframe + filter controls */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 mr-1">
            <Calendar size={13} /> Timeframe
          </span>
          {TIMEFRAME_PRESETS.map(p => (
            <button
              key={p.key}
              onClick={() => setTimeframe(p.key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                timeframe === p.key
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
              }`}
            >
              {p.label}
            </button>
          ))}
          {timeframe === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)}
                className="px-2 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-400" />
              <span className="text-xs text-slate-400">to</span>
              <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)}
                className="px-2 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-400" />
            </div>
          )}
          <span className="text-xs text-slate-400 ml-auto">{rangeSummary}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 mr-1">
            <Filter size={13} /> Highlight
          </span>
          <select
            value={icbFilter}
            onChange={e => { setIcbFilter(e.target.value); setPcnFilter(''); }}
            className="px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 max-w-[200px]"
          >
            <option value="">All ICBs</option>
            {icbOptions.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          <select
            value={pcnFilter}
            onChange={e => setPcnFilter(e.target.value)}
            className="px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 max-w-[200px]"
          >
            <option value="">All PCNs</option>
            {pcnOptions.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          <input
            type="text"
            value={practiceQuery}
            onChange={e => setPracticeQuery(e.target.value)}
            placeholder="Practice name or ODS…"
            className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-400 min-w-[160px]"
          />
          {hasFilters && (
            <button onClick={clearFilters} className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">
              <X size={12} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Local browser tools: kept separate from national lookup totals. */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-emerald-600" />
          <div>
            <h4 className="text-sm font-bold text-slate-700">Local tool usage</h4>
            <p className="text-[11px] text-slate-400">Selected timeframe · recorded from this release onward</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={Activity} tone="emerald" label="Tool opens" value={num(localToolKpis.opens)} sub="navigation entries" />
          <StatCard icon={TrendingUp} tone="blue" label="Analyses run" value={num(localToolKpis.analyses)} sub="upload or sample" />
          <StatCard
            icon={Download}
            tone="amber"
            label="RPT downloads"
            value={num(localToolKpis.rptDownloads)}
            sub={`${num(localToolKpis.rptMain)} main · ${num(localToolKpis.rptGuide)} guide`}
          />
          <StatCard icon={Download} tone="purple" label="Report exports" value={num(localToolKpis.exports)} sub="PDF or workbook" />
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2">Local tool</th>
                <th className="text-right px-3 py-2">Opens</th>
                <th className="text-right px-3 py-2">Analyses</th>
                <th className="text-right px-3 py-2">RPT downloads</th>
                <th className="text-right px-3 py-2">Exports</th>
                <th className="text-right px-3 py-2">Other actions</th>
                <th className="text-left px-3 py-2">Last active</th>
              </tr>
            </thead>
            <tbody>
              {localToolBreakdown.map(tool => (
                <tr key={tool.key} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800">{tool.label}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{num(tool.opens)}</td>
                  <td className="px-3 py-2 text-right text-blue-700 font-medium">{num(tool.analyses)}</td>
                  <td className="px-3 py-2 text-right text-amber-700 font-medium">{num(tool.rptDownloads)}</td>
                  <td className="px-3 py-2 text-right text-purple-700">{num(tool.exports)}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{num(tool.other)}</td>
                  <td className="px-3 py-2 text-slate-500">{fmtDate(tool.lastActive)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <PracticeAccessAnalytics />

      {/* Windowed KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard icon={Activity} tone="blue" label="Look-ups" value={num(kpis.checks)} sub={isAllTime ? 'all time' : 'in window'} />
        <StatCard icon={Sparkles} tone="purple" label="AI analyses" value={num(kpis.analyses)} sub={isAllTime ? 'cached now' : 'in window'} />
        <StatCard icon={Stethoscope} label="Practices" value={num(kpis.practices)} sub="active" />
        <StatCard icon={Network} label="PCNs" value={num(kpis.pcns)} sub="active" />
        <StatCard icon={Building2} label="ICBs" value={num(kpis.icbs)} sub="active" />
      </div>

      {/* Activity over time */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <TrendingUp size={16} className="text-slate-500" />
          <h4 className="text-sm font-bold text-slate-700">Activity over time</h4>
          <span className="text-[11px] text-slate-400 ml-auto">by {timeSeries.granularity}</span>
        </div>
        <div className="h-64">
          {hasTimeSeries
            ? <Bar data={timeSeriesData} options={barOptions} />
            : <div className="h-full flex items-center justify-center text-sm text-slate-400">No activity recorded in this window yet.</div>}
        </div>
        {isAllTime && hasTimeSeries && (
          <p className="text-[11px] text-slate-400 mt-2">
            All-time look-ups are placed at each practice's most recent use; analyses at their generation date.
            Pick a shorter timeframe for exact per-event timing (logged from launch onward).
          </p>
        )}
      </div>

      {/* Breakdown by dimension */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-bold text-slate-700">Breakdown</h4>
          <div className="flex items-center gap-1 ml-1">
            {DIMENSIONS.map(d => {
              const Icon = d.icon;
              return (
                <button
                  key={d.key}
                  onClick={() => setDimension(d.key)}
                  className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    dimension === d.key
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <Icon size={12} /> {d.label}
                </button>
              );
            })}
          </div>
          <button
            onClick={exportBreakdown}
            disabled={breakdown.length === 0}
            className={`flex items-center gap-1 text-xs ml-auto ${breakdown.length === 0 ? 'text-slate-300' : 'text-blue-600 hover:text-blue-700'}`}
          >
            <Download size={12} /> Export .txt
          </button>
        </div>

        {breakdown.length > 0 && (
          <div style={{ height: `${Math.max(140, Math.min(breakdown.length, 12) * 26 + 60)}px` }}>
            <Bar data={breakdownChartData} options={horizontalBarOptions} />
          </div>
        )}

        <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2">{activeDim.label}</th>
                <th className="text-right px-3 py-2">Look-ups</th>
                <th className="text-right px-3 py-2">AI analyses</th>
                <th className="text-right px-3 py-2">Total</th>
                <th className="text-left px-3 py-2">Last active</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-4 text-slate-500 text-center">No activity for this window/filter yet.</td></tr>
              )}
              {breakdown.map((r, i) => (
                <tr key={`${r.name}-${i}`} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-3 py-2 text-slate-800">{r.name}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{num(r.checks)}</td>
                  <td className="px-3 py-2 text-right text-purple-700 font-medium">{num(r.analyses)}</td>
                  <td className="px-3 py-2 text-right text-slate-800 font-semibold">{num(r.total)}</td>
                  <td className="px-3 py-2 text-slate-500">{fmtDate(r.lastActive)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* All-time cumulative look-ups (shown when a bounded window is active) */}
      {!isAllTime && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-slate-500" />
            <h4 className="text-sm font-bold text-slate-700">All-time look-ups by {activeDim.label.toLowerCase()}</h4>
            <span className="text-[11px] text-slate-400 ml-auto">cumulative counters · ignores timeframe</span>
          </div>
          <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">{activeDim.label}</th>
                  <th className="text-right px-3 py-2">Total look-ups</th>
                  <th className="text-left px-3 py-2">Last used</th>
                </tr>
              </thead>
              <tbody>
                {cumulative.length === 0 && (
                  <tr><td colSpan={3} className="px-3 py-4 text-slate-500 text-center">No cumulative usage recorded.</td></tr>
                )}
                {cumulative.slice(0, 100).map((r, i) => (
                  <tr key={`${r.name}-${i}`} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 text-slate-800">{r.name}</td>
                    <td className="px-3 py-2 text-right text-slate-800 font-semibold">{num(r.checks)}</td>
                    <td className="px-3 py-2 text-slate-500">{fmtDate(r.lastUsed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="text-[11px] text-slate-400 leading-relaxed">
        "All time" uses the cumulative counters and current analyses you already hold, so it reflects all
        activity since launch. Shorter timeframes are built from per-event logging, which began when this
        feature was deployed and fills in going forward. Lifetime totals are unaffected by the monthly AI-cache reset.
      </p>
    </div>
  );
};

export default AdminDashboard;
