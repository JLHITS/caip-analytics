import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import LZString from 'lz-string';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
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
import {
  Upload, FileText, Activity, Users, Clock, Phone, Calendar,
  BarChart3, PieChart, ArrowRight, ArrowLeft, CheckCircle, AlertCircle,
  Menu, X, ChevronDown, HelpCircle, Info, Sparkles, XCircle,
  Download, Loader2, PlayCircle, AlertTriangle, Trash2, Plus, Monitor, User, Search,
  ArrowUpDown, ArrowUp, ArrowDown, ChevronUp, Copy, Minimize2, Maximize2, Share2, MessageSquare
} from 'lucide-react';

// LinkedIn icon component
const LinkedInIcon = ({ size = 16, className = '' }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
  </svg>
);

// Coffee icon component for Buy Me a Coffee
const CoffeeIcon = ({ size = 16, className = '' }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M20.216 6.415l-.132-.666c-.119-.598-.388-1.163-1.001-1.379-.197-.069-.42-.098-.57-.241-.152-.143-.196-.366-.231-.572-.065-.378-.125-.756-.192-1.133-.057-.325-.102-.69-.25-.987-.195-.4-.597-.634-.996-.788a5.723 5.723 0 00-.626-.194c-1-.263-2.05-.36-3.077-.416a25.834 25.834 0 00-3.7.062c-.915.083-1.88.184-2.75.5-.318.116-.646.256-.888.501-.297.302-.393.77-.177 1.146.154.267.415.456.692.58.36.162.737.284 1.123.366 1.075.238 2.189.331 3.287.37 1.218.05 2.437.01 3.65-.118.299-.033.598-.073.896-.119.352-.054.578-.513.474-.834-.124-.383-.457-.531-.834-.473-.466.074-.96.108-1.382.146-1.177.08-2.358.082-3.536.006a22.228 22.228 0 01-1.157-.107c-.086-.01-.18-.025-.258-.036-.243-.036-.484-.08-.724-.13-.111-.027-.111-.185 0-.212h.005c.277-.06.557-.108.838-.147h.002c.131-.009.263-.032.394-.048a25.076 25.076 0 013.426-.12c.674.019 1.347.067 2.017.144l.228.031c.267.04.533.088.798.145.392.085.895.113 1.07.542.055.137.08.288.111.431l.319 1.484a.237.237 0 01-.199.284h-.003c-.037.006-.075.01-.112.015a36.704 36.704 0 01-4.743.295 37.059 37.059 0 01-4.699-.304c-.14-.017-.293-.042-.417-.06-.326-.048-.649-.108-.973-.161-.393-.065-.768-.032-1.123.161-.29.16-.527.404-.675.701-.154.316-.199.66-.267 1-.069.34-.176.707-.135 1.056.087.753.613 1.365 1.37 1.502a39.69 39.69 0 0011.343.376.483.483 0 01.535.53l-.071.697-1.018 9.907c-.041.41-.047.832-.125 1.237-.122.637-.553 1.028-1.182 1.171-.577.131-1.165.2-1.756.205-.656.004-1.31-.025-1.966-.022-.699.004-1.556-.06-2.095-.58-.475-.458-.54-1.174-.605-1.793l-.731-7.013-.322-3.094c-.037-.351-.286-.695-.678-.678-.336.015-.718.3-.678.679l.228 2.185.949 9.112c.147 1.344 1.174 2.068 2.446 2.272.742.12 1.503.144 2.257.156.966.016 1.942.053 2.892-.122 1.408-.258 2.465-1.198 2.616-2.657.34-3.332.683-6.663 1.024-9.995l.215-2.087a.484.484 0 01.39-.426c.402-.078.787-.212 1.074-.518.455-.488.546-1.124.385-1.766zm-1.478.772c-.145.137-.363.201-.578.233-2.416.359-4.866.54-7.308.46-1.748-.06-3.477-.254-5.207-.498-.17-.024-.353-.055-.47-.18-.22-.236-.111-.71-.054-.995.052-.26.152-.609.463-.646.484-.057 1.046.148 1.526.22.577.088 1.156.159 1.737.212 2.48.226 5.002.19 7.472-.14.45-.06.899-.13 1.345-.21.399-.072.84-.206 1.08.206.166.281.188.657.162.974a.544.544 0 01-.169.364z"/>
  </svg>
);
import { doc, getDoc, setDoc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';

// PDF.js setup
import { GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Component imports
import Card from './components/ui/Card';
import MetricCard from './components/ui/MetricCard';
import SectionHeader from './components/ui/SectionHeader';
import Accordion from './components/ui/Accordion';
import SortableTable from './components/ui/SortableTable';
import FileInput from './components/ui/FileInput';
import DisclaimerNotice from './components/ui/DisclaimerNotice';
import SimpleMarkdown from './components/markdown/SimpleMarkdown';
import DataProcessingModal from './components/modals/DataProcessingModal';
import ResetConfirmationModal from './components/modals/ResetConfirmationModal';
import AIConsentModal from './components/modals/AIConsentModal';
import ShareModal from './components/modals/ShareModal';
import ShareOptionsModal from './components/modals/ShareOptionsModal';
import FeedbackModal from './components/modals/FeedbackModal';
import TestimonialModal from './components/modals/TestimonialModal';
import AboutModal from './components/modals/AboutModal';
import Toast from './components/ui/Toast';
import ImportButton from './components/ui/ImportButton';
import PracticeLookup from './components/ui/PracticeLookup';
import HomePage from './components/home/HomePage';
import PracticeAccessInspector from './components/practice-access/PracticeAccessInspector';
import GPRunnerGame, { GPManIcon } from './components/ui/GPRunnerGame';
import NationalMaintenanceSplash from './components/ui/NationalMaintenanceSplash';
import NationalDemandCapacity from './components/NationalDemandCapacity';
import TriageSlotAnalysis from './components/TriageSlotAnalysis';
import FollowUpAnalysis from './components/FollowUpAnalysis';
import GSFReport from './components/GSFReport';
import { PracticeComparison, ComparisonBuilder } from './components/comparison';

// Utility imports
import { calculateLinearForecast, getNextMonthNames, isGP } from './utils/calculations';
import { parseCSV, extractTextFromPDF } from './utils/parsers';
import { validateHeaders } from './utils/validators';
import { exportDemandCapacityToExcel, restoreDemandCapacityFromExcel, validateExcelFile, generateExcelFilename } from './utils/excelUtils';
import { createFirebaseShare, loadFirebaseShare, maybeCleanupExpiredShares } from './utils/shareUtils';
import {
  canEnterPracticeAccessRoute,
  isPracticeAccessRoute,
  PRACTICE_WEBSITE_INSPECTOR_PATH,
  normalizeRoutePath,
} from './utils/practiceAccessRouting';
import * as XLSX from 'xlsx';

// Constants imports
import {
  NHS_BLUE, NHS_DARK_BLUE, NHS_GREEN, NHS_RED, NHS_GREY, NHS_AMBER,
  NHS_PURPLE, NHS_AQUA, NHS_PINK, GP_BAND_BLUE, GP_BAND_GREEN,
  GP_BAND_AMBER, GP_BAND_RED
} from './constants/colors';
import { GP_PERFORMANCE_THRESHOLDS } from './constants/metrics';
import {
  commonOptions, percentageOptions, gpBandOptions, onlineRequestBandOptions,
  stackedPercentageOptions, ratioOptions, utilizationOptions, timeOptions,
  donutOptions,
  pdfChartOptions, pdfPercentageOptions, pdfGpBandOptions, pdfStackedPercentageOptions,
  pdfRatioOptions, pdfUtilizationOptions, pdfTimeOptions
} from './constants/chartConfigs';

// Asset imports
import logo from './assets/logo.png';
import favicon from './assets/favicon.ico?url';
import rushcliffeLogo from './assets/rushcliffe.png';
import nottsWestLogo from './assets/nottswest.png';
import { db, trackDataSourceSelected, trackTabView, trackPracticeLookup, trackDisclaimerAccepted, trackCoffeeClick } from './firebase/config';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from './utils/localToolAnalytics';
import { isNationalMaintenance } from './utils/splashScreen';

// Sample data imports
import sampleAppt from './assets/sampledata/AppointmentReport.csv?url';
import sampleDNA from './assets/sampledata/DNA.csv?url';
import sampleUnused from './assets/sampledata/Unused.csv?url';
import sampleOnline from './assets/sampledata/OnlineRequests.csv?url';
// 12 months of telephony PDFs
import samplePdf1 from './assets/sampledata/1.pdf?url';
import samplePdf2 from './assets/sampledata/2.pdf?url';
import samplePdf3 from './assets/sampledata/3.pdf?url';
import samplePdf4 from './assets/sampledata/4.pdf?url';
import samplePdf5 from './assets/sampledata/5.pdf?url';
import samplePdf6 from './assets/sampledata/6.pdf?url';
import samplePdf7 from './assets/sampledata/7.pdf?url';
import samplePdf8 from './assets/sampledata/8.pdf?url';
import samplePdf9 from './assets/sampledata/9.pdf?url';
import samplePdf10 from './assets/sampledata/aug.pdf?url';
import samplePdf11 from './assets/sampledata/oct.pdf?url';
import samplePdf12 from './assets/sampledata/sep.pdf?url';
import { MONTHS_NEWEST_FIRST } from './assets/appt/index.js';

// Print styles
import './styles/print.css';

// Configure PDF.js worker
GlobalWorkerOptions.workerSrc = pdfWorker;

// Auto-versioning from package.json via Vite
const APP_VERSION = __APP_VERSION__;
// Shown when the failure never reached /api/analyze (network drop, bad JSON).
// The route supplies its own wording — including the notified-the-team line —
// whenever it has actually raised an alert.
const AI_GENERATION_FALLBACK_ERROR =
  'Something went wrong generating the analysis. Please check your connection and try again.';
const LATEST_NATIONAL_EXTRACT = MONTHS_NEWEST_FIRST[0] || 'Unknown';
// SPLASH_SCREEN=enabled in Vercel takes the national tool offline behind a
// maintenance page. Build-time constant, so it never changes mid-session.
const NATIONAL_MAINTENANCE = isNationalMaintenance();
const LOCAL_TOOL_BY_TAB = Object.freeze({
  demand: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
  triage: LOCAL_TOOL_IDS.TRIAGE,
  followup: LOCAL_TOOL_IDS.FOLLOW_UP,
  gsf: LOCAL_TOOL_IDS.GSF,
});

// Register ChartJS components and custom backgroundBands plugin
// backgroundBands plugin draws colored performance zones behind GP metrics charts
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
  Filler,
  {
    id: 'backgroundBands',
    beforeDraw: (chart, args, options) => {
      if (!options.bands) return;
      const { ctx, chartArea: { top, bottom, left, right }, scales: { y } } = chart;
      ctx.save();
      options.bands.forEach(band => {
        const yMax = band.to === Infinity ? top : y.getPixelForValue(band.to);
        const yMin = band.from === -Infinity ? bottom : y.getPixelForValue(band.from);
        if (yMin !== undefined && yMax !== undefined) {
          ctx.fillStyle = band.color;
          ctx.fillRect(left, yMax, right - left, yMin - yMax);
        }
      });
      ctx.restore();
    }
  }
);

export default function App() {
  // Application state management
  const [config, setConfig] = useState({
    surgeryName: '',
    odsCode: '',
    population: 10000,
    analyseTelephony: true,
    useTelephony: true,
    useOnline: true,
  });

  const [files, setFiles] = useState({
    appointments: [],
    dna: [],
    unused: [],
    onlineRequests: [],
    telephony: [],
  });

  const [processedData, setProcessedData] = useState(null);
  const [rawStaffData, setRawStaffData] = useState([]);
  const [rawSlotData, setRawSlotData] = useState([]);
  const [rawCombinedData, setRawCombinedData] = useState([]);
  const [rawOnlineData, setRawOnlineData] = useState([]);
  const [forecastData, setForecastData] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState(null);
  // Navigation state - two levels: dataSource then subTab.
  const [dataSource, setDataSource] = useState(null); // null = intro; local, national or practice-access
  const [mainTab, setMainTab] = useState('demand'); // Local: 'demand', 'triage', 'followup' | National: 'telephony', 'online-consultations'
  const [initialPracticeAccessUrl, setInitialPracticeAccessUrl] = useState('');
  const lastLocalToolOpenRef = useRef({ tool: '', at: 0 });

  // A single navigation-level hook records genuine local-tool opens across
  // home tiles, deep links and shared dashboards. Components stay mounted
  // while hidden, so tracking on mount would over-count tools never opened.
  useEffect(() => {
    const tool = dataSource === 'practice-access'
      ? LOCAL_TOOL_IDS.PRACTICE_ACCESS
      : dataSource === 'local'
        ? LOCAL_TOOL_BY_TAB[mainTab]
        : null;
    if (!tool) return;
    const now = Date.now();
    if (lastLocalToolOpenRef.current.tool === tool && now - lastLocalToolOpenRef.current.at < 1000) return;
    lastLocalToolOpenRef.current = { tool, at: now };
    trackLocalToolEvent({
      tool,
      action: 'opened',
      eventName: 'local_tool_opened',
      surface: 'app',
    });
  }, [dataSource, mainTab]);

  // Disclaimer state - require acceptance before using the tool
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(() => {
    return localStorage.getItem('caip-disclaimer-accepted') === 'true';
  });

  // National data loading state - only mount components when user first visits
  // national data. Skipped entirely while the maintenance splash is up so the
  // national datasets are never fetched.
  const [nationalDataVisited, setNationalDataVisited] = useState(false);
  // Set nationalDataVisited to true when user first selects national data
  useEffect(() => {
    if (NATIONAL_MAINTENANCE) return;
    if (dataSource === 'national' && !nationalDataVisited) {
      setNationalDataVisited(true);
    }
  }, [dataSource, nationalDataVisited]);

  const [activeTab, setActiveTab] = useState('dashboard');

  // Shared by the home tiles and the maintenance splash so every route into a
  // tool navigates and tracks the same way.
  const handleSelectTool = useCallback(({ dataSource: ds, mainTab: mt, initialUrl = '' }) => {
    if (ds === 'practice-access') {
      setInitialPracticeAccessUrl(initialUrl);
      if (!isPracticeAccessRoute(window.location.pathname)) {
        window.history.pushState(null, '', PRACTICE_WEBSITE_INSPECTOR_PATH);
      }
    }
    window.scrollTo(0, 0);
    setDataSource(ds);
    setMainTab(mt);
    trackDataSourceSelected(ds);
    trackTabView(ds, mt);
  }, []);

  // Shared state between National Telephony and Online Consultations
  const [sharedPractice, setSharedPractice] = useState(null);
  const [sharedBookmarks, setSharedBookmarks] = useState([]);
  const [sharedUsageStats, setSharedUsageStats] = useState({ totalChecks: 0, recentPractices: [] });
  const latestUsageRef = useRef(sharedUsageStats);
  const usageSessionRef = useRef(new Set());
  const lastUsageAtRef = useRef(0);

  // Practice comparison state
  const [showComparison, setShowComparison] = useState(false);
  const [comparisonId, setComparisonId] = useState(null);
  const [showComparisonBuilder, setShowComparisonBuilder] = useState(false);
  const usageDocRef = useMemo(() => doc(db, 'usageStatsV3', 'global'), []);
  const usagePermissionWarnedRef = useRef(false);

  const isPermissionDenied = (error) => (
    error?.code === 'permission-denied' ||
    /missing or insufficient permissions/i.test(error?.message || '')
  );

  // Load shared bookmarks from localStorage
  useEffect(() => {
    const savedBookmarks = localStorage.getItem('sharedPracticeBookmarks');
    if (savedBookmarks) {
      try {
        setSharedBookmarks(JSON.parse(savedBookmarks));
      } catch (e) {
        console.error('Failed to load shared bookmarks:', e);
      }
    }
  }, []);

  // Save shared bookmarks to localStorage
  const updateSharedBookmarks = (newBookmarks) => {
    setSharedBookmarks(newBookmarks);
    localStorage.setItem('sharedPracticeBookmarks', JSON.stringify(newBookmarks));
  };

  // Keep a ref of the latest usage stats for fallback calculations
  useEffect(() => {
    latestUsageRef.current = sharedUsageStats;
  }, [sharedUsageStats]);

  // Load shared usage stats (times used + recents) from localStorage
  useEffect(() => {
    const savedUsage = localStorage.getItem('sharedPracticeUsageV3');
    if (savedUsage) {
      try {
        setSharedUsageStats(JSON.parse(savedUsage));
      } catch (e) {
        console.error('Failed to load shared usage stats:', e);
      }
    }
  }, []);

  // Load session usage guard
  useEffect(() => {
    const savedSession = sessionStorage.getItem('usageRecordedOdsV3');
    if (savedSession) {
      try {
        usageSessionRef.current = new Set(JSON.parse(savedSession));
      } catch (e) {
        usageSessionRef.current = new Set();
      }
    }
    const lastUsageAt = Number(sessionStorage.getItem('lastUsageAtV3') || 0);
    lastUsageAtRef.current = Number.isNaN(lastUsageAt) ? 0 : lastUsageAt;
  }, []);

  // Power-user testimonial prompt. Count distinct visits (browser sessions) in
  // localStorage, incrementing at most once per tab session. When a returning
  // user crosses the threshold and hasn't already responded, invite them to
  // leave a rating + testimonial after a short, non-jarring delay.
  useEffect(() => {
    const VISIT_COUNT_KEY = 'caip-visit-count';
    const VISIT_SESSION_KEY = 'caip-visit-counted';
    const PROMPT_STATE_KEY = 'caip-testimonial-prompt'; // '' | 'dismissed' | 'submitted'
    const THRESHOLD = 5;

    let count = Number(localStorage.getItem(VISIT_COUNT_KEY) || 0);
    if (Number.isNaN(count)) count = 0;

    if (!sessionStorage.getItem(VISIT_SESSION_KEY)) {
      count += 1;
      try {
        localStorage.setItem(VISIT_COUNT_KEY, String(count));
        sessionStorage.setItem(VISIT_SESSION_KEY, '1');
      } catch {
        // localStorage unavailable (private browsing) — prompt just won't fire
      }
    }
    setVisitCount(count);

    const alreadyResponded = Boolean(localStorage.getItem(PROMPT_STATE_KEY));
    if (count > THRESHOLD && !alreadyResponded) {
      const timer = setTimeout(() => setShowTestimonial(true), 4000);
      return () => clearTimeout(timer);
    }
  }, []);

  // Record the user's response so the prompt never nags again.
  const dismissTestimonial = (state) => {
    try {
      localStorage.setItem('caip-testimonial-prompt', state);
    } catch {
      // ignore storage failures
    }
    setShowTestimonial(false);
  };

  // Load usage stats from Firestore (preserve existing totalChecks)
  useEffect(() => {
    const fetchUsageFromServer = async () => {
      try {
        const usageDoc = await getDoc(usageDocRef);
        if (usageDoc.exists()) {
          const serverTotal = usageDoc.data()?.totalChecks || 0;
          setSharedUsageStats((prev = { totalChecks: 0, recentPractices: [] }) => {
            const merged = {
              ...prev,
              totalChecks: Math.max(prev.totalChecks || 0, serverTotal)
            };
            localStorage.setItem('sharedPracticeUsageV3', JSON.stringify(merged));
            return merged;
          });
        } else {
          // Initialize server doc with local total if it doesn't exist
          await setDoc(usageDocRef, { totalChecks: latestUsageRef.current.totalChecks || 0 });
        }
      } catch (error) {
        if (isPermissionDenied(error)) {
          if (!usagePermissionWarnedRef.current) {
            usagePermissionWarnedRef.current = true;
            console.warn('Usage stats read blocked by Firestore rules.');
          }
          return;
        }
        console.error('Failed to fetch usage stats from server:', error);
      }
    };

    fetchUsageFromServer();
  }, [usageDocRef]);


  // Update shared usage stats and persist to localStorage
  const recordPracticeUsage = (practice) => {
    if (!practice || !practice.odsCode) return;
    const normalizedOds = String(practice.odsCode).trim().toUpperCase();
    if (!normalizedOds) return;

    if (usageSessionRef.current.has(normalizedOds)) return;
    const now = Date.now();
    if (now - lastUsageAtRef.current < 2000) return;

    usageSessionRef.current.add(normalizedOds);
    lastUsageAtRef.current = now;
    sessionStorage.setItem('usageRecordedOdsV3', JSON.stringify(Array.from(usageSessionRef.current)));
    sessionStorage.setItem('lastUsageAtV3', String(now));

    setSharedUsageStats((prev = { totalChecks: 0, recentPractices: [] }) => {
      const newRecentPractices = [
        {
          odsCode: practice.odsCode,
          name: practice.gpName,
          pcnName: practice.pcnName,
          icbName: practice.icbName || practice.subICBName || ''
        },
        ...(prev.recentPractices || []).filter(p => p.odsCode !== practice.odsCode)
      ].slice(0, 5);

      const updatedStats = {
        totalChecks: (prev.totalChecks || 0) + 1,
        recentPractices: newRecentPractices
      };

      localStorage.setItem('sharedPracticeUsageV3', JSON.stringify(updatedStats));
      return updatedStats;
    });

    const syncUsageToServer = async () => {
      try {
        await updateDoc(usageDocRef, { totalChecks: increment(1), updatedAt: serverTimestamp() });
      } catch (error) {
        if (isPermissionDenied(error)) return;
        try {
          const fallbackTotal = (latestUsageRef.current.totalChecks || 0) + 1;
          await setDoc(usageDocRef, { totalChecks: fallbackTotal, updatedAt: serverTimestamp() }, { merge: true });
        } catch (err) {
          if (isPermissionDenied(err)) return;
          console.error('Failed to sync usage stats to server:', err);
        }
      }
    };

    syncUsageToServer();

    const syncPracticeUsage = async () => {
      try {
        const practiceRef = doc(db, 'practiceUsage', practice.odsCode);
        await setDoc(practiceRef, {
          odsCode: practice.odsCode,
          gpName: practice.gpName,
          pcnName: practice.pcnName || '',
          icbName: practice.icbName || practice.subICBName || '',
          lastUsed: serverTimestamp(),
          count: increment(1),
        }, { merge: true });
      } catch (error) {
        if (isPermissionDenied(error)) return;
        console.error('Failed to sync practice usage:', error);
      }
    };

    syncPracticeUsage();

    // Append an immutable usage event for the admin analytics dashboard. This
    // is time-stamped per look-up so usage can be charted across any timeframe.
    import('./utils/caipAnalysisStorage').then(({ logUsageEvent }) => {
      logUsageEvent({
        odsCode: practice.odsCode,
        gpName: practice.gpName,
        pcnName: practice.pcnName || '',
        icbName: practice.icbName || practice.subICBName || '',
      });
    }).catch(() => {});
  };

  const [selectedMonth, setSelectedMonth] = useState('All');
  const [aiReport, setAiReport] = useState(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [isAiMinimized, setIsAiMinimized] = useState(false);
  const [showProcessingInfo, setShowProcessingInfo] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showAIConsent, setShowAIConsent] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showTestimonial, setShowTestimonial] = useState(false);
  // Count of distinct visits (browser sessions) for the power-user prompt
  const [visitCount, setVisitCount] = useState(0);
  const [showAbout, setShowAbout] = useState(false);
  const [showGame, setShowGame] = useState(false);
  const [caipAnalysisCount, setCaipAnalysisCount] = useState(0);
  const [shareUrl, setShareUrl] = useState(null);
  const [shareType, setShareType] = useState('firebase');
  const [shareExpiresAt, setShareExpiresAt] = useState(null);
  const [showShareOptions, setShowShareOptions] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [excelLoading, setExcelLoading] = useState(false);
  const [toast, setToast] = useState(null);
  // Unsubscribe confirmation gate. Set from a `?unsubscribe=TOKEN` link; the
  // actual opt-out only happens after an explicit click (see below) so that
  // email link scanners / prefetchers (e.g. NHSmail Safe Links) can't silently
  // unsubscribe people just by loading the URL.
  const [unsubConfirm, setUnsubConfirm] = useState(null); // { token, kind, status, message, practiceName }
  const [importLoading, setImportLoading] = useState(false);
  const [initialNationalOdsCode, setInitialNationalOdsCode] = useState(null);
  const [initialNationalAutoAnalyze, setInitialNationalAutoAnalyze] = useState(false);

  // Close the Surgery Runner game on Escape
  useEffect(() => {
    if (!showGame) return;
    const onKey = (e) => { if (e.key === 'Escape') setShowGame(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGame]);

  // Fetch CAIP analysis count when About modal opens
  useEffect(() => {
    if (!showAbout) return;
    import('./utils/caipAnalysisStorage').then(({ getLifetimeStats }) => {
      getLifetimeStats().then(stats => setCaipAnalysisCount(stats.totalAnalyses)).catch(() => {});
    });
  }, [showAbout]);

  // Set the favicon and one-time application setup on mount.
  useEffect(() => {
    const link = document.querySelector("link[rel~='icon']");
    if (!link) {
      const newLink = document.createElement('link');
      newLink.rel = 'icon';
      newLink.type = 'image/x-icon';
      newLink.href = favicon;
      document.head.appendChild(newLink);
    } else {
      link.type = 'image/x-icon';
      link.href = favicon;
    }

    // Scroll to top on mount to ensure tab menu is visible
    window.scrollTo(0, 0);

    // Cleanup expired shares probabilistically
    maybeCleanupExpiredShares();
  }, []);

  // Keep page metadata aligned with the active tool without relying on a
  // routing dependency. Restore the general description on exit.
  useEffect(() => {
    const isPracticeAccess = dataSource === 'practice-access';
    document.title = isPracticeAccess
      ? 'Practice Website Inspector | CAIP Analytics'
      : 'CAIP Analytics';

    let description = document.querySelector('meta[name="description"]');
    if (!description) {
      description = document.createElement('meta');
      description.name = 'description';
      document.head.appendChild(description);
    }
    description.content = isPracticeAccess
      ? 'Check a GP practice website against NHS England’s website benchmarking standards, record your own review and track changes over time.'
      : 'Free data analytics to help improve capacity and access in primary care.';
  }, [dataSource]);

  // Auto-select tab based on URL path
  useEffect(() => {
    const path = normalizeRoutePath(window.location.pathname);

    // Check for comparison URL first
    const compareMatch = path.match(/^\/compare\/([a-zA-Z0-9]+)$/);
    if (compareMatch) {
      setComparisonId(compareMatch[1]);
      setShowComparison(true);
      return;
    }

    // Named routes (must be checked before ODS code catch-all)
    const lowerPath = path.toLowerCase();
    if (isPracticeAccessRoute(path)) {
      setMainTab('inspector');
      setDataSource(canEnterPracticeAccessRoute(path, disclaimerAccepted) ? 'practice-access' : null);
      return;
    } else if (lowerPath === '/triage' || lowerPath === '/slots') {
      setDataSource('local');
      setMainTab('triage');
      return;
    } else if (lowerPath === '/local' || lowerPath === '/dc') {
      setDataSource('local');
      setMainTab('demand');
      return;
    } else if (lowerPath === '/national') {
      setDataSource('national');
      setMainTab('telephony');
      return;
    } else if (lowerPath === '/telephony') {
      setDataSource('national');
      setMainTab('telephony');
      return;
    } else if (lowerPath === '/oc') {
      setDataSource('national');
      setMainTab('online-consultations');
      return;
    }

    // ODS code catch-all (e.g. /Y00042) — must come after named routes
    const odsMatch = path.match(/^\/([A-Za-z0-9]{3,10})$/);
    if (odsMatch) {
      setInitialNationalOdsCode(odsMatch[1]);
      setDataSource('national');
      setMainTab('telephony');
      return;
    }
  }, [disclaimerAccepted]);

  // The legacy app only reads most paths on first load. The inspector adds a
  // real shareable route, so keep browser Back/Forward correct for this route
  // and home without changing the behaviour of established tool links.
  useEffect(() => {
    const handlePracticeAccessHistory = () => {
      const path = normalizeRoutePath(window.location.pathname);
      if (isPracticeAccessRoute(path)) {
        setMainTab('inspector');
        setDataSource(canEnterPracticeAccessRoute(path, disclaimerAccepted) ? 'practice-access' : null);
      } else if (path === '/' && dataSource === 'practice-access') {
        setDataSource(null);
      }
    };

    window.addEventListener('popstate', handlePracticeAccessHistory);
    return () => window.removeEventListener('popstate', handlePracticeAccessHistory);
  }, [dataSource, disclaimerAccepted]);

  // Handle subscription query params (?verify=, ?unsubscribe=, ?practice=X&autoAnalyze=true,
  // ?verifyResult=, ?unsubscribeResult=). Runs once on mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.toString() === '') return;

    const verifyToken = params.get('verify');
    const verifyResult = params.get('verifyResult');
    const unsubToken = params.get('unsubscribe');
    const unsubResult = params.get('unsubscribeResult');
    const caipUnsubToken = params.get('caipUnsubscribe');
    const practiceParam = params.get('practice');
    const autoAnalyzeParam = params.get('autoAnalyze') === 'true';

    const cleanUrl = () => {
      window.history.replaceState({}, '', window.location.pathname);
    };

    // Server redirect results — already processed server-side, just show toast
    if (verifyResult === 'success') {
      setToast({ type: 'success', message: 'Subscription confirmed. You\'ll receive updates by email.' });
      cleanUrl();
      return;
    }
    if (verifyResult === 'invalid') {
      setToast({ type: 'error', message: 'This confirmation link is invalid or has already been used.' });
      cleanUrl();
      return;
    }
    if (unsubResult === 'success') {
      setToast({ type: 'success', message: 'You\'ve been unsubscribed. We won\'t email you again.' });
      cleanUrl();
      return;
    }
    if (unsubResult === 'invalid') {
      setToast({ type: 'error', message: 'This unsubscribe link is invalid or has already been used.' });
      cleanUrl();
      return;
    }

    // Raw verify token — hit the API (which redirects back with verifyResult)
    if (verifyToken) {
      window.location.replace(`/api/verify?token=${encodeURIComponent(verifyToken)}`);
      return;
    }
    // Unsubscribe token — DON'T act on page load. Show a confirmation screen and
    // only opt the user out when they explicitly click. Loading the link alone
    // (link scanners, mail-client prefetch, NHSmail Safe Links "detonation")
    // must never unsubscribe anyone. The token is held in state, not the URL.
    if (unsubToken) {
      setUnsubConfirm({ token: unsubToken, kind: 'updates', status: 'idle', message: null });
      cleanUrl();
      return;
    }
    // The same rule for the monthly CAIP Analysis emails' "Stop these monthly emails" link.
    if (caipUnsubToken) {
      setUnsubConfirm({ token: caipUnsubToken, kind: 'caip-schedule', status: 'idle', message: null });
      cleanUrl();
      return;
    }

    // Deep link to a practice (and optionally auto-run AI analysis)
    if (practiceParam) {
      setInitialNationalOdsCode(practiceParam);
      setInitialNationalAutoAnalyze(autoAnalyzeParam);
      setDataSource('national');
      setMainTab('demand-capacity');
      cleanUrl();
    }
  }, []);

  // Detect shared dashboard URLs and route to appropriate tab
  useEffect(() => {
    const handleSharedURL = async () => {
      const path = window.location.pathname;
      const match = path.match(/^\/shared\/([a-zA-Z0-9]+)$/);

      if (!match) return;

      // For shared URLs, we need to determine the type first
      // We'll try loading and check the type, then route appropriately
      try {
        setIsProcessing(true);
        const shareId = match[1];
        const shareData = await loadFirebaseShare(shareId);

        if (shareData.type === 'demand-capacity') {
          setProcessedData(shareData.processedData);
          setConfig(shareData.config);
          setForecastData(shareData.forecastData);
          setAiReport(shareData.aiReport);
          setRawOnlineData(shareData.rawOnlineData || []);
          setRawStaffData(shareData.rawStaffData || []);
          setRawSlotData(shareData.rawSlotData || []);
          setRawCombinedData(shareData.rawCombinedData || []);

          setDataSource('local');
          setMainTab('demand');
          window.history.replaceState({}, '', '/dc');
          setIsProcessing(false);

          setToast({ type: 'success', message: 'Shared dashboard loaded successfully!' });
        } else if (shareData.type === 'triage-slots') {
          // For triage-slots, switch to the triage tab so TriageSlotAnalysis can mount and load the data
          setIsProcessing(false);
          setDataSource('local');
          setMainTab('triage');
        }
      } catch (error) {
        setIsProcessing(false);
        console.error('Failed to load shared dashboard:', error);
        setToast({ type: 'error', message: error.message });
        setTimeout(() => {
          window.location.href = '/';
        }, 3000);
      }
    };

    handleSharedURL();
  }, []);

  // Load shared dashboard from URL on mount
  useEffect(() => {
    const loadSharedDashboard = () => {
      try {
        // Check if URL has hash fragment with shared data
        const hash = window.location.hash;
        if (!hash || !hash.startsWith('#/')) return;

        // Extract compressed data from hash
        const compressed = hash.substring(2); // Remove '#/'
        if (!compressed) return;

        console.log('📥 Loading shared dashboard from URL...');

        // Decompress data
        const decompressed = LZString.decompressFromEncodedURIComponent(compressed);
        if (!decompressed) {
          console.error('❌ Failed to decompress shared data');
          alert('Invalid share URL. The link may be corrupted.');
          return;
        }

        // Parse JSON
        const shareData = JSON.parse(decompressed);

        // Restore all state from shared data
        if (shareData.processedData) setProcessedData(shareData.processedData);
        if (shareData.config) setConfig(shareData.config);
        if (shareData.forecastData) setForecastData(shareData.forecastData);
        if (shareData.aiReport) setAiReport(shareData.aiReport);
        if (shareData.rawOnlineData) setRawOnlineData(shareData.rawOnlineData);
        if (shareData.rawStaffData) setRawStaffData(shareData.rawStaffData);
        if (shareData.rawSlotData) setRawSlotData(shareData.rawSlotData);
        if (shareData.rawCombinedData) setRawCombinedData(shareData.rawCombinedData);

        console.log('✅ Shared dashboard loaded successfully');
        console.log(`📊 Loaded ${shareData.processedData?.length || 0} months of data`);

        // Clear the hash from URL to keep it clean (optional)
        // window.history.replaceState(null, '', window.location.pathname);
      } catch (error) {
        console.error('❌ Failed to load shared dashboard:', error);
        alert('Failed to load shared dashboard. The URL may be invalid or corrupted.');
      }
    };

    loadSharedDashboard();
  }, []);

  // Load example/sample data for demonstration
  const loadExampleData = async () => {
    setIsProcessing(true);
    setError(null);
    setProcessedData(null);
    setRawStaffData([]);
    setRawSlotData([]);
    setRawCombinedData([]);
    setRawOnlineData([]);
    setForecastData(null);

    try {
      const fetchFile = async (path, name, type) => {
        const response = await fetch(path);
        const blob = await response.blob();
        return new File([blob], name, { type });
      };

      const apptFile = await fetchFile(sampleAppt, 'AppointmentReport.csv', 'text/csv');
      const dnaFile = await fetchFile(sampleDNA, 'DNA.csv', 'text/csv');
      const unusedFile = await fetchFile(sampleUnused, 'Unused.csv', 'text/csv');
      const onlineFile = await fetchFile(sampleOnline, 'OnlineRequests.csv', 'text/csv');

      // Load all 12 months of telephony PDFs
      const pdf1 = await fetchFile(samplePdf1, 'month1.pdf', 'application/pdf');
      const pdf2 = await fetchFile(samplePdf2, 'month2.pdf', 'application/pdf');
      const pdf3 = await fetchFile(samplePdf3, 'month3.pdf', 'application/pdf');
      const pdf4 = await fetchFile(samplePdf4, 'month4.pdf', 'application/pdf');
      const pdf5 = await fetchFile(samplePdf5, 'month5.pdf', 'application/pdf');
      const pdf6 = await fetchFile(samplePdf6, 'month6.pdf', 'application/pdf');
      const pdf7 = await fetchFile(samplePdf7, 'month7.pdf', 'application/pdf');
      const pdf8 = await fetchFile(samplePdf8, 'month8.pdf', 'application/pdf');
      const pdf9 = await fetchFile(samplePdf9, 'month9.pdf', 'application/pdf');
      const pdf10 = await fetchFile(samplePdf10, 'month10.pdf', 'application/pdf');
      const pdf11 = await fetchFile(samplePdf11, 'month11.pdf', 'application/pdf');
      const pdf12 = await fetchFile(samplePdf12, 'month12.pdf', 'application/pdf');

      const exampleFiles = {
        appointments: [apptFile],
        dna: [dnaFile],
        unused: [unusedFile],
        onlineRequests: [onlineFile],
        telephony: [pdf1, pdf2, pdf3, pdf4, pdf5, pdf6, pdf7, pdf8, pdf9, pdf10, pdf11, pdf12]
      };

      const exampleConfig = {
        surgeryName: 'Example Surgery',
        odsCode: 'A12345',
        population: 5600,
        useTelephony: true,
        useOnline: true
      };

      setConfig(exampleConfig);
      setFiles(exampleFiles);

      await processFiles(exampleFiles, exampleConfig);

    } catch (err) {
      console.error("Example Load Error", err);
      setError("Could not load example data. Please try uploading your own files.");
      setIsProcessing(false);
    }
  };

  // Helper function to combine multiple CSV files into one dataset
  // Parses each file and concatenates all rows together
  const combineCSVFiles = async (filesArray) => {
    if (!filesArray || filesArray.length === 0) return [];

    const allRows = [];
    for (const file of filesArray) {
      const rows = await parseCSV(file);
      allRows.push(...rows);
    }
    return allRows;
  };

  // Main data processing function
  // Processes uploaded CSV and PDF files to generate dashboard metrics
  const processFiles = async (customFiles = null, customConfig = null) => {
    setIsProcessing(true);
    setError(null);
    setProcessedData(null);
    setRawStaffData([]);
    setRawSlotData([]);
    setRawCombinedData([]);
    setForecastData(null);
    setRawOnlineData([]);

    const filesToProcess = customFiles || files;
    const configToUse = customConfig || config;

    try {
      if (!filesToProcess.appointments || filesToProcess.appointments.length === 0) {
        throw new Error('Please upload an Appointments CSV file.');
      }

      // Parse CSV files (combine multiple files if provided)
      const apptData = await combineCSVFiles(filesToProcess.appointments);
      const dnaData = await combineCSVFiles(filesToProcess.dna);
      const unusedData = await combineCSVFiles(filesToProcess.unused);

      const onlineData = (configToUse.useOnline && filesToProcess.onlineRequests?.length > 0) ? await combineCSVFiles(filesToProcess.onlineRequests) : [];

      // Validate CSV headers and check for privacy violations
      validateHeaders(apptData, ['Date', 'Day'], 'Appointments CSV');
      if (dnaData.length > 0) validateHeaders(dnaData, ['Staff', 'Appointment Count'], 'DNA CSV');
      if (unusedData.length > 0) validateHeaders(unusedData, ['Staff', 'Unused Slots', 'Total Slots'], 'Unused CSV');
      if (onlineData.length > 0) validateHeaders(onlineData, ['Submission started', 'Type', 'Outcome'], 'Online Requests CSV', ['Patient Name', 'Name', 'Patient', 'NHS Number']);

      const monthlyMap = {};
      const staffMap = {};
      const slotMap = {};
      const combinedMap = {};

      // Parse date from multiple formats: "DD/MM/YYYY HH:MM" or "DD MMM YYYY"
      const parseDate = (dateStr) => {
        if (!dateStr) return null;

        // Try format: "01 Aug 2025" or "01 August 2025"
        const monthNames = {
          'jan': 0, 'january': 0,
          'feb': 1, 'february': 1,
          'mar': 2, 'march': 2,
          'apr': 3, 'april': 3,
          'may': 4,
          'jun': 5, 'june': 5,
          'jul': 6, 'july': 6,
          'aug': 7, 'august': 7,
          'sep': 8, 'september': 8,
          'oct': 9, 'october': 9,
          'nov': 10, 'november': 10,
          'dec': 11, 'december': 11
        };

        const parts = dateStr.trim().split(' ');
        if (parts.length === 3) {
          // Format: "01 Aug 2025"
          const day = parseInt(parts[0], 10);
          const monthStr = parts[1].toLowerCase();
          const year = parseInt(parts[2], 10);

          if (monthNames.hasOwnProperty(monthStr) && !isNaN(day) && !isNaN(year)) {
            return new Date(year, monthNames[monthStr], day);
          }
        }

        // Try format: "01/08/2025 HH:MM"
        const dateParts = parts[0].split('/');
        if (dateParts.length === 3) {
          return new Date(`${dateParts[2]}-${dateParts[1]}-${dateParts[0]}T${parts[1] || '00:00'}`);
        }

        return null;
      };

      // Generate standardized month key for data matching
      // Format: "MMM-YY" (e.g., "Jan-24")
      const toMonthKey = (date) => {
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return `${months[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
      };

      // Helper function to update staff aggregation by month
      const updateStaff = (month, name, type, value) => {
        if (!name) return;
        const key = `${month}_${name}`;
        if (!staffMap[key]) {
          staffMap[key] = { month, staff: name, isGP: isGP(name), totalAppts: 0, dnaCount: 0, unusedSlots: 0 };
        }
        if (type === 'appts') staffMap[key].totalAppts += value;
        else if (type === 'dna') staffMap[key].dnaCount += value;
        else if (type === 'unused') staffMap[key].unusedSlots += value;
      };

      // Helper function to update slot type aggregation by month
      const updateSlot = (month, slotName, type, value, associatedStaffName) => {
        if (!slotName) return;
        const key = `${month}_${slotName}`;
        if (!slotMap[key]) {
          slotMap[key] = { month, slotType: slotName, hasGPActivity: false, totalAppts: 0, dnaCount: 0, unusedSlots: 0 };
        }
        if (type === 'appts') slotMap[key].totalAppts += value;
        else if (type === 'dna') slotMap[key].dnaCount += value;
        else if (type === 'unused') slotMap[key].unusedSlots += value;
        if (associatedStaffName && isGP(associatedStaffName)) {
          slotMap[key].hasGPActivity = true;
        }
      };

      // Helper function to update combined staff + slot aggregation by month
      const updateCombined = (month, staffName, slotName, type, value) => {
        if (!staffName || !slotName) return;
        const key = `${month}_${staffName}_${slotName}`;
        if (!combinedMap[key]) {
          combinedMap[key] = {
            month,
            staff: staffName,
            slotType: slotName,
            isGP: isGP(staffName),
            totalAppts: 0,
            dnaCount: 0,
            unusedSlots: 0
          };
        }
        if (type === 'appts') combinedMap[key].totalAppts += value;
        else if (type === 'dna') combinedMap[key].dnaCount += value;
        else if (type === 'unused') combinedMap[key].unusedSlots += value;
      };

      // Process appointment data: Handle pivot table format where each staff member is a column

      let processedRows = 0;
      for (const row of apptData) {
        const dateStr = row['Date'];
        if (!dateStr) {
          continue;
        }

        const dateObj = parseDate(dateStr);
        if (!dateObj) {
          continue;
        }

        const monthKey = toMonthKey(dateObj);
        const dayOfWeek = row['Day'];

        if (!monthlyMap[monthKey]) {
          monthlyMap[monthKey] = {
            month: monthKey,
            dateObj: new Date(dateObj.getFullYear(), dateObj.getMonth(), 1),
            totalAppts: 0,
            daysWithAppts: new Set(),
            onlineTotal: 0,
            onlineClinicalNoAppt: 0
          };
        }

        // Track working days (exclude Sat/Sun)
        const isWorkingDay = dayOfWeek !== 'Sat' && dayOfWeek !== 'Sun';
        if (isWorkingDay) {
          monthlyMap[monthKey].daysWithAppts.add(dateStr);
        }

        // Iterate through all columns (each column is a staff member)
        let staffCount = 0;
        Object.keys(row).forEach(key => {
          if (key === 'Date' || key === 'Day') return;

          let val = row[key];
          if (typeof val === 'string') val = val.trim();
          const count = parseInt(val, 10);
          if (isNaN(count) || count === 0) return;

          monthlyMap[monthKey].totalAppts += count;
          updateStaff(monthKey, key, 'appts', count);
          staffCount++;
        });

        processedRows++;
      }
      if (import.meta.env.DEV) {
        console.log(`=== LOCAL DATA PROCESSED === ${processedRows} rows, ${Object.keys(monthlyMap).length} months, ${Object.keys(staffMap).length} staff`);
      }

      // Calculate working days per month
      Object.values(monthlyMap).forEach(m => {
        m.workingDays = m.daysWithAppts.size;
        delete m.daysWithAppts;
      });

      // Helper to get all months a staff member worked
      const getMonthsForStaff = (name) => {
        return Object.values(staffMap)
          .filter(r => r.staff === name)
          .map(r => r.month);
      };

      // Process DNA data: Distribute missed appointments proportionally across months staff worked
      let totalDNA = 0;
      for (const row of dnaData) {
        const count = parseInt(row['Appointment Count'], 10) || 0;
        const staffName = row['Staff'];
        const slotName = row['Slot Type'];

        totalDNA += count;

        const workedMonths = getMonthsForStaff(staffName);
        if (workedMonths.length > 0) {
          const splitCount = count / workedMonths.length;
          workedMonths.forEach(m => {
            updateStaff(m, staffName, 'dna', splitCount);
            if (slotName) {
              updateSlot(m, slotName, 'dna', splitCount, staffName);
              updateCombined(m, staffName, slotName, 'dna', splitCount);
            }
          });
        } else {
          // Staff not in appointment data - add to first month
          const firstMonth = Object.keys(monthlyMap)[0];
          if (firstMonth) {
            updateStaff(firstMonth, staffName, 'dna', count);
            if (slotName) {
              updateSlot(firstMonth, slotName, 'dna', count, staffName);
              updateCombined(firstMonth, staffName, slotName, 'dna', count);
            }
          }
        }
      }

      // Process unused slots: Distribute wasted capacity across months staff worked
      let totalUnused = 0;
      for (const row of unusedData) {
        const count = parseInt(row['Unused Slots'], 10) || 0;
        const totalSlots = parseInt(row['Total Slots'], 10) || 0;
        const booked = Math.max(0, totalSlots - count);
        const staffName = row['Staff'];
        const slotName = row['Slot Type'];

        totalUnused += count;

        const workedMonths = getMonthsForStaff(staffName);
        if (workedMonths.length > 0) {
          const splitCount = count / workedMonths.length;
          const splitBooked = booked / workedMonths.length;
          workedMonths.forEach(m => {
            updateStaff(m, staffName, 'unused', splitCount);
            if (slotName) {
              updateSlot(m, slotName, 'unused', splitCount, staffName);
              updateSlot(m, slotName, 'appts', splitBooked, staffName);
              updateCombined(m, staffName, slotName, 'unused', splitCount);
              updateCombined(m, staffName, slotName, 'appts', splitBooked);
            }
          });
        } else {
          // Staff not in appointment data - add to first month
          const firstMonth = Object.keys(monthlyMap)[0];
          if (firstMonth) {
            updateStaff(firstMonth, staffName, 'unused', count);
            if (slotName) {
              updateSlot(firstMonth, slotName, 'unused', count, staffName);
              updateSlot(firstMonth, slotName, 'appts', booked, staffName);
              updateCombined(firstMonth, staffName, slotName, 'unused', count);
              updateCombined(firstMonth, staffName, slotName, 'appts', booked);
            }
          }
        }
      }

      // Process online requests data: Transform raw CSV into structured format with computed properties
      const processedOnlineRows = [];
      if (configToUse.useOnline && onlineData.length > 0) {
        onlineData.forEach(row => {
          const dateStr = row['Submission started'];
          if (dateStr) {
            const date = parseDate(dateStr);
            if (date) {
              const monthKey = toMonthKey(date);
              const type = row['Type'];
              const outcome = (row['Outcome'] || '').trim();
              const outcomeLower = outcome.toLowerCase();
              const access = row['Access method'];
              const sex = row['Sex'];
              const age = parseInt(row['Age'], 10);
              const completeStr = row['Submission started'];
              const outcomeStr = row['Outcome dateTime'];

              // Aggregate online totals into monthly map
              if (monthlyMap[monthKey]) {
                monthlyMap[monthKey].onlineTotal += 1;

                // Count clinical requests that didn't result in an appointment
                if (type === 'Clinical' && !outcomeLower.includes('appointment offered') && !outcomeLower.includes('appointment booked')) {
                  monthlyMap[monthKey].onlineClinicalNoAppt += 1;
                }
              }

              processedOnlineRows.push({
                month: monthKey,
                type,
                outcome,
                outcomeLower,
                access,
                sex,
                age: !isNaN(age) ? age : null,
                date,
                completeStr,
                outcomeStr
              });
            }
          }
        });
      }

      // Store raw data for tables
      setRawStaffData(Object.values(staffMap));
      setRawSlotData(Object.values(slotMap));
      setRawCombinedData(Object.values(combinedMap));
      if (configToUse.useOnline) setRawOnlineData(processedOnlineRows);

      // Process telephony data: Extract call metrics from PDF reports using regex patterns
      if (configToUse.useTelephony && filesToProcess.telephony && filesToProcess.telephony.length > 0) {
        for (const pdfFile of filesToProcess.telephony) {
          const text = await extractTextFromPDF(pdfFile);

          // Extract month from PDF text
          const monthMatch = text.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s20\d{2}/i);
          if (monthMatch) {
            const pdfDate = new Date(monthMatch[0]);
            const monthKey = toMonthKey(pdfDate);

            if (monthlyMap[monthKey]) {
              // Extract metrics from PDF text using regex
              const extract = (r) => { const m = text.match(r); return m && m[1] ? parseFloat(m[1].replace(/,/g, '')) : 0; };
              const extractTime = (r) => {
                const m = text.match(r);
                if (m) {
                  let min = 0, sec = 0;
                  const fm = m[0];
                  const mm = fm.match(/(\d+)m/);
                  const sm = fm.match(/(\d+)s/);
                  if (mm) min = parseInt(mm[1]);
                  if (sm) sec = parseInt(sm[1]);
                  return (min * 60) + sec;
                }
                return 0;
              };
              const missedUniqueMatch = text.match(/Missed From Queue\s+Excluding Repeat Callers\s+[\d,]+\s+\(([\d.]+)%\)/i);

              monthlyMap[monthKey].telephony = {
                inboundReceived: extract(/Inbound Received\s+([\d,]+)/i),
                inboundAnswered: extract(/Inbound Answered\s+([\d,]+)/i),
                missedFromQueue: extract(/Missed From Queue\s+([\d,]+)/i),
                missedFromQueueExRepeat: extract(/Missed From Queue\s+Excluding Repeat Callers\s+([\d,]+)/i),
                missedFromQueueExRepeatPct: missedUniqueMatch && missedUniqueMatch[1] ? parseFloat(missedUniqueMatch[1]) : 0,
                answeredFromQueue: extract(/Answered From Queue\s+[\d,]+\s+\(([\d.]+)%\)/i),
                abandonedCalls: extract(/Abandoned Calls\s+[\d,]+\s+\(([\d.]+)%\)/i),
                callbacksSuccessful: extract(/Callbacks Successful\s+([\d,]+)/i),
                avgQueueTimeAnswered: extractTime(/Average Queue Time\s+Answered\s+(\d+m\s\d+s|\d+s)/i),
                avgQueueTimeMissed: extractTime(/Average Queue Time\s+Missed\s+(\d+m\s\d+s|\d+s)/i),
                avgInboundTalkTime: extractTime(/Average Inbound Talk\s+Time\s+(\d+m\s\d+s|\d+s)/i),
              };
            }
          }
        }
      }

      // Sort months chronologically
      const monthsArray = Object.values(monthlyMap).sort((a, b) => a.dateObj - b.dateObj);

      const totalApptsAll = monthsArray.reduce((sum, m) => sum + m.totalAppts, 0);
      // totalDNA and totalUnused are already calculated during DNA/Unused processing above

      // Calculate metrics for each month
      const enrichedMonths = monthsArray.map(m => {
        const { month, dateObj, totalAppts, workingDays, telephony, onlineTotal, onlineClinicalNoAppt } = m;

        // Calculate estimated DNA and unused slots using proportional distribution
        // based on this month's appointment volume relative to total appointments
        const weight = totalApptsAll > 0 ? totalAppts / totalApptsAll : 0;
        const estDNA = Math.round(totalDNA * weight);
        const estUnused = Math.round(totalUnused * weight);

        const t = telephony || {};

        const gpAppts = Object.values(staffMap)
          .filter(s => isGP(s.staff))
          .reduce((sum, s) => sum + (s.totalAppts * weight), 0);

        const estGPDNA = Math.round(estDNA * (gpAppts / (totalAppts || 1)));
        const estGPUnused = Math.round(estUnused * (gpAppts / (totalAppts || 1)));

        // Primary metric: "Patients with GP Appointment or Resolved Online Request per Day (%)"
        // Combines traditional face-to-face appointments with digitally resolved requests
        // Provides true picture of GP capacity including modern triage methods
        const gpTriageCapacityPerDayPct = workingDays > 0 && configToUse.population > 0
          ? (((gpAppts + (onlineClinicalNoAppt || 0)) / workingDays) / configToUse.population * 100)
          : 0;

        const gpRatio = t.inboundAnswered > 0 ? (gpAppts / t.inboundAnswered) : 0;
        const gpMissedDemand = gpRatio * (t.missedFromQueueExRepeat || 0);
        const gpWaste = estGPUnused + estGPDNA;
        const extraSlotsPerDay = workingDays > 0 ? ((gpMissedDemand - gpWaste) / workingDays) : 0;

        return {
          month,
          dateObj,
          totalAppts,
          workingDays,
          gpAppts,
          estDNA,
          estUnused,
          estGPDNA,
          estGPUnused,
          onlineTotal: onlineTotal || 0,
          onlineClinicalNoAppt: onlineClinicalNoAppt || 0,
          onlineRequestsPer1000: configToUse.population > 0 ? ((onlineTotal || 0) / configToUse.population * 1000) / 4 : 0,
          gpTriageCapacityPerDayPct,
          gpApptsPerDay: workingDays > 0 ? (gpAppts / configToUse.population * 100) / workingDays : 0,
          gpUtilization: (gpAppts + estGPUnused) > 0 ? (gpAppts / (gpAppts + estGPUnused) * 100) : 0,
          gpDNAPct: gpAppts > 0 ? (estGPDNA / gpAppts * 100) : 0,
          gpUnusedPct: gpAppts > 0 ? (estGPUnused / gpAppts * 100) : 0,
          conversionRatio: t.inboundAnswered ? (totalAppts / t.inboundAnswered) : 0,
          gpConversionRatio: t.inboundAnswered ? (gpAppts / t.inboundAnswered) : 0,
          utilization: (totalAppts + estUnused) > 0 ? (totalAppts / (totalAppts + estUnused) * 100) : 0,
          allApptsPerDay: workingDays > 0 ? (totalAppts / configToUse.population * 100) / workingDays : 0,
          allUnusedPct: (totalAppts + estUnused) > 0 ? (estUnused / (totalAppts + estUnused) * 100) : 0,
          allDNAPct: totalAppts > 0 ? (estDNA / totalAppts * 100) : 0,
          extraSlotsPerDay,
          inboundTotal: t.inboundReceived || 0,
          ...t
        };
      });

      console.log('📈 Enriched Months:', enrichedMonths.length, 'months');
      console.log('  - Sample month data:', enrichedMonths[0]);

      setProcessedData(enrichedMonths);

      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
        action: 'analysis_completed',
        eventName: 'local_demand_analysis_completed',
        source: customFiles ? 'sample' : 'upload',
      });

      // Generate forecast data using linear regression
      if (enrichedMonths.length >= 3) {
        const totalApptsData = enrichedMonths.map(m => m.totalAppts);
        const gpApptsData = enrichedMonths.map(m => m.gpAppts);
        const inboundTotalData = enrichedMonths.map(m => m.inboundTotal || 0);

        const forecastTotalAppts = calculateLinearForecast(totalApptsData, 2);
        const forecastGPAppts = calculateLinearForecast(gpApptsData, 2);
        const forecastInbound = calculateLinearForecast(inboundTotalData, 2);

        const lastMonth = enrichedMonths[enrichedMonths.length - 1].month;
        const nextMonthNames = getNextMonthNames(lastMonth, 2);
        const forecastLabels = [...enrichedMonths.map(m => m.month), ...nextMonthNames];

        setForecastData({
          labels: forecastLabels,
          hasData: true,
          appts: {
            actual: [...totalApptsData, null, null],
            projected: [...totalApptsData, ...forecastTotalAppts]
          },
          calls: {
            actual: [...inboundTotalData, null, null],
            projected: [...inboundTotalData, ...forecastInbound]
          },
          gpAppts: {
            actual: [...gpApptsData, null, null],
            projected: [...gpApptsData, ...forecastGPAppts]
          }
        });
      } else {
        setForecastData({ hasData: false, count: enrichedMonths.length });
      }

      setIsProcessing(false);
    } catch (err) {
      console.error("Processing Error", err);
      setError(err.message || 'An error occurred while processing the files.');
      setIsProcessing(false);
    }
  };

  // AI Analysis Handler - generates insights using OpenAI
  const runAIAnalysis = async () => {
    if (!processedData || processedData.length === 0) {
      setAiError("No data to analyze. Please process your files first.");
      return;
    }

    setIsAiLoading(true);
    setAiError(null);
    setAiReport(null);

    try {
      // Comprehensive metric definitions with titles and descriptions for AI context
      const metricDefinitions = [
        {
          key: 'workingDays',
          title: 'Working days',
          description: 'Clinical working days available in the month',
          format: 'number'
        },
        {
          key: 'totalAppts',
          title: 'All appointments delivered',
          description: 'Total appointments completed across the practice',
          format: 'number'
        },
        {
          key: 'gpAppts',
          title: 'GP appointments delivered',
          description: 'Number of GP-led appointments completed',
          format: 'number'
        },
        {
          key: 'gpApptsPerDay',
          title: 'Percentage of patient population with GP appointments per working day',
          description: 'Percentage of patient population with GP appointments per working day so that practices can standardise the number of appointments per population',
          format: 'percent1'
        },
        {
          key: 'allApptsPerDay',
          title: 'Percentage of patient population with any appointment per working day',
          description: 'Percentage of patient population with any staff appointment per working day so that practices can standardise the number of appointments per population',
          format: 'percent1'
        },
        {
          key: 'utilization',
          title: 'Utilisation (all clinicians)',
          description: 'Percentage of all appointment slots used',
          format: 'percent1'
        },
        {
          key: 'gpUtilPct',
          title: 'GP utilisation',
          description: 'Percentage of GP appointment slots used',
          format: 'percent1'
        },
        {
          key: 'gpUnusedPct',
          title: 'Unused GP capacity',
          description: 'Percentage of GP slots left unused after embargoes and DNA',
          format: 'percent1'
        },
        {
          key: 'gpDNAPct',
          title: 'GP DNA rate',
          description: 'Did-not-attend rate for GP appointments',
          format: 'percent1'
        },
        {
          key: 'allUnusedPct',
          title: 'Unused capacity (all clinicians)',
          description: 'Percentage of all clinician slots left unused',
          format: 'percent1'
        },
        {
          key: 'allDNAPct',
          title: 'DNA rate (all clinicians)',
          description: 'Did-not-attend rate for all clinicians',
          format: 'percent1'
        },
        {
          key: 'onlineTotal',
          title: 'Online requests received',
          description: 'Total online consultation requests submitted',
          format: 'number'
        },
        {
          key: 'onlineClinicalNoAppt',
          title: 'Online clinical requests without appointment',
          description: 'Clinical online requests resolved without booking an appointment',
          format: 'number'
        },
        {
          key: 'onlineRequestsPer1000',
          title: 'Online requests per 1,000 patients',
          description: 'Rate of online requests normalised by practice size',
          format: 'decimal1'
        },
        {
          key: 'gpTriageCapacityPerDayPct',
          title: 'Patients with a GP appointment or resolved online request per day (%)',
          description: 'Percentage of registered patients per working day who either had a GP appointment or had their online request resolved without an appointment',
          format: 'percent2'
        },
        {
          key: 'inboundReceived',
          title: 'Inbound calls received',
          description: 'Total inbound calls presented to the phone system',
          format: 'number'
        },
        {
          key: 'inboundAnswered',
          title: 'Inbound calls answered',
          description: 'Number of inbound calls answered by the team',
          format: 'number'
        },
        {
          key: 'missedFromQueue',
          title: 'Calls missed from queue',
          description: 'Total calls abandoned from the queue',
          format: 'number'
        },
        {
          key: 'missedFromQueueExRepeat',
          title: 'Missed calls excluding repeats',
          description: 'Unique callers who abandoned the queue (excludes repeat callers)',
          format: 'number'
        },
        {
          key: 'missedFromQueueExRepeatPct',
          title: 'Missed call rate (unique)',
          description: 'Percentage of unique callers who abandoned the queue',
          format: 'percent1'
        },
        {
          key: 'answeredFromQueue',
          title: 'Calls answered from queue',
          description: 'Calls successfully answered after waiting in queue',
          format: 'number'
        },
        {
          key: 'abandonedCalls',
          title: 'Calls abandoned at by the patient (NOT MISSED)',
          description: 'Calls that were abandoned by the caller before being answered when they listen to the IVF messaging. A high % here is not a bad thing and indicates effective call flow.',
          format: 'number'
        },
        {
          key: 'callbacksSuccessful',
          title: 'Number of Callbacks successful',
          description: 'Callbacks that successfully connected to a patient',
          format: 'number'
        },
        {
          key: 'avgQueueTimeAnswered',
          title: 'Average queue time (answered)',
          description: 'Average seconds callers waited before being answered',
          format: 'seconds'
        },
        {
          key: 'avgQueueTimeMissed',
          title: 'Average queue time (missed)',
          description: 'Average seconds callers waited before abandoning',
          format: 'seconds'
        },
        {
          key: 'avgInboundTalkTime',
          title: 'Average inbound talk time',
          description: 'Average call handling time for inbound calls (seconds)',
          format: 'seconds'
        },
        {
          key: 'capitationCallingPerDay',
          title: 'Daily call volume per 1,000 patients',
          description: 'Average daily inbound calls per 1,000 registered patients',
          format: 'percent1'
        },
        {
          key: 'gpBookConv',
          title: 'Booking conversion (GP)',
          description: 'Ratio of calls that resulted in a GP appointment booking',
          format: 'decimal2'
        },
        {
          key: 'extraSlots',
          title: 'Extra slots required per day',
          description: 'Extra slots required per day over the different months. Sometimes this is minus if meeting capacity',
          format: 'decimal1'
        }
      ];

      const formatMetricValue = (value, format) => {
        if (value === undefined || value === null || Number.isNaN(value)) return null;

        switch (format) {
          case 'percent1':
            return `${Number(value).toFixed(1)}%`;
          case 'percent2':
            return `${Number(value).toFixed(2)}%`;
          case 'decimal2':
            return Number(value).toFixed(2);
          case 'decimal1':
            return Number(value).toFixed(1);
          case 'seconds':
            return `${Number(value).toFixed(0)} seconds`;
          default:
            return Number(value);
        }
      };

      const dataSummary = processedData.map(d => ({
        month: d.month,
        metrics: metricDefinitions
          .map(metric => ({
            title: metric.title,
            description: metric.description,
            value: formatMetricValue(d[metric.key], metric.format)
          }))
          .filter(metric => metric.value !== null)
      }));

      const prompt = `
        You are an expert NHS Practice Manager and Data Analyst using CAIP Analytics.
        Analyse the following monthly performance data for ${config.surgeryName || 'this practice'} (Population: ${config.population}).

        Each metric includes a title and description to avoid ambiguity. Base all interpretations on these fields, not the raw field names.

        Data (month by month): ${JSON.stringify(dataSummary, null, 2)}

        IMPORTANT: Start your response DIRECTLY with the first section heading. Do NOT include any introduction, preamble, or explanatory text before the sections.

        Provide your analysis in exactly these two sections using bullet points:

        ### ✅ Positives
        * Highlight metrics that are performing well.

        ### 🚀 Room for Improvement & Actions
        * Identify specific issues.
        * Logic:
            * If **Online Requests** are high but **Patients with a GP appointment or resolved online request per day (%)** is low, suggest: "High digital demand is not being fully captured in clinical workload data."
            * If **Booking Conversion** is low, suggest: "High call volume not converting to appts. Review signposting."
            * If **Utilization** is low (<95%), suggest: "Wasted capacity. Review slot types in rotas where slots are going unused. This may look like unused capacity in national data sets."
            * If **DNA Rate** is high (>7%), suggest: "High DNA rate impacting capacity. Consider reviewing reminder systems."
            * If **Average Queue Time (missed)** is high (>120s), suggest: "Long wait times leading to missed calls. Review telephony staffing."
            * If **Extra slots required per day** is positive, suggest: "Consider increasing daily appointment slots by approximately X to meet demand."
            * If Abandoned Calls % is high (>20%), suggest: "High abandoned call rate. This means your call flow is effective"
            * If **Patients with a GP appointment or resolved online request per day (%)** is below 1.0%, suggest: "Low GP capacity per patient population. Consider recruitment strategies to increase access."
            * If Abandoned Calls % is low (<10%), suggest: "Low abandoned call rate. This may indicate your call flow is inneffective and too short"
            * If **Online Requests per 1,000 patients** is low (<50 per month), suggest: "Low online request volume. Promote digital access channels to patients or open up digital capacity"
            * If Missed Call Rate (unique) is high (>10%), suggest: "High unique missed call rate. Review telephony call flow and staffing levels at peak times."
            * If Missed Call Rate (unique) is low (<5%), suggest: "Low unique missed call rate. This may indicate insufficient call queue capacity leading to abandoned calls."
            * If **GP DNA Rate** is high (>10%), suggest: "High GP DNA rate impacting capacity. Consider targeted interventions for DNA reduction such as SystmOne DNA Probability Report."
            * If Patients with a GP appointment per day (%) is above 1.6%, suggest: "High GP Capacity per patient population. Consider if this is sustainable long-term and review clinical workforce wellbeing."
            * If patients with a GP appointment or resolved online request per day (%) is above 2.0%, suggest: "Very high GP capacity per patient population. This may not be sustainable long-term and could indicate over-servicing. Review clinical workforce wellbeing."
            * If patients with a GP appointment per day (%) is below 1.0%, suggest: "Low GP capacity per patient population. Consider recruitment strategies to increase access."
            * If telephony metrics show poor performance and Online Access method shows a high number of Practice Initiated Link (>20% of online requests), suggest: "Your staff may do too many online requests for patients. Consider promoting online access channels to reduce telephony demand."
            * If Patients with a GP appointment or resolved online request per day (%) is between 1.0% and 1.6%, acknowledge this as a reasonable level of access but suggest continuous monitoring to maintain balance between access and workforce wellbeing.
            * If missed call rate (unique) is between 5% and 10%, acknowledge this as a reasonable performance but suggest continuous monitoring to optimise telephony access.

            * Apply additional best-practice logic from NHS UK access improvement guidance when proposing actions.

        Keep the tone professional, constructive, and specific to NHS Primary Care. Use British English.
      `;

      // Practice context is sent so a failure alert to the team names the
      // practice it happened to.
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt: prompt,
          userPrompt: '',
          practice: {
            practiceName: config.surgeryName || '',
            odsCode: config.odsCode || '',
            month: selectedMonth || '',
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        // The API route already returns a message that is safe to show.
        const serverError = new Error(data.error || AI_GENERATION_FALLBACK_ERROR);
        serverError.userFacing = true;
        throw serverError;
      }

      const text = data.text;
      if (!text) throw new Error('No response generated from AI');

      setAiReport(text);
      setIsAiLoading(false);
    } catch (err) {
      console.error("AI Error:", err.message);
      setAiError(err.userFacing ? err.message : AI_GENERATION_FALLBACK_ERROR);
      setIsAiLoading(false);
    }
  };

  // PDF Export handler
  const handleExportPDF = async () => {
    try {
      const previousMonth = selectedMonth;
      const previousTab = activeTab;

      // Show all data for complete report
      if (selectedMonth !== 'All') {
        setSelectedMonth('All');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      // Create PDF in landscape mode
      const pdf = new jsPDF('landscape', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      // ===== PAGE 1: NHS BLUE COVER PAGE =====
      pdf.setFillColor(0, 94, 184); // NHS Blue
      pdf.rect(0, 0, pageWidth, pageHeight, 'F');

      // Add logo with white rounded box background
      const logoImg = new Image();
      logoImg.src = logo;
      await new Promise(resolve => { logoImg.onload = resolve; });

      // White rounded box for logo
      pdf.setFillColor(255, 255, 255);
      const logoBoxSize = 60;
      const logoBoxX = pageWidth / 2 - logoBoxSize / 2;
      const logoBoxY = 35;
      pdf.roundedRect(logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 8, 8, 'F');

      // Logo centered in white box
      pdf.addImage(logoImg, 'PNG', pageWidth / 2 - 25, 40, 50, 50);

      // Practice name in white NHS font
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(36);
      pdf.setFont('helvetica', 'bold');
      pdf.text(config.surgeryName || 'Surgery Report', pageWidth / 2, 120, { align: 'center' });

      // Title
      pdf.setFontSize(48);
      const dateRange = displayedData && displayedData.length > 0
        ? `${displayedData[0].month} - ${displayedData[displayedData.length - 1].month}`
        : 'N/A';
      pdf.text('Capacity & Access Data', pageWidth / 2, 145, { align: 'center' });

      // Date range
      pdf.setFontSize(24);
      pdf.setFont('helvetica', 'normal');
      pdf.text(dateRange, pageWidth / 2, 160, { align: 'center' });

      // www.CAIP.app on front page
      pdf.setFontSize(16);
      pdf.text('www.CAIP.app', pageWidth / 2, 175, { align: 'center' });

      // ===== PAGE 2: AI ANALYSIS (with placeholder if not generated) =====
      pdf.addPage();
      pdf.setFillColor(0, 94, 184);
      pdf.rect(0, 0, pageWidth, 20, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(18);
      pdf.setFont('helvetica', 'bold');
      pdf.text('C', 10, 13);

      // Highlight "AI" in CAIP
      pdf.setTextColor(255, 215, 0); // Gold color for AI
      pdf.text('AI', 17, 13);
      pdf.setTextColor(255, 255, 255);
      pdf.text('P Analysis', 28, 13);

      if (aiReport) {
        // Show AI analysis content
        pdf.setTextColor(0, 0, 0);
        pdf.setFontSize(11);
        pdf.setFont('helvetica', 'normal');
        const lines = pdf.splitTextToSize(aiReport, pageWidth - 20);
        pdf.text(lines, 10, 30);
      } else {
        // Show placeholder message
        pdf.setTextColor(100, 100, 100);
        pdf.setFontSize(14);
        pdf.setFont('helvetica', 'normal');
        pdf.text('CAIP Analysis using AI has not been generated.', pageWidth / 2, pageHeight / 2 - 10, { align: 'center' });
        pdf.text('Go back and press CAIP Analysis before exporting your data', pageWidth / 2, pageHeight / 2 + 10, { align: 'center' });
        pdf.text('to include your analysis.', pageWidth / 2, pageHeight / 2 + 25, { align: 'center' });
      }

      // ===== CAPTURE SECTIONS AS IMAGES =====
      const sectionConfigs = [
        { id: 'overview-section', title: 'Overview', tab: 'dashboard' },
        { id: 'gp-metrics-section', title: 'GP Metrics', tab: 'gp' },
      ];

      if (config.useOnline && onlineStats) {
        sectionConfigs.push({ id: 'online-section', title: 'Online Requests', tab: 'online' });
      }

      if (config.useTelephony) {
        sectionConfigs.push({ id: 'telephony-section', title: 'Telephony', tab: 'telephony' });
      }

      sectionConfigs.push({ id: 'forecast-section', title: 'Demand Forecast', tab: 'forecast' });

      for (const section of sectionConfigs) {
        // Switch to the tab to make content visible
        setActiveTab(section.tab);
        await new Promise(resolve => setTimeout(resolve, 800)); // Wait for render and tables to expand

        const element = document.getElementById(section.id);
        if (!element) continue;

        // Expand all accordions/tables in the section before capturing
        const accordions = element.querySelectorAll('[data-accordion]');
        accordions.forEach(acc => {
          const button = acc.querySelector('button');
          if (button && button.getAttribute('aria-expanded') === 'false') {
            button.click();
          }
        });
        await new Promise(resolve => setTimeout(resolve, 300)); // Wait for accordion expansion

        const canvas = await html2canvas(element, {
          scale: 2,
          useCORS: true,
          logging: false,
          backgroundColor: '#ffffff'
        });

        const imgData = canvas.toDataURL('image/png');
        const imgWidth = pageWidth - 20;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        pdf.addPage();

        // Blue header bar with white text
        pdf.setFillColor(0, 94, 184);
        pdf.rect(0, 0, pageWidth, 20, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(18);
        pdf.setFont('helvetica', 'bold');
        pdf.text(section.title, 10, 13);

        // Add section image
        let position = 30;
        pdf.addImage(imgData, 'PNG', 10, position, imgWidth, imgHeight);

        // Handle content that spans multiple pages
        let heightLeft = imgHeight - (pageHeight - position);
        while (heightLeft > 0) {
          pdf.addPage();
          pdf.setFillColor(0, 94, 184);
          pdf.rect(0, 0, pageWidth, 20, 'F');
          pdf.setTextColor(255, 255, 255);
          pdf.text(section.title + ' (continued)', 10, 13);

          position = 30 - (imgHeight - heightLeft);
          pdf.addImage(imgData, 'PNG', 10, position, imgWidth, imgHeight);
          heightLeft -= (pageHeight - 30);
        }
      }

      // ===== LAST PAGE: DISCLAIMER & ADVERTISING =====
      pdf.addPage();

      pdf.setFillColor(0, 94, 184);
      pdf.rect(0, 0, pageWidth, 20, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(18);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Important Information', 10, 13);

      // Disclaimer
      pdf.setTextColor(0, 0, 0);
      pdf.setFontSize(11);
      pdf.setFont('helvetica', 'normal');
      const disclaimerText = 'By generating the dashboard, I understand that this tool is for decision support only and does not constitute clinical advice. Data processing happens locally in your browser, but AI analysis (if used) sends anonymized statistical data to third-party services.';
      const disclaimerLines = pdf.splitTextToSize(disclaimerText, pageWidth - 20);
      pdf.text(disclaimerLines, 10, 35);

      // Advertising
      pdf.setFontSize(14);
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(0, 94, 184);
      pdf.text('Create your own practice dashboard for free at www.CAIP.app', pageWidth / 2, pageHeight - 40, { align: 'center' });

      // Logo at bottom
      pdf.addImage(logoImg, 'PNG', pageWidth / 2 - 15, pageHeight - 30, 30, 30);

      // Save PDF
      const filename = `CAIP-Analytics-${config.surgeryName?.replace(/\s+/g, '-') || 'Report'}-${new Date().toISOString().split('T')[0]}.pdf`;
      pdf.save(filename);
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
        action: 'report_exported',
        eventName: 'export',
        surface: 'main',
        params: { type: 'pdf', export_format: 'pdf' },
      });

      // Restore previous selections
      setActiveTab(previousTab);
      if (previousMonth !== 'All') {
        setTimeout(() => setSelectedMonth(previousMonth), 100);
      }

    } catch (error) {
      console.error('PDF export failed:', error);
      alert('Failed to export PDF. Please try again.');
    }
  };

  // Share dashboard handler - generates shareable URL with compressed data
  // Export dashboard to Excel file
  const handleExportToExcel = async () => {
    try {
      setExcelLoading(true);

      if (!processedData || processedData.length === 0) {
        setToast({ type: 'error', message: 'No data to export. Please process your files first.' });
        return;
      }

      const exportData = {
        processedData,
        config,
        forecastData,
        aiReport,
        rawOnlineData,
        rawStaffData,
        rawSlotData,
        rawCombinedData,
      };

      const workbook = exportDemandCapacityToExcel(exportData);
      const filename = generateExcelFilename('demand-capacity', config.surgeryName || 'Dashboard');

      XLSX.writeFile(workbook, filename);

      setShareType('excel');
      setShareUrl(null);
      setShareExpiresAt(null);
      setShowShareOptions(false);
      setToast({ type: 'success', message: 'Excel file downloaded successfully!' });
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
        action: 'report_exported',
        eventName: 'export',
        surface: 'main',
        params: { type: 'excel', export_format: 'xlsx' },
      });
    } catch (error) {
      console.error('Excel export failed:', error);
      setToast({ type: 'error', message: `Export failed: ${error.message}` });
    } finally {
      setExcelLoading(false);
    }
  };

  // Generate Firebase share link
  const handleGenerateShareLink = async () => {
    try {
      setShareLoading(true);

      if (!processedData || processedData.length === 0) {
        setToast({ type: 'error', message: 'No data to share. Please process your files first.' });
        return;
      }

      // Prevent sharing of sample/example data to reduce abuse
      if (config?.surgeryName === 'Example Surgery') {
        setToast({ type: 'error', message: 'Cannot share example data. Please upload your own data to create share links.' });
        return;
      }

      const shareData = {
        processedData,
        config,
        forecastData,
        aiReport,
        rawOnlineData,
        rawStaffData,
        rawSlotData,
        rawCombinedData,
      };

      const { shareUrl: generatedUrl, expiresAt } = await createFirebaseShare(shareData, 'demand-capacity');

      await navigator.clipboard.writeText(generatedUrl);

      setShareType('firebase');
      setShareUrl(generatedUrl);
      setShareExpiresAt(expiresAt);
      setShowShareOptions(false);
      setToast({ type: 'success', message: 'Link copied to clipboard!' });
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
        action: 'dashboard_shared',
        eventName: 'share_created',
        surface: 'main',
        params: { type: 'firebase', share_type: 'firebase' },
      });
    } catch (error) {
      console.error('Share link generation failed:', error);
      setToast({ type: 'error', message: error.message });
    } finally {
      setShareLoading(false);
    }
  };

  // Import dashboard from Excel file
  const handleImportExcel = async (file) => {
    try {
      setImportLoading(true);
      setIsProcessing(true);

      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer);

      validateExcelFile(workbook, 'demand-capacity');

      const restored = restoreDemandCapacityFromExcel(workbook);

      setProcessedData(restored.processedData);
      setConfig(restored.config);
      setForecastData(restored.forecastData);
      setAiReport(restored.aiReport);
      setRawOnlineData(restored.rawOnlineData);
      setRawStaffData(restored.rawStaffData);
      setRawSlotData(restored.rawSlotData);
      setRawCombinedData(restored.rawCombinedData);

      setDataSource('local');
      setMainTab('demand');
      setToast({ type: 'success', message: 'Dashboard restored from Excel!' });
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
        action: 'dashboard_imported',
        eventName: 'import_dashboard',
        surface: 'main',
        source: 'xlsx',
      });
    } catch (error) {
      console.error('Import failed:', error);
      setToast({ type: 'error', message: `Import failed: ${error.message}` });
    } finally {
      setImportLoading(false);
      setIsProcessing(false);
    }
  };

  // Copy AI report to clipboard
  const handleCopyAIReport = async () => {
    if (!aiReport) return;
    try {
      await navigator.clipboard.writeText(aiReport);
      // Could add a toast notification here if desired
      console.log('✅ AI report copied to clipboard');
    } catch (err) {
      console.error('❌ Failed to copy to clipboard:', err);
    }
  };

  // Reset all data and return to initial state
  const handleReset = () => {
    setConfig({
      surgeryName: '',
      odsCode: '',
      population: 10000,
      analyseTelephony: true,
      useTelephony: true,
      useOnline: true,
    });
    setFiles({
      appointments: null,
      dna: [],
      unused: [],
      onlineRequests: [],
      telephony: [],
    });
    setProcessedData(null);
    setRawStaffData([]);
    setRawSlotData([]);
    setRawCombinedData([]);
    setRawOnlineData([]);
    setForecastData(null);
    setError(null);
    setAiReport(null);
    setAiError(null);
    setActiveTab('dashboard');
    setSelectedMonth('All');
    setShowResetConfirm(false);
  };

  // Compute aggregated data with optional month filtering
  const getAggregatedData = useCallback((rawData, monthFilter, monthlyData) => {
    if (monthFilter === 'All') {
      return rawData;
    }

    const selectedMonthData = monthlyData?.find(m => m.month === monthFilter);
    if (!selectedMonthData) return rawData;

    const totalApptsAll = monthlyData.reduce((sum, m) => sum + m.totalAppts, 0);
    const weight = totalApptsAll > 0 ? selectedMonthData.totalAppts / totalApptsAll : 0;

    return rawData.map(item => {
      const monthlyAppts = Math.round(item.totalAppts * weight);
      const monthlyDNA = Math.round((item.dnaCount || 0) * weight);
      const monthlyUnused = Math.round((item.unusedSlots || 0) * weight);
      const monthlyTotal = Math.round((item.totalSlots || 0) * weight);

      return {
        ...item,
        totalAppts: monthlyAppts,
        dnaCount: monthlyDNA,
        unusedSlots: monthlyUnused,
        totalSlots: monthlyTotal
      };
    });
  }, []);

  const aggregatedStaffData = useMemo(() => {
    const data = getAggregatedData(rawStaffData, selectedMonth, processedData);

    // Group by staff name and sum across months
    const grouped = {};
    data?.forEach(item => {
      const key = item.staff;
      if (!grouped[key]) {
        grouped[key] = { name: item.staff, appts: 0, unused: 0, dna: 0, isGP: item.isGP };
      }
      grouped[key].appts += item.totalAppts || 0;
      grouped[key].unused += item.unusedSlots || 0;
      grouped[key].dna += item.dnaCount || 0;
    });

    const result = Object.values(grouped).sort((a, b) => b.appts - a.appts);
    return result;
  }, [rawStaffData, selectedMonth, processedData, getAggregatedData]);

  const aggregatedSlotData = useMemo(() => {
    const data = getAggregatedData(rawSlotData, selectedMonth, processedData);

    // Group by slot type and sum across months
    const grouped = {};
    data?.forEach(item => {
      const key = item.slotType;
      if (!grouped[key]) {
        grouped[key] = { name: item.slotType, appts: 0, unused: 0, dna: 0, hasGPActivity: false };
      }
      grouped[key].appts += item.totalAppts || 0;
      grouped[key].unused += item.unusedSlots || 0;
      grouped[key].dna += item.dnaCount || 0;
      if (item.hasGPActivity) grouped[key].hasGPActivity = true;
    });

    return Object.values(grouped).sort((a, b) => b.appts - a.appts);
  }, [rawSlotData, selectedMonth, processedData, getAggregatedData]);

  const aggregatedCombinedData = useMemo(() => {
    const data = getAggregatedData(rawCombinedData, selectedMonth, processedData);

    // Group by staff + slot combination and sum across months
    const grouped = {};
    data?.forEach(item => {
      const key = `${item.staff}|||${item.slotType}`;
      if (!grouped[key]) {
        grouped[key] = {
          name: item.staff,
          slot: item.slotType,
          appts: 0,
          unused: 0,
          dna: 0,
          isGP: item.isGP
        };
      }
      grouped[key].appts += item.totalAppts || 0;
      grouped[key].unused += item.unusedSlots || 0;
      grouped[key].dna += item.dnaCount || 0;
    });

    return Object.values(grouped).sort((a, b) => b.appts - a.appts);
  }, [rawCombinedData, selectedMonth, processedData, getAggregatedData]);

  // Calculate online request statistics
  const onlineStats = useMemo(() => {
    if (!config.useOnline || !rawOnlineData || rawOnlineData.length === 0) return null;

    const filtered = selectedMonth === 'All' ? rawOnlineData : rawOnlineData.filter(d => d.month === selectedMonth);

    if (filtered.length === 0) return null;

    const stats = {
      typeBreakdown: { Clinical: 0, Admin: 0 },
      accessMethod: {},
      sexSplit: {},
      outcomes: {},
      totalOfferedOrBooked: 0,
      totalResolved: 0,
      totalAge: 0,
      ageCount: 0,
      clinicalDurationTotal: 0,
      clinicalDurationCount: 0,
      adminDurationTotal: 0,
      adminDurationCount: 0
    };

    const parseDateTime = (str) => {
      if (!str) return null;
      let d = new Date(str);
      if (!isNaN(d.getTime())) return d;
      const parts = str.split(' ');
      const dateParts = parts[0].split('/');
      if (dateParts.length === 3) {
        return new Date(`${dateParts[2]}-${dateParts[1]}-${dateParts[0]}T${parts[1] || '00:00'}`);
      }
      return null;
    };

    filtered.forEach(row => {
      const { type, outcome, outcomeLower, access, sex, age, completeStr, outcomeStr } = row;

      if (outcomeLower.includes('appointment offered') || outcomeLower.includes('appointment booked')) {
        stats.totalOfferedOrBooked++;
      } else {
        stats.totalResolved++;
      }

      if (type) stats.typeBreakdown[type] = (stats.typeBreakdown[type] || 0) + 1;
      if (access) stats.accessMethod[access] = (stats.accessMethod[access] || 0) + 1;
      if (sex) stats.sexSplit[sex] = (stats.sexSplit[sex] || 0) + 1;
      if (outcome) stats.outcomes[outcome] = (stats.outcomes[outcome] || 0) + 1;

      if (age !== null) {
        stats.totalAge += age;
        stats.ageCount++;
      }

      if (completeStr && outcomeStr) {
        const d1 = parseDateTime(completeStr);
        const d2 = parseDateTime(outcomeStr);
        if (d1 && d2) {
          const diffMs = d2 - d1;
          const diffHrs = diffMs / (1000 * 60 * 60);
          if (diffHrs >= 0 && diffHrs < 1000) {
            if (type === 'Clinical') {
              stats.clinicalDurationTotal += diffHrs;
              stats.clinicalDurationCount++;
            } else {
              stats.adminDurationTotal += diffHrs;
              stats.adminDurationCount++;
            }
          }
        }
      }
    });

    return stats;
  }, [rawOnlineData, selectedMonth, config.useOnline]);

  // Filter displayed data by selected month
  const displayedData = useMemo(() => {
    if (!processedData) return null;
    if (selectedMonth === 'All') return processedData;
    return processedData.filter(m => m.month === selectedMonth);
  }, [processedData, selectedMonth]);

  // Get available months for filter dropdown
  const availableMonths = useMemo(() => {
    if (!processedData) return ['All'];
    return ['All', ...processedData.map(d => d.month)];
  }, [processedData]);

  // Helper to create forecast chart data
  // Helper function to create line chart data (uses displayedData from component scope)
  const createChartData = (label, dataKey, color, fill = true) => ({
    labels: displayedData?.map(d => d.month),
    datasets: [{
      label: label,
      data: displayedData?.map(d => d[dataKey]),
      borderColor: color,
      backgroundColor: fill ? `${color}20` : 'transparent',
      fill: fill,
    }]
  });

  // Helper function to create donut chart data with percentages and counts
  const createDonutData = (data, colors) => {
    const values = Object.values(data || {});
    const labels = Object.keys(data || {});
    const total = values.reduce((sum, val) => sum + val, 0);

    return {
      labels: labels.map((label, i) => {
        const percentage = total > 0 ? ((values[i] / total) * 100).toFixed(1) : 0;
        return `${label}: ${values[i]} (${percentage}%)`;
      }),
      datasets: [{
        data: values,
        backgroundColor: colors,
        borderWidth: 0,
      }]
    };
  };

  const createForecastChartData = (labelActual, labelProjected, dataObj, color) => ({
    labels: forecastData?.labels || [],
    datasets: [
      {
        label: labelActual,
        data: dataObj?.actual || [],
        borderColor: color,
        backgroundColor: 'transparent',
        tension: 0.3,
        pointRadius: 4
      },
      {
        label: labelProjected,
        data: dataObj?.projected || [],
        borderColor: color,
        borderDash: [5, 5],
        backgroundColor: 'transparent',
        tension: 0.3,
        pointRadius: 4
      }
    ]
  });

  // Month filter headers
  const isFiltered = selectedMonth !== 'All';
  const unusedHeader = isFiltered ? 'Unused Slots (Est. Monthly)' : 'Unused Slots';
  const dnaHeader = isFiltered ? 'DNAs (Est. Monthly)' : 'DNAs';
  const seasonalWarning = isFiltered ? <p className="text-xs text-amber-600 mb-3 italic flex items-center gap-1"><Info size={12} />* Monthly averages shown. Exact dates are not available in DNA/Unused CSVs.</p> : null;

  // If showing comparison view, render that instead
  if (showComparison && comparisonId) {
    return (
      <PracticeComparison
        comparisonId={comparisonId}
        onClose={() => {
          setShowComparison(false);
          setComparisonId(null);
          window.history.pushState(null, '', '/');
        }}
      />
    );
  }

  // Unsubscribe confirmation screen. Only reachable from a `?unsubscribe=TOKEN`
  // link, and the opt-out is performed by an explicit user click (POST), never
  // on page load — so link scanners can't unsubscribe people automatically.
  if (unsubConfirm) {
    const isCaipSchedule = unsubConfirm.kind === 'caip-schedule';
    const confirmUnsubscribe = async () => {
      setUnsubConfirm(c => ({ ...c, status: 'working' }));
      try {
        const res = await fetch(isCaipSchedule ? '/api/caip-schedule' : '/api/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isCaipSchedule
            ? { action: 'unsubscribe', token: unsubConfirm.token }
            : { token: unsubConfirm.token }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          setUnsubConfirm(c => ({ ...c, status: 'done', practiceName: data.practiceName || null }));
        } else {
          const data = await res.json().catch(() => ({}));
          setUnsubConfirm(c => ({ ...c, status: 'error', message: data.error || 'This unsubscribe link is invalid or has already been used.' }));
        }
      } catch {
        setUnsubConfirm(c => ({ ...c, status: 'error', message: 'Something went wrong. Please try again.' }));
      }
    };
    const done = unsubConfirm.status === 'done';
    const errored = unsubConfirm.status === 'error';
    const working = unsubConfirm.status === 'working';
    return (
      <div className="min-h-screen bg-slate-50 font-sans text-slate-800 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 text-center">
          <img src={logo} alt="CAIP Logo" className="h-12 w-12 rounded-lg object-cover mx-auto mb-5" />
          {done ? (
            <>
              <CheckCircle size={40} className="text-emerald-600 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-slate-900 mb-2">{isCaipSchedule ? 'Monthly analysis stopped' : "You've been unsubscribed"}</h1>
              <p className="text-sm text-slate-600 mb-6">
                {isCaipSchedule
                  ? `You won't receive any more monthly CAIP Analysis emails${unsubConfirm.practiceName ? ` for ${unsubConfirm.practiceName}` : ''}. You can set it up again any time from the practice's page.`
                  : "We won't send you any more emails. You can resubscribe any time from the app."}
              </p>
              <a href="/" className="inline-block bg-[#005EB8] hover:bg-[#003087] text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors">Open CAIP Analytics</a>
            </>
          ) : errored ? (
            <>
              <XCircle size={40} className="text-red-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-slate-900 mb-2">Couldn't unsubscribe</h1>
              <p className="text-sm text-slate-600 mb-6">{unsubConfirm.message}</p>
              <a href="/" className="inline-block bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors">Back to CAIP Analytics</a>
            </>
          ) : (
            <>
              <h1 className="text-xl font-bold text-slate-900 mb-2">{isCaipSchedule ? 'Stop your monthly CAIP Analysis?' : 'Unsubscribe from updates?'}</h1>
              <p className="text-sm text-slate-600 mb-6">
                {isCaipSchedule
                  ? "You'll stop receiving this practice's monthly CAIP Analysis by email. Colleagues who also receive it aren't affected. This only takes effect once you confirm below."
                  : "You'll stop receiving monthly data updates and news emails from CAIP Analytics. This only takes effect once you confirm below."}
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  onClick={confirmUnsubscribe}
                  disabled={working}
                  className="inline-flex items-center justify-center gap-2 bg-[#005EB8] hover:bg-[#003087] disabled:opacity-60 text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors"
                >
                  {working
                    ? <><Loader2 size={16} className="animate-spin" /> {isCaipSchedule ? 'Stopping…' : 'Unsubscribing…'}</>
                    : (isCaipSchedule ? 'Yes, stop the emails' : 'Yes, unsubscribe me')}
                </button>
                <a href="/" className="inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors">{isCaipSchedule ? 'No, keep them coming' : 'No, keep me subscribed'}</a>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={dataSource ? 'min-h-screen bg-slate-50 font-sans text-slate-800 pb-20' : ''}>
      {!dataSource ? (
        <HomePage
          disclaimerAccepted={disclaimerAccepted}
          nationalMaintenance={NATIONAL_MAINTENANCE}
          latestExtract={LATEST_NATIONAL_EXTRACT}
          onAcceptDisclaimer={() => {
            setDisclaimerAccepted(true);
            localStorage.setItem('caip-disclaimer-accepted', 'true');
            trackDisclaimerAccepted();
          }}
          onLearnMore={() => setShowAbout(true)}
          onOpenTestimonial={() => setShowTestimonial(true)}
          onOpenFeedback={() => setShowFeedback(true)}
          onOpenProcessing={() => setShowProcessingInfo(true)}
          onPlay={() => setShowGame(true)}
          onSelectTool={handleSelectTool}
        />
      ) : (
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50 shadow-sm/50 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <button
            onClick={() => {
              setDataSource(null);
              window.history.pushState(null, '', '/');
            }}
            className="flex items-center gap-2 sm:gap-4 min-w-0 hover:opacity-80 transition-opacity"
            title="Back to Home"
          >
            <img src={logo} alt="CAIP Logo" className="h-8 w-8 sm:h-10 sm:w-10 shrink-0 rounded-lg object-cover" />
            <div className="text-left min-w-0">
              {/* On the smallest phones let the name fit on two compact lines
                  to keep it clear of the action buttons in the fixed-height header. */}
              <h1 className="text-base sm:text-xl font-bold text-slate-900 leading-tight min-[375px]:whitespace-nowrap max-[374px]:text-xs">
                CAIP Analytics
                <span className="hidden sm:inline-block text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full align-middle ml-2">{APP_VERSION}</span>
              </h1>
              <p className="text-[10px] sm:text-xs text-slate-500 font-medium hidden sm:block">Free data analytics to help you improve capacity and access in primary care</p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={() => setShowGame(true)}
              aria-label="Play Surgery Runner"
              className="surgery-runner-button group relative inline-flex h-9 min-w-0 sm:min-w-[88px] items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-teal-300 bg-gradient-to-br from-teal-50 via-white to-blue-50 px-2 sm:px-2.5 py-1 text-slate-900 shadow-sm transition-all hover:-translate-y-0.5 hover:border-teal-500 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
              title="Take a break - play Surgery Runner"
            >
              <GPManIcon size={22} className="relative z-10 shrink-0" />
              {/* Label is dropped on phones so the title keeps its space */}
              <span className="pixel-play-text relative z-10 hidden sm:inline">PLAY</span>
              <span className="surgery-runner-glint" aria-hidden="true" />
            </button>
            <button
              onClick={() => setShowProcessingInfo(true)}
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-300 transition-all"
              title="Data Processing"
            >
              <Activity size={16} className="text-blue-500" />
            </button>
            <button
              onClick={() => setShowFeedback(true)}
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-300 transition-all"
              title="Share Feedback"
            >
              <MessageSquare size={16} className="text-blue-500" />
            </button>
            <button
              onClick={() => setShowAbout(true)}
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-purple-300 transition-all"
              title="About CAIP.app"
            >
              <HelpCircle size={16} className="text-purple-500" />
            </button>
            <a
              href="https://www.linkedin.com/in/jason-gomez-02a280115/"
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-400 transition-all"
              title="Connect on LinkedIn"
            >
              <LinkedInIcon size={16} className="text-[#0A66C2]" />
            </a>
{/* Hidden for now - set to true to re-enable */}
            {false && (
            <a
              href="https://buymeacoffee.com/jgomez"
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-yellow-400 transition-all"
              title="Buy me a coffee"
              onClick={() => trackCoffeeClick('header')}
            >
              <CoffeeIcon size={16} className="text-[#FFDD00]" />
            </a>
            )}
            <div className="h-8 w-px bg-slate-200 mx-2 hidden sm:block"></div>
            <div className="hidden lg:flex items-center gap-3 bg-white dark:bg-slate-700 px-4 py-2 rounded-full border border-slate-200 dark:border-slate-600 shadow-sm">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Made in</span>
              <a href="https://www.rushcliffehealth.org" target="_blank" rel="noopener noreferrer">
                <img src={rushcliffeLogo} alt="Rushcliffe PCN" className="h-8 w-auto grayscale hover:grayscale-0 transition-all opacity-80 hover:opacity-100" />
              </a>
              <a href="https://www.nottinghamwestpcn.co.uk" target="_blank" rel="noopener noreferrer">
                <img src={nottsWestLogo} alt="Nottingham West PCN" className="h-8 w-auto grayscale hover:grayscale-0 transition-all opacity-80 hover:opacity-100" />
              </a>
            </div>

            {/* Only show month filter and reset for Demand & Capacity section */}
            {dataSource === 'local' && mainTab === 'demand' && processedData && (
              <div className="flex items-center gap-4 text-sm">
                <div className="relative group">
                  <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg text-slate-600 cursor-pointer">
                    <Calendar size={14} />
                    <select
                      value={selectedMonth}
                      onChange={(e) => setSelectedMonth(e.target.value)}
                      className="bg-transparent border-none outline-none cursor-pointer text-sm font-medium appearance-none pr-4"
                    >
                      {availableMonths.map(m => (
                        <option key={m} value={m}>{m === 'All' ? 'All Months' : m}</option>
                      ))}
                    </select>
                    <ChevronDown size={12} className="absolute right-3 pointer-events-none" />
                  </div>
                </div>

                <button
                  onClick={() => setShowResetConfirm(true)}
                  className="text-slate-500 hover:text-red-600 transition-colors text-xs font-medium"
                >
                  Reset
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      )}

      <main className={dataSource ? 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 print:hidden' : 'hidden'}>
        {/* Back-to-home bar — replaces the old two-level tab navigation */}
        {dataSource && (
          <div className="flex items-center justify-between gap-3 mb-6" data-html2canvas-ignore="true">
            <button
              onClick={() => {
                setDataSource(null);
                window.history.pushState(null, '', '/');
              }}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <ArrowLeft size={15} className="group-hover:-translate-x-0.5 transition-transform" />
              Back to home
            </button>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              {!NATIONAL_MAINTENANCE && dataSource === 'national' && (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 font-medium">
                  <Calendar size={12} />
                  Latest extract: {LATEST_NATIONAL_EXTRACT}
                </span>
              )}
            </div>
          </div>
        )}

        {/* See Example Button - Only on Demand & Capacity tab */}
        {dataSource === 'local' && mainTab === 'demand' && !processedData && (
          <div className="flex justify-center mb-6" data-html2canvas-ignore="true">
            <button
              onClick={loadExampleData}
              disabled={isProcessing}
              className="flex items-center gap-2 px-4 py-2 text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-all font-medium shadow-sm hover:shadow"
            >
              {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <PlayCircle size={16} />}
              See Example
            </button>
          </div>
        )}

        {/* DEMAND & CAPACITY TAB */}
        {dataSource === 'local' && mainTab === 'demand' && !processedData && (
          <div className="space-y-6 max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <Card className="bg-gradient-to-r from-blue-50 via-sky-50 to-cyan-50 border-2 border-blue-200">
              <div className="text-center py-4">
                <BarChart3 className="mx-auto text-blue-600 mb-3" size={48} />
                <div className="flex items-center justify-center gap-2">
                  <h2 className="text-2xl font-bold text-slate-800">Local Demand & Capacity</h2>
                  <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    Legacy
                  </span>
                </div>
                <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
                  Upload your TPP SystmOne, X-on Surgery Connect or SystmConnect extracts for in-depth utilisation and telephony analysis.
                </p>
              </div>
            </Card>

            {/* Import CAIP Data File - at start of form */}
            <div className="bg-gradient-to-br from-slate-50 to-slate-100 p-5 rounded-xl shadow border border-slate-200 mb-6">
              <div className="flex items-start gap-4">
                <div className="flex-shrink-0">
                  <div className="w-11 h-11 bg-slate-200 rounded-lg flex items-center justify-center text-slate-600">
                    <Download size={22} />
                  </div>
                </div>
                <div className="flex-1">
                  <h4 className="text-base font-bold text-slate-900 mb-1">Import CAIP Data File</h4>
                  <p className="text-sm text-slate-600 mb-3">
                    Have a previously exported .xlsx file? Import it to restore your dashboard and continue your analysis.
                  </p>
                  <ImportButton
                    onImport={handleImportExcel}
                    loading={importLoading}
                    label="Import Dashboard"
                    variant="secondary"
                  />
                </div>
              </div>
            </div>

            <Card className="mb-6">
              <SectionHeader title="Practice Details" />

              {/* Practice Lookup */}
              <div className="mb-4 pb-4 border-b border-slate-100">
                <PracticeLookup
                  onSelect={(practice) => {
                    setConfig(prev => ({
                      ...prev,
                      odsCode: practice.odsCode,
                      population: practice.population,
                    }));
                    setToast({ type: 'success', message: `Loaded ${practice.odsCode} - Population: ${practice.population.toLocaleString()}` });
                    trackPracticeLookup(practice.odsCode, 'local');
                  }}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Surgery Name</label>
                  <input
                    type="text"
                    className="w-full px-4 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all"
                    placeholder="e.g. High Street Practice"
                    value={config.surgeryName}
                    onChange={e => setConfig({ ...config, surgeryName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    ODS Code <span className="text-slate-400 text-xs">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    className="w-full px-4 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all font-mono uppercase"
                    placeholder="e.g. A12345"
                    maxLength={10}
                    value={config.odsCode}
                    onChange={e => setConfig({ ...config, odsCode: e.target.value.toUpperCase() })}
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    Find at <a href="https://odsportal.digital.nhs.uk" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">ODS Portal</a>
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Patient Population</label>
                  <input
                    type="number"
                    className="w-full px-4 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all"
                    value={config.population}
                    onChange={e => setConfig({ ...config, population: e.target.value })}
                  />
                  <p className="text-xs text-slate-400 mt-1">Auto-filled from NHS data, but you can adjust</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" id="telephony" className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" checked={config.useTelephony} onChange={e => setConfig({ ...config, useTelephony: e.target.checked })} />
                    <label htmlFor="telephony" className="text-sm text-slate-700 font-medium">Analyse Telephony Data</label>
                  </div>
                  {!config.useTelephony && <p className="text-xs text-amber-600 mt-1 ml-6">Dashboard will be incomplete without call data.</p>}
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" id="online" className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" checked={config.useOnline} onChange={e => setConfig({ ...config, useOnline: e.target.checked })} />
                    <label htmlFor="online" className="text-sm text-slate-700 font-medium">Analyse Online Requests</label>
                  </div>
                  {!config.useOnline && <p className="text-xs text-amber-600 mt-1 ml-6">Digital capacity metrics will not be shown.</p>}
                </div>
              </div>
            </Card>

            <Card>
              <SectionHeader title="Data Uploads" subtitle="Ensure date ranges match across files." />

              <FileInput
                label="Appointment Extract (CSV) *"
                helpText="TPP SystmOne limits to 1 year per extract - Multiple files supported for multi-year analysis"
                accept=".csv"
                file={files.appointments}
                isMulti={true}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setFiles(prev => ({ ...prev, appointments: [...prev.appointments, ...Array.from(e.target.files)] }));
                  }
                }}
                onRemove={(index) => {
                  setFiles(prev => ({ ...prev, appointments: prev.appointments.filter((_, i) => i !== index) }));
                }}
              />
              <FileInput
                label="DNA Extract (CSV) *"
                helpText={<>(Must tick <strong>Staff Name</strong> and <strong>Slot Type</strong> in SystmOne) • Multiple files supported (3 months max per file)</>}
                accept=".csv"
                file={files.dna}
                isMulti={true}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setFiles(prev => ({ ...prev, dna: [...prev.dna, ...Array.from(e.target.files)] }));
                  }
                }}
                onRemove={(index) => {
                  setFiles(prev => ({ ...prev, dna: prev.dna.filter((_, i) => i !== index) }));
                }}
              />
              <FileInput
                label="Unused Extract (CSV) *"
                helpText={<>(Must tick <strong>Staff Name</strong> and <strong>Slot Type</strong> in SystmOne) • Multiple files supported (3 months max per file)</>}
                accept=".csv"
                file={files.unused}
                isMulti={true}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setFiles(prev => ({ ...prev, unused: [...prev.unused, ...Array.from(e.target.files)] }));
                  }
                }}
                onRemove={(index) => {
                  setFiles(prev => ({ ...prev, unused: prev.unused.filter((_, i) => i !== index) }));
                }}
              />
              <FileInput
                label="Online Requests (CSV) - SystmConnect"
                helpText="Misc Reports → SystmConnect Report (Remove Patient Name column) • Multiple files supported (5000 rows max per file)"
                accept=".csv"
                file={files.onlineRequests}
                isMulti={true}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setFiles(prev => ({ ...prev, onlineRequests: [...prev.onlineRequests, ...Array.from(e.target.files)] }));
                  }
                }}
                onRemove={(index) => {
                  setFiles(prev => ({ ...prev, onlineRequests: prev.onlineRequests.filter((_, i) => i !== index) }));
                }}
                badge="Accurx Coming Soon"
                disabled={!config.useOnline}
              />

              <FileInput
                label="Telephony Reports (PDF) *"
                helpText="(Simply upload your X-on Surgery Connect Monthly Management Reports - only summary data is used)"
                accept="application/pdf"
                file={files.telephony}
                isMulti={true}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setFiles(prev => ({ ...prev, telephony: [...prev.telephony, ...Array.from(e.target.files)] }));
                  }
                }}
                onRemove={(index) => {
                  setFiles(prev => ({ ...prev, telephony: prev.telephony.filter((_, i) => i !== index) }));
                }}
                disabled={!config.useTelephony}
              />

              {error && (
                <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-xl flex items-start gap-3 text-sm border border-red-100">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span className="font-medium">{error}</span>
                </div>
              )}

              <DisclaimerNotice />

              <button
                onClick={() => processFiles()}
                disabled={isProcessing || files.appointments.length === 0}
                className={`w-full py-3 rounded-xl font-bold text-white shadow-lg shadow-blue-500/20 transition-all
                   ${isProcessing || files.appointments.length === 0 ? 'bg-slate-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 hover:scale-[1.02] active:scale-[0.98]'}
                 `}
              >
                {isProcessing ? 'Analysing Data...' : 'Generate Dashboard'}
              </button>
            </Card>

            {/* Follow Up Analysis promo */}
            <div
              onClick={() => { setMainTab('followup'); trackTabView('local', 'followup'); }}
              className="mt-6 p-4 bg-gradient-to-r from-emerald-50 to-teal-50 border-2 border-emerald-200 rounded-xl cursor-pointer hover:shadow-md hover:border-emerald-300 transition-all group"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-emerald-100 rounded-xl flex items-center justify-center text-emerald-600 group-hover:bg-emerald-200 transition-colors">
                  <Users size={24} />
                </div>
                <div className="flex-1">
                  <h4 className="font-bold text-emerald-800 flex items-center gap-2">
                    Follow Up Analysis
                    <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700">New</span>
                  </h4>
                  <p className="text-sm text-emerald-700">
                    Upload your appointment CSV to analyse patient follow-up rates by GP - see how often patients return within 1, 2 and 4 weeks.
                  </p>
                </div>
                <ChevronDown size={20} className="text-emerald-400 rotate-[-90deg] group-hover:translate-x-1 transition-transform" />
              </div>
            </div>
          </div>
        )}

        {dataSource === 'local' && mainTab === 'demand' && processedData && (
          <div className="animate-in fade-in duration-700" id="dashboard-content">
            {/* Tool Header — matches Triage / Follow Up style */}
            <Card className="bg-gradient-to-r from-blue-50 via-sky-50 to-cyan-50 border-2 border-blue-200 mb-6 print:hidden">
              <div className="text-center py-4">
                <BarChart3 className="mx-auto text-blue-600 mb-3" size={48} />
                <div className="flex items-center justify-center gap-2">
                  <h2 className="text-2xl font-bold text-slate-800">Local Demand & Capacity</h2>
                  <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    Legacy
                  </span>
                </div>
                <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
                  In-depth utilisation, telephony and online-request analysis from your local data extracts.
                </p>
              </div>
            </Card>

            {/* Practice Header - Visible on screen and print */}
            {config.surgeryName && (
              <Card className="mb-6 text-center bg-gradient-to-br from-blue-50 to-white border-blue-100">
                <h1 className="text-3xl font-bold text-slate-900 mb-2">{config.surgeryName}</h1>
                <p className="text-sm text-slate-500">
                  Practice Population: <span className="font-semibold text-slate-700">{config.population?.toLocaleString()}</span>
                </p>
                <p className="text-xs text-slate-400 mt-2 print:block">Generated on {new Date().toLocaleDateString()}</p>
              </Card>
            )}

            {aiReport && (
              <Card className="mb-8 bg-gradient-to-br from-indigo-50 to-white border-indigo-100 animate-in slide-in-from-top-4 duration-500 shadow-md">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600">
                    <Sparkles size={20} />
                  </div>
                  <h3 className="text-lg font-bold text-indigo-900">CAIP Analysis</h3>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      onClick={handleCopyAIReport}
                      className="flex items-center gap-1 px-3 py-1 text-sm text-indigo-600 hover:text-indigo-800 hover:bg-indigo-100 rounded-lg transition-colors"
                      title="Copy to clipboard"
                    >
                      <Copy size={14} />
                      <span>Copy</span>
                    </button>
                    <button
                      onClick={() => setIsAiMinimized(!isAiMinimized)}
                      className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded transition-colors"
                      title={isAiMinimized ? "Expand" : "Minimize"}
                    >
                      {isAiMinimized ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
                    </button>
                    <button
                      onClick={() => {
                        setAiReport(null);
                        setIsAiMinimized(false);
                      }}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                      title="Close"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
                {!isAiMinimized && (
                  <div className="prose prose-sm prose-indigo max-w-none">
                    <SimpleMarkdown text={aiReport} />
                  </div>
                )}
              </Card>
            )}

            {aiError && (
              <div className="mb-8 p-4 bg-red-50 text-red-700 rounded-xl flex items-start gap-2 text-sm">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">AI Generation Error</p>
                  <p className="mt-1">{aiError}</p>
                </div>
              </div>
            )}

            {/* ACTION BUTTONS: Centered above tabs */}
            <div className="flex justify-center gap-4 mb-6" data-html2canvas-ignore="true">
              {/* 1. CAIP Analysis Button */}
              <button
                onClick={() => setShowAIConsent(true)}
                disabled={isAiLoading}
                className="group relative inline-flex items-center justify-center px-8 py-3 overflow-hidden rounded-full bg-slate-900 font-medium text-white shadow-2xl transition-all duration-300 hover:scale-105 hover:shadow-purple-500/50 disabled:opacity-70"
              >
                <span className="absolute inset-0 h-full w-full bg-gradient-to-br from-purple-600 via-indigo-600 to-purple-700 opacity-100 transition-all duration-300 group-hover:from-purple-500 group-hover:via-indigo-500 group-hover:to-purple-600"></span>
                <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-1000 group-hover:translate-x-full"></span>
                <span className="absolute inset-0 rounded-full border border-white/20"></span>
                <span className="relative flex items-center gap-2">
                  {isAiLoading ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} className="animate-pulse" />}
                  <span className="font-bold tracking-wide">
                    C<span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-300 to-pink-300 animate-pulse">AI</span>P Analysis
                  </span>
                </span>
              </button>

              {/* 2. Export PDF Button - Hidden for now */}
              <button
                onClick={handleExportPDF}
                className="hidden flex items-center gap-2 px-6 py-3 bg-white text-slate-600 border border-slate-200 rounded-full hover:bg-slate-50 hover:border-slate-300 hover:text-slate-800 transition-all shadow-sm hover:shadow-md disabled:opacity-70"
              >
                <Download size={18} />
                <span className="font-semibold">Export PDF</span>
              </button>

              {/* 3. Share Button with dropdown */}
              <div className="relative">
                <button
                  onClick={() => setShowShareOptions(!showShareOptions)}
                  className="flex items-center gap-2 px-6 py-3 bg-white text-slate-600 border border-slate-200 rounded-full hover:bg-slate-50 hover:border-slate-300 hover:text-slate-800 transition-all shadow-sm hover:shadow-md disabled:opacity-70"
                >
                  <Share2 size={18} />
                  <span className="font-semibold">Share Dashboard</span>
                  <ChevronDown size={16} className={`transition-transform ${showShareOptions ? 'rotate-180' : ''}`} />
                </button>
                <ShareOptionsModal
                  isOpen={showShareOptions}
                  onClose={() => setShowShareOptions(false)}
                  onExportExcel={handleExportToExcel}
                  onGenerateLink={handleGenerateShareLink}
                  excelLoading={excelLoading}
                  linkLoading={shareLoading}
                />
              </div>

              {/* 4. Compare Practices Button */}
              <button
                onClick={() => setShowComparisonBuilder(true)}
                className="flex items-center gap-2 px-6 py-3 bg-white text-emerald-600 border border-emerald-200 rounded-full hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 transition-all shadow-sm hover:shadow-md"
              >
                <Users size={18} />
                <span className="font-semibold">Compare Practices</span>
              </button>
            </div>

            <div className="flex justify-center mb-8" data-html2canvas-ignore="true">
              <div className="bg-white p-1 rounded-xl shadow-sm border border-slate-200 inline-flex">
                {[
                  { id: 'dashboard', label: 'Overview', icon: Activity },
                  { id: 'gp', label: 'GP Metrics', icon: Users },
                  ...(config.useOnline && onlineStats ? [{ id: 'online', label: 'Online', icon: Monitor }] : []), // Conditional Tab
                  ...(config.useTelephony ? [{ id: 'telephony', label: 'Telephony', icon: Phone }] : []), // Conditional Tab
                  { id: 'forecast', label: 'Forecast', icon: Calendar }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === tab.id ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    <tab.icon size={16} />
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* --- VISIBLE CONTENT (Interactive) --- */}
            {activeTab === 'dashboard' && (
              <div id="overview-section" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <MetricCard
                    title="Total Appointments"
                    value={displayedData.reduce((a, b) => a + (b.totalAppts || 0), 0).toLocaleString()}
                    subtext={selectedMonth === 'All' ? `Over ${processedData.length} months` : selectedMonth}
                    icon={Calendar}
                    color="text-blue-600"
                  />
                  <MetricCard
                    title="Total Online Requests"
                    value={displayedData.reduce((a, b) => a + (b.onlineTotal || 0), 0).toLocaleString()}
                    subtext="All request types"
                    icon={Monitor}
                    color="text-teal-600"
                  />
                  <MetricCard
                    title="Avg Inbound Calls"
                    value={Math.round(displayedData.reduce((a, b) => a + (b.inboundReceived || 0), 0) / (selectedMonth === 'All' ? displayedData.length : 1)).toLocaleString()}
                    subtext="Per month"
                    icon={Phone}
                    color="text-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card className="h-80 lg:col-span-1">
                    <h3 className="font-bold text-slate-700 mb-4">Appointment Trends</h3>
                    <Line data={createChartData('Total Appointments', 'totalAppts', NHS_BLUE)} options={commonOptions} />
                  </Card>
                  <Card className="h-80">
                    <h3 className="font-bold text-slate-700 mb-2">Online Request Rate</h3>
                    <p className="text-xs text-slate-400 mb-4">Requests per 1000 patients per week</p>
                    <Line data={createChartData('Requests/1000/wk', 'onlineRequestsPer1000', NHS_AQUA, false)} options={onlineRequestBandOptions} />
                  </Card>
                </div>

                <Accordion title="Staff Breakdown (All Staff)" icon={Users}>
                  {seasonalWarning}
                  {aggregatedStaffData && (
                    <SortableTable
                      data={aggregatedStaffData}
                      columns={[
                        { header: 'Name', accessor: 'name' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>

                <Accordion title="Slot Type Breakdown (All Slots)" icon={Activity}>
                  {seasonalWarning}
                  {aggregatedSlotData && (
                    <SortableTable
                      data={aggregatedSlotData}
                      searchPlaceholder="Search slot type..."
                      columns={[
                        { header: 'Slot Type', accessor: 'name' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>

                <Accordion title="Staff & Slot Performance" icon={User}>
                  {seasonalWarning}
                  {aggregatedCombinedData && (
                    <SortableTable
                      data={aggregatedCombinedData}
                      searchPlaceholder="Search staff or slot..."
                      columns={[
                        { header: 'Name', accessor: 'name' },
                        { header: 'Slot Type', accessor: 'slot', render: (row) => row.slot || '-' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>
              </div>
            )}

            {activeTab === 'gp' && (
              <div id="gp-metrics-section" className="space-y-6">
                <Card className="h-96 border-2 border-teal-100 shadow-md bg-gradient-to-br from-white to-teal-50/30">
                  <h3 className="font-bold text-slate-800 mb-2 text-lg flex items-center gap-2"><Activity className="text-teal-600" size={24} /> Patients with GP Appointment or Resolved Online Request per Day (%)</h3>
                  <p className="text-sm text-slate-500 mb-4">Percentage of registered patients each working day who either attended a GP appointment or had their online request resolved without needing one.</p>
                  <div className="h-72">
                    <Line data={createChartData('GP appointment or online resolve per day (%)', 'gpTriageCapacityPerDayPct', NHS_AQUA, false)} options={gpBandOptions} />
                  </div>
                </Card>

                <Card className="h-96 border-2 border-blue-100 shadow-md">
                  <h3 className="font-bold text-slate-800 mb-2 text-lg">Patients with GP Appointment per Day (%)</h3>
                  <p className="text-sm text-slate-500 mb-4">Performance Bands: Red (&lt;0.85%), Amber (0.85-1.10%), Green (1.10-1.30%), Blue (&gt;1.30%)</p>
                  <div className="h-72">
                    <Line data={createChartData('GP Appts %', 'gpApptsPerDay', NHS_DARK_BLUE, false)} options={gpBandOptions} />
                  </div>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="h-80">
                    <h3 className="font-bold text-slate-700 mb-2">GP Capacity Utilisation</h3>
                    <p className="text-xs text-slate-400 mb-4">% of total GP capacity (Appts + Unused) that was used</p>
                    <Line data={createChartData('Utilisation %', 'gpUtilization', NHS_GREEN)} options={utilizationOptions} />
                  </Card>
                  <Card className="h-80">
                    <h3 className="font-bold text-slate-700 mb-2">GP Booking Conversion</h3>
                    <p className="text-xs text-slate-400 mb-4">GP Appointments per answered call</p>
                    <Line data={createChartData('GP Conversion Ratio', 'gpConversionRatio', NHS_PURPLE)} options={ratioOptions} />
                  </Card>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <Card className="h-64">
                    <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">GP Unused Slots</h3>
                    <p className="text-xs text-slate-400 mb-4">% of total GP slots</p>
                    <div className="h-40">
                      <Line data={createChartData('GP Unused %', 'gpUnusedPct', NHS_GREEN)} options={percentageOptions} />
                    </div>
                  </Card>
                  <Card className="h-64">
                    <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">GP DNA Rate</h3>
                    <p className="text-xs text-slate-400 mb-4">% of GP appointments</p>
                    <div className="h-40">
                      <Line data={createChartData('GP DNA %', 'gpDNAPct', NHS_RED)} options={percentageOptions} />
                    </div>
                  </Card>
                  <Card className="h-64">
                    <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">GP Appointments</h3>
                    <p className="text-xs text-slate-400 mb-4">Total GP appointments</p>
                    <div className="h-40">
                      <Bar data={{
                        labels: displayedData.map(d => d.month),
                        datasets: [
                          { label: 'GP Appointments', data: displayedData.map(d => d.gpAppts), backgroundColor: NHS_BLUE },
                        ]
                      }} options={commonOptions} />
                    </div>
                  </Card>
                </div>

                <Accordion title="GP Performance Breakdown" icon={User}>
                  {seasonalWarning}
                  {aggregatedStaffData && (
                    <SortableTable
                      data={aggregatedStaffData.filter(s => s.isGP)}
                      columns={[
                        { header: 'GP Name', accessor: 'name' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>

                <Accordion title="GP Slot Type Breakdown" icon={Activity}>
                  {seasonalWarning}
                  {aggregatedSlotData && (
                    <SortableTable
                      data={aggregatedSlotData.filter(s => s.hasGPActivity)}
                      searchPlaceholder="Search slot type..."
                      columns={[
                        { header: 'Slot Type', accessor: 'name' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>

                <Accordion title="GP Staff & Slot Performance" icon={User}>
                  {seasonalWarning}
                  {aggregatedCombinedData && (
                    <SortableTable
                      data={aggregatedCombinedData.filter(s => s.isGP)}
                      searchPlaceholder="Search GP or slot..."
                      columns={[
                        { header: 'Name', accessor: 'name' },
                        { header: 'Slot Type', accessor: 'slot', render: (row) => row.slot || '-' },
                        { header: 'Appointments', accessor: 'appts', render: (row) => Math.round(row.appts).toLocaleString() },
                        { header: unusedHeader, accessor: 'unused', render: (row) => `${Math.round(row.unused).toLocaleString()} (${((row.unused / (row.appts + row.unused || 1)) * 100).toFixed(1)}%)` },
                        { header: dnaHeader, accessor: 'dna', render: (row) => `${Math.round(row.dna).toLocaleString()} (${((row.dna / (row.appts || 1)) * 100).toFixed(1)}%)` }
                      ]}
                    />
                  )}
                </Accordion>
              </div>
            )}

            {/* NEW ONLINE TAB */}
            {activeTab === 'online' && onlineStats && (
              <div id="online-section" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Total Online Requests</p>
                    <h3 className="text-2xl font-bold text-teal-600">{displayedData.reduce((a, b) => a + (b.onlineTotal || 0), 0).toLocaleString()}</h3>
                  </Card>
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Offered/Booked Appt</p>
                    <h3 className="text-2xl font-bold text-blue-600">{onlineStats.totalOfferedOrBooked.toLocaleString()}</h3>
                  </Card>
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Digital Resolve</p>
                    <h3 className="text-2xl font-bold text-green-600">{onlineStats.totalResolved.toLocaleString()}</h3>
                  </Card>
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Avg Requests/Month</p>
                    <h3 className="text-2xl font-bold text-indigo-600">{Math.round(displayedData.reduce((a, b) => a + (b.onlineTotal || 0), 0) / (selectedMonth === 'All' ? displayedData.length : 1)).toLocaleString()}</h3>
                  </Card>
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Avg Patient Age</p>
                    <h3 className="text-2xl font-bold text-amber-600">{onlineStats.ageCount ? Math.round(onlineStats.totalAge / onlineStats.ageCount) : 0} yrs</h3>
                  </Card>
                  <Card className="p-4 flex flex-col justify-between">
                    <p className="text-xs font-bold text-slate-400 uppercase">Avg Time (Clin vs Admin)</p>
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs"><span>Clinical:</span> <span className="font-bold text-purple-600">{onlineStats.clinicalDurationCount ? (onlineStats.clinicalDurationTotal / onlineStats.clinicalDurationCount).toFixed(1) : 0}h</span></div>
                      <div className="flex justify-between text-xs"><span>Admin:</span> <span className="font-bold text-slate-600">{onlineStats.adminDurationCount ? (onlineStats.adminDurationTotal / onlineStats.adminDurationCount).toFixed(1) : 0}h</span></div>
                    </div>
                  </Card>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <Card>
                    <h3 className="font-bold text-slate-700 mb-4">Request Type</h3>
                    <div className="h-56 relative flex items-center justify-center">
                      <Doughnut data={createDonutData(onlineStats.typeBreakdown, [NHS_BLUE, NHS_AMBER])} options={donutOptions} />
                    </div>
                  </Card>
                  <Card>
                    <h3 className="font-bold text-slate-700 mb-4">Access Method</h3>
                    <div className="h-56 relative flex items-center justify-center">
                      <Doughnut data={createDonutData(onlineStats.accessMethod, [NHS_GREEN, NHS_PURPLE, NHS_AQUA])} options={donutOptions} />
                    </div>
                  </Card>
                  <Card>
                    <h3 className="font-bold text-slate-700 mb-4">Patient Sex</h3>
                    <div className="h-56 relative flex items-center justify-center">
                      <Doughnut data={createDonutData(onlineStats.sexSplit, [NHS_BLUE, NHS_PINK])} options={donutOptions} />
                    </div>
                  </Card>
                </div>

                <Card className="h-80">
                  <h3 className="font-bold text-slate-700 mb-2">Online Request Rate</h3>
                  <p className="text-xs text-slate-400 mb-4">Requests per 1000 patients per week</p>
                  <Line data={createChartData('Requests/1000/wk', 'onlineRequestsPer1000', NHS_AQUA, false)} options={onlineRequestBandOptions} />
                </Card>

                <Card className="h-96">
                  <h3 className="font-bold text-slate-800 mb-4">Outcome Breakdown</h3>
                  <Bar
                    data={{
                      labels: Object.keys(onlineStats.outcomes),
                      datasets: [{
                        label: 'Count',
                        data: Object.values(onlineStats.outcomes),
                        backgroundColor: NHS_AQUA,
                        borderRadius: 4
                      }]
                    }}
                    options={{
                      ...commonOptions,
                      indexAxis: 'y', // Horizontal Bar Chart
                      scales: { x: { beginAtZero: true } }
                    }}
                  />
                </Card>
              </div>
            )}

            {activeTab === 'online' && !onlineStats && (
              <div className="text-center py-20 text-slate-400 bg-white rounded-xl border border-dashed border-slate-300">
                <Monitor size={48} className="mx-auto mb-4 opacity-50" />
                <p>No Online Request data uploaded.</p>
                <p className="text-sm mt-2">Upload a SystmConnect extract to see these metrics.</p>
              </div>
            )}

            {activeTab === 'telephony' && (
              <div id="telephony-section" className="space-y-6">
                {!config.useTelephony ? ( // Fixed condition logic
                  <div className="text-center py-20 text-slate-400">
                    <p>Telephony analysis is disabled.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                      {[
                        { l: 'Inbound Calls', k: 'inboundReceived', c: 'text-blue-600' },
                        { l: 'Answered Queue', k: 'answeredFromQueue', c: 'text-green-600', suffix: '%' },
                        { l: 'Abandoned', k: 'abandonedCalls', c: 'text-amber-600', suffix: '%' },
                        { l: 'Callbacks Success', k: 'callbacksSuccessful', c: 'text-blue-500' },
                        { l: 'Avg Wait', k: 'avgQueueTimeAnswered', c: 'text-slate-600', fmt: v => `${Math.floor(v / 60)}m ${v % 60}s` }
                      ].map((m, i) => {
                        const lastMonth = displayedData[displayedData.length - 1] || {};
                        const value = lastMonth[m.k] || 0;
                        return (
                          <Card key={i} className="p-4 border border-slate-200 shadow-none bg-slate-50">
                            <p className="text-xs font-bold text-slate-400 uppercase">{m.l}</p>
                            <p className={`text-xl font-bold ${m.c} mt-1`}>
                              {m.fmt ? m.fmt(value) : `${value.toLocaleString()}${m.suffix || ''}`}
                            </p>
                            <p className="text-[10px] text-slate-400">{selectedMonth === 'All' ? 'Latest Month' : selectedMonth}</p>
                          </Card>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                      <Card className="h-80">
                        <h3 className="font-bold text-slate-700 mb-4">Queue Percentage Split</h3>
                        <Bar data={{
                          labels: displayedData.map(d => d.month),
                          datasets: [
                            {
                              label: 'Answered %',
                              data: displayedData.map(d => 100 - (d.missedFromQueueExRepeatPct || 0)),
                              backgroundColor: NHS_GREEN
                            },
                            {
                              label: 'Missed (Unique) %',
                              data: displayedData.map(d => d.missedFromQueueExRepeatPct || 0),
                              backgroundColor: NHS_RED
                            }
                          ]
                        }} options={stackedPercentageOptions} />
                      </Card>
                      <Card className="h-80">
                        <h3 className="font-bold text-slate-700 mb-4">Abandoned Calls (%)</h3>
                        <Line data={createChartData('Abandoned %', 'abandonedCalls', NHS_AMBER)} options={percentageOptions} />
                      </Card>
                      <Card className="h-80">
                        <h3 className="font-bold text-slate-700 mb-4">Missed Call % (Unique)</h3>
                        <Line data={createChartData('Missed Unique %', 'missedFromQueueExRepeatPct', NHS_RED)} options={percentageOptions} />
                      </Card>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <Card className="h-64">
                        <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">Avg Queue Time (Answered)</h3>
                        <div className="h-40">
                          <Line data={createChartData('Time', 'avgQueueTimeAnswered', NHS_BLUE)} options={timeOptions} />
                        </div>
                      </Card>
                      <Card className="h-64">
                        <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">Avg Queue Time (Missed)</h3>
                        <div className="h-40">
                          <Line data={createChartData('Time', 'avgQueueTimeMissed', NHS_RED)} options={timeOptions} />
                        </div>
                      </Card>
                      <Card className="h-64">
                        <h3 className="font-bold text-slate-700 mb-2 text-sm uppercase">Avg Inbound Talk Time</h3>
                        <div className="h-40">
                          <Line data={createChartData('Time', 'avgInboundTalkTime', NHS_GREY)} options={timeOptions} />
                        </div>
                      </Card>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'forecast' && (
              <div id="forecast-section" className="max-w-4xl mx-auto space-y-6">
                <Card className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white border-none">
                  <div className="flex items-start gap-4">
                    <div className="p-3 bg-white/10 rounded-xl">
                      <Activity size={32} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-bold">Demand Forecasting (GP Only)</h3>
                      <p className="text-blue-100 mt-2 max-w-xl">
                        We've analyzed your missed calls, GP DNA rates, and GP unused slots to calculate the "Ideal" scenario.
                        This metric estimates the number of <strong>extra GP appointments per day</strong> required to meet hidden demand.
                      </p>
                    </div>
                  </div>
                </Card>

                <Card>
                  <h3 className="font-bold text-slate-800 mb-6">Extra GP Appointments Needed Per Day (Forecast)</h3>
                  <div className="h-80">
                    <Bar data={{
                      labels: displayedData.map(d => d.month),
                      datasets: [{
                        label: 'Shortfall (Slots/Day)',
                        data: displayedData.map(d => d.extraSlotsPerDay),
                        backgroundColor: displayedData.map(d => d.extraSlotsPerDay > 0 ? '#EF4444' : '#10B981'),
                      }]
                    }} options={pdfChartOptions} />
                  </div>
                  <div className="mt-6 bg-slate-50 p-4 rounded-xl text-sm text-slate-600">
                    <p className="font-semibold mb-2 flex items-center gap-2"><Info size={16} /> How is this calculated?</p>
                    <p className="mb-2">
                      We take the demand hidden in missed calls (extrapolated using your booking ratio) and subtract your wasted GP capacity (DNAs and Unused slots).
                    </p>
                    <code className="block bg-slate-100 p-2 rounded border border-slate-200 text-xs font-mono">
                      ( (GPAppts/AnsweredRatio × MissedCalls) - (GPUnused + GPDNA) ) ÷ WorkingDays
                    </code>
                  </div>
                </Card>
                {forecastData && forecastData.hasData && (
                  <div>
                    <h3 className="text-xl font-bold text-slate-700 mb-4 mt-8">Future Trends (Next 2 Months)</h3>
                    <div className="grid grid-cols-2 gap-6">
                      <div className="h-80 border border-slate-200 rounded-xl p-4"><Line data={createForecastChartData('Actual Appointments', 'Forecast Trend', forecastData.appts, NHS_BLUE)} options={pdfChartOptions} /></div>
                      <div className="h-80 border border-slate-200 rounded-xl p-4"><Line data={createForecastChartData('Actual Calls', 'Forecast Trend', forecastData.calls, NHS_PURPLE)} options={pdfChartOptions} /></div>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        )}

        {/* NATIONAL DATA - offline behind the maintenance splash when SPLASH_SCREEN=enabled */}
        {NATIONAL_MAINTENANCE && dataSource === 'national' && (
          <NationalMaintenanceSplash
            onGoHome={() => {
              setDataSource(null);
              window.history.pushState(null, '', '/');
            }}
            onSelectTool={handleSelectTool}
          />
        )}

        {/* NATIONAL DATA - Unified Demand & Capacity component handles all national data */}
        {!NATIONAL_MAINTENANCE && nationalDataVisited && dataSource === 'national' && (
          <NationalDemandCapacity
            sharedPractice={sharedPractice}
            setSharedPractice={setSharedPractice}
            sharedBookmarks={sharedBookmarks}
            updateSharedBookmarks={updateSharedBookmarks}
            sharedUsageStats={sharedUsageStats}
            recordPracticeUsage={recordPracticeUsage}
            initialOdsCode={initialNationalOdsCode}
            initialAutoAnalyze={initialNationalAutoAnalyze}
            onOpenFeedback={() => setShowFeedback(true)}
            onExit={() => {
              setDataSource(null);
              window.history.pushState(null, '', '/');
            }}
          />
        )}

        {/* PRACTICE WEBSITE INSPECTOR */}
        {dataSource === 'practice-access' && mainTab === 'inspector' && (
          <PracticeAccessInspector
            initialUrl={initialPracticeAccessUrl}
            onInitialUrlConsumed={() => setInitialPracticeAccessUrl('')}
          />
        )}

        {/* TRIAGE SLOT ANALYSIS CONTENT */}
        <div className={dataSource === 'local' && mainTab === 'triage' ? '' : 'hidden'}>
          <TriageSlotAnalysis />
        </div>

        {/* FOLLOW UP ANALYSIS CONTENT */}
        <div className={dataSource === 'local' && mainTab === 'followup' ? '' : 'hidden'}>
          <FollowUpAnalysis />
        </div>

        {/* GSF REPORT CONTENT */}
        <div className={dataSource === 'local' && mainTab === 'gsf' ? '' : 'hidden'}>
          <GSFReport />
        </div>

      </main>

      <DataProcessingModal isOpen={showProcessingInfo} onClose={() => setShowProcessingInfo(false)} />

      <ResetConfirmationModal
        isOpen={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={() => {
          setProcessedData(null);
          setSelectedMonth('All');
          setAiReport(null);
          setConfig({ ...config, surgeryName: '', odsCode: '', population: 10000 });
          setFiles({ appointments: [], dna: [], unused: [], onlineRequests: [], telephony: [] });
          setRawStaffData([]);
          setRawSlotData([]);
          setRawCombinedData([]);
          setRawOnlineData([]);
          setForecastData(null);
          setShowResetConfirm(false);
        }}
      />

      <AIConsentModal
        isOpen={showAIConsent}
        onClose={() => setShowAIConsent(false)}
        onProceed={() => {
          setShowAIConsent(false);
          runAIAnalysis();
          trackLocalToolEvent({
            tool: LOCAL_TOOL_IDS.DEMAND_CAPACITY,
            action: 'ai_analysis_requested',
            eventName: 'ai_analysis_requested',
            surface: 'main',
          });
        }}
      />

      <ShareModal
        isOpen={shareUrl !== null || shareType === 'excel'}
        onClose={() => {
          setShareUrl(null);
          setShareType('firebase');
          setShareExpiresAt(null);
        }}
        shareUrl={shareUrl}
        shareType={shareType}
        expiresAt={shareExpiresAt}
      />

      <FeedbackModal
        isOpen={showFeedback}
        onClose={() => setShowFeedback(false)}
      />

      <TestimonialModal
        isOpen={showTestimonial}
        timesUsed={visitCount}
        onClose={() => dismissTestimonial('dismissed')}
        onSubmitted={() => dismissTestimonial('submitted')}
      />

      <AboutModal
        isOpen={showAbout}
        onClose={() => setShowAbout(false)}
        onOpenFeedback={() => setShowFeedback(true)}
        timesUsed={sharedUsageStats?.totalChecks || 0}
        caipAnalysisCount={caipAnalysisCount}
      />

      {/* Surgery Runner — tongue-in-cheek mini-game launched from the header GP icon */}
      {showGame && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 print:hidden"
          onClick={() => setShowGame(false)}
        >
          <div
            className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <GPManIcon size={26} />
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-tight">Surgery Runner</h3>
                </div>
              </div>
              <button
                onClick={() => setShowGame(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
            <GPRunnerGame />
            <p className="mt-3 text-center text-[11px] text-slate-400">
              Press <span className="font-semibold text-slate-500">SPACE</span> or tap to jump · clear a full day's work for a (measly) bonus
            </p>
          </div>
        </div>
      )}

      <ComparisonBuilder
        isOpen={showComparisonBuilder}
        onClose={() => setShowComparisonBuilder(false)}
        onComparisonCreated={(id) => {
          setShowComparisonBuilder(false);
          setComparisonId(id);
          setShowComparison(true);
          window.history.pushState(null, '', `/compare/${id}`);
        }}
      />

      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
