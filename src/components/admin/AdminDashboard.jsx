import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Bar } from 'react-chartjs-2';
import './adminCharts';
import {
  RefreshCw,
  Download,
  Activity,
  Sparkles,
  Building2,
  Network,
  Stethoscope,
  Calendar,
  X,
  Info,
} from 'lucide-react';
import {
  listUsageEvents,
  listAnalysisEvents,
  listPracticeUsage,
  getLifetimeStats,
} from '../../utils/caipAnalysisStorage';
import {
  ANALYTICS_PRESETS,
  analyticsDay,
  formatAnalyticsDay,
  resolveAnalyticsRange,
  inAnalyticsRange,
  buildNationalActivity,
  filterNationalActivity,
  firstActivityDay,
  activityTotals,
  activityBreakdown,
  lifetimeBreakdown,
  buildActivitySeries,
} from '../../utils/adminDashboardAnalytics';
import { NHS_BLUE, NHS_PURPLE } from '../../constants/colors';
import PracticeAccessAnalytics from './PracticeAccessAnalytics.jsx';
import './admin-dashboard.css';

const DIMENSIONS = [
  { key: 'icb', label: 'ICB' },
  { key: 'pcn', label: 'PCN' },
  { key: 'practice', label: 'Practice' },
];
const VIEWS = [
  { key: 'national', label: 'National usage', description: 'Look-ups & CAIP analyses' },
  { key: 'local', label: 'Local tools', description: 'Opens, analyses & downloads' },
  { key: 'inspector', label: 'Practice Website Inspector', description: 'Inspections & engagement' },
];
const LOCAL_TOOLS = [
  { key: 'triage', label: 'Triage Analysis' },
  { key: 'follow_up', label: 'Follow Up Rate Analysis' },
  { key: 'gsf', label: 'GSF Report' },
  { key: 'local_demand_capacity', label: 'Local Demand & Capacity' },
  { key: 'practice_access', label: 'Practice Website Inspector' },
  { key: 'qof_compass', label: 'QOF Compass' },
];
const num = (value) => Number(value || 0).toLocaleString('en-GB');
const fmtDate = (value) => formatAnalyticsDay(analyticsDay(value));

function StatCard({ icon: Icon, label, value, sub, tone = 'slate' }) {
  return (
    <div className={`admin-stat admin-stat--${tone}`}>
      <div className="admin-stat-label">
        {Icon && <Icon size={15} aria-hidden="true" />}
        <span>{label}</span>
      </div>
      <p className="admin-stat-value">{num(value)}</p>
      {sub && <p className="admin-stat-detail">{sub}</p>}
    </div>
  );
}

function TableFrame({ label, children }) {
  return (
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

function LocalToolsPanel({ events }) {
  const count = (action, surface) =>
    events.filter((event) => event.action === action && (!surface || event.surface === surface))
      .length;
  const rows = LOCAL_TOOLS.map((tool) => {
    const toolEvents = events.filter((event) => event.tool === tool.key);
    const counts = ['opened', 'analysis_completed', 'rpt_downloaded', 'report_exported'].map(
      (action) => toolEvents.filter((event) => event.action === action).length,
    );
    const lastDay = toolEvents
      .map((event) => analyticsDay(event.createdAt))
      .filter(Boolean)
      .sort()
      .at(-1);
    return {
      ...tool,
      counts,
      other: toolEvents.length - counts.reduce((sum, value) => sum + value, 0),
      lastDay,
    };
  });
  return (
    <section className="admin-panel" aria-labelledby="local-usage-title">
      <div className="admin-panel-heading">
        <div>
          <h3 id="local-usage-title">Local tool usage</h3>
          <p>
            Recorded actions in the selected reporting period. These tools do not collect practice
            or network identifiers.
          </p>
        </div>
      </div>
      <div className="admin-stat-grid admin-stat-grid--four">
        <StatCard
          icon={Activity}
          label="Tool opens"
          value={count('opened')}
          sub="Navigation entries"
          tone="blue"
        />
        <StatCard
          icon={Sparkles}
          label="Analyses run"
          value={count('analysis_completed')}
          sub="Uploads or sample data"
          tone="purple"
        />
        <StatCard
          icon={Download}
          label="RPT downloads"
          value={count('rpt_downloaded')}
          sub={`${num(count('rpt_downloaded', 'main'))} main · ${num(count('rpt_downloaded', 'guide'))} guide`}
        />
        <StatCard
          icon={Download}
          label="Report exports"
          value={count('report_exported')}
          sub="PDF or workbook"
        />
      </div>
      {!events.length && (
        <p className="admin-note">No local tool events recorded in this period.</p>
      )}
      <TableFrame label="Local tool activity">
        <table>
          <thead>
            <tr>
              <th>Local tool</th>
              <th className="numeric">Opens</th>
              <th className="numeric">Analyses</th>
              <th className="numeric">RPT downloads</th>
              <th className="numeric">Exports</th>
              <th className="numeric">Other actions</th>
              <th>Last active</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                {row.counts.map((value, index) => (
                  <td key={index} className="numeric">
                    {num(value)}
                  </td>
                ))}
                <td className="numeric">{num(row.other)}</td>
                <td>{formatAnalyticsDay(row.lastDay)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: {
      position: 'bottom',
      labels: {
        usePointStyle: true,
        boxWidth: 8,
        padding: 20,
        color: '#475569',
        font: { size: 12 },
      },
    },
    tooltip: { backgroundColor: '#0f172a', padding: 12 },
  },
  scales: {
    x: {
      stacked: true,
      grid: { display: false },
      ticks: { color: '#475569', font: { size: 12 }, maxRotation: 45, autoSkip: false },
    },
    y: {
      stacked: true,
      beginAtZero: true,
      grid: { color: '#f1f5f9' },
      ticks: { color: '#64748b', precision: 0 },
    },
  },
};
const datasets = (checks, analyses) => [
  {
    label: 'Data look-ups',
    data: checks,
    backgroundColor: NHS_BLUE,
    borderRadius: 4,
    maxBarThickness: 44,
  },
  {
    label: 'AI analyses',
    data: analyses,
    backgroundColor: NHS_PURPLE,
    borderRadius: 4,
    maxBarThickness: 44,
  },
];

export default function AdminDashboard() {
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const [view, setView] = useState('national');
  const [timeframe, setTimeframe] = useState('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [icbFilter, setIcbFilter] = useState('');
  const [pcnFilter, setPcnFilter] = useState('');
  const [practiceQuery, setPracticeQuery] = useState('');
  const [dimension, setDimension] = useState('icb');
  const [groupBy, setGroupBy] = useState('auto');

  const fetchAll = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const [usageEvents, analysisEvents, practiceUsage, lifetime] = await Promise.all([
        listUsageEvents({ strict: true }),
        listAnalysisEvents({ strict: true }),
        listPracticeUsage(),
        getLifetimeStats({ strict: true }),
      ]);
      if (requestId.current !== currentRequest) return;
      setSnapshot({ usageEvents, analysisEvents, practiceUsage, lifetime, loadedAt: new Date() });
    } catch {
      if (requestId.current === currentRequest)
        setError(
          'Analytics could not be loaded. Check your connection and administrator access, then refresh.',
        );
    } finally {
      if (requestId.current === currentRequest) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void fetchAll();
    return () => {
      requestId.current += 1;
    };
  }, [fetchAll]);

  const nationalEvents = useMemo(
    () =>
      snapshot
        ? buildNationalActivity(
            snapshot.usageEvents,
            snapshot.analysisEvents,
            snapshot.practiceUsage,
          )
        : [],
    [snapshot],
  );
  const localEvents = useMemo(
    () => snapshot?.usageEvents.filter((event) => event.eventType === 'local_tool') || [],
    [snapshot],
  );
  const earliestDay = useMemo(
    () =>
      [
        firstActivityDay(nationalEvents),
        ...localEvents.map((event) => analyticsDay(event.createdAt)),
      ]
        .filter(Boolean)
        .sort()[0],
    [nationalEvents, localEvents],
  );
  const range = useMemo(
    () =>
      resolveAnalyticsRange({
        timeframe,
        customStart,
        customEnd,
        earliestDay,
        now: snapshot?.loadedAt,
      }),
    [timeframe, customStart, customEnd, earliestDay, snapshot],
  );
  const filters = useMemo(
    () => ({ icb: icbFilter, pcn: pcnFilter, practice: practiceQuery }),
    [icbFilter, pcnFilter, practiceQuery],
  );
  const records = useMemo(
    () => filterNationalActivity(nationalEvents, range, filters),
    [nationalEvents, range, filters],
  );
  const localRecords = useMemo(
    () => localEvents.filter((event) => inAnalyticsRange(event.createdAt, range)),
    [localEvents, range],
  );
  const kpis = useMemo(() => activityTotals(records), [records]);
  const breakdown = useMemo(() => activityBreakdown(records, dimension), [records, dimension]);
  const cumulative = useMemo(
    () => lifetimeBreakdown(snapshot?.practiceUsage || [], dimension, filters),
    [snapshot, dimension, filters],
  );
  const coverage = useMemo(
    () => ({
      check: firstActivityDay(nationalEvents, 'check'),
      analysis: firstActivityDay(nationalEvents, 'analysis'),
    }),
    [nationalEvents],
  );
  const timeSeries = useMemo(
    () => buildActivitySeries(records, range, { groupBy, coverage }),
    [records, range, groupBy, coverage],
  );
  const icbOptions = useMemo(
    () =>
      [
        ...new Set(
          [...nationalEvents, ...(snapshot?.practiceUsage || [])]
            .map((event) => event.icbName)
            .filter(Boolean),
        ),
      ].sort(),
    [nationalEvents, snapshot],
  );
  const pcnOptions = useMemo(
    () =>
      [
        ...new Set(
          [...nationalEvents, ...(snapshot?.practiceUsage || [])]
            .filter((event) => !icbFilter || event.icbName === icbFilter)
            .map((event) => event.pcnName)
            .filter(Boolean),
        ),
      ].sort(),
    [nationalEvents, snapshot, icbFilter],
  );
  const activeDim = DIMENSIONS.find((item) => item.key === dimension);
  const rangeSummary = range.allTime
    ? `All recorded history · through ${formatAnalyticsDay(range.end)}`
    : range.valid
      ? `${formatAnalyticsDay(range.start)} – ${formatAnalyticsDay(range.end)}`
      : '';
  const hasFilters = Boolean(icbFilter || pcnFilter || practiceQuery.trim());
  const invalidDates = nationalEvents.filter((event) => !event.day).length;

  const exportBreakdown = () => {
    const cell = (value) => String(value ?? '').replace(/[\t\r\n]/g, ' ');
    const rows = [
      ['Recorded national activity', rangeSummary],
      ['ICB filter', icbFilter || 'All'],
      ['PCN filter', pcnFilter || 'All'],
      ['Practice filter', practiceQuery.trim() || 'All'],
      [activeDim.label, 'ODS code', 'Data look-ups', 'AI analyses', 'Total', 'Last active (UK)'],
      ...breakdown.map((row) => [
        row.name,
        row.odsCode,
        row.checks,
        row.analyses,
        row.total,
        fmtDate(row.lastActive),
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.map((row) => row.map(cell).join('\t')).join('\n')], {
        type: 'text/plain;charset=utf-8',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `caip-usage-${dimension}-${timeframe}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="admin-analytics">
      <header className="admin-dashboard-header">
        <div>
          <span className="admin-eyebrow">Analytics overview</span>
          <h2>Usage dashboard</h2>
          <p>National activity, local tools and inspection engagement.</p>
        </div>
        <div className="admin-refresh">
          <button type="button" onClick={fetchAll} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            {loading ? 'Refreshing…' : 'Refresh dashboard'}
          </button>
          {snapshot && (
            <span>
              Updated{' '}
              {snapshot.loadedAt.toLocaleTimeString('en-GB', {
                timeZone: 'Europe/London',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              UK time
            </span>
          )}
        </div>
      </header>
      {error && (
        <div className="admin-error" role="alert">
          {error}
          {snapshot && (
            <span>
              {' '}
              Showing the last successful snapshot; these figures have not been refreshed.
            </span>
          )}
        </div>
      )}
      {!snapshot && loading && (
        <p role="status" className="admin-empty">
          Loading analytics…
        </p>
      )}
      {snapshot && (
        <>
          <section className="admin-lifetime" aria-labelledby="admin-lifetime-title">
            <div className="admin-section-caption">
              <h3 id="admin-lifetime-title">Lifetime national usage</h3>
              <span>Running totals · unaffected by the filters below</span>
            </div>
            <div className="admin-stat-grid admin-stat-grid--four">
              <StatCard
                icon={Activity}
                label="Data look-ups"
                value={snapshot.lifetime.totalChecks}
                tone="blue"
              />
              <StatCard
                icon={Sparkles}
                label="AI analyses"
                value={snapshot.lifetime.totalAnalyses}
                tone="purple"
              />
              <StatCard
                icon={Stethoscope}
                label="Practices tracked"
                value={
                  new Set(
                    snapshot.practiceUsage.map((practice) => practice.odsCode).filter(Boolean),
                  ).size
                }
              />
              <StatCard icon={Building2} label="ICBs reached" value={icbOptions.length} />
            </div>
          </section>
          <section className="admin-period" aria-labelledby="admin-period-title">
            <div className="admin-section-caption">
              <h3 id="admin-period-title">
                <Calendar size={16} aria-hidden="true" />
                Reporting period
              </h3>
              <span>Applies to all three views · UK calendar dates</span>
            </div>
            <div className="admin-period-buttons" role="group" aria-label="Reporting period">
              {ANALYTICS_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={timeframe === preset.key}
                  onClick={() => setTimeframe(preset.key)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {timeframe === 'custom' && (
              <div className="admin-custom-dates">
                <label>
                  Start date
                  <input
                    type="date"
                    value={customStart}
                    onChange={(event) => setCustomStart(event.target.value)}
                    aria-invalid={!range.valid}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(event) => setCustomEnd(event.target.value)}
                  />
                </label>
                <span>Leave the end date blank to include today.</span>
              </div>
            )}
            {range.valid ? (
              <p className="admin-range-summary">
                {rangeSummary}
                {['6m', '12m'].includes(timeframe) &&
                  ' · calendar months, including the current month to date'}
              </p>
            ) : (
              <p role="alert" className="admin-range-error">
                {range.error}
              </p>
            )}
          </section>
          <div className="admin-view-switch" role="group" aria-label="Analytics views">
            {VIEWS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={view === item.key}
                onClick={() => setView(item.key)}
              >
                <span>{item.label}</span>
                <small>{item.description}</small>
              </button>
            ))}
          </div>
          {view === 'national' && (
            <>
              <section className="admin-panel" aria-labelledby="national-activity-title">
                <div className="admin-panel-heading">
                  <div>
                    <h3 id="national-activity-title">Recorded national activity</h3>
                    <p>Dated look-ups and generated CAIP analyses in the selected period.</p>
                  </div>
                  {hasFilters && (
                    <span className="admin-filter-badge">Organisation filters active</span>
                  )}
                </div>
                <div className="admin-org-filters">
                  <label>
                    ICB
                    <select
                      value={icbFilter}
                      onChange={(event) => {
                        setIcbFilter(event.target.value);
                        setPcnFilter('');
                      }}
                    >
                      <option value="">All ICBs</option>
                      {icbOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    PCN
                    <select
                      value={pcnFilter}
                      onChange={(event) => setPcnFilter(event.target.value)}
                    >
                      <option value="">All PCNs</option>
                      {pcnOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Practice
                    <input
                      type="search"
                      placeholder="Name or ODS code"
                      value={practiceQuery}
                      onChange={(event) => setPracticeQuery(event.target.value)}
                    />
                  </label>
                  {hasFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setIcbFilter('');
                        setPcnFilter('');
                        setPracticeQuery('');
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                      Clear filters
                    </button>
                  )}
                </div>
                {range.valid ? (
                  <div className="admin-stat-grid admin-stat-grid--five">
                    <StatCard
                      icon={Activity}
                      label="Look-ups"
                      value={kpis.checks}
                      sub="Recorded in period"
                      tone="blue"
                    />
                    <StatCard
                      icon={Sparkles}
                      label="AI analyses"
                      value={kpis.analyses}
                      sub="Generated in period"
                      tone="purple"
                    />
                    <StatCard
                      icon={Stethoscope}
                      label="Practices"
                      value={kpis.practices}
                      sub="Active in period"
                    />
                    <StatCard
                      icon={Network}
                      label="PCNs"
                      value={kpis.pcns}
                      sub="Active in period"
                    />
                    <StatCard
                      icon={Building2}
                      label="ICBs"
                      value={kpis.icbs}
                      sub="Active in period"
                    />
                  </div>
                ) : (
                  <p className="admin-empty">Choose a valid reporting period to see activity.</p>
                )}
              </section>
              {range.valid && (
                <>
                  <section className="admin-panel" aria-labelledby="activity-chart-title">
                    <div className="admin-panel-heading">
                      <div>
                        <h3 id="activity-chart-title">Activity over time</h3>
                        <p>{rangeSummary}</p>
                      </div>
                      <label className="admin-chart-grouping">
                        Group by
                        <select
                          value={groupBy}
                          onChange={(event) => setGroupBy(event.target.value)}
                        >
                          <option value="auto">Automatic</option>
                          <option value="day">Day</option>
                          <option value="week">Week</option>
                          <option value="month">Month</option>
                        </select>
                      </label>
                    </div>
                    <div
                      className="admin-chart-scroll"
                      role="region"
                      aria-label="Activity chart; scroll horizontally for all dates"
                      tabIndex={0}
                    >
                      <div
                        className="admin-activity-chart"
                        style={{
                          minWidth: Math.max(
                            540,
                            timeSeries.buckets.length *
                              (timeSeries.granularity === 'month' ? 78 : 52),
                          ),
                        }}
                      >
                        <Bar
                          aria-label="Data look-ups and AI analyses over time"
                          role="img"
                          data={{
                            labels: timeSeries.buckets.map((bucket) => bucket.label),
                            datasets: datasets(timeSeries.checks, timeSeries.analyses),
                          }}
                          options={{
                            ...chartOptions,
                            plugins: {
                              ...chartOptions.plugins,
                              tooltip: {
                                ...chartOptions.plugins.tooltip,
                                callbacks: {
                                  title: (items) => {
                                    const bucket = timeSeries.buckets[items[0]?.dataIndex];
                                    return bucket
                                      ? `${formatAnalyticsDay(bucket.start)} – ${formatAnalyticsDay(bucket.end)}${bucket.partial ? ' (partial period)' : ''}`
                                      : '';
                                  },
                                },
                              },
                            },
                          }}
                        />
                      </div>
                    </div>
                    <p className="admin-note">
                      {timeSeries.granularity === 'month'
                        ? 'Monthly'
                        : timeSeries.granularity === 'week'
                          ? 'Weekly (Monday–Sunday)'
                          : 'Daily'}{' '}
                      totals. The current period is to date; custom dates may include a partial
                      first or last period.
                    </p>
                    {!records.length && (
                      <p className="admin-note">
                        No dated events match this period and these organisation filters.
                      </p>
                    )}
                    <details className="admin-chart-data">
                      <summary>View chart data</summary>
                      <TableFrame label="Activity over time data">
                        <table>
                          <thead>
                            <tr>
                              <th>Period</th>
                              <th>Dates included</th>
                              <th className="numeric">Data look-ups</th>
                              <th className="numeric">AI analyses</th>
                            </tr>
                          </thead>
                          <tbody>
                            {timeSeries.buckets.map((bucket, index) => (
                              <tr key={bucket.key}>
                                <th scope="row">
                                  {bucket.label}
                                  {bucket.partial && <small>Partial period</small>}
                                </th>
                                <td>
                                  {formatAnalyticsDay(bucket.start)} –{' '}
                                  {formatAnalyticsDay(bucket.end)}
                                </td>
                                <td className="numeric">
                                  {timeSeries.checks[index] == null
                                    ? 'No dated history'
                                    : num(timeSeries.checks[index])}
                                </td>
                                <td className="numeric">
                                  {timeSeries.analyses[index] == null
                                    ? 'No dated history'
                                    : num(timeSeries.analyses[index])}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableFrame>
                    </details>
                    <div className="admin-history-note">
                      <Info size={17} aria-hidden="true" />
                      <div>
                        <strong>About this history</strong>
                        <p>
                          First recorded look-up: {formatAnalyticsDay(coverage.check)}. First
                          recorded AI analysis: {formatAnalyticsDay(coverage.analysis)}. Blank
                          periods precede the first dated event for that series; zero means no
                          events recorded. Lifetime totals may include older activity without event
                          dates and are not assigned to months. Clearing the AI cache does not
                          remove this history.
                        </p>
                        {invalidDates > 0 && (
                          <p>
                            {num(invalidDates)} records have no valid event date and are excluded
                            from dated reports.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                  <section className="admin-panel" aria-labelledby="activity-breakdown-title">
                    <div className="admin-panel-heading">
                      <div>
                        <h3 id="activity-breakdown-title">Activity by organisation</h3>
                        <p>Same reporting period and filters as the chart above.</p>
                      </div>
                      <button type="button" onClick={exportBreakdown} disabled={!breakdown.length}>
                        <Download size={15} aria-hidden="true" />
                        Export breakdown
                      </button>
                    </div>
                    <div className="admin-dimension-switch" role="group" aria-label="Breakdown by">
                      {DIMENSIONS.map((item) => (
                        <button
                          type="button"
                          key={item.key}
                          aria-pressed={dimension === item.key}
                          onClick={() => setDimension(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    {breakdown.length > 0 && (
                      <div
                        className="admin-breakdown-chart"
                        style={{ height: Math.max(180, Math.min(breakdown.length, 12) * 34 + 64) }}
                      >
                        <Bar
                          role="img"
                          aria-label={`Recorded activity by ${activeDim.label}`}
                          data={{
                            labels: breakdown
                              .slice(0, 12)
                              .map((row) =>
                                row.odsCode ? `${row.name} (${row.odsCode})` : row.name,
                              ),
                            datasets: datasets(
                              breakdown.slice(0, 12).map((row) => row.checks),
                              breakdown.slice(0, 12).map((row) => row.analyses),
                            ),
                          }}
                          options={{
                            ...chartOptions,
                            indexAxis: 'y',
                            scales: {
                              x: chartOptions.scales.y,
                              y: {
                                ...chartOptions.scales.x,
                                ticks: {
                                  color: '#475569',
                                  font: { size: 11 },
                                  callback: function (value) {
                                    const label = this.getLabelForValue(value);
                                    return label.length > 38 ? `${label.slice(0, 35)}…` : label;
                                  },
                                },
                              },
                            },
                          }}
                        />
                      </div>
                    )}
                    <TableFrame label="Organisation activity breakdown">
                      <table>
                        <thead>
                          <tr>
                            <th>{activeDim.label}</th>
                            <th className="numeric">Look-ups</th>
                            <th className="numeric">AI analyses</th>
                            <th className="numeric">Total</th>
                            <th>Last active</th>
                          </tr>
                        </thead>
                        <tbody>
                          {!breakdown.length && (
                            <tr>
                              <td colSpan={5}>No recorded activity matches these filters.</td>
                            </tr>
                          )}
                          {breakdown.map((row) => (
                            <tr key={row.key}>
                              <th scope="row">
                                {row.name}
                                {row.odsCode && <small>{row.odsCode}</small>}
                              </th>
                              <td className="numeric">{num(row.checks)}</td>
                              <td className="numeric">{num(row.analyses)}</td>
                              <td className="numeric">
                                <strong>{num(row.total)}</strong>
                              </td>
                              <td>{fmtDate(row.lastActive)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableFrame>
                    {breakdown.length > 12 && (
                      <p className="admin-note">
                        Chart shows the top 12; the table and export include all{' '}
                        {num(breakdown.length)} organisations.
                      </p>
                    )}
                  </section>
                </>
              )}
              <details className="admin-panel admin-lifetime-detail">
                <summary>Lifetime look-ups by {activeDim.label}</summary>
                <p className="admin-note">
                  Cumulative practice counters. Organisation filters apply; the reporting period
                  does not. Last active is not the date of all these look-ups.
                </p>
                <TableFrame label="Lifetime look-ups by organisation">
                  <table>
                    <thead>
                      <tr>
                        <th>{activeDim.label}</th>
                        <th className="numeric">Lifetime look-ups</th>
                        <th>Last active</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!cumulative.length && (
                        <tr>
                          <td colSpan={3}>No cumulative usage matches these filters.</td>
                        </tr>
                      )}
                      {cumulative.map((row) => (
                        <tr key={row.key}>
                          <th scope="row">
                            {row.name}
                            {row.odsCode && <small>{row.odsCode}</small>}
                          </th>
                          <td className="numeric">{num(row.checks)}</td>
                          <td>{fmtDate(row.lastActive)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableFrame>
              </details>
            </>
          )}
          {view === 'local' &&
            (range.valid ? (
              <LocalToolsPanel events={localRecords} />
            ) : (
              <p className="admin-empty">
                Choose a valid reporting period to see local tool usage.
              </p>
            ))}
          {view === 'inspector' &&
            (range.valid ? (
              <PracticeAccessAnalytics dateRange={range} refreshKey={snapshot.loadedAt.getTime()} />
            ) : (
              <p className="admin-empty">
                Choose a valid reporting period to see inspector activity.
              </p>
            ))}
        </>
      )}
    </div>
  );
}
