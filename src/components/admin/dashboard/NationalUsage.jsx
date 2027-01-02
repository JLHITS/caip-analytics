import { memo, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import '../adminCharts';
import { Activity, Building2, Download, Info, Network, Sparkles, Stethoscope, X } from 'lucide-react';
import { NHS_BLUE, NHS_PURPLE } from '../../../constants/colors';
import {
  activityGrouping, buildActivitySeries, describeRange, formatAnalyticsDay,
} from '../../../utils/adminDashboardAnalytics';
import FirstRows from '../portal/FirstRows';
import { downloadText, formatNumber } from '../portal/format';
import { LoadState } from '../portal/ui';
import { useFigures, useSettled } from './figures';
import { StatCard, TableFrame } from './parts';

const DIMENSIONS = [
  { key: 'icb', label: 'ICB' },
  { key: 'pcn', label: 'PCN' },
  { key: 'practice', label: 'Practice' },
];
const labelOf = (dimension) => DIMENSIONS.find((item) => item.key === dimension).label;
const GROUPING_LABELS = { day: 'Daily', week: 'Weekly (Monday–Sunday)', month: 'Monthly' };
const CHARTED = 12;

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: {
      position: 'bottom',
      labels: { usePointStyle: true, boxWidth: 8, padding: 20, color: '#475569', font: { size: 12 } },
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
  { label: 'Data look-ups', data: checks, backgroundColor: NHS_BLUE, borderRadius: 4, maxBarThickness: 44 },
  { label: 'AI analyses', data: analyses, backgroundColor: NHS_PURPLE, borderRadius: 4, maxBarThickness: 44 },
];

// The charts and tables are memoised, so that typing in a filter does not draw them again.

/** Look-ups and analyses over time. */
const ActivityChart = memo(function ActivityChart({ figures, firstDays, groupBy, onChoose }) {
  const { days, organisations, selection: { range } } = figures;
  const grouping = activityGrouping(range, groupBy);
  const series = useMemo(
    () => buildActivitySeries(days, range, { grouping, firstDays }),
    [days, range, grouping, firstDays],
  );
  const counted = (value) => (value === null ? 'No dated history' : formatNumber(value));

  return (
    <section className="admin-panel" aria-labelledby="activity-chart-title">
      <div className="admin-panel-heading">
        <div>
          <h3 id="activity-chart-title">Activity over time</h3>
          <p>{describeRange(range)}</p>
        </div>
        <label className="admin-chart-grouping">
          Group by
          <select value={groupBy} onChange={(event) => onChoose({ groupBy: event.target.value })}>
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
          style={{ minWidth: Math.max(540, series.buckets.length * (grouping === 'month' ? 78 : 52)) }}
        >
          <Bar
            aria-label="Data look-ups and AI analyses over time"
            role="img"
            data={{
              labels: series.buckets.map((bucket) => bucket.label),
              datasets: datasets(series.checks, series.analyses),
            }}
            options={{
              ...chartOptions,
              plugins: {
                ...chartOptions.plugins,
                // At the start, where it shows without scrolling.
                legend: { ...chartOptions.plugins.legend, align: 'start' },
                tooltip: {
                  ...chartOptions.plugins.tooltip,
                  callbacks: {
                    title: (items) => {
                      const bucket = series.buckets[items[0]?.dataIndex];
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
        {GROUPING_LABELS[grouping]} totals. The current period is to date; custom dates may include a
        partial first or last period.
      </p>
      {!organisations.length && (
        <p className="admin-note">No dated events match this period and these organisation filters.</p>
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
              {series.buckets.map((bucket, index) => (
                <tr key={bucket.key}>
                  <th scope="row">
                    {bucket.label}
                    {bucket.partial && <small>Partial period</small>}
                  </th>
                  <td>{formatAnalyticsDay(bucket.start)} – {formatAnalyticsDay(bucket.end)}</td>
                  <td className="numeric">{counted(series.checks[index])}</td>
                  <td className="numeric">{counted(series.analyses[index])}</td>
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
            First recorded look-up: {formatAnalyticsDay(firstDays.check)}. First recorded AI analysis:{' '}
            {formatAnalyticsDay(firstDays.analysis)}. Blank periods precede the first dated event for that
            series; zero means no events recorded. Lifetime totals may include older activity without event
            dates and are not assigned to months. Clearing the AI cache does not remove this history.
          </p>
        </div>
      </div>
    </section>
  );
});

function exportBreakdown({ organisations, selection: { range, dimension, icb, pcn, practice } }) {
  const cell = (value) => String(value ?? '').replace(/[\t\r\n]/g, ' ');
  const rows = [
    ['Recorded national activity', describeRange(range)],
    ['ICB filter', icb || 'All'],
    ['PCN filter', pcn || 'All'],
    ['Practice filter', practice || 'All'],
    [labelOf(dimension), 'ODS code', 'Data look-ups', 'AI analyses', 'Total', 'Last active (UK)'],
    ...organisations.map(({ name, odsCode, checks, analyses, lastDay }) => [
      name, odsCode, checks, analyses, checks + analyses, formatAnalyticsDay(lastDay),
    ]),
  ];
  downloadText(`caip-usage-${dimension}-${range.timeframe}.txt`, rows.map((row) => row.map(cell).join('\t')).join('\n'));
}

/** The same figures by ICB, PCN or practice. */
const Breakdown = memo(function Breakdown({ figures, dimension, onChoose }) {
  const { organisations, selection } = figures;
  const label = labelOf(selection.dimension);
  const charted = organisations.slice(0, CHARTED);

  return (
    <section className="admin-panel" aria-labelledby="activity-breakdown-title">
      <div className="admin-panel-heading">
        <div>
          <h3 id="activity-breakdown-title">Activity by organisation</h3>
          <p>Same reporting period and filters as the chart above.</p>
        </div>
        <button type="button" onClick={() => exportBreakdown(figures)} disabled={!organisations.length}>
          <Download size={15} aria-hidden="true" />
          Export breakdown
        </button>
      </div>
      <div className="admin-dimension-switch" role="group" aria-label="Breakdown by">
        {DIMENSIONS.map((item) => (
          <button key={item.key} type="button" aria-pressed={dimension === item.key} onClick={() => onChoose({ dimension: item.key })}>
            {item.label}
          </button>
        ))}
      </div>
      {charted.length > 0 && (
        <div className="admin-breakdown-chart" style={{ height: Math.max(180, charted.length * 34 + 64) }}>
          <Bar
            role="img"
            aria-label={`Recorded activity by ${label}`}
            data={{
              labels: charted.map((row) => (row.odsCode ? `${row.name} (${row.odsCode})` : row.name)),
              datasets: datasets(charted.map((row) => row.checks), charted.map((row) => row.analyses)),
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
                    callback(value) {
                      const name = this.getLabelForValue(value);
                      const room = this.chart.width < 480 ? 22 : 38;
                      return name.length > room ? `${name.slice(0, room - 3)}…` : name;
                    },
                  },
                },
              },
            }}
          />
        </div>
      )}
      <FirstRows rows={organisations}>
        {(rows) => (
          <TableFrame label="Organisation activity breakdown">
            <table>
              <thead>
                <tr>
                  <th>{label}</th>
                  <th className="numeric">Look-ups</th>
                  <th className="numeric">AI analyses</th>
                  <th className="numeric">Total</th>
                  <th>Last active</th>
                </tr>
              </thead>
              <tbody>
                {!rows.length && (
                  <tr>
                    <td colSpan={5}>No recorded activity matches these filters.</td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.key ?? row.name}>
                    <th scope="row">
                      {row.name}
                      {row.odsCode && <small>{row.odsCode}</small>}
                    </th>
                    <td className="numeric">{formatNumber(row.checks)}</td>
                    <td className="numeric">{formatNumber(row.analyses)}</td>
                    <td className="numeric"><strong>{formatNumber(row.checks + row.analyses)}</strong></td>
                    <td>{formatAnalyticsDay(row.lastDay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </FirstRows>
      {organisations.length > CHARTED && (
        <p className="admin-note">
          Chart shows the top {CHARTED}; the export includes all {formatNumber(organisations.length)} organisations.
        </p>
      )}
    </section>
  );
});

function LifetimeTable({ filters }) {
  const { figures, loading, error, reload } = useFigures(useMemo(() => ({ show: 'lifetime', ...filters }), [filters]));
  if (!figures) return <LoadState loading={loading} error={error} retry={reload} />;
  const { organisations, selection } = figures;
  return (
    <FirstRows rows={organisations}>
      {(rows) => (
        <TableFrame label="Lifetime look-ups by organisation">
          <table aria-busy={loading}>
            <thead>
              <tr>
                <th>{labelOf(selection.dimension)}</th>
                <th className="numeric">Lifetime look-ups</th>
                <th>Last active</th>
              </tr>
            </thead>
            <tbody>
              {!rows.length && (
                <tr>
                  <td colSpan={3}>No cumulative usage matches these filters.</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.odsCode ?? row.name}>
                  <th scope="row">
                    {row.name}
                    {row.odsCode && <small>{row.odsCode}</small>}
                  </th>
                  <td className="numeric">{formatNumber(row.checks)}</td>
                  <td>{formatAnalyticsDay(row.lastDay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </FirstRows>
  );
}

/** Every look-up ever counted. Loaded when it is opened, and again after a refresh. */
const LifetimeLookUps = memo(function LifetimeLookUps({ filters, loadedAt }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="admin-panel admin-lifetime-detail" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Lifetime look-ups by {labelOf(filters.dimension)}</summary>
      <p className="admin-note">
        Cumulative practice counters. Organisation filters apply; the reporting period does not. Last
        active is not the date of all these look-ups.
      </p>
      {open && <LifetimeTable key={loadedAt} filters={filters} />}
    </details>
  );
});

/**
 * Look-ups and AI analyses in the reporting period. `choices` are the filters and
 * how to break the figures down, and `onChoose` changes some of them. The dashboard
 * keeps them, so they survive a visit to another view.
 */
export default function NationalUsage({ range, overview: { networks, firstDays, loadedAt }, choices, onChoose }) {
  const { icb, pcn, dimension, groupBy } = choices;
  const practice = useSettled(choices.practice.trim());
  const filters = useMemo(() => ({ dimension, icb, pcn, practice }), [dimension, icb, pcn, practice]);
  const { figures, loading, error, reload } = useFigures(
    useMemo(() => ({ show: 'activity', range, ...filters }), [range, filters]),
  );
  const hasFilters = Boolean(icb || pcn || choices.practice.trim());
  const icbs = networks.map((network) => network.icb).filter(Boolean).sort();
  const pcns = [...new Set(networks.filter((network) => !icb || network.icb === icb).flatMap((network) => network.pcns))].sort();

  return (
    <>
      <section className="admin-panel" aria-labelledby="national-activity-title">
        <div className="admin-panel-heading">
          <div>
            <h3 id="national-activity-title">Recorded national activity</h3>
            <p>Dated look-ups and generated CAIP analyses in the selected period.</p>
          </div>
          {hasFilters && <span className="admin-filter-badge">Organisation filters active</span>}
        </div>
        <div className="admin-org-filters">
          <label>
            ICB
            <select value={icb} onChange={(event) => onChoose({ icb: event.target.value, pcn: '' })}>
              <option value="">All ICBs</option>
              {icbs.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            PCN
            <select value={pcn} onChange={(event) => onChoose({ pcn: event.target.value })}>
              <option value="">All PCNs</option>
              {pcns.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            Practice
            <input
              type="search"
              placeholder="Name or ODS code"
              value={choices.practice}
              onChange={(event) => onChoose({ practice: event.target.value })}
            />
          </label>
          {hasFilters && (
            <button type="button" onClick={() => onChoose({ icb: '', pcn: '', practice: '' })}>
              <X size={14} aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
        <LoadState loading={loading && !figures} error={error} retry={reload} />
        {figures && (
          <div className="admin-figures admin-stat-grid admin-stat-grid--five" aria-busy={loading}>
            <StatCard icon={Activity} label="Look-ups" value={figures.totals.checks} sub="Recorded in period" tone="blue" />
            <StatCard icon={Sparkles} label="AI analyses" value={figures.totals.analyses} sub="Generated in period" tone="purple" />
            <StatCard icon={Stethoscope} label="Practices" value={figures.totals.practices} sub="Active in period" />
            <StatCard icon={Network} label="PCNs" value={figures.totals.pcns} sub="Active in period" />
            <StatCard icon={Building2} label="ICBs" value={figures.totals.icbs} sub="Active in period" />
          </div>
        )}
      </section>
      {figures && (
        <div className="admin-figures" aria-busy={loading}>
          <ActivityChart figures={figures} firstDays={firstDays} groupBy={groupBy} onChoose={onChoose} />
          <Breakdown figures={figures} dimension={dimension} onChoose={onChoose} />
        </div>
      )}
      <LifetimeLookUps filters={filters} loadedAt={loadedAt} />
    </>
  );
}
