/**
 * Postcode Demand Heatmap
 *
 * Squarified treemap visualisation of postcode-area demand. Each tile is
 * sized by request volume and coloured by a user-selectable metric.
 * Click a tile to drill down into category mix and breakdown.
 */
import React, { useState, useMemo } from 'react';
import { MapPin, Clock, Calendar, AlertTriangle, BarChart3, Activity, X } from 'lucide-react';
import Card from '../ui/Card';

// =====================================================================
// Squarified treemap layout (Bruls, Huijsen, van Wijk 2000)
// Lays out rectangles so the aspect ratios are close to 1, given a sorted
// (descending) array of values and a target rectangle width/height.
// =====================================================================
const squarifyTreemap = (values, width, height) => {
  if (!values || values.length === 0 || width <= 0 || height <= 0) return [];

  // Normalise values so their sum equals width * height
  const totalValue = values.reduce((s, v) => s + v.value, 0);
  if (totalValue <= 0) return [];

  const scale = (width * height) / totalValue;
  const scaled = values.map(v => ({ ...v, area: v.value * scale }));

  const rectangles = [];
  // Working area for remaining items
  let area = { x: 0, y: 0, w: width, h: height };
  let remaining = [...scaled];

  // Helper: worst aspect ratio of a row of rectangles laid out along the shorter side
  const worstRatio = (row, shortSide) => {
    if (row.length === 0) return Infinity;
    const sum = row.reduce((s, r) => s + r.area, 0);
    let worst = 0;
    for (const r of row) {
      const w = r.area * shortSide / sum;
      const h = sum / shortSide;
      const ratio = Math.max(w / h, h / w);
      if (ratio > worst) worst = ratio;
    }
    return worst;
  };

  while (remaining.length > 0) {
    const shortSide = Math.min(area.w, area.h);
    const isHorizontalRow = area.w >= area.h;
    let row = [remaining[0]];
    let i = 1;
    while (i < remaining.length) {
      const candidate = [...row, remaining[i]];
      if (worstRatio(candidate, shortSide) <= worstRatio(row, shortSide)) {
        row = candidate;
        i++;
      } else {
        break;
      }
    }

    // Lay out this row along the short side
    const rowSum = row.reduce((s, r) => s + r.area, 0);
    const rowThickness = rowSum / shortSide;
    let offset = 0;
    for (const r of row) {
      const lengthAlongShort = r.area / rowThickness;
      const rect = isHorizontalRow
        ? { x: area.x, y: area.y + offset, w: rowThickness, h: lengthAlongShort, item: r }
        : { x: area.x + offset, y: area.y, w: lengthAlongShort, h: rowThickness, item: r };
      rectangles.push(rect);
      offset += lengthAlongShort;
    }

    // Shrink remaining area
    if (isHorizontalRow) {
      area = { x: area.x + rowThickness, y: area.y, w: area.w - rowThickness, h: area.h };
    } else {
      area = { x: area.x, y: area.y + rowThickness, w: area.w, h: area.h - rowThickness };
    }
    remaining = remaining.slice(row.length);
  }

  return rectangles;
};

// =====================================================================
// Metric configuration - drives the colour scale and label text
// =====================================================================
const METRICS = [
  {
    id: 'volume',
    label: 'Demand volume',
    icon: BarChart3,
    accent: '#8b5cf6',
    getValue: (d) => d.total,
    format: (v) => v.toLocaleString(),
    unit: 'requests',
    gradient: ['#ede9fe', '#c4b5fd', '#8b5cf6', '#6d28d9', '#4c1d95'],
    description: 'How many requests came from each postcode area',
  },
  {
    id: 'time',
    label: 'Median time to outcome',
    icon: Clock,
    accent: '#0ea5e9',
    getValue: (d) => d.medianTimeToOutcome,
    format: (v) => v === null ? '-' : v < 60 ? `${Math.round(v)} min` : v < 1440 ? `${Math.floor(v / 60)}h ${Math.round(v % 60)}m` : `${Math.floor(v / 1440)}d`,
    unit: '',
    gradient: ['#dcfce7', '#86efac', '#fbbf24', '#f97316', '#dc2626'],
    description: 'How long until an outcome is recorded (lower = faster response)',
    invertScale: false,
  },
  {
    id: 'appointment',
    label: 'Appointment conversion',
    icon: Calendar,
    accent: '#22c55e',
    getValue: (d) => d.total > 0 ? (d.appointments / d.total) * 100 : 0,
    format: (v) => `${v.toFixed(1)}%`,
    unit: '',
    gradient: ['#dcfce7', '#86efac', '#22c55e', '#16a34a', '#15803d'],
    description: 'Share of requests resulting in an appointment',
  },
  {
    id: 'timedout',
    label: 'Timed-out rate',
    icon: AlertTriangle,
    accent: '#ef4444',
    getValue: (d) => d.total > 0 ? (d.timedOut / d.total) * 100 : 0,
    format: (v) => `${v.toFixed(1)}%`,
    unit: '',
    gradient: ['#dcfce7', '#fde68a', '#fb923c', '#ef4444', '#991b1b'],
    description: 'Share of requests that timed out without a response',
  },
  {
    id: 'highpriority',
    label: 'High priority share',
    icon: Activity,
    accent: '#f97316',
    getValue: (d) => d.total > 0 ? (d.highPriority / d.total) * 100 : 0,
    format: (v) => `${v.toFixed(1)}%`,
    unit: '',
    gradient: ['#e0f2fe', '#bae6fd', '#fbbf24', '#f97316', '#c2410c'],
    description: 'Share of High and Very High priority requests',
  },
];

// Interpolate between gradient stops
const interpolateColor = (t, gradient) => {
  if (t <= 0) return gradient[0];
  if (t >= 1) return gradient[gradient.length - 1];
  const scaled = t * (gradient.length - 1);
  const lo = Math.floor(scaled);
  const hi = Math.ceil(scaled);
  if (lo === hi) return gradient[lo];
  const localT = scaled - lo;
  const c1 = hexToRgb(gradient[lo]);
  const c2 = hexToRgb(gradient[hi]);
  const r = Math.round(c1.r + (c2.r - c1.r) * localT);
  const g = Math.round(c1.g + (c2.g - c1.g) * localT);
  const b = Math.round(c1.b + (c2.b - c1.b) * localT);
  return `rgb(${r}, ${g}, ${b})`;
};

const hexToRgb = (hex) => {
  const cleaned = hex.replace('#', '');
  return {
    r: parseInt(cleaned.substring(0, 2), 16),
    g: parseInt(cleaned.substring(2, 4), 16),
    b: parseInt(cleaned.substring(4, 6), 16),
  };
};

// Compute relative luminance so we can pick legible label colour
const isDarkColor = (rgb) => {
  const match = rgb.match(/\d+/g);
  if (!match) return false;
  const [r, g, b] = match.map(Number);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.55;
};

const formatDuration = (mins) => {
  if (mins === null || mins === undefined) return '-';
  if (mins < 60) return `${Math.round(mins)} min`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ${Math.round(mins % 60)}m`;
  return `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h`;
};

// =====================================================================
// Main component
// =====================================================================
const PostcodeHeatmap = ({ byPostcodeArea, totalRequests }) => {
  const [metricId, setMetricId] = useState('volume');
  const [hoveredKey, setHoveredKey] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const [containerWidth, setContainerWidth] = useState(900);

  const containerRef = React.useCallback((node) => {
    if (node !== null) {
      setContainerWidth(node.getBoundingClientRect().width);
      // Re-measure on resize
      const observer = new ResizeObserver(entries => {
        for (const entry of entries) {
          setContainerWidth(entry.contentRect.width);
        }
      });
      observer.observe(node);
      return () => observer.disconnect();
    }
  }, []);

  const metric = METRICS.find(m => m.id === metricId);

  // Prepare data for treemap - take top 30 postcodes for a clean layout
  const { rectangles, valueRange, postcodes } = useMemo(() => {
    const entries = Object.entries(byPostcodeArea || {});
    if (entries.length === 0) return { rectangles: [], valueRange: { min: 0, max: 0 }, postcodes: [] };

    const sorted = entries
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 30)
      .map(([code, d]) => ({ key: code, value: d.total, data: d }));

    const layoutWidth = Math.max(containerWidth - 32, 600);
    const layoutHeight = 480;
    const rects = squarifyTreemap(sorted, layoutWidth, layoutHeight);

    // Compute value range for the selected metric across all 30 tiles
    const metricValues = sorted.map(s => metric.getValue(s.data)).filter(v => v !== null && !isNaN(v));
    const min = metricValues.length > 0 ? Math.min(...metricValues) : 0;
    const max = metricValues.length > 0 ? Math.max(...metricValues) : 1;

    return {
      rectangles: rects,
      valueRange: { min, max: max === min ? min + 1 : max },
      postcodes: sorted,
    };
  }, [byPostcodeArea, metricId, containerWidth, metric]);

  // Top stats based on current metric
  const summaryStats = useMemo(() => {
    if (postcodes.length === 0) return null;
    const withValue = postcodes
      .map(p => ({ ...p, metricValue: metric.getValue(p.data) }))
      .filter(p => p.metricValue !== null && !isNaN(p.metricValue));

    if (withValue.length === 0) return null;

    const sortedByMetric = [...withValue].sort((a, b) => b.metricValue - a.metricValue);
    return {
      highest: sortedByMetric[0],
      lowest: sortedByMetric[sortedByMetric.length - 1],
      totalAreas: postcodes.length,
      totalCoveredVolume: postcodes.reduce((s, p) => s + p.value, 0),
    };
  }, [postcodes, metric]);

  const selected = selectedKey ? postcodes.find(p => p.key === selectedKey) : null;

  if (rectangles.length === 0) {
    return (
      <Card>
        <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
          <MapPin size={18} className="text-cyan-600" />
          Postcode demand map
        </h3>
        <p className="text-sm text-slate-500">No postcode data available in this export.</p>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
        <div>
          <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
            <MapPin size={20} className="text-cyan-600" />
            Postcode demand map
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Tile size = request volume. Tile colour = the selected metric. Click any tile for a detailed breakdown of demand from that postcode area.
          </p>
        </div>

        {summaryStats && (
          <div className="flex gap-2 text-xs">
            <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
              <span className="text-slate-500">Areas shown:</span>{' '}
              <span className="font-semibold text-slate-700">{summaryStats.totalAreas}</span>
            </div>
            <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
              <span className="text-slate-500">Covered demand:</span>{' '}
              <span className="font-semibold text-slate-700">{summaryStats.totalCoveredVolume.toLocaleString()}</span>{' '}
              <span className="text-slate-400">({totalRequests > 0 ? ((summaryStats.totalCoveredVolume / totalRequests) * 100).toFixed(0) : 0}%)</span>
            </div>
          </div>
        )}
      </div>

      {/* Metric switcher - segmented control */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-xl mb-4">
        {METRICS.map(m => {
          const Icon = m.icon;
          const active = m.id === metricId;
          return (
            <button
              key={m.id}
              onClick={() => setMetricId(m.id)}
              className={`flex-1 min-w-[140px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                active
                  ? 'bg-white shadow-sm text-slate-800'
                  : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
              }`}
              style={active ? { boxShadow: `0 1px 3px ${m.accent}30, inset 0 0 0 1px ${m.accent}30` } : {}}
            >
              <Icon size={16} style={{ color: active ? m.accent : undefined }} />
              <span className="whitespace-nowrap">{m.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-slate-500 mb-3 italic">{metric.description}</p>

      {/* Heatmap canvas + ranking sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4">
        {/* Treemap visualisation */}
        <div ref={containerRef} className="relative bg-slate-50 rounded-xl border border-slate-200 overflow-hidden" style={{ height: 480 }}>
          {rectangles.map(rect => {
            const { item, x, y, w, h } = rect;
            const v = metric.getValue(item.data);
            const t = v === null || isNaN(v) ? 0 : (v - valueRange.min) / (valueRange.max - valueRange.min);
            const color = interpolateColor(t, metric.gradient);
            const dark = isDarkColor(color);
            const isHovered = hoveredKey === item.key;
            const isSelected = selectedKey === item.key;
            // Only show labels on tiles big enough
            const showLabel = w > 60 && h > 40;
            const showValue = w > 80 && h > 55;

            return (
              <div
                key={item.key}
                onMouseEnter={() => setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => setSelectedKey(selectedKey === item.key ? null : item.key)}
                className="absolute cursor-pointer transition-all duration-300 ease-out"
                style={{
                  left: x,
                  top: y,
                  width: w,
                  height: h,
                  backgroundColor: color,
                  transform: isHovered ? 'scale(1.04)' : 'scale(1)',
                  zIndex: isHovered ? 20 : isSelected ? 15 : 1,
                  boxShadow: isHovered
                    ? `0 8px 24px ${metric.accent}40, 0 0 0 2px ${metric.accent}`
                    : isSelected
                    ? `inset 0 0 0 3px ${metric.accent}, 0 4px 12px ${metric.accent}30`
                    : 'inset 0 0 0 1px rgba(255,255,255,0.4)',
                  borderRadius: 6,
                }}
              >
                <div
                  className={`w-full h-full p-2 flex flex-col justify-between overflow-hidden ${
                    dark ? 'text-white' : 'text-slate-800'
                  }`}
                >
                  {showLabel && (
                    <div className="font-mono font-bold leading-none" style={{ fontSize: Math.min(20, Math.max(12, w / 8)) }}>
                      {item.key}
                    </div>
                  )}
                  {showValue && (
                    <div className="text-right">
                      <div className="text-xs opacity-80 leading-tight">{metric.format(v) || '-'}</div>
                      {metricId !== 'volume' && (
                        <div className="text-[10px] opacity-60 leading-tight mt-0.5">{item.data.total.toLocaleString()} requests</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Hover tooltip floating in top-right */}
          {hoveredKey && (() => {
            const p = postcodes.find(p => p.key === hoveredKey);
            if (!p) return null;
            return (
              <div className="absolute top-3 right-3 bg-white rounded-lg shadow-xl border border-slate-200 p-3 pointer-events-none z-30 w-64 backdrop-blur-sm" style={{ background: 'rgba(255,255,255,0.97)' }}>
                <div className="flex items-baseline justify-between mb-2">
                  <span className="font-mono font-bold text-lg text-slate-800">{p.key}</span>
                  <span className="text-xs text-slate-500">{p.data.total.toLocaleString()} requests</span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <span className="text-slate-500">Appt conv:</span>
                  <span className="text-right font-medium text-slate-700">{p.data.total > 0 ? ((p.data.appointments / p.data.total) * 100).toFixed(1) : '0.0'}%</span>
                  <span className="text-slate-500">Median time:</span>
                  <span className="text-right font-medium text-slate-700">{formatDuration(p.data.medianTimeToOutcome)}</span>
                  <span className="text-slate-500">Timed out:</span>
                  <span className="text-right font-medium text-slate-700">{p.data.total > 0 ? ((p.data.timedOut / p.data.total) * 100).toFixed(1) : '0.0'}%</span>
                  <span className="text-slate-500">High priority:</span>
                  <span className="text-right font-medium text-slate-700">{p.data.total > 0 ? ((p.data.highPriority / p.data.total) * 100).toFixed(1) : '0.0'}%</span>
                  <span className="text-slate-500">Avg age:</span>
                  <span className="text-right font-medium text-slate-700">{p.data.avgAge !== null ? p.data.avgAge.toFixed(0) : '-'}</span>
                </div>
                {p.data.topCategoryName && (
                  <div className="mt-2 pt-2 border-t border-slate-100 text-xs">
                    <span className="text-slate-500">Top reason:</span>{' '}
                    <span className="font-medium text-slate-700">{p.data.topCategoryName}</span>
                  </div>
                )}
                <p className="text-[10px] text-slate-400 mt-2 italic">Click to pin details</p>
              </div>
            );
          })()}

          {/* Gradient legend */}
          <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur-sm rounded-lg shadow-sm border border-slate-200 px-3 py-2 z-10">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500 font-medium uppercase tracking-wide">Low</span>
              <div className="w-32 h-2 rounded-full" style={{ background: `linear-gradient(to right, ${metric.gradient.join(', ')})` }} />
              <span className="text-[10px] text-slate-500 font-medium uppercase tracking-wide">High</span>
            </div>
            <div className="flex justify-between mt-1 px-1">
              <span className="text-[10px] text-slate-400 font-mono">{metric.format(valueRange.min)}</span>
              <span className="text-[10px] text-slate-400 font-mono">{metric.format(valueRange.max)}</span>
            </div>
          </div>
        </div>

        {/* Ranking sidebar */}
        <div className="flex flex-col gap-3 max-h-[480px]">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500 px-1">
            Ranked by {metric.label.toLowerCase()}
          </div>
          <div className="flex-1 overflow-y-auto pr-1 space-y-1">
            {[...postcodes]
              .map(p => ({ ...p, metricValue: metric.getValue(p.data) }))
              .sort((a, b) => (b.metricValue ?? -Infinity) - (a.metricValue ?? -Infinity))
              .map((p, i) => {
                const isActive = p.key === hoveredKey || p.key === selectedKey;
                const t = (p.metricValue - valueRange.min) / (valueRange.max - valueRange.min);
                const color = interpolateColor(t || 0, metric.gradient);
                return (
                  <div
                    key={p.key}
                    onMouseEnter={() => setHoveredKey(p.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => setSelectedKey(selectedKey === p.key ? null : p.key)}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors text-sm ${
                      isActive ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-[10px] text-slate-400 w-5 text-right font-mono">{i + 1}</span>
                    <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                    <span className="font-mono font-medium text-slate-700 flex-1">{p.key}</span>
                    <span className="text-xs text-slate-600 font-medium">{metric.format(p.metricValue)}</span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>

      {/* Drilldown panel - appears below when a tile is clicked */}
      {selected && (
        <div className="mt-4 rounded-xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r" style={{ backgroundImage: `linear-gradient(to right, ${metric.accent}15, ${metric.accent}05)` }}>
            <div className="flex items-center gap-3">
              <div className="font-mono font-bold text-xl text-slate-800">{selected.key}</div>
              <div className="text-sm text-slate-500">{selected.data.total.toLocaleString()} requests &middot; top reason: <span className="font-medium text-slate-700">{selected.data.topCategoryName || 'mixed'}</span></div>
            </div>
            <button
              onClick={() => setSelectedKey(null)}
              className="p-1.5 hover:bg-white rounded-md transition-colors"
            >
              <X size={16} className="text-slate-500" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 p-4 bg-white">
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-[10px] uppercase text-slate-400 font-medium tracking-wide">Appointments</div>
              <div className="text-lg font-bold text-slate-800 mt-0.5">{selected.data.appointments.toLocaleString()}</div>
              <div className="text-xs text-slate-500">{selected.data.total > 0 ? ((selected.data.appointments / selected.data.total) * 100).toFixed(1) : 0}% of total</div>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-[10px] uppercase text-slate-400 font-medium tracking-wide">Advice</div>
              <div className="text-lg font-bold text-slate-800 mt-0.5">{selected.data.advice.toLocaleString()}</div>
              <div className="text-xs text-slate-500">{selected.data.total > 0 ? ((selected.data.advice / selected.data.total) * 100).toFixed(1) : 0}%</div>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-[10px] uppercase text-slate-400 font-medium tracking-wide">Prescriptions</div>
              <div className="text-lg font-bold text-slate-800 mt-0.5">{selected.data.prescription.toLocaleString()}</div>
              <div className="text-xs text-slate-500">{selected.data.total > 0 ? ((selected.data.prescription / selected.data.total) * 100).toFixed(1) : 0}%</div>
            </div>
            <div className="p-3 bg-amber-50 rounded-lg">
              <div className="text-[10px] uppercase text-amber-600 font-medium tracking-wide">High priority</div>
              <div className="text-lg font-bold text-amber-700 mt-0.5">{selected.data.highPriority.toLocaleString()}</div>
              <div className="text-xs text-amber-500">{selected.data.total > 0 ? ((selected.data.highPriority / selected.data.total) * 100).toFixed(1) : 0}%</div>
            </div>
            <div className="p-3 bg-red-50 rounded-lg">
              <div className="text-[10px] uppercase text-red-600 font-medium tracking-wide">Timed out</div>
              <div className="text-lg font-bold text-red-700 mt-0.5">{selected.data.timedOut.toLocaleString()}</div>
              <div className="text-xs text-red-500">{selected.data.total > 0 ? ((selected.data.timedOut / selected.data.total) * 100).toFixed(1) : 0}%</div>
            </div>
          </div>
          <div className="px-4 pb-4 grid grid-cols-2 md:grid-cols-3 gap-4 bg-white text-sm">
            <div>
              <div className="text-xs text-slate-500">Median time to outcome</div>
              <div className="font-semibold text-slate-700">{formatDuration(selected.data.medianTimeToOutcome)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Average patient age</div>
              <div className="font-semibold text-slate-700">{selected.data.avgAge !== null ? `${selected.data.avgAge.toFixed(1)} yrs` : '-'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Most common reason</div>
              <div className="font-semibold text-slate-700 truncate" title={selected.data.topCategoryName}>{selected.data.topCategoryName || '-'}</div>
            </div>
          </div>
        </div>
      )}

      {summaryStats && (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100">
            <div className="text-emerald-600 font-semibold uppercase tracking-wide text-[10px]">Highest {metric.label.toLowerCase()}</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="font-mono font-bold text-lg text-emerald-800">{summaryStats.highest.key}</span>
              <span className="text-emerald-600">{metric.format(summaryStats.highest.metricValue)}</span>
              <span className="text-emerald-500 text-[10px] ml-auto">{summaryStats.highest.data.total} requests</span>
            </div>
          </div>
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div className="text-slate-500 font-semibold uppercase tracking-wide text-[10px]">Lowest {metric.label.toLowerCase()}</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="font-mono font-bold text-lg text-slate-700">{summaryStats.lowest.key}</span>
              <span className="text-slate-600">{metric.format(summaryStats.lowest.metricValue)}</span>
              <span className="text-slate-400 text-[10px] ml-auto">{summaryStats.lowest.data.total} requests</span>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};

export default PostcodeHeatmap;
