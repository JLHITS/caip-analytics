import React, { useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import {
  ArrowDown, ArrowUp, ChevronRight, ExternalLink, Info, Minus, X,
} from 'lucide-react';

import Card from './ui/Card';
import { trackEvent } from '../firebase/config';
import { formatMetricValue, forecastValues } from '../utils/demandCapacityMetrics';
import { calculatePercentile } from '../utils/caipAnalysisPrompt';

/**
 * NationalScorecard - the "new view" overview for the national data tool.
 *
 * One screen per practice: a "what changed" strip plus headline KPI cards
 * grouped by question (Access / Demand / Capacity). Each card shows the
 * value, national percentile chip and a 12-month sparkline; clicking a card
 * opens a drill-in panel with the full trend, a 3-month forecast and a
 * jump-off to the relevant legacy tab for the raw tables.
 *
 * Read-only consumer of the metrics computed in NationalDemandCapacity -
 * no calculations are duplicated here beyond simple per-1000 derivations.
 */

// ---------------------------------------------------------------------------
// KPI configuration
// ---------------------------------------------------------------------------

const DOMAINS = [
  { id: 'access', label: 'Access', blurb: 'How easily are patients seen?' },
  { id: 'demand', label: 'Demand', blurb: 'How much is coming in?' },
  { id: 'capacity', label: 'Capacity', blurb: 'How well is supply used?' },
];

const perThousand = (count, listSize) =>
  count > 0 && listSize > 0 ? (count / listSize) * 1000 : null;

const KPI_CONFIG = [
  // ----- ACCESS -----
  {
    id: 'gpApptPerDayPct',
    domain: 'access',
    label: 'GP appts / day',
    format: 'percent2',
    higherBetter: true,
    legacyTab: 'appointments',
    description: 'Monthly GP appointment records divided by registered list size and working days.',
    getValue: (m) => m.gpApptPerDayPct,
    getHistory: (d) => d.gpApptPerDayPct,
    percentileKey: 'gpApptPerDayPct',
  },
  {
    id: 'urgentSameDayPct',
    domain: 'access',
    label: 'Urgent seen same day',
    format: 'percent1',
    higherBetter: true,
    legacyTab: 'appointments',
    description: 'NHS England published measure: clinically urgent appointments (General Consultation Acute) dealt with on the day of booking. Available from June 2026.',
    getValue: (m) => m.urgentSameDayPct,
    getHistory: (d) => d.urgentSameDayPct,
    percentileKey: 'urgentSameDayPct',
  },
  {
    id: 'nonUrgentWithin14DaysPct',
    domain: 'access',
    label: 'Non-urgent within 14 days',
    format: 'percent1',
    higherBetter: true,
    legacyTab: 'appointments',
    description: 'NHS England published measure: non-urgent appointments (General Consultation Routine + Care Home Visit) dealt with within 14 days of booking. Available from June 2026.',
    getValue: (m) => m.nonUrgentWithin14DaysPct,
    getHistory: (d) => d.nonUrgentWithin14DaysPct,
    percentileKey: 'nonUrgentWithin14DaysPct',
  },
  {
    id: 'sameDayPct',
    domain: 'access',
    label: 'Same-day booking (all appts)',
    format: 'percent1',
    higherBetter: true,
    legacyTab: 'appointments',
    description: 'Percentage of all appointment records scheduled for the same date they were booked.',
    getValue: (m) => m.sameDayPct,
    getHistory: (d) => d.sameDayPct,
    percentileKey: 'sameDayPct',
  },
  {
    id: 'gpApptOrOCPerDayPct',
    domain: 'access',
    label: 'GP + medical OC / day',
    format: 'percent2',
    higherBetter: true,
    legacyTab: 'appointments',
    description: 'GP appointment records plus medical online consultation submissions per registered patient and working day.',
    getValue: (m) => m.gpApptOrOCPerDayPct,
    getHistory: (d) => d.gpApptOrOCPerDayPct,
    percentileKey: 'gpApptOrOCPerDayPct',
  },
  // ----- DEMAND -----
  {
    id: 'inboundCallsPer1000',
    domain: 'demand',
    label: 'Calls per 1,000 pts',
    format: 'decimal1',
    higherBetter: null,
    legacyTab: 'telephony',
    description: 'Inbound phone calls per 1,000 registered patients (cloud telephony practices only).',
    getValue: (m) => (m.hasTelephonyData ? perThousand(m.inboundCalls, m.listSize) : null),
    getHistory: (d) => (d.hasTelephonyData ? perThousand(d.inboundCalls, d.listSize) : null),
    percentileKey: 'inboundCallsPer1000',
  },
  {
    id: 'missedCallPct',
    domain: 'demand',
    label: 'Missed calls',
    format: 'percent1',
    higherBetter: false,
    legacyTab: 'telephony',
    description: 'Percentage of inbound calls that were not answered.',
    getValue: (m) => (m.hasTelephonyData ? m.missedCallPct : null),
    getHistory: (d) => (d.hasTelephonyData ? d.missedCallPct : null),
    percentileKey: 'missedCallPct',
  },
  {
    id: 'ocPer1000',
    domain: 'demand',
    label: 'Online consults per 1,000',
    format: 'decimal1',
    higherBetter: null,
    legacyTab: 'online-consultations',
    description: 'Online consultation submissions per 1,000 registered patients.',
    getValue: (m) => (m.hasOCData ? perThousand(m.ocSubmissions, m.listSize) : null),
    getHistory: (d) => (d.hasOCData ? perThousand(d.ocSubmissions, d.listSize) : null),
    percentileKey: 'ocPer1000',
  },
  // ----- CAPACITY -----
  {
    id: 'patientsPerGpWte',
    domain: 'capacity',
    label: 'Patients per GP WTE',
    format: 'integer',
    higherBetter: false,
    legacyTab: 'workforce',
    description: 'Registered patients per whole-time-equivalent GP (includes registrars and locums).',
    getValue: (m, workforce) => workforce?.patientsPerGpWte ?? null,
    getHistory: null, // workforce history not loaded per-month here
    percentileKey: 'patientsPerGpWte',
  },
  {
    id: 'dnaPct',
    domain: 'capacity',
    label: 'DNA rate',
    format: 'percent1',
    higherBetter: false,
    legacyTab: 'appointments',
    description: 'Percentage of appointments where the patient did not attend.',
    getValue: (m) => m.dnaPct,
    getHistory: (d) => d.dnaPct,
    percentileKey: 'dnaPct',
  },
  {
    id: 'gpApptsPerCall',
    domain: 'capacity',
    label: 'GP appts per contact',
    format: 'decimal2',
    higherBetter: true,
    legacyTab: 'telephony',
    description: 'GP appointments per inbound demand contact (calls plus medical online consultations). Cloud telephony practices only.',
    getValue: (m) => m.gpApptsPerCall,
    getHistory: (d) => d.gpApptsPerCall,
    percentileKey: 'gpApptsPerCall',
  },
];

// Metrics scanned for the "what changed" strip (id -> readable label)
const CHANGE_METRICS = [
  'gpApptPerDayPct', 'urgentSameDayPct', 'nonUrgentWithin14DaysPct',
  'sameDayPct', 'missedCallPct', 'dnaPct', 'ocPer1000',
];

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

const percentileChipColor = (pctl, higherBetter) => {
  if (pctl == null || higherBetter == null) return 'bg-slate-100 text-slate-600';
  const goodness = higherBetter ? pctl : 100 - pctl;
  if (goodness >= 75) return 'bg-green-100 text-green-700';
  if (goodness >= 50) return 'bg-teal-50 text-teal-700';
  if (goodness >= 25) return 'bg-amber-100 text-amber-700';
  return 'bg-red-100 text-red-700';
};

const Sparkline = ({ values, color = '#2563eb' }) => {
  const points = values.filter((v) => v != null && !Number.isNaN(v));
  if (points.length < 2) return <div className="h-8" />;

  const w = 120;
  const h = 32;
  const pad = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = (w - pad * 2) / (points.length - 1);
  const coords = points.map((v, i) => [
    pad + i * step,
    h - pad - ((v - min) / range) * (h - pad * 2),
  ]);
  const path = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lastX, lastY] = coords[coords.length - 1];

  return (
    <svg width={w} height={h} className="overflow-visible" aria-hidden="true">
      <polyline points={path} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx={lastX} cy={lastY} r="2.5" fill={color} />
    </svg>
  );
};

const TrendArrow = ({ values, higherBetter }) => {
  const points = values.filter((v) => v != null && !Number.isNaN(v));
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  if (prev === 0) return null;
  const changePct = ((last - prev) / Math.abs(prev)) * 100;
  if (Math.abs(changePct) < 2) {
    return <Minus size={14} className="text-slate-400" />;
  }
  const rising = changePct > 0;
  const improving = higherBetter == null ? null : rising === higherBetter;
  const color = improving == null ? 'text-slate-500' : improving ? 'text-green-600' : 'text-red-600';
  return rising
    ? <ArrowUp size={14} className={color} />
    : <ArrowDown size={14} className={color} />;
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const NationalScorecard = ({
  practiceMetrics,
  nationalMetricArrays = {},
  historicalData = [],
  workforce = null,
  selectedMonth,
  onOpenLegacyTab,
  entityLabel = 'practices',
}) => {
  const [drilldownId, setDrilldownId] = useState(null);

  // Resolve every KPI once: value, percentile, history series
  const kpis = useMemo(() => {
    if (!practiceMetrics) return [];
    return KPI_CONFIG.map((config) => {
      const value = config.getValue(practiceMetrics, workforce);
      const history = config.getHistory
        ? historicalData.map((d) => config.getHistory(d))
        : [];
      const percentile = value != null
        ? calculatePercentile(value, nationalMetricArrays[config.percentileKey])
        : null;
      return { ...config, value, history, percentile };
    });
  }, [practiceMetrics, workforce, historicalData, nationalMetricArrays]);

  // Biggest month-on-month movers for the "what changed" strip
  const changes = useMemo(() => {
    if (historicalData.length < 2) return [];
    return kpis
      .filter((kpi) => CHANGE_METRICS.includes(kpi.id) && kpi.history.length >= 2)
      .map((kpi) => {
        const points = kpi.history;
        const last = points[points.length - 1];
        const prev = points[points.length - 2];
        if (last == null || prev == null) return null;
        const delta = last - prev;
        const improving = kpi.higherBetter == null ? null : (delta > 0) === kpi.higherBetter;
        return { id: kpi.id, label: kpi.label, format: kpi.format, delta, improving };
      })
      .filter((c) => c && Math.abs(c.delta) > 0.05)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 3);
  }, [kpis, historicalData]);

  const drilldown = drilldownId ? kpis.find((k) => k.id === drilldownId) : null;

  const handleCardClick = (kpi) => {
    const next = drilldownId === kpi.id ? null : kpi.id;
    setDrilldownId(next);
    if (next) trackEvent('national_scorecard_drilldown', { metric: kpi.id });
  };

  if (!practiceMetrics) return null;

  return (
    <div className="space-y-4">
      {/* What changed strip */}
      {changes.length > 0 && (
        <Card className="bg-gradient-to-r from-indigo-50 to-blue-50 border-indigo-100">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="font-semibold text-indigo-800 uppercase text-xs tracking-wide">
              What changed vs last month
            </span>
            {changes.map((change) => (
              <button
                key={change.id}
                onClick={() => setDrilldownId(change.id)}
                className="inline-flex items-center gap-1 text-slate-700 hover:text-indigo-700"
              >
                <span>{change.label}</span>
                {change.delta > 0
                  ? <ArrowUp size={13} className={change.improving === false ? 'text-red-600' : 'text-green-600'} />
                  : <ArrowDown size={13} className={change.improving === false ? 'text-red-600' : 'text-green-600'} />}
                <span className={`font-semibold ${change.improving === false ? 'text-red-600' : change.improving ? 'text-green-600' : 'text-slate-600'}`}>
                  {change.format.startsWith('percent')
                    ? `${Math.abs(change.delta).toFixed(1)}pp`
                    : Math.abs(change.delta).toFixed(1)}
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* KPI grid by domain */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {DOMAINS.map((domain) => (
          <div key={domain.id} className="space-y-3">
            <div className="px-1">
              <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wide">{domain.label}</h3>
              <p className="text-xs text-slate-400">{domain.blurb}</p>
            </div>
            {kpis.filter((kpi) => kpi.domain === domain.id).map((kpi) => (
              <button
                key={kpi.id}
                onClick={() => handleCardClick(kpi)}
                className={`w-full text-left p-4 rounded-xl border bg-white transition-all hover:shadow-md ${
                  drilldownId === kpi.id ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                  {kpi.percentile != null && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${percentileChipColor(kpi.percentile, kpi.higherBetter)}`}>
                      P{kpi.percentile}
                    </span>
                  )}
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="text-2xl font-bold text-slate-800">
                    {formatMetricValue(kpi.value, kpi.format)}
                  </span>
                  <div className="flex items-center gap-1">
                    <Sparkline values={kpi.history} />
                    <TrendArrow values={kpi.history} higherBetter={kpi.higherBetter} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Drill-in panel */}
      {drilldown && (
        <DrilldownPanel
          kpi={drilldown}
          historicalData={historicalData}
          nationalValues={nationalMetricArrays[drilldown.percentileKey] || []}
          selectedMonth={selectedMonth}
          entityLabel={entityLabel}
          onClose={() => setDrilldownId(null)}
          onOpenLegacyTab={onOpenLegacyTab}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Drill-in panel: trend + forecast + national distribution for one KPI
// ---------------------------------------------------------------------------

const DrilldownPanel = ({ kpi, historicalData, nationalValues, selectedMonth, onClose, onOpenLegacyTab, entityLabel = 'practices' }) => {
  const shortMonth = (month) => {
    const [name, year] = String(month).split(' ');
    return `${name.slice(0, 3)} ${String(year || '').slice(2)}`;
  };

  // Trend series aligned to the loaded months (nulls render as gaps)
  const series = useMemo(() => {
    if (!kpi.getHistory) return { labels: [], values: [] };
    return {
      labels: historicalData.map((d) => shortMonth(d.month)),
      values: historicalData.map((d) => kpi.getHistory(d)),
    };
  }, [kpi, historicalData]);

  // Forecast on the null-filtered series
  const forecast = useMemo(() => {
    const points = series.values.filter((v) => v != null && !Number.isNaN(v));
    if (points.length < 3) return null;
    return forecastValues(points);
  }, [series]);

  const chartData = useMemo(() => {
    if (series.values.length === 0) return null;
    const labels = [...series.labels];
    const forecastLine = new Array(series.values.length).fill(null);
    if (forecast) {
      forecastLine[forecastLine.length - 1] = series.values[series.values.length - 1];
      forecast.forecasts.forEach((f, i) => {
        labels.push(`+${i + 1}mo`);
        forecastLine.push(f.value);
      });
    }
    return {
      labels,
      datasets: [
        {
          label: kpi.label,
          data: [...series.values, ...new Array(forecast ? forecast.forecasts.length : 0).fill(null)],
          borderColor: '#2563eb',
          backgroundColor: '#2563eb20',
          fill: true,
          tension: 0.3,
          pointRadius: 2,
          borderWidth: 2,
        },
        ...(forecast ? [{
          label: 'Forecast',
          data: forecastLine,
          borderColor: '#7c3aed',
          borderDash: [6, 4],
          pointRadius: 3,
          pointStyle: 'triangle',
          borderWidth: 2,
        }] : []),
      ],
    };
  }, [series, forecast, kpi.label]);

  // National distribution stats for context
  const distribution = useMemo(() => {
    const sorted = [...nationalValues].filter((v) => v != null && !Number.isNaN(v)).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
    return { min: sorted[0], p25: at(25), median: at(50), p75: at(75), max: sorted[sorted.length - 1], count: sorted.length };
  }, [nationalValues]);

  return (
    <Card className="border-blue-200">
      <div className="flex items-start justify-between gap-4 mb-1">
        <div>
          <h3 className="font-bold text-slate-800 flex items-center gap-2">
            {kpi.label}
            {kpi.percentile != null && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${percentileChipColor(kpi.percentile, kpi.higherBetter)}`}>
                {kpi.percentile}th percentile nationally
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
            <Info size={12} className="flex-shrink-0" />
            {kpi.description}
          </p>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100">
          <X size={16} />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-3">
        {/* Trend + forecast */}
        <div className="lg:col-span-2">
          {chartData && series.values.some((v) => v != null) ? (
            <div style={{ height: '220px' }}>
              <Line
                data={chartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: Boolean(forecast), labels: { boxWidth: 12, font: { size: 10 } } } },
                  scales: {
                    x: { ticks: { font: { size: 10 } }, grid: { display: false } },
                    y: { ticks: { font: { size: 10 } } },
                  },
                }}
              />
            </div>
          ) : (
            <div className="h-full min-h-[120px] flex items-center justify-center text-sm text-slate-400 bg-slate-50 rounded-lg">
              {kpi.getHistory ? 'No trend data for the selected range' : `Snapshot metric - shown for ${selectedMonth} only`}
            </div>
          )}
          {forecast && (
            <p className="text-[11px] text-slate-400 mt-1">
              Dashed line: 3-month linear projection (R² {forecast.r2.toFixed(2)}). Seasonal dips (e.g. December) are not modelled - treat as indicative.
            </p>
          )}
        </div>

        {/* National context + actions */}
        <div className="space-y-3">
          {distribution && (
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-2">
                National distribution ({distribution.count.toLocaleString()} {entityLabel})
              </p>
              <div className="grid grid-cols-5 gap-1 text-center">
                {[['Min', distribution.min], ['P25', distribution.p25], ['Med', distribution.median], ['P75', distribution.p75], ['Max', distribution.max]].map(([label, value]) => (
                  <div key={label}>
                    <p className="text-[9px] text-slate-400">{label}</p>
                    <p className={`text-[11px] font-semibold ${label === 'Med' ? 'text-amber-700' : 'text-slate-600'}`}>
                      {formatMetricValue(value, kpi.format)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <button
            onClick={() => onOpenLegacyTab?.(kpi.legacyTab)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            Full detail in classic view
            <ChevronRight size={15} />
          </button>
          <p className="text-[11px] text-slate-400 flex items-center gap-1">
            <ExternalLink size={11} />
            Opens the {kpi.legacyTab.replace('-', ' ')} tab with leaderboards and raw tables.
          </p>
        </div>
      </div>
    </Card>
  );
};

export default NationalScorecard;
