import React, { useMemo, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Sunrise, Clock, PhoneIncoming, Gauge, Trophy, Info, Users } from 'lucide-react';
import Card from '../ui/Card';
import { commonOptions } from '../../constants/chartConfigs';
import { NHS_BLUE, NHS_AQUA, NHS_GREY, NHS_AMBER } from '../../constants/colors';
import {
  CORE_HOURS_LABEL,
  PEAK_HOURS_LABEL,
  REST_OF_CORE_LABEL,
  TIME_OF_DAY_FIRST_MONTH,
  aggregateTimeOfDay,
  rankTimeOfDay,
  summariseTimeOfDay,
} from '../../utils/telephonyTimeOfDay';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

// Practices need a meaningful 8am-10am volume to appear in the "best mornings"
// list; tiny volumes produce 100% rates that are not comparable.
const TOP_PERFORMER_MIN_PEAK_CALLS = 250;

const fmtPct = (fraction, digits = 1) => (
  Number.isFinite(fraction) ? `${(fraction * 100).toFixed(digits)}%` : '—'
);
const fmtCount = (value) => (Number.isFinite(value) ? Math.round(value).toLocaleString() : '—');
const fmtPts = (points) => (
  Number.isFinite(points) ? `${points > 0 ? '+' : points < 0 ? '−' : '±'}${Math.abs(points).toFixed(1)} pts` : '—'
);
const pointsBetween = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? (a - b) * 100 : null);

const RANK_TONES = [
  { max: 10, className: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { max: 25, className: 'bg-green-100 text-green-800 border-green-200' },
  { max: 50, className: 'bg-blue-100 text-blue-800 border-blue-200' },
  { max: 75, className: 'bg-amber-100 text-amber-800 border-amber-200' },
  { max: Infinity, className: 'bg-red-100 text-red-800 border-red-200' },
];
const rankTone = (percentile) => (
  RANK_TONES.find((tone) => Number(percentile) <= tone.max)?.className || RANK_TONES.at(-1).className
);

/** Month-over-month change, in percentage points, with direction colouring. */
const Change = ({ current, previous, previousMonth, higherIsBetter = true }) => {
  const points = pointsBetween(current, previous);
  if (!Number.isFinite(points) || !previousMonth) return null;
  const neutral = Math.abs(points) < 0.05 || higherIsBetter === null;
  const better = higherIsBetter ? points > 0 : points < 0;
  const tone = neutral ? 'text-slate-500' : better ? 'text-green-600' : 'text-red-600';
  return (
    <p className={`text-xs mt-1 ${tone}`}>
      {fmtPts(points)} vs {previousMonth.split(' ')[0]}
    </p>
  );
};

const RankBadge = ({ ranking, scope }) => {
  if (!ranking) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${rankTone(ranking.percentile)}`}>
      #{ranking.rank.toLocaleString()} of {ranking.total.toLocaleString()} {scope} · top {ranking.percentile}%
    </span>
  );
};

const Tile = ({ icon, title, value, detail, children, accent }) => {
  const Icon = icon;
  return (
    <Card className={`bg-gradient-to-br ${accent}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-slate-600 font-semibold uppercase leading-tight">{title}</p>
        <Icon size={18} className="shrink-0 text-slate-400" aria-hidden="true" />
      </div>
      <p className="text-3xl font-bold text-slate-800 mt-1">{value}</p>
      {detail && <p className="text-sm text-slate-600 mt-1">{detail}</p>}
      {children}
    </Card>
  );
};

const percentAxisOptions = (title, { min = 0, max = 100 } = {}) => ({
  ...commonOptions,
  plugins: {
    ...commonOptions.plugins,
    tooltip: {
      ...commonOptions.plugins.tooltip,
      callbacks: {
        label: (context) => `${context.dataset.label}: ${Number(context.parsed.y).toFixed(1)}%`,
      },
    },
  },
  scales: {
    ...commonOptions.scales,
    y: {
      ...commonOptions.scales.y,
      beginAtZero: min === 0,
      min,
      max,
      title: { display: Boolean(title), text: title, color: '#64748b' },
      ticks: { color: '#64748b', callback: (v) => `${v}%` },
    },
  },
});

/**
 * Telephony "Time of Day" tab: how quickly and how often calls are answered in
 * the 8am-10am morning peak compared with the rest of core hours, from NHS
 * England Table 4b (June 2026 onwards).
 */
const TelephonyTimeOfDay = ({
  practice,
  practices = [],
  national,
  month,
  previousMonth,
  previousPractice,
  history = [],
}) => {
  const [chartMetric, setChartMetric] = useState('within2MinPct');

  // One summary per practice, reused by every ranking and peer table.
  const peers = useMemo(() => practices.map((p) => ({
    odsCode: p.odsCode,
    gpName: p.gpName,
    pcnCode: p.pcnCode,
    icbCode: p.icbCode,
    timeOfDaySummary: summariseTimeOfDay(p.timeOfDayData),
  })), [practices]);

  const summary = useMemo(() => summariseTimeOfDay(practice?.timeOfDayData), [practice]);
  const nationalSummary = useMemo(() => summariseTimeOfDay(national?.timeOfDay), [national]);
  const previousSummary = useMemo(
    () => summariseTimeOfDay(previousPractice?.timeOfDayData),
    [previousPractice],
  );

  const pcnPeers = useMemo(
    () => peers.filter((p) => practice?.pcnCode && p.pcnCode === practice.pcnCode && p.timeOfDaySummary),
    [peers, practice],
  );
  const pcnSummary = useMemo(() => summariseTimeOfDay(aggregateTimeOfDay(
    practices
      .filter((p) => practice?.pcnCode && p.pcnCode === practice.pcnCode)
      .map((p) => p.timeOfDayData),
  )), [practices, practice]);

  const rankings = useMemo(() => {
    if (!practice || !summary) return {};
    const icbPeers = peers.filter((p) => p.icbCode && p.icbCode === practice.icbCode);
    const rank = (metric) => ({
      national: rankTimeOfDay(practice, peers, metric),
      icb: rankTimeOfDay(practice, icbPeers, metric),
      pcn: rankTimeOfDay(practice, pcnPeers, metric),
    });
    return {
      peakWithin2MinPct: rank('peakWithin2MinPct'),
      coreWithin2MinPct: rank('coreWithin2MinPct'),
      peakAnswerRate: rank('peakAnswerRate'),
    };
  }, [practice, summary, peers, pcnPeers]);

  const topMorningPerformers = useMemo(() => {
    if (!practice?.icbCode) return [];
    return peers
      .filter((p) => (
        p.icbCode === practice.icbCode
        && p.timeOfDaySummary?.peak.inbound >= TOP_PERFORMER_MIN_PEAK_CALLS
        && Number.isFinite(p.timeOfDaySummary?.peak.within2MinPct)
      ))
      .sort((a, b) => b.timeOfDaySummary.peak.within2MinPct - a.timeOfDaySummary.peak.within2MinPct)
      .slice(0, 5);
  }, [peers, practice]);

  const trendPoints = useMemo(() => history
    .map((entry) => ({
      month: entry.month,
      practice: summariseTimeOfDay(entry.practice?.timeOfDayData),
      national: summariseTimeOfDay(entry.national?.timeOfDay),
    }))
    .filter((point) => point.practice || point.national), [history]);

  if (!practice) return null;

  if (!summary) {
    return (
      <Card className="text-center py-10">
        <Clock size={40} className="mx-auto text-slate-300 mb-3" aria-hidden="true" />
        <h3 className="text-lg font-semibold text-slate-700">Time-of-day data not available</h3>
        <p className="text-sm text-slate-500 max-w-xl mx-auto mt-1">
          NHS England publishes calls answered by time of day from {TIME_OF_DAY_FIRST_MONTH} onwards.
          {' '}{practice.gpName || 'This practice'} has no time-of-day figures for {month}.
        </p>
      </Card>
    );
  }

  const { core, peak, restOfCore, outsideCore } = summary;
  const nat = nationalSummary;
  const morningGap = summary.within2MinGapPts;
  const nationalMorningGap = nat?.within2MinGapPts;

  const periods = [
    { key: 'peak', label: PEAK_HOURS_LABEL, derived: false },
    { key: 'restOfCore', label: REST_OF_CORE_LABEL, derived: true },
    { key: 'core', label: `Core hours (${CORE_HOURS_LABEL})`, derived: false },
    { key: 'outsideCore', label: 'Outside core hours', derived: true },
  ];

  const chartPeriods = periods.slice(0, 3);
  const comparisonChart = {
    labels: chartPeriods.map((p) => (p.key === 'core' ? 'Core hours' : p.label)),
    datasets: [
      { label: practice.gpName || 'Practice', entity: summary, color: NHS_BLUE },
      { label: 'PCN', entity: pcnSummary, color: NHS_AQUA },
      { label: 'England', entity: nat, color: NHS_GREY },
    ]
      .filter((series) => series.entity)
      .map((series) => ({
        label: series.label,
        backgroundColor: series.color,
        borderRadius: 4,
        data: chartPeriods.map((p) => {
          const value = series.entity[p.key]?.[chartMetric];
          return Number.isFinite(value) ? Number((value * 100).toFixed(1)) : null;
        }),
      })),
  };

  const trendChart = trendPoints.length >= 2 ? {
    labels: trendPoints.map((point) => point.month),
    datasets: [
      { label: `Practice ${PEAK_HOURS_LABEL}`, source: 'practice', period: 'peak', color: NHS_AMBER, dash: [] },
      { label: 'Practice core hours', source: 'practice', period: 'core', color: NHS_BLUE, dash: [] },
      { label: `England ${PEAK_HOURS_LABEL}`, source: 'national', period: 'peak', color: NHS_AMBER, dash: [6, 4] },
      { label: 'England core hours', source: 'national', period: 'core', color: NHS_GREY, dash: [6, 4] },
    ].map((series) => ({
      label: series.label,
      borderColor: series.color,
      backgroundColor: series.color,
      borderDash: series.dash,
      spanGaps: true,
      data: trendPoints.map((point) => {
        const value = point[series.source]?.[series.period].within2MinPct;
        return Number.isFinite(value) ? Number((value * 100).toFixed(1)) : null;
      }),
    })),
  } : null;

  // Month-to-month movements are a few points, so fit the trend axis to the data
  // (in 10-point steps) rather than always spanning 0-100%.
  const trendValues = trendChart ? trendChart.datasets.flatMap((d) => d.data).filter(Number.isFinite) : [];
  const trendAxis = trendValues.length > 0 ? {
    min: Math.max(0, Math.floor((Math.min(...trendValues) - 5) / 10) * 10),
    max: Math.min(100, Math.ceil((Math.max(...trendValues) + 5) / 10) * 10),
  } : {};

  const tableRows = [
    { label: 'Calls received', render: (p) => fmtCount(p?.inbound) },
    { label: 'Answer rate', hint: 'answered ÷ calls received', render: (p) => fmtPct(p?.answerRate) },
    { label: 'Answered within 2 minutes', hint: '% of answered calls', render: (p) => fmtPct(p?.within2MinPct) },
    { label: 'Callers answered within 2 minutes', hint: '% of all calls received', render: (p) => fmtPct(p?.callersAnsweredWithin2MinPct) },
    { label: 'PCN: answered within 2 minutes', render: (_p, key) => fmtPct(pcnSummary?.[key]?.within2MinPct) },
    { label: 'England: answered within 2 minutes', render: (_p, key) => fmtPct(nat?.[key]?.within2MinPct) },
  ];

  return (
    <div className="space-y-6" data-testid="telephony-time-of-day">
      {/* What the figures are */}
      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <Info size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
        <p>
          From NHS England&apos;s cloud-based telephony Table 4b for <span className="font-semibold text-slate-800">{month}</span>.
          Core hours are {CORE_HOURS_LABEL}. &ldquo;Answered within 2 minutes&rdquo; is the share of <em>answered</em> calls
          picked up within two minutes; the answer rate is the share of all calls received that were answered.
        </p>
      </div>

      {/* Headline tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Tile
          icon={Clock}
          title="Core hours: answered within 2 min"
          value={fmtPct(core.within2MinPct)}
          detail={`of ${fmtCount(core.answered)} answered calls`}
          accent="from-blue-50 to-white border-blue-200"
        >
          <p className="text-xs text-slate-500 mt-1">England: {fmtPct(nat?.core.within2MinPct)}</p>
          <Change current={core.within2MinPct} previous={previousSummary?.core.within2MinPct} previousMonth={previousMonth} />
          <div className="mt-2"><RankBadge ranking={rankings.coreWithin2MinPct?.national} scope="nationally" /></div>
        </Tile>

        <Tile
          icon={Sunrise}
          title={`${PEAK_HOURS_LABEL}: answered within 2 min`}
          value={fmtPct(peak.within2MinPct)}
          detail={`of ${fmtCount(peak.answered)} answered calls`}
          accent="from-amber-50 to-white border-amber-200"
        >
          <p className="text-xs text-slate-500 mt-1">England: {fmtPct(nat?.peak.within2MinPct)}</p>
          <Change current={peak.within2MinPct} previous={previousSummary?.peak.within2MinPct} previousMonth={previousMonth} />
          <div className="mt-2"><RankBadge ranking={rankings.peakWithin2MinPct?.national} scope="nationally" /></div>
        </Tile>

        <Tile
          icon={PhoneIncoming}
          title={`${PEAK_HOURS_LABEL} answer rate`}
          value={fmtPct(peak.answerRate)}
          detail={`${fmtCount(peak.answered)} of ${fmtCount(peak.inbound)} calls answered`}
          accent="from-green-50 to-white border-green-200"
        >
          <p className="text-xs text-slate-500 mt-1">
            Core hours: {fmtPct(core.answerRate)} · England {PEAK_HOURS_LABEL}: {fmtPct(nat?.peak.answerRate)}
          </p>
          <Change current={peak.answerRate} previous={previousSummary?.peak.answerRate} previousMonth={previousMonth} />
          <div className="mt-2"><RankBadge ranking={rankings.peakAnswerRate?.national} scope="nationally" /></div>
        </Tile>

        <Tile
          icon={Gauge}
          title="Morning peak share"
          value={fmtPct(summary.peakShareOfCore)}
          detail={`of core-hours calls arrive ${PEAK_HOURS_LABEL}`}
          accent="from-purple-50 to-white border-purple-200"
        >
          <p className="text-xs text-slate-500 mt-1">
            {Number.isFinite(summary.peakIntensity) ? `${summary.peakIntensity.toFixed(1)}× an average core hour` : '—'}
            {' '}· England: {fmtPct(nat?.peakShareOfCore)}
          </p>
          <Change
            current={summary.peakShareOfCore}
            previous={previousSummary?.peakShareOfCore}
            previousMonth={previousMonth}
            higherIsBetter={null}
          />
        </Tile>
      </div>

      {/* Plain-English reading of the figures */}
      <Card className="border-slate-200">
        <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
          <Sunrise size={18} className="text-amber-500" aria-hidden="true" />
          How mornings compare
        </h3>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
          {Number.isFinite(morningGap) && (
            <li>
              At {PEAK_HOURS_LABEL}, {fmtPct(peak.within2MinPct)} of answered calls were picked up within 2 minutes —{' '}
              {Math.abs(morningGap) < 0.05
                ? 'the same as'
                : `${Math.abs(morningGap).toFixed(1)} points ${morningGap < 0 ? 'lower' : 'higher'} than`}{' '}
              across core hours ({fmtPct(core.within2MinPct)}).
              {Number.isFinite(nationalMorningGap) && (
                <> Across England mornings are {Math.abs(nationalMorningGap).toFixed(1)} points {nationalMorningGap < 0 ? 'lower' : 'higher'}.</>
              )}
            </li>
          )}
          {Number.isFinite(peak.answerRate) && Number.isFinite(restOfCore.answerRate) && (
            <li>
              {fmtPct(peak.answerRate)} of {PEAK_HOURS_LABEL} calls were answered, compared with {fmtPct(restOfCore.answerRate)} from {REST_OF_CORE_LABEL}
              {' '}({fmtPts(pointsBetween(peak.answerRate, restOfCore.answerRate))}).
            </li>
          )}
          {Number.isFinite(summary.peakShareOfCore) && (
            <li>
              The first two hours brought {fmtPct(summary.peakShareOfCore)} of core-hours calls
              {Number.isFinite(summary.peakIntensity) && <> — {summary.peakIntensity.toFixed(1)}× the average rate for a core hour</>}
              {Number.isFinite(nat?.peakIntensity) && <> (England {nat.peakIntensity.toFixed(1)}×)</>}.
            </li>
          )}
          {Number.isFinite(peak.callersAnsweredWithin2MinPct) && (
            <li>
              Overall, {fmtPct(peak.callersAnsweredWithin2MinPct)} of people calling at {PEAK_HOURS_LABEL} were answered within
              2 minutes, against {fmtPct(core.callersAnsweredWithin2MinPct)} across core hours.
            </li>
          )}
          {Number.isFinite(outsideCore.inbound) && outsideCore.inbound > 0 && (
            <li>
              {fmtCount(outsideCore.inbound)} calls ({fmtPct(1 - (summary.coreShareOfTotal ?? 1))} of the total) arrived outside
              core hours; {fmtPct(outsideCore.answerRate)} of these were answered.
            </li>
          )}
        </ul>
      </Card>

      {/* Period comparison chart */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-bold text-slate-800">Practice, PCN and England by time of day</h3>
          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium" role="group" aria-label="Chart measure">
            {[
              { id: 'within2MinPct', label: 'Answered within 2 min' },
              { id: 'answerRate', label: 'Answer rate' },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setChartMetric(option.id)}
                aria-pressed={chartMetric === option.id}
                className={`px-2.5 py-1 rounded-md transition-all ${chartMetric === option.id ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="h-72">
          <Bar data={comparisonChart} options={percentAxisOptions(chartMetric === 'answerRate' ? '% of calls answered' : '% of answered calls')} />
        </div>
      </Card>

      {/* Detailed breakdown */}
      <Card className="overflow-hidden p-0">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 className="font-bold text-slate-800">Calls by time of day</h3>
          <p className="text-xs text-slate-500">
            {REST_OF_CORE_LABEL} and outside-core-hours figures (≈) are derived by subtraction. Their within-2-minute rates rest on
            NHS England&apos;s rounded percentages and show &ldquo;—&rdquo; where too few calls were answered for them to be reliable.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-3 py-2 text-left font-semibold text-slate-600">Measure</th>
                {periods.map((p) => (
                  <th key={p.key} className="px-3 py-2 text-right font-semibold text-slate-600 whitespace-nowrap">
                    {p.label}{p.derived ? ' ≈' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row) => (
                <tr key={row.label} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2 text-slate-700">
                    {row.label}
                    {row.hint && <span className="block text-[11px] text-slate-400">{row.hint}</span>}
                  </td>
                  {periods.map((p) => (
                    <td key={p.key} className="px-3 py-2 text-right tabular-nums text-slate-700">
                      {row.render(summary[p.key], p.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Rankings */}
      <Card>
        <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
          <Trophy size={18} className="text-amber-500" aria-hidden="true" />
          Rankings for {month}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { key: 'peakWithin2MinPct', label: `${PEAK_HOURS_LABEL}: answered within 2 min` },
            { key: 'coreWithin2MinPct', label: 'Core hours: answered within 2 min' },
            { key: 'peakAnswerRate', label: `${PEAK_HOURS_LABEL} answer rate` },
          ].map((metric) => (
            <div key={metric.key} className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs font-semibold uppercase text-slate-500 mb-2">{metric.label}</p>
              <div className="flex flex-col items-start gap-1.5">
                <RankBadge ranking={rankings[metric.key]?.national} scope="in England" />
                <RankBadge ranking={rankings[metric.key]?.icb} scope="in ICB" />
                <RankBadge ranking={rankings[metric.key]?.pcn} scope="in PCN" />
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Trend */}
      {trendChart && (
        <Card>
          <h3 className="font-bold text-slate-800">Answered within 2 minutes over time</h3>
          <p className="text-xs text-slate-500 mb-3">Published from {TIME_OF_DAY_FIRST_MONTH}. Dashed lines are England.</p>
          <div className="h-72">
            <Line data={trendChart} options={percentAxisOptions('% of answered calls', trendAxis)} />
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* PCN peers */}
        <Card className="overflow-hidden p-0">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
            <Users size={16} className="text-blue-500" aria-hidden="true" />
            <div>
              <h3 className="font-bold text-slate-800">{practice.pcnName || 'PCN'} at {PEAK_HOURS_LABEL}</h3>
              <p className="text-xs text-slate-500">Member practices with time-of-day data</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">Practice</th>
                  <th className="px-3 py-2 text-right font-semibold text-slate-600">Calls</th>
                  <th className="px-3 py-2 text-right font-semibold text-slate-600">Answer rate</th>
                  <th className="px-3 py-2 text-right font-semibold text-slate-600">Within 2 min</th>
                </tr>
              </thead>
              <tbody>
                {[...pcnPeers]
                  .sort((a, b) => (b.timeOfDaySummary.peak.within2MinPct ?? -1) - (a.timeOfDaySummary.peak.within2MinPct ?? -1))
                  .map((peer) => (
                    <tr
                      key={peer.odsCode}
                      className={`border-b border-slate-100 last:border-0 ${peer.odsCode === practice.odsCode ? 'bg-blue-50 font-semibold' : ''}`}
                    >
                      <td className="px-3 py-2 text-slate-800">{peer.gpName}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">{fmtCount(peer.timeOfDaySummary.peak.inbound)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">{fmtPct(peer.timeOfDaySummary.peak.answerRate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">{fmtPct(peer.timeOfDaySummary.peak.within2MinPct)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Best mornings in the ICB */}
        <Card className="overflow-hidden p-0">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
            <Trophy size={16} className="text-amber-500" aria-hidden="true" />
            <div>
              <h3 className="font-bold text-slate-800">Fastest mornings in your ICB</h3>
              <p className="text-xs text-slate-500">
                Highest share answered within 2 minutes at {PEAK_HOURS_LABEL}; practices with at least {TOP_PERFORMER_MIN_PEAK_CALLS} calls in that window
              </p>
            </div>
          </div>
          {topMorningPerformers.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500 text-center">No practices in this ICB meet the volume threshold.</p>
          ) : (
            <ol className="divide-y divide-slate-100">
              {topMorningPerformers.map((peer, index) => (
                <li
                  key={peer.odsCode}
                  className={`flex items-center justify-between gap-3 px-4 py-2 text-sm ${peer.odsCode === practice.odsCode ? 'bg-blue-50 font-semibold' : ''}`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-5 shrink-0 text-slate-400 tabular-nums">{index + 1}.</span>
                    <span className="truncate text-slate-800">{peer.gpName}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">
                    {fmtPct(peer.timeOfDaySummary.peak.within2MinPct)}
                    <span className="text-xs text-slate-400"> · {fmtCount(peer.timeOfDaySummary.peak.inbound)} calls</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
};

export default TelephonyTimeOfDay;
