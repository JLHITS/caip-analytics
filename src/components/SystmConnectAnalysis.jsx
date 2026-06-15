/**
 * SystmConnect Analysis Dashboard
 * Comprehensive analytics for TPP SystmOne SystmConnect extracts
 */
import React, { useState, useMemo, useCallback, useRef } from 'react';
import {
  Calendar, Clock, TrendingUp, BarChart3, PieChart, AlertTriangle, Info,
  Users, Activity, Target, FileText, Download, ChevronDown, ChevronUp,
  Filter, Settings, CheckCircle, XCircle, ArrowUp, ArrowDown, Percent,
  UserCheck, Briefcase, Phone, Stethoscope, ClipboardList, AlertCircle, Share2, Mail
} from 'lucide-react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import Card from './ui/Card';
import { DEFAULT_OUTCOME_GROUPS, AGE_BANDS, PRIORITY_ORDER, PRIORITY_COLORS, analyzeSystmConnectData } from '../utils/systmConnectParser';
import { trackEvent, trackTabView, trackExport } from '../firebase/config';
import PostcodeHeatmap from './systmconnect/PostcodeHeatmap';

// Days order for consistent display
const DAYS_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Consolidated tab configuration. Previously 14 tabs - now grouped into 10 logical
// sections. `requiresPriority`, `requiresPatientId`, `requiresStaff` are honoured
// when computing tab availability so that tabs that depend on the new reporting
// format are auto-hidden when their data isn't present.
const TABS = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={16} /> },
  { id: 'demand', label: 'Demand & Priority', icon: <Stethoscope size={16} /> },
  { id: 'outcomes', label: 'Outcomes & Quality', icon: <Target size={16} /> },
  { id: 'timeliness', label: 'Timeliness & SLA', icon: <Clock size={16} /> },
  { id: 'trends', label: 'Trends & Operations', icon: <TrendingUp size={16} />, minDays: 14 },
  { id: 'equity', label: 'Patients & Equity', icon: <Users size={16} /> },
  { id: 'staff', label: 'Staff & Channel', icon: <UserCheck size={16} /> },
  { id: 'capacity', label: 'Capacity & Forecasting', icon: <Target size={16} />, minDays: 14 },
  { id: 'data-quality', label: 'Data Quality', icon: <AlertTriangle size={16} /> },
  { id: 'exports', label: 'Exports', icon: <Download size={16} /> },
];

// Chart colors
const CHART_COLORS = [
  '#8b5cf6', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444',
  '#06b6d4', '#ec4899', '#64748b', '#84cc16', '#f97316'
];

// Format number with locale
const formatNumber = (n, decimals = 0) => {
  if (n === null || n === undefined) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};

// Format percentage
const formatPercent = (n, decimals = 1) => {
  if (n === null || n === undefined) return '-';
  return `${n.toFixed(decimals)}%`;
};

// Format duration in minutes to readable string
const formatDuration = (minutes) => {
  if (minutes === null || minutes === undefined) return '-';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours < 24) return `${hours}h ${mins}m`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return `${days}d ${remainingHours}h`;
};

// KPI Card component
const KPICard = ({ label, value, subValue, icon: Icon, color = 'purple', trend, trendLabel }) => (
  <div className={`p-4 bg-${color}-50 rounded-xl border border-${color}-100`}>
    <div className="flex items-start justify-between">
      <div>
        <p className={`text-xs text-${color}-600 font-medium uppercase tracking-wide`}>{label}</p>
        <p className={`text-2xl font-bold text-${color}-800 mt-1`}>{value}</p>
        {subValue && <p className={`text-xs text-${color}-500 mt-0.5`}>{subValue}</p>}
      </div>
      {Icon && (
        <div className={`p-2 bg-${color}-100 rounded-lg`}>
          <Icon size={20} className={`text-${color}-600`} />
        </div>
      )}
    </div>
    {trend !== undefined && (
      <div className={`mt-2 flex items-center gap-1 text-xs ${trend >= 0 ? 'text-green-600' : 'text-red-600'}`}>
        {trend >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
        <span>{Math.abs(trend).toFixed(1)}% {trendLabel || ''}</span>
      </div>
    )}
  </div>
);

// Disabled Tab Placeholder
const DisabledTabContent = ({ reason }) => (
  <Card className="bg-slate-50 border-2 border-dashed border-slate-300">
    <div className="flex flex-col items-center justify-center py-16 gap-4">
      <AlertCircle size={48} className="text-slate-300" />
      <div className="text-center">
        <h3 className="font-semibold text-slate-600 mb-2">Insufficient Data</h3>
        <p className="text-sm text-slate-500">{reason}</p>
      </div>
    </div>
  </Card>
);

// Expandable instructions component
const Instructions = () => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mb-4 bg-purple-50 border border-purple-200 rounded-lg overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-2 flex items-center justify-between text-purple-700 hover:bg-purple-100 transition-colors"
      >
        <span className="flex items-center gap-2 text-sm font-medium">
          <Info size={16} />
          How to use this dashboard
        </span>
        {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {expanded && (
        <div className="px-4 pb-4 text-sm text-purple-700 space-y-2">
          <p><strong>Filters:</strong> Use the filter panel to narrow down data by date range, request type, access method, and more. All charts update automatically.</p>
          <p><strong>List Size:</strong> Enter your practice list size to calculate per-1000 patient rates for benchmarking.</p>
          <p><strong>Outcome Mapping:</strong> Outcomes are automatically grouped using keyword matching. Visit the Exports tab to download or customise the mapping.</p>
          <p><strong>Tabs:</strong> Navigate between tabs to explore different aspects of your triage data - demand patterns, outcomes, timeliness, demographics, and data quality.</p>
          <p><strong>Privacy:</strong> Patient names and IDs are never displayed. All data is aggregated for analysis.</p>
        </div>
      )}
    </div>
  );
};

// Filter Panel component
const FilterPanel = ({ data, filters, setFilters, listSize, setListSize }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <Card className="mb-4">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between text-slate-700"
      >
        <span className="flex items-center gap-2 font-medium">
          <Filter size={18} />
          Filters & Settings
          {Object.values(filters).some(v => v && v !== 'All') && (
            <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">Active</span>
          )}
        </span>
        {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {expanded && (
        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {/* Date Range */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">From Date</label>
            <input
              type="date"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilters(f => ({ ...f, dateFrom: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="text-xs text-slate-500 block mb-1">To Date</label>
            <input
              type="date"
              value={filters.dateTo || ''}
              onChange={(e) => setFilters(f => ({ ...f, dateTo: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {/* Type */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Type</label>
            <select
              value={filters.type || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, type: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              <option value="Clinical">Clinical</option>
              <option value="Admin">Admin</option>
            </select>
          </div>

          {/* Access Method */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Access Method</label>
            <select
              value={filters.accessMethod || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, accessMethod: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              {data.uniqueAccessMethods.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {/* Submission Source */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Source</label>
            <select
              value={filters.submissionSource || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, submissionSource: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              {data.uniqueSubmissionSources.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Outcome Group */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Outcome Group</label>
            <select
              value={filters.outcomeGroup || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, outcomeGroup: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              {data.uniqueOutcomeGroups.map(g => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          {/* Sex */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Sex</label>
            <select
              value={filters.sex || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, sex: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
          </div>

          {/* Age Band */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Age Band</label>
            <select
              value={filters.ageBand || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, ageBand: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              {AGE_BANDS.map(b => (
                <option key={b.label} value={b.label}>{b.label}</option>
              ))}
            </select>
          </div>

          {/* Weekday/Weekend */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">Day Type</label>
            <select
              value={filters.dayType || 'All'}
              onChange={(e) => setFilters(f => ({ ...f, dayType: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            >
              <option value="All">All</option>
              <option value="Weekday">Weekdays only</option>
              <option value="Weekend">Weekends only</option>
            </select>
          </div>

          {/* List Size */}
          <div>
            <label className="text-xs text-slate-500 block mb-1">List Size</label>
            <input
              type="number"
              value={listSize || ''}
              onChange={(e) => setListSize(e.target.value ? parseInt(e.target.value) : null)}
              placeholder="e.g. 10000"
              className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {/* Priority (new reporting format only) */}
          {data.uniquePriorities && data.uniquePriorities.length > 0 && (
            <div>
              <label className="text-xs text-slate-500 block mb-1">Priority</label>
              <select
                value={filters.priority || 'All'}
                onChange={(e) => setFilters(f => ({ ...f, priority: e.target.value }))}
                className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
              >
                <option value="All">All</option>
                {data.uniquePriorities.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          )}

          {/* Submitted by (new format) */}
          {data.uniqueSubmittedBy && data.uniqueSubmittedBy.length > 0 && (
            <div>
              <label className="text-xs text-slate-500 block mb-1">Submitted by</label>
              <select
                value={filters.submittedBy || 'All'}
                onChange={(e) => setFilters(f => ({ ...f, submittedBy: e.target.value }))}
                className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
              >
                <option value="All">All</option>
                {data.uniqueSubmittedBy.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}

          {/* Category (new format) */}
          {data.uniqueCategories && data.uniqueCategories.length > 0 && (
            <div className="col-span-2 md:col-span-2">
              <label className="text-xs text-slate-500 block mb-1">Category</label>
              <select
                value={filters.category || 'All'}
                onChange={(e) => setFilters(f => ({ ...f, category: e.target.value }))}
                className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
              >
                <option value="All">All</option>
                {[...data.uniqueCategories].sort().map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          )}

          {/* Outcome recorded by (new format) */}
          {data.uniqueOutcomeRecorders && data.uniqueOutcomeRecorders.length > 0 && (
            <div className="col-span-2 md:col-span-2">
              <label className="text-xs text-slate-500 block mb-1">Outcome recorded by</label>
              <select
                value={filters.outcomeRecordedBy || 'All'}
                onChange={(e) => setFilters(f => ({ ...f, outcomeRecordedBy: e.target.value }))}
                className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
              >
                <option value="All">All</option>
                {[...data.uniqueOutcomeRecorders].sort().map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}

          {/* Ethnicity group (new format) */}
          {data.uniqueEthnicityGroups && data.uniqueEthnicityGroups.length > 0 && (
            <div>
              <label className="text-xs text-slate-500 block mb-1">Ethnicity</label>
              <select
                value={filters.ethnicityGroup || 'All'}
                onChange={(e) => setFilters(f => ({ ...f, ethnicityGroup: e.target.value }))}
                className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg"
              >
                <option value="All">All</option>
                {data.uniqueEthnicityGroups.map(e => (
                  <option key={e} value={e}>{e}</option>
                ))}
              </select>
            </div>
          )}

          {/* Clear Filters */}
          <div className="flex items-end">
            <button
              onClick={() => setFilters({})}
              className="px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Clear all
            </button>
          </div>
        </div>
      )}
    </Card>
  );
};

// Overview Tab
const OverviewTab = ({ data, filteredData }) => {
  const chartData = useMemo(() => {
    const sortedDates = Object.keys(filteredData.byDate).sort();
    return {
      labels: sortedDates.map(d => {
        const date = new Date(d);
        return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      }),
      datasets: [
        {
          label: 'Total Requests',
          data: sortedDates.map(d => filteredData.byDate[d].total),
          borderColor: '#8b5cf6',
          backgroundColor: 'rgba(139, 92, 246, 0.1)',
          fill: true,
          tension: 0.4,
        },
        {
          label: '7-day Average',
          data: sortedDates.map(d => {
            const rolling = filteredData.rolling7Day.find(r => r.date === d);
            return rolling ? rolling.value : null;
          }),
          borderColor: '#f59e0b',
          backgroundColor: 'transparent',
          borderDash: [5, 5],
          tension: 0.4,
          pointRadius: 0,
        },
      ],
    };
  }, [filteredData]);

  const outcomeDonutData = useMemo(() => {
    const groups = Object.entries(filteredData.outcomeGroupCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    return {
      labels: groups.map(([g]) => g),
      datasets: [{
        data: groups.map(([, count]) => count),
        backgroundColor: groups.map(([g]) => DEFAULT_OUTCOME_GROUPS[g]?.color || '#94a3b8'),
        borderWidth: 0,
      }],
    };
  }, [filteredData]);

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <KPICard
          label="Total Requests"
          value={formatNumber(filteredData.totalRequests)}
          subValue={filteredData.requestsPer1000 ? `${formatNumber(filteredData.requestsPer1000, 1)} per 1000` : null}
          icon={ClipboardList}
          color="purple"
        />
        <KPICard
          label="Clinical"
          value={formatNumber(filteredData.clinicalRequests)}
          subValue={formatPercent(filteredData.totalRequests > 0 ? (filteredData.clinicalRequests / filteredData.totalRequests) * 100 : 0)}
          icon={Stethoscope}
          color="blue"
        />
        <KPICard
          label="Admin"
          value={formatNumber(filteredData.adminRequests)}
          subValue={formatPercent(filteredData.totalRequests > 0 ? (filteredData.adminRequests / filteredData.totalRequests) * 100 : 0)}
          icon={Briefcase}
          color="slate"
        />
        <KPICard
          label="Completion Rate"
          value={formatPercent(filteredData.completionRate)}
          icon={CheckCircle}
          color="green"
        />
        <KPICard
          label="Outcome Rate"
          value={formatPercent(filteredData.outcomeRate)}
          icon={Target}
          color="amber"
        />
        <KPICard
          label="Appt Conversion"
          value={formatPercent(filteredData.appointmentConversionRate)}
          subValue={`${formatNumber(filteredData.appointmentRequests)} appointments`}
          icon={Calendar}
          color="emerald"
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <TrendingUp size={18} className="text-purple-600" />
            Daily Volume Trend
          </h3>
          <div className="h-64">
            <Line
              data={chartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'top', labels: { usePointStyle: true } },
                },
                scales: {
                  y: { beginAtZero: true },
                },
              }}
            />
          </div>
        </Card>

        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <PieChart size={18} className="text-purple-600" />
            Outcome Distribution
          </h3>
          <div className="h-64">
            <Doughnut
              data={outcomeDonutData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'right', labels: { usePointStyle: true, font: { size: 11 } } },
                },
              }}
            />
          </div>
        </Card>
      </div>

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <KPICard
          label="Median Lead Time"
          value={formatDuration(filteredData.medianLeadTime)}
          icon={Clock}
          color="cyan"
        />
        <KPICard
          label="Median Time to Outcome"
          value={formatDuration(filteredData.medianTimeToOutcome)}
          icon={Clock}
          color="indigo"
        />
        <KPICard
          label="Peak Day"
          value={filteredData.peakDay?.day || '-'}
          subValue={filteredData.peakDay ? `${formatNumber(filteredData.peakDay.count)} requests` : null}
          icon={Calendar}
          color="rose"
        />
        <KPICard
          label="Peak Hour"
          value={filteredData.peakHour ? `${filteredData.peakHour.hour}:00` : '-'}
          subValue={filteredData.peakHour ? `${formatNumber(filteredData.peakHour.count)} requests` : null}
          icon={Clock}
          color="orange"
        />
        <KPICard
          label="Weekend Share"
          value={formatPercent(filteredData.weekendShare)}
          icon={Calendar}
          color="teal"
        />
        <KPICard
          label="Avoided Appts"
          value={formatPercent(filteredData.avoidedAppointmentRate)}
          icon={XCircle}
          color="lime"
        />
      </div>

      {/* Day of Week Chart */}
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <BarChart3 size={18} className="text-purple-600" />
          Requests by Day of Week
        </h3>
        <div className="h-48">
          <Bar
            data={{
              labels: DAYS_ORDER,
              datasets: [{
                label: 'Requests',
                data: DAYS_ORDER.map(d => filteredData.byDayOfWeek[d] || 0),
                backgroundColor: DAYS_ORDER.map((d, i) =>
                  d === 'Saturday' || d === 'Sunday' ? '#f59e0b' : '#8b5cf6'
                ),
                borderRadius: 4,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { beginAtZero: true } },
            }}
          />
        </div>
      </Card>
    </div>
  );
};

// Clinical Demand Tab
const ClinicalDemandTab = ({ filteredData }) => {
  const clinicalData = useMemo(() => {
    const types = Object.entries(filteredData.byClinicalProblemType)
      .sort((a, b) => b[1] - a[1]);
    return types;
  }, [filteredData]);

  const totalClinical = clinicalData.reduce((sum, [, count]) => sum + count, 0);

  // Calculate cumulative for Pareto
  let cumulative = 0;
  const paretoData = clinicalData.slice(0, 15).map(([type, count]) => {
    cumulative += count;
    return {
      type,
      count,
      percentage: (count / totalClinical) * 100,
      cumulative: (cumulative / totalClinical) * 100,
    };
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KPICard
          label="Clinical Requests"
          value={formatNumber(filteredData.clinicalRequests)}
          icon={Stethoscope}
          color="blue"
        />
        <KPICard
          label="Problem Types"
          value={formatNumber(clinicalData.length)}
          icon={ClipboardList}
          color="purple"
        />
        <KPICard
          label="Top Problem"
          value={clinicalData[0]?.[0] || '-'}
          subValue={clinicalData[0] ? `${formatNumber(clinicalData[0][1])} (${formatPercent((clinicalData[0][1] / totalClinical) * 100)})` : null}
          icon={TrendingUp}
          color="amber"
        />
        <KPICard
          label="Avg per Day"
          value={formatNumber(filteredData.clinicalRequests / Math.max(1, Object.keys(filteredData.byDate).length), 1)}
          icon={Calendar}
          color="green"
        />
      </div>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Clinical Problem Types (Pareto)</h3>
        <div className="h-80">
          <Bar
            data={{
              labels: paretoData.map(d => d.type.length > 20 ? d.type.substring(0, 20) + '...' : d.type),
              datasets: [
                {
                  type: 'bar',
                  label: 'Count',
                  data: paretoData.map(d => d.count),
                  backgroundColor: '#3b82f6',
                  borderRadius: 4,
                  yAxisID: 'y',
                },
                {
                  type: 'line',
                  label: 'Cumulative %',
                  data: paretoData.map(d => d.cumulative),
                  borderColor: '#ef4444',
                  backgroundColor: 'transparent',
                  yAxisID: 'y1',
                  tension: 0.4,
                  pointRadius: 3,
                },
              ],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { position: 'top', labels: { usePointStyle: true } },
              },
              scales: {
                y: { beginAtZero: true, position: 'left' },
                y1: {
                  beginAtZero: true,
                  max: 100,
                  position: 'right',
                  grid: { drawOnChartArea: false },
                  ticks: { callback: v => `${v}%` },
                },
              },
            }}
          />
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">All Clinical Problem Types</h3>
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">Problem Type</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">Count</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">%</th>
              </tr>
            </thead>
            <tbody>
              {clinicalData.map(([type, count], i) => (
                <tr key={type} className={i % 2 === 0 ? 'bg-slate-50' : ''}>
                  <td className="py-2 px-3 text-slate-700">{type}</td>
                  <td className="py-2 px-3 text-right text-slate-600">{formatNumber(count)}</td>
                  <td className="py-2 px-3 text-right text-slate-600">{formatPercent((count / totalClinical) * 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// Admin Demand Tab
const AdminDemandTab = ({ filteredData }) => {
  const adminData = useMemo(() => {
    const types = Object.entries(filteredData.byAdminActivityType)
      .sort((a, b) => b[1] - a[1]);
    return types;
  }, [filteredData]);

  const totalAdmin = adminData.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KPICard
          label="Admin Requests"
          value={formatNumber(filteredData.adminRequests)}
          icon={Briefcase}
          color="slate"
        />
        <KPICard
          label="Activity Types"
          value={formatNumber(adminData.length)}
          icon={ClipboardList}
          color="purple"
        />
        <KPICard
          label="Top Activity"
          value={adminData[0]?.[0] || '-'}
          subValue={adminData[0] ? `${formatNumber(adminData[0][1])}` : null}
          icon={TrendingUp}
          color="amber"
        />
        <KPICard
          label="% of Total"
          value={formatPercent(filteredData.totalRequests > 0 ? (filteredData.adminRequests / filteredData.totalRequests) * 100 : 0)}
          icon={Percent}
          color="blue"
        />
      </div>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Admin Activity Types</h3>
        <div className="h-64">
          <Bar
            data={{
              labels: adminData.slice(0, 10).map(([t]) => t.length > 25 ? t.substring(0, 25) + '...' : t),
              datasets: [{
                label: 'Count',
                data: adminData.slice(0, 10).map(([, c]) => c),
                backgroundColor: '#64748b',
                borderRadius: 4,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              indexAxis: 'y',
              plugins: { legend: { display: false } },
              scales: { x: { beginAtZero: true } },
            }}
          />
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">All Admin Activity Types</h3>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">Activity Type</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">Count</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">%</th>
              </tr>
            </thead>
            <tbody>
              {adminData.map(([type, count], i) => (
                <tr key={type} className={i % 2 === 0 ? 'bg-slate-50' : ''}>
                  <td className="py-2 px-3 text-slate-700">{type}</td>
                  <td className="py-2 px-3 text-right text-slate-600">{formatNumber(count)}</td>
                  <td className="py-2 px-3 text-right text-slate-600">{formatPercent((count / totalAdmin) * 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// Outcomes Tab
const OutcomesTab = ({ filteredData }) => {
  const outcomeGroupData = useMemo(() => {
    return Object.entries(filteredData.outcomeGroupCounts)
      .sort((a, b) => b[1] - a[1]);
  }, [filteredData]);

  const appointmentSubtypeData = useMemo(() => {
    return Object.entries(filteredData.appointmentSubtypeCounts)
      .sort((a, b) => b[1] - a[1]);
  }, [filteredData]);

  // Funnel data
  const funnelData = [
    { label: 'Submitted', value: filteredData.totalRequests, color: '#8b5cf6' },
    { label: 'Completed', value: filteredData.completedRequests, color: '#3b82f6' },
    { label: 'Outcome Recorded', value: filteredData.outcomeRecordedRequests, color: '#22c55e' },
    { label: 'Appointment', value: filteredData.appointmentRequests, color: '#f59e0b' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <KPICard label="Appt Conversion" value={formatPercent(filteredData.appointmentConversionRate)} icon={Calendar} color="green" />
        <KPICard label="Avoided Appts" value={formatPercent(filteredData.avoidedAppointmentRate)} icon={XCircle} color="lime" />
        <KPICard label="Timed Out" value={formatPercent(filteredData.timedOutRate)} icon={Clock} color="red" />
        <KPICard label="Signposting" value={formatPercent(filteredData.signpostingRate)} icon={ArrowUp} color="amber" />
        <KPICard label="Prescription" value={formatPercent(filteredData.prescriptionRate)} icon={FileText} color="purple" />
        <KPICard label="Advice" value={formatPercent(filteredData.adviceRate)} icon={Info} color="blue" />
      </div>

      {/* Funnel */}
      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Conversion Funnel</h3>
        <div className="flex items-center justify-around py-4">
          {funnelData.map((item, i) => (
            <div key={item.label} className="flex items-center">
              <div className="text-center">
                <div
                  className="w-20 h-20 rounded-full flex items-center justify-center text-white font-bold text-lg mx-auto"
                  style={{ backgroundColor: item.color }}
                >
                  {formatNumber(item.value)}
                </div>
                <p className="text-xs text-slate-600 mt-2 font-medium">{item.label}</p>
                {i > 0 && (
                  <p className="text-xs text-slate-400">
                    {formatPercent((item.value / funnelData[0].value) * 100)}
                  </p>
                )}
              </div>
              {i < funnelData.length - 1 && (
                <div className="mx-4 text-slate-300">→</div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h3 className="font-bold text-slate-700 mb-4">Outcome Groups</h3>
          <div className="space-y-2">
            {outcomeGroupData.map(([group, count]) => {
              const pct = (count / filteredData.totalRequests) * 100;
              const color = DEFAULT_OUTCOME_GROUPS[group]?.color || '#94a3b8';
              return (
                <div key={group} className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                  <span className="text-sm text-slate-700 flex-1 truncate">{group}</span>
                  <span className="text-sm text-slate-500 w-16 text-right">{formatNumber(count)}</span>
                  <span className="text-sm text-slate-400 w-14 text-right">{formatPercent(pct)}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card>
          <h3 className="font-bold text-slate-700 mb-4">Appointment Subtypes</h3>
          {appointmentSubtypeData.length > 0 ? (
            <div className="h-64">
              <Doughnut
                data={{
                  labels: appointmentSubtypeData.map(([t]) => t),
                  datasets: [{
                    data: appointmentSubtypeData.map(([, c]) => c),
                    backgroundColor: CHART_COLORS,
                    borderWidth: 0,
                  }],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { position: 'right', labels: { usePointStyle: true, font: { size: 10 } } },
                  },
                }}
              />
            </div>
          ) : (
            <p className="text-sm text-slate-500 text-center py-8">No appointment data available</p>
          )}
        </Card>
      </div>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Top 10 Raw Outcomes</h3>
        <div className="space-y-2">
          {filteredData.topOutcomes.map(([outcome, count], i) => (
            <div key={outcome} className="flex items-center gap-3">
              <span className="text-xs text-slate-400 w-6">{i + 1}.</span>
              <span className="text-sm text-slate-700 flex-1 truncate">{outcome}</span>
              <span className="text-sm text-slate-500">{formatNumber(count)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

// Timeliness Tab
const TimelinessTab = ({ filteredData }) => {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KPICard
          label="Median Lead Time"
          value={formatDuration(filteredData.medianLeadTime)}
          subValue="Submission start → complete"
          icon={Clock}
          color="cyan"
        />
        <KPICard
          label="Median Time to Outcome"
          value={formatDuration(filteredData.medianTimeToOutcome)}
          subValue="Complete → outcome recorded"
          icon={Clock}
          color="indigo"
        />
        <KPICard
          label="Within 2 Hours"
          value={formatPercent(filteredData.slaMetrics?.within2h)}
          icon={Target}
          color="green"
        />
        <KPICard
          label="Within 24 Hours"
          value={formatPercent(filteredData.slaMetrics?.within24h)}
          icon={Target}
          color="blue"
        />
      </div>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">SLA Performance (Time to Outcome)</h3>
        <div className="grid grid-cols-5 gap-4 text-center">
          {[
            { label: '≤2h', key: 'within2h', color: '#22c55e' },
            { label: '≤4h', key: 'within4h', color: '#84cc16' },
            { label: '≤8h', key: 'within8h', color: '#f59e0b' },
            { label: '≤24h', key: 'within24h', color: '#3b82f6' },
            { label: '≤48h', key: 'within48h', color: '#8b5cf6' },
          ].map(sla => (
            <div key={sla.key} className="p-4 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 mb-1">{sla.label}</p>
              <p className="text-2xl font-bold" style={{ color: sla.color }}>
                {formatPercent(filteredData.slaMetrics?.[sla.key])}
              </p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Requests by Hour of Day</h3>
        <div className="h-48">
          <Bar
            data={{
              labels: Array.from({ length: 24 }, (_, i) => `${i}:00`),
              datasets: [{
                label: 'Requests',
                data: Array.from({ length: 24 }, (_, i) => filteredData.byHour[i] || 0),
                backgroundColor: Array.from({ length: 24 }, (_, i) =>
                  i >= 8 && i < 18 ? '#8b5cf6' : '#cbd5e1'
                ),
                borderRadius: 2,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { beginAtZero: true } },
            }}
          />
        </div>
        <p className="text-xs text-slate-500 text-center mt-2">Core hours (8am-6pm) highlighted</p>
      </Card>
    </div>
  );
};

// Demographics Tab
const DemographicsTab = ({ filteredData }) => {
  const ageBandData = Object.entries(filteredData.byAgeBand)
    .filter(([band]) => band !== 'Unknown')
    .map(([band, data]) => ({
      band,
      ...data,
      conversionRate: data.total > 0 ? (data.appointments / data.total) * 100 : 0,
      timedOutRate: data.total > 0 ? (data.timedOut / data.total) * 100 : 0,
    }));

  const sexData = Object.entries(filteredData.bySex)
    .filter(([sex]) => sex !== 'Unknown')
    .map(([sex, data]) => ({
      sex,
      ...data,
      conversionRate: data.total > 0 ? (data.appointments / data.total) * 100 : 0,
    }));

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Requests by Age Band</h3>
        <div className="h-64">
          <Bar
            data={{
              labels: ageBandData.map(d => d.band),
              datasets: [{
                label: 'Total Requests',
                data: ageBandData.map(d => d.total),
                backgroundColor: '#8b5cf6',
                borderRadius: 4,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { beginAtZero: true } },
            }}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h3 className="font-bold text-slate-700 mb-4">Appointment Conversion by Age</h3>
          <div className="h-48">
            <Bar
              data={{
                labels: ageBandData.map(d => d.band),
                datasets: [{
                  label: 'Conversion Rate',
                  data: ageBandData.map(d => d.conversionRate),
                  backgroundColor: '#22c55e',
                  borderRadius: 4,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: { callback: v => `${v}%` },
                  },
                },
              }}
            />
          </div>
        </Card>

        <Card>
          <h3 className="font-bold text-slate-700 mb-4">Timed Out Rate by Age (Digital Exclusion Signal)</h3>
          <div className="h-48">
            <Bar
              data={{
                labels: ageBandData.map(d => d.band),
                datasets: [{
                  label: 'Timed Out Rate',
                  data: ageBandData.map(d => d.timedOutRate),
                  backgroundColor: '#ef4444',
                  borderRadius: 4,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: {
                    beginAtZero: true,
                    ticks: { callback: v => `${v}%` },
                  },
                },
              }}
            />
          </div>
        </Card>
      </div>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Requests by Sex</h3>
        <div className="grid grid-cols-2 gap-4">
          {sexData.map(d => (
            <div key={d.sex} className="p-4 bg-slate-50 rounded-lg text-center">
              <p className="text-2xl font-bold text-slate-800">{formatNumber(d.total)}</p>
              <p className="text-sm text-slate-600">{d.sex}</p>
              <p className="text-xs text-slate-400 mt-1">
                {formatPercent(d.conversionRate)} appointment conversion
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

// Operational Insights Tab
const OperationsTab = ({ filteredData }) => {
  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Access Method Distribution</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-48">
            <Doughnut
              data={{
                labels: Object.keys(filteredData.byAccessMethod),
                datasets: [{
                  data: Object.values(filteredData.byAccessMethod).map(d => d.total),
                  backgroundColor: CHART_COLORS,
                  borderWidth: 0,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'right', labels: { usePointStyle: true, font: { size: 11 } } },
                },
              }}
            />
          </div>
          <div className="space-y-2">
            {Object.entries(filteredData.byAccessMethod).map(([method, data], i) => (
              <div key={method} className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                  {method}
                </span>
                <span className="text-slate-500">
                  {formatNumber(data.total)} ({formatPercent(data.total > 0 ? (data.appointments / data.total) * 100 : 0)} appt)
                </span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Response Preference Distribution</h3>
        <div className="h-48">
          <Bar
            data={{
              labels: Object.keys(filteredData.byResponsePreference),
              datasets: [{
                label: 'Requests',
                data: Object.values(filteredData.byResponsePreference).map(d => d.total),
                backgroundColor: '#8b5cf6',
                borderRadius: 4,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { beginAtZero: true } },
            }}
          />
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Heatmap: Requests by Day & Hour</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="p-1"></th>
                {Array.from({ length: 24 }, (_, i) => (
                  <th key={i} className="p-1 text-slate-500 font-normal">{i}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS_ORDER.map(day => {
                const maxVal = Math.max(...Object.values(filteredData.heatmapData[day]));
                return (
                  <tr key={day}>
                    <td className="p-1 text-slate-600 font-medium whitespace-nowrap">{day.slice(0, 3)}</td>
                    {Array.from({ length: 24 }, (_, h) => {
                      const val = filteredData.heatmapData[day][h] || 0;
                      const intensity = maxVal > 0 ? val / maxVal : 0;
                      return (
                        <td key={h} className="p-0.5">
                          <div
                            className="w-full h-6 rounded-sm flex items-center justify-center text-[9px]"
                            style={{
                              backgroundColor: `rgba(139, 92, 246, ${intensity * 0.8 + 0.1})`,
                              color: intensity > 0.5 ? 'white' : '#64748b',
                            }}
                            title={`${day} ${h}:00 - ${val} requests`}
                          >
                            {val > 0 ? val : ''}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// Data Quality Tab
const DataQualityTab = ({ dataQuality, filteredData }) => {
  const qualityMetrics = [
    { label: 'Total Rows Processed', value: dataQuality.totalRows, status: 'info' },
    { label: 'Missing Dates', value: dataQuality.missingDates, status: dataQuality.missingDates > 0 ? 'warning' : 'success' },
    { label: 'Invalid Durations', value: dataQuality.invalidDurations, status: dataQuality.invalidDurations > 0 ? 'warning' : 'success' },
    { label: 'Missing Outcomes', value: dataQuality.missingOutcomes, status: dataQuality.missingOutcomes > dataQuality.totalRows * 0.1 ? 'warning' : 'success' },
    { label: 'Missing Type', value: dataQuality.missingType, status: dataQuality.missingType > 0 ? 'warning' : 'success' },
  ];

  const statusColors = {
    success: 'bg-green-100 text-green-700',
    warning: 'bg-amber-100 text-amber-700',
    error: 'bg-red-100 text-red-700',
    info: 'bg-blue-100 text-blue-700',
  };

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <AlertTriangle size={18} className="text-amber-500" />
          Data Quality Summary
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {qualityMetrics.map(metric => (
            <div key={metric.label} className={`p-4 rounded-lg ${statusColors[metric.status]}`}>
              <p className="text-xs font-medium uppercase tracking-wide">{metric.label}</p>
              <p className="text-2xl font-bold mt-1">{formatNumber(metric.value)}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Missingness by Key Fields</h3>
        <div className="space-y-3">
          {[
            { field: 'Submitted Date', missing: dataQuality.missingDates, total: dataQuality.totalRows },
            { field: 'Type', missing: dataQuality.missingType, total: dataQuality.totalRows },
            { field: 'Outcome', missing: dataQuality.missingOutcomes, total: dataQuality.totalRows },
          ].map(item => {
            const pct = item.total > 0 ? (item.missing / item.total) * 100 : 0;
            return (
              <div key={item.field}>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-slate-600">{item.field}</span>
                  <span className="text-slate-500">{formatNumber(item.missing)} missing ({formatPercent(pct)})</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${pct > 10 ? 'bg-amber-400' : 'bg-green-400'}`}
                    style={{ width: `${100 - pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
};

// Trends & Anomalies Tab
const TrendsTab = ({ data, filteredData }) => {
  const trendsData = useMemo(() => {
    const sortedDates = Object.keys(filteredData.byDate).sort();
    if (sortedDates.length < 2) return null;

    const weekly = {};
    const monthly = {};

    sortedDates.forEach((date, idx) => {
      const d = new Date(date);
      const weekKey = `W${Math.ceil((d.getDate()) / 7)}-${d.toISOString().slice(0, 7)}`;
      const monthKey = d.toISOString().slice(0, 7);

      if (!weekly[weekKey]) weekly[weekKey] = { total: 0, count: 0, dates: [] };
      if (!monthly[monthKey]) monthly[monthKey] = { total: 0, count: 0 };

      weekly[weekKey].total += filteredData.byDate[date].total;
      weekly[weekKey].count++;
      weekly[weekKey].dates.push(date);

      monthly[monthKey].total += filteredData.byDate[date].total;
      monthly[monthKey].count++;
    });

    const weeklyAvgs = Object.entries(weekly).map(([week, data]) => ({ week, avg: Math.round(data.total / data.count) }));
    const monthlyAvgs = Object.entries(monthly).map(([month, data]) => ({ month, avg: Math.round(data.total / data.count) }));

    // Week-over-week change
    const weeklyWoW = [];
    for (let i = 1; i < weeklyAvgs.length; i++) {
      const change = weeklyAvgs[i].avg - weeklyAvgs[i-1].avg;
      const pctChange = weeklyAvgs[i-1].avg > 0 ? (change / weeklyAvgs[i-1].avg) * 100 : 0;
      weeklyWoW.push({ week: weeklyAvgs[i].week, value: weeklyAvgs[i].avg, change: pctChange });
    }

    // Anomalies (>2 std devs from mean)
    const avgDaily = filteredData.totalRequests / sortedDates.length;
    const dailyValues = sortedDates.map(d => filteredData.byDate[d].total);
    const variance = dailyValues.reduce((sum, v) => sum + Math.pow(v - avgDaily, 2), 0) / dailyValues.length;
    const stdDev = Math.sqrt(variance);
    const anomalies = sortedDates
      .map((date, idx) => ({ date, value: dailyValues[idx], isAnomaly: Math.abs(dailyValues[idx] - avgDaily) > 2 * stdDev }))
      .filter(a => a.isAnomaly);

    return { weeklyWoW, monthlyAvgs, anomalies, stdDev, mean: avgDaily };
  }, [filteredData]);

  if (!trendsData) return <DisabledTabContent reason="Need at least 2 days of data for trend analysis" />;

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <TrendingUp size={18} className="text-purple-600" />
          Week-over-Week Trend
        </h3>
        <div className="space-y-3">
          {trendsData.weeklyWoW.slice(-8).map((w, idx) => (
            <div key={idx} className="flex items-center justify-between">
              <span className="text-sm text-slate-600 font-medium">{w.week}</span>
              <div className="flex items-center gap-3 flex-1 ml-4">
                <div className="h-8 bg-slate-100 rounded flex-1 flex items-center justify-center">
                  <div className="h-6 bg-purple-600 rounded" style={{ width: `${Math.min((w.value / (trendsData.mean * 1.5)) * 100, 100)}%` }}></div>
                </div>
                <span className="text-sm font-semibold min-w-12">{formatNumber(w.value)}</span>
              </div>
              <span className={`text-xs font-semibold min-w-16 text-right ${w.change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                {w.change >= 0 ? '+' : ''}{w.change.toFixed(1)}%
              </span>
            </div>
          ))}
        </div>
      </Card>

      {trendsData.anomalies.length > 0 && (
        <Card className="border-amber-200 bg-amber-50">
          <h3 className="font-bold text-amber-900 mb-3 flex items-center gap-2">
            <AlertTriangle size={18} />
            Detected Anomalies ({trendsData.anomalies.length})
          </h3>
          <p className="text-xs text-amber-700 mb-4">Days with unusual request volumes (±2 standard deviations from mean)</p>
          <div className="space-y-2">
            {trendsData.anomalies.map((a, idx) => (
              <div key={idx} className="flex justify-between items-center p-2 bg-white rounded border border-amber-100">
                <span className="text-sm font-medium">{a.date}</span>
                <span className="text-sm font-bold text-amber-900">{formatNumber(a.value)} requests</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

// Channel Efficiency Tab
const ChannelEfficiencyTab = ({ filteredData }) => {
  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <Activity size={18} className="text-blue-600" />
          Access Method Performance
        </h3>
        <div className="space-y-3">
          {Object.entries(filteredData.byAccessMethod).map(([method, data]) => {
            const conversionRate = data.total > 0 ? (data.appointments / data.total) * 100 : 0;
            return (
              <div key={method} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex justify-between items-start mb-2">
                  <span className="font-medium text-slate-700">{method}</span>
                  <span className="text-sm font-bold text-blue-600">{conversionRate.toFixed(1)}% conversion</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>{formatNumber(data.total)} requests</span>
                  <span>{formatNumber(data.appointments)} appointments</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Submission Source Performance</h3>
        <div className="space-y-3">
          {Object.entries(filteredData.bySubmissionSource).map(([source, data]) => {
            const conversionRate = data.total > 0 ? (data.appointments / data.total) * 100 : 0;
            return (
              <div key={source} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200">
                <span className="text-sm font-medium text-slate-700">{source}</span>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-600">{formatNumber(data.total)}</span>
                  <span className="text-sm font-bold text-slate-800">{conversionRate.toFixed(1)}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
};

// Quality & Outcomes Tab
const QualityOutcomesTab = ({ filteredData, data }) => {
  const outcomeRecordingByGroup = useMemo(() => {
    if (!data?.rows) return {};

    const byOutcomeGroup = {};
    data.rows.forEach(row => {
      const group = row.outcomeGroup || 'Unknown';
      if (!byOutcomeGroup[group]) {
        byOutcomeGroup[group] = { total: 0, recorded: 0, missingOutcome: 0 };
      }
      byOutcomeGroup[group].total++;
      if (row.hasOutcomeRecorded) byOutcomeGroup[group].recorded++;
      else byOutcomeGroup[group].missingOutcome++;
    });

    return byOutcomeGroup;
  }, [data?.rows]);

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <CheckCircle size={18} className="text-green-600" />
          Outcome Recording by Group
        </h3>
        <div className="space-y-3">
          {Object.entries(outcomeRecordingByGroup).sort((a, b) => b[1].total - a[1].total).map(([group, data]) => {
            const recordingRate = data.total > 0 ? (data.recorded / data.total) * 100 : 0;
            return (
              <div key={group} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex justify-between items-start mb-2">
                  <span className="font-medium text-slate-700">{group}</span>
                  <span className={`text-sm font-bold ${recordingRate >= 90 ? 'text-green-600' : recordingRate >= 70 ? 'text-amber-600' : 'text-red-600'}`}>
                    {recordingRate.toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>{data.recorded} recorded</span>
                  <span>{data.missingOutcome} missing</span>
                  <span className="text-slate-400">{formatNumber(data.total)} total</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Incomplete Request Analysis</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <div className="p-3 bg-red-50 rounded border border-red-100">
            <p className="text-xs text-red-600 font-medium uppercase">Timed Out</p>
            <p className="text-2xl font-bold text-red-900 mt-1">{formatPercent(filteredData.timedOutRate)}</p>
          </div>
          <div className="p-3 bg-amber-50 rounded border border-amber-100">
            <p className="text-xs text-amber-600 font-medium uppercase">Inappropriate</p>
            <p className="text-2xl font-bold text-amber-900 mt-1">{formatPercent(filteredData.inappropriateRate)}</p>
          </div>
          <div className="p-3 bg-blue-50 rounded border border-blue-100">
            <p className="text-xs text-blue-600 font-medium uppercase">Signposted</p>
            <p className="text-2xl font-bold text-blue-900 mt-1">{formatPercent(filteredData.signpostingRate)}</p>
          </div>
        </div>
      </Card>
    </div>
  );
};

// Capacity Planning Tab
const CapacityPlanningTab = ({ data, filteredData }) => {
  const capacityData = useMemo(() => {
    const sortedDates = Object.keys(filteredData.byDate).sort();
    if (sortedDates.length < 28) return null;

    const last7Days = sortedDates.slice(-7).reduce((sum, d) => sum + filteredData.byDate[d].total, 0) / 7;
    const last14Days = sortedDates.slice(-14).reduce((sum, d) => sum + filteredData.byDate[d].total, 0) / 14;
    const last28Days = sortedDates.slice(-28).reduce((sum, d) => sum + filteredData.byDate[d].total, 0) / 28;

    const weeklyTrend = last7Days - last14Days;
    const biweeklyTrend = last14Days - last28Days;
    const annualizedGrowth = weeklyTrend * 52;

    return {
      last7Days: Math.round(last7Days),
      last14Days: Math.round(last14Days),
      last28Days: Math.round(last28Days),
      weeklyChange: ((weeklyTrend / last14Days) * 100).toFixed(1),
      projectedMonthly: Math.round(last7Days * 30),
      projectedAnnual: Math.round(last7Days * 365),
      trendDirection: weeklyTrend >= 0 ? 'increasing' : 'decreasing',
    };
  }, [filteredData]);

  if (!capacityData) return <DisabledTabContent reason="Need at least 28 days of data for capacity forecasting" />;

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <Target size={18} className="text-emerald-600" />
          Capacity Forecast
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-3 bg-emerald-50 rounded border border-emerald-100">
            <p className="text-xs text-emerald-600 font-medium uppercase">7-Day Avg</p>
            <p className="text-2xl font-bold text-emerald-900 mt-1">{formatNumber(capacityData.last7Days)}</p>
          </div>
          <div className="p-3 bg-emerald-50 rounded border border-emerald-100">
            <p className="text-xs text-emerald-600 font-medium uppercase">Monthly Proj</p>
            <p className="text-2xl font-bold text-emerald-900 mt-1">{formatNumber(capacityData.projectedMonthly)}</p>
          </div>
          <div className="p-3 bg-emerald-50 rounded border border-emerald-100">
            <p className="text-xs text-emerald-600 font-medium uppercase">Annual Proj</p>
            <p className="text-2xl font-bold text-emerald-900 mt-1">{formatNumber(capacityData.projectedAnnual)}</p>
          </div>
          <div className={`p-3 rounded border ${capacityData.trendDirection === 'increasing' ? 'bg-red-50 border-red-100' : 'bg-green-50 border-green-100'}`}>
            <p className={`text-xs font-medium uppercase ${capacityData.trendDirection === 'increasing' ? 'text-red-600' : 'text-green-600'}`}>Trend</p>
            <p className={`text-2xl font-bold mt-1 ${capacityData.trendDirection === 'increasing' ? 'text-red-900' : 'text-green-900'}`}>
              {capacityData.weeklyChange > 0 ? '+' : ''}{capacityData.weeklyChange}%
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <h3 className="font-bold text-slate-700 mb-4">Staffing Implications</h3>
        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <p className="text-sm text-blue-900 mb-2">
            At current throughput of <strong>{capacityData.last7Days} requests/day</strong>, your practice will handle:
          </p>
          <ul className="text-sm text-blue-800 space-y-1 ml-4 mt-3">
            <li>• <strong>{Math.round(capacityData.projectedMonthly)}  requests</strong> per month</li>
            <li>• <strong>{Math.round(capacityData.projectedAnnual)}</strong> requests annually</li>
            {capacityData.trendDirection === 'increasing' && (
              <li className="text-red-700 font-semibold mt-2">⚠ Demand is {capacityData.weeklyChange}% higher than 2 weeks ago - consider capacity planning</li>
            )}
          </ul>
        </div>
      </Card>
    </div>
  );
};

// Forecasting Tab
const ForecastingTab = ({ filteredData }) => {
  const forecast = useMemo(() => {
    if (!filteredData.byDate || Object.keys(filteredData.byDate).length < 14) return null;

    const generateTypeForcast = (type) => {
      const byDay = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: [], Sunday: [] };
      const byWeek = {};
      let totalByType = 0;

      Object.entries(filteredData.byDate).forEach(([dateStr, data]) => {
        const date = new Date(dateStr);
        const weekNum = Math.ceil(date.getDate() / 7);
        const monthYear = dateStr.slice(0, 7);
        const weekKey = `${monthYear}-W${weekNum}`;

        const typeCount = type === 'clinical' ? data.clinical : data.admin;
        totalByType += typeCount;

        const dateObj = new Date(dateStr);
        const dayName = DAYS_ORDER[dateObj.getDay() === 0 ? 6 : dateObj.getDay() - 1];
        byDay[dayName].push(typeCount);

        if (!byWeek[weekKey]) byWeek[weekKey] = 0;
        byWeek[weekKey] += typeCount;
      });

      // Calculate day of week averages
      const dayAverages = {};
      DAYS_ORDER.forEach(day => {
        const values = byDay[day];
        dayAverages[day] = values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0;
      });

      // Calculate weekly averages
      const weeklyValues = Object.values(byWeek).sort((a, b) => a - b);
      const weekAvg = weeklyValues.length > 0 ? Math.round(weeklyValues.reduce((a, b) => a + b, 0) / weeklyValues.length) : 0;

      // Trend analysis
      const sortedWeeks = Object.entries(byWeek).sort((a, b) => a[0].localeCompare(b[0]));
      const midpoint = Math.floor(sortedWeeks.length / 2);
      const firstHalf = sortedWeeks.slice(0, midpoint);
      const secondHalf = sortedWeeks.slice(midpoint);
      const firstHalfAvg = firstHalf.length > 0 ? firstHalf.reduce((sum, [, val]) => sum + val, 0) / firstHalf.length : 0;
      const secondHalfAvg = secondHalf.length > 0 ? secondHalf.reduce((sum, [, val]) => sum + val, 0) / secondHalf.length : 0;
      const trendPercent = firstHalfAvg > 0 ? ((secondHalfAvg - firstHalfAvg) / firstHalfAvg * 100).toFixed(1) : 0;
      const trendDirection = secondHalfAvg >= firstHalfAvg ? 'increasing' : 'decreasing';

      // Next week projection
      const nextWeekDays = DAYS_ORDER.map(day => dayAverages[day]);
      const nextWeekTotal = nextWeekDays.reduce((a, b) => a + b, 0);

      return {
        dayAverages,
        weekAvg,
        trendDirection,
        trendPercent,
        nextWeekDays,
        nextWeekTotal,
        totalRequests: totalByType,
        dataPoints: Object.keys(filteredData.byDate).length,
      };
    };

    return {
      clinical: generateTypeForcast('clinical'),
      admin: generateTypeForcast('admin'),
    };
  }, [filteredData.byDate]);

  if (!forecast) {
    return <DisabledTabContent reason="Need at least 14 days of data for accurate forecasting" />;
  }

  return (
    <div className="space-y-8">
      {/* Clinical Forecasting */}
      <div>
        <h2 className="text-2xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <Stethoscope size={24} className="text-blue-600" />
          Clinical Request Forecasting
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Total Historical Requests</p>
            <p className="text-3xl font-bold text-blue-600 mt-2">{formatNumber(forecast.clinical.totalRequests)}</p>
            <p className="text-xs text-slate-400 mt-1">{forecast.clinical.dataPoints} days analyzed</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Weekly Average</p>
            <p className="text-3xl font-bold text-blue-600 mt-2">{formatNumber(forecast.clinical.weekAvg)}</p>
            <p className="text-xs text-slate-400 mt-1">Per week</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Trend</p>
            <p className={`text-3xl font-bold mt-2 ${forecast.clinical.trendDirection === 'increasing' ? 'text-red-600' : 'text-green-600'}`}>
              {forecast.clinical.trendDirection === 'increasing' ? '+' : ''}{forecast.clinical.trendPercent}%
            </p>
            <p className="text-xs text-slate-400 mt-1">{forecast.clinical.trendDirection} demand</p>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <h3 className="font-bold text-slate-700 mb-4">Forecasted Daily Volume (Next Week)</h3>
            <div className="space-y-3">
              {DAYS_ORDER.map((day, idx) => (
                <div key={day} className="flex items-center justify-between">
                  <span className="font-medium text-slate-600 w-20">{day}</span>
                  <div className="flex-1 mx-4 h-8 bg-slate-100 rounded-lg overflow-hidden flex items-center">
                    <div
                      className="h-full bg-gradient-to-r from-blue-400 to-blue-600 rounded-lg transition-all"
                      style={{ width: `${Math.min((forecast.clinical.nextWeekDays[idx] / (forecast.clinical.weekAvg * 1.5)) * 100, 100)}%` }}
                    />
                  </div>
                  <span className="font-bold text-blue-600 w-16 text-right">{forecast.clinical.nextWeekDays[idx]}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 p-3 bg-blue-50 rounded-lg border border-blue-200">
              <p className="text-sm font-semibold text-blue-900">Projected Weekly Total</p>
              <p className="text-2xl font-bold text-blue-600 mt-1">{forecast.clinical.nextWeekTotal}</p>
            </div>
          </Card>

          <Card>
            <h3 className="font-bold text-slate-700 mb-4">Average by Day of Week (Historical)</h3>
            <div className="space-y-3">
              {DAYS_ORDER.map(day => (
                <div key={day} className="flex items-center justify-between p-2 bg-slate-50 rounded">
                  <span className="text-sm text-slate-600 font-medium">{day}</span>
                  <span className="text-lg font-bold text-blue-600">{forecast.clinical.dayAverages[day]}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <hr className="my-8" />

      {/* Admin Forecasting */}
      <div>
        <h2 className="text-2xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <Briefcase size={24} className="text-amber-600" />
          Admin Request Forecasting
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Total Historical Requests</p>
            <p className="text-3xl font-bold text-amber-600 mt-2">{formatNumber(forecast.admin.totalRequests)}</p>
            <p className="text-xs text-slate-400 mt-1">{forecast.admin.dataPoints} days analyzed</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Weekly Average</p>
            <p className="text-3xl font-bold text-amber-600 mt-2">{formatNumber(forecast.admin.weekAvg)}</p>
            <p className="text-xs text-slate-400 mt-1">Per week</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Trend</p>
            <p className={`text-3xl font-bold mt-2 ${forecast.admin.trendDirection === 'increasing' ? 'text-red-600' : 'text-green-600'}`}>
              {forecast.admin.trendDirection === 'increasing' ? '+' : ''}{forecast.admin.trendPercent}%
            </p>
            <p className="text-xs text-slate-400 mt-1">{forecast.admin.trendDirection} demand</p>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <h3 className="font-bold text-slate-700 mb-4">Forecasted Daily Volume (Next Week)</h3>
            <div className="space-y-3">
              {DAYS_ORDER.map((day, idx) => (
                <div key={day} className="flex items-center justify-between">
                  <span className="font-medium text-slate-600 w-20">{day}</span>
                  <div className="flex-1 mx-4 h-8 bg-slate-100 rounded-lg overflow-hidden flex items-center">
                    <div
                      className="h-full bg-gradient-to-r from-amber-400 to-amber-600 rounded-lg transition-all"
                      style={{ width: `${Math.min((forecast.admin.nextWeekDays[idx] / (forecast.admin.weekAvg * 1.5)) * 100, 100)}%` }}
                    />
                  </div>
                  <span className="font-bold text-amber-600 w-16 text-right">{forecast.admin.nextWeekDays[idx]}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 p-3 bg-amber-50 rounded-lg border border-amber-200">
              <p className="text-sm font-semibold text-amber-900">Projected Weekly Total</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{forecast.admin.nextWeekTotal}</p>
            </div>
          </Card>

          <Card>
            <h3 className="font-bold text-slate-700 mb-4">Average by Day of Week (Historical)</h3>
            <div className="space-y-3">
              {DAYS_ORDER.map(day => (
                <div key={day} className="flex items-center justify-between p-2 bg-slate-50 rounded">
                  <span className="text-sm text-slate-600 font-medium">{day}</span>
                  <span className="text-lg font-bold text-amber-600">{forecast.admin.dayAverages[day]}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Combined Summary */}
      <div>
        <h2 className="text-2xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <BarChart3 size={24} className="text-purple-600" />
          Combined Forecast Summary
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Total Weekly Proj.</p>
            <p className="text-3xl font-bold text-purple-600 mt-2">
              {forecast.clinical.nextWeekTotal + forecast.admin.nextWeekTotal}
            </p>
            <p className="text-xs text-slate-400 mt-1">Clinical + Admin</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Avg Daily (Total)</p>
            <p className="text-3xl font-bold text-purple-600 mt-2">
              {Math.round((forecast.clinical.nextWeekTotal + forecast.admin.nextWeekTotal) / 7)}
            </p>
            <p className="text-xs text-slate-400 mt-1">All requests</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Clinical %</p>
            <p className="text-3xl font-bold text-purple-600 mt-2">
              {formatPercent((forecast.clinical.nextWeekTotal / (forecast.clinical.nextWeekTotal + forecast.admin.nextWeekTotal)) * 100)}
            </p>
            <p className="text-xs text-slate-400 mt-1">Of total</p>
          </Card>
          <Card>
            <p className="text-xs text-slate-500 uppercase font-semibold">Admin %</p>
            <p className="text-3xl font-bold text-purple-600 mt-2">
              {formatPercent((forecast.admin.nextWeekTotal / (forecast.clinical.nextWeekTotal + forecast.admin.nextWeekTotal)) * 100)}
            </p>
            <p className="text-xs text-slate-400 mt-1">Of total</p>
          </Card>
        </div>
      </div>
    </div>
  );
};

// =====================================================================
// Reporting-format-specific views (Priority, Category, Staff, Patients, Equity)
// These render only when their underlying data is available (driven by
// `filteredData.dataAvailability` and the parent component's tab visibility).
// =====================================================================

// Priority & Category section - folded into the Demand tab when the new
// reporting export is in use.
const PriorityCategoryView = ({ filteredData }) => {
  const byPriority = filteredData.byPriority || {};
  const priorityKeys = PRIORITY_ORDER.filter(p => byPriority[p]);

  const byCategory = filteredData.byCategory || {};
  const topCategories = Object.entries(byCategory)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 15);

  const bySubmittedBy = filteredData.bySubmittedBy || {};
  const submitterEntries = Object.entries(bySubmittedBy).sort((a, b) => b[1].total - a[1].total);

  const byRequestSubtype = filteredData.byRequestSubtype || {};
  const subtypeEntries = Object.entries(byRequestSubtype).sort((a, b) => b[1].total - a[1].total);

  return (
    <div className="space-y-6">
      {priorityKeys.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <AlertTriangle size={18} className="text-amber-600" />
            Priority Mix
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {priorityKeys.map(p => {
              const d = byPriority[p];
              const pct = filteredData.totalRequests > 0 ? (d.total / filteredData.totalRequests) * 100 : 0;
              return (
                <div key={p} className="p-3 rounded-lg border-2" style={{ borderColor: PRIORITY_COLORS[p], backgroundColor: PRIORITY_COLORS[p] + '15' }}>
                  <p className="text-xs uppercase font-medium tracking-wide" style={{ color: PRIORITY_COLORS[p] }}>{p}</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: PRIORITY_COLORS[p] }}>{formatNumber(d.total)}</p>
                  <p className="text-xs text-slate-600 mt-1">{formatPercent(pct)} of demand</p>
                  <p className="text-xs text-slate-500 mt-2">Median time to outcome: {formatDuration(d.medianTimeToOutcome)}</p>
                  <p className="text-xs text-slate-500">Appt conversion: {formatPercent(d.total > 0 ? (d.appointments / d.total) * 100 : 0)}</p>
                </div>
              );
            })}
          </div>
          <div className="h-48">
            <Bar
              data={{
                labels: priorityKeys,
                datasets: [
                  {
                    label: 'Median time to outcome (mins)',
                    data: priorityKeys.map(p => byPriority[p].medianTimeToOutcome || 0),
                    backgroundColor: priorityKeys.map(p => PRIORITY_COLORS[p]),
                    borderRadius: 4,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, title: { display: true, text: 'Median time-to-outcome by priority' } },
                scales: { y: { beginAtZero: true, title: { display: true, text: 'Minutes' } } },
              }}
            />
          </div>
        </Card>
      )}

      {topCategories.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <ClipboardList size={18} className="text-purple-600" />
            Top Categories (symptom questionnaire choices)
          </h3>
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Category</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Total</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Appt %</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Advice %</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Rx %</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Median time</th>
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Most common outcome</th>
                </tr>
              </thead>
              <tbody>
                {topCategories.map(([cat, d], i) => (
                  <tr key={cat} className={i % 2 === 0 ? 'bg-slate-50' : ''}>
                    <td className="py-2 px-3 text-slate-700 font-medium">{cat}</td>
                    <td className="py-2 px-3 text-right text-slate-600">{formatNumber(d.total)}</td>
                    <td className="py-2 px-3 text-right text-slate-600">{formatPercent(d.total > 0 ? (d.appointments / d.total) * 100 : 0)}</td>
                    <td className="py-2 px-3 text-right text-slate-600">{formatPercent(d.total > 0 ? (d.advice / d.total) * 100 : 0)}</td>
                    <td className="py-2 px-3 text-right text-slate-600">{formatPercent(d.total > 0 ? (d.prescription / d.total) * 100 : 0)}</td>
                    <td className="py-2 px-3 text-right text-slate-500">{formatDuration(d.medianTimeToOutcome)}</td>
                    <td className="py-2 px-3 text-slate-500 text-xs">{d.topOutcomeName || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {submitterEntries.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <UserCheck size={18} className="text-blue-600" />
            Who initiated the request
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {submitterEntries.map(([source, d]) => {
              const pct = filteredData.totalRequests > 0 ? (d.total / filteredData.totalRequests) * 100 : 0;
              return (
                <div key={source} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex justify-between items-start mb-1">
                    <span className="font-medium text-slate-700 text-sm">{source}</span>
                    <span className="text-sm font-bold text-blue-600">{formatPercent(pct)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>{formatNumber(d.total)} requests</span>
                    <span>Appt conv: {formatPercent(d.total > 0 ? (d.appointments / d.total) * 100 : 0)}</span>
                    <span>Median: {formatDuration(d.medianTimeToOutcome)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {subtypeEntries.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4">Request type breakdown</h3>
          <div className="space-y-2">
            {subtypeEntries.map(([sub, d]) => {
              const pct = filteredData.totalRequests > 0 ? (d.total / filteredData.totalRequests) * 100 : 0;
              return (
                <div key={sub} className="flex items-center justify-between p-2 bg-slate-50 rounded">
                  <span className="text-sm text-slate-700">{sub}</span>
                  <div className="flex items-center gap-4 text-sm">
                    <span className="text-slate-500">{formatNumber(d.total)}</span>
                    <span className="text-slate-400 w-16 text-right">{formatPercent(pct)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
};

// Staff Workload section - shown in Staff & Channel tab when the new export
// includes "Outcome recorded by".
const StaffWorkloadView = ({ filteredData }) => {
  const byStaff = filteredData.byOutcomeRecordedBy || {};
  const topStaff = Object.entries(byStaff)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 25);

  if (topStaff.length === 0) return null;

  return (
    <Card>
      <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
        <UserCheck size={18} className="text-purple-600" />
        Staff workload (top 25 by outcomes recorded)
      </h3>
      <p className="text-xs text-slate-500 mb-4">
        Shows who recorded each outcome. Useful for workload balancing, audit, and identifying staff specialisms.
      </p>
      <div className="max-h-[480px] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-slate-200">
              <th className="text-left py-2 px-3 font-medium text-slate-600">Staff member</th>
              <th className="text-right py-2 px-3 font-medium text-slate-600">Outcomes</th>
              <th className="text-right py-2 px-3 font-medium text-slate-600">Appts</th>
              <th className="text-right py-2 px-3 font-medium text-slate-600">Advice</th>
              <th className="text-right py-2 px-3 font-medium text-slate-600">Rx</th>
              <th className="text-right py-2 px-3 font-medium text-slate-600">Median time</th>
            </tr>
          </thead>
          <tbody>
            {topStaff.map(([staff, d], i) => (
              <tr key={staff} className={i % 2 === 0 ? 'bg-slate-50' : ''}>
                <td className="py-2 px-3 text-slate-700 font-medium">{staff}</td>
                <td className="py-2 px-3 text-right text-slate-700 font-semibold">{formatNumber(d.total)}</td>
                <td className="py-2 px-3 text-right text-slate-600">{formatNumber(d.appointments)}</td>
                <td className="py-2 px-3 text-right text-slate-600">{formatNumber(d.advice)}</td>
                <td className="py-2 px-3 text-right text-slate-600">{formatNumber(d.prescription)}</td>
                <td className="py-2 px-3 text-right text-slate-500">{formatDuration(d.medianTimeToOutcome)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};

// Patient repeat-contact + equity (ethnicity/occupation/postcode) section
// folded into the Patients & Equity tab.
const PatientEquityView = ({ filteredData }) => {
  const patientStats = filteredData.patientStats;
  const byEthnicityGroup = filteredData.byEthnicityGroup || {};
  const byOccupation = filteredData.byOccupation || {};
  const bySector = filteredData.bySector || {};
  const byPostcodeArea = filteredData.byPostcodeArea || {};

  const ethnicityEntries = Object.entries(byEthnicityGroup).sort((a, b) => b[1].total - a[1].total);
  const occupationEntries = Object.entries(byOccupation)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 20);

  return (
    <div className="space-y-6">
      {patientStats && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <Users size={18} className="text-indigo-600" />
            Patient repeat-contact analysis
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="p-3 bg-indigo-50 rounded-lg">
              <p className="text-xs text-indigo-600 uppercase">Unique patients</p>
              <p className="text-2xl font-bold text-indigo-800 mt-1">{formatNumber(patientStats.uniquePatients)}</p>
              <p className="text-xs text-indigo-500 mt-1">{formatNumber(patientStats.avgContactsPerPatient, 1)} avg contacts each</p>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 uppercase">One-time only</p>
              <p className="text-2xl font-bold text-slate-700 mt-1">{formatNumber(patientStats.oneTimeContacts)}</p>
              <p className="text-xs text-slate-500 mt-1">{formatPercent(patientStats.uniquePatients > 0 ? (patientStats.oneTimeContacts / patientStats.uniquePatients) * 100 : 0)} of patients</p>
            </div>
            <div className="p-3 bg-amber-50 rounded-lg">
              <p className="text-xs text-amber-600 uppercase">High utilisers (5+)</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">{formatNumber(patientStats.highUtilizers)}</p>
              <p className="text-xs text-amber-500 mt-1">{formatNumber(patientStats.superUtilizers)} with 10+ contacts</p>
            </div>
            <div className="p-3 bg-purple-50 rounded-lg">
              <p className="text-xs text-purple-600 uppercase">Top decile share</p>
              <p className="text-2xl font-bold text-purple-700 mt-1">{formatPercent(patientStats.topDecileShare)}</p>
              <p className="text-xs text-purple-500 mt-1">of all demand from top 10% of patients</p>
            </div>
          </div>
          <h4 className="text-sm font-semibold text-slate-700 mb-2">Contacts per patient distribution</h4>
          <div className="h-40">
            <Bar
              data={{
                labels: Object.keys(patientStats.distribution),
                datasets: [{
                  label: 'Patients',
                  data: Object.values(patientStats.distribution),
                  backgroundColor: ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#7c3aed'],
                  borderRadius: 4,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, title: { display: true, text: 'Patients' } } },
              }}
            />
          </div>
          <p className="text-xs text-slate-500 mt-2 text-center">Number of contacts per unique patient</p>
        </Card>
      )}

      {ethnicityEntries.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <Users size={18} className="text-emerald-600" />
            Ethnicity (equity-of-access signal)
          </h3>
          <p className="text-xs text-slate-500 mb-3">Median time-to-outcome by ethnicity highlights any disparities in responsiveness.</p>
          <div className="space-y-2">
            {ethnicityEntries.map(([eth, d]) => {
              const pct = filteredData.totalRequests > 0 ? (d.total / filteredData.totalRequests) * 100 : 0;
              return (
                <div key={eth} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex justify-between items-start mb-1">
                    <span className="font-medium text-slate-700 text-sm">{eth}</span>
                    <span className="text-sm font-bold text-emerald-600">{formatPercent(pct)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>{formatNumber(d.total)} requests</span>
                    <span>Appt conv: {formatPercent(d.total > 0 ? (d.appointments / d.total) * 100 : 0)}</span>
                    <span>Timed out: {formatPercent(d.total > 0 ? (d.timedOut / d.total) * 100 : 0)}</span>
                    <span>Median time: {formatDuration(d.medianTimeToOutcome)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {Object.keys(bySector).length > 0 && (
        <PostcodeHeatmap
          bySector={bySector}
          byPostcodeArea={byPostcodeArea}
          totalRequests={filteredData.totalRequests}
        />
      )}

      {occupationEntries.length > 0 && (
        <Card>
          <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2">
            <Briefcase size={18} className="text-amber-600" />
            Top occupations
          </h3>
          <p className="text-xs text-slate-500 mb-3">Partial coverage - shown for those with recorded occupations.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-72 overflow-y-auto">
            {occupationEntries.map(([occ, d]) => (
              <div key={occ} className="flex items-center justify-between p-2 bg-slate-50 rounded text-sm">
                <span className="text-slate-700 truncate flex-1 mr-2">{occ}</span>
                <span className="text-slate-500 text-xs">{formatNumber(d.total)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

// =====================================================================
// Composed tab wrappers - merge multiple original tab sections under a
// single tab heading. Sub-sections appear stacked vertically.
// =====================================================================

const SectionDivider = ({ title }) => (
  <div className="flex items-center gap-3 mt-8 mb-3">
    <div className="h-px bg-slate-200 flex-1" />
    <span className="text-xs uppercase tracking-wide text-slate-500 font-semibold">{title}</span>
    <div className="h-px bg-slate-200 flex-1" />
  </div>
);

const DemandTab = ({ filteredData }) => {
  const availability = filteredData.dataAvailability || {};
  const hasPriorityOrCategory = availability.hasPriority || availability.hasCategory || availability.hasSubmittedBy || availability.hasRequestSubtype;
  return (
    <div className="space-y-6">
      <SectionDivider title="Clinical demand" />
      <ClinicalDemandTab filteredData={filteredData} />
      {filteredData.adminRequests > 0 && (
        <>
          <SectionDivider title="Admin demand" />
          <AdminDemandTab filteredData={filteredData} />
        </>
      )}
      {hasPriorityOrCategory && (
        <>
          <SectionDivider title="Priority, category & submitter" />
          <PriorityCategoryView filteredData={filteredData} />
        </>
      )}
    </div>
  );
};

const OutcomesAndQualityTab = ({ filteredData, data }) => (
  <div className="space-y-6">
    <SectionDivider title="Outcomes & conversion" />
    <OutcomesTab filteredData={filteredData} />
    <SectionDivider title="Quality" />
    <QualityOutcomesTab filteredData={filteredData} data={data} />
  </div>
);

const TrendsAndOperationsTab = ({ data, filteredData }) => (
  <div className="space-y-6">
    <SectionDivider title="Trends & anomalies" />
    <TrendsTab data={data} filteredData={filteredData} />
    <SectionDivider title="Operational insights" />
    <OperationsTab filteredData={filteredData} />
  </div>
);

const EquityTab = ({ filteredData }) => {
  const availability = filteredData.dataAvailability || {};
  const hasExtras = availability.hasPatientId || availability.hasEthnicity || availability.hasPostcode || availability.hasOccupation;
  return (
    <div className="space-y-6">
      {availability.hasAge && (
        <>
          <SectionDivider title="Age & sex" />
          <DemographicsTab filteredData={filteredData} />
        </>
      )}
      {hasExtras && (
        <>
          <SectionDivider title="Patients, ethnicity & geography" />
          <PatientEquityView filteredData={filteredData} />
        </>
      )}
      {!availability.hasAge && !hasExtras && (
        <Card className="bg-slate-50 border-2 border-dashed border-slate-300">
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <AlertCircle size={48} className="text-slate-300" />
            <div className="text-center">
              <h3 className="font-semibold text-slate-600 mb-2">No equity data in this export</h3>
              <p className="text-sm text-slate-500">Age, ethnicity, postcode and patient identifier columns aren't present in the uploaded file.</p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};

const StaffAndChannelTab = ({ filteredData }) => {
  const availability = filteredData.dataAvailability || {};
  return (
    <div className="space-y-6">
      {availability.hasOutcomeRecordedBy && (
        <>
          <SectionDivider title="Staff workload" />
          <StaffWorkloadView filteredData={filteredData} />
        </>
      )}
      {(availability.hasAccessMethod || availability.hasSubmissionSource) && (
        <>
          <SectionDivider title="Channel & source" />
          <ChannelEfficiencyTab filteredData={filteredData} />
        </>
      )}
      {!availability.hasOutcomeRecordedBy && !availability.hasAccessMethod && !availability.hasSubmissionSource && (
        <Card className="bg-slate-50 border-2 border-dashed border-slate-300">
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <AlertCircle size={48} className="text-slate-300" />
            <div className="text-center">
              <h3 className="font-semibold text-slate-600 mb-2">No staff or channel data available</h3>
              <p className="text-sm text-slate-500">Staff names and submission channel columns aren't present in this export.</p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};

const CapacityAndForecastingTab = ({ data, filteredData }) => (
  <div className="space-y-6">
    <SectionDivider title="Capacity planning" />
    <CapacityPlanningTab data={data} filteredData={filteredData} />
    <SectionDivider title="Forecasting" />
    <ForecastingTab filteredData={filteredData} />
  </div>
);

// Exports Tab
const ExportsTab = ({ data, filteredData }) => {
  const downloadCSV = useCallback((filename, headers, rows) => {
    const csv = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const downloadOutcomeMapping = useCallback(() => {
    const mapping = JSON.stringify(DEFAULT_OUTCOME_GROUPS, null, 2);
    const blob = new Blob([mapping], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'outcome-mapping.json';
    a.click();
    URL.revokeObjectURL(url);
    trackExport('systmconnect_outcome_mapping', 'json');
  }, []);

  const exportDailyVolumes = () => {
    const sortedDates = Object.keys(filteredData.byDate).sort();
    downloadCSV(
      'daily-volumes.csv',
      ['Date', 'Total', 'Clinical', 'Admin', 'Appointments'],
      sortedDates.map(d => [
        d,
        filteredData.byDate[d].total,
        filteredData.byDate[d].clinical,
        filteredData.byDate[d].admin,
        filteredData.byDate[d].appointments,
      ])
    );
    trackExport('systmconnect_daily_volumes', 'csv');
  };

  const exportOutcomeGroups = () => {
    downloadCSV(
      'outcome-groups.csv',
      ['Outcome Group', 'Count', 'Percentage'],
      Object.entries(filteredData.outcomeGroupCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([group, count]) => [
          group,
          count,
          ((count / filteredData.totalRequests) * 100).toFixed(2),
        ])
    );
    trackExport('systmconnect_outcome_groups', 'csv');
  };

  const exportSLASummary = () => {
    downloadCSV(
      'sla-summary.csv',
      ['SLA Threshold', 'Percentage Within'],
      Object.entries(filteredData.slaMetrics).map(([key, value]) => [
        key.replace('within', '≤').replace('h', ' hours'),
        value.toFixed(2),
      ])
    );
    trackExport('systmconnect_sla_summary', 'csv');
  };

  const generateComprehensiveHTMLReport = useCallback(() => {
    const baseDate = new Date().toISOString().split('T')[0];
    const fd = filteredData;
    const avail = fd.dataAvailability || {};
    const total = fd.totalRequests || 0;
    const pct = (n) => total > 0 ? formatPercent((n / total) * 100) : '0.0%';
    const convPct = (d) => d && d.total > 0 ? `${((d.appointments / d.total) * 100).toFixed(1)}%` : '0.0%';

    // A simple sortable table: rows is an array of <tr> strings.
    const tableHtml = (headers, rowsHtml) => rowsHtml
      ? `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`
      : '<p class="text-small">No data available.</p>';

    // ---- Demand patterns (always available) ----
    const dayOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const demandSection = `
    <div class="page-break"></div>
    <div class="section">
      <h2>📅 Demand Patterns</h2>
      ${fd.requestsPer1000 != null ? `<div class="card"><div class="metric-row"><span class="metric-label">Requests per 1,000 patients</span><span class="metric-value">${formatNumber(fd.requestsPer1000, 1)}</span></div></div>` : ''}
      <h3>By Day of Week</h3>
      ${tableHtml(['Day', 'Requests', '% of Total'], dayOrder.map(d => { const c = fd.byDayOfWeek?.[d] || 0; return `<tr><td>${d}</td><td>${formatNumber(c)}</td><td>${pct(c)}</td></tr>`; }).join(''))}
      <h3>By Hour of Day</h3>
      ${tableHtml(['Hour', 'Requests', '% of Total'], Object.entries(fd.byHour || {}).filter(([, c]) => c > 0).map(([h, c]) => `<tr><td>${String(h).padStart(2, '0')}:00</td><td>${formatNumber(c)}</td><td>${pct(c)}</td></tr>`).join(''))}
    </div>`;

    // ---- Priority (new format) ----
    const priorityKeys = Object.keys(fd.byPriority || {});
    const prioritySection = (avail.hasPriority && priorityKeys.length) ? `
    <div class="section">
      <h2>🚦 Priority Breakdown</h2>
      ${tableHtml(['Priority', 'Requests', '% of Total', 'Appointment %', 'Timed Out %', 'Median Time to Outcome'],
        [...priorityKeys].sort((a, b) => (PRIORITY_ORDER.indexOf(a) - PRIORITY_ORDER.indexOf(b)))
          .map(p => { const d = fd.byPriority[p]; return `<tr><td>${p}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${convPct(d)}</td><td>${d.total > 0 ? ((d.timedOut / d.total) * 100).toFixed(1) : 0}%</td><td>${formatDuration(d.medianTimeToOutcome)}</td></tr>`; }).join(''))}
    </div>` : '';

    // ---- Request categories (new format) ----
    const categoryEntries = Object.entries(fd.byCategory || {}).sort((a, b) => b[1].total - a[1].total);
    const categorySection = (avail.hasCategory && categoryEntries.length) ? `
    <div class="section">
      <h2>🩺 Request Categories</h2>
      ${tableHtml(['Category', 'Requests', 'Appointment %', 'Advice %', 'Prescription %', 'Median Time', 'Top Outcome'],
        categoryEntries.slice(0, 25).map(([c, d]) => `<tr><td>${c}</td><td>${formatNumber(d.total)}</td><td>${convPct(d)}</td><td>${d.total > 0 ? ((d.advice / d.total) * 100).toFixed(1) : 0}%</td><td>${d.total > 0 ? ((d.prescription / d.total) * 100).toFixed(1) : 0}%</td><td>${formatDuration(d.medianTimeToOutcome)}</td><td>${d.topOutcomeName || '-'}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Request subtypes (new format) ----
    const subtypeEntries = Object.entries(fd.byRequestSubtype || {}).sort((a, b) => b[1].total - a[1].total);
    const subtypeSection = (avail.hasRequestSubtype && subtypeEntries.length) ? `
    <div class="section">
      <h2>🗂️ Request Types</h2>
      ${tableHtml(['Request Type', 'Requests', '% of Total', 'Appointment %'],
        subtypeEntries.map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${convPct(d)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Submitted by (new format) ----
    const submittedByEntries = Object.entries(fd.bySubmittedBy || {}).sort((a, b) => b[1].total - a[1].total);
    const submittedBySection = (avail.hasSubmittedBy && submittedByEntries.length) ? `
    <div class="section">
      <h2>🙋 Submitted By</h2>
      ${tableHtml(['Submitted By', 'Requests', '% of Total', 'Appointment %', 'Median Time to Outcome'],
        submittedByEntries.map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${convPct(d)}</td><td>${formatDuration(d.medianTimeToOutcome)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Appointment subtypes ----
    const apptSubtypeEntries = Object.entries(fd.appointmentSubtypeCounts || {}).sort((a, b) => b[1] - a[1]);
    const apptSubtypeSection = apptSubtypeEntries.length ? `
    <div class="section">
      <h2>📆 Appointment Types</h2>
      ${tableHtml(['Appointment Type', 'Count', '% of Appointments'],
        apptSubtypeEntries.map(([s, c]) => `<tr><td>${s}</td><td>${formatNumber(c)}</td><td>${fd.appointmentRequests > 0 ? ((c / fd.appointmentRequests) * 100).toFixed(1) : 0}%</td></tr>`).join(''))}
    </div>` : '';

    // ---- Clinical problem types & admin activity types ----
    const clinicalTypeEntries = Object.entries(fd.byClinicalProblemType || {}).sort((a, b) => b[1] - a[1]);
    const adminTypeEntries = Object.entries(fd.byAdminActivityType || {}).sort((a, b) => b[1] - a[1]);
    const requestMixSection = (clinicalTypeEntries.length || adminTypeEntries.length) ? `
    <div class="section">
      <h2>📚 Clinical vs Admin Mix</h2>
      ${clinicalTypeEntries.length ? `<h3>Clinical Problem Types</h3>${tableHtml(['Type', 'Count'], clinicalTypeEntries.slice(0, 25).map(([t, c]) => `<tr><td>${t}</td><td>${formatNumber(c)}</td></tr>`).join(''))}` : ''}
      ${adminTypeEntries.length ? `<h3>Admin Activity Types</h3>${tableHtml(['Type', 'Count'], adminTypeEntries.slice(0, 25).map(([t, c]) => `<tr><td>${t}</td><td>${formatNumber(c)}</td></tr>`).join(''))}` : ''}
    </div>` : '';

    // ---- Response preference ----
    const responsePrefEntries = Object.entries(fd.byResponsePreference || {}).filter(([k]) => k !== 'Unknown').sort((a, b) => b[1].total - a[1].total);
    const responsePrefSection = (avail.hasResponsePreference && responsePrefEntries.length) ? `
    <div class="section">
      <h2>📞 Response Preference</h2>
      ${tableHtml(['Preference', 'Requests', '% of Total', 'Appointment %'],
        responsePrefEntries.map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${convPct(d)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Staff workload (new format) ----
    const staffEntries = Object.entries(fd.byOutcomeRecordedBy || {}).sort((a, b) => b[1].total - a[1].total);
    const staffSection = (avail.hasOutcomeRecordedBy && staffEntries.length) ? `
    <div class="page-break"></div>
    <div class="section">
      <h2>👩‍⚕️ Staff Workload (Outcome Recorded By)</h2>
      ${tableHtml(['Staff Member', 'Outcomes', 'Appointment %', 'Advice %', 'Prescription %', 'Median Time'],
        staffEntries.slice(0, 30).map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${convPct(d)}</td><td>${d.total > 0 ? ((d.advice / d.total) * 100).toFixed(1) : 0}%</td><td>${d.total > 0 ? ((d.prescription / d.total) * 100).toFixed(1) : 0}%</td><td>${formatDuration(d.medianTimeToOutcome)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Equity: ethnicity ----
    const ethnicityEntries = Object.entries(fd.byEthnicityGroup || {}).sort((a, b) => b[1].total - a[1].total);
    const ethnicitySection = (avail.hasEthnicity && ethnicityEntries.length) ? `
    <div class="section">
      <h2>🌍 Ethnicity</h2>
      ${tableHtml(['Ethnicity Group', 'Requests', '% of Total', 'Appointment %', 'Timed Out %', 'Median Time'],
        ethnicityEntries.map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${convPct(d)}</td><td>${d.total > 0 ? ((d.timedOut / d.total) * 100).toFixed(1) : 0}%</td><td>${formatDuration(d.medianTimeToOutcome)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Equity: occupation ----
    const occupationEntries = Object.entries(fd.byOccupation || {}).sort((a, b) => b[1].total - a[1].total);
    const occupationSection = (avail.hasOccupation && occupationEntries.length) ? `
    <div class="section">
      <h2>💼 Occupation</h2>
      ${tableHtml(['Occupation', 'Requests', 'Appointment %'],
        occupationEntries.slice(0, 20).map(([s, d]) => `<tr><td>${s}</td><td>${formatNumber(d.total)}</td><td>${convPct(d)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Geography: postcode areas ----
    const postcodeEntries = Object.entries(fd.byPostcodeArea || {}).sort((a, b) => b[1].total - a[1].total);
    const postcodeSection = (avail.hasPostcode && postcodeEntries.length) ? `
    <div class="section">
      <h2>🗺️ Geographic Distribution</h2>
      ${tableHtml(['Postcode Area', 'Requests', '% of Total', 'Sectors'],
        postcodeEntries.map(([a, d]) => `<tr><td>${a}</td><td>${formatNumber(d.total)}</td><td>${pct(d.total)}</td><td>${formatNumber(d.sectorCount || 0)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Patient repeat contacts (new format) ----
    const ps = fd.patientStats;
    const patientSection = ps ? `
    <div class="section">
      <h2>🔁 Patient Repeat Contacts</h2>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Unique Patients</div><div class="kpi-value">${formatNumber(ps.uniquePatients)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Avg Contacts / Patient</div><div class="kpi-value">${formatNumber(ps.avgContactsPerPatient, 1)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Repeat Contacts (2+)</div><div class="kpi-value">${formatNumber(ps.repeatContacts)}</div></div>
        <div class="kpi-card"><div class="kpi-label">High Utilisers (5+)</div><div class="kpi-value">${formatNumber(ps.highUtilizers)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Super Utilisers (10+)</div><div class="kpi-value">${formatNumber(ps.superUtilizers)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Demand from Top 10%</div><div class="kpi-value">${formatPercent(ps.topDecileShare)}</div></div>
      </div>
      <h3>Contact Frequency Distribution</h3>
      ${tableHtml(['Contacts per Patient', 'Patients'], Object.entries(ps.distribution || {}).map(([b, c]) => `<tr><td>${b}</td><td>${formatNumber(c)}</td></tr>`).join(''))}
    </div>` : '';

    // ---- Timeliness detail ----
    const timelinessSection = `
    <div class="section">
      <h2>⏳ Timeliness Detail</h2>
      <div class="card">
        <div class="metric-row"><span class="metric-label">Median Time to Outcome</span><span class="metric-value">${formatDuration(fd.medianTimeToOutcome)}</span></div>
        <div class="metric-row"><span class="metric-label">90th Percentile Time to Outcome</span><span class="metric-value">${formatDuration(fd.p90TimeToOutcome)}</span></div>
        <div class="metric-row"><span class="metric-label">Median Lead Time (submission)</span><span class="metric-value">${formatDuration(fd.medianLeadTime)}</span></div>
      </div>
    </div>`;

    const extraSections = [
      demandSection, timelinessSection, prioritySection, categorySection,
      subtypeSection, submittedBySection, apptSubtypeSection, requestMixSection,
      responsePrefSection, staffSection, ethnicitySection, occupationSection,
      postcodeSection, patientSection,
    ].join('');

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SystmConnect Full Analysis Report</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f5f5f5; color: #1f2937; line-height: 1.6; }
    .container { max-width: 1200px; margin: 0 auto; padding: 40px 20px; background: white; }
    .header { background: linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%); color: white; padding: 40px; border-radius: 12px; margin-bottom: 40px; box-shadow: 0 10px 30px rgba(139, 92, 246, 0.2); }
    h1 { font-size: 32px; margin-bottom: 10px; font-weight: 700; }
    .meta { font-size: 14px; opacity: 0.9; }
    h2 { color: #1e293b; font-size: 22px; margin-top: 40px; margin-bottom: 20px; border-left: 4px solid #8b5cf6; padding-left: 15px; }
    h3 { color: #475569; font-size: 16px; margin-top: 20px; margin-bottom: 12px; font-weight: 600; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 15px; margin-bottom: 25px; }
    .kpi-card { background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%); border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .kpi-label { color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }
    .kpi-value { font-size: 28px; font-weight: bold; color: #8b5cf6; margin-top: 10px; }
    .kpi-sub { font-size: 12px; color: #999; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 13px; }
    th { background: #f3f4f6; padding: 12px 15px; text-align: left; font-weight: 600; border-bottom: 2px solid #e5e7eb; color: #374151; }
    td { padding: 10px 15px; border-bottom: 1px solid #e5e7eb; }
    tr:nth-child(even) { background: #f9fafb; }
    .card { background: #f8f9fa; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px; margin-bottom: 20px; }
    .metric-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #e5e7eb; }
    .metric-row:last-child { border-bottom: none; }
    .metric-label { color: #666; font-weight: 500; }
    .metric-value { font-weight: 700; color: #8b5cf6; }
    .text-small { font-size: 12px; color: #999; }
    .page-break { page-break-after: always; }
    @media print {
      body { background: white; }
      .container { padding: 0; }
      .page-break { page-break-after: always; margin: 40px 0; }
      h2 { page-break-after: avoid; }
      .kpi-grid { page-break-inside: avoid; }
      table { page-break-inside: avoid; }
    }
    .section { margin-bottom: 30px; }
    .warning { background: #fef3c7; border-left: 4px solid #f59e0b; padding: 12px; margin: 15px 0; border-radius: 4px; color: #92400e; font-size: 13px; }
    .success { background: #d1fae5; border-left: 4px solid #10b981; padding: 12px; margin: 15px 0; border-radius: 4px; color: #065f46; font-size: 13px; }
    .footer { margin-top: 60px; padding-top: 20px; border-top: 1px solid #e5e7eb; text-align: center; color: #999; font-size: 12px; }
    .trend { font-weight: 600; padding: 4px 8px; border-radius: 4px; font-size: 12px; display: inline-block; }
    .trend-up { background: #dcfce7; color: #166534; }
    .trend-down { background: #fee2e2; color: #991b1b; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>SystmConnect Analysis Report</h1>
      <div class="meta">Complete Dashboard Analysis | Generated ${new Date().toLocaleDateString('en-GB')} at ${new Date().toLocaleTimeString('en-GB')}</div>
      ${fd.dateRange?.min && fd.dateRange?.max ? `<div class="meta">Data range: ${fd.dateRange.min.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – ${fd.dateRange.max.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · ${formatNumber(total)} requests</div>` : ''}
    </div>

    <!-- OVERVIEW SECTION -->
    <div class="section">
      <h2>📊 Executive Summary</h2>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Total Requests</div>
          <div class="kpi-value">${formatNumber(filteredData.totalRequests)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Clinical</div>
          <div class="kpi-value">${formatNumber(filteredData.clinicalRequests)}</div>
          <div class="kpi-sub">${formatPercent(filteredData.totalRequests > 0 ? (filteredData.clinicalRequests / filteredData.totalRequests) * 100 : 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Admin</div>
          <div class="kpi-value">${formatNumber(filteredData.adminRequests)}</div>
          <div class="kpi-sub">${formatPercent(filteredData.totalRequests > 0 ? (filteredData.adminRequests / filteredData.totalRequests) * 100 : 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Completion Rate</div>
          <div class="kpi-value">${formatPercent(filteredData.completionRate)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Outcome Rate</div>
          <div class="kpi-value">${formatPercent(filteredData.outcomeRate)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Appointment Conv.</div>
          <div class="kpi-value">${formatPercent(filteredData.appointmentConversionRate)}</div>
        </div>
      </div>
    </div>

    <!-- PERFORMANCE METRICS -->
    <div class="section">
      <h2>â±ï¸ Performance Metrics</h2>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Median Lead Time</div>
          <div class="kpi-value">${formatDuration(filteredData.medianLeadTime)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Median Time to Outcome</div>
          <div class="kpi-value">${formatDuration(filteredData.medianTimeToOutcome)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Peak Day</div>
          <div class="kpi-value">${filteredData.peakDay?.day || '-'}</div>
          <div class="kpi-sub">${filteredData.peakDay ? formatNumber(filteredData.peakDay.count) + ' requests' : ''}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Peak Hour</div>
          <div class="kpi-value">${filteredData.peakHour ? filteredData.peakHour.hour + ':00' : '-'}</div>
          <div class="kpi-sub">${filteredData.peakHour ? formatNumber(filteredData.peakHour.count) + ' requests' : ''}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Weekend Share</div>
          <div class="kpi-value">${formatPercent(filteredData.weekendShare)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Avoided Appointments</div>
          <div class="kpi-value">${formatPercent(filteredData.avoidedAppointmentRate)}</div>
        </div>
      </div>
    </div>

    <!-- SLA COMPLIANCE -->
    <div class="section">
      <h2>✅ SLA Compliance</h2>
      <table>
        <thead>
          <tr>
            <th>Time Threshold</th>
            <th>% Within SLA</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.slaMetrics).map(([key, value]) => {
            const threshold = key.replace('within', '').replace('h', '');
            const status = value >= 80 ? '✓ Good' : value >= 60 ? '⚠ Fair' : '✗ Poor';
            return `<tr><td>≤ ${threshold} hours</td><td><strong>${formatPercent(value)}</strong></td><td>${status}</td></tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>

    <!-- OUTCOME DISTRIBUTION -->
    <div class="section">
      <h2>📋 Outcome Distribution</h2>
      <table>
        <thead>
          <tr>
            <th>Outcome Group</th>
            <th>Count</th>
            <th>Percentage</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.outcomeGroupCounts)
            .sort((a, b) => b[1] - a[1])
            .map(([group, count]) => {
              const pct = (count / filteredData.totalRequests) * 100;
              return `<tr><td>${group}</td><td>${formatNumber(count)}</td><td>${formatPercent(pct)}</td></tr>`;
            }).join('')}
        </tbody>
      </table>
    </div>

    <!-- QUALITY METRICS -->
    <div class="section">
      <h2>📊 Outcome Quality & Incompleteness</h2>
      <div class="card">
        <div class="metric-row">
          <span class="metric-label">Timed Out / No Response Rate</span>
          <span class="metric-value">${formatPercent(filteredData.timedOutRate)}</span>
        </div>
        <div class="metric-row">
          <span class="metric-label">Inappropriate / Rejected Rate</span>
          <span class="metric-value">${formatPercent(filteredData.inappropriateRate)}</span>
        </div>
        <div class="metric-row">
          <span class="metric-label">Signposting / Redirect Rate</span>
          <span class="metric-value">${formatPercent(filteredData.signpostingRate)}</span>
        </div>
        <div class="metric-row">
          <span class="metric-label">Prescription / Medication Rate</span>
          <span class="metric-value">${formatPercent(filteredData.prescriptionRate)}</span>
        </div>
        <div class="metric-row">
          <span class="metric-label">Advice / Self-care Rate</span>
          <span class="metric-value">${formatPercent(filteredData.adviceRate)}</span>
        </div>
      </div>
    </div>

    <!-- CHANNEL EFFICIENCY -->
    <div class="section">
      <h2>🔄 Channel Efficiency</h2>
      <h3>By Access Method</h3>
      <table>
        <thead>
          <tr>
            <th>Access Method</th>
            <th>Total Requests</th>
            <th>Appointments</th>
            <th>Conversion Rate</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.byAccessMethod)
            .sort((a, b) => b[1].total - a[1].total)
            .map(([method, data]) => {
              const conv = data.total > 0 ? ((data.appointments / data.total) * 100).toFixed(1) : 0;
              return `<tr><td>${method}</td><td>${formatNumber(data.total)}</td><td>${formatNumber(data.appointments)}</td><td>${conv}%</td></tr>`;
            }).join('')}
        </tbody>
      </table>

      <h3>By Submission Source</h3>
      <table>
        <thead>
          <tr>
            <th>Submission Source</th>
            <th>Total Requests</th>
            <th>Appointments</th>
            <th>Conversion Rate</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.bySubmissionSource)
            .sort((a, b) => b[1].total - a[1].total)
            .map(([source, data]) => {
              const conv = data.total > 0 ? ((data.appointments / data.total) * 100).toFixed(1) : 0;
              return `<tr><td>${source}</td><td>${formatNumber(data.total)}</td><td>${formatNumber(data.appointments)}</td><td>${conv}%</td></tr>`;
            }).join('')}
        </tbody>
      </table>
    </div>

    <div class="page-break"></div>

    <!-- TOP OUTCOMES -->
    ${filteredData.topOutcomes.length > 0 ? `
    <div class="section">
      <h2>🎯 Top Outcomes</h2>
      <table>
        <thead>
          <tr>
            <th>Outcome</th>
            <th>Count</th>
            <th>Percentage</th>
          </tr>
        </thead>
        <tbody>
          ${filteredData.topOutcomes.slice(0, 15).map(([outcome, count]) => {
            const pct = (count / filteredData.totalRequests) * 100;
            return `<tr><td>${outcome}</td><td>${formatNumber(count)}</td><td>${formatPercent(pct)}</td></tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    ` : ''}

    <!-- DEMOGRAPHICS -->
    <div class="section">
      <h2>👥 Demographics Analysis</h2>
      <h3>By Age Band</h3>
      <table>
        <thead>
          <tr>
            <th>Age Band</th>
            <th>Total Requests</th>
            <th>Appointments</th>
            <th>Timed Out</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.byAgeBand)
            .map(([band, data]) => {
              return `<tr><td>${band}</td><td>${formatNumber(data.total)}</td><td>${formatNumber(data.appointments)}</td><td>${formatNumber(data.timedOut)}</td></tr>`;
            }).join('')}
        </tbody>
      </table>

      <h3>By Sex</h3>
      <table>
        <thead>
          <tr>
            <th>Sex</th>
            <th>Total Requests</th>
            <th>Appointments</th>
            <th>Conversion Rate</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(filteredData.bySex)
            .map(([sex, data]) => {
              const conv = data.total > 0 ? ((data.appointments / data.total) * 100).toFixed(1) : 0;
              return `<tr><td>${sex}</td><td>${formatNumber(data.total)}</td><td>${formatNumber(data.appointments)}</td><td>${conv}%</td></tr>`;
            }).join('')}
        </tbody>
      </table>
    </div>
    ${extraSections}

    <!-- FOOTER -->
    <div class="footer">
      <p>This comprehensive report was automatically generated by CAIP Analytics. All data is current as of the report generation date.</p>
      <p style="margin-top: 10px; opacity: 0.7;">For support or questions, contact your system administrator.</p>
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `SystmConnect-Complete-Report-${baseDate}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    trackExport('systmconnect_comprehensive_html_report', 'html');
  }, [filteredData]);

  // Generate forecast for clinical requests by day of week
  const generateForecast = useCallback(() => {
    if (!data?.rows) return null;

    const clinicalRows = data.rows.filter(r => r.type === 'Clinical');
    if (clinicalRows.length < 7) return null;

    // Group by day of week
    const byDay = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: [], Sunday: [] };
    clinicalRows.forEach(row => {
      if (row.dow) byDay[row.dow].push(1);
    });

    // Calculate averages by day
    const dayAverages = {};
    const dayTrends = {};
    DAYS_ORDER.forEach(day => {
      const count = byDay[day].length;
      dayAverages[day] = Math.round(count / (clinicalRows.length > 0 ? Math.ceil(clinicalRows.length / 7) : 1));
      dayTrends[day] = count;
    });

    // Calculate trend (comparing first half vs second half)
    const midpoint = Math.floor(clinicalRows.length / 2);
    const firstHalf = clinicalRows.slice(0, midpoint);
    const secondHalf = clinicalRows.slice(midpoint);
    const firstHalfAvg = firstHalf.length / (Math.ceil(firstHalf.length / 7) || 1);
    const secondHalfAvg = secondHalf.length / (Math.ceil(secondHalf.length / 7) || 1);
    const trendDirection = secondHalfAvg > firstHalfAvg ? 'increasing' : 'decreasing';
    const trendPercent = ((secondHalfAvg - firstHalfAvg) / firstHalfAvg * 100).toFixed(1);

    return { dayAverages, trendDirection, trendPercent, totalDays: clinicalRows.length };
  }, [data?.rows]);

  const forecast = useMemo(() => generateForecast(), [generateForecast]);

  // Export Audit & QIP detailed data
  const exportAuditQIP = useCallback(() => {
    if (!data?.rows) return;

    const headers = ['Date', 'Day of Week', 'Type', 'Outcome', 'Same-Day Completion', 'Non-F2F', 'Time to Process (mins)', 'Outcome Category'];
    const rows = data.rows.map(row => {
      const sameDayCompletion = (row.timeToOutcomeMinutes !== null && row.timeToOutcomeMinutes <= 1440) ? 'Yes' : 'No'; // 1440 mins = 1 day
      const nonF2F = (row.accessMethod && ['Online', 'Phone', 'Email'].includes(row.accessMethod)) ? 'Yes' : 'No';
      const timeToProcess = row.timeToOutcomeMinutes !== null ? row.timeToOutcomeMinutes : '';
      const category = row.type === 'Clinical' ? (row.clinicalProblemType || 'Other') : (row.adminActivityType || 'Other');

      return [
        row.submittedDt ? row.submittedDt.toISOString().split('T')[0] : '',
        row.dow || '',
        row.type || '',
        row.outcomeGroup || '',
        sameDayCompletion,
        nonF2F,
        timeToProcess,
        category,
      ];
    });

    downloadCSV(
      `QIP-Audit-Export-${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      rows
    );
    trackExport('systmconnect_audit_qip_export', 'csv');
  }, [data?.rows]);

  // Export forecast data
  const exportForecast = useCallback(() => {
    if (!forecast) return;

    const headers = ['Day of Week', 'Forecasted Clinical Requests', 'Historical Data Points'];
    const rows = DAYS_ORDER.map(day => [
      day,
      forecast.dayAverages[day],
      forecast.dayTrends[day],
    ]);

    rows.push(['', '', '']);
    rows.push(['Trend Analysis', '', '']);
    rows.push(['Direction', `${forecast.trendDirection} by ${forecast.trendPercent}%`, '']);
    rows.push(['Based on', `${forecast.totalDays} requests analyzed`, '']);

    downloadCSV(
      `Clinical-Forecast-${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      rows
    );
    trackExport('systmconnect_forecast_export', 'csv');
  }, [forecast]);

  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 border-2 border-blue-300">
        <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
          <Download size={20} className="text-blue-600" />
          Complete Dashboard Report
        </h3>
        <p className="text-sm text-slate-600 mb-4">
          Export the entire SystmConnect dashboard as an interactive HTML report. Perfect for sharing with stakeholders, printing, or archiving.
        </p>
        <button
          onClick={generateComprehensiveHTMLReport}
          className="w-full p-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-semibold rounded-lg hover:shadow-lg transition-all hover:scale-105"
        >
          <Download size={20} className="inline mr-2" />
          Download Full Report as HTML
        </button>
        <p className="text-xs text-slate-500 mt-3 text-center">
          Includes all sections: overview, performance, SLA compliance, outcomes, quality metrics, channel efficiency, and demographics
        </p>
      </Card>

      <Card className="bg-amber-50 border-2 border-amber-300">
        <h3 className="font-bold text-amber-900 mb-3 flex items-center gap-2">
          <FileText size={18} className="text-amber-600" />
          Audit & QIP Export
        </h3>
        <p className="text-sm text-amber-800 mb-4">
          Detailed transaction-level export with calculated metrics. Includes date, type, outcome, same-day completion, non-F2F indicator, and time to process for QIP and audit purposes.
        </p>
        <button
          onClick={exportAuditQIP}
          className="w-full p-3 bg-amber-600 text-white font-semibold rounded-lg hover:bg-amber-700 transition-colors flex items-center justify-center gap-2"
        >
          <Download size={18} />
          Export Audit Data (CSV)
        </button>
      </Card>

      {forecast && (
        <Card className="bg-green-50 border-2 border-green-300">
          <h3 className="font-bold text-green-900 mb-3 flex items-center gap-2">
            <TrendingUp size={18} className="text-green-600" />
            Clinical Request Forecast
          </h3>
          <div className="mb-4 space-y-2">
            <p className="text-sm text-green-800">
              Forecasted weekly clinical requests by day of week based on {forecast.totalDays} requests analyzed.
            </p>
            <div className="p-3 bg-white rounded border border-green-200">
              <p className="text-xs text-green-700 mb-2"><strong>Trend:</strong> {forecast.trendDirection} ({forecast.trendPercent}% change)</p>
              <div className="grid grid-cols-4 gap-2">
                {DAYS_ORDER.map(day => (
                  <div key={day} className="bg-green-100 p-2 rounded text-center">
                    <p className="text-xs font-semibold text-green-900">{day.slice(0, 3)}</p>
                    <p className="text-lg font-bold text-green-700">{forecast.dayAverages[day]}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <button
            onClick={exportForecast}
            className="w-full p-3 bg-green-600 text-white font-semibold rounded-lg hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
          >
            <Download size={18} />
            Export Forecast (CSV)
          </button>
        </Card>
      )}

      <Card>
        <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
          <Download size={18} className="text-purple-600" />
          Summary Data Exports
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            onClick={exportDailyVolumes}
            className="p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors text-left"
          >
            <FileText size={24} className="text-purple-600 mb-2" />
            <p className="font-medium text-slate-700">Daily Volumes</p>
            <p className="text-xs text-slate-500">CSV export of daily request counts</p>
          </button>
          <button
            onClick={exportOutcomeGroups}
            className="p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors text-left"
          >
            <FileText size={24} className="text-purple-600 mb-2" />
            <p className="font-medium text-slate-700">Outcome Groups</p>
            <p className="text-xs text-slate-500">Summary of outcome distributions</p>
          </button>
          <button
            onClick={exportSLASummary}
            className="p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors text-left"
          >
            <FileText size={24} className="text-purple-600 mb-2" />
            <p className="font-medium text-slate-700">SLA Summary</p>
            <p className="text-xs text-slate-500">Time to outcome SLA metrics</p>
          </button>
          <button
            onClick={downloadOutcomeMapping}
            className="p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors text-left"
          >
            <Settings size={24} className="text-purple-600 mb-2" />
            <p className="font-medium text-slate-700">Outcome Mapping</p>
            <p className="text-xs text-slate-500">JSON config for outcome groups</p>
          </button>
        </div>
      </Card>
    </div>
  );
};

// Main Component
export default function SystmConnectAnalysis({ data, dataQuality, onReset }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [filters, setFilters] = useState({});
  const [listSize, setListSize] = useState(null);

  // Track filter usage
  const handleFilterChange = useCallback((newFilters) => {
    setFilters(newFilters);
    const activeFilters = Object.entries(newFilters).filter(([, v]) => v && v !== 'All').map(([k]) => k);
    if (activeFilters.length > 0) {
      trackEvent('systmconnect_filter_applied', { filters: activeFilters.join(',') });
    }
  }, []);

  // Filter rows based on current filters
  const filteredRows = useMemo(() => {
    if (!data?.rows) return [];

    return data.rows.filter(row => {
      // Date range
      if (filters.dateFrom && row.submittedDt) {
        const fromDate = new Date(filters.dateFrom);
        if (row.submittedDt < fromDate) return false;
      }
      if (filters.dateTo && row.submittedDt) {
        const toDate = new Date(filters.dateTo);
        toDate.setHours(23, 59, 59);
        if (row.submittedDt > toDate) return false;
      }

      // Type
      if (filters.type && filters.type !== 'All' && row.type !== filters.type) return false;

      // Access Method
      if (filters.accessMethod && filters.accessMethod !== 'All' && row.accessMethod !== filters.accessMethod) return false;

      // Submission Source
      if (filters.submissionSource && filters.submissionSource !== 'All' && row.submissionSource !== filters.submissionSource) return false;

      // Outcome Group
      if (filters.outcomeGroup && filters.outcomeGroup !== 'All' && row.outcomeGroup !== filters.outcomeGroup) return false;

      // Sex
      if (filters.sex && filters.sex !== 'All' && row.sex !== filters.sex) return false;

      // Age Band
      if (filters.ageBand && filters.ageBand !== 'All' && row.ageBand !== filters.ageBand) return false;

      // Day Type
      if (filters.dayType === 'Weekday' && row.isWeekend) return false;
      if (filters.dayType === 'Weekend' && !row.isWeekend) return false;

      // New reporting-format filters
      if (filters.priority && filters.priority !== 'All' && row.priority !== filters.priority) return false;
      if (filters.category && filters.category !== 'All' && row.category !== filters.category) return false;
      if (filters.submittedBy && filters.submittedBy !== 'All' && row.submittedBy !== filters.submittedBy) return false;
      if (filters.requestSubtype && filters.requestSubtype !== 'All' && row.requestSubtype !== filters.requestSubtype) return false;
      if (filters.outcomeRecordedBy && filters.outcomeRecordedBy !== 'All' && row.outcomeRecordedBy !== filters.outcomeRecordedBy) return false;
      if (filters.ethnicityGroup && filters.ethnicityGroup !== 'All' && row.ethnicityGroup !== filters.ethnicityGroup) return false;

      return true;
    });
  }, [data?.rows, filters]);

  // Recompute analytics for filtered rows. Delegate to the analyzer so all
  // new format aggregations (priority, category, staff, patient stats, equity)
  // are included automatically when the underlying data supports them.
  const filteredData = useMemo(() => {
    if (!filteredRows.length) return data?.analyzed || {};
    const analyzed = analyzeSystmConnectData(filteredRows, listSize);
    return analyzed || data?.analyzed || {};
  }, [filteredRows, data?.analyzed, listSize]);

  // Calculate data span (used to gate min-days-dependent tabs)
  const dataSpanDays = useMemo(() => {
    const dateKeys = Object.keys(filteredData.byDate || {});
    if (dateKeys.length < 2) return 0;
    const min = new Date(dateKeys.sort()[0]);
    const max = new Date(dateKeys.sort()[dateKeys.length - 1]);
    return Math.ceil((max - min) / (1000 * 60 * 60 * 24)) + 1;
  }, [filteredData.byDate]);

  const availableTabs = useMemo(() => {
    return TABS.map(tab => {
      const insufficientData = tab.minDays && dataSpanDays < tab.minDays;
      const disabledReason = insufficientData
        ? `Requires ${tab.minDays} days of data (you have ${dataSpanDays})`
        : null;

      return {
        ...tab,
        disabled: !!insufficientData,
        disabledReason,
      };
    });
  }, [dataSpanDays]);

  // Date range text
  const dateRangeText = useMemo(() => {
    const min = data?.analyzed?.dateRange?.min;
    const max = data?.analyzed?.dateRange?.max;
    if (!min || !max) return '';
    return `${min.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} - ${max.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }, [data?.analyzed?.dateRange]);

  return (
    <div className="space-y-4">
      <Instructions />

      <FilterPanel
        data={data?.analyzed || {}}
        filters={filters}
        setFilters={handleFilterChange}
        listSize={listSize}
        setListSize={setListSize}
      />

      {/* Summary bar */}
      <div className="flex items-center justify-between text-sm text-slate-600 mb-2">
        <span>
          Showing {formatNumber(filteredRows.length)} of {formatNumber(data?.rows?.length || 0)} requests
          {dateRangeText && ` | ${dateRangeText}`}
        </span>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {availableTabs.map(tab => (
          <div key={tab.id} className="relative group">
            <button
              onClick={() => {
                if (!tab.disabled) {
                  setActiveTab(tab.id);
                  trackTabView('systmconnect', tab.id);
                }
              }}
              disabled={tab.disabled}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
                tab.disabled
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                  : activeTab === tab.id
                  ? 'bg-purple-600 text-white shadow-md'
                  : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
            {tab.disabled && tab.disabledReason && (
              <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs px-2 py-1 rounded whitespace-nowrap pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-50">
                {tab.disabledReason}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Tab Content - consolidated 10-tab layout */}
      {activeTab === 'overview' && <OverviewTab data={data} filteredData={filteredData} />}
      {activeTab === 'demand' && <DemandTab filteredData={filteredData} />}
      {activeTab === 'outcomes' && <OutcomesAndQualityTab filteredData={filteredData} data={data} />}
      {activeTab === 'timeliness' && <TimelinessTab filteredData={filteredData} />}
      {activeTab === 'trends' && <TrendsAndOperationsTab data={data} filteredData={filteredData} />}
      {activeTab === 'equity' && <EquityTab filteredData={filteredData} />}
      {activeTab === 'staff' && <StaffAndChannelTab filteredData={filteredData} />}
      {activeTab === 'capacity' && <CapacityAndForecastingTab data={data} filteredData={filteredData} />}
      {activeTab === 'data-quality' && <DataQualityTab dataQuality={dataQuality} filteredData={filteredData} />}
      {activeTab === 'exports' && <ExportsTab data={data} filteredData={filteredData} />}
    </div>
  );
}
