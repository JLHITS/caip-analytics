/**
 * Postcode demand heatmap - geographic, sector-level, any UK area.
 *
 * Renders an interactive Leaflet map with one bubble per postcode SECTOR
 * (e.g. "NG2 7", "DE21 7"). Bubble size = request volume, colour = the
 * selected metric. Works for any UK practice - centroids are embedded
 * for every UK postcode area plus hand-curated detail for several
 * specific sectors.
 *
 * Area toggle chips at the top let users include/exclude entire postcode
 * areas (NG, DE, LE etc.). By default only the practice's primary area(s)
 * are shown - an area is considered primary if it contains >= 5% of total
 * demand. Patients who occasionally contact from elsewhere don't clutter
 * the catchment view.
 */
import React, { useState, useMemo } from 'react';
import { MapPin, Clock, Calendar, AlertTriangle, BarChart3, Activity, X, Check, Filter } from 'lucide-react';
import { MapContainer, TileLayer, CircleMarker, Tooltip as LeafletTooltip, ZoomControl, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import Card from '../ui/Card';
import { getSectorCentroid } from '../../utils/postcodeCoordinates';

// Threshold above which an area is auto-included on first load
const PRIMARY_AREA_THRESHOLD_PCT = 5;

// =====================================================================
// Metric configuration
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
    description: 'Number of triage requests from each postcode sector',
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
  return `rgb(${Math.round(c1.r + (c2.r - c1.r) * localT)}, ${Math.round(c1.g + (c2.g - c1.g) * localT)}, ${Math.round(c1.b + (c2.b - c1.b) * localT)})`;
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

/**
 * Imperatively fits the map to the bounding box of the visible bubbles.
 * Lets the map auto-zoom when the user toggles areas on/off.
 */
const FitBoundsOnChange = ({ points }) => {
  const map = useMap();
  React.useEffect(() => {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 12, { animate: true });
      return;
    }
    const lats = points.map(p => p[0]);
    const lngs = points.map(p => p[1]);
    const bounds = [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ];
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12, animate: true });
  }, [points, map]);
  return null;
};

// =====================================================================
// Main component
// =====================================================================
const PostcodeHeatmap = ({ bySector, byPostcodeArea, totalRequests }) => {
  const [metricId, setMetricId] = useState('volume');
  const [selectedKey, setSelectedKey] = useState(null);

  // Plotted sectors with geographic positioning
  const allPlottedSectors = useMemo(() => {
    if (!bySector) return [];
    return Object.entries(bySector)
      .map(([sector, data]) => {
        const coords = getSectorCentroid(sector);
        return coords ? { key: sector, coords, data, areaPrefix: data.areaPrefix } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.data.total - a.data.total);
  }, [bySector]);

  // Number of sectors that couldn't be geocoded (extremely rare with the area lookup)
  const unmappedCount = useMemo(() => {
    if (!bySector) return 0;
    let count = 0;
    Object.entries(bySector).forEach(([sector, data]) => {
      if (!getSectorCentroid(sector)) count += data.total;
    });
    return count;
  }, [bySector]);

  // All areas present in the data, sorted by volume (largest first)
  const allAreas = useMemo(() => {
    if (!byPostcodeArea) return [];
    return Object.entries(byPostcodeArea)
      .map(([area, d]) => ({ area, ...d }))
      .sort((a, b) => b.total - a.total);
  }, [byPostcodeArea]);

  // Default-enabled areas: anything >= threshold of total demand
  const defaultEnabledAreas = useMemo(() => {
    if (allAreas.length === 0) return new Set();
    const set = new Set();
    allAreas.forEach(a => {
      if (totalRequests > 0 && (a.total / totalRequests) * 100 >= PRIMARY_AREA_THRESHOLD_PCT) {
        set.add(a.area);
      }
    });
    // Always include at least the top area, even if it's below threshold
    if (set.size === 0 && allAreas.length > 0) set.add(allAreas[0].area);
    return set;
  }, [allAreas, totalRequests]);

  const [enabledAreas, setEnabledAreas] = useState(defaultEnabledAreas);

  // Re-sync when data changes (e.g. after filters)
  React.useEffect(() => {
    setEnabledAreas(defaultEnabledAreas);
  }, [defaultEnabledAreas]);

  const visibleSectors = useMemo(() => {
    return allPlottedSectors.filter(s => enabledAreas.has(s.areaPrefix));
  }, [allPlottedSectors, enabledAreas]);

  const metric = METRICS.find(m => m.id === metricId);

  const valueRange = useMemo(() => {
    if (visibleSectors.length === 0) return { min: 0, max: 1 };
    const vals = visibleSectors.map(p => metric.getValue(p.data)).filter(v => v !== null && !isNaN(v));
    if (vals.length === 0) return { min: 0, max: 1 };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    return { min, max: max === min ? min + 1 : max };
  }, [visibleSectors, metric]);

  const sizeRange = useMemo(() => {
    if (visibleSectors.length === 0) return { min: 0, max: 1 };
    const vols = visibleSectors.map(p => p.data.total);
    return { min: Math.min(...vols), max: Math.max(...vols) };
  }, [visibleSectors]);

  const radiusFor = (volume) => {
    if (sizeRange.max === sizeRange.min) return 18;
    const t = Math.sqrt(volume / sizeRange.max);
    return 6 + t * 40; // 6px to 46px
  };

  const selected = selectedKey ? visibleSectors.find(p => p.key === selectedKey) : null;

  const toggleArea = (area) => {
    setEnabledAreas(prev => {
      const next = new Set(prev);
      if (next.has(area)) next.delete(area);
      else next.add(area);
      return next;
    });
  };

  const points = visibleSectors.map(p => p.coords);

  if (allPlottedSectors.length === 0) {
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

  const excludedSectorCount = allPlottedSectors.length - visibleSectors.length;
  const excludedRequests = allPlottedSectors
    .filter(s => !enabledAreas.has(s.areaPrefix))
    .reduce((sum, s) => sum + s.data.total, 0);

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
            One bubble per postcode sector (e.g. NG2 7). Bubble size = volume, colour = the selected metric. Click any bubble for a breakdown.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
            <span className="text-slate-500">Sectors shown:</span>{' '}
            <span className="font-semibold text-slate-700">{visibleSectors.length}</span>
            {excludedSectorCount > 0 && (
              <span className="text-slate-400"> / {allPlottedSectors.length}</span>
            )}
          </div>
          <div className="px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
            <span className="text-slate-500">Plotted demand:</span>{' '}
            <span className="font-semibold text-slate-700">{visibleSectors.reduce((s, p) => s + p.data.total, 0).toLocaleString()}</span>
            {excludedRequests > 0 && (
              <span className="text-slate-400"> ({totalRequests > 0 ? ((visibleSectors.reduce((s, p) => s + p.data.total, 0) / totalRequests) * 100).toFixed(0) : 0}% of total)</span>
            )}
          </div>
          {unmappedCount > 0 && (
            <div className="px-3 py-1.5 bg-amber-50 rounded-lg border border-amber-200">
              <span className="text-amber-600">Ungeocoded:</span>{' '}
              <span className="font-semibold text-amber-700">{unmappedCount.toLocaleString()}</span>
            </div>
          )}
        </div>
      </div>

      {/* Area filter chips */}
      <div className="mb-4 p-3 bg-slate-50 rounded-xl border border-slate-200">
        <div className="flex items-center gap-2 mb-2">
          <Filter size={14} className="text-slate-500" />
          <span className="text-xs font-medium text-slate-600 uppercase tracking-wide">Postcode areas in this dataset</span>
          <span className="text-[10px] text-slate-400 ml-auto">Click to include / exclude</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {allAreas.map(({ area, total, sectorCount }) => {
            const enabled = enabledAreas.has(area);
            const pct = totalRequests > 0 ? (total / totalRequests) * 100 : 0;
            return (
              <button
                key={area}
                onClick={() => toggleArea(area)}
                className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  enabled
                    ? 'bg-purple-600 text-white shadow-sm hover:bg-purple-700'
                    : 'bg-white text-slate-500 border border-slate-200 hover:border-slate-300 hover:text-slate-700'
                }`}
                title={`${total.toLocaleString()} requests across ${sectorCount} sectors`}
              >
                <span className={`flex items-center justify-center w-3.5 h-3.5 rounded-sm ${enabled ? 'bg-white/20' : 'border border-slate-300'}`}>
                  {enabled && <Check size={10} strokeWidth={3} />}
                </span>
                <span className="font-mono font-bold">{area}</span>
                <span className={enabled ? 'text-white/85' : 'text-slate-400'}>
                  {total.toLocaleString()}
                </span>
                <span className={`text-[10px] ${enabled ? 'text-white/70' : 'text-slate-400'}`}>
                  {pct >= 1 ? `${pct.toFixed(0)}%` : '<1%'}
                </span>
              </button>
            );
          })}
        </div>
        {allAreas.length > 1 && (
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => setEnabledAreas(new Set(allAreas.map(a => a.area)))}
              className="text-[11px] text-slate-500 hover:text-slate-700 underline-offset-2 hover:underline"
            >
              Show all
            </button>
            <button
              onClick={() => setEnabledAreas(defaultEnabledAreas)}
              className="text-[11px] text-slate-500 hover:text-slate-700 underline-offset-2 hover:underline"
            >
              Reset to primary area{defaultEnabledAreas.size > 1 ? 's' : ''}
            </button>
          </div>
        )}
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
        <div className="relative rounded-xl overflow-hidden border border-slate-200" style={{ height: 560 }}>
          {visibleSectors.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-50">
              <div className="text-center max-w-md">
                <AlertTriangle size={32} className="text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-600">No areas selected</p>
                <p className="text-xs text-slate-500 mt-1">Toggle a postcode area above to see it on the map.</p>
              </div>
            </div>
          ) : (
            <MapContainer
              center={[53.0, -1.5]}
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
              <FitBoundsOnChange points={points} />

              {visibleSectors.map(p => {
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
          )}

          {/* Floating gradient legend */}
          {visibleSectors.length > 0 && (
            <div className="absolute bottom-4 left-4 bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-slate-200 px-3 py-2 z-[400]">
              <div className="text-[10px] text-slate-600 font-medium uppercase tracking-wide mb-1">{metric.label}</div>
              <div className="w-32 h-2.5 rounded-full" style={{ background: `linear-gradient(to right, ${metric.gradient.join(', ')})` }} />
              <div className="flex justify-between mt-1 px-0.5">
                <span className="text-[10px] text-slate-500 font-mono">{metric.format(valueRange.min)}</span>
                <span className="text-[10px] text-slate-500 font-mono">{metric.format(valueRange.max)}</span>
              </div>
            </div>
          )}

          {/* Volume legend */}
          {visibleSectors.length > 0 && sizeRange.max > sizeRange.min && (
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
                          maxWidth: 36,
                          maxHeight: 36,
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
          )}
        </div>

        {/* Ranking sidebar */}
        <div className="flex flex-col gap-2 max-h-[560px]">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500 px-1">
            Ranked by {metric.label.toLowerCase()}
          </div>
          <div className="flex-1 overflow-y-auto pr-1 space-y-1">
            {[...visibleSectors]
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
            {visibleSectors.length === 0 && (
              <p className="text-xs text-slate-400 italic px-2 py-3">Enable a postcode area above to see sectors here.</p>
            )}
          </div>
        </div>
      </div>

      {/* Drilldown panel */}
      {selected && (
        <div className="mt-4 rounded-xl border border-slate-200 overflow-hidden">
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
