import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, TrendingUp, TrendingDown, ExternalLink, Info, Star, ChevronDown, ChevronUp, Minus, Monitor, Users, Trophy, Clock, BarChart3, Activity } from 'lucide-react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { trackEvent } from '../firebase/config';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import Card from './ui/Card';
import PracticeCentricLeaderboard from './ui/PracticeCentricLeaderboard';
import { commonOptions } from '../constants/chartConfigs';
import {
  getSupplierStats,
  calculateOCPCNAverages,
  calculateOCNationalRanking,
  calculateOCICBRanking,
  calculateOCPCNRanking,
  getOCPerformanceInterpretation,
  forecastValues,
  getOCPCNNationalRanking,
  getOCPCNICBRanking
} from '../utils/parseOnlineConsultations';
import { loadOnlineConsultationsDataSet } from '../data/supplementalDataRepository';
import { getCompetitionRank } from '../utils/rankingUtils';
import { getAffectedSuppliers, getNhsDataNotes } from '../constants/nhsDataNotes';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const NHS_OC_SUPPORTING_INFO_URL = 'https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice/submissions-via-online-consultation-systems-in-general-practice-supporting-information';

// The collection records practices whose supplier sent nothing as "No Data".
const isNoDataSupplier = (supplier) => /^no data$/i.test(String(supplier).trim());

const supplierList = (practice) => {
  const suppliers = Array.isArray(practice?.suppliers) && practice.suppliers.length > 0
    ? practice.suppliers
    : String(practice?.supplier || '').split(',');
  return [...new Set(suppliers.map(s => String(s).trim()).filter(Boolean))].sort();
};

/**
 * Says which month the snapshot tiles describe. The embedded dashboard hides the
 * month selector and drives this component from a date-range filter, so the month
 * has to be stated on the figures themselves.
 */
const MonthScopeNote = ({ month, comparisonMonth }) => (
  <div
    className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
    data-testid="oc-month-scope"
  >
    <Clock size={14} className="mt-0.5 flex-shrink-0 text-slate-400" />
    <p>
      These figures are for <span className="font-semibold text-slate-800">{month}</span>
      {comparisonMonth ? <>, compared with <span className="font-semibold text-slate-800">{comparisonMonth}</span></> : null}
      . Charts on the Trends and Forecasting tabs cover the whole selected date range.
    </p>
  </div>
);

/**
 * Provenance for the practice's figures. These are NHS England published counts,
 * not the practice's own online consultation records, and the two legitimately
 * differ — most often because only participating suppliers are counted.
 */
const OcSourceNote = ({ month, practice, previousMonth, previousPractice }) => {
  const suppliers = supplierList(practice);
  // Months NHS England flagged as an incomplete collection. Practices using an
  // affected supplier are under-counted, which is the most common reason a
  // published figure is lower than a practice's own system.
  const qualityNote = getNhsDataNotes({ months: [month], datasets: ['online-consultations'] })
    .find(note => note.affectedSuppliers);
  const affectedSuppliers = getAffectedSuppliers({
    month,
    dataset: 'online-consultations',
    suppliers,
  });
  const noSupplierData = suppliers.length > 0 && suppliers.every(isNoDataSupplier);
  // Participation is the collection's own flag for "this practice's submissions
  // are not (fully) in this month's figures", and it travels on the compact
  // history records as well as the full snapshot.
  const participating = practice?.participation === 1;
  const wasParticipating = previousPractice ? previousPractice.participation === 1 : null;

  return (
    <Card className="border-slate-200" data-testid="oc-source-note">
      <div className="flex items-start gap-3">
        <Info size={18} className="mt-0.5 flex-shrink-0 text-indigo-500" />
        <div className="text-sm text-slate-700 space-y-2">
          <p>
            <span className="font-semibold text-slate-800">Where these numbers come from:</span>{' '}
            NHS England, <em>Submissions via Online Consultation Systems in General Practice</em>,{' '}
            {month}. They count submissions reported to NHS England by online consultation
            suppliers — not the totals in your own system.
          </p>
          <p>
            <span className="font-semibold text-slate-800">Reported by:</span>{' '}
            {suppliers.length > 0 ? suppliers.join(', ') : 'No supplier recorded for this month'}
          </p>

          {!participating && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              NHS England did not record this practice as participating in the {month} collection,
              so these figures are incomplete and should not be compared with your own totals.
            </p>
          )}

          {participating && wasParticipating === false && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              This practice was not recorded as participating in {previousMonth}, so the change
              since then reflects joining the collection rather than a change in demand.
            </p>
          )}

          {participating && noSupplierData && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              NHS England received no online consultation data from this practice&apos;s supplier for {month},
              so it shows no submissions. This reflects a missing supplier return, not a lack of demand.
            </p>
          )}

          {qualityNote && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              <span className="font-semibold">{qualityNote.title}.</span>{' '}
              {affectedSuppliers.length > 0
                ? `This practice's supplier (${affectedSuppliers.join(', ')}) sent NHS England incomplete data for ${month}, so these figures are likely to be understated.`
                : qualityNote.summary}
            </p>
          )}

          <details className="rounded-lg bg-slate-50 px-3 py-2">
            <summary className="cursor-pointer font-medium text-slate-800">
              Why might this not match your own system?
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
              <li>Only practices and suppliers taking part in the collection are included. If one of your suppliers did not submit for {month}, its requests are missing here.</li>
              <li>Aborted, incomplete or otherwise unsuccessful submissions are excluded, so your system&apos;s raw total is usually higher.</li>
              <li>NHS England takes the latest submission from each supplier for the period rather than the most complete one.</li>
              <li>The registered patient count behind the rate per 1000 is the published list size for {month}, which can differ from the figure in your clinical system.</li>
              <li>Figures are restated as suppliers resubmit, so historical months can change between publications.</li>
            </ul>
            <a
              href={NHS_OC_SUPPORTING_INFO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              NHS England data quality notes <ExternalLink size={12} />
            </a>
          </details>
        </div>
      </div>
    </Card>
  );
};

const NationalOnlineConsultations = ({
  sharedPractice,
  setSharedPractice,
  sharedBookmarks,
  updateSharedBookmarks,
  sharedUsageStats,
  recordPracticeUsage,
  onLoadingChange,
  onDataLoaded,
  hideSearch = false, // When true, hides the search box and month/compare controls (used when embedded in unified D&C view)
  parentSelectedMonth, // Optional: controlled month from parent component
  parentCompareMode, // Optional: controlled compare mode from parent component
  parentTimeRangeMonths, // Optional: controlled time range months from parent component
  workforceMetrics, // Optional: workforce cross-over metrics from parent
  retryToken = 0, // Parent-visible retry control for hidden embedded tabs
}) => {
  const [allMonthsData, setAllMonthsData] = useState({});
  const [availableMonths, setAvailableMonths] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [initialRetry, setInitialRetry] = useState(0);
  const [snapshotRetry, setSnapshotRetry] = useState(0);
  const [dataGaps, setDataGaps] = useState([]);
  const [dataSetVersion, setDataSetVersion] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [localSelectedMonth, setLocalSelectedMonth] = useState(null);
  const [localCompareWithPrevious, setLocalCompareWithPrevious] = useState(true);

  // Use parent-controlled values if provided, otherwise use local state
  const selectedMonth = parentSelectedMonth || localSelectedMonth;
  const setSelectedMonth = parentSelectedMonth ? () => {} : setLocalSelectedMonth;
  const compareWithPrevious = parentCompareMode !== undefined ? parentCompareMode : localCompareWithPrevious;
  const setCompareWithPrevious = parentCompareMode !== undefined ? () => {} : setLocalCompareWithPrevious;
  const [activeTab, setActiveTab] = useState('overview');
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showInterpretationTooltip, setShowInterpretationTooltip] = useState(false);
  const [showCoveragePopup, setShowCoveragePopup] = useState(false);
  const [showRecents, setShowRecents] = useState(() => (sharedUsageStats?.recentPractices?.length || 0) > 0);
  const [showSearchBox, setShowSearchBox] = useState(true);
  const usageStats = sharedUsageStats || { totalChecks: 0, recentPractices: [] };
  // Use shared state for practice and bookmarks
  const bookmarkedPractices = sharedBookmarks;
  const setBookmarkedPractices = updateSharedBookmarks;

  // Local selected practice - synced with shared state
  const [selectedPractice, setSelectedPracticeLocal] = useState(null);
  const dataSetReadyRef = useRef(false);
  const activeFullMonthRef = useRef(null);
  const initialSelectedMonthRef = useRef(parentSelectedMonth || null);
  const initialLoadGenerationRef = useRef(0);
  const snapshotLoadGenerationRef = useRef(0);
  const onDataLoadedRef = useRef(onDataLoaded);
  const onLoadingChangeRef = useRef(onLoadingChange);
  onDataLoadedRef.current = onDataLoaded;
  onLoadingChangeRef.current = onLoadingChange;
  const recentPractices = usageStats.recentPractices || [];
  useEffect(() => {
    if (recentPractices.length > 0 && !showRecents) {
      setShowRecents(true);
    }
  }, [recentPractices.length, showRecents]);

  useEffect(() => {
    if (bookmarkedPractices.length > 0 && !showBookmarks) {
      setShowBookmarks(true);
    }
  }, [bookmarkedPractices.length, showBookmarks]);

  // Sync local practice with shared state when data loads or shared practice changes.
  // Runs before paint (useLayoutEffect) so that switching to a practice with no
  // online consultation data clears the previous practice's record instead of
  // leaving stale data on screen.
  useLayoutEffect(() => {
    const monthData = allMonthsData[selectedMonth];
    if (!monthData) return; // Data not loaded yet - keep current selection
    const practice = sharedPractice
      ? (monthData.practices.find(p => p.odsCode === sharedPractice.odsCode) || null)
      : null;
    setSelectedPracticeLocal(practice);
    setShowSearchBox(!practice);
  }, [sharedPractice, allMonthsData, selectedMonth]);

  // Update shared state when local practice is selected
  const setSelectedPractice = (practice) => {
    setSelectedPracticeLocal(practice);
    if (practice) {
      setSharedPractice({
        odsCode: practice.odsCode,
        gpName: practice.gpName,
        pcnCode: practice.pcnCode,
        pcnName: practice.pcnName,
        icbCode: practice.icbCode,
        icbName: practice.icbName
      });
      setShowSearchBox(false);
    } else {
      setSearchTerm('');
      setShowSearchBox(true);
      setSharedPractice(null);
    }
  };

  // Tab definitions
  const TABS = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'trends', label: 'Trends', icon: TrendingUp },
    { id: 'leaderboards', label: 'Leaderboards', icon: Trophy },
    { id: 'per1000', label: 'Per 1000 Pts', icon: Users },
    { id: 'forecasting', label: 'Forecasting', icon: Activity },
  ];

  // Get current data based on selected month
  const selectedMonthData = allMonthsData[selectedMonth] || null;
  const data = selectedMonthData?.dataKind === 'snapshot' ? selectedMonthData : null;
  const selectedMonthNotPublished = Boolean(
    selectedMonth && availableMonths.length > 0 && !availableMonths.includes(selectedMonth),
  );

  // A shared practice is selected but has no record in this month's online consultation data.
  const sharedPracticeUnavailable = Boolean(
    sharedPractice && data && !data.practices.some(p => p.odsCode === sharedPractice.odsCode)
  );

  // Switch away from Trends/Forecasting tab if comparison is disabled
  useEffect(() => {
    if (!compareWithPrevious && (activeTab === 'trends' || activeTab === 'forecasting')) {
      setActiveTab('overview');
    }
  }, [compareWithPrevious, activeTab]);

  // Get previous month data for comparison
  const chartMonths = useMemo(() => {
    if (parentTimeRangeMonths && parentTimeRangeMonths.length > 0) {
      const indexed = new Set(availableMonths);
      const requested = parentTimeRangeMonths.filter(month => indexed.has(month));
      return requested.length > 0 ? requested : availableMonths;
    }
    return availableMonths;
  }, [parentTimeRangeMonths, availableMonths]);

  const previousMonth = useMemo(() => {
    const currentIndex = chartMonths.indexOf(selectedMonth);
    if (currentIndex > 0) {
      return chartMonths[currentIndex - 1];
    }
    return null;
  }, [selectedMonth, chartMonths]);

  const previousData = previousMonth ? allMonthsData[previousMonth] : null;

  // Helper to get previous practice data
  const getPreviousPracticeData = (odsCode) => {
    if (!previousData) return null;
    return previousData.practices.find(p => p.odsCode === odsCode);
  };

  // Calculate metric change
  const getMetricChange = (currentValue, previousValue, higherIsBetter = true) => {
    if (previousValue === undefined || previousValue === null) return null;
    const change = currentValue - previousValue;
    const improved = higherIsBetter ? change > 0 : change < 0;
    const worsened = higherIsBetter ? change < 0 : change > 0;
    return { change, improved, worsened, noChange: change === 0 };
  };

  // Load the compact history and one full selected-month snapshot on mount.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const generation = ++initialLoadGenerationRef.current;

    const loadAllData = async () => {
      let publishedData = false;
      try {
        setLoading(true);
        setLoadError(null);
        onLoadingChangeRef.current?.(true);
        const result = await loadOnlineConsultationsDataSet({
          selectedMonth: initialSelectedMonthRef.current || undefined,
          signal,
        });
        if (signal.aborted || generation !== initialLoadGenerationRef.current) return;

        const allData = result.dataByMonth || {};
        if (Object.keys(allData).length === 0) {
          throw new Error('No online consultation months were available');
        }
        const gaps = result.gaps || [];
        setDataGaps(gaps);
        setAvailableMonths(result.months || Object.keys(allData));
        setAllMonthsData(allData);
        dataSetReadyRef.current = true;
        setDataSetVersion(value => value + 1);
        activeFullMonthRef.current = null;
        if (!initialSelectedMonthRef.current && result.selectedMonth) {
          setLocalSelectedMonth(result.selectedMonth);
        }
        onDataLoadedRef.current?.(allData, {
          gaps,
          selectedMonth: result.selectedMonth,
          selectedMonthPublished: result.selectedMonthPublished,
          snapshotMonth: result.snapshotMonth || null,
        });
        publishedData = true;
        if (result.selectedMonthPublished && !allData[result.selectedMonth]) {
          const selectedGap = gaps.find((gap) => gap.label === result.selectedMonth);
          throw new Error(
            selectedGap?.error?.message
              || `Online consultation data for ${result.selectedMonth} could not be loaded`,
          );
        }

        activeFullMonthRef.current = result.selectedMonth;
        setLoading(false);
        onLoadingChangeRef.current?.(false);
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return;
        if (!publishedData) {
          const gaps = [{
            dataset: 'online-consultations',
            label: initialSelectedMonthRef.current || '',
            error: { message: error.message || 'Online consultation data could not be loaded' },
          }];
          activeFullMonthRef.current = null;
          setAllMonthsData({});
          setDataGaps(gaps);
          onDataLoadedRef.current?.({}, {
            gaps,
            selectedMonth: initialSelectedMonthRef.current || null,
            snapshotMonth: null,
          });
        }
        console.error('Error loading online consultations data:', error);
        setLoadError(error);
        setLoading(false);
        onLoadingChangeRef.current?.(false);
      }
    };
    loadAllData();

    return () => {
      dataSetReadyRef.current = false;
      initialLoadGenerationRef.current += 1;
      controller.abort();
    };
  }, [initialRetry, retryToken]);

  // Rebuild the label map for the selected month so exactly one full snapshot is
  // reachable from React state; compact months are reused from repository caches.
  useEffect(() => {
    if (!dataSetReadyRef.current || !selectedMonth) return undefined;
    if (activeFullMonthRef.current === selectedMonth) {
      setLoadError(null);
      setLoading(false);
      onLoadingChangeRef.current?.(false);
      return undefined;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const generation = ++snapshotLoadGenerationRef.current;

    const loadSelectedSnapshot = async () => {
      let publishedData = false;
      try {
        setLoading(true);
        setLoadError(null);
        onLoadingChangeRef.current?.(true);
        const result = await loadOnlineConsultationsDataSet({ selectedMonth, signal });
        if (signal.aborted || generation !== snapshotLoadGenerationRef.current) return;
        const nextData = result.dataByMonth || {};
        const gaps = result.gaps || [];
        setDataGaps(gaps);
        setAvailableMonths(result.months || Object.keys(nextData));
        setAllMonthsData(nextData);
        activeFullMonthRef.current = null;
        onDataLoadedRef.current?.(nextData, {
          gaps,
          selectedMonth: result.selectedMonth,
          selectedMonthPublished: result.selectedMonthPublished,
          snapshotMonth: result.snapshotMonth || null,
        });
        publishedData = true;
        if (result.selectedMonthPublished && !nextData[result.selectedMonth]) {
          const selectedGap = gaps.find((gap) => gap.label === result.selectedMonth);
          throw new Error(
            selectedGap?.error?.message
              || `Online consultation data for ${result.selectedMonth} could not be loaded`,
          );
        }
        activeFullMonthRef.current = result.selectedMonth;
        setLoading(false);
        onLoadingChangeRef.current?.(false);
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return;
        if (!publishedData) {
          const gaps = [{
            dataset: 'online-consultations',
            label: selectedMonth,
            error: { message: error.message || 'Online consultation data could not be loaded' },
          }];
          activeFullMonthRef.current = null;
          setAllMonthsData({});
          setDataGaps(gaps);
          onDataLoadedRef.current?.({}, { gaps, selectedMonth, snapshotMonth: null });
        }
        console.error(`Error loading online consultation data for ${selectedMonth}:`, error);
        setLoadError(error);
        setLoading(false);
        onLoadingChangeRef.current?.(false);
      }
    };
    loadSelectedSnapshot();

    return () => {
      snapshotLoadGenerationRef.current += 1;
      controller.abort();
    };
  }, [selectedMonth, snapshotRetry, dataSetVersion]);

  // Filter practices based on search
  const filteredPractices = useMemo(() => {
    if (!data || !searchTerm) return [];
    const term = searchTerm.toLowerCase();
    return data.practices.filter(p =>
      p.gpName.toLowerCase().includes(term) ||
      p.odsCode.toLowerCase().includes(term) ||
      p.pcnName.toLowerCase().includes(term)
    ).slice(0, 10);
  }, [data, searchTerm]);

  // Handle practice selection
  const handleSelectPractice = (practice) => {
    setSelectedPractice(practice);
    setSearchTerm('');
    setActiveTab('overview');
    if (recordPracticeUsage) {
      recordPracticeUsage(practice);
    }
  };

  // Toggle bookmark
  const toggleBookmark = (practice) => {
    const isAlreadyBookmarked = bookmarkedPractices.some(p => p.odsCode === practice.odsCode);
    let newBookmarks;

    if (isAlreadyBookmarked) {
      newBookmarks = bookmarkedPractices.filter(p => p.odsCode !== practice.odsCode);
      trackEvent('bookmark_removed', { ods_code: practice.odsCode, source: 'online-consultations' });
    } else {
      newBookmarks = [...bookmarkedPractices, {
        odsCode: practice.odsCode,
        name: practice.gpName,
        pcnCode: practice.pcnCode,
        pcnName: practice.pcnName,
        icbCode: practice.icbCode,
        icbName: practice.icbName,
        timestamp: new Date().toISOString()
      }];
      trackEvent('bookmark_added', { ods_code: practice.odsCode, source: 'online-consultations' });
    }

    setBookmarkedPractices(newBookmarks);
  };

  const isBookmarked = (odsCode) => {
    return bookmarkedPractices.some(p => p.odsCode === odsCode);
  };

  // Calculate consistency metrics across all months
  const consistencyData = useMemo(() => {
    if (Object.keys(allMonthsData).length < 2) return { consistent: [], volatile: [], practiceScores: {} };

    const practicePerformance = {};

    chartMonths.forEach(month => {
      const monthData = allMonthsData[month];
      if (!monthData) return;

      monthData.practices.forEach(practice => {
        if (!practicePerformance[practice.odsCode]) {
          practicePerformance[practice.odsCode] = {
            odsCode: practice.odsCode,
            gpName: practice.gpName,
            pcnName: practice.pcnName,
            icbName: practice.icbName,
            monthlyData: []
          };
        }
        practicePerformance[practice.odsCode].monthlyData.push({
          month,
          ratePer1000: practice.ratePer1000,
          submissions: practice.submissions
        });
      });
    });

    const practicesWithVariance = Object.values(practicePerformance)
      .filter(p => p.monthlyData.length >= 3)
      .map(practice => {
        const rates = practice.monthlyData.map(d => d.ratePer1000);
        const totalSubmissions = practice.monthlyData.reduce((sum, d) => sum + (d.submissions || 0), 0);
        const maxRate = Math.max(...rates);
        const avgRate = rates.reduce((a, b) => a + b, 0) / rates.length;

        const squaredDiffs = rates.map(r => Math.pow(r - avgRate, 2));
        const avgSquaredDiff = squaredDiffs.reduce((a, b) => a + b, 0) / squaredDiffs.length;
        const stdDev = Math.sqrt(avgSquaredDiff);

        const range = Math.max(...rates) - Math.min(...rates);

        return {
          ...practice,
          avgRate,
          stdDev,
          range,
          totalSubmissions,
          maxRate,
          monthCount: practice.monthlyData.length,
          consistencyScore: Math.max(0, 100 - (stdDev * 2))
        };
      })
      // Exclude practices with no activity or zero rates (all months zero -> std dev 0 but not meaningful)
      .filter(practice => practice.totalSubmissions > 0 && practice.maxRate > 0);

    const consistent = [...practicesWithVariance]
      .sort((a, b) => a.stdDev - b.stdDev)
      .slice(0, 10);

    const volatile = [...practicesWithVariance]
      .sort((a, b) => b.stdDev - a.stdDev)
      .slice(0, 10);

    const practiceScores = {};
    practicesWithVariance.forEach(p => {
      practiceScores[p.odsCode] = {
        stdDev: p.stdDev,
        range: p.range,
        consistencyScore: p.consistencyScore,
        avgRate: p.avgRate
      };
    });

    return { consistent, volatile, practiceScores };
  }, [allMonthsData, chartMonths]);

  // Calculate practice trend data for forecasting
  const practiceTrendData = useMemo(() => {
    if (!selectedPractice) return null;

    const practiceHistory = [];
    chartMonths.forEach(month => {
      const monthData = allMonthsData[month];
      if (monthData) {
        const practice = monthData.practices.find(p => p.odsCode === selectedPractice.odsCode);
        if (practice) {
          practiceHistory.push({
            month,
            submissions: practice.submissions,
            ratePer1000: practice.ratePer1000,
            clinicalSubmissions: practice.clinicalSubmissions,
            adminSubmissions: practice.adminSubmissions,
          });
        }
      }
    });

    return practiceHistory;
  }, [selectedPractice, allMonthsData, chartMonths]);

  // Totals across the whole selected date range. Every other figure on this tab
  // describes one month, so this is what actually moves when the range changes.
  // NHS England warns that published rates cannot simply be averaged, so the
  // range rate is rebuilt from the summed counts and the summed monthly list
  // sizes rather than from the per-month rates.
  const rangeSummary = useMemo(() => {
    if (!selectedPractice) return null;

    const totals = {
      submissions: 0,
      clinicalSubmissions: 0,
      adminSubmissions: 0,
      listSizeMonths: 0,
      monthsCounted: 0,
    };
    const missingMonths = [];

    chartMonths.forEach((month) => {
      const record = allMonthsData[month]?.practices?.find(
        p => p.odsCode === selectedPractice.odsCode,
      );
      // participation !== 1 means NHS England did not count this practice that
      // month; including it would understate the rate against a full list size.
      if (!record || record.participation !== 1) {
        missingMonths.push(month);
        return;
      }
      totals.submissions += record.submissions || 0;
      totals.clinicalSubmissions += record.clinicalSubmissions || 0;
      totals.adminSubmissions += record.adminSubmissions || 0;
      totals.listSizeMonths += record.listSize || 0;
      totals.monthsCounted += 1;
    });

    if (totals.monthsCounted === 0) return null;

    // The dashboard's date range covers the appointments calendar, which starts
    // earlier than the online consultation collection. Say so rather than letting
    // a shorter range look like a miscount.
    const requestedMonths = parentTimeRangeMonths?.length || chartMonths.length;

    return {
      ...totals,
      firstMonth: chartMonths[0],
      lastMonth: chartMonths[chartMonths.length - 1],
      missingMonths,
      unpublishedMonths: Math.max(0, requestedMonths - chartMonths.length),
      avgSubmissionsPerMonth: totals.submissions / totals.monthsCounted,
      ratePer1000PerMonth: totals.listSizeMonths > 0
        ? (totals.submissions / totals.listSizeMonths) * 1000
        : 0,
    };
  }, [selectedPractice, allMonthsData, chartMonths, parentTimeRangeMonths]);

  // Loading is now handled by parent component with unified loader
  if (loading) {
    return null;
  }

  if (!loadError && !data && selectedMonthNotPublished) {
    return (
      <Card className="bg-amber-50 border-amber-200 text-center py-10">
        <Info size={36} className="mx-auto text-amber-500 mb-3" />
        <h3 className="font-semibold text-amber-900">
          Online consultation data was not published for {selectedMonth}
        </h3>
        <p className="mt-1 text-sm text-amber-700">Choose a published month to view these metrics.</p>
      </Card>
    );
  }

  if (loadError || !data) {
    return (
      <div className="space-y-4">
        <Card>
          <div className="text-center py-8 text-red-600">
            <p>Error loading online consultation data.</p>
            <button
              type="button"
              onClick={() => {
                if (dataSetReadyRef.current) setSnapshotRetry(value => value + 1);
                else setInitialRetry(value => value + 1);
              }}
              className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Retry
            </button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {dataGaps.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
          <p>
            {dataGaps.length} historical online consultation month{dataGaps.length === 1 ? '' : 's'} could not be loaded. Trends keep those months as gaps.
          </p>
          <button
            type="button"
            onClick={() => setInitialRetry(value => value + 1)}
            className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
          >
            Retry missing months
          </button>
        </div>
      )}
      {/* Month Selection Card - Hidden when embedded in unified view */}
      {!hideSearch && (
        <Card>
          <div className="text-center space-y-3">
            <div className="flex flex-wrap items-center justify-center gap-4">
              <div className="flex items-center gap-2">
                <label className="text-sm font-medium text-slate-600">Month:</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                >
                  {[...availableMonths].reverse().map(month => (
                    <option key={month} value={month}>{month}</option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareWithPrevious}
                  onChange={(e) => setCompareWithPrevious(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
                />
                <span className="text-sm text-slate-600 font-medium">Compare with previous months</span>
              </label>
            </div>

            <div className="flex flex-wrap justify-center gap-4">
              <a
                href="https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 transition-colors"
              >
                💻 Online Consultations Data <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </Card>
      )}

      {!hideSearch && (
        <>
          {/* Recent Practices */}
      <Card className="bg-gradient-to-br from-slate-50 to-white border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Clock size={18} className="text-indigo-600" />
            <h3 className="font-bold text-slate-800">Recent Practices</h3>
            <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
              {recentPractices.length}
            </span>
          </div>
          <button
            onClick={() => setShowRecents(!showRecents)}
            className="text-slate-400 hover:text-slate-600 transition-colors p-3"
          >
            {showRecents ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </button>
        </div>
        {showRecents && (
          recentPractices.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {recentPractices.map((practice) => {
                const foundPractice = data?.practices.find(p => p.odsCode === practice.odsCode);
                const disabled = !foundPractice;
                return (
                  <button
                    key={practice.odsCode}
                    onClick={() => {
                      if (!foundPractice) return;
                      handleSelectPractice(foundPractice);
                    }}
                    className={`px-3 py-2 rounded-lg border text-sm flex items-center gap-2 ${disabled ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed' : 'bg-white border-indigo-200 text-indigo-800 hover:bg-indigo-50 hover:border-indigo-300 transition-colors'}`}
                    disabled={disabled}
                  >
                    <span className="font-semibold truncate max-w-[160px]">{practice.name}</span>
                    <span className="text-xs text-slate-500">{practice.odsCode}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No recent practices yet. Select a practice to build your quick list.</p>
          )
        )}
      </Card>

      {/* Bookmarked Practices */}
      {bookmarkedPractices.length > 0 && (
        <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Star size={20} className="text-amber-600 fill-amber-600" />
              <h3 className="font-bold text-slate-800">Your Bookmarked Practices</h3>
              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                {bookmarkedPractices.length}
              </span>
            </div>
            <button
              onClick={() => setShowBookmarks(!showBookmarks)}
              className="text-slate-400 hover:text-slate-600 transition-colors p-3"
            >
              {showBookmarks ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
          </div>
          {showBookmarks && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {bookmarkedPractices.map((bookmark) => (
                <button
                  key={bookmark.odsCode}
                  onClick={() => {
                    const foundPractice = data?.practices.find(p => p.odsCode === bookmark.odsCode);
                    if (foundPractice) {
                      handleSelectPractice(foundPractice);
                    }
                  }}
                  className="flex items-center justify-between p-3 bg-white border border-amber-200 rounded-lg hover:bg-amber-50 hover:border-amber-300 transition-all text-left group"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 truncate">{bookmark.name}</p>
                    <p className="text-xs text-slate-500 truncate">{bookmark.odsCode} • {bookmark.pcnName}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleBookmark({ odsCode: bookmark.odsCode, gpName: bookmark.name, pcnName: bookmark.pcnName });
                    }}
                    className="ml-2 p-1 text-slate-400 hover:text-red-500 transition-colors"
                  >
                    ×
                  </button>
                </button>
              ))}
            </div>
          )}
        </Card>
      )}
        </>
      )}

      {/* Coverage Popup */}
      {showCoveragePopup && createPortal(
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999] p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-lg font-bold text-slate-800 mb-3">Can't find your practice?</h3>
            <p className="text-sm text-slate-600 mb-4">
              Not all practices participate in the NHS England Online Consultations data collection.
              If your practice uses an Online Consultation system but isn't appearing in the search,
              it may not be included in the published data.
            </p>
            <p className="text-sm text-slate-600 mb-4">
              The data only includes practices that have reported using an online consultation system.
            </p>
            <a
              href="https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium transition-colors"
            >
              View NHS England Publication <ExternalLink size={14} />
            </a>
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowCoveragePopup(false)}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors font-medium"
              >
                Got it
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Practice Search - Hidden when embedded in unified D&C view */}
      {!hideSearch && showSearchBox && (
        <Card>
          <div className="relative">
            <div className="flex items-center gap-2 mb-2">
            <Search size={20} className="text-slate-400" />
            <label className="font-semibold text-slate-700">Find Your Practice</label>
            <button
              onClick={() => setShowCoveragePopup(true)}
              className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 transition-colors ml-auto"
            >
              <Info size={12} /> Can't find your practice?
            </button>
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by practice name or ODS code..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          {/* Search Results Dropdown */}
          {searchTerm && !selectedPractice && filteredPractices.length > 0 && (
            <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-lg shadow-lg max-h-[50vh] sm:max-h-64 overflow-y-auto">
              {filteredPractices.map((practice) => (
                <div
                  key={practice.odsCode}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-indigo-50 border-b border-slate-100 last:border-b-0 transition-colors group"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleBookmark(practice);
                    }}
                    className="flex-shrink-0 p-3 rounded hover:bg-amber-100 transition-colors"
                    title={isBookmarked(practice.odsCode) ? "Remove bookmark" : "Bookmark this practice"}
                  >
                    <Star
                      size={20}
                      className={isBookmarked(practice.odsCode) ? "text-amber-500 fill-amber-500" : "text-slate-300 hover:text-amber-500"}
                    />
                  </button>
                  <button
                    onClick={() => handleSelectPractice(practice)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="font-medium text-slate-800 truncate">{practice.gpName}</div>
                    <div className="text-xs text-slate-500 truncate mt-1">
                      {practice.odsCode} • {practice.pcnName} • {practice.icbName}
                    </div>
                  </button>
                </div>
              ))}
            </div>
          )}

          {searchTerm && !selectedPractice && filteredPractices.length === 0 && (
            <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-lg shadow-lg p-4">
              <p className="text-sm text-slate-500">No practices found matching "{searchTerm}"</p>
            </div>
          )}
          </div>
        </Card>
      )}

      {/* Selected Practice Header */}
      {!hideSearch && selectedPractice && (
        <Card className="bg-gradient-to-r from-indigo-50 to-purple-50 border-indigo-200">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold text-slate-800">{selectedPractice.gpName}</h3>
                <button
                  onClick={() => toggleBookmark(selectedPractice)}
                  className="p-1 hover:bg-white rounded-full transition-colors"
                >
                  <Star
                    size={20}
                    className={isBookmarked(selectedPractice.odsCode)
                      ? 'fill-yellow-400 text-yellow-400'
                      : 'text-slate-400 hover:text-yellow-400'
                    }
                  />
                </button>
              </div>
              <p className="text-sm text-slate-600">{selectedPractice.odsCode}</p>
              <p className="text-sm text-slate-500">{selectedPractice.pcnName}</p>
              <p className="text-xs text-slate-400">{selectedPractice.icbName}</p>
              {selectedPractice.suppliers?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {selectedPractice.suppliers.map((supplier, idx) => (
                    <span key={idx} className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded text-xs">
                      {supplier}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setSelectedPractice(null)}
              className="px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 rounded-md transition-colors"
            >
              Change Practice
            </button>
          </div>
        </Card>
      )}

      {/* No online consultation data for the selected practice (embedded view) */}
      {hideSearch && sharedPracticeUnavailable && (
        <Card className="text-center py-12">
          <Monitor size={42} className="mx-auto text-slate-300 mb-3" />
          <h3 className="text-lg font-semibold text-slate-700">Online consultation data not available</h3>
          <p className="text-sm text-slate-500">
            {sharedPractice?.gpName || 'This practice'} does not appear in the online consultation dataset for {selectedMonth}.
          </p>
        </Card>
      )}

      {/* Tab Navigation */}
      {selectedPractice && (
        <div className="flex flex-wrap gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
          {TABS.map(tab => {
            const isDisabled = (tab.id === 'trends' || tab.id === 'forecasting') && !compareWithPrevious;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => !isDisabled && setActiveTab(tab.id)}
                disabled={isDisabled}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  isDisabled
                    ? 'text-slate-300 cursor-not-allowed'
                    : activeTab === tab.id
                      ? 'bg-white text-blue-700 shadow-sm border border-blue-200'
                      : 'text-slate-500 hover:text-slate-700 hover:bg-white/60'
                }`}
                title={isDisabled ? 'Enable "Compare with previous months" to view this tab' : ''}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* OVERVIEW TAB */}
      {selectedPractice && activeTab === 'overview' && (() => {
        const prevPractice = getPreviousPracticeData(selectedPractice.odsCode);
        const nationalRanking = calculateOCNationalRanking(selectedPractice, data.practices);
        const icbRanking = calculateOCICBRanking(selectedPractice, data.practices);
        const pcnRanking = calculateOCPCNRanking(selectedPractice, data.practices);
        const showInterpretation = false;
        const interpretation = showInterpretation
          ? getOCPerformanceInterpretation(selectedPractice.ratePer1000, data.national.avgRatePer1000)
          : null;

        const submissionsChange = prevPractice ? getMetricChange(selectedPractice.submissions, prevPractice.submissions) : null;
        const rateChange = prevPractice ? getMetricChange(selectedPractice.ratePer1000, prevPractice.ratePer1000) : null;

        return (
          <>
            {/* Performance Interpretation */}
            {showInterpretation && interpretation && (
              <Card className={`bg-gradient-to-br from-${interpretation.color}-50 to-white border-${interpretation.color}-200`}>
              <div className="text-center">
                <div className="text-4xl mb-2">{interpretation.emoji}</div>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <h3 className="text-2xl font-bold text-slate-800">{interpretation.label}</h3>
                  <div className="relative inline-block">
                    <button
                      onMouseEnter={() => setShowInterpretationTooltip(true)}
                      onMouseLeave={() => setShowInterpretationTooltip(false)}
                      className="text-slate-600 hover:text-slate-800 transition-colors p-3"
                    >
                      <Info size={18} />
                    </button>
                    {showInterpretationTooltip && createPortal(
                      <div
                        className="fixed w-[90vw] sm:w-72 max-w-md bg-slate-800 text-white text-xs rounded-lg p-4 shadow-2xl z-[9999] pointer-events-none"
                        style={{
                          top: '50%',
                          left: '50%',
                          transform: 'translate(-50%, -50%)'
                        }}
                      >
                        <div className="space-y-1">
                          <p className="font-semibold text-indigo-300 mb-2">Adoption Levels (vs National Average):</p>
                          <p><strong>🚀 Very High Adoption:</strong> 150%+ of national average</p>
                          <p><strong>📈 High Adoption:</strong> 120-150% of national average</p>
                          <p><strong>✓ Average Adoption:</strong> 80-120% of national average</p>
                          <p><strong>📉 Below Average:</strong> 50-80% of national average</p>
                          <p><strong>⚠️ Low Adoption:</strong> Below 50% of national average</p>
                          <p className="pt-2 border-t border-slate-600 mt-2">Based on online consultation submissions per 1000 registered patients</p>
                        </div>
                      </div>,
                      document.body
                    )}
                  </div>
                </div>
                <p className="text-slate-600 mt-2">{interpretation.description}</p>
              </div>
            </Card>
            )}

            {/* Which month these figures describe. The embedded dashboard hides the
                month selector, so without this the tiles look frozen whenever the
                date range changes but still ends on the same month. */}
            <MonthScopeNote month={selectedMonth} comparisonMonth={compareWithPrevious ? previousMonth : null} />

            {/* Summary Tiles */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Total Submissions */}
              <Card className="bg-gradient-to-br from-indigo-50 to-white border-indigo-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Total Submissions</p>
                <p className="text-[11px] text-slate-500">{selectedMonth}</p>
                <div className="flex items-center gap-2 mt-1">
                  <p className="text-3xl font-bold text-indigo-700">{selectedPractice.submissions.toLocaleString()}</p>
                  {compareWithPrevious && submissionsChange && (
                    <span
                      title={`Change since ${previousMonth}`}
                      className={`flex items-center text-sm ${submissionsChange.improved ? 'text-green-600' : submissionsChange.worsened ? 'text-red-600' : 'text-slate-500'}`}
                    >
                      {submissionsChange.improved ? <TrendingUp size={14} /> : submissionsChange.worsened ? <TrendingDown size={14} /> : <Minus size={14} />}
                      {submissionsChange.change > 0 ? '+' : ''}{submissionsChange.change.toLocaleString()}
                    </span>
                  )}
                </div>
                {compareWithPrevious && submissionsChange && (
                  <p className="text-xs text-slate-500 mt-1">vs {previousMonth}</p>
                )}
                <p className="text-xs text-slate-500 mt-1">National avg: {Math.round(data.national.avgSubmissionsPerPractice).toLocaleString()}</p>
              </Card>

              {/* Rate per 1000 */}
              <Card className="bg-gradient-to-br from-purple-50 to-white border-purple-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Rate per 1000 Patients</p>
                <p className="text-[11px] text-slate-500">{selectedMonth}</p>
                <div className="flex items-center gap-2 mt-1">
                  <p className="text-3xl font-bold text-purple-700">{selectedPractice.ratePer1000.toFixed(1)}</p>
                  {compareWithPrevious && rateChange && (
                    <span
                      title={`Change since ${previousMonth}`}
                      className={`flex items-center text-sm ${rateChange.improved ? 'text-green-600' : rateChange.worsened ? 'text-red-600' : 'text-slate-500'}`}
                    >
                      {rateChange.improved ? <TrendingUp size={14} /> : rateChange.worsened ? <TrendingDown size={14} /> : <Minus size={14} />}
                      {rateChange.change > 0 ? '+' : ''}{rateChange.change.toFixed(1)}
                    </span>
                  )}
                </div>
                {compareWithPrevious && rateChange && (
                  <p className="text-xs text-slate-500 mt-1">vs {previousMonth}</p>
                )}
                <p className="text-xs text-slate-500 mt-1">National avg: {data.national.avgRatePer1000.toFixed(1)}</p>
              </Card>

              {/* List Size */}
              <Card className="bg-gradient-to-br from-teal-50 to-white border-teal-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Patient List Size</p>
                <p className="text-[11px] text-slate-500">{selectedMonth}</p>
                <p className="text-3xl font-bold text-teal-700 mt-1">{selectedPractice.listSize.toLocaleString()}</p>
                <p className="text-xs text-slate-500 mt-1">registered patients</p>
              </Card>

              {/* National Rank */}
              <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">National Ranking</p>
                <p className="text-[11px] text-slate-500">{selectedMonth}</p>
                <p className="text-3xl font-bold text-amber-700 mt-1">
                  {nationalRanking.rank ? `#${nationalRanking.rank}` : 'Not ranked'} <span className="text-sm text-slate-500">/ {nationalRanking.total.toLocaleString()}</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {nationalRanking.percentile != null ? `Top ${nationalRanking.percentile}% for adoption` : 'No eligible activity for this ranking'}
                </p>
              </Card>
            </div>

            {/* The one block on this tab that answers the date range rather than a
                single month. */}
            {rangeSummary && rangeSummary.monthsCounted > 1 && (
              <Card className="bg-gradient-to-br from-slate-50 to-white border-slate-200" data-testid="oc-range-summary">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-bold text-slate-800">Selected date range</h3>
                  <p className="text-xs text-slate-500">
                    {rangeSummary.firstMonth} – {rangeSummary.lastMonth}
                  </p>
                </div>
                <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-slate-600 font-semibold uppercase">Submissions in range</p>
                    <p className="text-2xl font-bold text-indigo-700">{rangeSummary.submissions.toLocaleString()}</p>
                    <p className="text-xs text-slate-500">across {rangeSummary.monthsCounted} months</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 font-semibold uppercase">Average per month</p>
                    <p className="text-2xl font-bold text-indigo-700">
                      {Math.round(rangeSummary.avgSubmissionsPerMonth).toLocaleString()}
                    </p>
                    <p className="text-xs text-slate-500">submissions</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 font-semibold uppercase">Rate per 1000 / month</p>
                    <p className="text-2xl font-bold text-purple-700">{rangeSummary.ratePer1000PerMonth.toFixed(1)}</p>
                    <p className="text-xs text-slate-500">registered patients</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 font-semibold uppercase">Medical share</p>
                    <p className="text-2xl font-bold text-blue-700">
                      {rangeSummary.submissions > 0
                        ? `${((rangeSummary.clinicalSubmissions / rangeSummary.submissions) * 100).toFixed(1)}%`
                        : '—'}
                    </p>
                    <p className="text-xs text-slate-500">of submissions in range</p>
                  </div>
                </div>
                {rangeSummary.unpublishedMonths > 0 && (
                  <p className="mt-3 text-xs text-slate-500">
                    Online consultation data is published from {rangeSummary.firstMonth} onwards, so the{' '}
                    {rangeSummary.unpublishedMonths} earlier month
                    {rangeSummary.unpublishedMonths === 1 ? '' : 's'} in your selected range{' '}
                    {rangeSummary.unpublishedMonths === 1 ? 'is' : 'are'} not counted here.
                  </p>
                )}
                {rangeSummary.missingMonths.length > 0 && (
                  <p className="mt-3 text-xs text-amber-700">
                    {rangeSummary.missingMonths.length} month{rangeSummary.missingMonths.length === 1 ? '' : 's'} in
                    this range {rangeSummary.missingMonths.length === 1 ? 'is' : 'are'} not included because this
                    practice has no participating online consultation data for{' '}
                    {rangeSummary.missingMonths.join(', ')}.
                  </p>
                )}
              </Card>
            )}

            {/* Where these numbers come from, and why they can differ from the
                practice's own online consultation dashboard. */}
            <OcSourceNote
              month={selectedMonth}
              practice={selectedPractice}
              previousMonth={previousMonth}
              previousPractice={prevPractice}
            />

            {/* Submission Type Breakdown */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Submission Type Breakdown</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="text-center p-4 bg-blue-50 rounded-lg">
                  <p className="text-xs text-slate-600 uppercase">Medical</p>
                  <p className="text-2xl font-bold text-blue-700">{selectedPractice.clinicalSubmissions.toLocaleString()}</p>
                  <p className="text-sm text-blue-600">{(selectedPractice.clinicalPct * 100).toFixed(1)}%</p>
                  <p className="text-xs text-slate-500">National: {(data.national.clinicalPct * 100).toFixed(1)}%</p>
                </div>
                <div className="text-center p-4 bg-green-50 rounded-lg">
                  <p className="text-xs text-slate-600 uppercase">Administrative</p>
                  <p className="text-2xl font-bold text-green-700">{selectedPractice.adminSubmissions.toLocaleString()}</p>
                  <p className="text-sm text-green-600">{(selectedPractice.adminPct * 100).toFixed(1)}%</p>
                  <p className="text-xs text-slate-500">National: {(data.national.adminPct * 100).toFixed(1)}%</p>
                </div>
                <div className="text-center p-4 bg-gray-50 rounded-lg">
                  <p className="text-xs text-slate-600 uppercase">Other/Unknown</p>
                  <p className="text-2xl font-bold text-gray-700">{selectedPractice.otherSubmissions.toLocaleString()}</p>
                  <p className="text-sm text-gray-600">{(selectedPractice.otherPct * 100).toFixed(1)}%</p>
                  <p className="text-xs text-slate-500">National: {(data.national.otherPct * 100).toFixed(1)}%</p>
                </div>
              </div>
            </Card>

            {/* Workforce Cross-over Metrics - Only show when workforce data available */}
            {workforceMetrics?.hasWorkforceData && (
              <Card className="bg-gradient-to-br from-slate-50 to-white border-slate-200">
                <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <Users size={20} className="text-blue-600" />
                  Workforce Context
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="text-center p-3 bg-white rounded-lg border border-slate-100">
                    <p className="text-xs text-slate-500 uppercase font-medium">GP WTE</p>
                    <p className="text-2xl font-bold text-slate-800">{workforceMetrics.gpWte?.toFixed(1) || 'N/A'}</p>
                    <p className="text-[10px] text-slate-400">Full-time equivalent</p>
                  </div>
                  <div className="text-center p-3 bg-white rounded-lg border border-slate-100">
                    <p className="text-xs text-slate-500 uppercase font-medium">Medical OC / GP WTE</p>
                    <p className="text-2xl font-bold text-indigo-600">{workforceMetrics.ocPerGpWte?.toFixed(0) || 'N/A'}</p>
                    <p className="text-[10px] text-slate-400">Submissions per GP WTE</p>
                  </div>
                  <div className="text-center p-3 bg-white rounded-lg border border-slate-100">
                    <p className="text-xs text-slate-500 uppercase font-medium">OC / Clinical WTE</p>
                    <p className="text-2xl font-bold text-purple-600">{workforceMetrics.ocPerClinicalWte?.toFixed(0) || 'N/A'}</p>
                    <p className="text-[10px] text-slate-400">Submissions per clinical WTE</p>
                  </div>
                  <div className="text-center p-3 bg-white rounded-lg border border-slate-100">
                    <p className="text-xs text-slate-500 uppercase font-medium">GP+OC / GP WTE</p>
                    <p className="text-2xl font-bold text-teal-600">{workforceMetrics.gpApptsAndOcPerGpWte?.toFixed(0) || 'N/A'}</p>
                    <p className="text-[10px] text-slate-400">GP Appts + Medical OC</p>
                  </div>
                </div>
              </Card>
            )}

            {/* System Supplier Market Share - moved to overview with themed colors */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Online Consultation System Suppliers</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {(() => {
                  const supplierStats = getSupplierStats(data.practices);
                  // Supplier color themes
                  const supplierColors = {
                    'Accurx': { bg: 'bg-teal-50', border: 'border-teal-200', text: 'text-teal-700' },
                    'eConsult': { bg: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-700' },
                    'TPP': { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-700' },
                    'SystmOne': { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-700' },
                    'Anima': { bg: 'bg-purple-50', border: 'border-purple-200', text: 'text-purple-700' },
                    'Continuum': { bg: 'bg-purple-50', border: 'border-purple-200', text: 'text-purple-700' },
                    'Silicon Practice': { bg: 'bg-pink-50', border: 'border-pink-200', text: 'text-pink-700' },
                    'FootFall': { bg: 'bg-pink-50', border: 'border-pink-200', text: 'text-pink-700' },
                    'Patchs': { bg: 'bg-sky-50', border: 'border-sky-200', text: 'text-sky-700' },
                    'Evergreen': { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700' },
                  };
                  const getColors = (name) => {
                    for (const key of Object.keys(supplierColors)) {
                      if (name.toLowerCase().includes(key.toLowerCase())) {
                        return supplierColors[key];
                      }
                    }
                    return { bg: 'bg-slate-50', border: 'border-slate-200', text: 'text-slate-700' };
                  };
                  return supplierStats.slice(0, 8).map((supplier) => {
                    const colors = getColors(supplier.name);
                    // Count unique PCNs and ICBs
                    const pcns = new Set();
                    const icbs = new Set();
                    data.practices.forEach(p => {
                      const pSupplier = p.supplier || (p.suppliers && p.suppliers.length > 0 ? p.suppliers.join(', ') : '');
                      if (pSupplier.toLowerCase().includes(supplier.name.toLowerCase())) {
                        if (p.pcnCode) pcns.add(p.pcnCode);
                        if (p.icbCode) icbs.add(p.icbCode);
                      }
                    });
                    return (
                      <div key={supplier.name} className={`text-center p-3 ${colors.bg} ${colors.border} border rounded-lg`}>
                        <p className="text-xs text-slate-600 truncate font-medium">{supplier.name}</p>
                        <p className={`text-xl font-bold ${colors.text}`}>{supplier.practiceCount.toLocaleString()}</p>
                        <p className="text-xs text-slate-500">practices</p>
                        <p className="text-[10px] text-slate-400 mt-1">{pcns.size} PCNs / {icbs.size} ICBs</p>
                      </div>
                    );
                  });
                })()}
              </div>
            </Card>

            {/* Rankings */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* National Ranking Detail */}
              <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
                <h4 className="text-sm font-bold text-amber-900 mb-2">National Position</h4>
                <div className="text-center">
                  <p className="text-3xl font-bold text-amber-700">{nationalRanking.rank ? `#${nationalRanking.rank}` : 'Not ranked'}</p>
                  <p className="text-sm text-slate-600">of {nationalRanking.total.toLocaleString()} practices</p>
                  <p className="text-xs text-amber-600 mt-1">{nationalRanking.percentile != null ? `Top ${nationalRanking.percentile}%` : 'No eligible activity'}</p>
                </div>
              </Card>

              {/* ICB Ranking */}
              <Card className="bg-gradient-to-br from-cyan-50 to-white border-cyan-200">
                <h4 className="text-sm font-bold text-cyan-900 mb-2">ICB Position</h4>
                <div className="text-center">
                  <p className="text-3xl font-bold text-cyan-700">{icbRanking.rank ? `#${icbRanking.rank}` : 'Not ranked'}</p>
                  <p className="text-sm text-slate-600">of {icbRanking.total} in ICB</p>
                  <p className="text-xs text-cyan-600 mt-1">{icbRanking.percentile != null ? `Top ${icbRanking.percentile}%` : 'No eligible activity'}</p>
                </div>
              </Card>

              {/* PCN Ranking */}
              <Card className="bg-gradient-to-br from-violet-50 to-white border-violet-200">
                <h4 className="text-sm font-bold text-violet-900 mb-2">PCN Position</h4>
                <div className="text-center">
                  <p className="text-3xl font-bold text-violet-700">{pcnRanking.rank ? `#${pcnRanking.rank}` : 'Not ranked'}</p>
                  <p className="text-sm text-slate-600">of {pcnRanking.total} in PCN</p>
                </div>
              </Card>
            </div>

            {/* PCN Practice League */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">{pcnRanking.pcnName} - Practice Rankings</h3>
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <div className="inline-block min-w-full align-middle">
                  <div className="overflow-hidden sm:rounded-lg">
                    <table className="min-w-full text-sm">
                      <thead className="bg-slate-100 border-b-2 border-slate-200">
                        <tr>
                          <th className="text-left p-3 font-semibold text-slate-700">Rank</th>
                          <th className="text-left p-3 font-semibold text-slate-700">Practice</th>
                          <th className="text-left p-3 font-semibold text-slate-700">Supplier</th>
                          <th className="text-right p-3 font-semibold text-slate-700">Rate/1000</th>
                          <th className="text-right p-3 font-semibold text-slate-700">Submissions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pcnRanking.practices.map((practice, idx) => {
                          const isSelected = practice.odsCode === selectedPractice.odsCode;
                          return (
                            <tr key={practice.odsCode} className={`border-b border-slate-100 ${isSelected ? 'bg-indigo-100 font-semibold' : 'hover:bg-slate-50'}`}>
                              <td className="p-3">{idx + 1}</td>
                              <td className="p-3">
                                <div className="font-medium">{practice.gpName}</div>
                                <div className="text-xs text-slate-500">{practice.odsCode}</div>
                              </td>
                              <td className="p-3 text-xs text-slate-600">{practice.supplier || (practice.suppliers && practice.suppliers.length > 0 ? practice.suppliers.join(', ') : '-')}</td>
                              <td className="p-3 text-right text-indigo-600 font-medium">{practice.ratePer1000.toFixed(1)}</td>
                              <td className="p-3 text-right">{practice.submissions.toLocaleString()}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </Card>
          </>
        );
      })()}

      {/* TRENDS TAB */}
      {selectedPractice && activeTab === 'trends' && compareWithPrevious && (() => {
        // Build aligned historical data for charts (include months even if practice missing)
        const history = chartMonths.map(month => {
          const label = `${month.split(' ')[0].substring(0, 3)} ${month.split(' ')[1].substring(2)}`;
          const monthData = allMonthsData[month];
          const practice = monthData?.practices.find(p => p.odsCode === selectedPractice.odsCode);
          return {
            month: label,
            submissions: practice ? practice.submissions : null,
            ratePer1000: practice ? practice.ratePer1000 : null,
            clinicalPct: practice ? practice.clinicalPct * 100 : null,
            adminPct: practice ? practice.adminPct * 100 : null,
            avgRatePer1000: monthData?.national.avgRatePer1000 ?? null,
            totalSubmissions: monthData?.national.totalSubmissions ?? null,
          };
        });

        const practiceHistory = history;
        const nationalHistory = history;

        return (
          <>
            {/* Submissions Over Time */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Submissions Over Time</h3>
              <div className="h-64">
                <Bar
                  data={{
                    labels: practiceHistory.map(d => d.month),
                    datasets: [{
                      label: 'Total Submissions',
                      data: practiceHistory.map(d => d.submissions),
                      backgroundColor: 'rgba(99, 102, 241, 0.7)',
                      borderColor: 'rgb(99, 102, 241)',
                      borderWidth: 1,
                    }]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      y: { beginAtZero: true, title: { display: true, text: 'Submissions' } }
                    }
                  }}
                />
              </div>
            </Card>

            {/* Rate per 1000 Trend */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Rate per 1000 Patients Trend</h3>
              <div className="h-64">
                <Line
                  data={{
                    labels: practiceHistory.map(d => d.month),
                    datasets: [
                      {
                        label: 'Your Practice',
                        data: practiceHistory.map(d => d.ratePer1000),
                        borderColor: 'rgb(99, 102, 241)',
                        backgroundColor: 'rgba(99, 102, 241, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'National Average',
                        data: nationalHistory.map(d => d.avgRatePer1000),
                        borderColor: 'rgb(156, 163, 175)',
                        borderDash: [5, 5],
                        tension: 0.3,
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'top' } },
                    scales: {
                      y: { beginAtZero: true, title: { display: true, text: 'Rate per 1000' } }
                    }
                  }}
                />
              </div>
            </Card>

            {/* Submission Type Mix Over Time */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Submission Type Mix Over Time</h3>
              <div className="h-64">
                <Line
                  data={{
                    labels: practiceHistory.map(d => d.month),
                    datasets: [
                      {
                        label: 'Medical %',
                        data: practiceHistory.map(d => d.clinicalPct),
                        borderColor: 'rgb(59, 130, 246)',
                        backgroundColor: 'rgba(59, 130, 246, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'Administrative %',
                        data: practiceHistory.map(d => d.adminPct),
                        borderColor: 'rgb(34, 197, 94)',
                        backgroundColor: 'rgba(34, 197, 94, 0.1)',
                        fill: true,
                        tension: 0.3,
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'top' } },
                    scales: {
                      y: { beginAtZero: true, max: 100, title: { display: true, text: 'Percentage' } }
                    }
                  }}
                />
              </div>
            </Card>

            {/* National Trend */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">National Submissions Trend</h3>
              <div className="h-64">
                <Line
                  data={{
                    labels: nationalHistory.map(d => d.month),
                    datasets: [{
                      label: 'Total National Submissions',
                      data: nationalHistory.map(d => d.totalSubmissions),
                      borderColor: 'rgb(168, 85, 247)',
                      backgroundColor: 'rgba(168, 85, 247, 0.1)',
                      fill: true,
                      tension: 0.3,
                    }]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      y: {
                        beginAtZero: false,
                        title: { display: true, text: 'Total Submissions' },
                        ticks: { callback: (v) => (v / 1000000).toFixed(1) + 'M' }
                      }
                    }
                  }}
                />
              </div>
            </Card>

            {/* Consistency Section */}
            {consistencyData.practiceScores[selectedPractice.odsCode] && (
              <Card className="bg-gradient-to-br from-sky-50 to-white border-sky-200">
                <h3 className="text-lg font-bold text-sky-900 mb-3">Your Practice's Consistency</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <p className="text-xs text-slate-600 uppercase">Consistency Score</p>
                    <p className="text-2xl font-bold text-sky-700">
                      {consistencyData.practiceScores[selectedPractice.odsCode].consistencyScore.toFixed(0)}
                      <span className="text-sm text-slate-500">/100</span>
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 uppercase">Variation (Std Dev)</p>
                    <p className="text-2xl font-bold text-slate-800">
                      ±{consistencyData.practiceScores[selectedPractice.odsCode].stdDev.toFixed(1)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 uppercase">Range</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {consistencyData.practiceScores[selectedPractice.odsCode].range.toFixed(1)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 uppercase">Avg Rate/1000</p>
                    <p className="text-2xl font-bold text-slate-800">
                      {consistencyData.practiceScores[selectedPractice.odsCode].avgRate.toFixed(1)}
                    </p>
                  </div>
                </div>
              </Card>
            )}

            {/* Most Consistent/Volatile Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Most Consistent */}
              <Card className="bg-gradient-to-br from-sky-50 to-white border-sky-200">
                <h3 className="text-lg font-bold text-sky-900 mb-4">Top 10 Most Consistent</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-sky-100">
                      <tr>
                        <th className="text-left p-2">Practice</th>
                        <th className="text-right p-2">Avg Rate</th>
                        <th className="text-right p-2">Std Dev</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consistencyData.consistent.map((practice) => (
                        <tr key={practice.odsCode} className={`border-b ${practice.odsCode === selectedPractice.odsCode ? 'bg-sky-200 font-semibold' : ''}`}>
                          <td className="p-2 text-xs">{practice.gpName}</td>
                          <td className="p-2 text-right">{practice.avgRate.toFixed(1)}</td>
                          <td className="p-2 text-right text-sky-600">±{practice.stdDev.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Most Volatile */}
              <Card className="bg-gradient-to-br from-orange-50 to-white border-orange-200">
                <h3 className="text-lg font-bold text-orange-900 mb-4">Top 10 Most Volatile</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-orange-100">
                      <tr>
                        <th className="text-left p-2">Practice</th>
                        <th className="text-right p-2">Avg Rate</th>
                        <th className="text-right p-2">Std Dev</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consistencyData.volatile.map((practice) => (
                        <tr key={practice.odsCode} className={`border-b ${practice.odsCode === selectedPractice.odsCode ? 'bg-orange-200 font-semibold' : ''}`}>
                          <td className="p-2 text-xs">{practice.gpName}</td>
                          <td className="p-2 text-right">{practice.avgRate.toFixed(1)}</td>
                          <td className="p-2 text-right text-orange-600">±{practice.stdDev.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </>
        );
      })()}

      {/* LEADERBOARDS TAB */}
      {selectedPractice && activeTab === 'leaderboards' && (() => {
        const pcnAverages = calculateOCPCNAverages(data.practices);
        const pcnNationalRanking = getOCPCNNationalRanking(selectedPractice.pcnCode, pcnAverages);
        const pcnICBRanking = getOCPCNICBRanking(selectedPractice.pcnCode, selectedPractice.icbCode, pcnAverages);

        // All practices ranked by rate (for practice-centric leaderboard)
        const allByRate = [...data.practices]
          .filter(p => p.participation === 1 && p.ratePer1000 > 0 && (p.listSize || 0) >= 1500)
          .sort((a, b) => b.ratePer1000 - a.ratePer1000);

        // All practices ranked by medical rate
        const allByMedical = [...data.practices]
          .filter(p => p.participation === 1 && p.clinicalPer1000 > 0 && (p.listSize || 0) >= 1500)
          .sort((a, b) => b.clinicalPer1000 - a.clinicalPer1000);

        // All practices ranked by admin rate
        const allByAdmin = [...data.practices]
          .filter(p => p.participation === 1 && p.adminPer1000 > 0 && (p.listSize || 0) >= 1500)
          .sort((a, b) => b.adminPer1000 - a.adminPer1000);

        // All PCNs ranked
        const allPCNs = pcnAverages.filter(p => p.practiceCount > 1);

        return (
          <>
            {/* PCN Performance Summary */}
            <Card className="bg-gradient-to-br from-cyan-50 to-white border-cyan-200">
              <h3 className="text-lg font-bold text-slate-800 mb-4">Your PCN Performance</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-600 uppercase mb-1">National PCN Ranking</p>
                  <p className="text-2xl font-bold text-slate-800">
                    {pcnNationalRanking.rank ? `#${pcnNationalRanking.rank}` : 'Not ranked'} <span className="text-sm text-slate-500">/ {pcnNationalRanking.total.toLocaleString()}</span>
                  </p>
                  <p className="text-sm text-slate-600 mt-1">{pcnNationalRanking.percentile != null ? `Top ${pcnNationalRanking.percentile}% of PCNs` : 'No eligible activity'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600 uppercase mb-1">ICB PCN Ranking</p>
                  <p className="text-2xl font-bold text-slate-800">
                    {pcnICBRanking.rank ? `#${pcnICBRanking.rank}` : 'Not ranked'} <span className="text-sm text-slate-500">/ {pcnICBRanking.total}</span>
                  </p>
                  <p className="text-sm text-slate-600 mt-1">Within {selectedPractice.icbName}</p>
                </div>
              </div>
            </Card>

            <PracticeCentricLeaderboard
              title="Practices by Rate per 1000"
              rankedItems={allByRate}
              selectedOdsCode={selectedPractice.odsCode}
              colorTheme="indigo"
              columns={[
                { key: 'practice', header: 'Practice', render: (p) => (<><div className="font-medium">{p.gpName}</div><div className="text-xs text-slate-500">{p.odsCode}</div></>), truncate: true },
                { key: 'pcnName', header: 'PCN', render: (p) => <span className="text-xs text-slate-600">{p.pcnName}</span> },
                { key: 'supplier', header: 'Supplier', render: (p) => <span className="text-xs text-slate-600">{p.supplier || (p.suppliers?.length > 0 ? p.suppliers.join(', ') : '-')}</span> },
                { key: 'ratePer1000', header: 'Rate/1000', align: 'right', render: (p) => <span className="text-indigo-600 font-medium">{p.ratePer1000.toFixed(1)}</span> },
                { key: 'submissions', header: 'Submissions', align: 'right', render: (p) => p.submissions.toLocaleString() },
              ]}
            />

            <PracticeCentricLeaderboard
              title="Practices by Medical Rate per 1000"
              rankedItems={allByMedical}
              selectedOdsCode={selectedPractice.odsCode}
              colorTheme="blue"
              columns={[
                { key: 'practice', header: 'Practice', render: (p) => (<><div className="font-medium">{p.gpName}</div><div className="text-xs text-slate-500">{p.odsCode}</div></>), truncate: true },
                { key: 'pcnName', header: 'PCN', render: (p) => <span className="text-xs text-slate-600">{p.pcnName}</span> },
                { key: 'clinicalPer1000', header: 'Medical/1000', align: 'right', render: (p) => <span className="text-blue-600 font-medium">{p.clinicalPer1000.toFixed(1)}</span> },
                { key: 'clinicalSubmissions', header: 'Medical Subs', align: 'right', render: (p) => p.clinicalSubmissions.toLocaleString() },
              ]}
            />

            <PracticeCentricLeaderboard
              title="Practices by Admin Rate per 1000"
              rankedItems={allByAdmin}
              selectedOdsCode={selectedPractice.odsCode}
              colorTheme="green"
              columns={[
                { key: 'practice', header: 'Practice', render: (p) => (<><div className="font-medium">{p.gpName}</div><div className="text-xs text-slate-500">{p.odsCode}</div></>), truncate: true },
                { key: 'pcnName', header: 'PCN', render: (p) => <span className="text-xs text-slate-600">{p.pcnName}</span> },
                { key: 'adminPer1000', header: 'Admin/1000', align: 'right', render: (p) => <span className="text-green-600 font-medium">{p.adminPer1000.toFixed(1)}</span> },
                { key: 'adminSubmissions', header: 'Admin Subs', align: 'right', render: (p) => p.adminSubmissions.toLocaleString() },
              ]}
            />

            <PracticeCentricLeaderboard
              title="PCNs by Rate per 1000"
              rankedItems={allPCNs}
              selectedOdsCode={selectedPractice.pcnCode}
              odsCodeAccessor="pcnCode"
              colorTheme="indigo"
              columns={[
                { key: 'pcn', header: 'PCN', render: (p) => (<><div className="font-medium">{p.pcnName}</div><div className="text-xs text-slate-500">{p.pcnCode}</div></>), truncate: true },
                { key: 'icbName', header: 'ICB', render: (p) => <span className="text-xs text-slate-600">{p.icbName}</span> },
                { key: 'avgRatePer1000', header: 'Avg Rate/1000', align: 'right', render: (p) => <span className="text-indigo-600 font-medium">{p.avgRatePer1000.toFixed(1)}</span> },
                { key: 'totalSubmissions', header: 'Total Subs', align: 'right', render: (p) => p.totalSubmissions.toLocaleString() },
                { key: 'practiceCount', header: 'Practices', align: 'right' },
              ]}
            />

            {/* PCN Performance in Same ICB */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">
                PCN Performance in {selectedPractice.icbName}
              </h3>
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <div className="inline-block min-w-full align-middle">
                  <div className="overflow-hidden sm:rounded-lg">
                    <table className="min-w-full text-sm">
                      <thead className="bg-slate-100 border-b-2 border-slate-200">
                        <tr>
                          <th className="text-left p-3 font-semibold text-slate-700">Rank</th>
                          <th className="text-left p-3 font-semibold text-slate-700">PCN</th>
                          <th className="text-right p-3 font-semibold text-slate-700">Avg Rate/1000</th>
                          <th className="text-right p-3 font-semibold text-slate-700">Practices</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pcnICBRanking.pcns.map((pcn, idx) => {
                          const isUserPCN = pcn.pcnCode === selectedPractice.pcnCode;
                          return (
                            <tr
                              key={pcn.pcnCode}
                              className={`border-b border-slate-100 ${isUserPCN ? 'bg-purple-100 font-semibold' : 'hover:bg-slate-50'}`}
                            >
                              <td className="p-3">{idx + 1}</td>
                              <td className="p-3">
                                <div className="font-medium">{pcn.pcnName}</div>
                                <div className="text-xs text-slate-500">{pcn.pcnCode}</div>
                              </td>
                              <td className="p-3 text-right">
                                <span className={pcn.avgRatePer1000 > data.national.avgRatePer1000 ? 'text-green-600 font-medium' : ''}>
                                  {pcn.avgRatePer1000.toFixed(1)}
                                </span>
                              </td>
                              <td className="p-3 text-right">{pcn.practiceCount}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </Card>
          </>
        );
      })()}

      {/* PER 1000 TAB */}
      {selectedPractice && activeTab === 'per1000' && (() => {
        // Practices ranked by rate per 1000
        const rankedByRate = [...data.practices]
          .filter(p => p.participation === 1 && p.ratePer1000 > 0)
          .sort((a, b) => b.ratePer1000 - a.ratePer1000);

        const eligiblePracticeRank = getCompetitionRank(
          rankedByRate,
          selectedPractice.odsCode,
          p => p.ratePer1000,
        );

        // Clinical rate ranking
        const rankedByClinical = [...data.practices]
          .filter(p => p.participation === 1 && p.clinicalPer1000 > 0)
          .sort((a, b) => b.clinicalPer1000 - a.clinicalPer1000);

        // Admin rate ranking
        const rankedByAdmin = [...data.practices]
          .filter(p => p.participation === 1 && p.adminPer1000 > 0)
          .sort((a, b) => b.adminPer1000 - a.adminPer1000);
        const clinicalRank = getCompetitionRank(rankedByClinical, selectedPractice.odsCode, p => p.clinicalPer1000);
        const adminRank = getCompetitionRank(rankedByAdmin, selectedPractice.odsCode, p => p.adminPer1000);

        return (
          <>
            {/* Per 1000 Summary Tiles */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="bg-gradient-to-br from-purple-50 to-white border-purple-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Total Rate / 1000</p>
                <p className={`text-3xl font-bold mt-1 ${
                  selectedPractice.ratePer1000 > data.national.avgRatePer1000 ? 'text-green-600' :
                  selectedPractice.ratePer1000 < data.national.avgRatePer1000 ? 'text-red-600' :
                  'text-slate-800'
                }`}>{selectedPractice.ratePer1000.toFixed(1)}</p>
                <p className="text-xs text-slate-500 mt-1">National: {data.national.avgRatePer1000.toFixed(1)}</p>
              </Card>

              <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Medical / 1000</p>
                <p className="text-3xl font-bold text-blue-700 mt-1">{selectedPractice.clinicalPer1000.toFixed(1)}</p>
                <p className="text-xs text-slate-500 mt-1">{(selectedPractice.clinicalPct * 100).toFixed(0)}% of total</p>
              </Card>

              <Card className="bg-gradient-to-br from-green-50 to-white border-green-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Administrative / 1000</p>
                <p className="text-3xl font-bold text-green-700 mt-1">{selectedPractice.adminPer1000.toFixed(1)}</p>
                <p className="text-xs text-slate-500 mt-1">{(selectedPractice.adminPct * 100).toFixed(0)}% of total</p>
              </Card>

              <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
                <p className="text-xs text-slate-600 font-semibold uppercase">Your Ranking</p>
                <p className="text-3xl font-bold text-amber-700 mt-1">
                  {eligiblePracticeRank ? `#${eligiblePracticeRank}` : 'Not ranked'} <span className="text-sm text-slate-500">/ {rankedByRate.length.toLocaleString()}</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">Rank 1 = highest adoption</p>
              </Card>
            </div>

            {/* Type Breakdown Per 1000 - Doughnut Chart */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Submission Type Breakdown</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="h-64">
                  <Doughnut
                    data={{
                      labels: ['Medical', 'Administrative', 'Other'],
                      datasets: [{
                        data: [
                          selectedPractice.clinicalPer1000,
                          selectedPractice.adminPer1000,
                          selectedPractice.otherPer1000
                        ],
                        backgroundColor: [
                          'rgba(59, 130, 246, 0.8)',
                          'rgba(34, 197, 94, 0.8)',
                          'rgba(156, 163, 175, 0.8)'
                        ],
                        borderColor: [
                          'rgb(59, 130, 246)',
                          'rgb(34, 197, 94)',
                          'rgb(156, 163, 175)'
                        ],
                        borderWidth: 1
                      }]
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: {
                        legend: { position: 'bottom' },
                        title: { display: true, text: 'Your Practice (per 1000 pts)' }
                      }
                    }}
                  />
                </div>
                <div className="space-y-4">
                  <div className="p-4 bg-blue-50 rounded-lg">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-blue-800">Medical</span>
                      <span className="text-blue-700 font-bold">{selectedPractice.clinicalPer1000.toFixed(1)} / 1000</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{clinicalRank ? `Rank #${clinicalRank} nationally` : 'Not ranked nationally'}</p>
                  </div>
                  <div className="p-4 bg-green-50 rounded-lg">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-green-800">Administrative</span>
                      <span className="text-green-700 font-bold">{selectedPractice.adminPer1000.toFixed(1)} / 1000</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{adminRank ? `Rank #${adminRank} nationally` : 'Not ranked nationally'}</p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-gray-800">Other/Unknown</span>
                      <span className="text-gray-700 font-bold">{selectedPractice.otherPer1000.toFixed(1)} / 1000</span>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            {/* Top 20 by Medical Rate */}
            <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
              <h3 className="text-lg font-bold text-blue-900 mb-4">Top 20 Practices (Medical Submissions / 1000)</h3>
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <div className="inline-block min-w-full align-middle">
                  <div className="overflow-hidden sm:rounded-lg">
                    <table className="min-w-full text-sm">
                      <thead className="bg-blue-100 border-b-2 border-blue-200">
                        <tr>
                          <th className="text-left p-3 font-semibold text-blue-900">Rank</th>
                          <th className="text-left p-3 font-semibold text-blue-900">Practice</th>
                          <th className="text-left p-3 font-semibold text-blue-900">PCN</th>
                          <th className="text-right p-3 font-semibold text-blue-900">Medical/1000</th>
                          <th className="text-right p-3 font-semibold text-blue-900">Total Rate</th>
                          <th className="text-right p-3 font-semibold text-blue-900">Medical %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rankedByClinical.slice(0, 20).map((practice, idx) => {
                          const isSelected = practice.odsCode === selectedPractice.odsCode;
                          return (
                            <tr key={practice.odsCode} className={`border-b border-blue-100 ${isSelected ? 'bg-blue-200 font-semibold' : 'hover:bg-blue-50'}`}>
                              <td className="p-3 font-medium">{idx + 1}</td>
                              <td className="p-3">
                                <div className="font-medium">{practice.gpName}</div>
                                <div className="text-xs text-slate-500">{practice.odsCode}</div>
                              </td>
                              <td className="p-3 text-xs text-slate-600">{practice.pcnName}</td>
                              <td className="p-3 text-right text-blue-600 font-bold">{practice.clinicalPer1000.toFixed(1)}</td>
                              <td className="p-3 text-right">{practice.ratePer1000.toFixed(1)}</td>
                              <td className="p-3 text-right">{(practice.clinicalPct * 100).toFixed(0)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </Card>

            {/* Top 20 by Admin Rate */}
            <Card className="bg-gradient-to-br from-green-50 to-white border-green-200">
              <h3 className="text-lg font-bold text-green-900 mb-4">Top 20 Practices (Administrative / 1000)</h3>
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <div className="inline-block min-w-full align-middle">
                  <div className="overflow-hidden sm:rounded-lg">
                    <table className="min-w-full text-sm">
                      <thead className="bg-green-100 border-b-2 border-green-200">
                        <tr>
                          <th className="text-left p-3 font-semibold text-green-900">Rank</th>
                          <th className="text-left p-3 font-semibold text-green-900">Practice</th>
                          <th className="text-left p-3 font-semibold text-green-900">PCN</th>
                          <th className="text-right p-3 font-semibold text-green-900">Admin/1000</th>
                          <th className="text-right p-3 font-semibold text-green-900">Total Rate</th>
                          <th className="text-right p-3 font-semibold text-green-900">Admin %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rankedByAdmin.slice(0, 20).map((practice, idx) => {
                          const isSelected = practice.odsCode === selectedPractice.odsCode;
                          return (
                            <tr key={practice.odsCode} className={`border-b border-green-100 ${isSelected ? 'bg-green-200 font-semibold' : 'hover:bg-green-50'}`}>
                              <td className="p-3 font-medium">{idx + 1}</td>
                              <td className="p-3">
                                <div className="font-medium">{practice.gpName}</div>
                                <div className="text-xs text-slate-500">{practice.odsCode}</div>
                              </td>
                              <td className="p-3 text-xs text-slate-600">{practice.pcnName}</td>
                              <td className="p-3 text-right text-green-600 font-bold">{practice.adminPer1000.toFixed(1)}</td>
                              <td className="p-3 text-right">{practice.ratePer1000.toFixed(1)}</td>
                              <td className="p-3 text-right">{(practice.adminPct * 100).toFixed(0)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </Card>
          </>
        );
      })()}

      {/* FORECASTING TAB */}
      {selectedPractice && activeTab === 'forecasting' && compareWithPrevious && practiceTrendData && practiceTrendData.length >= 3 && (() => {
        // Forecast submissions
        const submissionsForecast = forecastValues(
          practiceTrendData.map(d => ({ value: d.submissions })),
          3
        );

        // Forecast rate per 1000
        const rateForecast = forecastValues(
          practiceTrendData.map(d => ({ value: d.ratePer1000 })),
          3
        );

        // Forecast medical (clinical) submissions
        const clinicalForecast = forecastValues(
          practiceTrendData.map(d => ({ value: d.clinicalSubmissions || 0 })),
          3
        );

        // Forecast admin submissions
        const adminForecast = forecastValues(
          practiceTrendData.map(d => ({ value: d.adminSubmissions || 0 })),
          3
        );

        // Get next months labels
        const lastMonth = chartMonths[chartMonths.length - 1];
        const [lastMonthName, lastYear] = lastMonth.split(' ');
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const lastMonthIdx = monthNames.indexOf(lastMonthName);

        const futureMonths = [];
        for (let i = 1; i <= 3; i++) {
          const nextMonthIdx = (lastMonthIdx + i) % 12;
          const nextYear = lastMonthIdx + i > 11 ? parseInt(lastYear) + 1 : parseInt(lastYear);
          futureMonths.push(`${monthNames[nextMonthIdx]} ${nextYear}`);
        }

        // Build chart data with forecast
        const historicalLabels = practiceTrendData.map(d => d.month.split(' ')[0].substring(0, 3) + ' ' + d.month.split(' ')[1].substring(2));
        const forecastLabels = futureMonths.map(m => m.split(' ')[0].substring(0, 3) + ' ' + m.split(' ')[1].substring(2));
        const allLabels = [...historicalLabels, ...forecastLabels];

        const historicalSubmissions = practiceTrendData.map(d => d.submissions);
        const forecastedSubmissions = submissionsForecast.forecasts.map(f => f.value);

        const historicalRates = practiceTrendData.map(d => d.ratePer1000);
        const forecastedRates = rateForecast.forecasts.map(f => f.value);

        const historicalClinical = practiceTrendData.map(d => d.clinicalSubmissions || 0);
        const forecastedClinical = clinicalForecast.forecasts.map(f => f.value);
        const historicalAdmin = practiceTrendData.map(d => d.adminSubmissions || 0);
        const forecastedAdmin = adminForecast.forecasts.map(f => f.value);

        // Year-over-year comparison
        const yoyData = [];
        chartMonths.forEach(month => {
          const [monthName, year] = month.split(' ');
          const currentData = allMonthsData[month];
          const previousYearMonth = `${monthName} ${parseInt(year) - 1}`;
          const prevData = allMonthsData[previousYearMonth];

          if (currentData && prevData) {
            const currentPractice = currentData.practices.find(p => p.odsCode === selectedPractice.odsCode);
            const prevPractice = prevData.practices.find(p => p.odsCode === selectedPractice.odsCode);

            if (currentPractice && prevPractice) {
              yoyData.push({
                month: monthName,
                year: parseInt(year),
                currentSubmissions: currentPractice.submissions,
                prevSubmissions: prevPractice.submissions,
                change: ((currentPractice.submissions - prevPractice.submissions) / prevPractice.submissions * 100).toFixed(1)
              });
            }
          }
        });

        return (
          <>
            {/* Forecast Summary */}
            <Card className="bg-gradient-to-r from-purple-100 via-indigo-100 to-blue-100 border-2 border-purple-300">
              <div className="text-center py-2">
                <h2 className="text-xl font-bold text-slate-800">🔮 3-Month Forecast</h2>
                <p className="text-sm text-slate-600 mt-1">Based on {practiceTrendData.length} months of historical data</p>
              </div>
            </Card>

            {/* Forecast Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="bg-gradient-to-br from-indigo-50 to-white border-indigo-200">
                <h4 className="text-sm font-bold text-indigo-900 mb-2">Trend Direction</h4>
                <div className="text-center">
                  <div className="text-4xl mb-2">
                    {submissionsForecast.trend === 'increasing' ? '📈' : submissionsForecast.trend === 'decreasing' ? '📉' : '➡️'}
                  </div>
                  <p className="text-lg font-bold text-indigo-700 capitalize">{submissionsForecast.trend}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {submissionsForecast.monthlyChange > 0 ? '+' : ''}{submissionsForecast.monthlyChange.toFixed(0)} submissions/month
                  </p>
                </div>
              </Card>

              <Card className="bg-gradient-to-br from-purple-50 to-white border-purple-200">
                <h4 className="text-sm font-bold text-purple-900 mb-2">Forecast Confidence</h4>
                <div className="text-center">
                  <p className="text-3xl font-bold text-purple-700">{(submissionsForecast.r2 * 100).toFixed(0)}%</p>
                  <p className="text-xs text-slate-500 mt-1">R² correlation</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {submissionsForecast.r2 > 0.8 ? 'High reliability' : submissionsForecast.r2 > 0.5 ? 'Moderate reliability' : 'Low reliability'}
                  </p>
                </div>
              </Card>

              <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
                <h4 className="text-sm font-bold text-blue-900 mb-2">Next Month Forecast</h4>
                <div className="text-center">
                  <p className="text-3xl font-bold text-blue-700">{Math.round(forecastedSubmissions[0]).toLocaleString()}</p>
                  <p className="text-xs text-slate-500 mt-1">predicted submissions</p>
                  <p className="text-xs text-slate-400 mt-1">{futureMonths[0]}</p>
                </div>
              </Card>
            </div>

            {/* Medical vs Admin Forecast Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-200">
                <h4 className="text-sm font-bold text-blue-900 mb-2">Medical Submissions Forecast</h4>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold text-blue-700">{Math.round(forecastedClinical[0]).toLocaleString()}</p>
                    <p className="text-xs text-slate-500">Next month ({futureMonths[0]})</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-blue-600 capitalize">{clinicalForecast.trend}</p>
                    <p className="text-xs text-slate-400">R²: {(clinicalForecast.r2 * 100).toFixed(0)}%</p>
                  </div>
                </div>
              </Card>
              <Card className="bg-gradient-to-br from-green-50 to-white border-green-200">
                <h4 className="text-sm font-bold text-green-900 mb-2">Admin Submissions Forecast</h4>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold text-green-700">{Math.round(forecastedAdmin[0]).toLocaleString()}</p>
                    <p className="text-xs text-slate-500">Next month ({futureMonths[0]})</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-green-600 capitalize">{adminForecast.trend}</p>
                    <p className="text-xs text-slate-400">R²: {(adminForecast.r2 * 100).toFixed(0)}%</p>
                  </div>
                </div>
              </Card>
            </div>

            {/* Medical Forecast Chart */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Medical Submissions Forecast</h3>
              <div className="h-64">
                <Line
                  data={{
                    labels: allLabels,
                    datasets: [
                      {
                        label: 'Historical Medical',
                        data: [...historicalClinical, ...new Array(3).fill(null)],
                        borderColor: '#005EB8',
                        backgroundColor: 'rgba(0, 94, 184, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'Forecast Medical',
                        data: [...new Array(historicalClinical.length - 1).fill(null), historicalClinical[historicalClinical.length - 1], ...forecastedClinical],
                        borderColor: '#005EB8',
                        borderDash: [5, 5],
                        pointStyle: 'triangle',
                        tension: 0.3,
                      },
                    ],
                  }}
                  options={{ ...commonOptions, maintainAspectRatio: false }}
                />
              </div>
            </Card>

            {/* Admin Forecast Chart */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Admin Submissions Forecast</h3>
              <div className="h-64">
                <Line
                  data={{
                    labels: allLabels,
                    datasets: [
                      {
                        label: 'Historical Admin',
                        data: [...historicalAdmin, ...new Array(3).fill(null)],
                        borderColor: '#009639',
                        backgroundColor: 'rgba(0, 150, 57, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'Forecast Admin',
                        data: [...new Array(historicalAdmin.length - 1).fill(null), historicalAdmin[historicalAdmin.length - 1], ...forecastedAdmin],
                        borderColor: '#009639',
                        borderDash: [5, 5],
                        pointStyle: 'triangle',
                        tension: 0.3,
                      },
                    ],
                  }}
                  options={{ ...commonOptions, maintainAspectRatio: false }}
                />
              </div>
            </Card>

            {/* Total Submissions Forecast Chart */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Total Submissions Forecast</h3>
              <div className="h-72">
                <Line
                  data={{
                    labels: allLabels,
                    datasets: [
                      {
                        label: 'Historical',
                        data: [...historicalSubmissions, ...new Array(3).fill(null)],
                        borderColor: 'rgb(99, 102, 241)',
                        backgroundColor: 'rgba(99, 102, 241, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'Forecast',
                        data: [...new Array(historicalSubmissions.length - 1).fill(null), historicalSubmissions[historicalSubmissions.length - 1], ...forecastedSubmissions],
                        borderColor: 'rgb(168, 85, 247)',
                        borderDash: [5, 5],
                        backgroundColor: 'rgba(168, 85, 247, 0.1)',
                        fill: true,
                        tension: 0.3,
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'top' } },
                    scales: {
                      y: { beginAtZero: false, title: { display: true, text: 'Submissions' } }
                    }
                  }}
                />
              </div>
            </Card>

            {/* Rate Forecast Chart */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Rate per 1000 Forecast</h3>
              <div className="h-72">
                <Line
                  data={{
                    labels: allLabels,
                    datasets: [
                      {
                        label: 'Historical',
                        data: [...historicalRates, ...new Array(3).fill(null)],
                        borderColor: 'rgb(34, 197, 94)',
                        backgroundColor: 'rgba(34, 197, 94, 0.1)',
                        fill: true,
                        tension: 0.3,
                      },
                      {
                        label: 'Forecast',
                        data: [...new Array(historicalRates.length - 1).fill(null), historicalRates[historicalRates.length - 1], ...forecastedRates],
                        borderColor: 'rgb(16, 185, 129)',
                        borderDash: [5, 5],
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        fill: true,
                        tension: 0.3,
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'top' } },
                    scales: {
                      y: { beginAtZero: false, title: { display: true, text: 'Rate per 1000' } }
                    }
                  }}
                />
              </div>
            </Card>

            {/* Forecast Table */}
            <Card>
              <h3 className="text-lg font-bold text-slate-800 mb-4">3-Month Forecast Details</h3>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="text-left p-3">Month</th>
                      <th className="text-right p-3">Predicted Submissions</th>
                      <th className="text-right p-3">Predicted Rate/1000</th>
                      <th className="text-right p-3">Change from Current</th>
                    </tr>
                  </thead>
                  <tbody>
                    {futureMonths.map((month, idx) => {
                      const subChange = forecastedSubmissions[idx] - selectedPractice.submissions;
                      return (
                        <tr key={month} className="border-b">
                          <td className="p-3 font-medium">{month}</td>
                          <td className="p-3 text-right text-indigo-600 font-bold">{Math.round(forecastedSubmissions[idx]).toLocaleString()}</td>
                          <td className="p-3 text-right text-green-600">{forecastedRates[idx].toFixed(1)}</td>
                          <td className="p-3 text-right">
                            <span className={subChange >= 0 ? 'text-green-600' : 'text-red-600'}>
                              {subChange >= 0 ? '+' : ''}{Math.round(subChange).toLocaleString()} ({(subChange / selectedPractice.submissions * 100).toFixed(1)}%)
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Year-over-Year Comparison */}
            {yoyData.length > 0 && (
              <Card className="bg-gradient-to-br from-amber-50 to-white border-amber-200">
                <h3 className="text-lg font-bold text-amber-900 mb-4">Year-over-Year Comparison</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-amber-100">
                      <tr>
                        <th className="text-left p-3">Month</th>
                        <th className="text-right p-3">This Year</th>
                        <th className="text-right p-3">Last Year</th>
                        <th className="text-right p-3">Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yoyData.map((row, idx) => (
                        <tr key={idx} className="border-b border-amber-100">
                          <td className="p-3 font-medium">{row.month} {row.year}</td>
                          <td className="p-3 text-right">{row.currentSubmissions.toLocaleString()}</td>
                          <td className="p-3 text-right text-slate-500">{row.prevSubmissions.toLocaleString()}</td>
                          <td className="p-3 text-right">
                            <span className={parseFloat(row.change) >= 0 ? 'text-green-600' : 'text-red-600'}>
                              {parseFloat(row.change) >= 0 ? '+' : ''}{row.change}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* Seasonality Analysis */}
            {practiceTrendData.length >= 12 && (
              <Card>
                <h3 className="text-lg font-bold text-slate-800 mb-4">Seasonality Pattern</h3>
                <p className="text-sm text-slate-500 mb-4">Average submissions by month across all available years</p>
                <div className="h-64">
                  <Bar
                    data={{
                      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
                      datasets: [{
                        label: 'Avg Submissions',
                        data: monthNames.map(monthName => {
                          const monthData = practiceTrendData.filter(d => d.month.startsWith(monthName));
                          if (monthData.length === 0) return 0;
                          return monthData.reduce((sum, d) => sum + d.submissions, 0) / monthData.length;
                        }),
                        backgroundColor: 'rgba(99, 102, 241, 0.7)',
                        borderColor: 'rgb(99, 102, 241)',
                        borderWidth: 1,
                      }]
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { display: false } },
                      scales: {
                        y: { beginAtZero: true, title: { display: true, text: 'Avg Submissions' } }
                      }
                    }}
                  />
                </div>
              </Card>
            )}
          </>
        );
      })()}

      {/* Forecasting - Not Enough Data */}
      {selectedPractice && activeTab === 'forecasting' && compareWithPrevious && (!practiceTrendData || practiceTrendData.length < 3) && (
        <Card className="bg-amber-50 border-amber-300">
          <div className="flex items-center gap-3">
            <Info size={24} className="text-amber-600" />
            <div>
              <h3 className="font-bold text-amber-800">Insufficient Data for Forecasting</h3>
              <p className="text-sm text-amber-700">At least 3 months of historical data is needed for forecasting. This practice has {practiceTrendData?.length || 0} months of data.</p>
            </div>
          </div>
        </Card>
      )}

      {/* No Practice Selected */}
      {!selectedPractice && (
        <div className="text-center py-12 text-slate-400">
          <Monitor size={48} className="mx-auto mb-4 opacity-50" />
          <p>Search for and select your practice to view online consultations metrics</p>
        </div>
      )}
    </div>
  );
};

export default NationalOnlineConsultations;
