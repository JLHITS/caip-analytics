import React, { useEffect, useMemo, useState } from 'react';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Info,
  Minus,
  SlidersHorizontal,
  Table2,
  TrendingUp,
  Users,
} from 'lucide-react';
import Card from './ui/Card';
import MetricCard from './ui/MetricCard';
import WorkforceComparisonTable from './workforce/WorkforceComparisonTable';

import {
  ROLE_GROUPS,
  ROLE_LABELS,
  ROLE_GROUP_ORDER,
  CLINICAL_ROLE_GROUPS,
  GP_ROLE_GROUPS,
  DEFAULT_APPOINTMENTS_PER_WTE_DAY,
} from '../utils/workforceSchema';
import {
  buildRoleTotals,
  calculateWorkforceTotals,
  calculateDerivedWorkforceMetrics,
  calculateFragilityFlags,
  calculateWorkforceDemandMetrics,
  calculateCapacityModel,
  calculateCapacityPressureScore,
  calculateWorkforceBenchmark,
  comparePatientsPerWte,
  PATIENTS_PER_WTE_NEUTRAL_TOLERANCE,
} from '../utils/workforceMetrics';
import { loadWorkforceDefinitions } from '../data/dataLoader';
import { loadWorkforceDataSet } from '../data/supplementalDataRepository';
import { commonOptions, donutOptions } from '../constants/chartConfigs';
import { NHS_BLUE, NHS_GREEN, NHS_AMBER, NHS_RED, NHS_GREY, NHS_AQUA } from '../constants/colors';
import { getDaysInMonth } from '../utils/demandCapacityMetrics';
import { getCompetitionRank } from '../utils/rankingUtils';

const TAB_OPTIONS = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'capacity', label: 'Capacity & Utilisation', icon: SlidersHorizontal },
  { id: 'breakdown', label: 'Breakdown', icon: Table2 },
  { id: 'compare', label: 'Compare', icon: Users },
  { id: 'demand', label: 'Workforce vs Demand', icon: TrendingUp },
  { id: 'risk', label: 'Risk & Planning', icon: AlertTriangle },
];

const formatNumber = (value, decimals = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  if (decimals === 0) return Math.round(value).toLocaleString();
  return Number(value).toFixed(decimals);
};

const formatPercent = (value, decimals = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return `${value.toFixed(decimals)}%`;
};

const formatRatio = (value) => {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return `${value.toFixed(2)}:1`;
};

const normalisePcnIdentity = (value) => {
  const normalised = String(value || '').trim().toLowerCase();
  return ['', 'na', 'n/a', 'unaligned', 'unmapped'].includes(normalised) ? '' : normalised;
};

const PatientsPerWteIndicator = ({ comparison }) => {
  if (comparison.status === 'unavailable') {
    return <span className="text-[11px] text-slate-400">Not comparable</span>;
  }

  const config = {
    good: {
      Icon: ArrowDown,
      className: 'border-green-200 bg-green-50 text-green-700',
      label: `${Math.abs(comparison.differencePct).toFixed(0)}% lower`,
    },
    neutral: {
      Icon: Minus,
      className: 'border-slate-400 bg-white text-slate-950',
      label: `Within ±${PATIENTS_PER_WTE_NEUTRAL_TOLERANCE * 100}%`,
    },
    bad: {
      Icon: ArrowUp,
      className: 'border-red-200 bg-red-50 text-red-700',
      label: `${Math.abs(comparison.differencePct).toFixed(0)}% higher`,
    },
  }[comparison.status];
  const Icon = config.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${config.className}`}
      title={`Neutral range: ${formatNumber(comparison.lowerBound, 0)} to ${formatNumber(comparison.upperBound, 0)} patients per WTE`}
    >
      <Icon size={12} />
      {config.label}
    </span>
  );
};

const BenchmarkComparisonCell = ({ benchmark, comparison }) => (
  <div className="flex flex-col items-end gap-1">
    <span className="font-mono text-slate-700">
      {benchmark !== null && benchmark !== undefined ? formatNumber(benchmark, 0) : 'N/A'}
    </span>
    {benchmark !== null && benchmark !== undefined && (
      <PatientsPerWteIndicator comparison={comparison} />
    )}
  </div>
);

/**
 * National Spectrum Visualizer - Shows where a practice sits on the national workforce spectrum
 * For patients per WTE metrics, lower is better (more capacity per patient)
 * Purple=lowest (best) → Red=highest (worst)
 */
const WorkforceSpectrumVisualizer = ({ value, allValues, label, rank, total, isLowerBetter = true }) => {
  const sortedValues = [...allValues].filter(v => v > 0).sort((a, b) => a - b);
  const belowCount = sortedValues.filter(v => v < value).length;
  const percentile = sortedValues.length > 0 ? (belowCount / sortedValues.length) * 100 : 50;

  // Rainbow gradient: Purple (lowest/best) → Red (highest/worst) for patients per WTE
  const gradientStops = [
    { pos: 0, color: '#a855f7' },    // Purple - lowest (best)
    { pos: 8, color: '#8b5cf6' },    // Violet
    { pos: 15, color: '#3b82f6' },   // Blue
    { pos: 25, color: '#06b6d4' },   // Cyan
    { pos: 35, color: '#14b8a6' },   // Teal
    { pos: 45, color: '#22c55e' },   // Green
    { pos: 55, color: '#84cc16' },   // Lime
    { pos: 70, color: '#f59e0b' },   // Amber
    { pos: 85, color: '#ea580c' },   // Orange
    { pos: 100, color: '#dc2626' },  // Red - highest (worst)
  ];

  // Get color at percentile
  const getColorAtPercentile = (pct) => {
    for (let i = gradientStops.length - 1; i >= 0; i--) {
      if (pct >= gradientStops[i].pos) {
        return gradientStops[i].color;
      }
    }
    return gradientStops[0].color;
  };

  const markerColor = getColorAtPercentile(percentile);

  // Get percentile values for markers
  const getPercentileValue = (p) => {
    const idx = Math.floor((p / 100) * (sortedValues.length - 1));
    return sortedValues[idx] || 0;
  };

  const p25 = getPercentileValue(25);
  const p50 = getPercentileValue(50);
  const p75 = getPercentileValue(75);

  return (
    <div className="p-5 bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl border border-slate-200">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-semibold text-slate-700">{label}</h4>
        <div className="text-right">
          <span className="text-2xl font-bold" style={{ color: markerColor }}>
            {formatNumber(value, 0)}
          </span>
          {rank && total && (
            <p className="text-xs text-slate-500">Rank #{rank} of {total.toLocaleString()}</p>
          )}
        </div>
      </div>

      {/* Spectrum Bar */}
      <div className="relative mt-4 mb-6">
        <div
          className="h-4 rounded-full shadow-inner overflow-hidden"
          style={{
            background: `linear-gradient(to right, ${gradientStops.map(s => `${s.color} ${s.pos}%`).join(', ')})`
          }}
        />

        {/* Marker for practice position */}
        <div
          className="absolute top-1/2 -translate-y-1/2 transition-all duration-500"
          style={{ left: `${Math.max(2, Math.min(98, percentile))}%` }}
        >
          <div className="relative">
            <div
              className="w-6 h-6 -ml-3 rounded-full border-4 border-white shadow-lg"
              style={{ backgroundColor: markerColor }}
            />
            <div
              className="absolute left-1/2 -translate-x-1/2 -bottom-2 w-0 h-0"
              style={{
                borderLeft: '6px solid transparent',
                borderRight: '6px solid transparent',
                borderTop: `8px solid ${markerColor}`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Percentile markers */}
      <div className="flex justify-between text-[10px] text-slate-400 px-1">
        <span>{isLowerBetter ? 'Best (lowest)' : 'Lowest'}</span>
        <span>p25: {formatNumber(p25, 0)}</span>
        <span>Median: {formatNumber(p50, 0)}</span>
        <span>p75: {formatNumber(p75, 0)}</span>
        <span>{isLowerBetter ? 'Worst (highest)' : 'Highest'}</span>
      </div>
    </div>
  );
};

const buildDefinitionTooltip = (definitions, columns = []) => {
  if (!definitions?.byColumn || columns.length === 0) return null;
  const lines = columns
    .map((column) => {
      const entry = definitions.byColumn[column];
      if (!entry) return column;
      const details = entry.description || entry.label || '';
      return details ? `${column}: ${details}` : column;
    })
    .filter(Boolean);
  return lines.length > 0 ? lines.join(' | ') : null;
};

// Calculate percentile position
const calculatePercentile = (value, allValues) => {
  if (value == null || !allValues?.length) return null;
  const sorted = [...allValues].filter(v => v != null && !isNaN(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const below = sorted.filter(v => v < value).length;
  return Math.round((below / sorted.length) * 100);
};

const NationalWorkforce = ({
  selectedPractice,
  selectedMonth,
  appointmentData,
  telephonyData,
  ocData,
  onLoadingChange,
  onDataLoaded,
  onMetricsChange,
  nationalWorkforceArrays = {},
  retryToken = 0,
}) => {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [workforceData, setWorkforceData] = useState(null);
  const [workforceLoadResult, setWorkforceLoadResult] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [workforceRetry, setWorkforceRetry] = useState(0);
  const [definitions, setDefinitions] = useState(null);
  const [definitionsLoading, setDefinitionsLoading] = useState(false);
  const [definitionsError, setDefinitionsError] = useState(null);
  const [dictionaryRetry, setDictionaryRetry] = useState(0);
  const [showDictionary, setShowDictionary] = useState(false);
  const [showComparisonAverages, setShowComparisonAverages] = useState(false);
  const [dictionaryFilter, setDictionaryFilter] = useState('');
  const [breakdownSort, setBreakdownSort] = useState({ field: 'wte', direction: 'desc' });
  const [breakdownFilter, setBreakdownFilter] = useState('');
  const workforceLoadGenerationRef = React.useRef(0);
  const definitionsLoadGenerationRef = React.useRef(0);
  const onLoadingChangeRef = React.useRef(onLoadingChange);
  const onDataLoadedRef = React.useRef(onDataLoaded);
  const [assumptions, setAssumptions] = useState(() => {
    // Try to load saved config from localStorage
    if (selectedPractice?.odsCode) {
      try {
        const saved = localStorage.getItem(`caip-capacity-${selectedPractice.odsCode}`);
        if (saved) return JSON.parse(saved);
      } catch { /* ignore */ }
    }
    return {
      workingDaysPerMonth: null, // null = auto-calculate
      appointmentsPerDay: { ...DEFAULT_APPOINTMENTS_PER_WTE_DAY },
    };
  });

  // autoWorkingDays and effectiveWorkingDays defined after effectiveMonth (below)

  useEffect(() => {
    onLoadingChangeRef.current = onLoadingChange;
    onDataLoadedRef.current = onDataLoaded;
  }, [onLoadingChange, onDataLoaded]);

  // Load capacity config when practice changes
  useEffect(() => {
    if (!selectedPractice?.odsCode) return;
    try {
      const saved = localStorage.getItem(`caip-capacity-${selectedPractice.odsCode}`);
      if (saved) {
        setAssumptions(JSON.parse(saved));
      } else {
        setAssumptions({
          workingDaysPerMonth: null,
          appointmentsPerDay: { ...DEFAULT_APPOINTMENTS_PER_WTE_DAY },
        });
      }
    } catch {
      setAssumptions({
        workingDaysPerMonth: null,
        appointmentsPerDay: { ...DEFAULT_APPOINTMENTS_PER_WTE_DAY },
      });
    }
  }, [selectedPractice?.odsCode]);

  // Save capacity config to localStorage when assumptions change
  useEffect(() => {
    if (!selectedPractice?.odsCode) return;
    try {
      localStorage.setItem(`caip-capacity-${selectedPractice.odsCode}`, JSON.stringify(assumptions));
    } catch { /* ignore */ }
  }, [assumptions, selectedPractice?.odsCode]);

  // Load exactly one v2 workforce snapshot for the selected month. If that
  // month is not published, the repository deterministically returns latest.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const generation = ++workforceLoadGenerationRef.current;
    const isCurrent = () => (
      !signal.aborted && generation === workforceLoadGenerationRef.current
    );

    const loadSelectedMonth = async () => {
      setLoading(true);
      setLoadError(null);
      setWorkforceData(null);
      setWorkforceLoadResult(null);
      onLoadingChangeRef.current?.(true);
      onDataLoadedRef.current?.({}, {
        requestedMonth: selectedMonth || null,
        effectiveMonth: null,
        fallback: false,
        gaps: [],
      });

      try {
        const result = await loadWorkforceDataSet({
          month: selectedMonth || undefined,
          signal,
        });
        if (!isCurrent()) return;

        const dataByMonth = result.dataByMonth || {};
        setWorkforceLoadResult(result);
        setWorkforceData(dataByMonth);
        onDataLoadedRef.current?.(dataByMonth, {
          requestedMonth: result.requestedMonth,
          effectiveMonth: result.effectiveMonth,
          fallback: result.fallback,
          gaps: result.gaps || [],
        });

        const effectiveData = result.effectiveMonth
          ? dataByMonth[result.effectiveMonth]
          : null;
        if (!effectiveData || result.gaps?.length > 0) {
          const gap = result.gaps?.[0];
          const error = new Error(
            gap?.error?.message
            || `No workforce snapshot is available for ${result.effectiveMonth || selectedMonth}`,
          );
          error.code = gap?.error?.code || 'workforce-snapshot-unavailable';
          setLoadError(error);
        }
      } catch (error) {
        if (error?.name === 'AbortError' || !isCurrent()) return;
        console.error('Error loading workforce data:', error);
        setWorkforceLoadResult(null);
        setWorkforceData(null);
        setLoadError(error);
        onDataLoadedRef.current?.({}, {
          requestedMonth: selectedMonth || null,
          effectiveMonth: null,
          fallback: false,
          gaps: [{
            dataset: 'workforce',
            label: selectedMonth || '',
            error: { message: error.message || 'Workforce data could not be loaded' },
          }],
        });
      } finally {
        if (isCurrent()) {
          setLoading(false);
          onLoadingChangeRef.current?.(false);
        }
      }
    };

    loadSelectedMonth();
    return () => {
      controller.abort();
    };
  }, [selectedMonth, workforceRetry, retryToken]);

  // The dictionary is optional supporting material. Keep it off the critical
  // data path and request the preprocessed JSON only when the panel is opened.
  useEffect(() => {
    if (!showDictionary || definitions) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const generation = ++definitionsLoadGenerationRef.current;
    const isCurrent = () => (
      !signal.aborted && generation === definitionsLoadGenerationRef.current
    );

    const loadDictionary = async () => {
      setDefinitionsLoading(true);
      setDefinitionsError(null);
      try {
        const loadedDefinitions = await loadWorkforceDefinitions({ signal });
        if (!loadedDefinitions) {
          throw new Error('The workforce data dictionary is currently unavailable.');
        }
        if (!isCurrent()) return;
        setDefinitions(loadedDefinitions);
      } catch (error) {
        if (error?.name === 'AbortError' || !isCurrent()) return;
        console.error('Error loading workforce definitions:', error);
        setDefinitionsError(error);
      } finally {
        if (isCurrent()) setDefinitionsLoading(false);
      }
    };

    loadDictionary();
    return () => {
      controller.abort();
    };
  }, [showDictionary, definitions, dictionaryRetry]);

  const effectiveMonth = workforceLoadResult?.effectiveMonth || null;
  const requestedWorkforceMonth = workforceLoadResult?.requestedMonth || null;
  const monthMismatch = Boolean(
    effectiveMonth
    && (
      (selectedMonth && effectiveMonth !== selectedMonth)
      || (requestedWorkforceMonth && requestedWorkforceMonth !== effectiveMonth)
    )
  );

  // Auto-calculate working days from selected month
  const autoWorkingDays = useMemo(() => {
    return getDaysInMonth(selectedMonth || effectiveMonth) || 21;
  }, [selectedMonth, effectiveMonth]);

  const effectiveWorkingDays = assumptions.workingDaysPerMonth ?? autoWorkingDays;

  const monthData = effectiveMonth ? workforceData?.[effectiveMonth] : null;

  const practiceData = useMemo(() => {
    if (!selectedPractice || !monthData?.practices) return null;
    return monthData.practices.find((practice) => practice.odsCode === selectedPractice.odsCode) || null;
  }, [selectedPractice, monthData]);

  const roleTotals = useMemo(() => (
    buildRoleTotals(practiceData?.workforce?.records || [])
  ), [practiceData]);

  const totals = useMemo(() => (
    practiceData?.workforce?.totals
      ? calculateWorkforceTotals(roleTotals, {
        arrsOtherWte: practiceData.workforce.totals.arrsOtherWte,
        arrsOtherHeadcount: practiceData.workforce.totals.arrsOtherHeadcount,
      })
      : calculateWorkforceTotals(roleTotals)
  ), [practiceData, roleTotals]);

  const derivedMetrics = useMemo(() => (
    calculateDerivedWorkforceMetrics(totals, practiceData?.listSize || 0)
  ), [totals, practiceData]);

  const pcnPractices = useMemo(() => {
    if (!monthData?.practices || !practiceData) return [];

    const pcnCode = normalisePcnIdentity(practiceData.pcnCode || selectedPractice?.pcnCode);
    const pcnName = normalisePcnIdentity(practiceData.pcnName || selectedPractice?.pcnName);

    if (pcnCode) {
      return monthData.practices.filter(
        (practice) => normalisePcnIdentity(practice.pcnCode) === pcnCode
      );
    }

    if (pcnName) {
      return monthData.practices.filter(
        (practice) => normalisePcnIdentity(practice.pcnName) === pcnName
      );
    }

    return [];
  }, [monthData, practiceData, selectedPractice]);

  const nationalBenchmark = useMemo(
    () => calculateWorkforceBenchmark(monthData?.practices || []),
    [monthData]
  );

  const pcnBenchmark = useMemo(
    () => calculateWorkforceBenchmark(pcnPractices),
    [pcnPractices]
  );

  const pcnDisplayName = normalisePcnIdentity(practiceData?.pcnName || selectedPractice?.pcnName)
    ? practiceData?.pcnName || selectedPractice?.pcnName
    : 'Your PCN';

  const overallComparisonRows = useMemo(() => {
    const rows = [
      {
        practice: {
          odsCode: practiceData?.odsCode,
          gpName: practiceData?.gpName || selectedPractice?.gpName || 'Selected practice',
        },
        workforce: {
          gpWte: totals.totalWteGP,
          clinicalWte: totals.totalWteClinical,
          adminWte: totals.totalWteNonClinical,
          totalWte: totals.totalWte,
          patientsPerGpWte: derivedMetrics.patientsPerGpWte,
          patientsPerClinicalWte: derivedMetrics.patientsPerClinicalWte,
          hasData: true,
        },
        color: NHS_BLUE,
      },
    ];

    const addBenchmarkRow = (key, label, color, benchmark) => {
      if (!benchmark?.practiceCount) return;
      rows.push({
        practice: { odsCode: key, gpName: label },
        workforce: {
          gpWte: benchmark.averageWte.gp,
          clinicalWte: benchmark.averageWte.clinical,
          adminWte: benchmark.averageWte.admin,
          totalWte: benchmark.averageWte.total,
          patientsPerGpWte: benchmark.patientsPerGpWte,
          patientsPerClinicalWte: benchmark.patientsPerClinicalWte,
          hasData: true,
        },
        color,
      });
    };

    addBenchmarkRow('__pcn_average__', `${pcnDisplayName} average`, '#7c3aed', pcnBenchmark);
    addBenchmarkRow('__national_average__', 'National average', '#0f172a', nationalBenchmark);

    return rows;
  }, [derivedMetrics, nationalBenchmark, pcnBenchmark, pcnDisplayName, practiceData, selectedPractice, totals]);

  const roleComparisonRows = useMemo(() => {
    const availableRoles = new Set(
      (practiceData?.workforce?.records || []).map((record) => record.roleGroup)
    );
    const listSize = practiceData?.listSize || 0;

    return ROLE_GROUP_ORDER
      .filter((roleGroup) => availableRoles.has(roleGroup))
      .map((roleGroup) => {
        const practiceWte = roleTotals?.[roleGroup]?.wte || 0;
        const practicePatientsPerWte = practiceWte > 0 && listSize > 0
          ? listSize / practiceWte
          : null;
        const pcnPatientsPerWte = pcnBenchmark.rolePatientsPerWte[roleGroup];
        const nationalPatientsPerWte = nationalBenchmark.rolePatientsPerWte[roleGroup];

        return {
          roleGroup,
          label: ROLE_LABELS[roleGroup] || roleGroup,
          practiceWte,
          practicePatientsPerWte,
          pcnPatientsPerWte,
          nationalPatientsPerWte,
          pcnComparison: comparePatientsPerWte(practicePatientsPerWte, pcnPatientsPerWte),
          nationalComparison: comparePatientsPerWte(practicePatientsPerWte, nationalPatientsPerWte),
        };
      });
  }, [nationalBenchmark, pcnBenchmark, practiceData, roleTotals]);

  // Demand sources must stay aligned to the user's selected reporting month.
  // Workforce may transparently fall back to its latest available snapshot, but
  // borrowing demand from that different month would create a mixed-period model.
  const appointmentMonthData = appointmentData?.[selectedMonth] || null;
  const selectedTelephonyMonth = telephonyData?.[selectedMonth] || null;
  const selectedOcMonth = ocData?.[selectedMonth] || null;
  const telephonyMonthData = selectedTelephonyMonth?.dataKind === 'snapshot'
    ? selectedTelephonyMonth
    : null;
  const ocMonthData = selectedOcMonth?.dataKind === 'snapshot'
    ? selectedOcMonth
    : null;

  const apptPractice = useMemo(() => (
    appointmentMonthData?.practices?.find((practice) => practice.odsCode === selectedPractice?.odsCode)
  ), [appointmentMonthData, selectedPractice]);

  const telephonyPractice = useMemo(() => (
    telephonyMonthData?.practices?.find((practice) => practice.odsCode === selectedPractice?.odsCode)
  ), [telephonyMonthData, selectedPractice]);

  const ocPractice = useMemo(() => (
    ocMonthData?.practices?.find((practice) => practice.odsCode === selectedPractice?.odsCode)
  ), [ocMonthData, selectedPractice]);

  const demandMetrics = useMemo(() => (
    calculateWorkforceDemandMetrics(totals, roleTotals, apptPractice, telephonyPractice, ocPractice)
  ), [totals, roleTotals, apptPractice, telephonyPractice, ocPractice]);

  const capacityModel = useMemo(() => (
    calculateCapacityModel({
      roleTotals,
      totals,
      apptData: apptPractice,
      assumptions: {
        workingDaysPerMonth: effectiveWorkingDays,
        appointmentsPerWtePerDay: assumptions.appointmentsPerDay || assumptions.appointmentsPerWtePerDay || {},
      },
      month: selectedMonth,
    })
  ), [roleTotals, totals, apptPractice, assumptions, effectiveWorkingDays, selectedMonth]);

  const demandCapacityRatio = capacityModel?.totalActual != null && capacityModel?.totalTheoretical
    ? (capacityModel.totalActual / capacityModel.totalTheoretical)
    : null;

  const capacityPressureScore = useMemo(() => (
    calculateCapacityPressureScore({
      demandCapacityRatio,
      missedCallsPerAdminWte: demandMetrics.callsMissedPerAdminWte,
      ocPerGpWte: demandMetrics.ocPerGpWte,
    })
  ), [demandCapacityRatio, demandMetrics]);

  const fragilityFlags = useMemo(() => (
    calculateFragilityFlags(roleTotals)
  ), [roleTotals]);

  const mixData = useMemo(() => {
    const adminWte =
      roleTotals?.[ROLE_GROUPS.ADMIN]?.wte || 0;
    const receptionWte =
      roleTotals?.[ROLE_GROUPS.RECEPTION]?.wte || 0;
    const managerWte =
      roleTotals?.[ROLE_GROUPS.PRACTICE_MGR]?.wte || 0;

    return [
      { label: 'GP', value: totals?.totalWteGP || 0, color: NHS_BLUE },
      { label: 'Nurse', value: roleTotals?.[ROLE_GROUPS.NURSE]?.wte || 0, color: NHS_GREEN },
      { label: 'HCA', value: roleTotals?.[ROLE_GROUPS.HCA]?.wte || 0, color: NHS_AQUA },
      { label: 'Other Clinical', value: roleTotals?.[ROLE_GROUPS.OTHER]?.wte || 0, color: NHS_AMBER },
      { label: 'Admin/Reception', value: adminWte + receptionWte + managerWte, color: NHS_RED },
    ];
  }, [totals, roleTotals]);

  // Calculate national distribution for patients per WTE spectrum visualization
  const nationalWorkforceDistribution = useMemo(() => {
    if (!monthData?.practices || !selectedPractice) return null;

    const MIN_POPULATION = 1000; // Exclude small practices
    const MIN_GP_WTE = 0.5; // Exclude practices with negligible GP WTE

    // Calculate patients per GP WTE for all practices
    const allPracticeMetrics = monthData.practices
      .map((practice) => {
        const listSize = practice.listSize || 0;
        const gpWte = practice.workforce?.totals?.totalWteGP || 0;
        const clinicalWte = practice.workforce?.totals?.totalWteClinical || 0;

        if (listSize < MIN_POPULATION || gpWte < MIN_GP_WTE) return null;

        return {
          odsCode: practice.odsCode,
          patientsPerGpWte: gpWte > 0 ? listSize / gpWte : null,
          patientsPerClinicalWte: clinicalWte > 0 ? listSize / clinicalWte : null,
        };
      })
      .filter(Boolean);

    // Extract all values for spectrum
    const allPatientsPerGpWte = allPracticeMetrics
      .map((m) => m.patientsPerGpWte)
      .filter((v) => v !== null && v > 0);
    const allPatientsPerClinicalWte = allPracticeMetrics
      .map((m) => m.patientsPerClinicalWte)
      .filter((v) => v !== null && v > 0);

    // Calculate ranks (lower is better for patients per WTE)
    const sortedByGp = [...allPracticeMetrics]
      .filter((m) => m.patientsPerGpWte)
      .sort((a, b) => a.patientsPerGpWte - b.patientsPerGpWte);
    const gpRank = getCompetitionRank(sortedByGp, selectedPractice.odsCode, m => m.patientsPerGpWte, 'asc');

    const sortedByClinical = [...allPracticeMetrics]
      .filter((m) => m.patientsPerClinicalWte)
      .sort((a, b) => a.patientsPerClinicalWte - b.patientsPerClinicalWte);
    const clinicalRank = getCompetitionRank(sortedByClinical, selectedPractice.odsCode, m => m.patientsPerClinicalWte, 'asc');

    return {
      allPatientsPerGpWte,
      allPatientsPerClinicalWte,
      gpRank,
      clinicalRank,
      totalPractices: sortedByGp.length,
    };
  }, [monthData, selectedPractice]);

  const dictionaryRows = useMemo(() => {
    const entries = definitions?.columns || [];
    if (!dictionaryFilter) return entries;
    const term = dictionaryFilter.toLowerCase();
    return entries.filter((entry) => (
      String(entry.column || '').toLowerCase().includes(term) ||
      String(entry.label || '').toLowerCase().includes(term) ||
      String(entry.description || '').toLowerCase().includes(term)
    ));
  }, [definitions, dictionaryFilter]);

  // Breakdown table data - sorted and filtered role data
  const breakdownTableData = useMemo(() => {
    const records = practiceData?.workforce?.records || [];
    if (records.length === 0) return [];

    const listSize = practiceData?.listSize || 0;

    // Build detailed breakdown including role labels
    const breakdown = records.map((record) => {
      const wte = record.wte || 0;
      return {
        roleGroup: record.roleGroup,
        label: ROLE_LABELS[record.roleGroup] || record.roleGroup,
        wte,
        headcount: record.headcount,
        isGP: GP_ROLE_GROUPS.includes(record.roleGroup),
        isClinical: CLINICAL_ROLE_GROUPS.includes(record.roleGroup),
        patientsPerWte: wte > 0 && listSize > 0 ? listSize / wte : null,
      };
    });

    // Filter
    let filtered = breakdown;
    if (breakdownFilter) {
      const term = breakdownFilter.toLowerCase();
      filtered = breakdown.filter((row) =>
        row.label.toLowerCase().includes(term) ||
        row.roleGroup.toLowerCase().includes(term)
      );
    }

    // Sort
    const { field, direction } = breakdownSort;
    const sorted = [...filtered].sort((a, b) => {
      let aVal = a[field];
      let bVal = b[field];

      // Handle nulls
      if (aVal === null || aVal === undefined) aVal = -Infinity;
      if (bVal === null || bVal === undefined) bVal = -Infinity;

      // Handle strings
      if (typeof aVal === 'string') {
        return direction === 'asc'
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }

      return direction === 'asc' ? aVal - bVal : bVal - aVal;
    });

    return sorted;
  }, [practiceData, breakdownSort, breakdownFilter]);

  const handleBreakdownSort = (field) => {
    setBreakdownSort((prev) => ({
      field,
      direction: prev.field === field && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  // Expose workforce metrics to parent component for cross-over display
  useEffect(() => {
    if (!onMetricsChange || !practiceData || monthMismatch) {
      onMetricsChange?.(null);
      return;
    }

    // Calculate Appts + Medical OC per WTE metrics
    const gpAppts = apptPractice?.staffBreakdown?.gpAppointments || 0;
    const medicalOc = ocPractice?.clinicalSubmissions || 0;
    const totalAppts = apptPractice?.totalAppointments || 0;
    const gpWte = totals?.totalWteGP || 0;
    const clinicalWte = totals?.totalWteClinical || 0;
    const adminWte = totals?.totalWteNonClinical || 0;

    const crossoverMetrics = {
      dataMonth: effectiveMonth,
      // Core WTE values
      gpWte,
      clinicalWte,
      adminWte,
      totalWte: totals?.totalWte || 0,

      // Appointments per WTE
      appointmentsPerGpWte: demandMetrics.appointmentsPerGpWte,
      appointmentsPerClinicalWte: demandMetrics.appointmentsPerClinicalWte,

      // Appts + Medical OC per WTE (new combined metrics)
      gpApptsAndOcPerGpWte: gpWte > 0 ? (gpAppts + medicalOc) / gpWte : null,
      gpApptsAndOcPerClinicalWte: clinicalWte > 0 ? (gpAppts + medicalOc) / clinicalWte : null,
      totalApptsAndOcPerClinicalWte: clinicalWte > 0 ? (totalAppts + medicalOc) / clinicalWte : null,

      // Telephony per WTE
      callsAnsweredPerAdminWte: demandMetrics.callsAnsweredPerAdminWte,
      callsMissedPerAdminWte: demandMetrics.callsMissedPerAdminWte,

      // OC per WTE
      ocPerGpWte: demandMetrics.ocPerGpWte,
      ocPerClinicalWte: demandMetrics.ocPerClinicalWte,

      // Derived ratios
      patientsPerGpWte: derivedMetrics.patientsPerGpWte,
      patientsPerClinicalWte: derivedMetrics.patientsPerClinicalWte,

      // Capacity model
      capacityUtilization: capacityModel?.utilization,

      // Data availability
      hasWorkforceData: Boolean(practiceData),
    };

    onMetricsChange(crossoverMetrics);
  }, [onMetricsChange, practiceData, monthMismatch, effectiveMonth, totals, demandMetrics, derivedMetrics, capacityModel, apptPractice, ocPractice]);

  if (loading) {
    return null;
  }

  if (loadError) {
    return (
      <Card className="text-center py-12">
        <AlertTriangle size={42} className="mx-auto text-red-400 mb-3" />
        <h3 className="text-lg font-semibold text-slate-700">Unable to load workforce data</h3>
        <p className="text-sm text-slate-500 mt-1">
          {loadError.message || 'The selected workforce snapshot could not be loaded.'}
        </p>
        <button
          type="button"
          onClick={() => setWorkforceRetry(value => value + 1)}
          className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
        >
          Retry
        </button>
      </Card>
    );
  }

  if (!selectedPractice) {
    return (
      <Card className="text-center py-12">
        <Users size={48} className="mx-auto text-slate-300 mb-4" />
        <h3 className="text-lg font-semibold text-slate-600">Select a practice to view workforce insights</h3>
        <p className="text-sm text-slate-400">Search for an ODS code or practice name above.</p>
      </Card>
    );
  }

  if (!practiceData) {
    return (
      <Card className="text-center py-12">
        <AlertTriangle size={42} className="mx-auto text-amber-400 mb-3" />
        <h3 className="text-lg font-semibold text-slate-700">Workforce data not available</h3>
        <p className="text-sm text-slate-500">
          This practice does not appear in the workforce dataset for {effectiveMonth || 'the selected month'}.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-Tab Navigation - Pill-style secondary tabs matching other national data tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
        {TAB_OPTIONS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                isActive
                  ? 'bg-white text-blue-700 shadow-sm border border-blue-200'
                  : 'text-slate-500 hover:text-slate-700 hover:bg-white/60'
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Month alignment notice */}
      {monthMismatch && (
        <div className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
          Workforce data shown for {effectiveMonth} (demand data selected: {requestedWorkforceMonth})
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <Card className="bg-blue-50 border-blue-200">
            <div className="flex items-start gap-3">
              <Info className="text-blue-600 flex-shrink-0 mt-0.5" size={18} />
              <div>
                <h4 className="font-medium text-blue-800">About This Data</h4>
                <p className="text-sm text-blue-700 mt-1">
                  This data is self reported by practices via CQRS. If it's inaccurate,
                  consult with your practice manager about how this data is collected and submitted.
                </p>
              </div>
            </div>
          </Card>
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
            <MetricCard
              title="Total WTE"
              value={formatNumber(totals.totalWte, 1)}
              icon={Users}
              info="Total workforce WTE across clinical and non-clinical roles."
            />
            <MetricCard
              title="GP WTE"
              value={formatNumber(totals.totalWteGP, 2)}
              icon={Users}
              info={buildDefinitionTooltip(definitions, ['TOTAL_GP_FTE']) || 'Derived from GP partner, salaried, locum, and registrar WTE.'}
            />
            <MetricCard
              title="Admin WTE"
              value={formatNumber(totals.totalWteNonClinical, 2)}
              icon={Users}
              info={buildDefinitionTooltip(definitions, ['TOTAL_ADMIN_FTE']) || 'Non-clinical WTE across admin, reception, and management.'}
            />
            <MetricCard
              title="Patients / GP WTE"
              value={formatNumber(derivedMetrics.patientsPerGpWte, 0)}
              icon={Users}
              info="Registered patients per GP WTE (lower is better)."
              subtext={(() => {
                const pctl = calculatePercentile(derivedMetrics.patientsPerGpWte, nationalWorkforceArrays?.patientsPerGpWte);
                if (pctl === null) return 'National percentile: N/A';
                // Lower is better, so provide context
                return `National percentile: ${pctl}th (${pctl <= 25 ? 'better staffed' : pctl >= 75 ? 'higher workload' : 'average'})`;
              })()}
            />
            <MetricCard
              title="Patients / Clinical WTE"
              value={formatNumber(derivedMetrics.patientsPerClinicalWte, 0)}
              icon={Users}
              info="Registered patients per total clinical WTE."
              subtext={(() => {
                const pctl = calculatePercentile(derivedMetrics.patientsPerClinicalWte, nationalWorkforceArrays?.patientsPerClinicalWte);
                if (pctl === null) return 'National percentile: N/A';
                return `National percentile: ${pctl}th (${pctl <= 25 ? 'better staffed' : pctl >= 75 ? 'higher workload' : 'average'})`;
              })()}
            />
          </div>

          {/* National Spectrum Visualizations for Patients per WTE */}
          {nationalWorkforceDistribution?.allPatientsPerGpWte?.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <WorkforceSpectrumVisualizer
                value={derivedMetrics.patientsPerGpWte}
                allValues={nationalWorkforceDistribution.allPatientsPerGpWte}
                label="Patients per GP WTE"
                rank={nationalWorkforceDistribution.gpRank}
                total={nationalWorkforceDistribution.totalPractices}
                isLowerBetter={true}
              />
              <WorkforceSpectrumVisualizer
                value={derivedMetrics.patientsPerClinicalWte}
                allValues={nationalWorkforceDistribution.allPatientsPerClinicalWte}
                label="Patients per Clinical WTE"
                rank={nationalWorkforceDistribution.clinicalRank}
                total={nationalWorkforceDistribution.totalPractices}
                isLowerBetter={true}
              />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Workforce Mix (WTE)</h3>
              <div className="h-72">
                <Doughnut
                  data={{
                    labels: mixData.map((item) => item.label),
                    datasets: [
                      {
                        data: mixData.map((item) => item.value),
                        backgroundColor: mixData.map((item) => item.color),
                        borderWidth: 0,
                      },
                    ],
                  }}
                  options={donutOptions}
                />
              </div>
            </Card>

            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Key Workforce Ratios</h3>
              <div className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">GP WTE per 1,000 pts</span>
                  <span className="font-semibold text-slate-800">{formatNumber(derivedMetrics.gpWtePer1000, 2)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Clinical WTE per 1,000 pts</span>
                  <span className="font-semibold text-slate-800">{formatNumber(derivedMetrics.clinicalWtePer1000, 2)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Admin : Clinical ratio</span>
                  <span className="font-semibold text-slate-800">{formatRatio(derivedMetrics.adminToClinicalRatio)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Skill-mix index</span>
                  <span className="font-semibold text-slate-800">
                    {formatPercent(
                      derivedMetrics.skillMixIndex !== null && derivedMetrics.skillMixIndex !== undefined
                        ? derivedMetrics.skillMixIndex * 100
                        : null,
                      1
                    )}
                  </span>
                </div>
              </div>
            </Card>
          </div>

          <Card>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-semibold text-slate-700">Workforce Data Dictionary</h3>
                <p className="text-xs text-slate-500">Definitions sourced from NHS England workforce metadata.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowDictionary((prev) => !prev)}
                className="text-sm font-semibold text-blue-600 hover:text-blue-700"
              >
                {showDictionary ? 'Hide' : 'Show'} dictionary
              </button>
            </div>

            {showDictionary && (
              <div className="mt-4">
                {definitionsLoading && (
                  <p className="text-sm text-slate-500">Loading workforce definitions…</p>
                )}
                {definitionsError && !definitionsLoading && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                    <p className="text-sm text-amber-700">
                      {definitionsError.message || 'The workforce dictionary could not be loaded.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setDictionaryRetry((version) => version + 1)}
                      className="text-sm font-semibold text-blue-600 hover:text-blue-700"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {definitions && !definitionsLoading && (
                  <>
                    <input
                      type="text"
                      value={dictionaryFilter}
                      onChange={(event) => setDictionaryFilter(event.target.value)}
                      placeholder="Search columns, descriptions..."
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm mb-3"
                    />
                    <div className="max-h-72 overflow-auto border border-slate-200 rounded-lg">
                      <table className="min-w-full text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 text-left">Column</th>
                            <th className="px-3 py-2 text-left">Label</th>
                            <th className="px-3 py-2 text-left">Description</th>
                            <th className="px-3 py-2 text-left">Units</th>
                            <th className="px-3 py-2 text-left">Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dictionaryRows.map((entry) => (
                            <tr key={entry.column} className="border-b border-slate-100">
                              <td className="px-3 py-2 font-mono text-[10px] text-slate-600">{entry.column}</td>
                              <td className="px-3 py-2 text-slate-700">{entry.label}</td>
                              <td className="px-3 py-2 text-slate-500">{entry.description}</td>
                              <td className="px-3 py-2 text-slate-500">{entry.units || '-'}</td>
                              <td className="px-3 py-2 text-slate-400">{entry.comments || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'breakdown' && (
        <div className="space-y-6">
          <Card>
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="font-semibold text-slate-700">Staff Breakdown by Role</h3>
                <p className="text-xs text-slate-500">
                  Latest workforce data for {effectiveMonth} - WTE and headcount by role category
                </p>
              </div>
              <input
                type="text"
                value={breakdownFilter}
                onChange={(e) => setBreakdownFilter(e.target.value)}
                placeholder="Filter roles..."
                className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm w-48"
              />
            </div>

            <div className="overflow-auto border border-slate-200 rounded-lg">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th
                      className="px-4 py-3 text-left cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleBreakdownSort('label')}
                    >
                      <div className="flex items-center gap-1">
                        Role
                        {breakdownSort.field === 'label' && (
                          breakdownSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 text-right cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleBreakdownSort('wte')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        WTE
                        {breakdownSort.field === 'wte' && (
                          breakdownSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 text-right cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleBreakdownSort('headcount')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        Headcount
                        {breakdownSort.field === 'headcount' && (
                          breakdownSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 text-right cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleBreakdownSort('patientsPerWte')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        Patients per WTE
                        {breakdownSort.field === 'patientsPerWte' && (
                          breakdownSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        )}
                      </div>
                    </th>
                    <th className="px-4 py-3 text-center">Category</th>
                    <th className="px-4 py-3 text-right">% of Total WTE</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdownTableData.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No role data available
                      </td>
                    </tr>
                  ) : (
                    breakdownTableData.map((row) => (
                      <tr key={row.roleGroup} className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-700">{row.label}</td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {formatNumber(row.wte, 2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {row.headcount !== null ? formatNumber(row.headcount, 0) : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {row.patientsPerWte !== null ? formatNumber(row.patientsPerWte, 0) : '-'}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {row.isGP && (
                            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">GP</span>
                          )}
                          {row.isClinical && !row.isGP && (
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">Clinical</span>
                          )}
                          {!row.isClinical && (
                            <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">Admin</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-500">
                          {totals.totalWte > 0 ? formatPercent((row.wte / totals.totalWte) * 100, 1) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold">
                  <tr className="border-t-2 border-slate-200">
                    <td className="px-4 py-3 text-slate-700">Total</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {formatNumber(totals.totalWte, 2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {totals.totalHeadcount !== null ? formatNumber(totals.totalHeadcount, 0) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {totals.totalWte > 0 && practiceData?.listSize > 0
                        ? formatNumber(practiceData.listSize / totals.totalWte, 0)
                        : '-'}
                    </td>
                    <td className="px-4 py-3"></td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>

          {/* Summary cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="bg-blue-50 border-blue-200">
              <h4 className="text-sm font-semibold text-blue-700 mb-2">GP Roles</h4>
              <p className="text-2xl font-bold text-blue-600">{formatNumber(totals.totalWteGP, 2)} WTE</p>
              <p className="text-xs text-blue-500 mt-1">
                {totals.totalWte > 0 ? formatPercent((totals.totalWteGP / totals.totalWte) * 100, 1) : '-'} of total
              </p>
            </Card>
            <Card className="bg-green-50 border-green-200">
              <h4 className="text-sm font-semibold text-green-700 mb-2">Clinical Roles</h4>
              <p className="text-2xl font-bold text-green-600">{formatNumber(totals.totalWteClinical, 2)} WTE</p>
              <p className="text-xs text-green-500 mt-1">
                {totals.totalWte > 0 ? formatPercent((totals.totalWteClinical / totals.totalWte) * 100, 1) : '-'} of total
              </p>
            </Card>
            <Card className="bg-slate-50 border-slate-200">
              <h4 className="text-sm font-semibold text-slate-700 mb-2">Non-Clinical Roles</h4>
              <p className="text-2xl font-bold text-slate-600">{formatNumber(totals.totalWteNonClinical, 2)} WTE</p>
              <p className="text-xs text-slate-500 mt-1">
                {totals.totalWte > 0 ? formatPercent((totals.totalWteNonClinical / totals.totalWte) * 100, 1) : '-'} of total
              </p>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'compare' && (
        <div className="space-y-6">
          <Card>
            <button
              type="button"
              onClick={() => setShowComparisonAverages((prev) => !prev)}
              aria-expanded={showComparisonAverages}
              className="flex w-full items-center justify-between gap-4 text-left"
            >
              <div>
                <h3 className="font-semibold text-slate-700">
                  See national &amp; your PCN patients per WTE averages
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Weighted averages for every role, calculated as total registered patients divided by total recorded role WTE.
                </p>
              </div>
              {showComparisonAverages ? (
                <ChevronUp size={18} className="shrink-0 text-slate-500" />
              ) : (
                <ChevronDown size={18} className="shrink-0 text-slate-500" />
              )}
            </button>

            {showComparisonAverages && (
              <div className="mt-4 overflow-auto border border-slate-200 rounded-lg">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left">Role</th>
                      <th className="px-4 py-3 text-right">{pcnDisplayName} patients / WTE</th>
                      <th className="px-4 py-3 text-right">National patients / WTE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ROLE_GROUP_ORDER.map((roleGroup) => (
                      <tr key={roleGroup} className="border-t border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {ROLE_LABELS[roleGroup] || roleGroup}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {formatNumber(pcnBenchmark.rolePatientsPerWte[roleGroup], 0)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {formatNumber(nationalBenchmark.rolePatientsPerWte[roleGroup], 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <WorkforceComparisonTable
            rows={overallComparisonRows}
            title="Overall Workforce Comparison"
            description="The same overall measures shown on the main Compare tab. PCN and national WTE values are averages per practice; patients-per-WTE values are weighted benchmarks."
          />

          <Card>
            <div className="flex flex-col gap-3 mb-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="font-semibold text-slate-700">Patients per WTE by Role</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Compare each role from Breakdown with {pcnDisplayName} and national workforce benchmarks.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-1 text-green-700">
                  <ArrowDown size={12} />
                  Lower is good
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-400 bg-white px-2 py-1 text-slate-950">
                  <Minus size={12} />
                  Within ±{PATIENTS_PER_WTE_NEUTRAL_TOLERANCE * 100}% is neutral
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-1 text-red-700">
                  <ArrowUp size={12} />
                  Higher is bad
                </span>
              </div>
            </div>

            <div className="overflow-auto border border-slate-200 rounded-lg">
              <table className="min-w-[900px] w-full text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Role</th>
                    <th className="px-4 py-3 text-right">Practice WTE</th>
                    <th className="px-4 py-3 text-right">Practice patients / WTE</th>
                    <th className="px-4 py-3 text-right">{pcnDisplayName} average</th>
                    <th className="px-4 py-3 text-right">National average</th>
                  </tr>
                </thead>
                <tbody>
                  {roleComparisonRows.map((row) => (
                    <tr key={row.roleGroup} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-700">{row.label}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600">
                        {formatNumber(row.practiceWte, 2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700">
                        {row.practicePatientsPerWte !== null
                          ? formatNumber(row.practicePatientsPerWte, 0)
                          : <span className="font-sans text-xs text-slate-400">No WTE recorded</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <BenchmarkComparisonCell
                          benchmark={row.pcnPatientsPerWte}
                          comparison={row.pcnComparison}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <BenchmarkComparisonCell
                          benchmark={row.nationalPatientsPerWte}
                          comparison={row.nationalComparison}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-slate-500 mt-3">
              Neutral indicators mark practice values within ±{PATIENTS_PER_WTE_NEUTRAL_TOLERANCE * 100}% of the relevant benchmark.
              Roles with no recorded practice WTE cannot be compared.
            </p>
          </Card>
        </div>
      )}

      {activeTab === 'demand' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MetricCard
              title="Appts per GP WTE"
              value={formatNumber(demandMetrics.appointmentsPerGpWte, 1)}
              icon={TrendingUp}
              info="GP appointments delivered per GP WTE (monthly)."
            />
            <MetricCard
              title="Appts per Clinical WTE"
              value={formatNumber(demandMetrics.appointmentsPerClinicalWte, 1)}
              icon={TrendingUp}
              info="Total appointments per total clinical WTE (monthly)."
            />
            <MetricCard
              title="Calls per Admin WTE"
              value={formatNumber(demandMetrics.callsAnsweredPerAdminWte, 1)}
              icon={Users}
              info="Answered calls per admin/reception WTE (monthly)."
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Appointments per WTE</h3>
              <div className="h-64">
                <Bar
                  data={{
                    labels: ['GP', 'Non-GP clinical', 'Total clinical'],
                    datasets: [
                      {
                        label: 'Appointments per WTE',
                        data: [
                          demandMetrics.appointmentsPerGpWte || 0,
                          demandMetrics.appointmentsPerNonGpClinicalWte || 0,
                          demandMetrics.appointmentsPerClinicalWte || 0,
                        ],
                        backgroundColor: [NHS_BLUE, NHS_GREEN, NHS_AQUA],
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    ...commonOptions,
                    maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true } },
                  }}
                />
              </div>
              <p className="text-xs text-slate-400 mt-3">
                Non-GP appointments are derived from the appointment dataset's "other staff" category.
              </p>
            </Card>

            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Digital & Telephony Load</h3>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Missed calls per Admin WTE</span>
                  <span className="font-semibold text-slate-800">{formatNumber(demandMetrics.callsMissedPerAdminWte, 1)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">OC submissions per GP WTE</span>
                  <span className="font-semibold text-slate-800">{formatNumber(demandMetrics.ocPerGpWte, 1)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Clinical OC per GP WTE</span>
                  <span className="font-semibold text-slate-800">{formatNumber(demandMetrics.ocClinicalPerGpWte, 1)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">OC per Clinical WTE</span>
                  <span className="font-semibold text-slate-800">{formatNumber(demandMetrics.ocPerClinicalWte, 1)}</span>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'capacity' && (
        <div className="space-y-6">
          <Card>
            <div className="flex items-center gap-2 mb-4">
              <SlidersHorizontal size={18} className="text-slate-500" />
              <h3 className="font-semibold text-slate-700">Capacity Assumptions</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Adjust these assumptions to model what-if scenarios. Changes will update the theoretical capacity calculations below.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <label className="flex flex-col gap-1">
                <span className="text-slate-500 flex items-center gap-1">
                  Working days per month
                  {assumptions.workingDaysPerMonth === null && (
                    <span className="text-xs text-blue-500 font-normal">(auto)</span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="15"
                    max="25"
                    value={effectiveWorkingDays}
                    onChange={(event) => setAssumptions((prev) => ({
                      ...prev,
                      workingDaysPerMonth: Number(event.target.value || 0),
                    }))}
                    className="border border-slate-200 rounded-lg px-3 py-2 flex-1"
                  />
                  {assumptions.workingDaysPerMonth !== null && (
                    <button
                      onClick={() => setAssumptions((prev) => ({ ...prev, workingDaysPerMonth: null }))}
                      className="text-xs text-blue-600 hover:text-blue-800 whitespace-nowrap"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </label>
              {Object.entries(DEFAULT_APPOINTMENTS_PER_WTE_DAY).map(([role, defaultValue]) => {
                const apptsPerDay = assumptions.appointmentsPerDay || assumptions.appointmentsPerWtePerDay || {};
                return (
                  <label key={role} className="flex flex-col gap-1">
                    <span className="text-slate-500">{ROLE_LABELS[role] || role} appts/day</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={apptsPerDay[role] ?? defaultValue}
                      onChange={(event) => setAssumptions((prev) => ({
                        ...prev,
                        appointmentsPerDay: {
                          ...(prev.appointmentsPerDay || prev.appointmentsPerWtePerDay || {}),
                          [role]: Number(event.target.value || 0),
                        },
                      }))}
                      className="border border-slate-200 rounded-lg px-3 py-2"
                    />
                  </label>
                );
              })}
            </div>
          </Card>

          {/* Capacity Summary - shows current calculations based on assumptions */}
          <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
            <h3 className="font-semibold text-slate-700 mb-4">Capacity Summary</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
              <div>
                <p className="text-xs text-slate-500 uppercase">Working Days</p>
                <p className="text-2xl font-bold text-blue-600">{capacityModel.workingDays}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase">Theoretical Capacity</p>
                <p className="text-2xl font-bold text-blue-600">{formatNumber(capacityModel.totalTheoretical, 0)}</p>
                <p className="text-xs text-slate-400">appointments</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase">Actual Appointments</p>
                <p className="text-2xl font-bold text-green-600">{formatNumber(capacityModel.totalActual, 0)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase">Utilisation</p>
                <p className={`text-2xl font-bold ${
                  capacityModel.utilization > 1 ? 'text-red-600' :
                  capacityModel.utilization > 0.85 ? 'text-amber-600' : 'text-green-600'
                }`}>
                  {formatPercent(capacityModel.utilization ? capacityModel.utilization * 100 : null, 0)}
                </p>
              </div>
            </div>
            {capacityModel.utilization > 1 && (
              <div className="mt-4 p-3 bg-red-100 border border-red-200 rounded-lg text-sm text-red-700">
                <strong>Over capacity:</strong> Actual appointments exceed theoretical capacity by {formatNumber((capacityModel.utilization - 1) * 100, 0)}%.
                Consider adjusting assumptions or reviewing workforce levels.
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Theoretical vs Actual Capacity</h3>
              <div className="h-72">
                <Bar
                  data={{
                    labels: ['GP', 'Non-GP clinical', 'Total'],
                    datasets: [
                      {
                        label: 'Theoretical capacity',
                        data: [
                          GP_ROLE_GROUPS.reduce((sum, group) => sum + (capacityModel.roleCapacity[group]?.theoretical || 0), 0),
                          CLINICAL_ROLE_GROUPS.filter((group) => !GP_ROLE_GROUPS.includes(group))
                            .reduce((sum, group) => sum + (capacityModel.roleCapacity[group]?.theoretical || 0), 0),
                          capacityModel.totalTheoretical || 0,
                        ],
                        backgroundColor: NHS_BLUE,
                        borderRadius: 6,
                      },
                      {
                        label: 'Actual appointments',
                        data: [
                          demandMetrics.gpAppointments || 0,
                          demandMetrics.otherAppointments || 0,
                          demandMetrics.totalAppointments || 0,
                        ],
                        backgroundColor: NHS_GREEN,
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    ...commonOptions,
                    maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true } },
                  }}
                />
              </div>
              <p className="text-xs text-slate-400 mt-3">
                Non-GP actual appointments are distributed by WTE across non-GP clinical roles.
              </p>
            </Card>

            <Card>
              <h3 className="font-semibold text-slate-700 mb-4">Utilisation by Role</h3>
              <div className="h-72">
                <Bar
                  data={{
                    labels: Object.entries(capacityModel.roleCapacity)
                      .filter(([, value]) => value.wte > 0)
                      .map(([role]) => ROLE_LABELS[role] || role),
                    datasets: [
                      {
                        label: 'Utilisation %',
                        data: Object.entries(capacityModel.roleCapacity)
                          .filter(([, value]) => value.wte > 0)
                          .map(([, value]) => value.utilization ? value.utilization * 100 : 0),
                        backgroundColor: NHS_AMBER,
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    ...commonOptions,
                    maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true, max: 150 } },
                  }}
                />
              </div>
              <div className="mt-3 text-xs text-slate-400">
                <p>Overall utilisation: {formatPercent(capacityModel.utilization ? capacityModel.utilization * 100 : null, 1)}</p>
              </div>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'risk' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <MetricCard
              title="Capacity pressure score"
              value={capacityPressureScore ?? 'N/A'}
              icon={AlertTriangle}
              info="Heuristic score blending demand/capacity ratio, missed calls per admin WTE, and OC per GP WTE."
            />
            <MetricCard
              title="Demand : Capacity ratio"
              value={formatNumber(demandCapacityRatio, 2)}
              icon={TrendingUp}
              info="Total appointments divided by theoretical capacity."
            />
            <MetricCard
              title="Admin to Clinical ratio"
              value={formatRatio(derivedMetrics.adminToClinicalRatio)}
              icon={Users}
              info="Non-clinical WTE relative to clinical WTE."
            />
          </div>

          <Card>
            <h3 className="font-semibold text-slate-700 mb-3">Fragility Flags</h3>
            {fragilityFlags.length === 0 ? (
              <p className="text-sm text-slate-500">No single-point-of-failure flags detected.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {fragilityFlags.map((flag, index) => (
                  <li key={`${flag.roleGroup}-${index}`} className="flex items-center gap-2 text-amber-700">
                    <AlertTriangle size={16} />
                    <span>{flag.message} (WTE {formatNumber(flag.wte, 2)}, HC {flag.headcount ?? 'N/A'})</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <div className="flex items-start gap-3">
              <Info size={18} className="text-slate-400 mt-1" />
              <div className="text-sm text-slate-600">
                <p className="font-semibold text-slate-700 mb-1">Planning notes</p>
                <p>
                  Capacity pressure combines demand-to-capacity, telephony pressure, and digital demand. Adjust
                  assumptions in the Capacity tab to explore what-if scenarios. Future releases can extend this
                  with PCN/ICB benchmarking and scenario planning.
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

    </div>
  );
};

export default NationalWorkforce;
