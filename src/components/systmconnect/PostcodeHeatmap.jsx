/**
 * NG Postcode Demand Heatmap - geographic
 *
 * Renders an interactive Leaflet map centred on Nottinghamshire, with one
 * proportionally-sized bubble per NG outward postcode area. The bubble is
 * sized by request volume and coloured by a user-selectable metric.
 *
 * Outliers (non-NG postcodes - e.g. patients registered while away) are
 * intentionally filtered out so the map stays focused on the practice's
 * actual catchment.
 */
import React, { useState, useMemo } from 'react';
import { MapPin, Clock, Calendar, AlertTriangle, BarChart3, Activity, X } from 'lucide-react';
import { MapContainer, TileLayer, CircleMarker, Tooltip as LeafletTooltip, Popup, ZoomControl } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import Card from '../ui/Card';

// =====================================================================
// NG outward-code centroids (approximate, ~1km accuracy - sufficient for
// a bubble visualisation). Covers all NG postcodes from NG1 through NG34
// excluding non-existent codes (NG26-NG30 are not allocated).
// Source: aggregated public postcode-area data.
// =====================================================================
const NG_CENTROIDS = {
  NG1:  [52.9536, -1.1505],  // Nottingham city centre
  NG2:  [52.9293, -1.1304],  // West Bridgford / The Meadows
  NG3:  [52.9710, -1.1184],  // Mapperley / Sneinton
  NG4:  [52.9844, -1.0830],  // Carlton / Gedling
  NG5:  [52.9970, -1.1554],  // Sherwood / Arnold
  NG6:  [53.0011, -1.1832],  // Bulwell / Bestwood
  NG7:  [52.9612, -1.1786],  // Radford / Hyson Green
  NG8:  [52.9749, -1.2193],  // Bilborough / Aspley
  NG9:  [52.9268, -1.2113],  // Beeston / Stapleford
  NG10: [52.9073, -1.2603],  // Long Eaton / Sandiacre
  NG11: [52.8921, -1.1803],  // Clifton / Ruddington
  NG12: [52.8898, -1.0800],  // Cotgrave / Keyworth / Radcliffe
  NG13: [52.9669, -0.9459],  // Bingham
  NG14: [53.0082, -1.0402],  // Burton Joyce / Lowdham
  NG15: [53.0628, -1.2337],  // Hucknall
  NG16: [53.0241, -1.2878],  // Eastwood / Kimberley
  NG17: [53.1163, -1.2703],  // Kirkby in Ashfield
  NG18: [53.1392, -1.1929],  // Mansfield
  NG19: [53.1681, -1.1898],  // Mansfield Woodhouse
  NG20: [53.2178, -1.2049],  // Shirebrook / Warsop
  NG21: [53.1417, -1.0897],  // Ollerton / Edwinstowe
  NG22: [53.2071, -0.9985],  // Tuxford / Boughton
  NG23: [53.1437, -0.8316],  // Newark rural
  NG24: [53.0769, -0.8123],  // Newark on Trent
  NG25: [53.0751, -0.9450],  // Southwell
  NG31: [52.9165, -0.6381],  // Grantham
  NG32: [52.9270, -0.6398],  // Grantham rural
  NG33: [52.8712, -0.5950],  // Colsterworth
  NG34: [53.0000, -0.4130],  // Sleaford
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
    format: (v) => v === null || v === undefined ? '-' : v.toLocaleString(),
    gradient: ['#ede9fe', '#c4b5fd', '#8b5cf6', '#6d28d9', '#4c1d95'],
    description: 'Number of triage requests from each NG postcode area',
  },
  {
    id: 'time',
    label: 'Median time to outcome',
    icon: Clock,
    accent: '#0ea5e9',
    getValue: (d) => d.medianTimeToOutcome,
    format: (v) => v === null || v === undefined ? '-' : v < 60 ? `${Math.round(v)} min` : v < 1440 ? `${Math.floor(v / 60)}h ${Math.round(v % 60)}m` : `${Math.floor(v / 1440)}d`,
    gradient: ['#dcfce7', '#86efac', '#fbbf24', '#f97316', '#dc2626'],
    description: 'Minutes between submission and outcome being recorded (darker = slower)',
  },
  {
    id: 'appointment',
    label: 'Appointment conversion',
    icon: Calendar,
    accent: '#22c55e',
    getValue: (d) => d.total > 0 ? (d.appointments / d.total) * 100 : 0,
    format: (v) => v === null || v === undefined ? '-' : `${v.toFixed(1)}%`,
    gradient: ['#dcfce7', '#86efac', '#22c55e', '#16a34a', '#15803d'],
    description: 'Share of requests resulting in an appointment',
  },
  {
    id: 'timedout',
    label: 'Timed-out rate',
    icon: AlertTriangle,
    accent: '#ef4444',
    getValue: (d) => d.total > 0 ? (d.timedOut / d.total) * 100 : 0,
    format: (v) => v === null || v === undefined ? '-' : `${v.toFixed(1)}%`,
    gradient: ['#dcfce7', '#fde68a', '#fb923c', '#ef4444', '#991b1b'],
    description: 'Share of requests that timed out without a response',
  },
  {
    id: 'highpriority',
    label: 'High priority share',
    icon: Activity,
    accent: '#f97316',
    getValue: (d) => d.total > 0 ? (d.highPriority / d.total) * 100 : 0,
    format: (v) => v === null || v === undefined ? '-' : `${v.toFixed(1)}%`,
    gradient: ['#e0f2fe', '#bae6fd', '#fbbf24', '#f97316', '#c2410c'],
    description: 'Share of High and Very High priority requests',
  },
];

// Interpolate between gradient stops (returns CSS rgb string)
const interpolateColor = (t, gradient) => {
  if (t <= 0 || isNaN(t)) return gradient[0];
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
  const [selectedKey, setSelectedKey] = useState(null);

  const metric = METRICS.find(m => m.id === metricId);

  // Filter to NG-only postcodes that we have coordinates for
  const ngPostcodes = useMemo(() => {
    if (!byPostcodeArea) return [];
    return Object.entries(byPostcodeArea)
      .filter(([code]) => NG_CENTROIDS[code])
      .map(([code, data]) => ({
        key: code,
        coords: NG_CENTROIDS[code],
        data,
      }))
      .sort((a, b) => b.data.total - a.data.total);
  }, [byPostcodeArea]);

  // Excluded outliers (non-NG postcodes, e.g. visitors from other regions)
  const nonNgCount = useMemo(() => {
    if (!byPostcodeArea) return 0;
    return Object.entries(byPostcodeArea)
      .filter(([code]) => !NG_CENTROIDS[code])
      .reduce((sum, [, d]) => sum + d.total, 0);
  }, [byPostcodeArea]);

  // Compute value range for the current metric across NG bubbles
  const valueRange = useMemo(() => {
    if (ngPostcodes.length === 0) return { min: 0, max: 1 };
    const vals = ngPostcodes.map(p => metric.getValue(p.data)).filter(v => v !== null && !isNaN(v));
    if (vals.length === 0) return { min: 0, max: 1 };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    return { min, max: max === min ? min + 1 : max };
  }, [ngPostcodes, metric]);

  // Bubble size scaling (volume only - sqrt for area-proportional perception)
  const sizeRange = useMemo(() => {
    if (ngPostcodes.length === 0) return { min: 0, max: 1 };
    const vols = ngPostcodes.map(p => p.data.total);
    return { min: Math.min(...vols), max: Math.max(...vols) };
  }, [ngPostcodes]);

  const radiusFor = (volume) => {
    if (sizeRange.max === sizeRange.min) return 22;
    const t = Math.sqrt(volume / sizeRange.max);
    return 10 + t * 45; // 10px to 55px
  };

  const selected = selectedKey ? ngPostcodes.find(p => p.key === selectedKey) : null;

  // Determine sensible map centre/zoom from the data
  const mapCenter = useMemo(() => {
    if (ngPostcodes.length === 0) return [53.0, -1.0];
    // Weighted centroid using volume
    let latSum = 0, lngSum = 0, weightSum = 0;
    for (const p of ngPostcodes) {
      const w = Math.sqrt(p.data.total);
      latSum += p.coords[0] * w;
      lngSum += p.coords[1] * w;
      weightSum += w;
    }
    return [latSum / weightSum, lngSum / weightSum];
  }, [ngPostcodes]);

  if (ngPostcodes.length === 0) {
    return (
      <Card>
        <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
          <MapPin size={18} className="text-cyan-600" />
          NG postcode demand map
        </h3>
        <p className="text-sm text-slate-500">No NG postcode data available in this export.</p>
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
            NG postcode demand map
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Bubble position = postcode area centroid. Bubble size = request volume. Bubble colour = the selected metric. Click any bubble for detailed breakdown.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
            <span className="text-slate-500">NG areas:</span>{' '}
            <span className="font-semibold text-slate-700">{ngPostcodes.length}</span>
          </div>
          <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
            <span className="text-slate-500">Total NG demand:</span>{' '}
            <span className="font-semibold text-slate-700">{ngPostcodes.reduce((s, p) => s + p.data.total, 0).toLocaleString()}</span>
          </div>
          {nonNgCount > 0 && (
            <div className="px-3 py-1.5 bg-amber-50 rounded-lg border border-amber-200">
              <span className="text-amber-600">Excluded (non-NG):</span>{' '}
              <span className="font-semibold text-amber-700">{nonNgCount.toLocaleString()}</span>
            </div>
          )}
        </div>
      </div>

      {/* Metric switcher */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-xl mb-3">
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

      {/* Map + sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4">
        {/* Leaflet map */}
        <div className="relative rounded-xl overflow-hidden border border-slate-200" style={{ height: 560 }}>
          <MapContainer
            center={mapCenter}
            zoom={10}
            scrollWheelZoom={false}
            zoomControl={false}
            style={{ height: '100%', width: '100%', background: '#f1f5f9' }}
            attributionControl={true}
          >
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
              subdomains="abcd"
              maxZoom={18}
            />
            <ZoomControl position="topright" />

            {ngPostcodes.map(p => {
              const v = metric.getValue(p.data);
              const t = v === null || isNaN(v) ? 0 : (v - valueRange.min) / (valueRange.max - valueRange.min);
              const color = interpolateColor(t, metric.gradient);
              const radius = radiusFor(p.data.total);
              const isSelected = selectedKey === p.key;

              return (
                <CircleMarker
                  key={p.key}
                  center={p.coords}
                  radius={radius}
                  pathOptions={{
                    fillColor: color,
                    fillOpacity: 0.78,
                    color: isSelected ? metric.accent : '#ffffff',
                    weight: isSelected ? 3 : 2,
                    opacity: 1,
                  }}
                  eventHandlers={{
                    click: () => setSelectedKey(selectedKey === p.key ? null : p.key),
                  }}
                >
                  <LeafletTooltip
                    direction="top"
                    offset={[0, -radius - 2]}
                    opacity={1}
                    className="systmconnect-postcode-tooltip"
                  >
                    <div style={{ fontFamily: 'inherit' }}>
                      <div style={{ fontWeight: 700, fontSize: 14, fontFamily: 'ui-monospace, SF Mono, Consolas, monospace' }}>{p.key}</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        {p.data.total.toLocaleString()} requests
                      </div>
                      <div style={{ fontSize: 12, marginTop: 4, color: metric.accent, fontWeight: 600 }}>
                        {metric.label}: {metric.format(v)}
                      </div>
                    </div>
                  </LeafletTooltip>
                </CircleMarker>
              );
            })}
          </MapContainer>

          {/* Floating gradient legend */}
          <div className="absolute bottom-4 left-4 bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-slate-200 px-3 py-2 z-[400]">
            <div className="text-[10px] text-slate-600 font-medium uppercase tracking-wide mb-1">{metric.label}</div>
            <div className="flex items-center gap-2">
              <div className="w-32 h-2.5 rounded-full" style={{ background: `linear-gradient(to right, ${metric.gradient.join(', ')})` }} />
            </div>
            <div className="flex justify-between mt-1 px-0.5">
              <span className="text-[10px] text-slate-500 font-mono">{metric.format(valueRange.min)}</span>
              <span className="text-[10px] text-slate-500 font-mono">{metric.format(valueRange.max)}</span>
            </div>
          </div>

          {/* Volume legend - bubble sizing */}
          <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-slate-200 px-3 py-2 z-[400]">
            <div className="text-[10px] text-slate-600 font-medium uppercase tracking-wide mb-2">Bubble size = volume</div>
            <div className="flex items-end gap-3">
              {[Math.max(1, Math.round(sizeRange.max * 0.1)), Math.round(sizeRange.max * 0.4), sizeRange.max].map((vol, i) => {
                const r = radiusFor(vol);
                return (
                  <div key={i} className="flex flex-col items-center gap-1">
                    <div
                      style={{
                        width: r * 2,
                        height: r * 2,
                        maxWidth: 40,
                        maxHeight: 40,
                        borderRadius: '50%',
                        background: 'rgba(139, 92, 246, 0.3)',
                        border: '1.5px solid rgba(139, 92, 246, 0.6)',
                      }}
                    />
                    <span className="text-[9px] text-slate-500 font-mono">{vol.toLocaleString()}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Ranking sidebar */}
        <div className="flex flex-col gap-2 max-h-[560px]">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500 px-1">
            Ranked by {metric.label.toLowerCase()}
          </div>
          <div className="flex-1 overflow-y-auto pr-1 space-y-1">
            {[...ngPostcodes]
              .map(p => ({ ...p, metricValue: metric.getValue(p.data) }))
              .sort((a, b) => (b.metricValue ?? -Infinity) - (a.metricValue ?? -Infinity))
              .map((p, i) => {
                const isActive = p.key === selectedKey;
                const t = (p.metricValue - valueRange.min) / (valueRange.max - valueRange.min);
                const color = interpolateColor(isNaN(t) ? 0 : t, metric.gradient);
                return (
                  <button
                    key={p.key}
                    onClick={() => setSelectedKey(selectedKey === p.key ? null : p.key)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors text-sm text-left ${
                      isActive ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-[10px] text-slate-400 w-5 text-right font-mono">{i + 1}</span>
                    <div className="w-3 h-3 rounded-full flex-shrink-0 border border-white shadow-sm" style={{ backgroundColor: color }} />
                    <span className="font-mono font-medium text-slate-700 flex-1">{p.key}</span>
                    <span className="text-xs text-slate-600 font-medium">{metric.format(p.metricValue)}</span>
                  </button>
                );
              })}
          </div>
        </div>
      </div>

      {/* Drilldown panel */}
      {selected && (
        <div className="mt-4 rounded-xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center justify-between px-4 py-3" style={{ backgroundImage: `linear-gradient(to right, ${metric.accent}15, ${metric.accent}05)` }}>
            <div className="flex items-center gap-3">
              <div className="font-mono font-bold text-xl text-slate-800">{selected.key}</div>
              <div className="text-sm text-slate-500">
                {selected.data.total.toLocaleString()} requests &middot; top reason: <span className="font-medium text-slate-700">{selected.data.topCategoryName || 'mixed'}</span>
              </div>
            </div>
            <button onClick={() => setSelectedKey(null)} className="p-1.5 hover:bg-white rounded-md transition-colors">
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
    </Card>
  );
};

export default PostcodeHeatmap;
