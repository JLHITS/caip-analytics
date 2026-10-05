/**
 * Shared colours, formatters and chart options for the Rapid Health triage dashboard.
 */

// Clinical urgency colours (Rapid Health's own RAG naming) - keep these for anything keyed by urgency
export const URGENCY_COLORS = {
  GREEN: { bg: 'bg-green-100', text: 'text-green-700', border: 'border-green-500', chart: '#22c55e' },
  YELLOW: { bg: 'bg-yellow-100', text: 'text-yellow-700', border: 'border-yellow-500', chart: '#eab308' },
  AMBER: { bg: 'bg-amber-100', text: 'text-amber-700', border: 'border-amber-500', chart: '#f59e0b' },
  RED: { bg: 'bg-red-100', text: 'text-red-700', border: 'border-red-500', chart: '#ef4444' },
  BLACK: { bg: 'bg-slate-200', text: 'text-slate-800', border: 'border-slate-800', chart: '#1e293b' },
  Other: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-400', chart: '#94a3b8' },
};

// Categorical series colours, assigned in a fixed order (validated for colour-vision deficiency).
// Every chart using them also shows a legend and counts, as three sit below 3:1 contrast.
export const SERIES_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'];
export const NEUTRAL_COLOR = '#94a3b8';

export const OUTCOME_COLORS = {
  automated: SERIES_COLORS[0],
  noAppointments: SERIES_COLORS[1],
  noValidEmail: SERIES_COLORS[2],
  mappedToInbox: SERIES_COLORS[3],
  emergency: SERIES_COLORS[4],
  otherInbox: SERIES_COLORS[5],
  inboxUnknown: NEUTRAL_COLOR,
};

export const CHANNEL_COLORS = {
  PUBLIC: SERIES_COLORS[0],
  PRACTICE_F2F: SERIES_COLORS[1],
  PRACTICE_PHONE: SERIES_COLORS[2],
};

// Ordinal ramp (light -> dark) for ordered buckets such as lead time
export const ORDINAL_BLUES = ['#86b6ef', '#5598e7', '#3987e5', '#2a78d6', '#256abf', '#184f95', '#0d366b'];

export const formatMinutes = (mins) => {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return 'N/A';
  if (mins < 1) return '<1m';
  if (mins < 60) return `${Math.round(mins)}m`;
  const totalMins = Math.round(mins);
  if (totalMins < 1440) return `${Math.floor(totalMins / 60)}h ${String(totalMins % 60).padStart(2, '0')}m`;
  const days = Math.floor(totalMins / 1440);
  return `${days}d ${Math.floor((totalMins % 1440) / 60)}h`;
};

export const formatPct = (n, digits = 0) => (n === null || n === undefined || Number.isNaN(n) ? 'N/A' : `${n.toFixed(digits)}%`);
export const formatCount = (n) => (n === null || n === undefined ? 'N/A' : Math.round(n).toLocaleString('en-GB'));
export const share = (part, total) => (total > 0 ? (part / total) * 100 : 0);

export const baseChartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: {
    y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
    x: { grid: { display: false } },
  },
};

export const stackedChartOptions = (overrides = {}) => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'top', labels: { boxWidth: 12, boxHeight: 12 } } },
  scales: {
    y: { beginAtZero: true, stacked: true, grid: { color: '#f1f5f9' } },
    x: { stacked: true, grid: { display: false } },
  },
  ...overrides,
});
