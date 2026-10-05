import React from 'react';
import { AlertTriangle, CheckCircle, Info } from 'lucide-react';
import { DAYS_ORDER } from '../../utils/rapidHealthParser';
import { formatCount, share } from './triageTheme';

export const StatTile = ({ label, value, sub, accent = 'slate' }) => {
  const accents = {
    slate: 'bg-slate-50 border-slate-200',
    purple: 'bg-purple-50 border-purple-200',
    amber: 'bg-amber-50 border-amber-200',
    green: 'bg-green-50 border-green-200',
    red: 'bg-red-50 border-red-200',
    blue: 'bg-blue-50 border-blue-200',
  };
  return (
    <div className={`p-4 rounded-xl border ${accents[accent] || accents.slate}`}>
      <p className="text-2xl md:text-3xl font-bold text-slate-900 tabular-nums">{value}</p>
      <p className="text-sm font-medium text-slate-600 mt-1">{label}</p>
      {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
    </div>
  );
};

export const SectionTitle = ({ title, description, children }) => (
  <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
    <div>
      <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
      {description && <p className="text-sm text-slate-500 mt-1">{description}</p>}
    </div>
    {children}
  </div>
);

export const InfoNote = ({ children, tone = 'info' }) => {
  const tones = {
    info: { box: 'bg-blue-50 border-blue-200 text-blue-700', Icon: Info },
    warning: { box: 'bg-amber-50 border-amber-200 text-amber-800', Icon: AlertTriangle },
  };
  const { box, Icon } = tones[tone] || tones.info;
  return (
    <div className={`mt-4 p-3 border rounded-lg ${box}`}>
      <p className="text-sm flex items-start gap-2">
        <Icon size={16} className="flex-shrink-0 mt-0.5" />
        <span>{children}</span>
      </p>
    </div>
  );
};

const INSIGHT_TONES = {
  warning: { Icon: AlertTriangle, box: 'border-amber-200 bg-amber-50', icon: 'text-amber-600', label: 'Watch' },
  success: { Icon: CheckCircle, box: 'border-green-200 bg-green-50', icon: 'text-green-600', label: 'Good' },
  info: { Icon: Info, box: 'border-blue-200 bg-blue-50', icon: 'text-blue-600', label: 'Note' },
};

export const InsightList = ({ insights }) => {
  if (!insights || insights.length === 0) return null;
  return (
    <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {insights.map(insight => {
        const tone = INSIGHT_TONES[insight.tone] || INSIGHT_TONES.info;
        const { Icon } = tone;
        return (
          <li key={insight.id} className={`p-4 rounded-xl border ${tone.box}`}>
            <div className="flex items-start gap-3">
              <Icon size={18} className={`flex-shrink-0 mt-0.5 ${tone.icon}`} aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  <span className="sr-only">{tone.label}: </span>
                  {insight.title}
                </p>
                <p className="text-sm text-slate-600 mt-1">{insight.detail}</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

// Ranked horizontal bars with direct labels - used wherever a list reads better than a chart
export const BarList = ({ items, total, color = '#8b5cf6', emptyText = 'No data', formatValue = formatCount }) => {
  if (!items || items.length === 0) return <p className="text-sm text-slate-400 italic">{emptyText}</p>;
  const max = Math.max(...items.map(i => i.value), 1);
  return (
    <ul className="space-y-3">
      {items.map(item => (
        <li key={item.key || item.label} className="text-sm">
          <div className="flex justify-between gap-3 mb-1">
            <span className="text-slate-700 truncate flex items-center gap-2" title={item.label}>
              {item.color && <span className="inline-block w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: item.color }} aria-hidden="true" />}
              {item.label}
            </span>
            <span className="text-slate-500 tabular-nums whitespace-nowrap">
              {formatValue(item.value)}
              {total ? ` · ${share(item.value, total).toFixed(1)}%` : ''}
            </span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(item.value / max) * 100}%`, backgroundColor: item.color || color }} />
          </div>
        </li>
      ))}
    </ul>
  );
};

// One horizontal bar split into parts, with a legend underneath that carries the numbers
export const SplitBar = ({ parts, total }) => {
  const sum = total ?? parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter(p => p.value > 0);
  return (
    <div>
      <div className="flex h-4 w-full rounded-full overflow-hidden bg-slate-100 gap-0.5" role="img"
        aria-label={visible.map(p => `${p.label} ${share(p.value, sum).toFixed(0)}%`).join(', ')}>
        {visible.map(p => (
          <div key={p.key || p.label} style={{ width: `${share(p.value, sum)}%`, backgroundColor: p.color }} title={`${p.label}: ${formatCount(p.value)} (${share(p.value, sum).toFixed(1)}%)`} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-slate-600">
        {visible.map(p => (
          <li key={p.key || p.label} className="flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: p.color }} aria-hidden="true" />
            {p.label} <span className="tabular-nums text-slate-500">{formatCount(p.value)} ({share(p.value, sum).toFixed(0)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const HEAT_STEPS = ['#f3e8ff', '#e9d5ff', '#c084fc', '#9333ea', '#6b21a8'];

// Day x hour grid. Values are shown in each cell, so colour is never the only cue.
export const DayHourHeatmap = ({ grid, unit = 'requests', decimals = 0, hours }) => {
  const hourList = hours || Array.from({ length: 24 }, (_, h) => h);
  let max = 0;
  DAYS_ORDER.forEach(day => hourList.forEach(h => { max = Math.max(max, grid?.[day]?.[h] || 0); }));
  const colorFor = (v) => {
    if (!v) return { backgroundColor: '#f1f5f9', color: '#94a3b8' };
    const step = Math.min(HEAT_STEPS.length - 1, Math.floor((v / max) * HEAT_STEPS.length));
    return { backgroundColor: HEAT_STEPS[step], color: step >= 3 ? '#ffffff' : '#334155' };
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-separate" style={{ borderSpacing: 2 }}>
        <thead>
          <tr>
            <th className="text-left py-1 px-1 font-medium text-slate-600">Day</th>
            {hourList.map(h => (
              <th key={h} className="text-center py-1 font-medium text-slate-500" style={{ minWidth: 26 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS_ORDER.map(day => (
            <tr key={day}>
              <td className="py-1 px-1 font-medium text-slate-700">{day.slice(0, 3)}</td>
              {hourList.map(h => {
                const v = grid?.[day]?.[h] || 0;
                return (
                  <td key={h} className="py-1 text-center rounded tabular-nums" style={colorFor(v)}
                    title={`${day} ${String(h).padStart(2, '0')}:00 - ${v.toFixed(decimals)} ${unit}`}>
                    {v ? v.toFixed(decimals) : ''}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 mt-3 text-xs text-slate-500">
        <span>Fewer</span>
        {HEAT_STEPS.map(c => <span key={c} className="inline-block w-4 h-3 rounded-sm" style={{ backgroundColor: c }} />)}
        <span>More {unit}</span>
      </div>
    </div>
  );
};

export const NotInExtract = ({ what }) => (
  <div className="text-center py-8 text-slate-500">
    <Info size={32} className="mx-auto mb-2 text-slate-300" />
    <p className="text-sm">{what} is not included in this extract.</p>
    <p className="text-xs text-slate-400 mt-1">Rapid Health&apos;s 2026 extract format adds it - re-export to see this section.</p>
  </div>
);
