import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import {
  Search, X, Loader2, Calendar, Phone, Monitor, TrendingUp, Users,
  BarChart3, AlertTriangle, Info, Star, StarOff, ChevronDown, ExternalLink,
  Share2, Copy, Sparkles, Activity, Clock, UserCheck, Trophy,
  ChevronUp, ChevronRight, ArrowUp, ArrowDown, HeartPulse, CalendarClock, Mail,
  LayoutDashboard, PanelsTopLeft, ListTree, ArrowLeft
} from 'lucide-react';

// Analytics imports
import { trackEvent, trackPracticeLookup, trackTabView, trackNationalAIAnalysis } from '../firebase/config';

// AI imports

// Component imports
import Card from './ui/Card';
import PracticeCentricLeaderboard from './ui/PracticeCentricLeaderboard';
import { findSimilarPractices } from '../utils/comparisonUtils';
import MetricCard from './ui/MetricCard';
import Toast from './ui/Toast';
import NationalLoader from './ui/NationalLoader';
import NhsDataNotes from './ui/NhsDataNotes';
import './national/navigation.css';
import { coverageLabel, coverageOf } from './national/dashboardMetrics';
import GuideLink from './guides/GuideLink';
import AnalysisAtAGlance from './analysis/AnalysisAtAGlance';
import PreviousAnalysisDialog from './analysis/PreviousAnalysisDialog';
import NationalTelephony from './NationalTelephony';
import NationalOnlineConsultations from './NationalOnlineConsultations';
import NationalWorkforce from './NationalWorkforce';
import WorkforceComparisonTable from './workforce/WorkforceComparisonTable';
import { PcnMemberBreakdown, PcnTelephonyPanel, PcnOnlineConsultationsPanel, PcnWorkforcePanel } from './PcnDataPanels';
import CAIPConsentModal from './modals/CAIPConsentModal';
import EmailAnalysisModal from './modals/EmailAnalysisModal';
import CaipScheduleModal from './modals/CaipScheduleModal';

// Utility imports
import { searchAppointmentPractices } from '../utils/parseNationalAppointments';
import {
  getAppointmentSnapshot,
  getPcnAppointmentSeries,
  getPracticeAppointmentSeries,
} from '../data/nationalDataRepository';
import { loadNationalMonths } from '../data/nationalMonths';
import { NHS_DATA_DATASETS, getNhsDataNotes } from '../data/nhsDataNotes';
import {
  calculatePracticeMetrics,
  calculateNetworkAverages,
  formatMetricValue,
  DEMAND_CAPACITY_METRICS,
  forecastValues,
  resolveGpAppointmentOrOcValue,
} from '../utils/demandCapacityMetrics';
import {
  buildCAIPPrompts,
  calculatePercentile,
  getPreviousMonths,
} from '../utils/caipAnalysisPrompt';
import {
  appendHistoricalMetrics,
  buildPcnAggregates,
  buildPcnMemberSummaries,
  buildPcnWorkforceRecord,
  calculateCaipPcnWorkforceMetrics,
  calculateCaipPracticeMetrics,
  calculateCaipWorkforceMetrics,
  calculateNationalUrgency,
  collectPcnNationalArrays,
  collectPracticeNationalArrays,
  createHistoricalMetricBuckets,
} from '../utils/caipAnalysisInputs';
import {
  saveAnalysis,
  checkAnalysisStatus,
  loadArchivedAnalysis,
  PROMPT_VERSION,
  ENTIRE_TIMEFRAME_ANALYSIS_KEY,
} from '../utils/caipAnalysisStorage';
import { previousMonthLabel } from '../utils/caipAnalysisHistory';
import { buildAnalysisEmailEvidence, emailCaipAnalysis } from '../utils/caipAnalysisEmail';
import { fetchPracticeScheduleStatus, isSchedulableCode } from '../utils/caipSchedule';
import { METRIC_SOURCES } from '../constants/caipMetricSources';
import { resolveTimeRangeMonths, snapshotMonthFor } from '../utils/nationalTimeRange';
import { rememberView, startsInNewView } from '../utils/nationalView';
import {
  PCN_ODS_PREFIX,
  buildPcnDirectory,
  getPcnMembers,
  searchPcns,
  aggregateAppointmentRecord,
  aggregateTelephonyRecord,
  aggregateOCRecord,
  aggregateWorkforceRecord,
} from '../utils/pcnAggregation';
import { getCompetitionRank } from '../utils/rankingUtils';

// Constants imports
import {
  CAIP_ANALYSIS_INFO_HEADING,
  CAIP_ANALYSIS_INFO_PARAGRAPHS,
} from '../constants/caipAnalysisInfo';
import { NHS_BLUE, NHS_GREEN, NHS_RED, NHS_AMBER, GP_BAND_RED, GP_BAND_AMBER, GP_BAND_GREEN, GP_BAND_BLUE } from '../constants/colors';
import { COMPARISON_COLORS } from '../constants/colors';
import { commonOptions, donutOptions, gpBandOptions } from '../constants/chartConfigs';

const NationalAnalysisReport = lazy(() => import('./analysis/NationalAnalysisReport'));
const NationalDashboard = lazy(() => import('./national/NationalDashboard'));

/**
 * National Demand & Capacity Analysis Component
 * Unified hub combining appointment, telephony, and online consultation data
 * All data is loaded upfront for seamless tab switching
 */
// React only needs the active full snapshot. The repository keeps the current
// and previous snapshots in its LRU, so retaining another React copy could leave
// three distinct national months reachable after navigation on memory-tight iPads.
const MAX_REACT_APPOINTMENT_SNAPSHOTS = 1;

// Used when the failure never reached the API route (network drop, bad JSON).
// Deliberately does not claim the team were notified, because no request got
// far enough to raise an alert — the route supplies that wording itself when
// it has actually emailed them.
const AI_GENERATION_FALLBACK_ERROR =
  'Something went wrong generating the analysis. Please check your connection and try again.';

const getSeriesPointLabel = (point, fallbackLabel) => point?.label || fallbackLabel;

// ---------------------------------------------------------------------------
// GPAD urgency measures (Tables 2d/2e, June 2026 release onwards)
// ---------------------------------------------------------------------------

// The month NHS England first published the clinically urgent / non-urgent
// booking metrics. Used to explain gaps when an earlier month is selected.
const URGENCY_DATA_FIRST_MONTH = 'June 2026';

const URGENCY_BUCKET_LABELS = [
  'Same day', '1 day', '2-7 days', '8-14 days', '15-21 days', '22-28 days', '28+ days', 'Unknown',
];

const URGENCY_BUCKET_KEYS = [
  'sameDay', 'oneDay', 'twoToSevenDays', 'eightToFourteenDays',
  'fifteenToTwentyOneDays', 'twentyTwoToTwentyEightDays', 'moreThan28Days', 'unknown',
];

/** Convert a parsed urgency wait record into a percentage-of-cohort series. */
const urgencyWaitPctSeries = (wait) => {
  if (!wait || !wait.total) return URGENCY_BUCKET_KEYS.map(() => 0);
  return URGENCY_BUCKET_KEYS.map(key => ((Number(wait[key]) || 0) / wait.total) * 100);
};

// Target for clinically urgent appointments dealt with on the day of booking.
// This is a hard threshold, so it drives the colour of that measure everywhere it
// appears rather than a comparison against the England rate.
const URGENT_SAME_DAY_TARGET_PCT = 90;

// Amber band below the target; anything under this reads as red.
const URGENT_SAME_DAY_AMBER_PCT = 80;

const STANDING_TONES = {
  green: { ring: 'border-green-200 bg-green-50', text: 'text-green-700', bar: 'bg-green-500' },
  amber: { ring: 'border-amber-200 bg-amber-50', text: 'text-amber-700', bar: 'bg-amber-500' },
  red: { ring: 'border-red-200 bg-red-50', text: 'text-red-700', bar: 'bg-red-500' },
  slate: { ring: 'border-slate-200 bg-slate-50', text: 'text-slate-700', bar: 'bg-slate-400' },
};

/**
 * Traffic-light styling for the clinically urgent same-day measure, judged against
 * the 90% target.
 */
const urgentSameDayStanding = (value) => {
  if (value == null) return { tone: 'slate', label: 'No data', ...STANDING_TONES.slate };
  if (value >= URGENT_SAME_DAY_TARGET_PCT) {
    return { tone: 'green', label: `Meeting ${URGENT_SAME_DAY_TARGET_PCT}% target`, ...STANDING_TONES.green };
  }
  if (value >= URGENT_SAME_DAY_AMBER_PCT) {
    return { tone: 'amber', label: `Below ${URGENT_SAME_DAY_TARGET_PCT}% target`, ...STANDING_TONES.amber };
  }
  return { tone: 'red', label: `Well below ${URGENT_SAME_DAY_TARGET_PCT}% target`, ...STANDING_TONES.red };
};

/**
 * Traffic-light styling for the non-urgent measures, judged against the England rate
 * for the same month. NHS England has not set a numeric threshold for these, so
 * "on track" means at or above the national rate rather than hitting a target.
 */
const urgencyStanding = (value, nationalValue) => {
  if (value == null || nationalValue == null) {
    return { tone: 'slate', label: 'No comparison', ...STANDING_TONES.slate };
  }
  const gap = value - nationalValue;
  if (gap >= 2) return { tone: 'green', label: 'Above England', ...STANDING_TONES.green };
  if (gap >= -2) return { tone: 'amber', label: 'In line with England', ...STANDING_TONES.amber };
  return { tone: 'red', label: 'Below England', ...STANDING_TONES.red };
};

const InlineInfoTooltip = ({ text }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event) => {
      if (ref.current && !ref.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="text-slate-400 hover:text-slate-600"
        aria-label="Show metric description"
      >
        <Info size={14} />
      </button>
      {open && (
        <div className="absolute left-0 z-50 mt-2 w-64 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-600 shadow-lg">
          {text}
        </div>
      )}
    </div>
  );
};

/**
 * National Spectrum Visualizer - Shows where a practice sits on the national spectrum
 * Uses a rainbow gradient from red (lowest) to violet (highest) based on actual national data
 */
const NationalSpectrumVisualizer = ({ value, allValues, label, rank, total }) => {
  // Calculate percentile position (0-100)
  const sortedValues = [...allValues].filter(v => v > 0).sort((a, b) => a - b);
  const minVal = sortedValues[0] || 0;
  const maxVal = sortedValues[sortedValues.length - 1] || 1;

  // Find percentile - what percentage of practices are below this value
  const belowCount = sortedValues.filter(v => v < value).length;
  const percentile = sortedValues.length > 0 ? (belowCount / sortedValues.length) * 100 : 50;

  // Get percentile labels used on the rendered scale.
  const getPercentileValue = (p) => {
    const idx = Math.floor((p / 100) * (sortedValues.length - 1));
    return sortedValues[idx] || 0;
  };

  const p25 = getPercentileValue(25);
  const p50 = getPercentileValue(50);
  const p75 = getPercentileValue(75);

  // Rainbow gradient colors
  const gradientStops = [
    { pos: 0, color: '#dc2626' },    // Red - lowest
    { pos: 15, color: '#ea580c' },   // Orange
    { pos: 30, color: '#f59e0b' },   // Amber
    { pos: 45, color: '#84cc16' },   // Lime
    { pos: 55, color: '#22c55e' },   // Green - good
    { pos: 65, color: '#14b8a6' },   // Teal
    { pos: 75, color: '#06b6d4' },   // Cyan
    { pos: 85, color: '#3b82f6' },   // Blue - better
    { pos: 92, color: '#8b5cf6' },   // Violet
    { pos: 100, color: '#a855f7' },  // Purple - highest
  ];

  // Get color at percentile
  const getColorAtPercentile = (pct) => {
    for (let i = gradientStops.length - 1; i >= 0; i--) {
      if (pct >= gradientStops[i].pos) {
        if (i === gradientStops.length - 1) return gradientStops[i].color;
        return gradientStops[i].color; // Simplified - just return the stop color
      }
    }
    return gradientStops[0].color;
  };

  const markerColor = getColorAtPercentile(percentile);

  // Format percentage
  const formatPct = (v) => v?.toFixed(2) + '%';

  return (
    <div className="p-5 bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl border border-slate-200">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-semibold text-slate-700">{label}</h4>
        <div className="text-right">
          <span className="text-2xl font-bold" style={{ color: markerColor }}>{formatPct(value)}</span>
          {rank && total && (
            <p className="text-xs text-slate-500">Rank #{rank} of {total.toLocaleString()}</p>
          )}
        </div>
      </div>

      {/* Spectrum Bar */}
      <div className="relative mt-4 mb-6">
        {/* Rainbow gradient bar */}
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
          {/* Marker pin */}
          <div className="relative">
            <div
              className="w-6 h-6 -ml-3 rounded-full border-4 border-white shadow-lg transform -translate-y-0"
              style={{ backgroundColor: markerColor }}
            />
            {/* Arrow pointing down */}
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

        {/* Percentile markers */}
        <div className="absolute -bottom-5 left-0 right-0 flex justify-between text-[9px] text-slate-400 px-1">
          <span>0%</span>
          <span style={{ position: 'absolute', left: '25%', transform: 'translateX(-50%)' }}>25th</span>
          <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>50th</span>
          <span style={{ position: 'absolute', left: '75%', transform: 'translateX(-50%)' }}>75th</span>
          <span>100%</span>
        </div>
      </div>

      {/* Stats row */}
      <div className="mt-8 grid grid-cols-5 gap-2 text-center">
        <div className="p-2 bg-white rounded-lg border border-slate-100">
          <p className="text-[10px] text-slate-400 uppercase tracking-wide">Min</p>
          <p className="text-xs font-semibold text-slate-600">{formatPct(minVal)}</p>
        </div>
        <div className="p-2 bg-white rounded-lg border border-slate-100">
          <p className="text-[10px] text-slate-400 uppercase tracking-wide">P25</p>
          <p className="text-xs font-semibold text-slate-600">{formatPct(p25)}</p>
        </div>
        <div className="p-2 bg-white rounded-lg border border-amber-200 bg-amber-50">
          <p className="text-[10px] text-amber-600 uppercase tracking-wide">Median</p>
          <p className="text-xs font-bold text-amber-700">{formatPct(p50)}</p>
        </div>
        <div className="p-2 bg-white rounded-lg border border-slate-100">
          <p className="text-[10px] text-slate-400 uppercase tracking-wide">P75</p>
          <p className="text-xs font-semibold text-slate-600">{formatPct(p75)}</p>
        </div>
        <div className="p-2 bg-white rounded-lg border border-slate-100">
          <p className="text-[10px] text-slate-400 uppercase tracking-wide">Max</p>
          <p className="text-xs font-semibold text-slate-600">{formatPct(maxVal)}</p>
        </div>
      </div>

      {/* Percentile interpretation */}
      <div className="mt-4 text-center">
        <p className="text-sm">
          <span className="text-slate-500">Your practice is at the </span>
          <span className="font-bold" style={{ color: markerColor }}>
            {percentile.toFixed(0)}th percentile
          </span>
          <span className="text-slate-500"> nationally</span>
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {percentile >= 75 ? '🌟 Top quartile performance' :
           percentile >= 50 ? '✓ Above median' :
           percentile >= 25 ? '↗ Below median, room to improve' :
           '⚠️ Lower quartile - consider reviewing capacity'}
        </p>
      </div>
    </div>
  );
};

const DashboardContent = ({
  months,
  sharedPractice,
  setSharedPractice,
  sharedBookmarks = [],
  updateSharedBookmarks,
  sharedUsageStats = {},
  recordPracticeUsage,
  initialOdsCode,
  initialAutoAnalyze = false,
  onOpenFeedback,
  onExit,
}) => {
  // ========================================
  // STATE MANAGEMENT
  // ========================================

  // Loading states - track all data sources
  const [appointmentsLoading, setAppointmentsLoading] = useState(true);
  const [telephonyLoading, setTelephonyLoading] = useState(true);
  const [ocLoading, setOcLoading] = useState(true);
  const [workforceLoading, setWorkforceLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(0);

  // Master loading state - true until all data sources are loaded
  const isLoading = appointmentsLoading || telephonyLoading || ocLoading || workforceLoading;

  // Data states
  // Full national snapshots power current-month search, rankings and percentiles.
  // React retains only the active full snapshot; the repository keeps a two-month
  // LRU. Historical charts use compact entity series and never add full months here.
  const [appointmentData, setAppointmentData] = useState({});
  const appointmentDataRef = useRef({});
  const appointmentSnapshotOrderRef = useRef([]);
  const [appointmentSnapshotError, setAppointmentSnapshotError] = useState(null);
  const [appointmentSnapshotRetry, setAppointmentSnapshotRetry] = useState(0);
  const latestAvailableMonth = months.at(-1);
  const [selectedMonth, setSelectedMonth] = useState(latestAvailableMonth);
  const compareMode = true; // Always compare with previous months
  const [timeRangePreset, setTimeRangePreset] = useState('last12');
  const [customStartMonth, setCustomStartMonth] = useState(months.at(-12) ?? months[0]);
  const [customEndMonth, setCustomEndMonth] = useState(latestAvailableMonth);

  // Supplemental datasets are each loaded by their child component and shared
  // back here for combined metrics. Keeping one owner per source avoids duplicate
  // downloads and duplicate parsed copies in memory.
  const [telephonyData, setTelephonyData] = useState(null);
  const [ocData, setOcData] = useState(null);
  const [workforceNationalData, setWorkforceNationalData] = useState(null);
  const [workforceDataMetadata, setWorkforceDataMetadata] = useState(null);
  const [workforceRetry, setWorkforceRetry] = useState(0);
  const [telephonyDataGaps, setTelephonyDataGaps] = useState([]);
  const [ocDataGaps, setOcDataGaps] = useState([]);
  const [supplementalRetry, setSupplementalRetry] = useState(0);

  // Practice selection
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedPractice, setSelectedPractice] = useState(null);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  // Sub-tab navigation
  // The new view opens by default. Only choosing a view with the switch is remembered,
  // on this device, and never in a link or in the preferences shared with other tools.
  const [prefersNewView, setPrefersNewView] = useState(startsInNewView);
  // Until something is selected, both views share the same starting page.
  const newView = prefersNewView && Boolean(selectedPractice);
  const viewSwitchRef = useRef(null);
  const [selectedTab, setSelectedTab] = useState('overview');
  const [showFullData, setShowFullData] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  // Workforce cross-over metrics (exposed from NationalWorkforce component)
  const [loadedWorkforceMetrics, setLoadedWorkforceMetrics] = useState(null);
  const workforceMetrics = useMemo(() => {
    if (
      workforceDataMetadata?.fallback
      || workforceDataMetadata?.effectiveMonth !== selectedMonth
      || loadedWorkforceMetrics?.dataMonth !== selectedMonth
    ) return null;
    return loadedWorkforceMetrics;
  }, [loadedWorkforceMetrics, workforceDataMetadata, selectedMonth]);

  // Compare tab state
  const [comparePractices, setComparePractices] = useState([]);
  const [compareSearchQuery, setCompareSearchQuery] = useState('');
  const [compareSearchResults, setCompareSearchResults] = useState([]);
  const [compareSort, setCompareSort] = useState({ key: 'practice', direction: 'asc' });
  const [workforceCompareSort, setWorkforceCompareSort] = useState({ key: 'practice', direction: 'asc' });
  const [compareLegendVisible, setCompareLegendVisible] = useState(true);
  const [compareZoom, setCompareZoom] = useState(false);
  const [compareTrendData, setCompareTrendData] = useState([]);
  const [compareTrendsLoading, setCompareTrendsLoading] = useState(false);
  const [compareTrendGaps, setCompareTrendGaps] = useState([]);
  const [compareTrendRetry, setCompareTrendRetry] = useState(0);
  const compareTrendRequestGenerationRef = useRef(0);

  // UI state
  const [toast, setToast] = useState(null);
  const searchInputRef = useRef(null);
  const dropdownRef = useRef(null);

  // CAIP Analysis state
  const [showAIConsent, setShowAIConsent] = useState(false);
  const [aiReport, setAiReport] = useState(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [showAnalysisInfo, setShowAnalysisInfo] = useState(false);
  const analysisInfoRef = useRef(null);
  const [savedAnalysis, setSavedAnalysis] = useState(null);
  const [hasExistingAnalysis, setHasExistingAnalysis] = useState(false);
  // The old view has no overview of its own. It starts on Appointments.
  const section = selectedTab === 'overview' || (selectedTab === 'analysis' && !hasExistingAnalysis)
    ? (newView ? 'overview' : 'appointments') : selectedTab;
  const dashboardSection = newView && (section === 'overview' || (!showFullData && NHS_DATA_DATASETS.includes(section)));
  const activeSubTab = dashboardSection ? null : section;
  const [isAnalysisStale, setIsAnalysisStale] = useState(false);
  const [isAiMinimized, setIsAiMinimized] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  // NHS address to email once the running analysis is generated, if requested.
  const [pendingAnalysisEmail, setPendingAnalysisEmail] = useState(null);
  // Monthly scheduled analysis for the selected practice (no personal details).
  const [scheduleStatus, setScheduleStatus] = useState(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  // Last month's analysis, archived when this month's data refresh was confirmed.
  const [previousAnalysis, setPreviousAnalysis] = useState(null);
  const [showPreviousAnalysis, setShowPreviousAnalysis] = useState(false);
  // The saved analysis in brief, and how its figures moved since last month.
  const [analysisInsights, setAnalysisInsights] = useState(null);
  // Bumped to re-read the saved analysis when a scheduled one finishes.
  const [analysisRefreshToken, setAnalysisRefreshToken] = useState(0);
  const aiRequestGenerationRef = useRef(0);
  const aiRequestAbortRef = useRef(null);

  // ========================================
  // SUB-TABS CONFIGURATION
  // ========================================

  // Build the classic data-source tabs dynamically to include Analysis when available.
  const SUB_TABS = useMemo(() => {
    const tabs = [
      { id: 'appointments', label: 'Appointments', icon: Calendar, color: 'blue' },
      { id: 'telephony', label: 'Telephony', icon: Phone, color: 'blue' },
      { id: 'online-consultations', label: 'Online Consultations', icon: Monitor, color: 'blue' },
      { id: 'workforce', label: 'Workforce', icon: UserCheck, color: 'blue' },
      { id: 'trends', label: 'Trends', icon: Activity, color: 'blue' },
      { id: 'forecasting', label: 'Forecasting', icon: TrendingUp, color: 'purple' },
      { id: 'compare', label: 'Compare', icon: Users, color: 'blue' },
    ];

    // In the new view, Analysis is always available through the header.
    if (newView) {
      tabs.unshift({ id: 'overview', label: 'Overview', icon: LayoutDashboard });
    } else if (hasExistingAnalysis) {
      tabs.push({ id: 'analysis', label: 'Analysis', icon: Sparkles, color: 'purple' });
    }

    return tabs;
  }, [hasExistingAnalysis, newView]);

  // ========================================
  // DATA LOADING
  // ========================================

  // Single AbortController per mount. Aborted on unmount so in-flight downloads
  // and parses stop when the user clicks "Cancel and return to home" (which
  // unmounts the component) instead of hogging CPU and bandwidth in the background.
  const abortRef = useRef(null);
  if (!abortRef.current || abortRef.current.signal.aborted) {
    abortRef.current = new AbortController();
  }
  useEffect(() => {
    if (!abortRef.current || abortRef.current.signal.aborted) {
      abortRef.current = new AbortController();
    }
    const controller = abortRef.current;
    return () => {
      controller?.abort();
    };
  }, []);

  const storeAppointmentMonth = useCallback((month, data) => {
    if (!month || !data) return;
    const nextOrder = appointmentSnapshotOrderRef.current.filter(item => item !== month);
    nextOrder.push(month);
    const nextData = { ...appointmentDataRef.current, [month]: data };
    while (nextOrder.length > MAX_REACT_APPOINTMENT_SNAPSHOTS) {
      const evictedMonth = nextOrder.shift();
      delete nextData[evictedMonth];
    }
    appointmentSnapshotOrderRef.current = nextOrder;
    appointmentDataRef.current = nextData;
    setAppointmentData(nextData);
  }, []);

  // Full snapshots are loaded only for a month the UI actively selects. The
  // repository deduplicates in-flight requests and maintains its own two-entry LRU.
  const loadMonthData = useCallback(async (month, options = {}) => {
    const cached = appointmentDataRef.current[month];
    if (cached) {
      storeAppointmentMonth(month, cached);
      return cached;
    }
    const signal = options.signal || abortRef.current?.signal;
    const snapshot = await getAppointmentSnapshot(month, { signal });
    if (signal?.aborted) return null;
    storeAppointmentMonth(month, snapshot);
    return snapshot;
  }, [storeAppointmentMonth]);

  // Load (or switch to) the currently selected full snapshot. There is no XLSX or
  // full-history fallback: a missing indexed snapshot is surfaced to the user.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const loadSelectedSnapshot = async () => {
      setAppointmentsLoading(true);
      setAppointmentSnapshotError(null);
      setLoadingProgress(0);
      try {
        const snapshot = await loadMonthData(selectedMonth, { signal });
        if (signal.aborted) return;
        if (!snapshot) throw new Error(`No appointment snapshot is available for ${selectedMonth}`);
        setLoadingProgress(100);
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return;
        console.error(`Error loading appointment snapshot for ${selectedMonth}:`, error);
        setAppointmentSnapshotError(
          `Appointment data for ${selectedMonth} could not be loaded. Try another month or refresh.`,
        );
      } finally {
        if (!signal.aborted) setAppointmentsLoading(false);
      }
    };

    loadSelectedSnapshot();
    return () => controller.abort();
  }, [selectedMonth, loadMonthData, appointmentSnapshotRetry]);

  // Ease the progress bar upward while appointments load. Real progress events set
  // a floor, so this only fills the gaps between them - without it the bar reads a
  // flat 0% for the whole download and looks stuck.
  useEffect(() => {
    if (!appointmentsLoading) return undefined;
    const timer = setInterval(() => {
      setLoadingProgress(prev => (prev >= 90 ? prev : prev + Math.max(0.4, (90 - prev) * 0.06)));
    }, 250);
    return () => clearInterval(timer);
  }, [appointmentsLoading]);

  // ========================================
  // PRACTICE SEARCH
  // ========================================

  // Search practices when query changes
  useEffect(() => {
    if (!searchQuery || searchQuery.length < 2) {
      setSearchResults([]);
      return;
    }

    const currentData = appointmentData[selectedMonth];
    if (!currentData) {
      setSearchResults([]);
      return;
    }

    const results = searchAppointmentPractices(currentData, searchQuery, 20);
    setSearchResults(results);
    setShowSearchDropdown(results.length > 0 || searchPcns(pcnDirectory, searchQuery, 1).length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, appointmentData, selectedMonth]);

  // Directory of PCNs in the selected month, used for PCN search + aggregation
  const pcnDirectory = useMemo(() => {
    const currentData = appointmentData[selectedMonth];
    if (!currentData) return [];
    return buildPcnDirectory(currentData);
  }, [appointmentData, selectedMonth]);

  // PCN search results (matched against the same query as the practice search)
  const pcnSearchResults = useMemo(() => {
    if (!searchQuery || searchQuery.length < 2) return [];
    return searchPcns(pcnDirectory, searchQuery, 8);
  }, [searchQuery, pcnDirectory]);

  // True when the currently-selected entity is a PCN aggregate rather than a practice
  const isPcnSelected = Boolean(selectedPractice?.isPcnAggregate);

  // Handle practice selection
  const handleSelectPractice = useCallback((practice, options = { recordUsage: true }) => {
    setSelectedPractice(practice);
    setSearchQuery('');
    setShowSearchDropdown(false);

    // Update shared practice state if available
    if (setSharedPractice) {
      setSharedPractice(practice);
    }

    if (options.recordUsage && recordPracticeUsage) {
      recordPracticeUsage(practice);
    }

    // Track practice lookup
    trackPracticeLookup(practice.odsCode, 'national');

    setToast({ type: 'success', message: `Selected: ${practice.gpName}` });
  }, [setSharedPractice, recordPracticeUsage]);

  // Handle PCN selection. Builds a synthetic aggregate "practice" record (shape
  // matches an appointment practice) that downstream views render as a PCN.
  const handleSelectPcn = useCallback((pcn) => {
    const currentData = appointmentData[selectedMonth];
    if (!currentData) return;
    const members = getPcnMembers(currentData, pcn.pcnCode);
    if (members.length === 0) {
      setToast({ type: 'error', message: 'No practice data for this PCN in the selected month' });
      return;
    }
    const aggregate = aggregateAppointmentRecord(members, {
      pcnCode: pcn.pcnCode,
      pcnName: pcn.pcnName,
      subICBCode: pcn.subICBCode,
      subICBName: pcn.subICBName,
    });
    setSelectedPractice(aggregate);
    setSearchQuery('');
    setShowSearchDropdown(false);
    if (setSharedPractice) setSharedPractice(aggregate);
    trackEvent('national_pcn_selected', { pcn_code: pcn.pcnCode, member_count: members.length });
    setToast({ type: 'success', message: `Selected PCN: ${pcn.pcnName} (${members.length} practices)` });
  }, [appointmentData, selectedMonth, setSharedPractice]);

  const copyPracticeLink = useCallback(async () => {
    if (!selectedPractice?.odsCode) return;
    const url = `${window.location.origin}/${selectedPractice.odsCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast({ type: 'success', message: 'Link copied to clipboard' });
    } catch (error) {
      console.error('Failed to copy link:', error);
      setToast({ type: 'error', message: 'Failed to copy link' });
    }
  }, [selectedPractice]);

  // Handle click outside search dropdown
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        dropdownRef.current && !dropdownRef.current.contains(e.target) &&
        searchInputRef.current && !searchInputRef.current.contains(e.target)
      ) {
        setShowSearchDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto-select practice from URL ODS code
  const deepLinkSelectionAttemptRef = useRef(null);
  useEffect(() => {
    if (!initialOdsCode || selectedPractice) return;
    const normalizedOds = initialOdsCode.trim().toUpperCase();
    if (deepLinkSelectionAttemptRef.current === normalizedOds) return;
    deepLinkSelectionAttemptRef.current = normalizedOds;
    const controller = new AbortController();
    const { signal } = controller;
    let settled = false;

    const findAndSelect = async () => {
      try {
        // Most deep links resolve from the currently published full snapshot.
        // If they do not, locate the newest matching month through compact slices
        // before loading exactly one additional full snapshot.
        let targetMonth = latestAvailableMonth;
        let monthData = await loadMonthData(targetMonth, { signal });

        // A PCN link (PCN-U00351, as in emailed PCN analyses) opens the PCN as
        // it is in the latest month.
        if (normalizedOds.startsWith(PCN_ODS_PREFIX)) {
          const pcnCode = normalizedOds.slice(PCN_ODS_PREFIX.length);
          const members = getPcnMembers(monthData, pcnCode);
          if (signal.aborted) return;
          settled = true;
          if (members.length === 0) {
            setToast({ type: 'error', message: `PCN ${pcnCode} was not found in the latest appointment data` });
            return;
          }
          const aggregate = aggregateAppointmentRecord(members, {
            pcnCode,
            pcnName: members[0].pcnName,
            subICBCode: members[0].subICBCode,
            subICBName: members[0].subICBName,
          });
          setSelectedMonth(targetMonth);
          setSelectedPractice(aggregate);
          if (setSharedPractice) setSharedPractice(aggregate);
          return;
        }

        let practice = monthData?.practices?.find(
          item => item.odsCode?.toUpperCase() === normalizedOds,
        );

        if (!practice) {
          const newestFirst = [...months].reverse();
          const series = await getPracticeAppointmentSeries({
            odsCode: normalizedOds,
            months: newestFirst,
            signal,
          });
          const matchIndex = series.series.findIndex(point => point.status === 'ok');
          if (matchIndex >= 0) {
            targetMonth = getSeriesPointLabel(series.series[matchIndex], newestFirst[matchIndex]);
            monthData = await loadMonthData(targetMonth, { signal });
            practice = monthData?.practices?.find(
              item => item.odsCode?.toUpperCase() === normalizedOds,
            );
          }
        }

        if (signal.aborted) return;
        if (practice) {
          // The selected snapshot is always the end of the visible timeframe. If
          // this practice only exists in an older release, move that endpoint too
          // so the normal timeframe-sync effect does not jump straight back to the
          // latest release and leave the deep-linked practice without data.
          if (targetMonth !== latestAvailableMonth) {
            const targetIndex = months.indexOf(targetMonth);
            setCustomStartMonth(months[Math.max(0, targetIndex - 11)] || targetMonth);
            setCustomEndMonth(targetMonth);
            setTimeRangePreset('custom');
          }
          settled = true;
          setSelectedMonth(targetMonth);
          handleSelectPractice(practice, { recordUsage: false });
          return;
        }
        settled = true;
        setToast({ type: 'error', message: `Practice ${normalizedOds} was not found in appointment history` });
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return;
        settled = true;
        console.error(`Unable to resolve appointment deep link for ${normalizedOds}:`, error);
        setToast({ type: 'error', message: `Unable to load practice ${normalizedOds}` });
      }
    };

    findAndSelect();
    return () => {
      controller.abort();
      // StrictMode intentionally mounts, cleans up and mounts effects again in
      // development. Do not let that first aborted pass poison the real attempt.
      if (!settled && deepLinkSelectionAttemptRef.current === normalizedOds) {
        deepLinkSelectionAttemptRef.current = null;
      }
    };
  }, [initialOdsCode, selectedPractice, handleSelectPractice, loadMonthData, setSharedPractice, months, latestAvailableMonth]);

  // ========================================
  // CALCULATED METRICS
  // ========================================

  const telephonyByOds = useMemo(() => {
    const monthData = telephonyData?.[selectedMonth];
    if (monthData?.dataKind !== 'snapshot' || !monthData?.practices) return new Map();
    return new Map(monthData.practices.map(practice => [practice.odsCode, practice]));
  }, [telephonyData, selectedMonth]);

  const ocByOds = useMemo(() => {
    const monthData = ocData?.[selectedMonth];
    if (monthData?.dataKind !== 'snapshot' || !monthData?.practices) return new Map();
    return new Map(monthData.practices.map(practice => [practice.odsCode, practice]));
  }, [ocData, selectedMonth]);

  const selectedTelephonyGap = telephonyDataGaps.find(gap => gap.label === selectedMonth) || null;
  const selectedOcGap = ocDataGaps.find(gap => gap.label === selectedMonth) || null;
  const workforceLoadGap = workforceDataMetadata?.gaps?.[0] || null;
  const telephonyAvailableMonths = months.filter(month => telephonyData?.[month]);
  const telephonyAvailabilityRange = telephonyAvailableMonths.length > 0
    ? `${telephonyAvailableMonths[0]}–${telephonyAvailableMonths.at(-1)}`
    : 'the published months';

  const currentPracticeRecord = useMemo(() => {
    if (!selectedPractice || isPcnSelected) return null;
    return appointmentData[selectedMonth]?.practices?.find(
      practice => practice.odsCode === selectedPractice.odsCode,
    ) || null;
  }, [selectedPractice, isPcnSelected, appointmentData, selectedMonth]);

  // Cross-source workforce metrics must use the same month as appointments.
  // The Workforce tab can display its explicitly-labelled latest-month fallback,
  // but that fallback must not silently leak into Overview, Compare or AI.
  const workforceByOds = useMemo(() => {
    if (
      !workforceNationalData
      || workforceDataMetadata?.effectiveMonth !== selectedMonth
      || workforceDataMetadata?.fallback
    ) return new Map();
    const monthData = workforceNationalData[selectedMonth];
    if (!monthData?.practices) return new Map();
    return new Map(monthData.practices.map(practice => [practice.odsCode, practice]));
  }, [workforceNationalData, workforceDataMetadata, selectedMonth]);

  // Aggregate metrics for EVERY PCN in the selected month. Used as the peer set
  // for PCN-vs-PCN rankings and national/ICB distributions when a PCN is selected.
  const pcnAggregates = useMemo(() => {
    // Only compute the full PCN peer set when a PCN is the selected entity —
    // avoids ~1.3k aggregations on every data change for ordinary practice users.
    if (!isPcnSelected) return [];
    const currentData = appointmentData[selectedMonth];
    if (!currentData?.practices) return [];
    // Shared with the scheduled monthly analyses (src/utils/caipAnalysisInputs.js).
    return buildPcnAggregates({
      practices: currentData.practices,
      telephonyByOds,
      ocByOds,
      month: selectedMonth,
    });
  }, [isPcnSelected, appointmentData, selectedMonth, telephonyByOds, ocByOds]);

  // Map of pcnCode -> aggregate record for quick lookup
  const pcnAggregatesByCode = useMemo(() => {
    return new Map(pcnAggregates.map(r => [r.pcnCode, r]));
  }, [pcnAggregates]);

  // A PCN's membership can change month to month. The object captured when the
  // user first selected the PCN is only an identity; all month-sensitive panels
  // use the aggregate rebuilt from the currently selected appointment snapshot.
  const currentPcnAggregate = useMemo(() => {
    if (!isPcnSelected) return null;
    return pcnAggregatesByCode.get(selectedPractice?.pcnCode) || null;
  }, [isPcnSelected, pcnAggregatesByCode, selectedPractice?.pcnCode]);

  const currentPcnMemberOdsCodes = useMemo(
    () => currentPcnAggregate?.memberOdsCodes || [],
    [currentPcnAggregate],
  );
  const selectedEntityForMonth = isPcnSelected
    ? (currentPcnAggregate || selectedPractice)
    : (currentPracticeRecord || selectedPractice);

  const comparePcnResults = useMemo(() => {
    if (!appointmentData[selectedMonth] || compareSearchQuery.length < 2) return [];
    const term = compareSearchQuery.toLowerCase();
    const pcnMap = new Map();
    appointmentData[selectedMonth].practices.forEach(practice => {
      const pcnName = practice.pcnName || '';
      const pcnCode = practice.pcnCode || '';
      if (pcnName.toLowerCase().includes(term) || pcnCode.toLowerCase().includes(term)) {
        const key = `${pcnCode}__${pcnName}`;
        if (!pcnMap.has(key)) {
          pcnMap.set(key, {
            pcnCode,
            pcnName,
            count: 0,
          });
        }
        pcnMap.get(key).count += 1;
      }
    });
    return Array.from(pcnMap.values()).sort((a, b) => b.count - a.count);
  }, [appointmentData, selectedMonth, compareSearchQuery]);

  const timeRangeMonths = useMemo(() => resolveTimeRangeMonths({
    preset: timeRangePreset,
    startMonth: customStartMonth,
    endMonth: customEndMonth,
    months,
  }), [timeRangePreset, customStartMonth, customEndMonth, months]);

  // NHS England publication notes for the figures on the active tab. Dataset tabs
  // show the selected month; the multi-month tabs show every month in the range.
  const activeNhsDataNotes = useMemo(() => {
    if (dashboardSection) {
      return getNhsDataNotes({
        months: section === 'workforce' ? [selectedMonth] : timeRangeMonths,
        datasets: section === 'overview' ? NHS_DATA_DATASETS : [section],
      });
    }
    if (NHS_DATA_DATASETS.includes(activeSubTab)) {
      return getNhsDataNotes({ months: [selectedMonth], datasets: [activeSubTab] });
    }
    if (['trends', 'forecasting', 'compare'].includes(activeSubTab)) {
      return getNhsDataNotes({ months: timeRangeMonths });
    }
    return getNhsDataNotes({ months: [selectedMonth] });
  }, [activeSubTab, dashboardSection, section, selectedMonth, timeRangeMonths]);

  const requestEntityAppointmentSeries = useCallback((entity, months, options = {}) => {
    if (entity?.isPcnAggregate) {
      return getPcnAppointmentSeries({
        pcnCode: entity.pcnCode,
        months,
        ...options,
      });
    }
    return getPracticeAppointmentSeries({
      odsCode: entity?.odsCode,
      months,
      ...options,
    });
  }, []);

  // Combine one compact appointment point with the already-loaded supplemental
  // sources. PCN appointment records expose their month-specific member ODS codes,
  // so telephony and OC remain true pooled aggregates as membership changes.
  const buildSeriesMetricPoint = useCallback((entity, appointmentRecord, month) => {
    if (!appointmentRecord) return null;

    const supplementalGaps = [];
    const telephonyUnavailable = Object.keys(telephonyData || {}).length === 0
      && telephonyDataGaps.length > 0;
    const ocUnavailable = Object.keys(ocData || {}).length === 0 && ocDataGaps.length > 0;
    const telephonyGap = telephonyDataGaps.find(gap => gap.label === month)
      || (telephonyUnavailable ? telephonyDataGaps[0] : null);
    const ocGap = ocDataGaps.find(gap => gap.label === month)
      || (ocUnavailable ? ocDataGaps[0] : null);
    const ocMonthData = ocData?.[month];
    const ocDataStatus = ocGap ? 'gap' : (ocMonthData ? 'available' : 'not-published');
    if (telephonyGap) supplementalGaps.push({ dataset: 'telephony', error: telephonyGap.error });
    if (ocGap) supplementalGaps.push({ dataset: 'online consultations', error: ocGap.error });

    const applyGapProvenance = (metrics) => {
      metrics.ocDataStatus = ocDataStatus;
      if (telephonyGap) {
        metrics.hasTelephonyData = false;
        metrics.answeredCalls = null;
        metrics.inboundCalls = null;
        metrics.missedCalls = null;
        metrics.callsPer1000 = null;
        metrics.missedCallsPer1000 = null;
        metrics.missedCallPct = null;
        metrics.gpApptsPerCall = null;
        metrics.totalApptsPerCall = null;
      }
      if (ocGap) {
        metrics.hasOCData = false;
        metrics.ocSubmissions = null;
        metrics.gpApptOrOCPerDayPct = null;
        metrics.gpApptOrOCPer1000 = null;
        metrics.gpApptsPerCall = null;
        metrics.totalApptsPerCall = null;
      }
      return metrics;
    };

    if (entity?.isPcnAggregate) {
      const memberOdsCodes = appointmentRecord.memberOdsCodes || [];
      const telephonyByMonth = new Map(
        (telephonyData?.[month]?.practices || []).map(item => [item.odsCode, item]),
      );
      const ocByMonth = new Map(
        (ocMonthData?.practices || []).map(item => [item.odsCode, item]),
      );
      const meta = { pcnCode: entity.pcnCode, pcnName: entity.pcnName };
      const telephony = aggregateTelephonyRecord(
        memberOdsCodes.map(odsCode => telephonyByMonth.get(odsCode)),
        meta,
      );
      const oc = aggregateOCRecord(
        memberOdsCodes.map(odsCode => ocByMonth.get(odsCode)),
        meta,
      );
      return {
        metrics: applyGapProvenance(calculatePracticeMetrics(
          appointmentRecord,
          telephonyGap ? null : telephony,
          ocGap ? null : oc,
          appointmentRecord.listSize || null,
          month,
        )),
        telephony: telephonyGap ? null : telephony,
        oc: ocGap ? null : oc,
        gaps: supplementalGaps,
      };
    }

    const telephony = telephonyData?.[month]?.practices?.find(
      item => item.odsCode === appointmentRecord.odsCode,
    ) || null;
    const oc = ocMonthData?.practices?.find(
      item => item.odsCode === appointmentRecord.odsCode,
    ) || null;
    return {
      metrics: applyGapProvenance(calculatePracticeMetrics(
        appointmentRecord,
        telephonyGap ? null : telephony,
        ocGap ? null : oc,
        appointmentRecord.listSize || null,
        month,
      )),
      oc: ocGap ? null : oc,
      gaps: supplementalGaps,
    };
  }, [telephonyData, ocData, telephonyDataGaps, ocDataGaps]);

  // Dismiss the analysis info popover on outside click or Escape.
  useEffect(() => {
    if (!showAnalysisInfo) return undefined;

    const handlePointerDown = (event) => {
      if (!analysisInfoRef.current?.contains(event.target)) setShowAnalysisInfo(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShowAnalysisInfo(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAnalysisInfo]);

  const caipAnalysisDisabledReason = !selectedPractice
    ? 'Select a practice first'
    : workforceLoading
      ? 'Waiting for workforce data...'
      : hasExistingAnalysis
        ? 'View Analysis'
        : 'Generate AI Analysis';

  // PCNs are analysed from their pooled figures, against other PCNs.
  const isCAIPAnalysisDisabled = isAiLoading || !selectedPractice || workforceLoading;
  const analysisEntityLabel = isPcnSelected ? 'PCN' : 'practice';

  // Single-month figures describe the newest month inside the range.
  useEffect(() => {
    const latestMonth = snapshotMonthFor(timeRangeMonths);
    if (!latestMonth) return;
    if (selectedMonth !== latestMonth) {
      setSelectedMonth(latestMonth);
    }
  }, [timeRangeMonths, selectedMonth]);

  const addPracticesToCompare = useCallback((practicesToAdd) => {
    if (!practicesToAdd || practicesToAdd.length === 0) return;
    const existing = new Set(comparePractices.map(p => p.odsCode));
    const merged = [...comparePractices];
    let addedCount = 0;
    practicesToAdd.forEach(practice => {
      if (!existing.has(practice.odsCode)) {
        merged.push(practice);
        existing.add(practice.odsCode);
        addedCount++;
      }
    });
    setComparePractices(merged);
    if (addedCount > 0) {
      trackEvent('compare_practices_added', { count: addedCount, total: merged.length });
    }
  }, [comparePractices]);

  // Comparison charts retain every requested label; repository gaps become null
  // points rather than silently shortening the time axis.
  const compareTrendMonths = timeRangeMonths;

  const compareChartMonths = useMemo(() => {
    if (compareZoom) {
      return compareTrendMonths.slice(-6);
    }
    return compareTrendMonths;
  }, [compareTrendMonths, compareZoom]);

  const compareColorMap = useMemo(() => {
    const map = new Map();
    comparePractices.forEach((practice, index) => {
      map.set(practice.odsCode, COMPARISON_COLORS[index % COMPARISON_COLORS.length]);
    });
    return map;
  }, [comparePractices]);

  useEffect(() => {
    const requestGeneration = compareTrendRequestGenerationRef.current + 1;
    compareTrendRequestGenerationRef.current = requestGeneration;
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrentRequest = () => (
      !signal.aborted && compareTrendRequestGenerationRef.current === requestGeneration
    );

    setCompareTrendData([]);
    setCompareTrendGaps([]);
    if (comparePractices.length === 0 || compareTrendMonths.length === 0 || isLoading) {
      setCompareTrendsLoading(false);
      return () => controller.abort();
    }

    setCompareTrendsLoading(true);
    const loadComparisonTrends = async () => {
      const gaps = [];
      try {
        const entries = await Promise.all(comparePractices.map(async (practice, index) => {
          const color = compareColorMap.get(practice.odsCode)
            || COMPARISON_COLORS[index % COMPARISON_COLORS.length];
          const seriesByMonth = new Map(compareTrendMonths.map(month => [month, null]));
          try {
            const result = await requestEntityAppointmentSeries(
              practice,
              compareTrendMonths,
              { signal },
            );
            result.series.forEach((point, pointIndex) => {
              const fallbackMonth = compareTrendMonths[pointIndex];
              const month = getSeriesPointLabel(point, fallbackMonth);
              if (point.status !== 'ok' || !point.record) {
                gaps.push({
                  entity: practice.gpName,
                  month,
                  error: point.error,
                });
                return;
              }
              const metricPoint = buildSeriesMetricPoint(practice, point.record, month);
              metricPoint?.gaps.forEach(gap => {
                gaps.push({
                  entity: practice.gpName,
                  month,
                  dataset: gap.dataset,
                  error: gap.error,
                });
              });
              seriesByMonth.set(month, metricPoint);
            });
          } catch (error) {
            if (error?.name === 'AbortError' || signal.aborted) throw error;
            compareTrendMonths.forEach(month => {
              gaps.push({ entity: practice.gpName, month, error: { message: error.message } });
            });
          }
          return { practice, color, seriesByMonth };
        }));

        if (isCurrentRequest()) {
          setCompareTrendData(entries);
          setCompareTrendGaps(gaps);
        }
      } catch (error) {
        if (isCurrentRequest() && error?.name !== 'AbortError') {
          console.error('Error loading compact comparison trends:', error);
          setCompareTrendGaps([{ entity: 'Comparison', month: '', error: { message: error.message } }]);
        }
      } finally {
        if (isCurrentRequest()) setCompareTrendsLoading(false);
      }
    };

    loadComparisonTrends();
    return () => controller.abort();
  }, [
    comparePractices,
    compareTrendMonths,
    compareColorMap,
    isLoading,
    requestEntityAppointmentSeries,
    buildSeriesMetricPoint,
    compareTrendRetry,
  ]);

  const compareRows = useMemo(() => {
    return comparePractices.map(practice => {
      let data, telephony, oc, workforce;
      if (practice.isPcnAggregate) {
        // Aggregate the PCN's members for the selected month
        const members = appointmentData[selectedMonth]?.practices?.filter(
          p => (p.pcnCode || '') === practice.pcnCode
        ) || [];
        const meta = { pcnCode: practice.pcnCode, pcnName: practice.pcnName };
        data = members.length > 0 ? aggregateAppointmentRecord(members, meta) : null;
        telephony = aggregateTelephonyRecord(members.map(m => telephonyByOds.get(m.odsCode)), meta);
        oc = aggregateOCRecord(members.map(m => ocByOds.get(m.odsCode)), meta);
        workforce = aggregateWorkforceRecord(members.map(m => workforceByOds.get(m.odsCode)).filter(Boolean), meta);
      } else {
        data = appointmentData[selectedMonth]?.practices?.find(
          p => p.odsCode === practice.odsCode
        );
        telephony = telephonyByOds.get(practice.odsCode) || null;
        oc = ocByOds.get(practice.odsCode) || null;
        workforce = workforceByOds.get(practice.odsCode) || null;
      }
      const metrics = data ? calculatePracticeMetrics(
        data, telephony, oc, data.listSize || null, selectedMonth
      ) : null;
      const waitBuckets = [
        { label: 'Same Day', value: metrics?.sameDayPct },
        { label: '1-7 Days', value: metrics?.oneToSevenDaysPct },
        { label: '8-14 Days', value: metrics?.eightToFourteenDaysPct },
        { label: '15-21 Days', value: metrics?.fifteenToTwentyOneDaysPct },
        { label: '22-28 Days', value: metrics?.twentyTwoToTwentyEightDaysPct },
        { label: '28+ Days', value: metrics?.twentyEightPlusDaysPct },
      ].filter(bucket => bucket.value !== null && bucket.value !== undefined);
      const topWait = waitBuckets.reduce((best, current) => {
        if (!best) return current;
        return current.value > best.value ? current : best;
      }, null);

      // Calculate workforce metrics for comparison
      const listSize = data?.listSize || practice.listSize || 0;
      const gpWte = workforce?.workforce?.totals?.totalWteGP || 0;
      const clinicalWte = workforce?.workforce?.totals?.totalWteClinical || 0;
      const adminWte = workforce?.workforce?.totals?.totalWteNonClinical || 0;
      const totalWte = workforce?.workforce?.totals?.totalWte || 0;
      const patientsPerGpWte = gpWte > 0 ? listSize / gpWte : null;
      const patientsPerClinicalWte = clinicalWte > 0 ? listSize / clinicalWte : null;

      return {
        practice,
        memberCount: data?.memberCount,
        metrics,
        telephony,
        oc,
        workforce: workforce ? {
          gpWte,
          clinicalWte,
          adminWte,
          totalWte,
          patientsPerGpWte,
          patientsPerClinicalWte,
          hasData: true,
        } : { hasData: false },
        color: compareColorMap.get(practice.odsCode),
        topWaitLabel: topWait ? topWait.label : null,
        topWaitValue: topWait ? topWait.value : null,
      };
    });
  }, [comparePractices, appointmentData, selectedMonth, telephonyByOds, ocByOds, workforceByOds, compareColorMap]);

  const sortedCompareRows = useMemo(() => {
    const sorted = [...compareRows];
    const direction = compareSort.direction === 'asc' ? 1 : -1;
    const getValue = (row) => {
      switch (compareSort.key) {
        case 'practice':
          return row.practice.gpName || '';
        case 'gpDayPct':
          return row.metrics?.gpApptPerDayPct;
        case 'gpOcDayPct':
          return row.metrics?.gpApptOrOCPerDayPct;
        case 'gpPer1000':
          return row.metrics?.gpApptsPer1000;
        case 'gpOcPer1000':
          return row.metrics?.gpApptOrOCPer1000;
        case 'dnaPct':
          return row.metrics?.dnaPct;
        case 'sameDayPct':
          return row.metrics?.sameDayPct;
        case 'urgentSameDayPct':
          return row.metrics?.urgentSameDayPct;
        case 'nonUrgentWithin14DaysPct':
          return row.metrics?.nonUrgentWithin14DaysPct;
        case 'f2fPct':
          return row.metrics?.faceToFacePct;
        case 'topWaitPct':
          return row.topWaitValue;
        case 'gpApptsPerCall':
          return row.metrics?.gpApptsPerCall;
        case 'missedCallPct':
          return row.metrics?.reportedMissedCallPct;
        case 'ocRatePer1000':
          return row.oc?.ratePer1000;
        case 'clinicalOcPer1000':
          return row.oc?.clinicalPer1000;
        default:
          return null;
      }
    };

    sorted.sort((a, b) => {
      const aVal = getValue(a);
      const bVal = getValue(b);
      const aMissing = aVal === null || aVal === undefined || Number.isNaN(aVal);
      const bMissing = bVal === null || bVal === undefined || Number.isNaN(bVal);

      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;

      if (compareSort.key === 'practice') {
        return aVal.localeCompare(bVal) * direction;
      }
      return (aVal - bVal) * direction;
    });

    return sorted;
  }, [compareRows, compareSort]);

  // Get current practice data with metrics
  const practiceMetrics = useMemo(() => {
    if (!selectedPractice || !appointmentData[selectedMonth]) return null;

    const currentData = appointmentData[selectedMonth];

    // ---- PCN aggregate branch ----------------------------------------------
    // When a PCN is selected, the synthetic record IS the appointment data and
    // rankings/distributions are computed against the other PCNs, not practices.
    if (selectedPractice.isPcnAggregate) {
      const pcnRecord = pcnAggregatesByCode.get(selectedPractice.pcnCode);
      if (!pcnRecord) return null;

      const peers = pcnAggregates.filter(r => r.listSize >= 1500 && r.gpApptPerDayPct > 0);
      const sortedNational = [...peers].sort((a, b) => b.gpApptPerDayPct - a.gpApptPerDayPct);
      const nationalRank = getCompetitionRank(sortedNational, pcnRecord.pcnCode, r => r.gpApptPerDayPct, 'desc', r => r.pcnCode);

      const icbPeers = pcnRecord.icbCode
        ? peers.filter(r => r.icbCode === pcnRecord.icbCode)
        : [];
      const sortedICB = [...icbPeers].sort((a, b) => b.gpApptPerDayPct - a.gpApptPerDayPct);
      const icbRank = getCompetitionRank(sortedICB, pcnRecord.pcnCode, r => r.gpApptPerDayPct, 'desc', r => r.pcnCode);

      const gpOcPeers = peers.filter(r => r.gpApptOrOCPerDayPct != null);
      const sortedNationalGpOc = [...gpOcPeers].sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct);
      const gpOcNationalRank = getCompetitionRank(sortedNationalGpOc, pcnRecord.pcnCode, r => r.gpApptOrOCPerDayPct, 'desc', r => r.pcnCode);
      const sortedIcbGpOc = gpOcPeers
        .filter(r => pcnRecord.icbCode && r.icbCode === pcnRecord.icbCode)
        .sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct);
      const gpOcIcbRank = getCompetitionRank(sortedIcbGpOc, pcnRecord.pcnCode, r => r.gpApptOrOCPerDayPct, 'desc', r => r.pcnCode);

      const spectrumPeers = peers.filter(r => r.listSize >= 1000);
      const rankRows = sortedNational.map(r => ({
        odsCode: r.odsCode,
        gpName: r.pcnName,
        pcnCode: r.pcnCode,
        pcnName: r.pcnName,
        subICBCode: r.subICBCode,
        icbCode: r.icbCode,
        listSize: r.listSize,
        gpApptPerDayPct: r.gpApptPerDayPct || 0,
        gpApptOrOCPerDayPct: r.gpApptOrOCPerDayPct ?? null,
      }));

      return {
        ...pcnRecord,
        nationalRank,
        icbRank,
        pcnRank: null,
        gpOcNationalRank,
        gpOcIcbRank,
        gpOcPcnRank: null,
        totalPractices: sortedNational.length,
        gpOcTotalPractices: sortedNationalGpOc.length,
        icbPracticeCount: sortedICB.length,
        gpOcIcbPracticeCount: sortedIcbGpOc.length,
        pcnPracticeCount: pcnRecord.memberCount,
        rankEntityLabel: 'PCNs',
        allGpApptPerDayPctValues: spectrumPeers.map(r => r.gpApptPerDayPct),
        allGpOcPerDayPctValues: spectrumPeers
          .map(r => r.gpApptOrOCPerDayPct)
          .filter(value => value != null),
        rankedByGpApptPerDay: rankRows,
        rankedByGpOcPerDay: rankRows
          .filter(row => row.gpApptOrOCPerDayPct != null)
          .sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct),
      };
    }
    // ------------------------------------------------------------------------

    const practice = currentData.practices.find(
      p => p.odsCode === selectedPractice.odsCode
    );

    if (!practice) return null;

    // Get telephony data for this practice (if available)
    const practiceTelephony = telephonyByOds.get(practice.odsCode) || null;

    // Get OC data for this practice (if available)
    const practiceOC = ocByOds.get(practice.odsCode) || null;

    // Shared with the scheduled monthly analyses so both describe the practice
    // with the same figures. Per-capita metrics stay null when list size is unknown.
    const metrics = calculateCaipPracticeMetrics(
      practice,
      practiceTelephony,
      practiceOC,
      selectedMonth
    );

    // Calculate rankings based on gpApptPerDayPct metric (higher = better access)
    const allPractices = currentData.practices;
    const allMetricsWithOds = allPractices.map(p => {
      const population = p.listSize || null;
      const pTelephony = telephonyByOds.get(p.odsCode) || null;
      const pOC = ocByOds.get(p.odsCode) || null;
      const metrics = calculatePracticeMetrics(p, pTelephony, pOC, population, selectedMonth);
      return {
        odsCode: p.odsCode,
        gpName: p.gpName,
        pcnCode: p.pcnCode,
        pcnName: p.pcnName,
        subICBCode: p.subICBCode,
        icbCode: pOC?.icbCode || pTelephony?.icbCode || null,
        icbName: pOC?.icbName || pTelephony?.icbName || null,
        listSize: p.listSize || 0,
        gpApptPerDayPct: metrics.gpApptPerDayPct || 0,
        gpApptOrOCPerDayPct: metrics.gpApptOrOCPerDayPct ?? null,
      };
    }).filter(m => m.gpApptPerDayPct > 0 && m.listSize >= 1500);

    // Sort by gpApptPerDayPct descending (higher = better)
    const sortedNational = [...allMetricsWithOds].sort((a, b) => b.gpApptPerDayPct - a.gpApptPerDayPct);
    const nationalRank = getCompetitionRank(sortedNational, practice.odsCode, p => p.gpApptPerDayPct);

    // ICB ranking
    const practiceICBCode = practiceOC?.icbCode || practiceTelephony?.icbCode || null;
    const practiceICBName = practiceOC?.icbName || practiceTelephony?.icbName || null;
    const icbPractices = practiceICBCode
      ? allMetricsWithOds.filter(p => p.icbCode === practiceICBCode)
      : [];
    const sortedICB = [...icbPractices].sort((a, b) => b.gpApptPerDayPct - a.gpApptPerDayPct);
    const icbRank = getCompetitionRank(sortedICB, practice.odsCode, p => p.gpApptPerDayPct);

    // PCN ranking
    const pcnPractices = allMetricsWithOds.filter(p => p.pcnCode === practice.pcnCode);
    const sortedPCN = [...pcnPractices].sort((a, b) => b.gpApptPerDayPct - a.gpApptPerDayPct);
    const pcnRank = getCompetitionRank(sortedPCN, practice.odsCode, p => p.gpApptPerDayPct);

    const gpOcMetrics = allMetricsWithOds.filter(p => p.gpApptOrOCPerDayPct != null);
    const sortedNationalGpOc = [...gpOcMetrics].sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct);
    const gpOcNationalRank = getCompetitionRank(sortedNationalGpOc, practice.odsCode, p => p.gpApptOrOCPerDayPct);
    const sortedIcbGpOc = gpOcMetrics
      .filter(p => practiceICBCode && p.icbCode === practiceICBCode)
      .sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct);
    const gpOcIcbRank = getCompetitionRank(sortedIcbGpOc, practice.odsCode, p => p.gpApptOrOCPerDayPct);
    const sortedPcnGpOc = gpOcMetrics
      .filter(p => p.pcnCode === practice.pcnCode)
      .sort((a, b) => b.gpApptOrOCPerDayPct - a.gpApptOrOCPerDayPct);
    const gpOcPcnRank = getCompetitionRank(sortedPcnGpOc, practice.odsCode, p => p.gpApptOrOCPerDayPct);

    // Extract all national values for spectrum visualization (exclude small practices < 1000 patients)
    const MIN_POPULATION_FOR_SPECTRUM = 1000;
    const spectrumPractices = allMetricsWithOds.filter(m => m.listSize >= MIN_POPULATION_FOR_SPECTRUM);
    const allGpApptPerDayPctValues = spectrumPractices.map(m => m.gpApptPerDayPct);
    const allGpOcPerDayPctValues = spectrumPractices
      .map(m => m.gpApptOrOCPerDayPct)
      .filter(value => value != null);

    return {
      ...practice,
      ...metrics,
      icbCode: practiceICBCode,
      icbName: practiceICBName,
      telephony: practiceTelephony,
      oc: practiceOC,
      nationalRank,
      icbRank,
      pcnRank,
      gpOcNationalRank,
      gpOcIcbRank,
      gpOcPcnRank,
      totalPractices: sortedNational.length,
      gpOcTotalPractices: sortedNationalGpOc.length,
      icbPracticeCount: sortedICB.length,
      gpOcIcbPracticeCount: sortedIcbGpOc.length,
      pcnPracticeCount: sortedPCN.length,
      gpOcPcnPracticeCount: sortedPcnGpOc.length,
      // National distribution for spectrum visualization
      allGpApptPerDayPctValues,
      allGpOcPerDayPctValues,
      // Sorted arrays for leaderboard tables
      rankedByGpApptPerDay: sortedNational,
      rankedByGpOcPerDay: sortedNationalGpOc,
    };
  }, [selectedPractice, appointmentData, selectedMonth, telephonyByOds, ocByOds, pcnAggregates, pcnAggregatesByCode]);

  // Aggregate workforce record for the selected PCN (member practices summed)
  const pcnWorkforceRecord = useMemo(() => {
    if (!isPcnSelected || currentPcnMemberOdsCodes.length === 0) return null;
    return buildPcnWorkforceRecord({
      memberOdsCodes: currentPcnMemberOdsCodes,
      workforceByOds,
      pcnCode: selectedPractice.pcnCode,
      pcnName: currentPcnAggregate?.pcnName || selectedPractice.pcnName,
    });
  }, [isPcnSelected, currentPcnMemberOdsCodes, currentPcnAggregate, selectedPractice, workforceByOds]);

  // The workforce figures a CAIP Analysis uses: the Workforce tab's for a
  // practice, the pooled totals for a PCN (both only for the selected month).
  const pcnAnalysisWorkforceMetrics = useMemo(
    () => (isPcnSelected ? calculateCaipPcnWorkforceMetrics(pcnWorkforceRecord, selectedMonth) : null),
    [isPcnSelected, pcnWorkforceRecord, selectedMonth],
  );
  const analysisWorkforceMetrics = isPcnSelected ? pcnAnalysisWorkforceMetrics : workforceMetrics;

  // Aggregate telephony record for the selected PCN
  const pcnTelephonyRecord = useMemo(() => {
    if (!isPcnSelected || currentPcnMemberOdsCodes.length === 0) return null;
    return aggregateTelephonyRecord(
      currentPcnMemberOdsCodes.map(ods => telephonyByOds.get(ods)),
      {
        pcnCode: selectedPractice.pcnCode,
        pcnName: currentPcnAggregate?.pcnName || selectedPractice.pcnName,
      },
    );
  }, [isPcnSelected, currentPcnMemberOdsCodes, currentPcnAggregate, selectedPractice, telephonyByOds]);

  // Aggregate online-consultations record for the selected PCN
  const pcnOcRecord = useMemo(() => {
    if (!isPcnSelected || currentPcnMemberOdsCodes.length === 0) return null;
    return aggregateOCRecord(
      currentPcnMemberOdsCodes.map(ods => ocByOds.get(ods)),
      {
        pcnCode: selectedPractice.pcnCode,
        pcnName: currentPcnAggregate?.pcnName || selectedPractice.pcnName,
      },
    );
  }, [isPcnSelected, currentPcnMemberOdsCodes, currentPcnAggregate, selectedPractice, ocByOds]);

  // Per-member detail rows for the selected PCN (used in member breakdown tables)
  const pcnMemberRows = useMemo(() => {
    if (!isPcnSelected || currentPcnMemberOdsCodes.length === 0) return [];
    const monthData = appointmentData[selectedMonth];
    if (!monthData?.practices) return [];
    const byOds = new Map(monthData.practices.map(p => [p.odsCode, p]));
    return currentPcnMemberOdsCodes.map(ods => {
      const appt = byOds.get(ods);
      const tel = telephonyByOds.get(ods) || null;
      const oc = ocByOds.get(ods) || null;
      const wf = workforceByOds.get(ods) || null;
      const metrics = appt
        ? calculatePracticeMetrics(appt, tel, oc, appt.listSize || null, selectedMonth)
        : {};
      const gpWte = wf?.workforce?.totals?.totalWteGP || 0;
      const listSize = appt?.listSize || 0;
      return {
        odsCode: ods,
        gpName: appt?.gpName || ods,
        listSize,
        ...metrics,
        hasStaffBreakdown: Boolean(appt?.staffBreakdown),
        telephony: tel,
        oc,
        workforce: calculateCaipWorkforceMetrics(wf, selectedMonth),
        gpWte,
        patientsPerGpWte: gpWte > 0 && listSize > 0 ? listSize / gpWte : null,
      };
    }).sort((a, b) => (b.listSize || 0) - (a.listSize || 0));
  }, [isPcnSelected, currentPcnMemberOdsCodes, appointmentData, selectedMonth, telephonyByOds, ocByOds, workforceByOds]);

  const pcnAverages = useMemo(() => {
    if (!appointmentData[selectedMonth] || !selectedPractice) return null;
    const currentData = appointmentData[selectedMonth];
    const pcnPractices = currentData.practices.filter(
      practice => practice.pcnCode === selectedEntityForMonth.pcnCode
    );
    if (pcnPractices.length === 0) return null;

    if (dashboardSection && !isPcnSelected && selectedEntityForMonth.pcnCode) {
      // Apply the same availability criteria locally as in the national distributions.
      const samples = collectPracticeNationalArrays({
        practices: pcnPractices, telephonyByOds, ocByOds, workforceByOds, month: selectedMonth,
      });
      return Object.fromEntries(Object.entries(samples).map(([key, values]) => [
        key, values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      ]));
    }

    // Average each metric over the practices that actually have it, so
    // missing data (null) is excluded rather than counted as zero.
    const metricKeys = ['gpApptPerDayPct', 'gpApptOrOCPerDayPct', 'gpApptsPer1000', 'dnaPct', 'sameDayPct'];
    const totals = pcnPractices.reduce((acc, practice) => {
      const population = practice.listSize || null;
      const practiceTelephony = telephonyByOds.get(practice.odsCode) || null;
      const practiceOC = ocByOds.get(practice.odsCode) || null;
      const metrics = calculatePracticeMetrics(practice, practiceTelephony, practiceOC, population, selectedMonth);
      metricKeys.forEach(key => {
        const value = metrics[key];
        if (value != null && !Number.isNaN(value)) {
          acc[key].sum += value;
          acc[key].count += 1;
        }
      });
      return acc;
    }, Object.fromEntries(metricKeys.map(key => [key, { sum: 0, count: 0 }])));

    if (metricKeys.every(key => totals[key].count === 0)) return null;
    return Object.fromEntries(metricKeys.map(key => [
      key,
      totals[key].count > 0 ? totals[key].sum / totals[key].count : null,
    ]));
  }, [appointmentData, selectedMonth, selectedPractice, selectedEntityForMonth, telephonyByOds, ocByOds, dashboardSection, isPcnSelected, workforceByOds]);

  // National PCN averages (mean across every PCN) — used as the comparison
  // baseline when a PCN is selected, instead of the (circular) average of the
  // PCN's own member practices.
  const pcnPeerAverages = useMemo(() => {
    if (!isPcnSelected || pcnAggregates.length === 0) return null;
    const metricKeys = ['gpApptPerDayPct', 'gpApptOrOCPerDayPct', 'gpApptsPer1000', 'dnaPct', 'sameDayPct'];
    const totals = Object.fromEntries(metricKeys.map(key => [key, { sum: 0, count: 0 }]));
    pcnAggregates.forEach(rec => {
      metricKeys.forEach(key => {
        const value = rec[key];
        if (value != null && !Number.isNaN(value)) {
          totals[key].sum += value;
          totals[key].count += 1;
        }
      });
    });
    if (metricKeys.every(key => totals[key].count === 0)) return null;
    return Object.fromEntries(metricKeys.map(key => [
      key,
      totals[key].count > 0 ? totals[key].sum / totals[key].count : null,
    ]));
  }, [isPcnSelected, pcnAggregates]);

  // The averages used by the GP-appointments comparison panels: national-PCN
  // baseline for a PCN, the practice's own PCN average for a practice.
  const comparisonAverages = isPcnSelected ? pcnPeerAverages : pcnAverages;

  // Calculate network averages
  const networkAverages = useMemo(() => {
    if (!appointmentData[selectedMonth]) return null;

    const currentData = appointmentData[selectedMonth];
    const allMetrics = currentData.practices.map(practice => {
      const population = practice.listSize || null;
      const practiceTelephony = telephonyByOds.get(practice.odsCode) || null;
      const practiceOC = ocByOds.get(practice.odsCode) || null;
      return calculatePracticeMetrics(practice, practiceTelephony, practiceOC, population, selectedMonth);
    });

    return calculateNetworkAverages(allMetrics);
  }, [appointmentData, selectedMonth, telephonyByOds, ocByOds]);

  // Collect national metric arrays for percentile calculations
  const nationalMetricArrays = useMemo(() => {
    if (!appointmentData[selectedMonth]) return {};

    const currentData = appointmentData[selectedMonth];

    // When a PCN is selected, percentiles compare against the other PCNs.
    if (isPcnSelected) {
      return collectPcnNationalArrays({
        practices: currentData.practices,
        pcnAggregates,
        workforceByOds,
      });
    }

    // Shared with the scheduled monthly analyses (src/utils/caipAnalysisInputs.js).
    return collectPracticeNationalArrays({
      practices: currentData.practices,
      telephonyByOds,
      ocByOds,
      workforceByOds,
      month: selectedMonth,
    });
  }, [appointmentData, selectedMonth, telephonyByOds, ocByOds, workforceByOds, isPcnSelected, pcnAggregates]);

  // England-level urgency rates for the selected month (GPAD Tables 2d/2e).
  // These are pooled rates recomputed from summed day buckets across every practice,
  // not an average of practice rates, so they match NHS England's published England
  // figures. Null for months released before the urgency tables existed.
  const nationalUrgency = useMemo(
    () => calculateNationalUrgency(appointmentData[selectedMonth]),
    [appointmentData, selectedMonth],
  );

  // Check for existing CAIP analysis when practice changes
  useEffect(() => {
    if (!selectedPractice) {
      setSavedAnalysis(null);
      setHasExistingAnalysis(false);
      setIsAnalysisStale(false);
      setAiReport(null);
      return undefined;
    }

    let cancelled = false;
    const odsCode = selectedPractice.odsCode;
    setSavedAnalysis(null);
    setHasExistingAnalysis(false);
    setIsAnalysisStale(false);
    setAiReport(null);

    const checkExisting = async () => {
      try {
        let status = await checkAnalysisStatus(
          odsCode,
          selectedMonth,
          ENTIRE_TIMEFRAME_ANALYSIS_KEY
        );
        if (cancelled) return;

        // Preserve existing analyses generated before the fixed full-range cache key existed.
        if (!status.exists) {
          status = await checkAnalysisStatus(odsCode, latestAvailableMonth);
          if (cancelled) return;
        }

        if (status.exists && status.analysis) {
          setSavedAnalysis(status.analysis);
          setHasExistingAnalysis(true);
          setIsAnalysisStale(status.isStale);
          setAiReport(status.analysis.analysis);
        } else {
          setSavedAnalysis(null);
          setHasExistingAnalysis(false);
          setIsAnalysisStale(false);
          setAiReport(null);
        }
      } catch {
        // Silently handle - Firebase may not be configured
        if (!cancelled) setIsAnalysisStale(false);
      }
    };

    checkExisting();
    return () => {
      cancelled = true;
    };
  }, [selectedPractice, selectedMonth, latestAvailableMonth, analysisRefreshToken]);

  // Monthly schedule status for the selected practice. While this month's
  // scheduled analysis is still being prepared, check back every two minutes and
  // load the analysis as soon as it is saved.
  const scheduleOdsCode = isSchedulableCode(selectedPractice?.odsCode) ? selectedPractice.odsCode : null;
  const scheduledRunStatus = scheduleStatus?.currentRun?.status || null;

  // Last month's analysis for this practice or PCN, if one was archived when
  // this month's data refresh was confirmed.
  const previousAnalysisMonth = previousMonthLabel(savedAnalysis?.month || selectedMonth);
  useEffect(() => {
    setPreviousAnalysis(null);
    setShowPreviousAnalysis(false);
    const code = selectedPractice?.odsCode;
    if (!code || !previousAnalysisMonth) return undefined;
    let cancelled = false;
    loadArchivedAnalysis(code, previousAnalysisMonth).then((archived) => {
      if (!cancelled) setPreviousAnalysis(archived);
    });
    return () => { cancelled = true; };
  }, [selectedPractice?.odsCode, previousAnalysisMonth]);

  // The saved analysis in brief, and how this month's figures moved against
  // those behind last month's. The presentation module (and its markdown
  // parser) loads on demand, as the report itself does.
  const comparableAnalysisMonth = savedAnalysis?.month === selectedMonth ? selectedMonth : null;
  useEffect(() => {
    if (!aiReport) {
      setAnalysisInsights(null);
      return undefined;
    }
    let cancelled = false;
    import('../utils/nationalAnalysisPresentation').then(({ buildAnalysisEvidence, compareAnalysisEvidence, summariseAnalysis }) => {
      if (cancelled) return;
      let changes = null;
      if (comparableAnalysisMonth && previousAnalysis?.evidence?.length && practiceMetrics) {
        const current = buildAnalysisEvidence(practiceMetrics, nationalMetricArrays, analysisWorkforceMetrics);
        const rows = compareAnalysisEvidence(previousAnalysis.evidence, current);
        if (rows.length) changes = { month: previousAnalysis.month, rows };
      }
      setAnalysisInsights({ digest: summariseAnalysis(aiReport), changes });
    }).catch(() => {
      if (!cancelled) setAnalysisInsights(null);
    });
    return () => { cancelled = true; };
  }, [aiReport, comparableAnalysisMonth, previousAnalysis, practiceMetrics, nationalMetricArrays, analysisWorkforceMetrics]);
  useEffect(() => {
    setScheduleStatus(null);
    if (!scheduleOdsCode) return undefined;
    const controller = new AbortController();
    fetchPracticeScheduleStatus(scheduleOdsCode, { signal: controller.signal }).then((status) => {
      if (!controller.signal.aborted) setScheduleStatus(status);
    });
    return () => controller.abort();
  }, [scheduleOdsCode]);

  useEffect(() => {
    if (!scheduleOdsCode || !['preparing', 'sending'].includes(scheduledRunStatus) || hasExistingAnalysis) return undefined;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      const status = await fetchPracticeScheduleStatus(scheduleOdsCode, { signal: controller.signal });
      if (controller.signal.aborted || !status) return;
      setScheduleStatus(status);
      if (['sending', 'ready'].includes(status.currentRun?.status)) setAnalysisRefreshToken(value => value + 1);
    }, 120_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [scheduleOdsCode, scheduledRunStatus, hasExistingAnalysis]);

  // ========================================
  // BOOKMARK HANDLING
  // ========================================

  const isBookmarked = useMemo(() => {
    if (!selectedPractice) return false;
    return sharedBookmarks.some(b => b.odsCode === selectedPractice.odsCode);
  }, [selectedPractice, sharedBookmarks]);

  const toggleBookmark = useCallback(() => {
    if (!selectedEntityForMonth || !updateSharedBookmarks) return;

    if (isBookmarked) {
      updateSharedBookmarks(sharedBookmarks.filter(b => b.odsCode !== selectedEntityForMonth.odsCode));
      setToast({ type: 'info', message: 'Removed from bookmarks' });
      trackEvent('bookmark_removed', { ods_code: selectedEntityForMonth.odsCode });
    } else {
      updateSharedBookmarks([...sharedBookmarks, {
        odsCode: selectedEntityForMonth.odsCode,
        name: selectedEntityForMonth.gpName,
        gpName: selectedEntityForMonth.gpName,
        pcnCode: selectedEntityForMonth.pcnCode,
        pcnName: selectedEntityForMonth.pcnName,
        icbCode: selectedEntityForMonth.icbCode,
        icbName: selectedEntityForMonth.icbName,
        timestamp: new Date().toISOString(),
      }]);
      setToast({ type: 'success', message: 'Added to bookmarks' });
      trackEvent('bookmark_added', { ods_code: selectedEntityForMonth.odsCode });
    }
  }, [selectedEntityForMonth, isBookmarked, sharedBookmarks, updateSharedBookmarks]);

  // ========================================
  // CAIP ANALYSIS HANDLERS
  // ========================================

  // An analysis belongs to one exact practice-month selection. Abort and
  // invalidate it immediately when that identity changes so a late response can
  // never overwrite the next selection's UI.
  useEffect(() => {
    aiRequestGenerationRef.current += 1;
    aiRequestAbortRef.current?.abort('CAIP analysis selection changed');
    aiRequestAbortRef.current = null;
    setIsAiLoading(false);
    setAiError(null);
    setShowAnalysisInfo(false);
    setShowAIConsent(false);
    setShowEmailModal(false);
    setShowScheduleModal(false);
    setShowPreviousAnalysis(false);
    setPendingAnalysisEmail(null);

    return () => {
      aiRequestGenerationRef.current += 1;
      aiRequestAbortRef.current?.abort('CAIP analysis selection changed');
      aiRequestAbortRef.current = null;
    };
  }, [selectedPractice?.odsCode, selectedMonth]);

  // Handle CAIP Analysis button click
  const handleCAIPAnalysisClick = useCallback(() => {
    if (!selectedPractice) return;

    // If already have analysis, switch to analysis tab
    if (hasExistingAnalysis && aiReport) {
      setSelectedTab('analysis');
      return;
    }

    // Go straight to consent
    setShowAIConsent(true);
  }, [selectedPractice, hasExistingAnalysis, aiReport]);

  // Auto-trigger CAIP analysis when arriving via an email deep link (?autoAnalyze=true).
  // Fires once all prerequisites are ready: a practice is selected and workforce is loaded.
  const autoAnalyzeFiredRef = useRef(false);
  useEffect(() => {
    if (!initialAutoAnalyze || autoAnalyzeFiredRef.current) return;
    if (!selectedPractice || workforceLoading || !practiceMetrics) return;
    autoAnalyzeFiredRef.current = true;
    handleCAIPAnalysisClick();
  }, [initialAutoAnalyze, selectedPractice, workforceLoading, practiceMetrics, handleCAIPAnalysisClick]);

  // Run CAIP Analysis. `emailTo`, when given, receives the analysis automatically
  // once it has been generated and saved.
  const runCAIPAnalysis = useCallback(async ({ emailTo = null } = {}) => {
    if (!selectedPractice || !practiceMetrics) return;

    aiRequestAbortRef.current?.abort('A newer CAIP analysis was started');
    const controller = new AbortController();
    const { signal } = controller;
    aiRequestAbortRef.current = controller;
    const requestGeneration = aiRequestGenerationRef.current + 1;
    aiRequestGenerationRef.current = requestGeneration;
    const analysisPractice = selectedEntityForMonth;
    const analysisMonth = selectedMonth;
    const analysisMetrics = practiceMetrics;
    const isCurrentRequest = () => (
      !signal.aborted && aiRequestGenerationRef.current === requestGeneration
    );

    setIsAiLoading(true);
    setAiError(null);
    setPendingAnalysisEmail(emailTo);

    try {
      // CAIP needs only this practice's prior points, never national snapshots.
      const previousMonths = getPreviousMonths(analysisMonth, 3);
      const historyResult = await requestEntityAppointmentSeries(
        analysisPractice,
        previousMonths,
        { signal },
      );
      if (!isCurrentRequest()) return;
      const historicalMetrics = createHistoricalMetricBuckets();
      historyResult.series.forEach((point, pointIndex) => {
        if (point.status !== 'ok' || !point.record) return;
        const month = getSeriesPointLabel(point, previousMonths[pointIndex]);
        const metricPoint = buildSeriesMetricPoint(analysisPractice, point.record, month);
        if (!metricPoint) return;
        appendHistoricalMetrics(
          historicalMetrics,
          metricPoint.metrics,
          point.record.listSize || null,
        );
      });

      // Build system + user prompts (split for OpenAI prompt caching). A PCN is
      // analysed from its pooled figures, with each member practice's own.
      const isPcnAnalysis = Boolean(analysisPractice.isPcnAggregate);
      const { systemPrompt, userPrompt } = buildCAIPPrompts({
        practiceName: analysisPractice.gpName,
        listSize: analysisMetrics.listSize || analysisPractice.listSize,
        metrics: analysisMetrics,
        nationalArrays: nationalMetricArrays,
        historicalMetrics,
        workforceMetrics: analysisWorkforceMetrics,
        nationalUrgency,
        hasTelephonyData: analysisMetrics.hasTelephonyData,
        hasOCData: analysisMetrics.hasOCData,
        hasWorkforceData: Boolean(analysisWorkforceMetrics),
        ...(isPcnAnalysis ? {
          entityType: 'pcn',
          memberSummaries: buildPcnMemberSummaries({
            memberOdsCodes: analysisPractice.memberOdsCodes || [],
            practiceByOds: new Map((appointmentData[analysisMonth]?.practices || []).map(item => [item.odsCode, item])),
            telephonyByOds,
            ocByOds,
            workforceByOds,
            month: analysisMonth,
          }),
        } : {}),
      });

      // Call OpenAI via server-side API route. Practice context is sent so a
      // failure alert to the team names the practice it happened to.
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt,
          userPrompt,
          practice: {
            practiceName: analysisPractice.gpName || '',
            odsCode: analysisPractice.odsCode || '',
            pcn: analysisPractice.pcnName || '',
            icb: analysisPractice.icbName || analysisPractice.subICBName || '',
            month: analysisMonth || '',
          },
        }),
        signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!isCurrentRequest()) return;

      if (!response.ok) {
        // The API route already returns a message that is safe to show.
        const serverError = new Error(data.error || AI_GENERATION_FALLBACK_ERROR);
        serverError.userFacing = true;
        throw serverError;
      }

      const text = data.text;
      if (!text) throw new Error('No response generated from AI');

      // Save to Firebase
      const savedSuccessfully = await saveAnalysis({
        odsCode: analysisPractice.odsCode,
        practiceName: analysisPractice.gpName,
        month: analysisMonth,
        analysis: text,
        cacheKey: ENTIRE_TIMEFRAME_ANALYSIS_KEY,
        scope: 'entire_timeframe',
        pcnName: analysisPractice.pcnName || '',
        icbName: analysisPractice.icbName || analysisPractice.subICBName || '',
      });

      // The server emails the saved copy, so once it is saved the requested
      // email goes out even if the selection changes in the meantime.
      if (emailTo) {
        const emailAnalysis = async () => {
          if (!savedSuccessfully) {
            throw new Error('It could not be saved for emailing. Please try again shortly.');
          }
          const evidence = await buildAnalysisEmailEvidence(analysisMetrics, nationalMetricArrays, analysisWorkforceMetrics);
          await emailCaipAnalysis({
            to: emailTo,
            odsCode: analysisPractice.odsCode,
            cacheKey: ENTIRE_TIMEFRAME_ANALYSIS_KEY,
            evidence,
            evidenceMonth: analysisMonth,
          });
        };
        emailAnalysis().then(() => {
          trackEvent('caip_analysis_emailed', { ods_code: analysisPractice.odsCode, trigger: 'auto' });
          setToast({ type: 'success', message: `CAIP Analysis generated and emailed to ${emailTo}` });
        }, (emailError) => {
          setToast({ type: 'error', message: `CAIP Analysis generated, but the email was not sent. ${emailError.message}` });
        });
      }
      if (!isCurrentRequest()) return;

      // Update state
      setAiReport(text);
      setHasExistingAnalysis(true);
      setIsAnalysisStale(false);
      setSavedAnalysis({
        odsCode: analysisPractice.odsCode,
        practiceName: analysisPractice.gpName,
        month: analysisMonth,
        cacheKey: ENTIRE_TIMEFRAME_ANALYSIS_KEY,
        scope: 'entire_timeframe',
        analysis: text,
        generatedAt: new Date(),
        promptVersion: PROMPT_VERSION,
      });
      setSelectedTab('analysis');
      setIsAiLoading(false);
      setPendingAnalysisEmail(null);

      // Log if save failed (analysis still shown but may not persist)
      if (!savedSuccessfully) {
        console.warn('Analysis displayed but failed to save to Firebase');
      }

      // Track analytics
      trackNationalAIAnalysis(analysisPractice.odsCode);
      // With an email requested, its outcome toast confirms both steps.
      if (!emailTo) setToast({ type: 'success', message: 'CAIP Analysis generated successfully' });

    } catch (error) {
      if (error?.name === 'AbortError' || !isCurrentRequest()) return;
      console.error('CAIP Analysis error:', error);

      // The API route returns a user-safe message and emails the team the real
      // detail. Anything else (network drop, parse error) gets the same generic
      // wording rather than leaking a raw browser error.
      setAiError(error.userFacing ? error.message : AI_GENERATION_FALLBACK_ERROR);
      setIsAiLoading(false);
      setPendingAnalysisEmail(null);
    } finally {
      if (aiRequestAbortRef.current === controller) {
        aiRequestAbortRef.current = null;
      }
    }
  }, [
    selectedPractice,
    selectedEntityForMonth,
    practiceMetrics,
    nationalMetricArrays,
    nationalUrgency,
    analysisWorkforceMetrics,
    selectedMonth,
    appointmentData,
    telephonyByOds,
    ocByOds,
    workforceByOds,
    requestEntityAppointmentSeries,
    buildSeriesMetricPoint,
  ]);

  // Email the saved analysis on screen. Its figures are included only when the
  // selected month is the one it describes, matching the report's own rule.
  const handleEmailAnalysis = useCallback(async (to) => {
    if (!selectedPractice || !savedAnalysis) {
      throw new Error('Open a practice’s analysis before emailing it.');
    }
    const evidenceMonth = savedAnalysis.month && savedAnalysis.month === selectedMonth ? selectedMonth : null;
    const evidence = evidenceMonth
      ? await buildAnalysisEmailEvidence(practiceMetrics, nationalMetricArrays, analysisWorkforceMetrics)
      : [];
    await emailCaipAnalysis({
      to,
      odsCode: savedAnalysis.odsCode || selectedPractice.odsCode,
      cacheKey: savedAnalysis.cacheKey || ENTIRE_TIMEFRAME_ANALYSIS_KEY,
      evidence,
      evidenceMonth,
    });
    trackEvent('caip_analysis_emailed', { ods_code: selectedPractice.odsCode, trigger: 'manual' });
  }, [selectedPractice, savedAnalysis, selectedMonth, practiceMetrics, nationalMetricArrays, analysisWorkforceMetrics]);

  // ========================================
  // APPOINTMENT SUB-TABS
  // ========================================
  const [appointmentSubTab, setAppointmentSubTab] = useState('overview');

  // A figure in the CAIP Analysis opens the tab (and appointments sub-tab)
  // that charts it, so the analysis always leads back to the data.
  const subTabBarRef = useRef(null);
  const openMetric = useCallback((metricKey) => {
    const source = METRIC_SOURCES[metricKey];
    if (!source) return;
    setShowPreviousAnalysis(false);
    setShowFullData(true);
    setSelectedTab(source.tab);
    if (source.subTab) setAppointmentSubTab(source.subTab);
    requestAnimationFrame(() => subTabBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);
  const handleOpenMetric = useCallback((metricKey) => {
    openMetric(metricKey);
    trackEvent('caip_analysis_figure_opened', { metric: metricKey, tab: METRIC_SOURCES[metricKey]?.tab });
  }, [openMetric]);

  // Note: the 'leaderboards' sub-tab is intentionally hidden. Its render block is
  // kept below so it can be restored by adding the entry back to this list.
  const APPOINTMENT_SUB_TABS = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'gp-metrics', label: 'GP Metrics', icon: UserCheck },
    { id: 'clinically-urgent', label: 'Clinically Urgent', icon: HeartPulse },
    { id: 'other-staff', label: 'Other Staff', icon: Users },
    { id: 'breakdown', label: 'Breakdown', icon: BarChart3 },
    { id: 'trends', label: 'Trends', icon: TrendingUp },
    { id: 'dna', label: 'DNA Rates', icon: AlertTriangle },
    { id: 'booking', label: 'Booking Waits', icon: Clock },
  ];

  // ========================================
  // MULTI-MONTH DATA FOR TRENDS
  // ========================================
  const [historicalData, setHistoricalData] = useState([]);
  const [historicalLoading, setHistoricalLoading] = useState(false);
  const [historicalGaps, setHistoricalGaps] = useState([]);
  const [historicalRetry, setHistoricalRetry] = useState(0);
  const [historicalProgress, setHistoricalProgress] = useState({ completed: 0, total: 0 });
  const historicalRequestGenerationRef = useRef(0);

  // Load historical data for selected time range
  useEffect(() => {
    const requestGeneration = historicalRequestGenerationRef.current + 1;
    historicalRequestGenerationRef.current = requestGeneration;
    const controller = new AbortController();
    const { signal } = controller;

    const isCurrentRequest = () => (
      !signal.aborted && historicalRequestGenerationRef.current === requestGeneration
    );

    if (!selectedPractice) {
      setHistoricalData([]);
      setHistoricalGaps([]);
      setHistoricalProgress({ completed: 0, total: 0 });
      setHistoricalLoading(false);
      return () => controller.abort();
    }

    // A URL deep-link can select a practice while the initial national datasets
    // are still loading. Wait until that stage is complete so historical files do
    // not compete with the already-large supplemental datasets on mobile devices.
    setHistoricalData([]);
    setHistoricalGaps([]);
    setHistoricalProgress({ completed: 0, total: timeRangeMonths.length });
    setHistoricalLoading(true);
    if (isLoading) {
      return () => controller.abort();
    }

    const loadHistoricalData = async () => {
      try {
        const dataPoints = [];
        const gaps = [];
        const result = await requestEntityAppointmentSeries(
          selectedPractice,
          timeRangeMonths,
          {
            signal,
            onProgress: (completed, total) => {
              if (isCurrentRequest()) setHistoricalProgress({ completed, total });
            },
          },
        );

        result.series.forEach((point, pointIndex) => {
          const month = getSeriesPointLabel(point, timeRangeMonths[pointIndex]);
          if (point.status !== 'ok' || !point.record) {
            gaps.push({ month, error: point.error });
            return;
          }
          const metricPoint = buildSeriesMetricPoint(selectedPractice, point.record, month);
          if (!metricPoint) {
            gaps.push({ month, error: { message: 'Appointment trend point could not be calculated' } });
            return;
          }
          metricPoint.gaps.forEach(gap => {
            gaps.push({ month, error: gap.error, dataset: gap.dataset });
          });
          dataPoints.push({
            month, ...metricPoint.metrics,
            hasStaffBreakdown: Boolean(point.record.staffBreakdown),
            memberCount: point.record.memberOdsCodes?.length,
            telephony: metricPoint.telephony,
            oc: metricPoint.oc,
            ocClinicalSubmissions: metricPoint.oc?.clinicalSubmissions,
            ocAdminSubmissions: metricPoint.oc?.adminSubmissions,
          });
        });

        if (isCurrentRequest()) {
          setHistoricalData(dataPoints);
          setHistoricalGaps(gaps);
        }
      } catch (error) {
        if (isCurrentRequest()) {
          console.error('Error loading compact historical appointment data:', error);
          setHistoricalGaps([{
            month: '',
            error: { message: error.message || 'Historical appointment data could not be loaded' },
          }]);
        }
      } finally {
        if (isCurrentRequest()) {
          setHistoricalLoading(false);
        }
      }
    };

    loadHistoricalData();
    return () => controller.abort();
  }, [
    selectedPractice,
    timeRangeMonths,
    isLoading,
    requestEntityAppointmentSeries,
    buildSeriesMetricPoint,
    historicalRetry,
  ]);

  // Keep the requested month axis intact even when one compact artifact is
  // missing or the entity did not exist that month. Metric calculations continue
  // to use historicalData (successful points only), while charts receive nulls so
  // Chart.js renders a visible discontinuity instead of joining adjacent months.
  const historicalTimelineData = useMemo(() => {
    if (!selectedPractice || timeRangeMonths.length === 0) return historicalData;
    const successfulByMonth = new Map(historicalData.map(point => [point.month, point]));
    return timeRangeMonths.map(month => successfulByMonth.get(month) || {
      month,
      isGap: true,
    });
  }, [historicalData, selectedPractice, timeRangeMonths]);

  // Trends and forecasts of a PCN's missed calls say when practices are missing.
  const telephonyCoverage = coverageOf(historicalData.at(-1)?.telephony, historicalData.at(-1)?.memberCount);
  const telephonyCoverageNote = telephonyCoverage?.partial ? ` (${coverageLabel(telephonyCoverage)})` : '';

  const gpBandSeries = historicalData.length > 0
    ? historicalTimelineData
    : (practiceMetrics ? [{ month: selectedMonth, ...practiceMetrics }] : []);

  const switchView = (next) => {
    if (next === newView) return;
    setPrefersNewView(next);
    rememberView(next);
    trackEvent('national_view_chosen', { view: next ? 'new' : 'old' });
    // The two header layouts remount. Retain keyboard focus on the chosen view.
    requestAnimationFrame(() => viewSwitchRef.current?.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }));
    setShowNotes(false);
    setShowFullData(false);
    if (next) setSelectedTab('overview');
    else if (section === 'overview') setAppointmentSubTab('overview');
  };

  const clearSelection = () => {
    setSelectedPractice(null);
    setSearchQuery('');
    setSelectedTab('overview');
    setAppointmentSubTab('overview');
    setShowFullData(false);
    setShowNotes(false);
  };

  const openSection = (tab) => {
    setShowFullData(false);
    setSelectedTab(tab);
    trackTabView('national', tab);
    if (tab === 'compare' && selectedPractice && !comparePractices.some(p => p.odsCode === selectedPractice.odsCode)) {
      setComparePractices(prev => [selectedPractice, ...prev]);
    }
  };

  const analysisDigest = hasExistingAnalysis && analysisInsights?.digest && (
    <AnalysisAtAGlance
      digest={analysisInsights.digest}
      month={savedAnalysis?.month}
      selectedMonth={selectedMonth}
      entityLabel={analysisEntityLabel}
      changes={(analysisInsights.changes?.rows || []).filter(row => row.percentileChange !== 0).slice(0, 4)}
      previousMonth={analysisInsights.changes?.month || null}
      onOpen={() => {
        setSelectedTab('analysis');
        if (newView) subTabBarRef.current?.scrollIntoView({ block: 'start' });
        trackEvent('caip_analysis_opened', { ods_code: selectedPractice.odsCode, source: 'overview' });
      }}
    />
  );

  const sourceLinks = (
    <div className={newView ? 'dc-sources' : 'dc-classic-sources'}>
      <a
        href="https://digital.nhs.uk/data-and-information/publications/statistical/appointments-in-general-practice"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-blue-100 hover:text-white transition-colors"
      >
        <Calendar size={12} />
        Appointments Data
        <ExternalLink size={10} />
      </a>
      <a
        href="https://digital.nhs.uk/data-and-information/publications/statistical/cloud-based-telephony-data-in-general-practice"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-blue-100 hover:text-white transition-colors"
      >
        <Phone size={12} />
        Telephony Data
        <ExternalLink size={10} />
      </a>
      <a
        href="https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-blue-100 hover:text-white transition-colors"
      >
        <Monitor size={12} />
        <span>Online Consultations<span className="hidden sm:inline"> Data</span></span>
        <ExternalLink size={10} />
      </a>
      <a
        href="https://digital.nhs.uk/data-and-information/publications/statistical/patients-registered-at-a-gp-practice"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-blue-100 hover:text-white transition-colors"
      >
        <Users size={12} />
        Patient List Sizes
        <ExternalLink size={10} />
      </a>
      <a
        href="https://digital.nhs.uk/data-and-information/publications/statistical/general-and-personal-medical-services"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-blue-100 hover:text-white transition-colors"
      >
        <UserCheck size={12} />
        Workforce Data
        <ExternalLink size={10} />
      </a>
    </div>
  );

  // ========================================
  // RENDER
  // ========================================

  return (
    <div className={newView ? 'dc-view' : 'space-y-6'}>
      {/* Loading screen - child components mount below (hidden) so background loads continue */}
      {isLoading && (
        <NationalLoader
          stages={{
            appointments: appointmentsLoading,
            telephony: telephonyLoading,
            oc: ocLoading,
            workforce: workforceLoading,
          }}
          currentStage={
            appointmentsLoading ? 'appointments' :
            telephonyLoading ? 'telephony' :
            ocLoading ? 'oc' :
            workforceLoading ? 'workforce' : null
          }
          appointmentsProgress={loadingProgress}
          onCancel={onExit}
        />
      )}

      {/* ========================================
          NOTE: Telephony and OC components are always-mounted below (with CSS hiding)
          They handle their own data loading - no separate preload instances needed
          ======================================== */}

      {/* Skip rendering main content while loading */}
      {isLoading ? null : (
        <>
      {/* Main Content - Only shown after loading completes */}
      {/* Header with Practice Search - z-20 ensures dropdown overlays content below */}
      <header className={newView ? 'tool-masthead dc-header' : 'tool-masthead dc-classic'}>
        <div className={newView ? 'contents' : 'flex flex-col lg:flex-row lg:items-center gap-4'}>
          {newView ? (
            <div className="dc-heading">
              <h1 className="dc-tool-name"><Activity size={18} aria-hidden="true" />National demand &amp; capacity</h1>
              <GuideLink guide="demandCapacity" />
            </div>
          ) : (
            <div className="dc-title flex-1">
              <div className="dc-heading">
                <h1>National Demand <span>&amp;</span> Capacity</h1>
                <GuideLink guide="demandCapacity" />
              </div>
              <p>Explore appointments, telephony, online consultations and workforce across England.</p>
            </div>
          )}

          {/* Timeframe + Share */}
          <div className={newView ? 'dc-calendar' : 'dc-period'}>
            <div className="flex items-center gap-2">
              <Calendar size={18} className="text-blue-200" />
              <select
                value={timeRangePreset}
                onChange={(e) => setTimeRangePreset(e.target.value)}
                aria-label="Date range"
                className="px-3 py-2 rounded-lg bg-white/20 text-white border border-white/30 text-sm focus:outline-none focus:ring-2 focus:ring-white/50"
              >
                <option value="last3" className="text-slate-800">Last 3 months</option>
                <option value="last6" className="text-slate-800">Last 6 months</option>
                <option value="last12" className="text-slate-800">Last 12 months</option>
                <option value="all" className="text-slate-800">Entire timeframe</option>
                <option value="custom" className="text-slate-800">Custom range</option>
              </select>
            </div>
            {timeRangePreset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-blue-100">
                <select
                  aria-label="Start month"
                  value={customStartMonth}
                  onChange={(e) => setCustomStartMonth(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-white/20 text-white border border-white/30 text-sm focus:outline-none focus:ring-2 focus:ring-white/50"
                >
                  {months.map(month => (
                    <option key={month} value={month} className="text-slate-800">
                      {month}
                    </option>
                  ))}
                </select>
                <span>to</span>
                <select
                  aria-label="End month"
                  value={customEndMonth}
                  onChange={(e) => setCustomEndMonth(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-white/20 text-white border border-white/30 text-sm focus:outline-none focus:ring-2 focus:ring-white/50"
                >
                  {months.map(month => (
                    <option key={month} value={month} className="text-slate-800">
                      {month}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              onClick={copyPracticeLink}
              disabled={!selectedPractice || isPcnSelected}
              title={isPcnSelected ? 'Shareable links are available for individual practices' : 'Copy practice link'}
              aria-label="Share practice"
              className={newView ? 'dc-icon-button' : `inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                selectedPractice && !isPcnSelected
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-white/10 text-white/50 cursor-not-allowed'
              }`}
            >
              <Share2 size={16} />
              {!newView && 'Share'}
            </button>
          </div>
        </div>

        {/* What the date range actually changes. Snapshot tiles always describe a
            single month — the latest one inside the range — so without this line
            the presets look like they do nothing: every preset ends on the newest
            published month. */}
        {!newView && timeRangeMonths.length > 0 && (
          <p className="mt-3 text-xs sm:text-sm text-blue-100" data-testid="timeframe-summary">
            Headline figures are for{' '}
            <span className="font-semibold text-white">{selectedMonth}</span>
            {timeRangeMonths.length > 1 ? (
              <>
                {' '}— the latest month in this range. Trends and forecasts cover{' '}
                <span className="font-semibold text-white">
                  {timeRangeMonths[0]} – {timeRangeMonths[timeRangeMonths.length - 1]}
                </span>{' '}
                ({timeRangeMonths.length} months).
              </>
            ) : (
              <>. Choose a wider range to see trends.</>
            )}
          </p>
        )}

        {/* Practice Search + view toggle */}
        <div className={newView ? 'dc-tools relative' : 'mt-4 relative'}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => {
                  if (searchQuery.length >= 2 && searchResults.length > 0) {
                    setShowSearchDropdown(true);
                  } else if (sharedBookmarks.length > 0) {
                    setShowSearchDropdown(true);
                  }
                }}
                aria-label="Search practices and PCNs"
                onKeyDown={event => { if (event.key === 'Escape') setShowSearchDropdown(false); }}
                placeholder={newView ? 'Find a practice or PCN' : 'Practice, PCN or ODS code'}
                className="dc-search"
              />
              {searchQuery && (
                <button
                  onClick={() => { setSearchQuery(''); setSearchResults([]); }}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                >
                  <X size={18} />
                </button>
              )}
            </div>
            {selectedPractice && (
              <div ref={viewSwitchRef} className="dc-switch" role="group" aria-label="Dashboard view">
                <button type="button" aria-pressed={!newView} onClick={() => switchView(false)}>
                  <PanelsTopLeft size={15} aria-hidden="true" />Old view
                </button>
                <button type="button" aria-pressed={newView} onClick={() => switchView(true)}>
                  <LayoutDashboard size={15} aria-hidden="true" />New view
                </button>
              </div>
            )}
          </div>

          {/* Search Results & Bookmarks Dropdown */}
          {showSearchDropdown && (searchResults.length > 0 || pcnSearchResults.length > 0 || (sharedBookmarks.length > 0 && searchQuery.length < 2)) && (
            <div
              ref={dropdownRef}
              className="absolute z-50 w-full mt-2 bg-white text-slate-800 rounded-xl shadow-xl max-h-80 overflow-y-auto border border-slate-200"
            >
              {/* Bookmarked practices - show when not actively searching */}
              {searchQuery.length < 2 && sharedBookmarks.length > 0 && (
                <>
                  <div className="px-4 py-2 bg-amber-50 border-b border-amber-100">
                    <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
                      <Star size={12} fill="currentColor" />
                      Bookmarked Practices
                    </p>
                  </div>
                  {sharedBookmarks.map((bookmark) => {
                    const fullPractice = appointmentData[selectedMonth]?.practices?.find(
                      p => p.odsCode === bookmark.odsCode
                    );
                    return (
                      <button
                        key={bookmark.odsCode}
                        onClick={() => {
                          if (fullPractice) {
                            handleSelectPractice(fullPractice);
                          }
                        }}
                        disabled={!fullPractice}
                        className={`w-full px-4 py-3 text-left border-b border-slate-100 last:border-0 ${
                          fullPractice ? 'hover:bg-amber-50 transition-colors' : 'opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium text-slate-900">{bookmark.gpName || bookmark.name}</p>
                            <p className="text-sm text-slate-500">
                              {bookmark.odsCode} • {bookmark.pcnName || 'Unknown PCN'}
                            </p>
                          </div>
                          <Star size={14} className="text-amber-400" fill="currentColor" />
                        </div>
                      </button>
                    );
                  })}
                </>
              )}
              {/* PCN results (aggregated networks) */}
              {pcnSearchResults.length > 0 && (
                <>
                  <div className="px-4 py-2 bg-violet-50 border-b border-violet-100">
                    <p className="text-xs font-semibold text-violet-700 flex items-center gap-1.5">
                      <Users size={12} />
                      PCNs (aggregated view)
                    </p>
                  </div>
                  {pcnSearchResults.map((pcn) => (
                    <button
                      key={`pcn-${pcn.pcnCode}`}
                      onClick={() => handleSelectPcn(pcn)}
                      className="w-full px-4 py-3 text-left hover:bg-violet-50 transition-colors border-b border-slate-100 last:border-0"
                    >
                      <div className="flex items-center justify-between">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 flex items-center gap-2">
                            <span className="truncate">{pcn.pcnName || pcn.pcnCode}</span>
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-700">PCN</span>
                          </p>
                          <p className="text-sm text-slate-500 truncate">
                            {pcn.practiceCount} practices • {pcn.subICBName || 'Unknown ICB'}
                          </p>
                        </div>
                        <span className="text-xs text-slate-400 shrink-0">
                          {pcn.listSize?.toLocaleString()} patients
                        </span>
                      </div>
                    </button>
                  ))}
                </>
              )}
              {/* Search results */}
              {searchResults.length > 0 && (
                <div className="px-4 py-2 bg-blue-50 border-b border-blue-100">
                  <p className="text-xs font-semibold text-blue-700 flex items-center gap-1.5">
                    <Activity size={12} />
                    Practices
                  </p>
                </div>
              )}
              {searchResults.map((practice) => (
                <button
                  key={practice.odsCode}
                  onClick={() => handleSelectPractice(practice)}
                  className="w-full px-4 py-3 text-left hover:bg-blue-50 transition-colors border-b border-slate-100 last:border-0"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-slate-900">{practice.gpName}</p>
                      <p className="text-sm text-slate-500">
                        {practice.odsCode} • {practice.pcnName || 'Unknown PCN'}
                      </p>
                    </div>
                    <span className="text-xs text-slate-400">
                      {practice.listSize?.toLocaleString()} patients
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Selected Practice / PCN Info */}
        {selectedPractice && (
          <div className={newView ? 'contents' : 'dc-classic-identity'}>
            {newView ? (
              <div className="dc-identity">
                <h2>{selectedEntityForMonth.gpName}</h2>
                <div>
                  <span>{isPcnSelected ? selectedPractice.pcnCode : selectedPractice.odsCode}</span>
                  {practiceMetrics?.listSize > 0 && <span><Users size={14} />{practiceMetrics.listSize.toLocaleString('en-GB')} patients</span>}
                  <span>{isPcnSelected ? `${selectedEntityForMonth.memberCount} practices` : /^U\d/.test(selectedEntityForMonth.pcnCode) ? (
                    <button type="button" title="See the whole PCN" onClick={() => handleSelectPcn(selectedEntityForMonth)}>
                      {selectedEntityForMonth.pcnName}
                    </button>
                  ) : selectedEntityForMonth.pcnName}</span>
                  <span>{selectedEntityForMonth.subICBName}</span>
                </div>
              </div>
            ) : <div className="min-w-0">
              <p className="font-bold flex items-center gap-2">
                {isPcnSelected && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-400/30 text-violet-50 border border-violet-200/40">PCN</span>
                )}
                <span className="truncate">{selectedEntityForMonth.gpName}</span>
              </p>
              <p className="text-sm text-blue-200 truncate">
                {isPcnSelected ? (
                  <>{selectedEntityForMonth.memberCount} practices • {(selectedEntityForMonth.listSize || 0).toLocaleString()} patients • {selectedEntityForMonth.subICBName || 'Unknown ICB'}</>
                ) : (
                  <>{selectedEntityForMonth.odsCode} • {selectedEntityForMonth.pcnName || 'Unknown PCN'} • {selectedEntityForMonth.subICBName || 'Unknown ICB'}</>
                )}
              </p>
            </div>}
            <div className={newView ? 'dc-actions' : 'flex items-center gap-2 shrink-0'}>
              {!isPcnSelected && (
                <button
                  onClick={toggleBookmark}
                  className={newView ? 'dc-icon-button' : 'p-2 rounded-full hover:bg-white/20 transition-colors'}
                  title={isBookmarked ? 'Remove bookmark' : 'Add bookmark'}
                >
                  {isBookmarked ? <Star size={20} fill="currentColor" /> : newView ? <Star size={20} /> : <StarOff size={20} />}
                </button>
              )}
              {scheduleOdsCode && (
                <button
                  type="button"
                  onClick={() => {
                    setShowScheduleModal(true);
                    trackEvent('caip_schedule_opened', { ods_code: scheduleOdsCode, source: 'header' });
                  }}
                  title={`Get this ${analysisEntityLabel}’s CAIP Analysis by email every month`}
                  className={newView ? 'dc-icon-button' : 'inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-lg border border-white/30 bg-white/15 text-white hover:bg-white/25 transition-colors'}
                >
                  <Mail size={16} aria-hidden="true" />
                  <span className={newView ? 'sr-only' : ''}>{scheduleStatus?.scheduled ? 'Join monthly emails' : 'Subscribe'}</span>
                </button>
              )}
              <button
                onClick={clearSelection}
                aria-label="Clear selection"
                title="Clear selection"
                className={newView ? 'dc-icon-button' : 'p-2 rounded-full hover:bg-white/20 transition-colors'}
              >
                <X size={20} />
              </button>
              {newView && (
                <button type="button" className="dc-ai" disabled={isCAIPAnalysisDisabled} aria-busy={isAiLoading}
                  aria-pressed={section === 'analysis'} onClick={handleCAIPAnalysisClick}>
                  {isAiLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  {isAiLoading ? 'Generating…' : hasExistingAnalysis ? 'View CAIP Analysis' : 'CAIP AI Analysis'}
                </button>
              )}
            </div>
          </div>
        )}

        {!newView && sourceLinks}
      </header>

      {appointmentSnapshotError && (
        <Card className="bg-red-50 border-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={18} />
            <div className="flex-1">
              <p className="font-semibold text-red-800">Selected-month appointment data unavailable</p>
              <p className="text-sm text-red-700 mt-1">{appointmentSnapshotError}</p>
              <button
                type="button"
                onClick={() => setAppointmentSnapshotRetry(value => value + 1)}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Retry
              </button>
            </div>
          </div>
        </Card>
      )}

      {!telephonyLoading && selectedTelephonyGap && (
        <Card className="bg-red-50 border-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={18} />
            <div className="flex-1">
              <p className="font-semibold text-red-800">Selected-month telephony data unavailable</p>
              <p className="text-sm text-red-700 mt-1">
                {selectedTelephonyGap.error?.message || `Telephony data for ${selectedMonth} could not be loaded.`}
              </p>
              <button
                type="button"
                onClick={() => setSupplementalRetry(value => value + 1)}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Retry
              </button>
            </div>
          </div>
        </Card>
      )}

      {!ocLoading && selectedOcGap && (
        <Card className="bg-red-50 border-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={18} />
            <div className="flex-1">
              <p className="font-semibold text-red-800">Selected-month online consultation data unavailable</p>
              <p className="text-sm text-red-700 mt-1">
                {selectedOcGap.error?.message || `Online consultation data for ${selectedMonth} could not be loaded.`}
              </p>
              <button
                type="button"
                onClick={() => setSupplementalRetry(value => value + 1)}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Retry
              </button>
            </div>
          </div>
        </Card>
      )}

      {!workforceLoading && workforceLoadGap && (
        <Card className="bg-red-50 border-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={18} />
            <div className="flex-1">
              <p className="font-semibold text-red-800">Workforce data unavailable</p>
              <p className="text-sm text-red-700 mt-1">
                {workforceLoadGap.error?.message || 'The workforce snapshot could not be loaded.'}
              </p>
              <button
                type="button"
                onClick={() => setWorkforceRetry(value => value + 1)}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Retry
              </button>
            </div>
          </div>
        </Card>
      )}

      {selectedPractice
        && !workforceLoadGap
        && workforceDataMetadata?.fallback
        && workforceDataMetadata.requestedMonth === selectedMonth && (
        <Card className="bg-amber-50 border-amber-200">
          <div className="flex items-start gap-3">
            <Info className="text-amber-600 shrink-0 mt-0.5" size={18} />
            <div>
              <p className="font-semibold text-amber-800">No matching workforce month</p>
              <p className="text-sm text-amber-700 mt-1">
                Workforce is available for {workforceDataMetadata.effectiveMonth}, not {selectedMonth}.{' '}
                {isPcnSelected ? 'PCN workforce figures are left out until you choose a month that has them.'
                  : newView ? 'Open Workforce and select Full data and tools to see the available month.' : 'The Workforce tab labels that fallback. Overview, Compare and AI metrics omit it.'}
              </p>
            </div>
          </div>
        </Card>
      )}

      {selectedPractice && !historicalLoading && historicalGaps.length > 0 && (
        <Card className="bg-amber-50 border-amber-200">
          <div className="flex items-start gap-3">
            <Info className="text-amber-600 shrink-0 mt-0.5" size={18} />
            <div className="flex-1">
              <p className="font-semibold text-amber-800">
                {historicalGaps.length} historical point{historicalGaps.length === 1 ? '' : 's'} unavailable
              </p>
              <p className="text-sm text-amber-700 mt-1">
                Trend and forecast charts leave explicit gaps for{' '}
                {[...new Set(historicalGaps.map(gap => gap.month).filter(Boolean))].slice(0, 6).join(', ')
                  || 'one or more requested months'}
                {historicalGaps.length > 6 ? ', and others' : ''}. Current-month rankings are unaffected.
              </p>
              <button
                type="button"
                onClick={() => {
                  setHistoricalRetry(value => value + 1);
                  setSupplementalRetry(value => value + 1);
                }}
                className="mt-3 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Retry missing points
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* CAIP AI Analysis Banner - prominent call-to-action above the tab menu */}
      {selectedPractice && !newView && (
        <div className="relative">
          <button
            onClick={handleCAIPAnalysisClick}
            disabled={isCAIPAnalysisDisabled}
            aria-busy={isAiLoading}
            className="dc-analysis-button group relative w-full overflow-hidden rounded-2xl px-5 py-4 text-left transition-colors"
            data-ready={hasExistingAnalysis}
            title={isAiLoading ? 'Analysis in progress — please wait' : caipAnalysisDisabledReason}
          >
            <div className="relative flex items-center gap-4">
              <div className={`flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center ${isCAIPAnalysisDisabled && !isAiLoading ? 'bg-slate-200' : 'bg-white/20'}`}>
                {isAiLoading || (workforceLoading && selectedPractice) ? (
                  <Loader2 size={24} className={`animate-spin ${isCAIPAnalysisDisabled && !isAiLoading ? 'text-slate-400' : 'text-white'}`} />
                ) : (
                  <Sparkles size={24} className={isCAIPAnalysisDisabled ? 'text-slate-400' : 'text-teal-200'} />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className={`font-bold text-base sm:text-lg ${isCAIPAnalysisDisabled && !isAiLoading ? 'text-slate-500' : 'text-white'}`}>
                  {isAiLoading
                    ? 'Generating CAIP AI Analysis…'
                    : workforceLoading
                      ? 'Loading practice data…'
                      : hasExistingAnalysis
                        ? 'View CAIP AI Analysis'
                        : 'Generate CAIP AI Analysis'}
                </div>
                <div className={`text-xs sm:text-sm ${isCAIPAnalysisDisabled && !isAiLoading ? 'text-slate-400' : 'text-white/85'}`}>
                  {isAiLoading
                    ? pendingAnalysisEmail
                      ? `This usually takes up to a minute. It will be emailed to ${pendingAnalysisEmail} as soon as it’s ready — please keep this page open until then.`
                      : 'This usually takes up to a minute. Please stay on this page — the button is locked until it finishes.'
                    : hasExistingAnalysis
                      ? (analysisInsights?.digest?.overall
                        ? <span className="line-clamp-2">“{analysisInsights.digest.overall}”</span>
                        : `View the AI-written summary of this ${analysisEntityLabel}’s demand & capacity across all data sources.`)
                      : isPcnSelected
                        ? 'Get an AI-written summary of this PCN’s pooled demand & capacity, benchmarked against every PCN in England, with each member practice’s figures.'
                        : 'Get an AI-written summary of this practice’s demand & capacity across appointments, telephony, online consultations and workforce.'}
                </div>
              </div>

              {isAiLoading ? (
                <span className="relative flex-shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-sm font-semibold text-white/90">
                  <Loader2 size={16} className="animate-spin" />
                  Working…
                </span>
              ) : !isCAIPAnalysisDisabled && (
                <span className="dc-analysis-action relative flex-shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold">
                  {hasExistingAnalysis ? 'View' : 'Generate'}
                  <ChevronRight size={16} />
                </span>
              )}
            </div>

            {/* Indeterminate progress stripe so the wait reads as active work */}
            {isAiLoading && (
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20 overflow-hidden">
                <div className="h-full w-1/3 bg-white/70 animate-caip-progress" />
              </div>
            )}
          </button>

          {/* Sits outside the button above: a button cannot legally nest in a button */}
          <div className="absolute top-1.5 right-2 z-10" ref={analysisInfoRef}>
            <button
              type="button"
              onClick={() => setShowAnalysisInfo(value => !value)}
              aria-expanded={showAnalysisInfo}
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors
                ${isCAIPAnalysisDisabled && !isAiLoading
                  ? 'text-slate-400 hover:bg-slate-200'
                  : 'text-white/80 hover:text-white hover:bg-white/20'}`}
            >
              <Info size={12} />
              <span className="hidden sm:inline">More info about the analysis</span>
            </button>

            {showAnalysisInfo && (
              <div
                role="tooltip"
                className="absolute right-0 top-full mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xl"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-800">{CAIP_ANALYSIS_INFO_HEADING}</p>
                  <button
                    type="button"
                    onClick={() => setShowAnalysisInfo(false)}
                    className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Close"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-600">
                  {CAIP_ANALYSIS_INFO_PARAGRAPHS.map(paragraph => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Monthly scheduled analysis: tucked under the banner so the analysis and
              its monthly delivery read as one feature. */}
          {scheduleOdsCode && (
            <div className="-mt-3 flex flex-col gap-3 rounded-b-xl border border-t-0 border-slate-200 bg-white px-4 pb-3 pt-5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="shrink-0 rounded-lg bg-teal-50 p-2 text-teal-700">
                  <CalendarClock size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {scheduleStatus?.scheduled
                      ? `Monthly CAIP Analysis is set up for this ${analysisEntityLabel}`
                      : 'Get this analysis emailed to you every month'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {['preparing', 'sending'].includes(scheduledRunStatus) && !hasExistingAnalysis
                      ? `The ${scheduleStatus.currentRun.month} analysis is being prepared for this ${analysisEntityLabel} and will appear here automatically, usually within a few hours. You can still generate it now.`
                      : scheduleStatus?.scheduled
                        ? 'Colleagues receive a fresh analysis by email whenever NHS England publishes new data. Add your NHS email to join them; it’s still generated only once.'
                        : 'A fresh analysis, with what changed since last month and any CAIP.app news, lands in your NHS inbox whenever NHS England publishes new data. Free, and you can stop any time.'}
                  </p>
                  {!hasExistingAnalysis && previousAnalysis && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowPreviousAnalysis(true);
                        trackEvent('caip_previous_analysis_opened', { ods_code: scheduleOdsCode, source: 'strip' });
                      }}
                      className="mt-1 text-xs font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900"
                    >
                      Read the {previousAnalysis.month} analysis
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowScheduleModal(true);
                  trackEvent('caip_schedule_opened', { ods_code: scheduleOdsCode, already_scheduled: Boolean(scheduleStatus?.scheduled) });
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#112748] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1a4068]"
              >
                <Mail size={15} aria-hidden="true" />
                {scheduleStatus?.scheduled ? 'Add my email' : 'Email me monthly'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Sub-Tab Navigation */}
      <nav ref={subTabBarRef} aria-label="National data" className={newView ? 'dc-nav' : 'dc-classic-nav'}>
        {SUB_TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = section === tab.id;
          // Disable data tabs until a practice is selected
          const requiresPractice = ['appointments', 'telephony', 'online-consultations', 'workforce', 'trends', 'forecasting', 'compare'].includes(tab.id);
          const isDisabled = tab.disabled || (requiresPractice && !selectedPractice);

          return (
            <button
              key={tab.id}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => openSection(tab.id)}
              disabled={isDisabled}
              className={newView ? 'dc-nav-item' : 'dc-classic-tab'}
              title={tab.disabled ? '' : isDisabled ? 'Select a practice first' : ''}
            >
              <Icon size={16} />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.label.split(' ')[0]}</span>
              {tab.comingSoon && (
                <span className="text-[9px] bg-slate-300/60 text-slate-500 px-1.5 py-0.5 rounded-full leading-none">Soon</span>
              )}
            </button>
          );
        })}
      </nav>

      {newView && (
        <div className="dc-context">
          <div data-testid="timeframe-summary"><Calendar size={15} />{selectedMonth}
            {section !== 'workforce' && timeRangeMonths.length > 1 && <span>Trends from {timeRangeMonths[0]}</span>}
          </div>
          <button type="button" className="dc-notes-button" aria-expanded={showNotes} onClick={() => setShowNotes(value => !value)}>
            <Info size={14} />NHS sources &amp; notes{activeNhsDataNotes.length > 0 && ` (${activeNhsDataNotes.length})`}
            <ChevronDown size={14} />
          </button>
          {NHS_DATA_DATASETS.includes(section) && (
            <button type="button" className="dc-link" onClick={() => setShowFullData(!showFullData)}>
              {showFullData ? <ArrowLeft size={15} /> : <ListTree size={15} />}
              {showFullData ? 'Back to charts' : 'Full data and tools'}
            </button>
          )}
        </div>
      )}

      {/* NHS England notes on the data behind the active tab (practices and PCNs) */}
      {newView && showNotes && sourceLinks}
      {selectedPractice && (!newView || showNotes) && <NhsDataNotes notes={activeNhsDataNotes} />}

      {newView && isAiLoading && (
        <p className="dc-status" role="status">Generating CAIP Analysis. Please keep this page open.{pendingAnalysisEmail && ` It will be emailed to ${pendingAnalysisEmail} when ready.`}</p>
      )}

      {dashboardSection && (
        practiceMetrics ? (
          <Suspense fallback={<p className="dc-status" role="status">Loading dashboard…</p>}>
            <NationalDashboard
              key={`${selectedPractice.odsCode}-${section}`}
              section={section}
              month={selectedMonth}
              metrics={practiceMetrics}
              timeline={historicalTimelineData}
              loading={historicalLoading}
              national={nationalMetricArrays}
              averages={comparisonAverages}
              england={nationalUrgency}
              workforce={analysisWorkforceMetrics}
              workforceFallback={workforceDataMetadata?.fallback}
              members={pcnMemberRows}
              onOpenPractice={odsCode => {
                const practice = appointmentData[selectedMonth]?.practices?.find(item => item.odsCode === odsCode);
                if (practice) handleSelectPractice(practice);
              }}
              workforceRecord={isPcnSelected ? pcnWorkforceRecord : workforceByOds.get(selectedPractice.odsCode)}
              onSection={tab => {
                openSection(tab);
                subTabBarRef.current?.scrollIntoView({ block: 'nearest' });
              }}
              onOpenMetric={openMetric}
            />
          </Suspense>
        ) : !appointmentSnapshotError && (
          <p className="dc-status" role="status">No appointment record for this {analysisEntityLabel} in {selectedMonth}. Choose a different end month or open a source tab for full data.</p>
        )
      )}

      {newView && section === 'overview' && analysisDigest}
      {newView && section === 'overview' && !hasExistingAnalysis && previousAnalysis && (
        <button type="button" className="dc-link" onClick={() => setShowPreviousAnalysis(true)}>
          <CalendarClock size={16} aria-hidden="true" />Read the {previousAnalysis.month} analysis
        </button>
      )}

      {/* No Practice Selected Message - z-0 ensures it stays below search dropdown */}
      {!selectedPractice && (
        <section className="dc-start">
          <button type="button" className="dc-start-search" aria-label="Focus practice search"
            onClick={() => searchInputRef.current?.focus()}>
            <Search size={28} aria-hidden="true" />
          </button>
          <div>
            <h2>Select a practice or PCN to begin</h2>
            <p>Search above by name or ODS code to compare your data with national benchmarks.</p>
            <ul>
              <li><Calendar size={16} /> Appointments</li>
              <li><Phone size={16} /> Telephony</li>
              <li><Monitor size={16} /> Online consultations</li>
              <li><UserCheck size={16} /> Workforce</li>
            </ul>
          </div>
        </section>
      )}

      {/* ========================================
          APPOINTMENTS TAB WITH SUB-TABS
          ======================================== */}
      {activeSubTab === 'appointments' && selectedPractice && practiceMetrics && (
        <div className="space-y-6">
          {/* Appointment Sub-Tab Navigation - Smaller, pill-style secondary tabs */}
          <div className="flex flex-wrap gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
            {APPOINTMENT_SUB_TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = appointmentSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => { setAppointmentSubTab(tab.id); trackTabView('national_appointments', tab.id); }}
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

          {/* OVERVIEW SUB-TAB */}
          {appointmentSubTab === 'overview' && (
            <>
              {analysisDigest}

              {/* Core Metrics Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                <MetricCard
                  title="GP Appt/Day"
                  value={formatMetricValue(practiceMetrics.gpApptPerDayPct, 'percent2')}
                  info="Monthly GP appointment records divided by registered list size and working days"
                  icon={UserCheck}
                  className="border-blue-200 bg-blue-50"
                  color="text-blue-700"
                  trend={networkAverages?.gpApptPerDayPct ? (
                    practiceMetrics.gpApptPerDayPct > networkAverages.gpApptPerDayPct.mean ? 'up' : 'down'
                  ) : null}
                />
                <MetricCard
                  title="GP+Med OC/Day"
                  value={formatMetricValue(practiceMetrics.gpApptOrOCPerDayPct, 'percent2')}
                  info="Monthly GP appointment records plus medical online consultation submissions, divided by registered list size and working days"
                  icon={Activity}
                  className="border-purple-200 bg-purple-50"
                  color="text-purple-700"
                />
                <MetricCard
                  title="Other Staff/Day %"
                  value={formatMetricValue(practiceMetrics.otherApptPerDayPct, 'percent2')}
                  subtext="Non-GP appointments"
                  icon={Users}
                  className="border-green-200 bg-green-50"
                  color="text-green-700"
                />
                <MetricCard
                  title="DNA Rate"
                  value={formatMetricValue(practiceMetrics.dnaPct, 'percent1')}
                  subtext="Did Not Attend"
                  icon={AlertTriangle}
                  className={practiceMetrics.dnaPct > 5 ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}
                  color={practiceMetrics.dnaPct > 5 ? 'text-red-700' : 'text-amber-700'}
                />
                <MetricCard
                  title="Same Day %"
                  value={formatMetricValue(practiceMetrics.sameDayPct, 'percent1')}
                  subtext="Booked same day"
                  icon={Clock}
                  className="border-indigo-200 bg-indigo-50"
                  color="text-indigo-700"
                />
                <MetricCard
                  title="GP Appts/Demand"
                  value={formatMetricValue(practiceMetrics.gpApptsPerCall, 'decimal2')}
                  subtext={practiceMetrics.gpApptsPerCall != null ? 'Per call + Medical OC' : 'Complete phone and OC data required'}
                  info="GP Appointments divided by (Inbound Calls + Medical OC submissions)"
                  icon={Phone}
                  className="border-blue-200 bg-blue-50"
                  color="text-blue-700"
                />
              </div>

              {/* Urgency Key Metrics - NHS England published measures (GPAD Tables 2d/2e) */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <MetricCard
                  title="Urgent Same Day"
                  value={practiceMetrics.hasUrgencyData ? formatMetricValue(practiceMetrics.urgentSameDayPct, 'percent1') : 'N/A'}
                  subtext={practiceMetrics.hasUrgencyData
                    ? `${URGENT_SAME_DAY_TARGET_PCT}% target`
                    : `From ${URGENCY_DATA_FIRST_MONTH}`}
                  info={`Clinically urgent appointments (General Consultation Acute) dealt with on the day of booking. Target is ${URGENT_SAME_DAY_TARGET_PCT}%`}
                  icon={HeartPulse}
                  className={urgentSameDayStanding(practiceMetrics.urgentSameDayPct).ring}
                  color={urgentSameDayStanding(practiceMetrics.urgentSameDayPct).text}
                />
                <MetricCard
                  title="Non-Urgent ≤7 Days"
                  value={practiceMetrics.hasUrgencyData ? formatMetricValue(practiceMetrics.nonUrgentWithin7DaysPct, 'percent1') : 'N/A'}
                  subtext={practiceMetrics.hasUrgencyData ? 'Within 7 days' : 'From June 2026'}
                  info="Non-clinically urgent appointments (General Consultation Routine + Care Home Visit) dealt with within seven days of booking. Published by NHS England from the June 2026 GPAD release"
                  icon={Clock}
                  className="border-green-200 bg-green-50"
                  color="text-green-700"
                />
                <MetricCard
                  title="Non-Urgent ≤14 Days"
                  value={practiceMetrics.hasUrgencyData ? formatMetricValue(practiceMetrics.nonUrgentWithin14DaysPct, 'percent1') : 'N/A'}
                  subtext={practiceMetrics.hasUrgencyData ? 'Within 14 days' : 'From June 2026'}
                  info="Non-clinically urgent appointments (General Consultation Routine + Care Home Visit) dealt with within fourteen days of booking. Published by NHS England from the June 2026 GPAD release"
                  icon={Calendar}
                  className="border-indigo-200 bg-indigo-50"
                  color="text-indigo-700"
                />
                <MetricCard
                  title="Inconsistent Map"
                  value={formatMetricValue(practiceMetrics.inconsistentMappingPct, 'percent1')}
                  subtext="Needs review"
                  info="Percentage of appointments with inconsistent national category mapping — practices should review and reduce this"
                  icon={AlertTriangle}
                  className={practiceMetrics.inconsistentMappingPct > 5 ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'}
                  color={practiceMetrics.inconsistentMappingPct > 5 ? 'text-amber-700' : 'text-slate-600'}
                />
              </div>

              {/* Workforce Cross-over Metrics - Only show when workforce data is available */}
              {workforceMetrics?.hasWorkforceData && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <MetricCard
                    title="GP Appts / GP WTE"
                    value={workforceMetrics.appointmentsPerGpWte
                      ? formatMetricValue(workforceMetrics.appointmentsPerGpWte, 'integer')
                      : 'N/A'}
                    subtext={`${formatMetricValue(workforceMetrics.gpWte, 'decimal1')} GP WTE`}
                    info="GP appointments per GP WTE for the month"
                    icon={UserCheck}
                  />
                  <MetricCard
                    title="Appts / Clinical WTE"
                    value={workforceMetrics.appointmentsPerClinicalWte
                      ? formatMetricValue(workforceMetrics.appointmentsPerClinicalWte, 'integer')
                      : 'N/A'}
                    subtext={`${formatMetricValue(workforceMetrics.clinicalWte, 'decimal1')} Clinical WTE`}
                    info="Total appointments per clinical WTE for the month"
                    icon={Users}
                  />
                  <MetricCard
                    title="GP+OC / GP WTE"
                    value={workforceMetrics.gpApptsAndOcPerGpWte
                      ? formatMetricValue(workforceMetrics.gpApptsAndOcPerGpWte, 'integer')
                      : 'N/A'}
                    subtext="GP Appts + Medical OC"
                    info="GP appointments plus Medical Online Consultations per GP WTE"
                    icon={Activity}
                  />
                  <MetricCard
                    title="GP+OC / Clin WTE"
                    value={workforceMetrics.gpApptsAndOcPerClinicalWte
                      ? formatMetricValue(workforceMetrics.gpApptsAndOcPerClinicalWte, 'integer')
                      : 'N/A'}
                    subtext="GP Appts + Medical OC"
                    info="GP appointments plus Medical Online Consultations per clinical WTE"
                    icon={Activity}
                  />
                </div>
              )}

              {/* Appointment Mode & Staff Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <BarChart3 size={18} className="text-blue-600" />
                    Appointment Mode Breakdown
                  </h3>
                  <div className="h-64">
                    <Doughnut
                      data={{
                        labels: ['Face-to-Face', 'Telephone', 'Online/Video', 'Home Visit'],
                        datasets: [{
                          data: [
                            practiceMetrics.faceToFace || 0,
                            practiceMetrics.telephone || 0,
                            practiceMetrics.video || 0,
                            practiceMetrics.homeVisit || 0,
                          ],
                          backgroundColor: [NHS_BLUE, NHS_GREEN, NHS_AMBER, NHS_RED],
                        }],
                      }}
                      options={{
                        ...donutOptions,
                        plugins: {
                          ...donutOptions.plugins,
                          legend: { position: 'right' },
                        },
                      }}
                    />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_BLUE }} />
                      <span>Face-to-Face: {formatMetricValue(practiceMetrics.faceToFacePct, 'percent1')}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_GREEN }} />
                      <span>Telephone: {formatMetricValue(practiceMetrics.telephonePct, 'percent1')}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_AMBER }} />
                      <span>Online/Video: {formatMetricValue(practiceMetrics.videoPct, 'percent1')}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_RED }} />
                      <span>Home Visit: {formatMetricValue(practiceMetrics.homeVisitPct, 'percent1')}</span>
                    </div>
                  </div>
                </Card>

                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <Users size={18} className="text-blue-600" />
                    Staff Type Breakdown
                  </h3>
                  <div className="h-64">
                    <Doughnut
                      data={{
                        labels: ['GP', 'Other Practice Staff'],
                        datasets: [{
                          data: [
                            practiceMetrics.gpAppointments || 0,
                            practiceMetrics.otherAppointments || 0,
                          ],
                          backgroundColor: [NHS_BLUE, NHS_GREEN],
                        }],
                      }}
                      options={{
                        ...donutOptions,
                        plugins: {
                          ...donutOptions.plugins,
                          legend: { position: 'right' },
                        },
                      }}
                    />
                  </div>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_BLUE }} />
                        GP Appointments
                      </span>
                      <span className="font-medium">
                        {practiceMetrics.gpAppointments?.toLocaleString()} ({formatMetricValue(practiceMetrics.gpPct, 'percent1')})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NHS_GREEN }} />
                        Other Staff
                      </span>
                      <span className="font-medium">
                        {practiceMetrics.otherAppointments?.toLocaleString()} ({formatMetricValue(practiceMetrics.otherStaffPct, 'percent1')})
                      </span>
                    </div>
                  </div>
                </Card>
              </div>

              {/* Practice Summary */}
              <Card>
                <h3 className="font-bold text-slate-700 mb-4">Practice Summary - {selectedMonth}</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-3 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-500">Total Appointments</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {practiceMetrics.totalAppointments?.toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-500">Patient List Size</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {practiceMetrics.listSize?.toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-500">Appts per 1000 Patients</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {formatMetricValue(practiceMetrics.totalApptsPer1000, 'decimal1')}
                    </p>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-500">DNA Count</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {practiceMetrics.dna?.toLocaleString()}
                    </p>
                  </div>
                </div>
              </Card>

              {/* Key Metrics Line Charts - GP Appts/Day % and GP+OC/Day % */}
              {historicalData.length >= 2 && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <TrendingUp size={18} className="text-blue-600" />
                    Key Metrics Over Time
                  </h3>
                  <div className="h-72">
                  <Line
                    data={{
                      labels: historicalTimelineData.map(d => d.month.replace(' 202', '\n202')),
                      datasets: [
                          {
                            label: 'GP appointment records per registered patient/day (%)',
                            data: historicalTimelineData.map(d => d.gpApptPerDayPct ?? null),
                            borderColor: NHS_BLUE,
                            backgroundColor: 'transparent',
                            fill: false,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                          },
                          {
                            label: '% GP + OC per Day',
                            data: historicalTimelineData.map(resolveGpAppointmentOrOcValue),
                            borderColor: '#8B5CF6',
                            backgroundColor: 'transparent',
                            borderDash: [5, 5],
                            fill: false,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                          },
                        ],
                      }}
                      options={{
                        ...gpBandOptions,
                        plugins: {
                          ...gpBandOptions.plugins,
                          legend: {
                            position: 'top',
                            labels: { usePointStyle: true }
                          },
                          tooltip: {
                            callbacks: {
                              label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(2)}%`
                            }
                          }
                        },
                        scales: {
                          ...gpBandOptions.scales,
                          y: {
                            ...gpBandOptions.scales.y,
                            title: {
                              display: true,
                              text: '% of Population per Day'
                            }
                          },
                        },
                      }}
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-2 text-center">
                    GP+OC includes GP + Online medical consultation
                  </p>
                </Card>
              )}

              {historicalLoading && (
                <Card className="text-center py-6 bg-blue-50 border-blue-200">
                  <Loader2 className="mx-auto text-blue-500 animate-spin mb-2" size={24} />
                  <p className="text-sm text-blue-700">
                    Loading compact history for trend analysis
                    {historicalProgress.total > 0
                      ? ` (${historicalProgress.completed}/${historicalProgress.total})`
                      : ''}...
                  </p>
                </Card>
              )}
              {!historicalLoading && historicalData.length < 2 && (
                <Card className="text-center py-6 bg-slate-50 border-slate-200">
                  <Activity className="mx-auto text-slate-400 mb-2" size={24} />
                  <p className="text-sm text-slate-600">
                    At least 2 months of data are needed for trend analysis.
                  </p>
                </Card>
              )}
            </>
          )}

          {/* GP METRICS SUB-TAB */}
          {appointmentSubTab === 'gp-metrics' && (
            <>
              <Card>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <UserCheck size={18} className="text-blue-600" />
                    GP Appointment Metrics
                  </h3>
                  <span className="text-sm px-3 py-1 bg-blue-100 text-blue-700 rounded-full font-medium">
                    Latest: {selectedMonth}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
                    <p className="text-sm text-blue-600 font-medium">GP Appointments</p>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-blue-800">{practiceMetrics.gpAppointments?.toLocaleString()}</p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.gpAppointments;
                        const curr = practiceMetrics.gpAppointments;
                        if (prev && curr) {
                          const diff = curr - prev;
                          return diff !== 0 ? (
                            <span className={`flex items-center text-xs ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                    <p className="text-xs text-blue-500">{formatMetricValue(practiceMetrics.gpPct, 'percent1')} of total</p>
                  </div>
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
                    <div className="flex items-center gap-1 text-sm text-blue-600 font-medium">
                      <span>GP appointment records per registered patient/day (%)</span>
                      <InlineInfoTooltip text="Monthly GP appointment records divided by registered list size and working days" />
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-blue-800">{formatMetricValue(practiceMetrics.gpApptPerDayPct, 'percent2')}</p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.gpApptPerDayPct;
                        const curr = practiceMetrics.gpApptPerDayPct;
                        if (prev && curr) {
                          const diff = curr - prev;
                          return Math.abs(diff) > 0.01 ? (
                            <span className={`flex items-center text-xs ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                  </div>
                  <div className="p-4 bg-purple-50 rounded-lg border border-purple-100">
                    <div className="flex items-center gap-1 text-sm text-purple-600 font-medium">
                      <span>GP appointment records + medical OC submissions per registered patient/day (%)</span>
                      <InlineInfoTooltip text="Monthly GP appointment records plus medical online consultation submissions, divided by registered list size and working days" />
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-purple-800">{formatMetricValue(practiceMetrics.gpApptOrOCPerDayPct, 'percent2')}</p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.gpApptOrOCPerDayPct;
                        const curr = practiceMetrics.gpApptOrOCPerDayPct;
                        if (prev && curr) {
                          const diff = curr - prev;
                          return Math.abs(diff) > 0.01 ? (
                            <span className={`flex items-center text-xs ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                    <p className="text-xs text-purple-500">Includes Medical OC</p>
                  </div>
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
                    <p className="text-sm text-blue-600 font-medium">GP per 1000 Patients</p>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-blue-800">{formatMetricValue(practiceMetrics.gpApptsPer1000, 'decimal1')}</p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.gpApptsPer1000;
                        const curr = practiceMetrics.gpApptsPer1000;
                        if (prev && curr) {
                          const diff = curr - prev;
                          return Math.abs(diff) > 0.5 ? (
                            <span className={`flex items-center text-xs ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                    <p className="text-xs text-blue-500">Monthly rate</p>
                  </div>
                  <div className="p-4 bg-purple-50 rounded-lg border border-purple-100">
                    <p className="text-sm text-purple-600 font-medium">GP + Medical OC per 1000</p>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-purple-800">{formatMetricValue(practiceMetrics.gpApptOrOCPer1000, 'decimal1')}</p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.gpApptOrOCPer1000;
                        const curr = practiceMetrics.gpApptOrOCPer1000;
                        if (prev && curr) {
                          const diff = curr - prev;
                          return Math.abs(diff) > 0.5 ? (
                            <span className={`flex items-center text-xs ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                    <p className="text-xs text-purple-500">Monthly rate</p>
                  </div>
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
                    <p className="text-sm text-blue-600 font-medium">GP:Other Ratio</p>
                    <p className="text-3xl font-bold text-blue-800">{formatMetricValue(practiceMetrics.gpToOtherRatio, 'decimal2')}</p>
                    <p className="text-xs text-blue-500">GP to other staff ratio</p>
                  </div>
                </div>
              </Card>

              {/* National Spectrum Visualizations */}
              {practiceMetrics.allGpApptPerDayPctValues?.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <NationalSpectrumVisualizer
                    value={practiceMetrics.gpApptPerDayPct}
                    allValues={practiceMetrics.allGpApptPerDayPctValues}
                    label="GP appointment records per registered patient/day (%)"
                    rank={practiceMetrics.nationalRank}
                    total={practiceMetrics.gpOcTotalPractices}
                  />
                  <NationalSpectrumVisualizer
                    value={practiceMetrics.gpApptOrOCPerDayPct}
                    allValues={practiceMetrics.allGpOcPerDayPctValues}
                    label="GP appointment records + medical OC per registered patient/day (%)"
                    rank={practiceMetrics.gpOcNationalRank}
                    total={practiceMetrics.totalPractices}
                  />
                </div>
              )}

              {/* Performance Band Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                    <Activity size={18} className="text-blue-600" />
                    GP Appts/Day %
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">Red (&lt;0.85%), Amber (0.85-1.10%), Green (1.10-1.30%), Blue (&gt;1.30%)</p>
                  <div className="h-64">
                    <Line
                      data={{
                        labels: gpBandSeries.map(d => d.month),
                        datasets: [{
                          label: 'GP Appts/Day %',
                          data: gpBandSeries.map(d => d.gpApptPerDayPct),
                          borderColor: NHS_BLUE,
                          backgroundColor: 'transparent',
                          fill: false,
                        }],
                      }}
                      options={gpBandOptions}
                    />
                  </div>
                </Card>

                <Card>
                  <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                    <Activity size={18} className="text-purple-600" />
                    GP + Medical OC/Day %
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">Combined GP appointments and clinical online consultations</p>
                  <div className="h-64">
                    <Line
                      data={{
                        labels: gpBandSeries.map(d => d.month),
                        datasets: [{
                          label: 'GP + Medical OC/Day %',
                          data: gpBandSeries.map(d => d.gpApptOrOCPerDayPct),
                          borderColor: '#8B5CF6',
                          backgroundColor: 'transparent',
                          fill: false,
                        }],
                      }}
                      options={gpBandOptions}
                    />
                  </div>
                </Card>
              </div>

              {/* PCN Comparison */}
              {comparisonAverages && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4">
                    {isPcnSelected ? 'Comparison with National PCN Average' : 'Comparison with PCN Average'}
                  </h3>
                  {isPcnSelected && (
                    <p className="text-xs text-slate-500 -mt-3 mb-4">
                      This PCN&apos;s aggregated figures vs the mean across all PCNs in England.
                    </p>
                  )}
                  <div className="space-y-4">
                    {[
                      { label: 'GP Appts/Day %', value: practiceMetrics.gpApptPerDayPct, avg: comparisonAverages.gpApptPerDayPct, format: 'percent2' },
                      { label: 'GP + Medical OC/Day %', value: practiceMetrics.gpApptOrOCPerDayPct, avg: comparisonAverages.gpApptOrOCPerDayPct, format: 'percent2' },
                      { label: 'GP per 1000 Pts', value: practiceMetrics.gpApptsPer1000, avg: comparisonAverages.gpApptsPer1000, format: 'decimal1' },
                    ].map((metric, idx) => {
                      const diff = metric.value - (metric.avg || 0);
                      const isHigher = diff > 0;
                      return (
                        <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                          <span className="font-medium text-slate-700">{metric.label}</span>
                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <p className="font-bold text-slate-800">{formatMetricValue(metric.value, metric.format)}</p>
                              <p className="text-xs text-slate-500">{isPcnSelected ? 'This PCN' : 'Your practice'}</p>
                            </div>
                            <div className={`flex items-center gap-1 px-2 py-1 rounded ${isHigher ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                              {isHigher ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                              <span className="text-sm font-medium">{formatMetricValue(Math.abs(diff), metric.format)}</span>
                            </div>
                            <div className="text-right">
                              <p className="font-bold text-slate-600">{formatMetricValue(metric.avg, metric.format)}</p>
                              <p className="text-xs text-slate-500">{isPcnSelected ? 'National PCN avg' : 'PCN avg'}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              )}
            </>
          )}

          {/* OTHER STAFF SUB-TAB */}
          {appointmentSubTab === 'other-staff' && (
            <>
              {/* Info notice about local data */}
              <Card className="bg-blue-50 border-blue-200">
                <div className="flex items-start gap-3">
                  <Info className="text-blue-600 flex-shrink-0 mt-0.5" size={18} />
                  <div>
                    <h4 className="font-medium text-blue-800">More Detail Available in Local Data</h4>
                    <p className="text-sm text-blue-700 mt-1">
                      National GPAD data groups all non-GP staff together. For a detailed breakdown by role
                      (ANP, Pharmacist, Nurse, etc.) use the <strong>Local Data</strong> analysis with your
                      practice's appointment or triage slot extract.
                    </p>
                  </div>
                </div>
              </Card>

              <Card>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <Users size={18} className="text-green-600" />
                    Other Practice Staff Metrics
                  </h3>
                  <span className="text-sm px-3 py-1 bg-green-100 text-green-700 rounded-full font-medium">
                    Latest: {selectedMonth}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 bg-green-50 rounded-lg border border-green-100">
                    <p className="text-sm text-green-600 font-medium">Other Staff Appointments</p>
                    <p className="text-3xl font-bold text-green-800">{practiceMetrics.otherAppointments?.toLocaleString()}</p>
                    <p className="text-xs text-green-500">{formatMetricValue(practiceMetrics.otherStaffPct, 'percent1')} of total</p>
                  </div>
                  <div className="p-4 bg-green-50 rounded-lg border border-green-100">
                    <p className="text-sm text-green-600 font-medium">Other Staff/Day %</p>
                    <p className="text-3xl font-bold text-green-800">{formatMetricValue(practiceMetrics.otherApptPerDayPct, 'percent2')}</p>
                    <p className="text-xs text-green-500">Patients seen daily</p>
                  </div>
                  <div className="p-4 bg-green-50 rounded-lg border border-green-100">
                    <p className="text-sm text-green-600 font-medium">Other per 1000 Patients</p>
                    <p className="text-3xl font-bold text-green-800">{formatMetricValue(practiceMetrics.otherApptsPer1000, 'decimal1')}</p>
                    <p className="text-xs text-green-500">Monthly rate</p>
                  </div>
                  <div className="p-4 bg-green-50 rounded-lg border border-green-100">
                    <p className="text-sm text-green-600 font-medium">Staff Mix</p>
                    <p className="text-3xl font-bold text-green-800">{formatMetricValue(100 - practiceMetrics.gpPct, 'percent1')}</p>
                    <p className="text-xs text-green-500">Non-GP share</p>
                  </div>
                </div>
              </Card>
            </>
          )}

          {/* BREAKDOWN SUB-TAB */}
          {appointmentSubTab === 'breakdown' && (
            <>
              {/* GPAD Data Disclaimer */}
              <Card className="bg-amber-50 border-amber-200">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="text-amber-600 flex-shrink-0 mt-0.5" size={18} />
                  <div>
                    <h4 className="font-medium text-amber-800">About This Data</h4>
                    <p className="text-sm text-amber-700 mt-1">
                      This breakdown is sourced from NHS Digital's <strong>Appointments in General Practice (GPAD)</strong> dataset.
                      Categories are based on national mapping categories defined by NHS Digital. Some appointment types may be categorised
                      differently to how your practice records them locally. For more accurate categorisation, use your
                      practice's local appointment extract.
                    </p>
                  </div>
                </div>
              </Card>

              <Card>
                <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                  <BarChart3 size={18} className="text-blue-600" />
                  Practice Breakdown
                </h3>
                {appointmentData[selectedMonth] && selectedPractice ? (
                  <div className="space-y-6">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-600 mb-2">Category Breakdown ({selectedMonth})</h4>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50">
                            <tr>
                              <th className="px-3 py-2 text-left">Category</th>
                              <th className="px-3 py-2 text-right">Count</th>
                              <th className="px-3 py-2 text-right">% of Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(() => {
                              const monthData = appointmentData[selectedMonth];
                              const practice = monthData.practices.find(
                                p => p.odsCode === selectedPractice.odsCode
                              );
                              const categoryHeaders = monthData.national.categoryHeaders || [];
                              const categories = practice?.categoryBreakdown || {};
                              const orderedKeys = categoryHeaders.length > 0
                                ? categoryHeaders
                                : Object.keys(categories);
                              const rows = orderedKeys.map(label => ({
                                label,
                                value: Number(categories[label]) || 0,
                              }));
                              const total = rows.reduce((sum, row) => sum + row.value, 0);

                              if (rows.length === 0 || total === 0) {
                                return (
                                  <tr>
                                    <td className="px-3 py-4 text-center text-slate-500" colSpan={3}>
                                      Category breakdown data not available for this practice.
                                    </td>
                                  </tr>
                                );
                              }
                              return rows.map(row => (
                                <tr key={row.label} className="border-b">
                                  <td className="px-3 py-2 font-medium text-slate-700">{row.label}</td>
                                  <td className="px-3 py-2 text-right">{row.value.toLocaleString()}</td>
                                  <td className="px-3 py-2 text-right">{formatMetricValue(total ? (row.value / total) * 100 : null, 'percent1')}</td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-slate-600 mb-2">Appointment Mode Breakdown ({selectedMonth})</h4>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50">
                            <tr>
                              <th className="px-3 py-2 text-left">Mode</th>
                              <th className="px-3 py-2 text-right">Count</th>
                              <th className="px-3 py-2 text-right">% of Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(() => {
                              const monthData = appointmentData[selectedMonth];
                              const practice = monthData.practices.find(
                                p => p.odsCode === selectedPractice.odsCode
                              );
                              const modes = practice?.appointmentModes || {};
                              const total = modes.total || 0;
                              const rows = [
                                { label: 'Face-to-Face', value: modes.faceToFace || 0 },
                                { label: 'Telephone', value: modes.telephone || 0 },
                                { label: 'Online/Video', value: modes.video || 0 },
                                { label: 'Home Visit', value: modes.homeVisit || 0 },
                                { label: 'Unknown', value: modes.unknown || 0 },
                              ];
                              if (total === 0) {
                                return (
                                  <tr>
                                    <td className="px-3 py-4 text-center text-slate-500" colSpan={3}>
                                      Mode breakdown data not available for this practice.
                                    </td>
                                  </tr>
                                );
                              }
                              return rows.map(row => (
                                <tr key={row.label} className="border-b">
                                  <td className="px-3 py-2 font-medium text-slate-700">{row.label}</td>
                                  <td className="px-3 py-2 text-right">{row.value.toLocaleString()}</td>
                                  <td className="px-3 py-2 text-right">{formatMetricValue(total ? (row.value / total) * 100 : null, 'percent1')}</td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Practice breakdown data not available for this month.</p>
                )}
              </Card>
            </>
          )}

          {/* TRENDS SUB-TAB */}
          {appointmentSubTab === 'trends' && (
            <>
              {historicalLoading ? (
                <Card className="text-center py-8">
                  <Loader2 className="mx-auto text-blue-500 animate-spin mb-4" size={32} />
                  <p className="text-slate-500">
                    Loading compact history
                    {historicalProgress.total > 0
                      ? ` (${historicalProgress.completed}/${historicalProgress.total})`
                      : ''}...
                  </p>
                </Card>
              ) : historicalData.length >= 2 ? (
                <>
                  <Card>
                    <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                      <TrendingUp size={18} className="text-purple-600" />
                      GP Appointments Over Time
                    </h3>
                    <div className="h-64">
                      <Line
                        data={{
                          labels: historicalTimelineData.map(d => d.month.replace(' 202', '\n202')),
                          datasets: [
                            {
                              label: 'GP Appts/Day %',
                              data: historicalTimelineData.map(d => d.gpApptPerDayPct ?? null),
                              borderColor: NHS_BLUE,
                              backgroundColor: `${NHS_BLUE}33`,
                              fill: true,
                              tension: 0.4,
                            },
                            {
                              label: 'GP+OC/Day %',
                              data: historicalTimelineData.map(resolveGpAppointmentOrOcValue),
                              borderColor: NHS_GREEN,
                              borderDash: [5, 5],
                              fill: false,
                              tension: 0.4,
                            },
                          ],
                        }}
                        options={{
                          ...commonOptions,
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

                  <Card>
                    <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                      <AlertTriangle size={18} className="text-red-600" />
                      DNA Rate Over Time
                    </h3>
                    <div className="h-64">
                      <Line
                        data={{
                          labels: historicalTimelineData.map(d => d.month.replace(' 202', '\n202')),
                          datasets: [{
                            label: 'DNA Rate %',
                            data: historicalTimelineData.map(d => d.dnaPct ?? null),
                            borderColor: NHS_RED,
                            backgroundColor: `${NHS_RED}33`,
                            fill: true,
                            tension: 0.4,
                          }],
                        }}
                        options={{
                          ...commonOptions,
                          scales: {
                            y: {
                              beginAtZero: true,
                              max: 10,
                              ticks: { callback: v => `${v}%` },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>
                </>
              ) : (
                <Card className="text-center py-8">
                  <Activity className="mx-auto text-slate-300 mb-4" size={32} />
                  <p className="text-slate-500">At least 2 months of data are needed for trends.</p>
                </Card>
              )}
            </>
          )}

          {/* DNA RATES SUB-TAB */}
          {appointmentSubTab === 'dna' && (
            <>
              <Card>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <AlertTriangle size={18} className="text-red-600" />
                    DNA (Did Not Attend) Analysis
                  </h3>
                  <span className="text-sm px-3 py-1 bg-red-100 text-red-700 rounded-full font-medium">
                    Latest: {selectedMonth}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  <div className={`p-4 rounded-lg border ${practiceMetrics.dnaPct > 5 ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200'}`}>
                    <p className="text-sm text-slate-600 font-medium">Total DNA Rate</p>
                    <div className="flex items-center gap-2">
                      <p className={`text-3xl font-bold ${practiceMetrics.dnaPct > 5 ? 'text-red-600' : 'text-slate-800'}`}>
                        {formatMetricValue(practiceMetrics.dnaPct, 'percent1')}
                      </p>
                      {historicalData.length >= 2 && (() => {
                        const prev = historicalData[historicalData.length - 2]?.dnaPct;
                        const curr = practiceMetrics.dnaPct;
                        if (prev && curr) {
                          const diff = curr - prev;
                          // For DNA, lower is better, so down arrow is green
                          return Math.abs(diff) > 0.1 ? (
                            <span className={`flex items-center text-xs ${diff < 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff < 0 ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
                            </span>
                          ) : null;
                        }
                        return null;
                      })()}
                    </div>
                    <p className="text-xs text-slate-500">Target: &lt;5%</p>
                  </div>
                  {/* PCN DNA Comparison */}
                  <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
                    <p className="text-sm text-purple-600 font-medium">{isPcnSelected ? 'National PCN Avg DNA' : 'PCN Average DNA'}</p>
                    <div className="flex items-center gap-2">
                      <p className="text-3xl font-bold text-purple-800">
                        {comparisonAverages?.dnaPct ? formatMetricValue(comparisonAverages.dnaPct, 'percent1') : 'N/A'}
                      </p>
                      {comparisonAverages?.dnaPct && practiceMetrics.dnaPct && (() => {
                        const diff = practiceMetrics.dnaPct - comparisonAverages.dnaPct;
                        // For DNA, lower is better
                        return Math.abs(diff) > 0.1 ? (
                          <span className={`flex items-center text-xs ${diff < 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {diff < 0 ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
                            <span className="ml-0.5">{Math.abs(diff).toFixed(1)}%</span>
                          </span>
                        ) : <span className="text-xs text-slate-500">same</span>;
                      })()}
                    </div>
                    <p className="text-xs text-purple-500">{isPcnSelected ? 'Mean across all PCNs' : `${selectedPractice?.pcnName?.slice(0, 25) || 'PCN'}...`}</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-600 font-medium">DNA Count</p>
                    <p className="text-3xl font-bold text-slate-800">{practiceMetrics.dna?.toLocaleString()}</p>
                    <p className="text-xs text-slate-500">Appointments missed</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-600 font-medium">Attended</p>
                    <p className="text-3xl font-bold text-slate-800">{practiceMetrics.attended?.toLocaleString()}</p>
                    <p className="text-xs text-slate-500">{formatMetricValue(practiceMetrics.attendedPct, 'percent1')} attended</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-600 font-medium">Unknown Status</p>
                    <p className="text-3xl font-bold text-slate-800">{practiceMetrics.unknownStatus?.toLocaleString() || 'N/A'}</p>
                    <p className="text-xs text-slate-500">Status not recorded</p>
                  </div>
                </div>
              </Card>

              {/* DNA Impact Calculation */}
              <Card>
                <h3 className="font-bold text-slate-700 mb-4">DNA Impact</h3>
                <div className="p-4 bg-amber-50 rounded-lg border border-amber-200">
                  <p className="text-amber-800">
                    <span className="font-bold">{practiceMetrics.dna?.toLocaleString()}</span> missed GP appointments represent
                    wasted capacity equivalent to approximately{' '}
                    <span className="font-bold">
                      {Math.round((practiceMetrics.dna || 0) * 15 / 60)} GP hours
                    </span>{' '}
                    per month (assuming 15 min average GP appointment).
                  </p>
                </div>
              </Card>
            </>
          )}

          {/* CLINICALLY URGENT SUB-TAB */}
          {appointmentSubTab === 'clinically-urgent' && (
            <>
              {/* Header */}
              <Card className="bg-gradient-to-r from-red-50 to-orange-50 border-red-200">
                <div className="flex items-start gap-3">
                  <HeartPulse className="text-red-600 flex-shrink-0 mt-0.5" size={20} />
                  <div>
                    <h4 className="font-semibold text-red-800">Clinically Urgent &amp; Non-Urgent Access</h4>
                    <p className="text-sm text-red-700 mt-1">
                      How quickly urgent and routine appointments are dealt with after booking, against the{' '}
                      <strong>{URGENT_SAME_DAY_TARGET_PCT}% same-day target</strong> for clinically urgent care.
                      Data starts from {URGENCY_DATA_FIRST_MONTH}, the first month these measures were published.
                    </p>
                    <p className="text-xs text-red-600 mt-2">
                      Clinically urgent = <em>General Consultation Acute</em>. Non-clinically urgent ={' '}
                      <em>General Consultation Routine</em> + <em>Care Home Visit</em>. Both are measured on time between
                      booking and appointment, so accurate slot mapping drives the numbers.
                    </p>
                  </div>
                </div>
              </Card>

              {!practiceMetrics.hasUrgencyData && (
                <Card className="bg-amber-50 border-amber-200">
                  <div className="flex items-start gap-3">
                    <Info className="text-amber-600 flex-shrink-0 mt-0.5" size={18} />
                    <div>
                      <h4 className="font-semibold text-amber-800">Published urgency measures not available for {selectedMonth}</h4>
                      <p className="text-sm text-amber-700 mt-1">
                        NHS England first published the clinically urgent and non-urgent booking measures with the {URGENCY_DATA_FIRST_MONTH} data.
                        Select {URGENCY_DATA_FIRST_MONTH} or later to see them. The national category mix below is available for every month.
                      </p>
                    </div>
                  </div>
                </Card>
              )}

              {/* Current-month member practice access measures for a selected PCN */}
              {isPcnSelected && pcnMemberRows.length > 0 && (
                <Card>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between mb-4">
                    <div>
                      <h3 className="font-bold text-slate-700 flex items-center gap-2">
                        <Users size={18} className="text-red-600" />
                        Member Practice Urgent Access
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        All {pcnMemberRows.length} practices in this PCN for {selectedMonth}. Membership updates with the selected month.
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-500 sm:text-right">
                      Urgent same-day is coloured against the {URGENT_SAME_DAY_TARGET_PCT}% target;<br className="hidden sm:block" />
                      other access percentages are coloured against England.
                    </p>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[1050px] text-sm">
                      <caption className="sr-only">
                        Clinically urgent and non-urgent access measures for every member practice in the selected PCN
                      </caption>
                      <thead className="bg-slate-50 text-xs text-slate-600">
                        <tr>
                          <th scope="col" className="px-3 py-2.5 text-left font-semibold">Practice</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Urgent appointments</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold" title={`Clinically urgent appointments dealt with on the day of booking. Target ${URGENT_SAME_DAY_TARGET_PCT}%`}>
                            Urgent same day
                          </th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Urgent within 7 days</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Urgent within 14 days</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Non-urgent appointments</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Non-urgent within 7 days</th>
                          <th scope="col" className="px-3 py-2.5 text-right font-semibold">Non-urgent within 14 days</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {pcnMemberRows.map(row => {
                          const sameDayStanding = urgentSameDayStanding(row.urgentSameDayPct);
                          const within7Standing = urgencyStanding(
                            row.nonUrgentWithin7DaysPct,
                            nationalUrgency?.nonUrgent?.within7DaysPct ?? null,
                          );
                          const within14Standing = urgencyStanding(
                            row.nonUrgentWithin14DaysPct,
                            nationalUrgency?.nonUrgent?.within14DaysPct ?? null,
                          );
                          const urgentWithin7Standing = urgencyStanding(
                            row.urgentWithin7DaysPct,
                            nationalUrgency?.urgent?.within7DaysPct ?? null,
                          );
                          const urgentWithin14Standing = urgencyStanding(
                            row.urgentBookingWait?.within14DaysPct ?? null,
                            nationalUrgency?.urgent?.within14DaysPct ?? null,
                          );
                          return (
                            <tr key={row.odsCode} className="hover:bg-slate-50/70">
                              <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-800">
                                <span className="block max-w-xs truncate" title={row.gpName}>{row.gpName}</span>
                                <span className="block text-[11px] font-normal text-slate-500">{row.odsCode}</span>
                              </th>
                              <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                                {row.urgentAppts != null ? row.urgentAppts.toLocaleString() : 'N/A'}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                <span
                                  className={`inline-flex min-w-14 justify-end rounded border px-2 py-0.5 font-semibold ${sameDayStanding.ring} ${sameDayStanding.text}`}
                                  title={sameDayStanding.label}
                                >
                                  {formatMetricValue(row.urgentSameDayPct, 'percent1')}
                                </span>
                              </td>
                              <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${urgentWithin7Standing.text}`} title={urgentWithin7Standing.label}>
                                {formatMetricValue(row.urgentWithin7DaysPct, 'percent1')}
                              </td>
                              <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${urgentWithin14Standing.text}`} title={urgentWithin14Standing.label}>
                                {formatMetricValue(row.urgentBookingWait?.within14DaysPct ?? null, 'percent1')}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                                {row.nonUrgentPublishedAppts != null ? row.nonUrgentPublishedAppts.toLocaleString() : 'N/A'}
                              </td>
                              <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${within7Standing.text}`} title={within7Standing.label}>
                                {formatMetricValue(row.nonUrgentWithin7DaysPct, 'percent1')}
                              </td>
                              <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${within14Standing.text}`} title={within14Standing.label}>
                                {formatMetricValue(row.nonUrgentWithin14DaysPct, 'percent1')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}

              {/* Published urgency measures */}
              {practiceMetrics.hasUrgencyData && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <Clock size={18} className="text-green-600" />
                    Published Access Measures — {selectedMonth}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      {
                        id: 'urgentSameDay',
                        label: 'Clinically Urgent — Same Day',
                        detail: `Dealt with on the day of booking · ${URGENT_SAME_DAY_TARGET_PCT}% target`,
                        target: URGENT_SAME_DAY_TARGET_PCT,
                        value: practiceMetrics.urgentSameDayPct,
                        national: nationalUrgency?.urgent?.sameDayPct ?? null,
                        distribution: nationalMetricArrays.urgentSameDayPct,
                        cohort: practiceMetrics.urgentAppts,
                        cohortLabel: 'clinically urgent appointments',
                        shortfall: practiceMetrics.urgentNotSameDayAppts,
                        shortfallLabel: 'not dealt with same day',
                      },
                      {
                        id: 'nonUrgent7',
                        label: 'Non-Urgent — Within 7 Days',
                        detail: 'Dealt with within 7 days of booking',
                        value: practiceMetrics.nonUrgentWithin7DaysPct,
                        national: nationalUrgency?.nonUrgent?.within7DaysPct ?? null,
                        distribution: nationalMetricArrays.nonUrgentWithin7DaysPct,
                        cohort: practiceMetrics.nonUrgentPublishedAppts,
                        cohortLabel: 'non-urgent appointments',
                        shortfall: null,
                        shortfallLabel: null,
                      },
                      {
                        id: 'nonUrgent14',
                        label: 'Non-Urgent — Within 14 Days',
                        detail: 'Dealt with within 14 days of booking',
                        value: practiceMetrics.nonUrgentWithin14DaysPct,
                        national: nationalUrgency?.nonUrgent?.within14DaysPct ?? null,
                        distribution: nationalMetricArrays.nonUrgentWithin14DaysPct,
                        cohort: practiceMetrics.nonUrgentPublishedAppts,
                        cohortLabel: 'non-urgent appointments',
                        shortfall: practiceMetrics.nonUrgentBeyond14DaysAppts,
                        shortfallLabel: 'waited longer than 14 days',
                      },
                    ].map(measure => {
                      // The urgent same-day measure has a hard 90% target, so it is
                      // coloured against that. The non-urgent measures have no
                      // published threshold and stay relative to England.
                      const standing = measure.target
                        ? urgentSameDayStanding(measure.value)
                        : urgencyStanding(measure.value, measure.national);
                      const percentile = calculatePercentile(measure.value, measure.distribution || []);
                      const gap = measure.value != null && measure.national != null
                        ? measure.value - measure.national
                        : null;
                      return (
                        <div key={measure.id} className={`p-4 rounded-lg border ${standing.ring}`}>
                          <p className={`text-sm font-semibold ${standing.text}`}>{measure.label}</p>
                          <p className="text-xs text-slate-500">{measure.detail}</p>
                          <p className={`text-4xl font-bold mt-2 ${standing.text}`}>
                            {formatMetricValue(measure.value, 'percent1')}
                          </p>
                          <div className="relative mt-2 h-2.5 bg-white/70 rounded-full overflow-hidden border border-white">
                            <div className={`h-full ${standing.bar} rounded-full`} style={{ width: `${Math.min(100, Math.max(0, measure.value || 0))}%` }} />
                            {measure.target && (
                              <div
                                className="absolute top-0 h-full w-0.5 bg-slate-700/70"
                                style={{ left: `${measure.target}%` }}
                                title={`${measure.target}% target`}
                              />
                            )}
                          </div>
                          <div className="mt-3 space-y-1 text-xs text-slate-600">
                            <p>
                              England: <strong>{formatMetricValue(measure.national, 'percent1')}</strong>
                              {gap != null && (
                                <span className={gap >= 0 ? 'text-green-600 ml-1' : 'text-red-600 ml-1'}>
                                  ({gap >= 0 ? '+' : ''}{gap.toFixed(1)} pts)
                                </span>
                              )}
                            </p>
                            <p>
                              National percentile: <strong>{percentile !== null ? `${percentile}th` : 'N/A'}</strong>
                              <span className="text-slate-400"> · {standing.label}</span>
                            </p>
                            <p>
                              Cohort: <strong>{(measure.cohort || 0).toLocaleString()}</strong> {measure.cohortLabel}
                            </p>
                            {measure.shortfall != null && measure.shortfall > 0 && (
                              <p className="text-slate-500">
                                {measure.shortfall.toLocaleString()} {measure.shortfallLabel}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-4">
                    Source: GPAD Annex 1, Table 2d (clinically urgent) and Table 2e (non-clinically urgent), {selectedMonth}.
                    Percentiles compare against {isPcnSelected ? 'all PCNs' : 'all practices'} that recorded activity in the relevant cohort.
                  </p>
                </Card>
              )}

              {/* Booking wait profile for each urgency cohort */}
              {practiceMetrics.hasUrgencyData && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                    <BarChart3 size={18} className="text-indigo-600" />
                    Time from Booking to Appointment, by Urgency
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    Where each urgency cohort&apos;s appointments actually landed, as a share of that cohort. Bars to the left are
                    faster access. Compare the shape against England to see whether a gap is concentrated in one wait band.
                  </p>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {[
                      {
                        id: 'urgent',
                        title: `Clinically Urgent (${(practiceMetrics.urgentAppts || 0).toLocaleString()} appts)`,
                        practiceSeries: urgencyWaitPctSeries(practiceMetrics.urgentBookingWait),
                        nationalSeries: urgencyWaitPctSeries(nationalUrgency?.urgent),
                        color: NHS_RED,
                      },
                      {
                        id: 'nonUrgent',
                        title: `Non-Clinically Urgent (${(practiceMetrics.nonUrgentPublishedAppts || 0).toLocaleString()} appts)`,
                        practiceSeries: urgencyWaitPctSeries(practiceMetrics.nonUrgentBookingWait),
                        nationalSeries: urgencyWaitPctSeries(nationalUrgency?.nonUrgent),
                        color: NHS_BLUE,
                      },
                    ].map(cohort => (
                      <div key={cohort.id}>
                        <h4 className="text-sm font-semibold text-slate-600 mb-2">{cohort.title}</h4>
                        <div className="h-64">
                          <Bar
                            data={{
                              labels: URGENCY_BUCKET_LABELS,
                              datasets: [
                                {
                                  label: isPcnSelected ? 'This PCN' : 'This practice',
                                  data: cohort.practiceSeries,
                                  backgroundColor: cohort.color,
                                  borderRadius: 4,
                                },
                                {
                                  label: 'England',
                                  data: cohort.nationalSeries,
                                  backgroundColor: '#CBD5E1',
                                  borderRadius: 4,
                                },
                              ],
                            }}
                            options={{
                              ...commonOptions,
                              scales: {
                                y: {
                                  beginAtZero: true,
                                  ticks: { callback: v => `${v}%` },
                                },
                              },
                              plugins: {
                                legend: { position: 'bottom', labels: { usePointStyle: true, font: { size: 11 } } },
                                tooltip: {
                                  callbacks: {
                                    label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(1)}%`,
                                  },
                                },
                              },
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Measured cohort coverage */}
              {practiceMetrics.hasUrgencyData && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                    <Activity size={18} className="text-purple-600" />
                    How Much of the Appointment Book These Measures Cover
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    Only the two urgency cohorts are measured. Everything else — planned clinics, procedures, triage, unmapped
                    slots — sits outside the published metrics. Low coverage usually means slot mapping needs review before the
                    published percentages can be read as a fair picture of access.
                  </p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="p-3 bg-red-50 rounded-lg border border-red-100">
                      <p className="text-xs text-red-600 font-medium">Clinically urgent</p>
                      <p className="text-2xl font-bold text-red-800">{(practiceMetrics.urgentAppts || 0).toLocaleString()}</p>
                      <p className="text-xs text-red-500 mt-1">{formatMetricValue(practiceMetrics.acutePct, 'percent1')} of all appointments</p>
                    </div>
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-100">
                      <p className="text-xs text-blue-600 font-medium">Non-clinically urgent</p>
                      <p className="text-2xl font-bold text-blue-800">{(practiceMetrics.nonUrgentPublishedAppts || 0).toLocaleString()}</p>
                      <p className="text-xs text-blue-500 mt-1">{formatMetricValue(practiceMetrics.nonUrgentPct, 'percent1')} of all appointments</p>
                    </div>
                    <div className="p-3 bg-purple-50 rounded-lg border border-purple-100">
                      <p className="text-xs text-purple-600 font-medium">Measured coverage</p>
                      <p className="text-2xl font-bold text-purple-800">{formatMetricValue(practiceMetrics.urgencyCoveragePct, 'percent1')}</p>
                      <p className="text-xs text-purple-500 mt-1">
                        England {formatMetricValue(nationalUrgency?.coveragePct ?? null, 'percent1')}
                      </p>
                    </div>
                    <div className={`p-3 rounded-lg border ${practiceMetrics.inconsistentMappingPct > 5 ? 'bg-amber-50 border-amber-100' : 'bg-slate-50 border-slate-100'}`}>
                      <p className="text-xs text-slate-600 font-medium">Inconsistent / unmapped</p>
                      <p className={`text-2xl font-bold ${practiceMetrics.inconsistentMappingPct > 5 ? 'text-amber-800' : 'text-slate-700'}`}>
                        {formatMetricValue((practiceMetrics.inconsistentMappingPct || 0) + (practiceMetrics.unmappedPct || 0), 'percent1')}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">Review slot mapping</p>
                    </div>
                  </div>
                </Card>
              )}

              {/* Category Breakdown Chart */}
              <Card>
                <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                  <BarChart3 size={18} className="text-purple-600" />
                  Urgent vs Routine Distribution
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="h-64">
                    <Doughnut
                      data={{
                        labels: ['General Consultation Acute', 'General Consultation Routine', 'Other Categories'],
                        datasets: [{
                          data: [
                            practiceMetrics.acuteAppts || 0,
                            practiceMetrics.routineAppts || 0,
                            Math.max(0, (practiceMetrics.totalAppointments || 0) - (practiceMetrics.acuteAppts || 0) - (practiceMetrics.routineAppts || 0)),
                          ],
                          backgroundColor: ['#EF4444', '#3B82F6', '#94A3B8'],
                          borderWidth: 2,
                          borderColor: '#fff',
                        }],
                      }}
                      options={{
                        ...donutOptions,
                        plugins: {
                          ...donutOptions.plugins,
                          legend: { position: 'bottom', labels: { usePointStyle: true, font: { size: 11 } } },
                        },
                      }}
                    />
                  </div>
                  <div className="space-y-3">
                    <div className="p-3 bg-red-50 rounded-lg border border-red-100">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-red-700">General Consultation Acute</span>
                        <span className="text-sm font-bold text-red-800">{formatMetricValue(practiceMetrics.acutePct, 'percent1')}</span>
                      </div>
                      <div className="mt-1 h-2 bg-red-200 rounded-full overflow-hidden">
                        <div className="h-full bg-red-500 rounded-full" style={{ width: `${Math.min(100, practiceMetrics.acutePct || 0)}%` }} />
                      </div>
                      <p className="text-xs text-red-500 mt-1">{(practiceMetrics.acuteAppts || 0).toLocaleString()} appointments</p>
                    </div>
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-100">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-blue-700">General Consultation Routine</span>
                        <span className="text-sm font-bold text-blue-800">{formatMetricValue(practiceMetrics.routinePct, 'percent1')}</span>
                      </div>
                      <div className="mt-1 h-2 bg-blue-200 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(100, practiceMetrics.routinePct || 0)}%` }} />
                      </div>
                      <p className="text-xs text-blue-500 mt-1">{(practiceMetrics.routineAppts || 0).toLocaleString()} appointments</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-slate-600">Non-Urgent (Routine + Care Home Visit)</span>
                        <span className="text-sm font-bold text-slate-700">{formatMetricValue(practiceMetrics.nonUrgentPct, 'percent1')}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        NHS England uses Routine + Care Home Visit for the non-clinically urgent measure
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              {/* National Comparison */}
              {nationalMetricArrays?.acutePct?.length > 0 && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <Users size={18} className="text-indigo-600" />
                    National Comparison
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    How this practice compares to all practices nationally. NHS England notes wide variation is expected, but practices with high inconsistent mapping
                    or unexpectedly low acute activity may not be accurately recording clinically urgent appointments.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Acute % Percentile */}
                    <div className="p-4 bg-gradient-to-br from-red-50 to-orange-50 rounded-lg border border-red-200">
                      <p className="text-sm font-semibold text-red-700 mb-2">Acute % - National Percentile</p>
                      {(() => {
                        const percentile = calculatePercentile(practiceMetrics.acutePct, nationalMetricArrays.acutePct);
                        const nationalMean = nationalMetricArrays.acutePct.reduce((a, b) => a + b, 0) / nationalMetricArrays.acutePct.length;
                        return (
                          <div>
                            <p className="text-3xl font-bold text-red-800">
                              {percentile !== null ? `${percentile}th` : 'N/A'}
                            </p>
                            <p className="text-xs text-red-600 mt-1">
                              Practice: {formatMetricValue(practiceMetrics.acutePct, 'percent1')} | National avg: {formatMetricValue(nationalMean, 'percent1')}
                            </p>
                            <div className="mt-2 h-3 bg-red-200 rounded-full overflow-hidden relative">
                              <div className="h-full bg-red-500 rounded-full" style={{ width: `${percentile || 0}%` }} />
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Inconsistent Mapping Percentile */}
                    <div className="p-4 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg border border-amber-200">
                      <p className="text-sm font-semibold text-amber-700 mb-2">Inconsistent Mapping % - National Percentile</p>
                      {(() => {
                        const percentile = calculatePercentile(practiceMetrics.inconsistentMappingPct, nationalMetricArrays.inconsistentMappingPct);
                        const nationalMean = nationalMetricArrays.inconsistentMappingPct?.length > 0
                          ? nationalMetricArrays.inconsistentMappingPct.reduce((a, b) => a + b, 0) / nationalMetricArrays.inconsistentMappingPct.length
                          : null;
                        return (
                          <div>
                            <p className="text-3xl font-bold text-amber-800">
                              {percentile !== null ? `${percentile}th` : 'N/A'}
                            </p>
                            <p className="text-xs text-amber-600 mt-1">
                              Practice: {formatMetricValue(practiceMetrics.inconsistentMappingPct, 'percent1')} | National avg: {formatMetricValue(nationalMean, 'percent1')}
                            </p>
                            <div className="mt-2 h-3 bg-amber-200 rounded-full overflow-hidden relative">
                              <div className="h-full bg-amber-500 rounded-full" style={{ width: `${percentile || 0}%` }} />
                            </div>
                            {percentile > 75 && (
                              <p className="text-xs text-amber-700 mt-2 font-medium">
                                High inconsistent mapping may indicate appointment book slots need reviewing against national category guidance.
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Acute per 1000 bar chart comparing to national distribution */}
                  <div className="mt-6">
                    <h4 className="text-sm font-semibold text-slate-600 mb-3">Acute Appointments per 1,000 Population - Distribution</h4>
                    <div className="h-48">
                      <Bar
                        data={{
                          labels: ['This Practice', 'National Average'],
                          datasets: [{
                            label: 'Acute per 1,000',
                            data: [
                              practiceMetrics.acutePer1000 || 0,
                              nationalMetricArrays.acutePer1000?.length > 0
                                ? nationalMetricArrays.acutePer1000.reduce((a, b) => a + b, 0) / nationalMetricArrays.acutePer1000.length
                                : 0,
                            ],
                            backgroundColor: ['#EF4444', '#94A3B8'],
                            borderRadius: 6,
                          }],
                        }}
                        options={{
                          ...commonOptions,
                          indexAxis: 'y',
                          scales: {
                            x: { beginAtZero: true },
                          },
                          plugins: {
                            legend: { display: false },
                          },
                        }}
                      />
                    </div>
                  </div>
                </Card>
              )}

              {/* Published measure trends - only plotted from the first month they exist */}
              {historicalData.some(d => d.hasUrgencyData) && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-2 flex items-center gap-2">
                    <TrendingUp size={18} className="text-green-600" />
                    Published Access Measure Trends
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    Months before {URGENCY_DATA_FIRST_MONTH} render as gaps because NHS England had not yet published these measures.
                  </p>
                  <div className="h-64">
                    <Line
                      data={{
                        labels: historicalTimelineData.map(d => d.month.replace(' 202', '\n202')),
                        datasets: [
                          {
                            label: 'Urgent same day %',
                            data: historicalTimelineData.map(d => d.urgentSameDayPct ?? null),
                            borderColor: '#EF4444',
                            backgroundColor: '#EF444433',
                            fill: false,
                            tension: 0.4,
                            spanGaps: false,
                          },
                          {
                            label: 'Non-urgent within 7 days %',
                            data: historicalTimelineData.map(d => d.nonUrgentWithin7DaysPct ?? null),
                            borderColor: '#10B981',
                            backgroundColor: '#10B98133',
                            fill: false,
                            tension: 0.4,
                            spanGaps: false,
                          },
                          {
                            label: 'Non-urgent within 14 days %',
                            data: historicalTimelineData.map(d => d.nonUrgentWithin14DaysPct ?? null),
                            borderColor: '#6366F1',
                            backgroundColor: '#6366F133',
                            fill: false,
                            tension: 0.4,
                            spanGaps: false,
                          },
                        ],
                      }}
                      options={{
                        ...commonOptions,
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
              )}

              {/* Category mix trends */}
              {historicalData.length >= 2 && (
                <Card>
                  <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <TrendingUp size={18} className="text-purple-600" />
                    National Category Mix Trends
                  </h3>
                  <div className="h-64">
                    <Line
                      data={{
                        labels: historicalTimelineData.map(d => d.month.replace(' 202', '\n202')),
                        datasets: [
                          {
                            label: 'Acute %',
                            data: historicalTimelineData.map(d => d.acutePct ?? null),
                            borderColor: '#EF4444',
                            backgroundColor: '#EF444433',
                            fill: true,
                            tension: 0.4,
                          },
                          {
                            label: 'Routine %',
                            data: historicalTimelineData.map(d => d.routinePct ?? null),
                            borderColor: '#3B82F6',
                            backgroundColor: '#3B82F633',
                            fill: true,
                            tension: 0.4,
                          },
                          {
                            label: 'Inconsistent Mapping %',
                            data: historicalTimelineData.map(d => d.inconsistentMappingPct ?? null),
                            borderColor: '#F59E0B',
                            borderDash: [5, 5],
                            fill: false,
                            tension: 0.4,
                          },
                        ],
                      }}
                      options={{
                        ...commonOptions,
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
              )}

            </>
          )}

          {/* BOOKING WAITS SUB-TAB */}
          {appointmentSubTab === 'booking' && (
            <>
              <Card>
                <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                  <Clock size={18} className="text-cyan-600" />
                  Booking Wait Times Distribution
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Booking wait times do not only indicate appointment availability but could also be influenced by patient choice if a practice has more appointments available.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <div className="p-4 bg-green-50 rounded-lg border border-green-100">
                    <p className="text-sm text-green-600 font-medium">Same Day</p>
                    <p className="text-3xl font-bold text-green-800">{formatMetricValue(practiceMetrics.sameDayPct, 'percent1')}</p>
                  </div>
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
                    <p className="text-sm text-blue-600 font-medium">1-7 Days</p>
                    <p className="text-3xl font-bold text-blue-800">{formatMetricValue(practiceMetrics.oneToSevenDaysPct, 'percent1')}</p>
                  </div>
                  <div className="p-4 bg-amber-50 rounded-lg border border-amber-100">
                    <p className="text-sm text-amber-600 font-medium">8-14 Days</p>
                    <p className="text-3xl font-bold text-amber-800">{formatMetricValue(practiceMetrics.eightToFourteenDaysPct, 'percent1')}</p>
                  </div>
                  <div className="p-4 bg-red-50 rounded-lg border border-red-100">
                    <p className="text-sm text-red-600 font-medium">15+ Days</p>
                    <p className="text-3xl font-bold text-red-800">{formatMetricValue(practiceMetrics.fifteenPlusDaysPct, 'percent1')}</p>
                  </div>
                </div>
                <div className="h-64">
                  <Bar
                    data={{
                      labels: ['Same Day', '1-7 Days', '8-14 Days', '15-21 Days', '22-28 Days', '28+ Days'],
                      datasets: [{
                        label: 'Appointments %',
                        data: [
                          practiceMetrics.sameDayPct || 0,
                          practiceMetrics.oneToSevenDaysPct || 0,
                          practiceMetrics.eightToFourteenDaysPct || 0,
                          practiceMetrics.fifteenToTwentyOneDaysPct || 0,
                          practiceMetrics.twentyTwoToTwentyEightDaysPct || 0,
                          practiceMetrics.twentyEightPlusDaysPct || 0,
                        ],
                        backgroundColor: [
                          '#10B981', '#3B82F6', '#F59E0B', '#EF4444', '#DC2626', '#991B1B'
                        ],
                      }],
                    }}
                    options={{
                      ...commonOptions,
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
            </>
          )}

          {/* LEADERBOARDS SUB-TAB */}
          {appointmentSubTab === 'leaderboards' && (
            <>
              <Card>
                <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
                  <Trophy size={18} className="text-amber-500" />
                  {isPcnSelected ? 'PCN Rankings' : 'Practice Rankings'}
                </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 bg-gradient-to-br from-amber-50 to-orange-50 rounded-lg border border-amber-200">
                      <p className="text-sm text-amber-700 font-medium mb-1">National Ranking</p>
                      <p className="text-4xl font-bold text-amber-600">
                        #{practiceMetrics.nationalRank || 'N/A'}
                      </p>
                    <p className="text-xs text-amber-600">
                      out of {practiceMetrics.totalPractices?.toLocaleString() || 'N/A'} {isPcnSelected ? 'PCNs' : 'practices'}
                    </p>
                  </div>
                  <div className="p-4 bg-gradient-to-br from-blue-50 to-indigo-50 rounded-lg border border-blue-200">
                    <p className="text-sm text-blue-700 font-medium mb-1">ICB Ranking</p>
                    <p className="text-4xl font-bold text-blue-600">
                      #{practiceMetrics.icbRank || 'N/A'}
                    </p>
                    <p className="text-xs text-blue-600">
                      {practiceMetrics.icbPracticeCount ? `of ${practiceMetrics.icbPracticeCount.toLocaleString()} in ` : 'in '}{practiceMetrics.icbName || 'Unknown ICB'}
                    </p>
                  </div>
                    {!isPcnSelected && (
                    <div className="p-4 bg-gradient-to-br from-green-50 to-green-100 rounded-lg border border-green-200">
                      <p className="text-sm text-green-700 font-medium mb-1">PCN Ranking</p>
                      <p className="text-4xl font-bold text-green-600">
                        #{practiceMetrics.pcnRank || 'N/A'}
                      </p>
                      <p className="text-xs text-green-600">
                        in {selectedEntityForMonth.pcnName || 'Unknown PCN'}
                      </p>
                    </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                    <div className="p-4 bg-gradient-to-br from-purple-50 to-fuchsia-50 rounded-lg border border-purple-200">
                      <p className="text-sm text-purple-700 font-medium mb-1">National GP+OC Ranking</p>
                      <p className="text-4xl font-bold text-purple-600">
                        #{practiceMetrics.gpOcNationalRank || 'N/A'}
                      </p>
                      <p className="text-xs text-purple-600">
                        out of {practiceMetrics.gpOcTotalPractices?.toLocaleString() || 'N/A'} {isPcnSelected ? 'PCNs' : 'practices'}
                      </p>
                    </div>
                    <div className="p-4 bg-gradient-to-br from-indigo-50 to-violet-50 rounded-lg border border-indigo-200">
                      <p className="text-sm text-indigo-700 font-medium mb-1">ICB GP+OC Ranking</p>
                      <p className="text-4xl font-bold text-indigo-600">
                        #{practiceMetrics.gpOcIcbRank || 'N/A'}
                      </p>
                      <p className="text-xs text-indigo-600">
                        {practiceMetrics.gpOcIcbPracticeCount ? `of ${practiceMetrics.gpOcIcbPracticeCount.toLocaleString()} in ` : 'in '}{practiceMetrics.icbName || 'Unknown ICB'}
                      </p>
                    </div>
                    {!isPcnSelected && (
                    <div className="p-4 bg-gradient-to-br from-emerald-50 to-teal-50 rounded-lg border border-emerald-200">
                      <p className="text-sm text-emerald-700 font-medium mb-1">PCN GP+OC Ranking</p>
                      <p className="text-4xl font-bold text-emerald-600">
                        #{practiceMetrics.gpOcPcnRank || 'N/A'}
                      </p>
                      <p className="text-xs text-emerald-600">
                        in {selectedEntityForMonth.pcnName || 'Unknown PCN'}
                      </p>
                    </div>
                    )}
                  </div>
                </Card>

              <p className="text-sm text-slate-500 text-center mb-4">
                Rankings are based on GP Appts/Day % and GP+OC/Day % metrics. Higher access rates contribute to better rankings.
              </p>

              {isPcnSelected && pcnMemberRows.length > 0 && (
                <PcnMemberBreakdown rows={pcnMemberRows} />
              )}

              {practiceMetrics.rankedByGpApptPerDay?.length > 0 && (
                <PracticeCentricLeaderboard
                  title={isPcnSelected ? 'PCNs by GP Appts/Day %' : 'Practices by GP Appts/Day %'}
                  rankedItems={practiceMetrics.rankedByGpApptPerDay}
                  selectedOdsCode={selectedPractice.odsCode}
                  colorTheme="blue"
                  columns={[
                    { key: 'practice', header: isPcnSelected ? 'PCN' : 'Practice', render: (p) => (<><div className="font-medium">{p.gpName}</div>{!isPcnSelected && <div className="text-xs text-slate-500">{p.odsCode}</div>}</>), truncate: true },
                    ...(isPcnSelected ? [] : [{ key: 'pcnName', header: 'PCN', render: (p) => <span className="text-xs text-slate-600">{p.pcnName}</span> }]),
                    { key: 'listSize', header: 'List Size', align: 'right', render: (p) => p.listSize.toLocaleString() },
                    { key: 'gpApptPerDayPct', header: 'GP Appts/Day %', align: 'right', render: (p) => <span className="text-blue-600 font-medium">{p.gpApptPerDayPct.toFixed(2)}%</span> },
                  ]}
                />
              )}

              {practiceMetrics.rankedByGpOcPerDay?.length > 0 && (
                <PracticeCentricLeaderboard
                  title={isPcnSelected ? 'PCNs by GP+OC/Day %' : 'Practices by GP+OC/Day %'}
                  rankedItems={practiceMetrics.rankedByGpOcPerDay}
                  selectedOdsCode={selectedPractice.odsCode}
                  colorTheme="indigo"
                  columns={[
                    { key: 'practice', header: isPcnSelected ? 'PCN' : 'Practice', render: (p) => (<><div className="font-medium">{p.gpName}</div>{!isPcnSelected && <div className="text-xs text-slate-500">{p.odsCode}</div>}</>), truncate: true },
                    ...(isPcnSelected ? [] : [{ key: 'pcnName', header: 'PCN', render: (p) => <span className="text-xs text-slate-600">{p.pcnName}</span> }]),
                    { key: 'listSize', header: 'List Size', align: 'right', render: (p) => p.listSize.toLocaleString() },
                    { key: 'gpApptOrOCPerDayPct', header: 'GP+OC/Day %', align: 'right', render: (p) => <span className="text-indigo-600 font-medium">{p.gpApptOrOCPerDayPct.toFixed(2)}%</span> },
                  ]}
                />
              )}
            </>
          )}

          {/* Data Availability Notice */}
          {(!practiceMetrics.hasTelephonyData || !practiceMetrics.hasOCData) && (
            <Card className="bg-amber-50 border-amber-200">
              <div className="flex items-start gap-3">
                <Info className="text-amber-600 flex-shrink-0" size={20} />
                <div>
                  <h4 className="font-medium text-amber-800">Limited Data Availability</h4>
                  <ul className="text-sm text-amber-700 mt-1 space-y-1">
                    {!practiceMetrics.hasTelephonyData && (
                      <li>• {isPcnSelected && practiceMetrics.hasAnyTelephonyData
                        ? `Telephony covers ${practiceMetrics.telephonyCoveragePct.toFixed(0)}% of member practices; per-population and combined comparisons are withheld`
                        : `Telephony data only available for ${telephonyAvailabilityRange}`}</li>
                    )}
                    {!practiceMetrics.hasOCData && (
                      <li>• {isPcnSelected && practiceMetrics.hasAnyOCData
                        ? `Online consultation data covers ${practiceMetrics.ocCoveragePct.toFixed(0)}% of member practices; per-population and combined comparisons are withheld`
                        : 'Online consultation data not available for this practice'}</li>
                    )}
                  </ul>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ========================================
          ANALYSIS TAB (AI-Generated)
          ======================================== */}
      {activeSubTab === 'analysis' && selectedPractice && aiReport && (
        <Suspense fallback={<Card><p role="status" className="text-slate-600">Loading analysis report…</p></Card>}>
          <NationalAnalysisReport
            text={aiReport}
            practiceName={selectedEntityForMonth.gpName}
            odsCode={selectedEntityForMonth.odsCode}
            generatedAt={savedAnalysis?.generatedAt}
            analysisMonth={savedAnalysis?.month}
            metricMonth={selectedMonth}
            metrics={practiceMetrics}
            nationalArrays={nationalMetricArrays}
            workforceMetrics={analysisWorkforceMetrics}
            entityType={isPcnSelected ? 'pcn' : 'practice'}
            comparison={analysisInsights?.changes || null}
            onOpenMetric={handleOpenMetric}
            previousMonth={previousAnalysis?.month || null}
            onOpenPrevious={previousAnalysis ? () => {
              setShowPreviousAnalysis(true);
              trackEvent('caip_previous_analysis_opened', { ods_code: selectedPractice.odsCode, source: 'report' });
            } : undefined}
            isStale={isAnalysisStale}
            isMinimized={isAiMinimized}
            onToggleMinimized={() => setIsAiMinimized(!isAiMinimized)}
            onCopy={async () => {
              try {
                await navigator.clipboard.writeText(aiReport);
                setToast({ type: 'success', message: 'Analysis copied to clipboard' });
              } catch {
                setToast({ type: 'error', message: 'Could not copy the analysis. Please try again.' });
              }
            }}
            onEmail={savedAnalysis ? () => setShowEmailModal(true) : undefined}
            onSchedule={scheduleOdsCode ? () => {
              setShowScheduleModal(true);
              trackEvent('caip_schedule_opened', { ods_code: scheduleOdsCode, source: 'report' });
            } : undefined}
          />
        </Suspense>
      )}

      {/* ========================================
          TRENDS TAB
          ======================================== */}
      {activeSubTab === 'trends' && selectedPractice && (() => {
        if (historicalLoading) {
          return (
            <Card className="text-center py-12">
              <Loader2 className="mx-auto text-blue-500 animate-spin mb-4" size={40} />
              <p className="text-slate-500">
                Loading compact history
                {historicalProgress.total > 0
                  ? ` (${historicalProgress.completed}/${historicalProgress.total})`
                  : ''}...
              </p>
            </Card>
          );
        }

        if (!historicalData || historicalData.length < 2) {
          return (
            <div className="space-y-6">
              <Card className="bg-blue-50 border-blue-200">
                <div className="flex items-center gap-3">
                  <Activity className="text-blue-600" size={24} />
                  <div>
                    <h3 className="font-bold text-blue-800">Trends Overview</h3>
                    <p className="text-sm text-blue-700">Key metric trends across all data sources</p>
                  </div>
                </div>
              </Card>
              <Card className="text-center py-12">
                <Activity className="mx-auto text-slate-300 mb-4" size={48} />
                <h3 className="text-xl font-bold text-slate-700 mb-2">Insufficient Data for Trends</h3>
                <p className="text-slate-500">
                  At least 2 months of data are needed. Currently have {historicalData?.length || 0} month(s).
                </p>
              </Card>
            </div>
          );
        }

        // Calculate changes for each metric
        const latest = historicalData[historicalData.length - 1];
        const previous = historicalData[historicalData.length - 2];
        const earliest = historicalData[0];

        const calcAbsChange = (curr, prev) => (curr != null && prev != null ? curr - prev : null);

        // Build trend metrics
        const trendMetrics = [
          {
            label: 'GP Appts / Day %',
            current: latest.gpApptPerDayPct,
            previous: previous.gpApptPerDayPct,
            change: calcAbsChange(latest.gpApptPerDayPct, previous.gpApptPerDayPct),
            overall: calcAbsChange(latest.gpApptPerDayPct, earliest.gpApptPerDayPct),
            series: historicalTimelineData.map(d => d.gpApptPerDayPct ?? null),
            format: v => v?.toFixed(2) + '%',
            color: '#2563eb',
            higherIsBetter: true,
          },
          {
            label: 'GP+OC / Day %',
            current: resolveGpAppointmentOrOcValue(latest),
            previous: resolveGpAppointmentOrOcValue(previous),
            change: calcAbsChange(resolveGpAppointmentOrOcValue(latest), resolveGpAppointmentOrOcValue(previous)),
            overall: calcAbsChange(resolveGpAppointmentOrOcValue(latest), resolveGpAppointmentOrOcValue(earliest)),
            series: historicalTimelineData.map(resolveGpAppointmentOrOcValue),
            format: v => v?.toFixed(2) + '%',
            color: '#4f46e5',
            higherIsBetter: true,
          },
          {
            label: 'DNA Rate',
            current: latest.dnaPct,
            previous: previous.dnaPct,
            change: calcAbsChange(latest.dnaPct, previous.dnaPct),
            overall: calcAbsChange(latest.dnaPct, earliest.dnaPct),
            series: historicalTimelineData.map(d => d.dnaPct ?? null),
            format: v => v?.toFixed(1) + '%',
            color: '#dc2626',
            higherIsBetter: false,
          },
          {
            label: 'Same Day %',
            current: latest.sameDayPct,
            previous: previous.sameDayPct,
            change: calcAbsChange(latest.sameDayPct, previous.sameDayPct),
            overall: calcAbsChange(latest.sameDayPct, earliest.sameDayPct),
            series: historicalTimelineData.map(d => d.sameDayPct ?? null),
            format: v => v?.toFixed(1) + '%',
            color: '#0d9488',
            higherIsBetter: true,
          },
          {
            label: 'Face-to-Face %',
            current: latest.faceToFacePct,
            previous: previous.faceToFacePct,
            change: calcAbsChange(latest.faceToFacePct, previous.faceToFacePct),
            overall: calcAbsChange(latest.faceToFacePct, earliest.faceToFacePct),
            series: historicalTimelineData.map(d => d.faceToFacePct ?? null),
            format: v => v?.toFixed(1) + '%',
            color: '#7c3aed',
            higherIsBetter: null, // Neutral
          },
        ];

        // Add the NHS England published urgency measures once they exist for the range
        if (historicalData.some(d => d.hasUrgencyData)) {
          trendMetrics.push(
            {
              label: 'Urgent Same Day %',
              current: latest.urgentSameDayPct,
              previous: previous.urgentSameDayPct,
              change: calcAbsChange(latest.urgentSameDayPct, previous.urgentSameDayPct),
              overall: calcAbsChange(latest.urgentSameDayPct, earliest.urgentSameDayPct),
              series: historicalTimelineData.map(d => d.urgentSameDayPct ?? null),
              format: v => (v != null ? v.toFixed(1) + '%' : 'N/A'),
              color: '#dc2626',
              higherIsBetter: true,
            },
            {
              label: 'Non-Urgent ≤7d %',
              current: latest.nonUrgentWithin7DaysPct,
              previous: previous.nonUrgentWithin7DaysPct,
              change: calcAbsChange(latest.nonUrgentWithin7DaysPct, previous.nonUrgentWithin7DaysPct),
              overall: calcAbsChange(latest.nonUrgentWithin7DaysPct, earliest.nonUrgentWithin7DaysPct),
              series: historicalTimelineData.map(d => d.nonUrgentWithin7DaysPct ?? null),
              format: v => (v != null ? v.toFixed(1) + '%' : 'N/A'),
              color: '#059669',
              higherIsBetter: true,
            },
            {
              label: 'Non-Urgent ≤14d %',
              current: latest.nonUrgentWithin14DaysPct,
              previous: previous.nonUrgentWithin14DaysPct,
              change: calcAbsChange(latest.nonUrgentWithin14DaysPct, previous.nonUrgentWithin14DaysPct),
              overall: calcAbsChange(latest.nonUrgentWithin14DaysPct, earliest.nonUrgentWithin14DaysPct),
              series: historicalTimelineData.map(d => d.nonUrgentWithin14DaysPct ?? null),
              format: v => (v != null ? v.toFixed(1) + '%' : 'N/A'),
              color: '#6366f1',
              higherIsBetter: true,
            },
          );
        }

        // Add telephony if available
        if (historicalData.some(d => d.reportedMissedCallPct != null)) {
          trendMetrics.push({
            label: `Missed Call %${telephonyCoverageNote}`,
            current: latest.reportedMissedCallPct,
            previous: previous.reportedMissedCallPct,
            change: latest.reportedMissedCallPct != null && previous.reportedMissedCallPct != null ? calcAbsChange(latest.reportedMissedCallPct, previous.reportedMissedCallPct) : null,
            overall: latest.reportedMissedCallPct != null && earliest.reportedMissedCallPct != null ? calcAbsChange(latest.reportedMissedCallPct, earliest.reportedMissedCallPct) : null,
            series: historicalTimelineData.map(d => d.reportedMissedCallPct ?? null),
            format: v => v != null ? v.toFixed(1) + '%' : 'N/A',
            color: '#d97706',
            higherIsBetter: false,
          });
        }

        // Add OC if available
        if (historicalData.some(d => d.hasOCData)) {
          const getOcRate = (d) => {
            const pop = d.population || d.listSize;
            return d.hasOCData && pop ? (d.ocSubmissions / pop) * 1000 : null;
          };
          const ocRates = historicalData.map(getOcRate);
          const ocTimelineRates = historicalTimelineData.map(getOcRate);
          const latestOcRate = ocRates[ocRates.length - 1];
          const prevOcRate = ocRates[ocRates.length - 2];
          const earliestOcRate = ocRates[0];
          trendMetrics.push({
            label: 'OC Rate / 1000',
            current: latestOcRate,
            previous: prevOcRate,
            change: latestOcRate != null && prevOcRate != null ? calcAbsChange(latestOcRate, prevOcRate) : null,
            overall: latestOcRate != null && earliestOcRate != null ? calcAbsChange(latestOcRate, earliestOcRate) : null,
            series: ocTimelineRates,
            format: v => v != null ? v.toFixed(1) : 'N/A',
            color: '#059669',
            higherIsBetter: true,
          });
        }

        // Find best improving and biggest concern
        const improving = trendMetrics
          .filter(m => m.overall != null && m.higherIsBetter !== null)
          .sort((a, b) => {
            const aScore = a.higherIsBetter ? a.overall : -a.overall;
            const bScore = b.higherIsBetter ? b.overall : -b.overall;
            return bScore - aScore;
          });
        const bestImproving = improving.length > 0 ? improving[0] : null;
        const biggestConcern = improving.length > 0 ? improving[improving.length - 1] : null;

        const trendLabels = historicalTimelineData.map(d => {
          const [mn, yr] = d.month.split(' ');
          return `${mn.substring(0,3)} ${yr.substring(2)}`;
        });

        // Mini sparkline options
        const miniSparkOpts = {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
          scales: { x: { display: false }, y: { display: false } },
          elements: { point: { radius: 0 } },
        };

        return (
          <div className="space-y-6">
            {/* Header */}
            <Card className="bg-gradient-to-r from-blue-100 via-indigo-100 to-purple-100 border-2 border-blue-300">
              <div className="text-center py-2">
                <h2 className="text-xl font-bold text-slate-800">Trends Overview</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Key metric trends over {historicalData.length} months ({trendLabels[0]} - {trendLabels[trendLabels.length - 1]})
                </p>
              </div>
            </Card>

            {/* Highlights Row */}
            {bestImproving && biggestConcern && bestImproving !== biggestConcern && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-green-300">
                  <div className="flex items-center gap-2 mb-1">
                    <ArrowUp className="text-green-600" size={18} />
                    <h4 className="text-sm font-bold text-green-800">Best Improving</h4>
                  </div>
                  <p className="text-lg font-bold text-green-700">{bestImproving.label}</p>
                  <p className="text-sm text-green-600">
                    {bestImproving.higherIsBetter ? '+' : ''}{bestImproving.overall > 0 ? '+' : ''}{bestImproving.overall?.toFixed(2)} over {historicalData.length} months
                  </p>
                </Card>
                <Card className="bg-gradient-to-br from-red-50 to-orange-50 border-red-300">
                  <div className="flex items-center gap-2 mb-1">
                    <ArrowDown className="text-red-600" size={18} />
                    <h4 className="text-sm font-bold text-red-800">Biggest Concern</h4>
                  </div>
                  <p className="text-lg font-bold text-red-700">{biggestConcern.label}</p>
                  <p className="text-sm text-red-600">
                    {biggestConcern.overall > 0 ? '+' : ''}{biggestConcern.overall?.toFixed(2)} over {historicalData.length} months
                  </p>
                </Card>
              </div>
            )}

            {/* Trend Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {trendMetrics.map((metric) => {
                const isPositive = metric.change != null && (metric.higherIsBetter ? metric.change > 0 : metric.change < 0);
                const isNegative = metric.change != null && (metric.higherIsBetter ? metric.change < 0 : metric.change > 0);

                return (
                  <Card key={metric.label} className="relative overflow-hidden">
                    <div className="flex items-center justify-between mb-1">
                      <h4 className="text-xs font-bold text-slate-600">{metric.label}</h4>
                      {metric.change != null && (
                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                          isPositive ? 'bg-green-100 text-green-700' :
                          isNegative ? 'bg-red-100 text-red-700' :
                          'bg-slate-100 text-slate-600'
                        }`}>
                          {metric.change > 0 ? '+' : ''}{metric.change.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <p className="text-xl font-bold" style={{ color: metric.color }}>
                      {metric.format(metric.current)}
                    </p>
                    <p className="text-xs text-slate-400 mb-2">
                      prev: {metric.format(metric.previous)}
                    </p>
                    {/* Mini sparkline */}
                    <div style={{ height: '40px' }}>
                      <Line
                        data={{
                          labels: trendLabels,
                          datasets: [{
                            data: metric.series,
                            borderColor: metric.color,
                            backgroundColor: metric.color + '20',
                            fill: true,
                            tension: 0.3,
                            borderWidth: 1.5,
                          }],
                        }}
                        options={miniSparkOpts}
                      />
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Full Trend Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* GP Appts/Day trend */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">GP Appointments / Day % Trend</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={{
                      labels: trendLabels,
                      datasets: [
                        {
                          label: 'GP Appts/Day %',
                          data: historicalTimelineData.map(d => d.gpApptPerDayPct ?? null),
                          borderColor: '#2563eb',
                          backgroundColor: '#2563eb20',
                          fill: true,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                        {
                          label: 'GP+OC/Day %',
                          data: historicalTimelineData.map(resolveGpAppointmentOrOcValue),
                          borderColor: '#4f46e5',
                          backgroundColor: '#4f46e520',
                          fill: false,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                          borderDash: [4, 2],
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
                      scales: {
                        x: { ticks: { font: { size: 10 } }, grid: { display: false } },
                        y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } },
                      },
                    }}
                  />
                </div>
              </Card>

              {/* DNA & Same Day trend */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">DNA Rate & Same Day Booking Trend</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={{
                      labels: trendLabels,
                      datasets: [
                        {
                          label: 'DNA %',
                          data: historicalTimelineData.map(d => d.dnaPct ?? null),
                          borderColor: '#dc2626',
                          backgroundColor: '#dc262620',
                          fill: true,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                        {
                          label: 'Same Day %',
                          data: historicalTimelineData.map(d => d.sameDayPct ?? null),
                          borderColor: '#0d9488',
                          backgroundColor: '#0d948820',
                          fill: false,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
                      scales: {
                        x: { ticks: { font: { size: 10 } }, grid: { display: false } },
                        y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } },
                      },
                    }}
                  />
                </div>
              </Card>

              {/* Appointment Mode trend */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Appointment Mode Mix Trend</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={{
                      labels: trendLabels,
                      datasets: [
                        {
                          label: 'Face-to-Face %',
                          data: historicalTimelineData.map(d => d.faceToFacePct ?? null),
                          borderColor: '#7c3aed',
                          fill: false,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                        {
                          label: 'Telephone %',
                          data: historicalTimelineData.map(d => d.telephonePct ?? null),
                          borderColor: '#0ea5e9',
                          fill: false,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                        {
                          label: 'Online/Video %',
                          data: historicalTimelineData.map(d => d.videoPct ?? null),
                          borderColor: '#10b981',
                          fill: false,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
                      scales: {
                        x: { ticks: { font: { size: 10 } }, grid: { display: false } },
                        y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } },
                      },
                    }}
                  />
                </div>
              </Card>

              {/* Missed Call % trend (if telephony available) */}
              {historicalData.some(d => d.reportedMissedCallPct != null) && (
                <Card>
                  <h3 className="text-sm font-bold text-slate-700 mb-3">Telephony Missed Call % Trend{telephonyCoverageNote}</h3>
                  <div style={{ height: '200px' }}>
                    <Line
                      data={{
                        labels: trendLabels,
                        datasets: [{
                          label: 'Missed Call %',
                          data: historicalTimelineData.map(d => d.reportedMissedCallPct ?? null),
                          borderColor: '#d97706',
                          backgroundColor: '#d9770620',
                          fill: true,
                          tension: 0.3,
                          pointRadius: 3,
                          borderWidth: 2,
                        }],
                      }}
                      options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                          x: { ticks: { font: { size: 10 } }, grid: { display: false } },
                          y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } },
                        },
                      }}
                    />
                  </div>
                </Card>
              )}
            </div>

            {/* Trend Summary Table */}
            <Card>
              <h3 className="text-sm font-bold text-slate-700 mb-3">Trend Summary</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b">
                      <th className="p-2 text-left text-slate-600">Metric</th>
                      <th className="p-2 text-right text-slate-600">Current</th>
                      <th className="p-2 text-right text-slate-600">Previous</th>
                      <th className="p-2 text-right text-slate-600">Monthly Change</th>
                      <th className="p-2 text-right text-slate-600">Overall Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trendMetrics.map((metric) => {
                      const isMonthPositive = metric.change != null && (metric.higherIsBetter ? metric.change > 0 : metric.change < 0);
                      const isMonthNegative = metric.change != null && (metric.higherIsBetter ? metric.change < 0 : metric.change > 0);
                      const isOverallPositive = metric.overall != null && (metric.higherIsBetter ? metric.overall > 0 : metric.overall < 0);
                      const isOverallNegative = metric.overall != null && (metric.higherIsBetter ? metric.overall < 0 : metric.overall > 0);

                      return (
                        <tr key={metric.label} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-2 font-medium text-slate-700">{metric.label}</td>
                          <td className="p-2 text-right font-medium" style={{ color: metric.color }}>{metric.format(metric.current)}</td>
                          <td className="p-2 text-right text-slate-500">{metric.format(metric.previous)}</td>
                          <td className={`p-2 text-right font-medium ${isMonthPositive ? 'text-green-600' : isMonthNegative ? 'text-red-600' : 'text-slate-500'}`}>
                            {metric.change != null ? `${metric.change > 0 ? '+' : ''}${metric.change.toFixed(2)}` : 'N/A'}
                          </td>
                          <td className={`p-2 text-right font-medium ${isOverallPositive ? 'text-green-600' : isOverallNegative ? 'text-red-600' : 'text-slate-500'}`}>
                            {metric.overall != null ? `${metric.overall > 0 ? '+' : ''}${metric.overall.toFixed(2)}` : 'N/A'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        );
      })()}

      {/* ========================================
          FORECASTING TAB
          ======================================== */}
      {activeSubTab === 'forecasting' && selectedPractice && (() => {
        if (historicalLoading) {
          return (
            <Card className="text-center py-12">
              <Loader2 className="mx-auto text-purple-500 animate-spin mb-4" size={40} />
              <p className="text-slate-500">
                Loading compact history
                {historicalProgress.total > 0
                  ? ` (${historicalProgress.completed}/${historicalProgress.total})`
                  : ''}...
              </p>
            </Card>
          );
        }

        // Need at least 3 data points for forecasting
        if (!historicalData || historicalData.length < 3) {
          return (
            <div className="space-y-6">
              <Card className="bg-purple-50 border-purple-200">
                <div className="flex items-center gap-3">
                  <TrendingUp className="text-purple-600" size={24} />
                  <div>
                    <h3 className="font-bold text-purple-800">Combined Demand Forecasting</h3>
                    <p className="text-sm text-purple-700">
                      Predictions based on historical appointment, telephony, and online consultation data
                    </p>
                  </div>
                </div>
              </Card>
              <Card className="text-center py-12">
                <TrendingUp className="mx-auto text-slate-300 mb-4" size={48} />
                <h3 className="text-xl font-bold text-slate-700 mb-2">Insufficient Data for Forecasting</h3>
                <p className="text-slate-500">
                  At least 3 months of historical data are needed. Currently have {historicalData?.length || 0} month(s).
                  <br />
                  Data will load automatically as more months become available.
                </p>
              </Card>
            </div>
          );
        }

        // Build forecasts for each metric (nulls excluded - metrics are null
        // when the source table or list size is missing for a month)
        const notNull = (v) => v != null && !Number.isNaN(v);
        const gpApptDayForecast = forecastValues(historicalData.map(d => d.gpApptPerDayPct).filter(notNull));
        const gpApptOcDayForecast = forecastValues(historicalData.map(resolveGpAppointmentOrOcValue).filter(notNull));
        const missedCallForecast = historicalData.some(d => d.reportedMissedCallPct != null)
          ? forecastValues(historicalData.map(d => d.reportedMissedCallPct).filter(notNull))
          : null;
        const ocRateForecast = historicalData.some(d => d.hasOCData)
          ? forecastValues(
              historicalData
                .filter(d => d.ocSubmissions > 0 && (d.population || d.listSize))
                .map(d => (d.ocSubmissions / (d.population || d.listSize)) * 1000)
            )
          : null;
        const dnaPctForecast = forecastValues(historicalData.map(d => d.dnaPct).filter(notNull));
        const sameDayPctForecast = forecastValues(historicalData.map(d => d.sameDayPct).filter(notNull));

        // Generate future month labels
        const lastMonth = historicalData[historicalData.length - 1].month;
        const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        const [lastMName, lastYStr] = lastMonth.split(' ');
        const lastMIdx = monthNames.indexOf(lastMName);
        const futureLabels = [];
        for (let i = 1; i <= 3; i++) {
          const mi = (lastMIdx + i) % 12;
          const yr = lastMIdx + i > 11 ? parseInt(lastYStr) + 1 : parseInt(lastYStr);
          futureLabels.push(`${monthNames[mi].substring(0,3)} ${String(yr).substring(2)}`);
        }
        const historicalLabels = historicalTimelineData.map(d => {
          const [mn, yr] = d.month.split(' ');
          return `${mn.substring(0,3)} ${yr.substring(2)}`;
        });
        const allLabels = [...historicalLabels, ...futureLabels];

        // Sparkline chart helper
        const buildSparkline = (historical, forecast, color, label) => ({
          labels: allLabels,
          datasets: [
            {
              label: label,
              data: [...historical, ...new Array(futureLabels.length).fill(null)],
              borderColor: color,
              backgroundColor: color + '20',
              fill: true,
              tension: 0.3,
              pointRadius: 2,
              borderWidth: 2,
            },
            {
              label: 'Forecast',
              data: [...new Array(historical.length - 1).fill(null), historical[historical.length - 1], ...forecast.forecasts.map(f => f.value)],
              borderColor: color,
              borderDash: [6, 3],
              backgroundColor: color + '10',
              fill: true,
              tension: 0.3,
              pointRadius: 3,
              pointStyle: 'triangle',
              borderWidth: 2,
            },
          ],
        });

        const sparklineOptions = {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } },
          scales: {
            x: { ticks: { font: { size: 10 } }, grid: { display: false } },
            y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } },
          },
        };

        const getTrendIcon = (trend) => {
          if (trend === 'increasing') return <ArrowUp className="text-green-600" size={18} />;
          if (trend === 'decreasing') return <ArrowDown className="text-red-600" size={18} />;
          return <span className="text-slate-400">--</span>;
        };

        // For missed calls, decreasing is good
        const getMissedCallTrendIcon = (trend) => {
          if (trend === 'decreasing') return <ArrowDown className="text-green-600" size={18} />;
          if (trend === 'increasing') return <ArrowUp className="text-red-600" size={18} />;
          return <span className="text-slate-400">--</span>;
        };

        return (
          <div className="space-y-6">
            {/* Header */}
            <Card className="bg-gradient-to-r from-purple-100 via-indigo-100 to-blue-100 border-2 border-purple-300">
              <div className="text-center py-2">
                <h2 className="text-xl font-bold text-slate-800">Combined Demand Forecasting</h2>
                <p className="text-sm text-slate-600 mt-1">
                  3-month predictions based on {historicalData.length} months of historical data across all data sources
                </p>
              </div>
            </Card>

            {/* Forecast Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* GP Appts/Day */}
              <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-bold text-blue-900">GP Appts / Day %</h4>
                  {getTrendIcon(gpApptDayForecast.trend)}
                </div>
                <p className="text-2xl font-bold text-blue-700">
                  {gpApptDayForecast.forecasts[0]?.value.toFixed(2)}%
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Next month forecast | R²: {(gpApptDayForecast.r2 * 100).toFixed(0)}%
                </p>
                <p className="text-xs text-slate-400 capitalize">Trend: {gpApptDayForecast.trend}</p>
              </Card>

              {/* GP+OC Appts/Day */}
              <Card className="bg-gradient-to-br from-indigo-50 to-white border-indigo-200">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-bold text-indigo-900">GP+OC / Day %</h4>
                  {getTrendIcon(gpApptOcDayForecast.trend)}
                </div>
                <p className="text-2xl font-bold text-indigo-700">
                  {gpApptOcDayForecast.forecasts[0]?.value.toFixed(2)}%
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Next month forecast | R²: {(gpApptOcDayForecast.r2 * 100).toFixed(0)}%
                </p>
                <p className="text-xs text-slate-400 capitalize">Trend: {gpApptOcDayForecast.trend}</p>
              </Card>

              {/* Missed Call % */}
              {missedCallForecast && missedCallForecast.forecasts.length > 0 && (
                <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-bold text-amber-900">Missed Call %</h4>
                    {getMissedCallTrendIcon(missedCallForecast.trend)}
                  </div>
                  <p className="text-2xl font-bold text-amber-700">
                    {missedCallForecast.forecasts[0]?.value.toFixed(1)}%
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Next month forecast | R²: {(missedCallForecast.r2 * 100).toFixed(0)}%{telephonyCoverageNote}
                  </p>
                  <p className="text-xs text-slate-400 capitalize">Trend: {missedCallForecast.trend}</p>
                </Card>
              )}

              {/* OC Rate per 1000 */}
              {ocRateForecast && ocRateForecast.forecasts.length > 0 && (
                <Card className="bg-gradient-to-br from-green-50 to-white border-green-200">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-bold text-green-900">OC Rate / 1000</h4>
                    {getTrendIcon(ocRateForecast.trend)}
                  </div>
                  <p className="text-2xl font-bold text-green-700">
                    {ocRateForecast.forecasts[0]?.value.toFixed(1)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Next month forecast | R²: {(ocRateForecast.r2 * 100).toFixed(0)}%
                  </p>
                  <p className="text-xs text-slate-400 capitalize">Trend: {ocRateForecast.trend}</p>
                </Card>
              )}

              {/* DNA Rate */}
              <Card className="bg-gradient-to-br from-red-50 to-white border-red-200">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-bold text-red-900">DNA Rate %</h4>
                  {getMissedCallTrendIcon(dnaPctForecast.trend)}
                </div>
                <p className="text-2xl font-bold text-red-700">
                  {dnaPctForecast.forecasts[0]?.value.toFixed(1)}%
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Next month forecast | R²: {(dnaPctForecast.r2 * 100).toFixed(0)}%
                </p>
                <p className="text-xs text-slate-400 capitalize">Trend: {dnaPctForecast.trend}</p>
              </Card>

              {/* Same Day Booking % */}
              <Card className="bg-gradient-to-br from-teal-50 to-white border-teal-200">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-bold text-teal-900">Same Day %</h4>
                  {getTrendIcon(sameDayPctForecast.trend)}
                </div>
                <p className="text-2xl font-bold text-teal-700">
                  {sameDayPctForecast.forecasts[0]?.value.toFixed(1)}%
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Next month forecast | R²: {(sameDayPctForecast.r2 * 100).toFixed(0)}%
                </p>
                <p className="text-xs text-slate-400 capitalize">Trend: {sameDayPctForecast.trend}</p>
              </Card>
            </div>

            {/* Forecast Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* GP Appts/Day Chart */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">GP Appointments / Day % Forecast</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={buildSparkline(
                      historicalTimelineData.map(d => d.gpApptPerDayPct ?? null),
                      gpApptDayForecast,
                      '#2563eb',
                      'GP Appts/Day %'
                    )}
                    options={sparklineOptions}
                  />
                </div>
              </Card>

              {/* GP+OC/Day Chart */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">GP + Medical OC / Day % Forecast</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={buildSparkline(
                      historicalTimelineData.map(resolveGpAppointmentOrOcValue),
                      gpApptOcDayForecast,
                      '#4f46e5',
                      'GP+OC/Day %'
                    )}
                    options={sparklineOptions}
                  />
                </div>
              </Card>

              {/* Missed Call % Chart */}
              {missedCallForecast && missedCallForecast.forecasts.length > 0 && (
                <Card>
                  <h3 className="text-sm font-bold text-slate-700 mb-3">Missed Call % Forecast</h3>
                  <div style={{ height: '200px' }}>
                    <Line
                      data={buildSparkline(
                        historicalTimelineData.map(d => d.missedCallPct ?? null),
                        missedCallForecast,
                        '#d97706',
                        'Missed Call %'
                      )}
                      options={sparklineOptions}
                    />
                  </div>
                </Card>
              )}

              {/* OC Rate Chart */}
              {ocRateForecast && ocRateForecast.forecasts.length > 0 && (
                <Card>
                  <h3 className="text-sm font-bold text-slate-700 mb-3">Online Consultations Rate / 1000 Forecast</h3>
                  <div style={{ height: '200px' }}>
                    <Line
                      data={buildSparkline(
                        historicalTimelineData.map(d => (
                          d.ocSubmissions > 0 && (d.population || d.listSize)
                            ? (d.ocSubmissions / (d.population || d.listSize)) * 1000
                            : null
                        )),
                        ocRateForecast,
                        '#059669',
                        'OC/1000'
                      )}
                      options={sparklineOptions}
                    />
                  </div>
                </Card>
              )}

              {/* DNA Rate Chart */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">DNA Rate % Forecast</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={buildSparkline(
                      historicalTimelineData.map(d => d.dnaPct ?? null),
                      dnaPctForecast,
                      '#dc2626',
                      'DNA %'
                    )}
                    options={sparklineOptions}
                  />
                </div>
              </Card>

              {/* Same Day % Chart */}
              <Card>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Same Day Booking % Forecast</h3>
                <div style={{ height: '200px' }}>
                  <Line
                    data={buildSparkline(
                      historicalTimelineData.map(d => d.sameDayPct ?? null),
                      sameDayPctForecast,
                      '#0d9488',
                      'Same Day %'
                    )}
                    options={sparklineOptions}
                  />
                </div>
              </Card>
            </div>

            {/* 3-Month Forecast Table */}
            <Card>
              <h3 className="text-sm font-bold text-slate-700 mb-3">3-Month Forecast Details</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b">
                      <th className="p-2 text-left text-slate-600">Month</th>
                      <th className="p-2 text-right text-blue-600">GP/Day %</th>
                      <th className="p-2 text-right text-indigo-600">GP+OC/Day %</th>
                      {missedCallForecast && <th className="p-2 text-right text-amber-600">Missed %</th>}
                      {ocRateForecast && <th className="p-2 text-right text-green-600">OC/1000</th>}
                      <th className="p-2 text-right text-red-600">DNA %</th>
                      <th className="p-2 text-right text-teal-600">Same Day %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {futureLabels.map((label, idx) => (
                      <tr key={label} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-2 font-medium text-slate-700">{label}</td>
                        <td className="p-2 text-right text-blue-700 font-medium">{gpApptDayForecast.forecasts[idx]?.value.toFixed(2)}%</td>
                        <td className="p-2 text-right text-indigo-700 font-medium">{gpApptOcDayForecast.forecasts[idx]?.value.toFixed(2)}%</td>
                        {missedCallForecast && <td className="p-2 text-right text-amber-700 font-medium">{missedCallForecast.forecasts[idx]?.value.toFixed(1)}%</td>}
                        {ocRateForecast && <td className="p-2 text-right text-green-700 font-medium">{ocRateForecast.forecasts[idx]?.value.toFixed(1)}</td>}
                        <td className="p-2 text-right text-red-700 font-medium">{dnaPctForecast.forecasts[idx]?.value.toFixed(1)}%</td>
                        <td className="p-2 text-right text-teal-700 font-medium">{sameDayPctForecast.forecasts[idx]?.value.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-400 mt-3">
                Forecasts use linear regression on available historical data. R² indicates prediction confidence (higher = more reliable).
              </p>
            </Card>

            {/* About this data */}
            <Card className="bg-slate-50 border-slate-200">
              <div className="flex items-start gap-3">
                <Info className="text-slate-400 mt-0.5 flex-shrink-0" size={16} />
                <div className="text-xs text-slate-500 space-y-1">
                  <p><strong>About forecasting:</strong> Predictions are generated using linear regression on historical monthly data. The R² value indicates how well the trend line fits the historical data - higher values suggest more reliable predictions.</p>
                  <p>Forecasts should be used as directional indicators, not precise predictions. Seasonal patterns, policy changes, and external factors may cause actual values to differ significantly.</p>
                </div>
              </div>
            </Card>
          </div>
        );
      })()}

      {/* ========================================
          COMPARE TAB
          ======================================== */}
      {activeSubTab === 'compare' && (
        <div className="space-y-6">
          <Card className="bg-orange-50 border-orange-200">
            <div className="flex items-center gap-3">
              <Users className="text-orange-600" size={24} />
              <div>
                <h3 className="font-bold text-orange-800">Practice &amp; PCN Comparison</h3>
                <p className="text-sm text-orange-700">
                  Compare practices or whole PCNs side-by-side. Use “Add PCN (aggregate)” to compare networks.
                </p>
              </div>
            </div>
          </Card>

          {/* Add Practices Section */}
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h4 className="font-bold text-slate-700">Add Practices to Compare</h4>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {selectedPractice && !isPcnSelected && appointmentData[selectedMonth]?.practices && (
                  <button
                    onClick={() => {
                      const similar = findSimilarPractices(
                        selectedEntityForMonth,
                        appointmentData[selectedMonth].practices,
                        5
                      );
                      if (similar.length > 0) {
                        setComparePractices([selectedEntityForMonth, ...similar]);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-orange-700 bg-orange-50 border border-orange-200 rounded-lg hover:bg-orange-100 flex items-center gap-1.5"
                  >
                    <Users size={14} />
                    Compare to Similar Size
                  </button>
                )}
                {selectedPractice && !isPcnSelected && selectedEntityForMonth.pcnCode && appointmentData[selectedMonth]?.practices && (
                  <button
                    onClick={() => {
                      const members = appointmentData[selectedMonth].practices.filter(
                        p => p.pcnCode && p.pcnCode === selectedEntityForMonth.pcnCode
                      );
                      if (members.length > 0) {
                        // Put the selected practice first for easy reference
                        const ordered = [
                          ...members.filter(p => p.odsCode === selectedPractice.odsCode),
                          ...members.filter(p => p.odsCode !== selectedPractice.odsCode),
                        ];
                        setComparePractices(ordered);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 flex items-center gap-1.5"
                    title="Compare every practice in this practice's PCN"
                  >
                    <Users size={14} />
                    Compare with PCN practices
                  </button>
                )}
                {isPcnSelected && selectedEntityForMonth.subICBCode && (
                  <button
                    onClick={() => {
                      const icbPcns = pcnAggregates
                        .filter(r => r.subICBCode === selectedEntityForMonth.subICBCode)
                        .sort((a, b) => (b.listSize || 0) - (a.listSize || 0));
                      const ordered = [
                        ...icbPcns.filter(r => r.pcnCode === selectedEntityForMonth.pcnCode),
                        ...icbPcns.filter(r => r.pcnCode !== selectedEntityForMonth.pcnCode),
                      ];
                      if (ordered.length > 0) setComparePractices(ordered);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-violet-700 bg-violet-50 border border-violet-200 rounded-lg hover:bg-violet-100 flex items-center gap-1.5"
                    title="Compare this PCN with every other PCN in its ICB"
                  >
                    <Users size={14} />
                    Compare PCNs in ICB
                  </button>
                )}
                <button
                  onClick={() => setComparePractices([])}
                  className="text-xs font-medium text-slate-600 hover:text-slate-800"
                  disabled={comparePractices.length === 0}
                >
                  Clear All
                </button>
              </div>
            </div>

            <div className="flex gap-2 mb-4">
              <input
                type="text"
                placeholder="Search by practice, ODS code, or PCN..."
                value={compareSearchQuery}
                onChange={(e) => {
                  setCompareSearchQuery(e.target.value);
                  if (e.target.value.length >= 2 && appointmentData[selectedMonth]) {
                    const results = searchAppointmentPractices(appointmentData[selectedMonth], e.target.value, 10);
                    setCompareSearchResults(results.filter(
                      r => !comparePractices.some(cp => cp.odsCode === r.odsCode)
                    ));
                  } else {
                    setCompareSearchResults([]);
                  }
                }}
                className="flex-1 px-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
              />
            </div>

            {comparePcnResults.length > 0 && (
              <div className="mb-4 border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                  PCN Matches
                </div>
                {comparePcnResults.map(pcn => (
                  <div
                    key={`${pcn.pcnCode}-${pcn.pcnName}`}
                    className="flex items-center justify-between px-3 py-2 border-t border-slate-100"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-700">{pcn.pcnName || 'Unknown PCN'}</p>
                      <p className="text-xs text-slate-500">{pcn.pcnCode || 'No PCN code'} • {pcn.count} practices</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          const members = appointmentData[selectedMonth]?.practices?.filter(
                            p => p.pcnCode === pcn.pcnCode && p.pcnName === pcn.pcnName
                          ) || [];
                          const aggregate = aggregateAppointmentRecord(members, {
                            pcnCode: pcn.pcnCode,
                            pcnName: pcn.pcnName,
                            subICBCode: members[0]?.subICBCode,
                            subICBName: members[0]?.subICBName,
                          });
                          if (aggregate) addPracticesToCompare([aggregate]);
                          setCompareSearchQuery('');
                          setCompareSearchResults([]);
                        }}
                        className="px-3 py-1 text-xs font-medium text-white bg-violet-600 rounded-md hover:bg-violet-700"
                        title="Add the whole PCN as a single aggregated row"
                      >
                        Add PCN (aggregate)
                      </button>
                      <button
                        onClick={() => {
                          const pcnPractices = appointmentData[selectedMonth]?.practices?.filter(
                            p => p.pcnCode === pcn.pcnCode && p.pcnName === pcn.pcnName
                          ) || [];
                          addPracticesToCompare(pcnPractices);
                          setCompareSearchQuery('');
                          setCompareSearchResults([]);
                        }}
                        className="px-3 py-1 text-xs font-medium text-orange-700 border border-orange-200 rounded-md hover:bg-orange-50"
                        title="Add each member practice as its own row"
                      >
                        Add practices
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Search Results for Compare */}
            {compareSearchResults.length > 0 && (
              <div className="mb-4 border border-slate-200 rounded-lg max-h-48 overflow-y-auto">
                {compareSearchResults.map(practice => (
                  <button
                    key={practice.odsCode}
                    onClick={() => {
                      addPracticesToCompare([practice]);
                      setCompareSearchQuery('');
                      setCompareSearchResults([]);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-orange-50 transition-colors border-b border-slate-100 last:border-0 disabled:opacity-50"
                  >
                    <span className="font-medium">{practice.gpName}</span>
                    <span className="text-sm text-slate-500 ml-2">({practice.odsCode})</span>
                  </button>
                ))}
              </div>
            )}

            {/* Selected Practices Table */}
            {comparePractices.length > 0 && (
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left p-2 pl-3 font-semibold text-slate-600 w-8"></th>
                      <th className="text-left p-2 font-semibold text-slate-600">Practice</th>
                      <th className="text-right p-2 font-semibold text-slate-600">List Size</th>
                      <th className="text-left p-2 font-semibold text-slate-600">PCN</th>
                      <th className="text-left p-2 font-semibold text-slate-600">ICB</th>
                      <th className="p-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparePractices.map((practice, index) => (
                      <tr key={practice.odsCode} className="border-b border-slate-100">
                        <td className="p-2 pl-3">
                          <div
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: COMPARISON_COLORS[index % COMPARISON_COLORS.length] }}
                          />
                        </td>
                        <td className="p-2">
                          <div className="font-medium text-slate-800 flex items-center gap-1.5">
                            {practice.isPcnAggregate && (
                              <span className="px-1 py-0.5 rounded text-[9px] font-bold bg-violet-100 text-violet-700">PCN</span>
                            )}
                            {practice.gpName}
                          </div>
                          <div className="text-xs text-slate-400">
                            {practice.isPcnAggregate ? `${practice.memberCount} practices` : practice.odsCode}
                          </div>
                        </td>
                        <td className="p-2 text-right text-slate-700">{(practice.listSize || 0).toLocaleString()}</td>
                        <td className="p-2 text-slate-600 text-xs">{practice.pcnName || '—'}</td>
                        <td className="p-2 text-slate-600 text-xs max-w-[150px] truncate">{practice.subICBName || practice.icbName || '—'}</td>
                        <td className="p-2">
                          <button
                            onClick={() => setComparePractices(comparePractices.filter(p => p.odsCode !== practice.odsCode))}
                            className="text-slate-400 hover:text-slate-600"
                          >
                            <X size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {comparePractices.length === 0 && (
              <p className="text-sm text-slate-500 text-center py-4">
                No practices added yet. Search and add practices to compare.
              </p>
            )}
          </Card>

          {/* Comparison View */}
          {comparePractices.length >= 2 && (
            <>
            <Card>
              <h4 className="font-bold text-slate-700 mb-4">Demand & Capacity Comparison</h4>

              {/* Comparison Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'practice',
                            direction: prev.key === 'practice' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="flex items-center gap-1 text-left font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Practice
                          {compareSort.key === 'practice' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'gpDayPct',
                            direction: prev.key === 'gpDayPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          GP/Day %
                          {compareSort.key === 'gpDayPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'gpOcDayPct',
                            direction: prev.key === 'gpOcDayPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          GP+OC/Day %
                          {compareSort.key === 'gpOcDayPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'gpOcPer1000',
                            direction: prev.key === 'gpOcPer1000' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          GP+OC/1000
                          {compareSort.key === 'gpOcPer1000' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'dnaPct',
                            direction: prev.key === 'dnaPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          DNA %
                          {compareSort.key === 'dnaPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'sameDayPct',
                            direction: prev.key === 'sameDayPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Same Day %
                          {compareSort.key === 'sameDayPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right" title={`Clinically urgent appointments dealt with on the day of booking. Target ${URGENT_SAME_DAY_TARGET_PCT}%. Available from ${URGENCY_DATA_FIRST_MONTH}`}>
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'urgentSameDayPct',
                            direction: prev.key === 'urgentSameDayPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Urgent Same Day %
                          {compareSort.key === 'urgentSameDayPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right" title="Non-urgent appointments dealt with within 14 days of booking (NHS England published measure, June 2026 onwards)">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'nonUrgentWithin14DaysPct',
                            direction: prev.key === 'nonUrgentWithin14DaysPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Non-Urgent ≤14d %
                          {compareSort.key === 'nonUrgentWithin14DaysPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'f2fPct',
                            direction: prev.key === 'f2fPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          F2F %
                          {compareSort.key === 'f2fPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'gpApptsPerCall',
                            direction: prev.key === 'gpApptsPerCall' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          GP Appts/Demand
                          {compareSort.key === 'gpApptsPerCall' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'missedCallPct',
                            direction: prev.key === 'missedCallPct' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Missed Call %
                          {compareSort.key === 'missedCallPct' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'ocRatePer1000',
                            direction: prev.key === 'ocRatePer1000' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          OC/1000
                          {compareSort.key === 'ocRatePer1000' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-right">
                        <button
                          onClick={() => setCompareSort(prev => ({
                            key: 'clinicalOcPer1000',
                            direction: prev.key === 'clinicalOcPer1000' && prev.direction === 'asc' ? 'desc' : 'asc',
                          }))}
                          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Clinical OC/1000
                          {compareSort.key === 'clinicalOcPer1000' && (
                            compareSort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          )}
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedCompareRows.map((row) => {
                      const metrics = row.metrics;
                      const oc = row.oc;
                      return (
                        <tr key={row.practice.odsCode} className="border-b">
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <div
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: row.color }}
                              />
                              <span className="font-medium">{row.practice.gpName}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.gpApptPerDayPct, 'percent2')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.gpApptOrOCPerDayPct, 'percent2')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.gpApptOrOCPer1000, 'decimal1')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.dnaPct, 'percent1')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.sameDayPct, 'percent1')}
                          </td>
                          <td className={`px-3 py-2 text-right font-medium ${urgentSameDayStanding(metrics?.urgentSameDayPct).text}`}>
                            {formatMetricValue(metrics?.urgentSameDayPct, 'percent1')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.nonUrgentWithin14DaysPct, 'percent1')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.faceToFacePct, 'percent1')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {metrics?.hasTelephonyData
                              ? formatMetricValue(metrics?.gpApptsPerCall, 'decimal2')
                              : 'N/A'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMetricValue(metrics?.reportedMissedCallPct, 'percent1')}
                            {metrics?.hasAnyTelephonyData && !metrics.hasTelephonyData && (
                              <span className="block text-[10px] font-normal text-amber-700">{coverageLabel(coverageOf(row.telephony, row.memberCount))}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {oc && oc.ratePer1000 !== undefined ? oc.ratePer1000.toFixed(1) : 'N/A'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {oc && oc.clinicalPer1000 !== undefined ? oc.clinicalPer1000.toFixed(1) : 'N/A'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {compareTrendsLoading && compareTrendMonths.length >= 2 && (
                <Card className="mt-6 text-center py-6 bg-blue-50 border-blue-200">
                  <Loader2 className="mx-auto text-blue-500 animate-spin mb-2" size={24} />
                  <p className="text-sm text-blue-700">
                    Loading compact comparison history for {comparePractices.length}{' '}
                    {comparePractices.length === 1 ? 'entity' : 'entities'}...
                  </p>
                </Card>
              )}

              {!compareTrendsLoading && compareTrendGaps.length > 0 && (
                <Card className="mt-6 bg-amber-50 border-amber-200">
                  <div className="flex items-start gap-3">
                    <Info className="text-amber-600 shrink-0 mt-0.5" size={18} />
                    <div className="flex-1">
                      <p className="text-sm text-amber-700">
                        {compareTrendGaps.length} comparison point
                        {compareTrendGaps.length === 1 ? '' : 's'} could not be loaded. Charts show gaps for
                        affected entity-month combinations; selected-month table rows remain available.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCompareTrendRetry(value => value + 1);
                          setSupplementalRetry(value => value + 1);
                        }}
                        className="mt-3 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
                      >
                        Retry missing points
                      </button>
                    </div>
                  </div>
                </Card>
              )}

              {!compareTrendsLoading && compareTrendMonths.length >= 2 && compareTrendData.length > 0 && (
                <div className="mt-6 space-y-6">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <span>Show legend</span>
                      <button
                        type="button"
                        onClick={() => setCompareLegendVisible(!compareLegendVisible)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          compareLegendVisible ? 'bg-blue-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            compareLegendVisible ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </label>
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <span>Zoom to last 6 months</span>
                      <button
                        type="button"
                        onClick={() => setCompareZoom(!compareZoom)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          compareZoom ? 'bg-blue-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            compareZoom ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </label>
                  </div>
                  <Card>
                    <h5 className="font-semibold text-slate-700 mb-3">GP+OC/Day % Over Time</h5>
                    <div className="h-80">
                      <Line
                        data={{
                          labels: compareChartMonths.map(month => month.replace(' 202', '\n202')),
                          datasets: compareTrendData.map(entry => ({
                            label: entry.practice.gpName,
                            data: compareChartMonths.map(month => entry.seriesByMonth.get(month)?.metrics?.gpApptOrOCPerDayPct ?? null),
                            borderColor: entry.color,
                            backgroundColor: `${entry.color}22`,
                            tension: 0.3,
                            pointRadius: 0,
                            pointHoverRadius: 3,
                            spanGaps: false,
                          }))
                        }}
                        options={{
                          ...commonOptions,
                          maintainAspectRatio: false,
                          plugins: {
                            ...commonOptions.plugins,
                            legend: {
                              display: compareLegendVisible,
                              position: 'bottom',
                              labels: { usePointStyle: true, boxWidth: 10, font: { size: 10 } }
                            },
                          },
                          scales: {
                            x: {
                              ticks: { autoSkip: true, maxTicksLimit: 8, maxRotation: 45, minRotation: 45 },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: { callback: v => `${v}%` },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>

                  <Card>
                    <h5 className="font-semibold text-slate-700 mb-3">GP+OC per 1000 Over Time</h5>
                    <div className="h-80">
                      <Line
                        data={{
                          labels: compareChartMonths.map(month => month.replace(' 202', '\n202')),
                          datasets: compareTrendData.map(entry => ({
                            label: entry.practice.gpName,
                            data: compareChartMonths.map(month => entry.seriesByMonth.get(month)?.metrics?.gpApptOrOCPer1000 ?? null),
                            borderColor: entry.color,
                            backgroundColor: `${entry.color}22`,
                            tension: 0.3,
                            pointRadius: 0,
                            pointHoverRadius: 3,
                            spanGaps: false,
                          }))
                        }}
                        options={{
                          ...commonOptions,
                          maintainAspectRatio: false,
                          plugins: {
                            ...commonOptions.plugins,
                            legend: {
                              display: compareLegendVisible,
                              position: 'bottom',
                              labels: { usePointStyle: true, boxWidth: 10, font: { size: 10 } }
                            },
                          },
                          scales: {
                            x: {
                              ticks: { autoSkip: true, maxTicksLimit: 8, maxRotation: 45, minRotation: 45 },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: { callback: v => v },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>

                  <Card>
                    <h5 className="font-semibold text-slate-700 mb-3">Missed Call % Over Time</h5>
                    <div className="h-80">
                      <Line
                        data={{
                          labels: compareChartMonths.map(month => month.replace(' 202', '\n202')),
                          datasets: compareTrendData.map(entry => ({
                            label: entry.practice.gpName,
                            data: compareChartMonths.map(month => entry.seriesByMonth.get(month)?.metrics?.missedCallPct ?? null),
                            borderColor: entry.color,
                            backgroundColor: `${entry.color}22`,
                            tension: 0.3,
                            pointRadius: 0,
                            pointHoverRadius: 3,
                            spanGaps: false,
                          }))
                        }}
                        options={{
                          ...commonOptions,
                          maintainAspectRatio: false,
                          plugins: {
                            ...commonOptions.plugins,
                            legend: {
                              display: compareLegendVisible,
                              position: 'bottom',
                              labels: { usePointStyle: true, boxWidth: 10, font: { size: 10 } }
                            },
                          },
                          scales: {
                            x: {
                              ticks: { autoSkip: true, maxTicksLimit: 8, maxRotation: 45, minRotation: 45 },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: { callback: v => `${v}%` },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>

                  <Card>
                    <h5 className="font-semibold text-slate-700 mb-3">Clinical OC per 1000 Over Time</h5>
                    <div className="h-80">
                      <Line
                        data={{
                          labels: compareChartMonths.map(month => month.replace(' 202', '\n202')),
                          datasets: compareTrendData.map(entry => ({
                            label: entry.practice.gpName,
                            data: compareChartMonths.map(month => entry.seriesByMonth.get(month)?.oc?.clinicalPer1000 ?? null),
                            borderColor: entry.color,
                            backgroundColor: `${entry.color}22`,
                            tension: 0.3,
                            pointRadius: 0,
                            pointHoverRadius: 3,
                            spanGaps: false,
                          }))
                        }}
                        options={{
                          ...commonOptions,
                          maintainAspectRatio: false,
                          plugins: {
                            ...commonOptions.plugins,
                            legend: {
                              display: compareLegendVisible,
                              position: 'bottom',
                              labels: { usePointStyle: true, boxWidth: 10, font: { size: 10 } }
                            },
                          },
                          scales: {
                            x: {
                              ticks: { autoSkip: true, maxTicksLimit: 8, maxRotation: 45, minRotation: 45 },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: { callback: v => v },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>
                </div>
              )}

              {compareTrendMonths.length < 2 && (
                <Card className="mt-6 text-center py-6 bg-orange-50 border-orange-200">
                  <p className="text-sm text-orange-700">
                    Select a timeframe with at least 2 months to view comparison trends.
                  </p>
                </Card>
              )}

              {/* Share Button */}
              <div className="mt-4 flex justify-end">
                <button
                  onClick={() => setToast({ type: 'info', message: 'Shareable comparison links coming soon!' })}
                  className="flex items-center gap-2 px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors"
                >
                  <Share2 size={18} />
                  Share Comparison
                </button>
              </div>
            </Card>

            {/* Workforce Comparison Table */}
            <WorkforceComparisonTable
              rows={compareRows}
              sort={workforceCompareSort}
              onSortChange={setWorkforceCompareSort}
              className="mt-4"
            />
            </>
          )}
        </div>
      )}
        </>
      )}

      {/* ========================================
          TELEPHONY TAB - Always mounted (hidden with CSS) for background data loading
          ======================================== */}
      <div className={activeSubTab === 'telephony' && selectedPractice && !isPcnSelected ? '' : 'hidden'}>
        <NationalTelephony
          sharedPractice={isPcnSelected ? null : (selectedPractice || sharedPractice)}
          setSharedPractice={(practice) => {
            if (practice) {
              handleSelectPractice(practice);
            } else {
              clearSelection();
            }
          }}
          sharedBookmarks={sharedBookmarks}
          updateSharedBookmarks={updateSharedBookmarks}
          sharedUsageStats={sharedUsageStats}
          onLoadingChange={setTelephonyLoading}
          onDataLoaded={(data, metadata) => {
            setTelephonyData(data);
            setTelephonyDataGaps(metadata?.gaps || []);
          }}
          hideSearch={true} // Search and month controls handled by parent
          parentSelectedMonth={selectedMonth}
          parentCompareMode={compareMode}
          parentTimeRangeMonths={timeRangeMonths}
          workforceMetrics={workforceMetrics}
          retryToken={supplementalRetry}
        />
      </div>
      {activeSubTab === 'telephony' && isPcnSelected && (
        <PcnTelephonyPanel
          record={pcnTelephonyRecord}
          memberRows={pcnMemberRows}
          pcnListSize={selectedEntityForMonth?.listSize || 0}
          nationalTimeOfDay={telephonyData?.[selectedMonth]?.national?.timeOfDay || null}
        />
      )}

      {/* ========================================
          ONLINE CONSULTATIONS TAB - Always mounted (hidden with CSS) for background data loading
          ======================================== */}
      <div className={activeSubTab === 'online-consultations' && selectedPractice && !isPcnSelected ? '' : 'hidden'}>
        <NationalOnlineConsultations
          sharedPractice={isPcnSelected ? null : (selectedPractice || sharedPractice)}
          setSharedPractice={(practice) => {
            if (practice) {
              handleSelectPractice(practice);
            } else {
              clearSelection();
            }
          }}
          sharedBookmarks={sharedBookmarks}
          updateSharedBookmarks={updateSharedBookmarks}
          sharedUsageStats={sharedUsageStats}
          onLoadingChange={setOcLoading}
          onDataLoaded={(data, metadata) => {
            setOcData(data);
            setOcDataGaps(metadata?.gaps || []);
          }}
          hideSearch={true} // Search and month controls handled by parent
          parentSelectedMonth={selectedMonth}
          parentCompareMode={compareMode}
          parentTimeRangeMonths={timeRangeMonths}
          workforceMetrics={workforceMetrics}
          retryToken={supplementalRetry}
        />
      </div>
      {activeSubTab === 'online-consultations' && isPcnSelected && (
        <PcnOnlineConsultationsPanel
          record={pcnOcRecord}
          memberRows={pcnMemberRows}
        />
      )}

      {/* ========================================
          WORKFORCE TAB - Always mounted (hidden with CSS) for background data loading
          ======================================== */}
      <div className={activeSubTab === 'workforce' && selectedPractice && !isPcnSelected ? '' : 'hidden'}>
        <NationalWorkforce
          selectedPractice={isPcnSelected ? null : (selectedPractice || sharedPractice)}
          selectedMonth={selectedMonth}
          appointmentData={appointmentData}
          telephonyData={telephonyData}
          ocData={ocData}
          onLoadingChange={setWorkforceLoading}
          onDataLoaded={(data, metadata) => {
            setWorkforceNationalData(data);
            setWorkforceDataMetadata(metadata || null);
          }}
          onMetricsChange={setLoadedWorkforceMetrics}
          retryToken={workforceRetry}
          nationalWorkforceArrays={{
            patientsPerGpWte: nationalMetricArrays.patientsPerGpWte || [],
            patientsPerClinicalWte: nationalMetricArrays.patientsPerClinicalWte || [],
          }}
        />
      </div>
      {activeSubTab === 'workforce' && isPcnSelected && (
        <PcnWorkforcePanel
          record={pcnWorkforceRecord}
          memberRows={pcnMemberRows}
          pcnListSize={selectedEntityForMonth?.listSize || 0}
        />
      )}

      {/* AI Error Display */}
      {aiError && (
        <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-[420px] p-4 rounded-xl shadow-lg z-50 bg-red-50 border border-red-200 text-red-700">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg shrink-0 bg-red-100">
              <AlertTriangle size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold">AI Generation Error</p>
              <p className="text-sm mt-1">{aiError}</p>
            </div>
            <button
              onClick={() => setAiError(null)}
              className="p-1 rounded-lg shrink-0 hover:bg-red-100"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* CAIP Consent Modal */}
      <CAIPConsentModal
        isOpen={showAIConsent}
        onClose={() => setShowAIConsent(false)}
        onProceed={({ emailTo } = {}) => {
          setShowAIConsent(false);
          runCAIPAnalysis({ emailTo });
        }}
        onOpenFeedback={onOpenFeedback}
        practiceName={selectedPractice?.gpName}
      />

      {/* Email a saved analysis to an NHS inbox */}
      <EmailAnalysisModal
        isOpen={showEmailModal}
        onClose={() => setShowEmailModal(false)}
        onSend={handleEmailAnalysis}
        practiceName={selectedEntityForMonth?.gpName || selectedPractice?.gpName}
      />

      <CaipScheduleModal
        isOpen={showScheduleModal && Boolean(scheduleOdsCode)}
        onClose={() => setShowScheduleModal(false)}
        odsCode={scheduleOdsCode}
        practiceName={selectedEntityForMonth?.gpName || selectedPractice?.gpName}
        alreadyScheduled={Boolean(scheduleStatus?.scheduled)}
        onConfirmed={(result) => {
          trackEvent('caip_schedule_confirmed', {
            ods_code: scheduleOdsCode,
            joined_existing: Boolean(result.joinedExisting),
            first_analysis: result.firstAnalysis,
          });
          fetchPracticeScheduleStatus(scheduleOdsCode).then(status => { if (status) setScheduleStatus(status); });
        }}
      />

      {/* Last month's analysis, read-only, with the figures it was written from */}
      {showPreviousAnalysis && previousAnalysis && selectedPractice && (
        <PreviousAnalysisDialog
          analysis={previousAnalysis}
          practiceName={selectedEntityForMonth?.gpName || previousAnalysis.practiceName}
          odsCode={selectedPractice.odsCode}
          entityType={isPcnSelected ? 'pcn' : 'practice'}
          onClose={() => setShowPreviousAnalysis(false)}
        />
      )}

      {/* Toast Notifications */}
      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
};

const ALL_LOADING = Object.freeze({ appointments: true, telephony: true, oc: true, workforce: true });

/**
 * Which months to show depends on what is published, so the dashboard opens once
 * that is known. The loading screen is the same one it then shows for the data.
 */
export default function NationalDemandCapacity(props) {
  const [months, setMonths] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    loadNationalMonths().then(setMonths).catch((error) => {
      console.error('The published months could not be loaded:', error);
      setFailed(true);
    });
  }, []);
  useEffect(load, [load]);

  if (months) return <DashboardContent {...props} months={months} />;
  if (failed) {
    return (
      <Card className="bg-red-50 border-red-200">
        <div className="flex items-start gap-3" role="alert">
          <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={18} />
          <div className="flex-1">
            <p className="font-semibold text-red-800">National data unavailable</p>
            <p className="text-sm text-red-700 mt-1">The data could not be loaded. Check your connection and try again.</p>
            <button type="button" onClick={() => { setFailed(false); load(); }} className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">
              Retry
            </button>
          </div>
        </div>
      </Card>
    );
  }
  return <NationalLoader stages={ALL_LOADING} currentStage="appointments" onCancel={props.onExit} />;
}
