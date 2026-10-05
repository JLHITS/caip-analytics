import React, { useState, useMemo, useCallback, useEffect } from 'react';
import LZString from 'lz-string';
import {
  Upload, FileText, AlertCircle, CheckCircle, Clock,
  BarChart3, AlertTriangle, Info, PlayCircle,
  Loader2, X, ChevronUp, ChevronDown, Activity, Target, Save, Trash2,
  History, Inbox, ArrowUpRight, ArrowDownRight, Share2, Zap, CalendarCheck, Users, Filter
} from 'lucide-react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from '../utils/localToolAnalytics';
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
import * as XLSX from 'xlsx';
import Card from './ui/Card';
import ShareModal from './modals/ShareModal';
import Toast from './ui/Toast';
import { createFirebaseShare, loadFirebaseShare } from '../utils/shareUtils';
import { parseSystmConnectData, analyzeSystmConnectData } from '../utils/systmConnectParser';
import {
  ALL_URGENCIES, DAYS_ORDER, PROCESSING_BUCKETS, URGENCY_LEVELS, WEEKDAYS,
  analyzeTriageData, calculateCapacityNeeded, combineParsedFiles, parseRapidHealthWorkbook,
} from '../utils/rapidHealthParser';
import SystmConnectAnalysis from './SystmConnectAnalysis';
import AutomationTab from './triage/AutomationTab';
import AppointmentsTab from './triage/AppointmentsTab';
import AccessTab from './triage/AccessTab';
import {
  DayHourHeatmap, InfoNote, InsightList, SectionTitle, StatTile,
} from './triage/triageUi';
import {
  ORDINAL_BLUES, URGENCY_COLORS, baseChartOptions, formatCount, formatMinutes, formatPct, share, stackedChartOptions,
} from './triage/triageTheme';

// Sample data import
import sampleTriageData from '../assets/Rapid Health December Data Example  - 20260106.xlsx?url';

// Triage system logos
import rhLogo from '../assets/rh.png';
import tppLogo from '../assets/tpp.webp';
import accurxLogo from '../assets/accurx.webp';

// System options
const TRIAGE_SYSTEMS = [
  { id: 'rapidhealth', name: 'Rapid Health', logo: rhLogo, enabled: true },
  { id: 'systmconnect', name: 'SystmConnect', logo: tppLogo, enabled: true },
  { id: 'accurx', name: 'Accurx', logo: accurxLogo, enabled: false, comingSoon: true },
];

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

const FORMAT_LABELS = {
  'rapidhealth-2026': '2026 extract',
  'rapidhealth-legacy': 'Legacy extract',
  'rapidhealth-mixed': 'Mixed extract formats',
};

const monthKeyOf = (date) => date.toISOString().slice(0, 7);

// Helper to restore Date objects from serialized shared data
const restoreDatesInData = (data) => {
  if (!data) return data;

  // Create a shallow copy
  const restored = { ...data };

  // Restore dateRange dates
  if (restored.dateRange) {
    restored.dateRange = {
      min: restored.dateRange.min ? new Date(restored.dateRange.min) : null,
      max: restored.dateRange.max ? new Date(restored.dateRange.max) : null,
    };
  }

  return restored;
};

// Parse every uploaded workbook and merge them, dropping rows repeated across overlapping extracts
const parseRapidHealthFiles = (workbooks) => combineParsedFiles(workbooks.map(parseRapidHealthWorkbook));

export default function TriageSlotAnalysis() {
  const [files, setFiles] = useState([]);
  // Parsed Rapid Health upload ({ rows, capabilities, format, duplicatesRemoved }) - kept in memory only
  const [upload, setUpload] = useState(null);
  // Pre-computed analysis restored from a share link (no rows available)
  const [sharedData, setSharedData] = useState(null);
  const [filters, setFilters] = useState({ tenant: 'All', month: 'All' });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [requestTypeFilter, setRequestTypeFilter] = useState('All');
  const [shareUrl, setShareUrl] = useState(null);
  const [shareType, setShareType] = useState('firebase');
  const [shareExpiresAt, setShareExpiresAt] = useState(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Triage system selection (rapidhealth, systmconnect, accurx)
  const [selectedSystem, setSelectedSystem] = useState('rapidhealth');

  // SystmConnect specific state
  const [systmConnectData, setSystmConnectData] = useState(null);
  const [systmConnectDataQuality, setSystmConnectDataQuality] = useState(null);

  // Slot capacity inputs (user-configurable)
  const [slotCapacity, setSlotCapacity] = useState({
    Monday: { GREEN: 10, YELLOW: 8, AMBER: 6, RED: 4 },
    Tuesday: { GREEN: 10, YELLOW: 8, AMBER: 6, RED: 4 },
    Wednesday: { GREEN: 10, YELLOW: 8, AMBER: 6, RED: 4 },
    Thursday: { GREEN: 10, YELLOW: 8, AMBER: 6, RED: 4 },
    Friday: { GREEN: 10, YELLOW: 8, AMBER: 6, RED: 4 },
    Saturday: { GREEN: 0, YELLOW: 0, AMBER: 0, RED: 0 },
    Sunday: { GREEN: 0, YELLOW: 0, AMBER: 0, RED: 0 },
  });

  const [showSlotSettings, setShowSlotSettings] = useState(false);

  // Toggle for whether practice accepts requests on weekends
  const [acceptWeekendRequests, setAcceptWeekendRequests] = useState(false);

  // Load Firebase shared dashboard from /shared/:id URL
  useEffect(() => {
    const loadFirebaseSharedDashboard = async () => {
      const path = window.location.pathname;
      const match = path.match(/^\/shared\/([a-zA-Z0-9]+)$/);

      if (!match) return;

      try {
        setIsLoading(true);
        const shareId = match[1];
        const shareData = await loadFirebaseShare(shareId);

        if (shareData.type === 'triage-slots') {
          setSharedData(restoreDatesInData(shareData.data));
          setFiles(shareData.files || ['Shared Dashboard']);
          if (shareData.slotCapacity) setSlotCapacity(shareData.slotCapacity);
          setAcceptWeekendRequests(shareData.acceptWeekendRequests || false);
          setActiveTab('overview');
          window.history.replaceState({}, '', '/slots');

          setToast({ type: 'success', message: 'Shared dashboard loaded successfully!' });
        }
      } catch (error) {
        console.error('Failed to load shared dashboard:', error);
        setToast({ type: 'error', message: error.message });
        setTimeout(() => {
          window.location.href = '/';
        }, 3000);
      } finally {
        setIsLoading(false);
      }
    };

    loadFirebaseSharedDashboard();
  }, []);

  // Load shared dashboard from URL hash on mount
  useEffect(() => {
    const loadSharedDashboard = () => {
      try {
        const hash = window.location.hash;
        if (!hash || !hash.startsWith('#')) return;

        const compressed = hash.substring(1);
        if (!compressed) return;

        const decompressed = LZString.decompressFromEncodedURIComponent(compressed);
        if (!decompressed) {
          console.error('Failed to decompress shared data');
          return;
        }

        const shareData = JSON.parse(decompressed);

        if (shareData.data) {
          setSharedData(restoreDatesInData(shareData.data));
          setFiles(shareData.files || ['Shared Dashboard']);
          if (shareData.slotCapacity) setSlotCapacity(shareData.slotCapacity);
          setAcceptWeekendRequests(shareData.acceptWeekendRequests || false);
          setActiveTab('overview');
        }
      } catch (error) {
        console.error('Error loading shared dashboard:', error);
      }
    };

    loadSharedDashboard();
  }, []);

  // Handle file upload
  const handleFileUpload = useCallback(async (e) => {
    const uploadedFiles = Array.from(e.target.files);
    if (uploadedFiles.length === 0) return;

    setIsLoading(true);
    setError(null);

    try {
      if (selectedSystem === 'systmconnect') {
        // Parse SystmConnect data
        let allRows = [];
        let combinedDataQuality = { totalRows: 0, missingDates: 0, invalidDurations: 0, missingOutcomes: 0, missingType: 0, unparsedDates: 0 };

        for (const file of uploadedFiles) {
          const arrayBuffer = await file.arrayBuffer();
          let workbook;
          if (/\.csv$/i.test(file.name)) {
            // TPP SystmConnect CSV exports are Windows-1252 encoded and use UK
            // DD/MM/YYYY dates. Decode the bytes explicitly so special characters
            // (en-dashes, etc.) survive, and parse with raw:true so dates are kept
            // as their original strings rather than being mis-read as US MM/DD/YYYY
            // (which previously swapped day/month and scattered data across the year).
            const text = new TextDecoder('windows-1252').decode(arrayBuffer);
            workbook = XLSX.read(text, { type: 'string', raw: true });
          } else {
            workbook = XLSX.read(arrayBuffer, { raw: true, cellDates: false });
          }
          const { rows, dataQuality } = parseSystmConnectData(workbook);
          allRows = allRows.concat(rows);
          // Aggregate data quality
          combinedDataQuality.totalRows += dataQuality.totalRows;
          combinedDataQuality.missingDates += dataQuality.missingDates;
          combinedDataQuality.invalidDurations += dataQuality.invalidDurations;
          combinedDataQuality.missingOutcomes += dataQuality.missingOutcomes;
          combinedDataQuality.missingType += dataQuality.missingType;
        }

        if (allRows.length === 0) {
          throw new Error('No valid data found in uploaded files');
        }

        // Deduplicate rows. For the new reporting format we have a Patient ID
        // and a precise submitted timestamp - those plus outcome uniquely identify
        // a contact. For the legacy format we fall back to the previous key.
        const seen = new Set();
        const deduplicatedRows = allRows.filter(row => {
          const key = row.patientId
            ? `${row.submittedDt?.getTime() || ''}-${row.patientId}-${row.outcome || ''}-${row.category || ''}`
            : `${row.submittedDt?.getTime() || ''}-${row.odsCode}-${row.age}-${row.type}-${row.clinicalProblemType || row.adminActivityType || ''}-${row.outcome || ''}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        const duplicatesRemoved = allRows.length - deduplicatedRows.length;
        if (duplicatesRemoved > 0) {
          console.log(`SystmConnect: Removed ${duplicatesRemoved} duplicate rows`);
        }

        const analyzed = analyzeSystmConnectData(deduplicatedRows);
        setSystmConnectData({ rows: deduplicatedRows, analyzed, fileCount: uploadedFiles.length, duplicatesRemoved });
        setSystmConnectDataQuality(combinedDataQuality);
        setFiles(uploadedFiles.map(f => f.name));
        trackLocalToolEvent({
          tool: LOCAL_TOOL_IDS.TRIAGE,
          action: 'analysis_completed',
          eventName: 'systmconnect_data_uploaded',
          source: 'upload',
          system: 'systmconnect',
          params: {
            file_count: uploadedFiles.length,
            row_count: deduplicatedRows.length,
            duplicates_removed: duplicatesRemoved,
          },
        });
      } else {
        // Parse Rapid Health data (2026 and legacy extract layouts)
        const workbooks = [];
        for (const file of uploadedFiles) {
          const arrayBuffer = await file.arrayBuffer();
          workbooks.push(XLSX.read(arrayBuffer));
        }
        const parsed = parseRapidHealthFiles(workbooks);

        if (parsed.rows.length === 0) {
          throw new Error('No valid data found in uploaded files');
        }

        setUpload(parsed);
        setSharedData(null);
        setFilters({ tenant: 'All', month: 'All' });
        setFiles(uploadedFiles.map(f => f.name));
        setActiveTab('overview');
        trackLocalToolEvent({
          tool: LOCAL_TOOL_IDS.TRIAGE,
          action: 'analysis_completed',
          eventName: 'triage_data_uploaded',
          source: 'upload',
          system: 'rapid_health',
          params: {
            file_count: uploadedFiles.length,
            row_count: parsed.rows.length,
            duplicates_removed: parsed.duplicatesRemoved,
            extract_format: parsed.format,
          },
        });
      }
    } catch (err) {
      setError(err.message);
      setUpload(null);
      setSystmConnectData(null);
      setFiles([]);
    } finally {
      setIsLoading(false);
    }
  }, [selectedSystem]);

  // Load example data
  const loadExampleData = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch(sampleTriageData);
      const arrayBuffer = await response.arrayBuffer();
      const parsed = parseRapidHealthFiles([XLSX.read(arrayBuffer)]);
      setUpload(parsed);
      setSharedData(null);
      setFilters({ tenant: 'All', month: 'All' });
      setFiles(['Rapid Health December Data Example - 20260106.xlsx (Sample)']);
      setActiveTab('overview');
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.TRIAGE,
        action: 'analysis_completed',
        eventName: 'triage_example_loaded',
        source: 'sample',
        system: 'rapid_health',
      });
    } catch (err) {
      setError('Failed to load example data: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Reset data
  const handleReset = useCallback(() => {
    setUpload(null);
    setSharedData(null);
    setFilters({ tenant: 'All', month: 'All' });
    setSystmConnectData(null);
    setSystmConnectDataQuality(null);
    setFiles([]);
    setError(null);
    setActiveTab('overview');
  }, []);

  // Practice and month options for the filter bar (uploads only - shared dashboards have no rows)
  const filterOptions = useMemo(() => {
    if (!upload) return null;
    const tenants = [...new Set(upload.rows.map(r => r.tenant))].sort();
    const months = [...new Set(upload.rows.filter(r => r.requestDate).map(r => monthKeyOf(r.requestDate)))].sort();
    return {
      tenants,
      months: months.map(key => ({
        key,
        label: new Date(`${key}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      })),
    };
  }, [upload]);

  // The analysis everything renders from: recomputed from rows when filters change
  const data = useMemo(() => {
    if (!upload) return sharedData;
    const rows = upload.rows.filter(r =>
      (filters.tenant === 'All' || r.tenant === filters.tenant) &&
      (filters.month === 'All' || (r.requestDate && monthKeyOf(r.requestDate) === filters.month))
    );
    return analyzeTriageData(rows, upload);
  }, [upload, sharedData, filters]);

  // Generate Firebase share link
  const handleGenerateShareLink = useCallback(async () => {
    try {
      setShareLoading(true);

      if (!data || data.totalSubmissions === 0) {
        setToast({ type: 'error', message: 'No data to share. Please upload and process your files first.' });
        return;
      }

      // Prevent sharing of sample/example data to reduce abuse
      if (files.some(f => f.includes('(Sample)'))) {
        setToast({ type: 'error', message: 'Cannot share example data. Please upload your own data to create share links.' });
        return;
      }

      const shareData = {
        data,
        slotCapacity,
        acceptWeekendRequests,
        files,
      };

      const { shareUrl: generatedUrl, expiresAt } = await createFirebaseShare(shareData, 'triage-slots');

      await navigator.clipboard.writeText(generatedUrl);

      setShareType('firebase');
      setShareUrl(generatedUrl);
      setShareExpiresAt(expiresAt);
      setToast({ type: 'success', message: 'Link copied to clipboard!' });
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.TRIAGE,
        action: 'dashboard_shared',
        eventName: 'share_created',
        surface: 'main',
        params: { type: 'triage-slots', share_type: 'triage-slots' },
      });
    } catch (error) {
      console.error('Share link generation failed:', error);
      setToast({ type: 'error', message: error.message });
    } finally {
      setShareLoading(false);
    }
  }, [data, slotCapacity, acceptWeekendRequests, files]);

  // Update slot capacity
  const updateSlotCapacity = (day, urgency, value) => {
    setSlotCapacity(prev => ({
      ...prev,
      [day]: {
        ...prev[day],
        [urgency]: Math.max(0, parseInt(value) || 0),
      },
    }));
  };

  // Tab definitions
  const TABS = [
    { id: 'overview', label: 'Overview', icon: <BarChart3 size={16} /> },
    { id: 'slots', label: 'Slot Analysis', icon: <Target size={16} /> },
    { id: 'automation', label: 'Automation', icon: <Zap size={16} /> },
    { id: 'appointments', label: 'Appointments', icon: <CalendarCheck size={16} /> },
    { id: 'access', label: 'Access & Admin', icon: <Users size={16} /> },
    { id: 'timing', label: 'Timing', icon: <Clock size={16} /> },
    { id: 'pathways', label: 'Pathways', icon: <Activity size={16} /> },
    { id: 'urgency', label: 'Urgency', icon: <AlertTriangle size={16} /> },
    { id: 'nonauto-inbox', label: 'Non-automated Inbox', icon: <Inbox size={16} /> },
  ];

  // Format date range for display
  const dateRangeText = useMemo(() => {
    if (!data?.dateRange.min || !data?.dateRange.max) return '';
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    return `${data.dateRange.min.toLocaleDateString('en-GB', options)} - ${data.dateRange.max.toLocaleDateString('en-GB', options)}`;
  }, [data]);

  // Average slots needed per weekday, given when requests arrive and how soon each urgency must be seen
  const adjustedCapacityNeededByDay = useMemo(
    () => (data ? calculateCapacityNeeded(data, acceptWeekendRequests) : null),
    [data, acceptWeekendRequests]
  );

  // Slot gap analysis - uses adjustedCapacityNeededByDay (where slots are actually needed)
  // Only shows weekdays since practices are closed on weekends
  const slotGapAnalysis = useMemo(() => {
    if (!data || !adjustedCapacityNeededByDay) return null;

    const analysis = WEEKDAYS.map(day => {
      const needed = adjustedCapacityNeededByDay[day]; // Capacity needed on this day (adjusted for weekend logic)
      const currentCapacity = slotCapacity[day];        // Current slots configured

      return {
        day,
        needed: {
          GREEN: needed.avgGREEN,
          YELLOW: needed.avgYELLOW,
          AMBER: needed.avgAMBER,
          RED: needed.avgRED,
          total: needed.avgTotal,
        },
        capacity: {
          GREEN: currentCapacity.GREEN,
          YELLOW: currentCapacity.YELLOW,
          AMBER: currentCapacity.AMBER,
          RED: currentCapacity.RED,
          total: currentCapacity.GREEN + currentCapacity.YELLOW + currentCapacity.AMBER + currentCapacity.RED,
        },
        gap: {
          GREEN: needed.avgGREEN - currentCapacity.GREEN,
          YELLOW: needed.avgYELLOW - currentCapacity.YELLOW,
          AMBER: needed.avgAMBER - currentCapacity.AMBER,
          RED: needed.avgRED - currentCapacity.RED,
          total: needed.avgTotal - (currentCapacity.GREEN + currentCapacity.YELLOW + currentCapacity.AMBER + currentCapacity.RED),
        },
      };
    });

    return analysis;
  }, [data, slotCapacity, adjustedCapacityNeededByDay]);

  // Render upload form (show when no data is loaded for any system)
  if (!data && !systmConnectData) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-500">
        {/* Header */}
        <Card className="bg-gradient-to-r from-purple-50 via-violet-50 to-indigo-50 border-2 border-purple-200">
          <div className="text-center py-4">
            <Activity className="mx-auto text-purple-600 mb-3" size={48} />
            <h2 className="text-2xl font-bold text-slate-800">Triage Analysis</h2>
            <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
              Map triage demand into appointment slots and see where care navigation absorbs requests &mdash; built for Rapid Health and SystmConnect extracts.
            </p>
          </div>
        </Card>

        {/* Upload Form */}
        <div>
          <Card className="mb-6">
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-purple-50 rounded-2xl flex items-center justify-center text-purple-600 mx-auto mb-4">
                <Upload size={32} />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Upload your Triage Data</h3>
              <p className="text-slate-500 text-sm">
                Upload your triage system exports to analyse demand patterns and optimise outcomes.
              </p>
            </div>

            {/* System Selection Toggle */}
            <div className="mb-6">
              <p className="text-xs text-slate-500 text-center mb-3 font-medium uppercase tracking-wide">Select your triage system</p>
              <div className="flex justify-center gap-2">
                {TRIAGE_SYSTEMS.map((system) => (
                  <button
                    key={system.id}
                    onClick={() => system.enabled && setSelectedSystem(system.id)}
                    disabled={!system.enabled}
                    className={`relative flex flex-col items-center gap-2 px-4 py-3 rounded-xl border-2 transition-all min-w-[100px] ${
                      selectedSystem === system.id
                        ? 'border-purple-500 bg-purple-50 shadow-md'
                        : system.enabled
                        ? 'border-slate-200 bg-white hover:border-purple-300 hover:bg-purple-25'
                        : 'border-slate-100 bg-slate-50 cursor-not-allowed opacity-60'
                    }`}
                  >
                    <img
                      src={system.logo}
                      alt={system.name}
                      className={`h-10 w-10 object-cover rounded-lg ${!system.enabled ? 'grayscale' : ''}`}
                    />
                    <span className={`text-xs font-medium ${
                      selectedSystem === system.id ? 'text-purple-700' : 'text-slate-600'
                    }`}>
                      {system.name}
                    </span>
                    {system.comingSoon && (
                      <span className="absolute -top-2 -right-2 text-[9px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full font-bold uppercase">
                        Soon
                      </span>
                    )}
                    {selectedSystem === system.id && (
                      <div className="absolute -top-1 -right-1 w-5 h-5 bg-purple-500 rounded-full flex items-center justify-center">
                        <CheckCircle size={12} className="text-white" />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-2 border-dashed border-slate-200 rounded-xl p-8 text-center hover:border-purple-400 transition-colors">
              <input
                type="file"
                accept={selectedSystem === 'systmconnect' ? '.xlsx,.xls,.csv' : '.xlsx,.xls'}
                multiple
                onChange={handleFileUpload}
                className="hidden"
                id="triage-file-upload"
                disabled={isLoading}
              />
              <label
                htmlFor="triage-file-upload"
                className="cursor-pointer"
              >
                <FileText size={48} className="mx-auto text-slate-400 mb-4" />
                <p className="text-slate-600 font-medium mb-1">
                  Click to upload or drag and drop
                </p>
                <p className="text-slate-400 text-sm">
                  {selectedSystem === 'systmconnect'
                    ? 'XLSX, XLS or CSV files (single or multiple)'
                    : 'XLSX or XLS files (single or multiple)'}
                </p>
                <p className="text-xs text-purple-500 mt-2">
                  {selectedSystem === 'rapidhealth' && 'Rapid Health Smart Triage extract - 2026 and earlier formats. Upload several months together; overlapping rows are removed.'}
                  {selectedSystem === 'systmconnect' && 'TPP SystmOne SystmConnect extract format'}
                </p>
              </label>
            </div>

            {error && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertCircle size={18} className="text-red-500 flex-shrink-0 mt-0.5" />
                <p className="text-red-700 text-sm">{error}</p>
              </div>
            )}

            {isLoading && (
              <div className="mt-4 flex items-center justify-center gap-2 text-purple-600">
                <Loader2 size={20} className="animate-spin" />
                <span>Processing data...</span>
              </div>
            )}
          </Card>

          {/* Example Data Button (only for Rapid Health) */}
          {selectedSystem === 'rapidhealth' && (
            <div className="flex justify-center">
              <button
                onClick={loadExampleData}
                disabled={isLoading}
                className="flex items-center gap-2 px-4 py-2 text-purple-600 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition-all font-medium shadow-sm hover:shadow"
              >
                {isLoading ? <Loader2 size={16} className="animate-spin" /> : <PlayCircle size={16} />}
                See Example
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render SystmConnect analysis dashboard
  if (systmConnectData) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
        {/* Header */}
        <Card className="bg-gradient-to-r from-purple-50 via-violet-50 to-indigo-50 border-2 border-purple-200">
          <div className="text-center py-4">
            <Activity className="mx-auto text-purple-600 mb-3" size={48} />
            <h2 className="text-2xl font-bold text-slate-800">Triage Analysis &mdash; SystmConnect</h2>
            <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
              TPP SystmOne online consultation triage analysis
              {systmConnectData.fileCount > 1 && (
                <span className="ml-2">
                  ({systmConnectData.fileCount} files combined, {systmConnectData.rows?.length?.toLocaleString()} total rows
                  {systmConnectData.duplicatesRemoved > 0 && `, ${systmConnectData.duplicatesRemoved} duplicates removed`})
                </span>
              )}
            </p>
          </div>
        </Card>

        {/* File info and actions */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <FileText size={16} />
            <span>{files.join(', ')}</span>
          </div>
          <button
            onClick={handleReset}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
          >
            <X size={16} />
            Reset
          </button>
        </div>

        <SystmConnectAnalysis
          data={systmConnectData}
          dataQuality={systmConnectDataQuality}
          onReset={handleReset}
        />

        {toast && <Toast {...toast} onClose={() => setToast(null)} />}
      </div>
    );
  }

  // Render Rapid Health analysis dashboard
  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header */}
      <Card className="bg-gradient-to-r from-purple-50 via-violet-50 to-indigo-50 border-2 border-purple-200 mb-6">
        <div className="text-center py-4">
          <Activity className="mx-auto text-purple-600 mb-3" size={48} />
          <h2 className="text-2xl font-bold text-slate-800">Triage Analysis</h2>
          <p className="text-sm text-slate-600 mt-2 max-w-2xl mx-auto">
            {data.tenants.join(', ')} | {dateRangeText} | {data.totalSubmissions.toLocaleString()} total submissions
          </p>
          {data.format && (
            <p className="text-xs text-slate-500 mt-2">
              Rapid Health {FORMAT_LABELS[data.format] || 'extract'}
              {data.duplicatesRemoved > 0 && ` · ${data.duplicatesRemoved.toLocaleString()} duplicate rows removed across files`}
            </p>
          )}
        </div>
      </Card>

      {/* File info and actions */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <FileText size={16} />
          <span>{files.join(', ')}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleGenerateShareLink}
            disabled={shareLoading}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-purple-600 hover:bg-purple-50 rounded-lg transition-colors disabled:opacity-50"
          >
            {shareLoading ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
            {shareLoading ? 'Generating...' : 'Share'}
          </button>
          <button
            onClick={handleReset}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
          >
            <X size={16} />
            Reset
          </button>
        </div>
      </div>

      {/* Practice / month filters (uploaded data only) */}
      {filterOptions && (filterOptions.tenants.length > 1 || filterOptions.months.length > 1) && (
        <Card className="mb-4 !p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-700"><Filter size={16} /> Filter</span>
            {filterOptions.tenants.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Practice
                <select
                  value={filters.tenant}
                  onChange={(e) => setFilters(f => ({ ...f, tenant: e.target.value }))}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none"
                >
                  <option value="All">All practices</option>
                  {filterOptions.tenants.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
            )}
            {filterOptions.months.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Month
                <select
                  value={filters.month}
                  onChange={(e) => setFilters(f => ({ ...f, month: e.target.value }))}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none"
                >
                  <option value="All">All months</option>
                  {filterOptions.months.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </label>
            )}
            {(filters.tenant !== 'All' || filters.month !== 'All') && (
              <button
                onClick={() => setFilters({ tenant: 'All', month: 'All' })}
                className="text-sm text-purple-600 hover:text-purple-800"
              >
                Clear filters
              </button>
            )}
          </div>
        </Card>
      )}

      {data.totalSubmissions === 0 && (
        <Card className="mb-4 text-center text-slate-500">No requests match the selected filters.</Card>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
              activeTab === tab.id
                ? 'bg-purple-600 text-white shadow-md'
                : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <OverviewTab
          data={data}
          requestTypeFilter={requestTypeFilter}
          setRequestTypeFilter={setRequestTypeFilter}
        />
      )}

      {activeTab === 'slots' && (
        <SlotAnalysisTab
          data={data}
          slotCapacity={slotCapacity}
          setSlotCapacity={setSlotCapacity}
          updateSlotCapacity={updateSlotCapacity}
          slotGapAnalysis={slotGapAnalysis}
          showSlotSettings={showSlotSettings}
          setShowSlotSettings={setShowSlotSettings}
          acceptWeekendRequests={acceptWeekendRequests}
          setAcceptWeekendRequests={setAcceptWeekendRequests}
          adjustedCapacityNeededByDay={adjustedCapacityNeededByDay}
        />
      )}

      {activeTab === 'timing' && (
        <TimingTab data={data} />
      )}

      {activeTab === 'pathways' && (
        <PathwaysTab data={data} />
      )}

      {activeTab === 'urgency' && (
        <UrgencyTab data={data} />
      )}

      {activeTab === 'automation' && (
        <AutomationTab data={data} />
      )}

      {activeTab === 'appointments' && (
        <AppointmentsTab data={data} />
      )}

      {activeTab === 'access' && (
        <AccessTab data={data} />
      )}

      {activeTab === 'nonauto-inbox' && (
        <NonAutomatedInboxTab data={data} />
      )}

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

// === OVERVIEW TAB ===
const REQUEST_TYPE_COLORS = ['#8b5cf6', '#0ea5e9', '#f59e0b', '#14b8a6', '#ec4899', '#64748b'];

function OverviewTab({ data, requestTypeFilter, setRequestTypeFilter }) {
  // Get filtered data based on request type
  const typeData = requestTypeFilter === 'All' ? null : data.byRequestType[requestTypeFilter];
  const filteredByDay = typeData ? typeData.byDay : data.byDayOfWeek;
  const filteredByHour = typeData ? typeData.byHour : data.byHour;
  const filteredSlotTypes = typeData ? typeData.slotTypes : data.slotTypeCounts;
  const filteredTotal = typeData ? typeData.total : data.totalSubmissions;
  const occurrences = data.weekdayOccurrences;
  const funnel = data.automationFunnel;
  const red = data.leadTimeByUrgency?.RED;
  const workingDays = data.monthSummaries?.reduce((sum, m) => sum + m.workingDays, 0);
  const slotTotal = Object.entries(filteredSlotTypes).filter(([k]) => k !== '-').reduce((sum, [, v]) => sum + v, 0);
  const urgencies = ALL_URGENCIES.filter(u => data.urgencyCounts[u] !== undefined);

  return (
    <div className="space-y-6">
      {/* Headline numbers */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatTile
          label="Total requests"
          value={formatCount(data.totalSubmissions)}
          sub={workingDays ? `${formatCount(data.totalSubmissions / workingDays)} per working day` : `${data.numWeeks} weeks of data`}
          accent="purple"
        />
        <StatTile
          label="Clinical requests"
          value={formatCount(data.clinicalSubmissions ?? data.medicalSubmissions)}
          sub={data.clinicalSubmissions !== undefined ? 'Medical + Under 16' : 'Medical'}
        />
        <StatTile
          label="Medical auto-booked"
          value={funnel ? formatPct(funnel.automationRate) : formatCount(data.medicalSubmissions)}
          sub={funnel && data.capabilities?.inboxReason ? `Could be ${formatPct(funnel.potentialRate)}` : funnel ? 'of medical requests' : 'Medical requests'}
          accent="blue"
        />
        <StatTile
          label="Median time to process"
          value={formatMinutes(data.medianResolutionMins)}
          sub={`Medical · mean ${formatMinutes(data.avgResolutionMins)}`}
        />
        {red?.total > 0 && (
          <StatTile
            label="RED seen same day"
            value={formatPct(red.pctSameDay)}
            sub={`${formatCount(red.total)} booked RED requests`}
            accent={red.pctSameDay >= 90 ? 'green' : red.pctSameDay >= 75 ? 'slate' : 'amber'}
          />
        )}
        {data.capabilities?.channel && data.access && (
          <StatTile label="Submitted online by patients" value={formatPct(data.access.selfServiceRate)} sub={`${formatCount(data.access.staffEntered)} entered by staff`} />
        )}
      </div>

      {data.insights?.length > 0 && (
        <Card>
          <SectionTitle title="Key findings" description="Generated from this extract. Each finding points to the tab with the detail." />
          <InsightList insights={data.insights} />
        </Card>
      )}

      {data.requestTypeMix && (
        <Card>
          <SectionTitle title="Request types" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {data.requestTypeMix.map((t, i) => (
              <div key={t.type} className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: REQUEST_TYPE_COLORS[i % REQUEST_TYPE_COLORS.length] }} aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-700">{t.type === 'U16' ? 'Under 16' : t.type}</p>
                </div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{formatCount(t.count)}</p>
                <p className="text-xs text-slate-500">{formatPct(t.pct, 1)} of requests</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Urgency Distribution */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Urgency Distribution (Medical Requests)</h3>
        <div className={`grid grid-cols-2 ${urgencies.length > 4 ? 'md:grid-cols-5' : 'md:grid-cols-4'} gap-4`}>
          {urgencies.map(urgency => {
            const count = data.urgencyCounts[urgency];
            const pct = data.totalUrgency > 0 ? (count / data.totalUrgency * 100).toFixed(1) : 0;
            const colors = URGENCY_COLORS[urgency];
            return (
              <div key={urgency} className={`p-4 rounded-lg ${colors.bg} border-l-4 ${colors.border}`}>
                <p className={`text-2xl font-bold ${colors.text}`}>{count.toLocaleString()}</p>
                <p className={`text-sm ${colors.text}`}>{urgency === 'BLACK' ? 'BLACK (emergency)' : urgency} ({pct}%)</p>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Request Type Filter */}
      <Card>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Demand patterns</h3>
            <p className="text-sm text-slate-500">Filter the charts below by request type</p>
          </div>
          <select
            value={requestTypeFilter}
            onChange={(e) => setRequestTypeFilter(e.target.value)}
            className="px-4 py-2 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none"
          >
            <option value="All">All Request Types</option>
            {data.requestTypes.map(type => (
              <option key={type} value={type}>{type === 'U16' ? 'Under 16' : type}</option>
            ))}
          </select>
        </div>
      </Card>

      {/* Submissions by Day */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">
          {occurrences ? 'Average Submissions per Day' : 'Submissions by Day of Week'} {requestTypeFilter !== 'All' && `(${requestTypeFilter})`}
        </h3>
        <p className="text-sm text-slate-500 mb-4">
          {occurrences ? 'Total for each weekday divided by how many of that weekday the extract covers (closed weekdays excluded). ' : ''}
          {formatCount(filteredTotal)} submissions in total.
        </p>
        <div className="h-64">
          <Bar
            data={{
              labels: DAYS_ORDER,
              datasets: [{
                label: occurrences ? 'Average per day' : 'Submissions',
                data: DAYS_ORDER.map(d => (occurrences ? Math.round(((filteredByDay[d] || 0) / occurrences[d]) * 10) / 10 : filteredByDay[d] || 0)),
                backgroundColor: '#8b5cf6',
                borderRadius: 4,
              }],
            }}
            options={baseChartOptions}
          />
        </div>
      </Card>

      {/* Submissions by Hour */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">
          Submissions by Hour of Day {requestTypeFilter !== 'All' && `(${requestTypeFilter})`}
        </h3>
        <div className="h-64">
          <Bar
            data={{
              labels: Array.from({ length: 24 }, (_, i) => `${i}:00`),
              datasets: [{
                label: 'Submissions',
                data: Array.from({ length: 24 }, (_, i) => filteredByHour[i] || 0),
                backgroundColor: '#6366f1',
                borderRadius: 4,
              }],
            }}
            options={baseChartOptions}
          />
        </div>
      </Card>

      {/* Slot Type Distribution */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">
          Slot Types Booked {requestTypeFilter !== 'All' && `(${requestTypeFilter})`}
        </h3>
        <p className="text-sm text-slate-500 mb-4">Numbered variants (e.g. &quot;5. RH ACP F2F RED&quot;) are combined with the matching un-numbered slot type.</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Object.entries(filteredSlotTypes)
            .filter(([slotType]) => slotType !== '-')
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([slotType, count]) => (
              <div key={slotType} className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-2xl font-bold text-slate-900">{count.toLocaleString()}</p>
                <p className="text-sm text-slate-600">{slotType}</p>
                <p className="text-xs text-slate-400">{formatPct(share(count, slotTotal), 1)} of bookings</p>
              </div>
            ))}
        </div>
        {slotTotal === 0 && <p className="text-sm text-slate-400 italic">No slot types recorded.</p>}
      </Card>
    </div>
  );
}

// Local storage key for saved configurations
const CONFIG_STORAGE_KEY = 'triage-slot-configs';

// === SLOT ANALYSIS TAB ===
function SlotAnalysisTab({ data, slotCapacity, setSlotCapacity, updateSlotCapacity, slotGapAnalysis, showSlotSettings, setShowSlotSettings, acceptWeekendRequests, setAcceptWeekendRequests, adjustedCapacityNeededByDay }) {
  const [showSavedConfigs, setShowSavedConfigs] = useState(false);
  // Saved configurations live in localStorage; read once when the tab mounts
  const [savedConfigs, setSavedConfigs] = useState(() => {
    try {
      const stored = localStorage.getItem(CONFIG_STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (e) {
      console.error('Failed to load saved configurations:', e);
      return [];
    }
  });
  const [newConfigName, setNewConfigName] = useState('');
  const [showSaveDialog, setShowSaveDialog] = useState(false);

  // Save configuration to localStorage
  const saveConfiguration = () => {
    const newConfig = {
      id: Date.now(),
      name: newConfigName.trim() || null,
      timestamp: new Date().toISOString(),
      slotCapacity: slotCapacity,
      acceptWeekendRequests: acceptWeekendRequests,
    };

    const updatedConfigs = [newConfig, ...savedConfigs].slice(0, 20); // Keep max 20 configs
    setSavedConfigs(updatedConfigs);
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(updatedConfigs));
    setNewConfigName('');
    setShowSaveDialog(false);
  };

  // Load a saved configuration
  const loadConfiguration = (config) => {
    setSlotCapacity(config.slotCapacity);
    setAcceptWeekendRequests(config.acceptWeekendRequests);
  };

  // Delete a saved configuration
  const deleteConfiguration = (configId) => {
    const updatedConfigs = savedConfigs.filter(c => c.id !== configId);
    setSavedConfigs(updatedConfigs);
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(updatedConfigs));
  };

  // Recommended slots: average need plus a 10% buffer, rounded up from the unrounded averages
  const recommendedFor = (day) => {
    const needed = adjustedCapacityNeededByDay?.[day];
    if (!needed) return { GREEN: 0, YELLOW: 0, AMBER: 0, RED: 0 };
    return Object.fromEntries(URGENCY_LEVELS.map(u => [u, Math.ceil((needed[`raw${u}`] ?? needed[`avg${u}`]) * 1.1)]));
  };

  const bookedPerDay = data.appointmentMix?.bookedPerDay;
  const bookedFor = (day) => Object.fromEntries(URGENCY_LEVELS.map(u => [u, Math.round(bookedPerDay?.[day]?.[u] || 0)]));

  const applyCapacity = (getter) => {
    setSlotCapacity(prev => {
      const next = { ...prev };
      WEEKDAYS.forEach(day => { next[day] = getter(day); });
      return next;
    });
  };

  // Format timestamp for display
  const formatTimestamp = (isoString) => {
    const date = new Date(isoString);
    return date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="flex gap-4">
      {/* Main Content */}
      <div className={`flex-1 space-y-6 transition-all duration-300 ${showSavedConfigs ? 'mr-0' : ''}`}>
        {/* Practice Configuration */}
        <Card>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Practice Configuration</h3>
              <p className="text-sm text-slate-500">Configure your practice settings and slot capacity</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowSavedConfigs(!showSavedConfigs)}
                className="flex items-center gap-1 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                title="Saved Configurations"
              >
                <History size={16} />
                <span className="hidden sm:inline">Saved</span>
                {savedConfigs.length > 0 && (
                  <span className="bg-purple-100 text-purple-600 text-xs px-1.5 py-0.5 rounded-full">
                    {savedConfigs.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => setShowSlotSettings(!showSlotSettings)}
                className="flex items-center gap-1 px-3 py-1.5 text-sm text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
              >
                {showSlotSettings ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                {showSlotSettings ? 'Hide Settings' : 'Show Settings'}
              </button>
            </div>
          </div>

          {showSlotSettings && (
            <div className="space-y-6">
              {/* Save Configuration Button */}
              <div className="flex items-center justify-between p-3 bg-purple-50 rounded-lg border border-purple-200">
                {showSaveDialog ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      placeholder="Configuration name (optional)"
                      value={newConfigName}
                      onChange={(e) => setNewConfigName(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-sm border border-purple-200 rounded focus:ring-2 focus:ring-purple-500 focus:outline-none"
                      onKeyDown={(e) => e.key === 'Enter' && saveConfiguration()}
                    />
                    <button
                      onClick={saveConfiguration}
                      className="px-3 py-1.5 text-sm bg-purple-600 text-white rounded hover:bg-purple-700 transition-colors"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => { setShowSaveDialog(false); setNewConfigName(''); }}
                      className="px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 rounded transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="text-sm text-purple-700">Save current configuration for later use</span>
                    <button
                      onClick={() => setShowSaveDialog(true)}
                      className="flex items-center gap-1 px-3 py-1.5 text-sm bg-purple-600 text-white rounded hover:bg-purple-700 transition-colors"
                    >
                      <Save size={14} />
                      Save Configuration
                    </button>
                  </>
                )}
              </div>

              {/* Weekend Requests Toggle */}
              <div className="p-4 bg-slate-50 rounded-lg">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptWeekendRequests}
                    onChange={(e) => setAcceptWeekendRequests(e.target.checked)}
                    className="mt-1 w-5 h-5 text-purple-600 border-slate-300 rounded focus:ring-purple-500"
                  />
                  <div>
                    <span className="font-medium text-slate-900">Accept requests on weekends</span>
                    <p className="text-sm text-slate-500 mt-1">
                      Enable this if your practice allows patients to submit online requests on Saturday and Sunday.
                      When disabled, weekend requests are excluded from calculations, meaning Monday Amber slots will show 0
                      (since Amber requests require submission the day before).
                    </p>
                  </div>
                </label>
              </div>

              {/* Slot Capacity Table */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
                  <h4 className="font-medium text-slate-700">Slot Capacity per Day</h4>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => applyCapacity(recommendedFor)}
                      className="px-3 py-1.5 text-xs font-medium text-purple-700 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100 transition-colors"
                    >
                      Fill with recommended
                    </button>
                    {bookedPerDay && (
                      <button
                        onClick={() => applyCapacity(bookedFor)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                        title="Average Rapid Health bookings per day by slot colour"
                      >
                        Fill from Rapid Health bookings
                      </button>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200">
                        <th className="text-left py-2 px-3 font-medium text-slate-600">Day</th>
                        <th className="text-center py-2 px-3 font-medium text-green-600">Green</th>
                        <th className="text-center py-2 px-3 font-medium text-yellow-600">Yellow</th>
                        <th className="text-center py-2 px-3 font-medium text-amber-600">Amber</th>
                        <th className="text-center py-2 px-3 font-medium text-red-600">Red</th>
                      </tr>
                    </thead>
                    <tbody>
                      {WEEKDAYS.map(day => (
                        <tr key={day} className="border-b border-slate-100">
                          <td className="py-2 px-3 font-medium text-slate-700">{day}</td>
                          {['GREEN', 'YELLOW', 'AMBER', 'RED'].map(urgency => (
                            <td key={urgency} className="py-2 px-3">
                              <input
                                type="number"
                                min="0"
                                value={slotCapacity[day][urgency]}
                                onChange={(e) => updateSlotCapacity(day, urgency, e.target.value)}
                                className="w-16 px-2 py-1 text-center border border-slate-200 rounded focus:ring-2 focus:ring-purple-500 focus:outline-none"
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </Card>

      {/* Capacity Needed vs Available Analysis */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-2">Slots Needed vs Available</h3>
        <p className="text-sm text-slate-500 mb-4">
          Capacity needed is calculated based on when appointments are required, not when requests are submitted.
          Amber urgency means the patient needs to be seen the next calendar day - if that day is closed (e.g., Saturday),
          same-day capacity is needed instead.
          {data.weekdayOccurrences && ' Averages divide each weekday\'s demand by the number of those weekdays in the extract, skipping closed days.'}
          {data.urgencyCounts?.BLACK > 0 && ` ${data.urgencyCounts.BLACK} BLACK (emergency) requests are excluded.`}
          {!acceptWeekendRequests && ' Weekend requests are excluded since your practice doesn\'t accept them.'}
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b-2 border-slate-200">
                <th className="text-left py-3 px-3 font-semibold text-slate-700">Day</th>
                <th colSpan="4" className="text-center py-3 px-3 font-semibold text-slate-700 bg-slate-50">Your Slots</th>
                <th colSpan="4" className="text-center py-3 px-3 font-semibold text-slate-700 bg-purple-50">Avg Slots Needed</th>
                <th colSpan="4" className="text-center py-3 px-3 font-semibold text-slate-700 bg-amber-50">Gap</th>
              </tr>
              <tr className="border-b border-slate-200">
                <th></th>
                <th className="text-center py-2 px-2 text-xs font-medium text-green-600 bg-slate-50">G</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-yellow-600 bg-slate-50">Y</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-amber-600 bg-slate-50">A</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-red-600 bg-slate-50">R</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-green-600 bg-purple-50">G</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-yellow-600 bg-purple-50">Y</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-amber-600 bg-purple-50">A</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-red-600 bg-purple-50">R</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-green-600 bg-amber-50">G</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-yellow-600 bg-amber-50">Y</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-amber-600 bg-amber-50">A</th>
                <th className="text-center py-2 px-2 text-xs font-medium text-red-600 bg-amber-50">R</th>
              </tr>
            </thead>
            <tbody>
              {slotGapAnalysis.map(row => (
                <tr key={row.day} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-3 px-3 font-medium text-slate-700">{row.day}</td>
                  {/* Current slots */}
                  <td className="text-center py-3 px-2 bg-slate-50">{row.capacity.GREEN}</td>
                  <td className="text-center py-3 px-2 bg-slate-50">{row.capacity.YELLOW}</td>
                  <td className="text-center py-3 px-2 bg-slate-50">{row.capacity.AMBER}</td>
                  <td className="text-center py-3 px-2 bg-slate-50">{row.capacity.RED}</td>
                  {/* Capacity Needed */}
                  <td className="text-center py-3 px-2 bg-purple-50">{row.needed.GREEN}</td>
                  <td className="text-center py-3 px-2 bg-purple-50">{row.needed.YELLOW}</td>
                  <td className="text-center py-3 px-2 bg-purple-50">{row.needed.AMBER}</td>
                  <td className="text-center py-3 px-2 bg-purple-50">{row.needed.RED}</td>
                  {/* Gap */}
                  <td className={`text-center py-3 px-2 font-medium ${row.gap.GREEN > 0 ? 'text-red-600 bg-red-50' : row.gap.GREEN < 0 ? 'text-green-600 bg-green-50' : 'bg-amber-50'}`}>
                    {row.gap.GREEN > 0 ? `+${row.gap.GREEN}` : row.gap.GREEN}
                  </td>
                  <td className={`text-center py-3 px-2 font-medium ${row.gap.YELLOW > 0 ? 'text-red-600 bg-red-50' : row.gap.YELLOW < 0 ? 'text-green-600 bg-green-50' : 'bg-amber-50'}`}>
                    {row.gap.YELLOW > 0 ? `+${row.gap.YELLOW}` : row.gap.YELLOW}
                  </td>
                  <td className={`text-center py-3 px-2 font-medium ${row.gap.AMBER > 0 ? 'text-red-600 bg-red-50' : row.gap.AMBER < 0 ? 'text-green-600 bg-green-50' : 'bg-amber-50'}`}>
                    {row.gap.AMBER > 0 ? `+${row.gap.AMBER}` : row.gap.AMBER}
                  </td>
                  <td className={`text-center py-3 px-2 font-medium ${row.gap.RED > 0 ? 'text-red-600 bg-red-50' : row.gap.RED < 0 ? 'text-green-600 bg-green-50' : 'bg-amber-50'}`}>
                    {row.gap.RED > 0 ? `+${row.gap.RED}` : row.gap.RED}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <p className="text-sm text-blue-700 flex items-start gap-2">
            <Info size={16} className="flex-shrink-0 mt-0.5" />
            <span>
              <strong>Positive values (+)</strong> in the Gap column indicate you need more slots.
              <strong> Negative values (-)</strong> indicate you have surplus capacity.
              Friday Amber requests need same-day (Friday) capacity since Saturday is closed.
              {acceptWeekendRequests
                ? ' Weekend requests are included and redistributed to weekdays.'
                : ' Monday Amber shows 0 because no requests are submitted on Sunday.'}
            </span>
          </p>
        </div>
      </Card>

      {/* Recommended Slots */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Recommended Slot Configuration</h3>
        <p className="text-sm text-slate-500 mb-4">
          Based on when capacity is actually needed (accounting for urgency timing and practice closures), here are the recommended slots:
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">Day</th>
                <th className="text-center py-2 px-3 font-medium text-green-600">Green</th>
                <th className="text-center py-2 px-3 font-medium text-yellow-600">Yellow</th>
                <th className="text-center py-2 px-3 font-medium text-amber-600">Amber</th>
                <th className="text-center py-2 px-3 font-medium text-red-600">Red</th>
                <th className="text-center py-2 px-3 font-medium text-slate-600">Total</th>
              </tr>
            </thead>
            <tbody>
              {adjustedCapacityNeededByDay && WEEKDAYS.map(day => {
                const recommended = recommendedFor(day);
                const total = recommended.GREEN + recommended.YELLOW + recommended.AMBER + recommended.RED;

                return (
                  <tr key={day} className="border-b border-slate-100">
                    <td className="py-2 px-3 font-medium text-slate-700">{day}</td>
                    <td className="text-center py-2 px-3 text-green-600 font-medium">{recommended.GREEN}</td>
                    <td className="text-center py-2 px-3 text-yellow-600 font-medium">{recommended.YELLOW}</td>
                    <td className="text-center py-2 px-3 text-amber-600 font-medium">{recommended.AMBER}</td>
                    <td className="text-center py-2 px-3 text-red-600 font-medium">{recommended.RED}</td>
                    <td className="text-center py-2 px-3 font-bold text-slate-700">{total}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-slate-400 mt-3">
          * Recommendations include a 10% buffer above average need to account for variability.
          Red=same day, Amber=next calendar day (or same day if next day closed), Yellow=3rd open day, Green=5th open day.
          {!acceptWeekendRequests && ' Weekend requests excluded.'}
        </p>
      </Card>

      {bookedPerDay && (
        <Card>
          <SectionTitle
            title="What Rapid Health actually booked"
            description="Average appointments booked through Rapid Health on each day, by slot colour. A floor for your real capacity - appointments booked outside Rapid Health are not in the extract."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Day</th>
                  <th className="text-center py-2 px-3 font-medium text-green-600">Green</th>
                  <th className="text-center py-2 px-3 font-medium text-yellow-600">Yellow</th>
                  <th className="text-center py-2 px-3 font-medium text-amber-600">Amber</th>
                  <th className="text-center py-2 px-3 font-medium text-red-600">Red</th>
                  <th className="text-center py-2 px-3 font-medium text-slate-500">No colour</th>
                  <th className="text-center py-2 px-3 font-medium text-slate-600">Total</th>
                  <th className="text-center py-2 px-3 font-medium text-slate-600">Modelled need</th>
                </tr>
              </thead>
              <tbody>
                {DAYS_ORDER.filter(day => WEEKDAYS.includes(day) || bookedPerDay[day].total > 0).map(day => (
                  <tr key={day} className="border-b border-slate-100">
                    <td className="py-2 px-3 font-medium text-slate-700">{day}</td>
                    {['GREEN', 'YELLOW', 'AMBER', 'RED', 'Other'].map(colour => (
                      <td key={colour} className="text-center py-2 px-3 tabular-nums text-slate-600">{bookedPerDay[day][colour] ? bookedPerDay[day][colour].toFixed(1) : '–'}</td>
                    ))}
                    <td className="text-center py-2 px-3 tabular-nums font-semibold text-slate-800">{bookedPerDay[day].total.toFixed(1)}</td>
                    <td className="text-center py-2 px-3 tabular-nums text-purple-700">
                      {adjustedCapacityNeededByDay?.[day] ? adjustedCapacityNeededByDay[day].avgTotal : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <InfoNote>
            Bookings include every request type (Medical, Under 16, Patient Direct Booking and Admin), while modelled need covers medical
            requests only. Use &quot;Fill from Rapid Health bookings&quot; in Practice Configuration to start from what you currently offer.
          </InfoNote>
        </Card>
      )}

      {data.capabilities?.inboxReason && data.noAppointmentsByDayUrgency && data.automationFunnel?.outcomes.noAppointments > 0 && (
        <Card>
          <SectionTitle
            title="Requests that found no free slot"
            description="Average per day of medical requests that were set to auto-book but found no matching appointment, by the weekday they were submitted."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Submitted</th>
                  <th className="text-center py-2 px-3 font-medium text-yellow-600">Yellow</th>
                  <th className="text-center py-2 px-3 font-medium text-amber-600">Amber</th>
                  <th className="text-center py-2 px-3 font-medium text-red-600">Red</th>
                  <th className="text-center py-2 px-3 font-medium text-slate-600">Total per day</th>
                  <th className="text-center py-2 px-3 font-medium text-slate-600">Share of auto-bookable</th>
                </tr>
              </thead>
              <tbody>
                {DAYS_ORDER.filter(day => WEEKDAYS.includes(day) || data.noAppointmentsByDayUrgency[day].total > 0).map(day => {
                  const row = data.noAppointmentsByDayUrgency[day];
                  const weekday = data.automationByWeekday?.[day];
                  const eligible = weekday ? weekday.automated + weekday.noAppointments + weekday.noValidEmail : 0;
                  return (
                    <tr key={day} className="border-b border-slate-100">
                      <td className="py-2 px-3 font-medium text-slate-700">{day}</td>
                      {['avgYELLOW', 'avgAMBER', 'avgRED'].map(key => (
                        <td key={key} className="text-center py-2 px-3 tabular-nums">{row[key] ? row[key].toFixed(1) : '–'}</td>
                      ))}
                      <td className="text-center py-2 px-3 tabular-nums font-semibold text-slate-800">{row.avgTotal.toFixed(1)}</td>
                      <td className="text-center py-2 px-3 tabular-nums text-slate-600">{eligible ? formatPct(share(row.total, eligible)) : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <InfoNote tone="warning">
            These patients still reached a clinician, but had to wait for manual review instead of booking themselves.
            Adding roughly this many bookable slots of the matching colour within each urgency&apos;s target, or releasing held slots
            earlier in the day, would let them self-book.
          </InfoNote>
        </Card>
      )}
      </div>

      {/* Saved Configurations Sidebar */}
      {showSavedConfigs && (
        <div className="w-80 flex-shrink-0">
          <Card className="sticky top-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <History size={18} />
                Saved Configurations
              </h3>
              <button
                onClick={() => setShowSavedConfigs(false)}
                className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {savedConfigs.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                <History size={32} className="mx-auto mb-2 opacity-50" />
                <p className="text-sm">No saved configurations</p>
                <p className="text-xs text-slate-400 mt-1">Save your current settings to access them later</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[calc(100vh-200px)] overflow-y-auto">
                {savedConfigs.map((config) => (
                  <div
                    key={config.id}
                    className="p-3 bg-slate-50 rounded-lg border border-slate-200 hover:border-purple-300 transition-colors"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1 min-w-0">
                        {config.name ? (
                          <p className="font-medium text-slate-900 truncate">{config.name}</p>
                        ) : (
                          <p className="font-medium text-slate-500 italic">Unnamed</p>
                        )}
                        <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                          <Clock size={10} />
                          {formatTimestamp(config.timestamp)}
                        </p>
                      </div>
                      <button
                        onClick={() => deleteConfiguration(config.id)}
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                        title="Delete configuration"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="text-xs text-slate-500 mb-2">
                      <span className={config.acceptWeekendRequests ? 'text-green-600' : 'text-slate-400'}>
                        {config.acceptWeekendRequests ? '✓ Weekend requests' : '✗ No weekend requests'}
                      </span>
                    </div>
                    <button
                      onClick={() => loadConfiguration(config)}
                      className="w-full py-1.5 text-sm bg-purple-600 text-white rounded hover:bg-purple-700 transition-colors"
                    >
                      Load Configuration
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

// === TIMING TAB ===
function TimingTab({ data }) {
  const [heatmapMode, setHeatmapMode] = useState(data.avgHeatmap ? 'average' : 'total');
  const grid = heatmapMode === 'average' && data.avgHeatmap ? data.avgHeatmap : data.heatmapData;
  const processingTypes = data.processingByRequestType
    ? Object.entries(data.processingByRequestType).filter(([, p]) => p.count > 0)
    : [];
  const processingUrgencies = data.processingByUrgency
    ? ALL_URGENCIES.filter(u => data.processingByUrgency[u]?.count >= 5)
    : [];

  return (
    <div className="space-y-6">
      {/* Heatmap */}
      <Card>
        <SectionTitle
          title="Submissions Heatmap (Day × Hour)"
          description={heatmapMode === 'average'
            ? 'Average requests per day in each hour, so weekdays with more occurrences in the extract are not over-weighted.'
            : 'Total requests in each hour across the whole extract.'}
        >
          {data.avgHeatmap && (
            <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-sm" role="group" aria-label="Heatmap values">
              {[['average', 'Average per day'], ['total', 'Total']].map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => setHeatmapMode(mode)}
                  aria-pressed={heatmapMode === mode}
                  className={`px-3 py-1.5 ${heatmapMode === mode ? 'bg-purple-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </SectionTitle>
        <DayHourHeatmap grid={grid} decimals={heatmapMode === 'average' ? 1 : 0} unit={heatmapMode === 'average' ? 'requests per day' : 'requests'} />
      </Card>

      {/* Rolling 7-day Average */}
      {data.rolling7Day.length > 0 && (
        <Card>
          <h3 className="text-lg font-semibold text-slate-900 mb-1">Rolling 7-Day Average</h3>
          <p className="text-sm text-slate-500 mb-4">Average requests per calendar day over the previous 7 days, including weekends.</p>
          <div className="h-64">
            <Line
              data={{
                labels: data.rolling7Day.map(d => {
                  const date = new Date(d.date);
                  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
                }),
                datasets: [{
                  label: '7-Day Avg',
                  data: data.rolling7Day.map(d => d.value),
                  borderColor: '#8b5cf6',
                  backgroundColor: 'rgba(139, 92, 246, 0.1)',
                  borderWidth: 2,
                  pointRadius: 0,
                  pointHoverRadius: 5,
                  fill: true,
                  tension: 0.4,
                }],
              }}
              options={{ ...baseChartOptions, interaction: { mode: 'index', intersect: false } }}
            />
          </div>
        </Card>
      )}

      {/* Resolution Time */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">Time to Process (Medical Requests)</h3>
        <p className="text-sm text-slate-500 mb-4">From the request arriving to it being processed. The median is the better guide - a few requests left open over a weekend pull the mean up.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <StatTile label="Median time to process" value={formatMinutes(data.medianResolutionMins)} accent="purple" />
          <StatTile label="Mean time to process" value={formatMinutes(data.avgResolutionMins)} />
        </div>

        {processingTypes.length > 0 && (
          <>
            <h4 className="text-sm font-semibold text-slate-700 mt-6 mb-2">How quickly requests are processed</h4>
            <div className="h-56">
              <Bar
                data={{
                  labels: processingTypes.map(([type]) => (type === 'U16' ? 'Under 16' : type)),
                  datasets: PROCESSING_BUCKETS.map((bucket, i) => ({
                    label: bucket,
                    data: processingTypes.map(([, p]) => share(p.buckets[bucket], p.count)),
                    counts: processingTypes.map(([, p]) => p.buckets[bucket]),
                    backgroundColor: ORDINAL_BLUES[[0, 2, 3, 5, 6][i]],
                    borderColor: '#ffffff',
                    borderWidth: 1,
                  })),
                }}
                options={stackedChartOptions({
                  indexAxis: 'y',
                  scales: {
                    x: { stacked: true, max: 100, grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%` } },
                    y: { stacked: true, grid: { display: false } },
                  },
                  plugins: {
                    legend: { position: 'top', labels: { boxWidth: 12, boxHeight: 12 } },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCount(ctx.dataset.counts[ctx.dataIndex])} (${ctx.parsed.x.toFixed(1)}%)` } },
                  },
                })}
              />
            </div>
          </>
        )}

        {processingUrgencies.length > 0 && (
          <div className="overflow-x-auto mt-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Medical urgency</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">With a processed time</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Median</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">90th percentile</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Within 1 hour</th>
                </tr>
              </thead>
              <tbody>
                {[...processingUrgencies].reverse().map(u => {
                  const p = data.processingByUrgency[u];
                  const withinHour = p.buckets[PROCESSING_BUCKETS[0]] + p.buckets[PROCESSING_BUCKETS[1]];
                  return (
                    <tr key={u} className="border-b border-slate-100">
                      <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded text-xs font-bold ${URGENCY_COLORS[u].bg} ${URGENCY_COLORS[u].text}`}>{u}</span></td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.count)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatMinutes(p.median)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatMinutes(p.p90)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatPct(share(withinHour, p.count))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.clinicianReviewProcessing?.count > 0 && (
          <InfoNote>
            Requests a clinician had to review were processed in a median of {formatMinutes(data.clinicianReviewProcessing.median)}
            {' '}(90% within {formatMinutes(data.clinicianReviewProcessing.p90)}).
          </InfoNote>
        )}
      </Card>
    </div>
  );
}

// === PATHWAYS TAB ===
function PathwaysTab({ data }) {
  const monthSummaries = data.monthSummaries || data.months.map(label => ({ key: label, label, workingDays: null, partial: false }));
  // Compare like with like: requests per working day, skipping months with too few days to be reliable
  const comparable = monthSummaries.filter(m => m.workingDays === null || m.workingDays >= 10);
  const firstMonth = comparable[0];
  const lastMonth = comparable[comparable.length - 1];
  const perDay = (month, symptom) => {
    const count = data.byMonthSymptom[month.label]?.[symptom] || 0;
    return month.workingDays ? count / month.workingDays : count;
  };
  const totalSymptoms = Object.values(data.symptomCounts).reduce((a, b) => a + b, 0);
  const top10Share = data.paretoData.length >= 10 ? data.paretoData[9].cumulative : null;

  return (
    <div className="space-y-6">
      {/* Pareto Analysis */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">Top Pathways by Volume</h3>
        <p className="text-sm text-slate-500 mb-4">
          {data.clinicalSubmissions !== undefined ? 'Clinical requests (Medical and Under 16 forms).' : 'Medical requests.'} Hover a bar for its running total.
        </p>

        <div className="h-[28rem]">
          <Bar
            data={{
              labels: data.paretoData.map(d => d.symptom),
              datasets: [{
                label: 'Requests',
                data: data.paretoData.map(d => d.count),
                backgroundColor: '#8b5cf6',
                borderRadius: 4,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              indexAxis: 'y',
              plugins: {
                legend: { display: false },
                tooltip: {
                  callbacks: {
                    label: (ctx) => {
                      const d = data.paretoData[ctx.dataIndex];
                      return `${formatCount(d.count)} requests (${d.percentage.toFixed(1)}%) · top ${ctx.dataIndex + 1} = ${d.cumulative.toFixed(0)}% of demand`;
                    },
                  },
                },
              },
              scales: {
                x: { beginAtZero: true, grid: { color: '#f1f5f9' } },
                y: { grid: { display: false } },
              },
            }}
          />
        </div>

        <div className="mt-4 p-3 bg-purple-50 border border-purple-200 rounded-lg">
          <p className="text-sm text-purple-700">
            {top10Share !== null
              ? <><strong>Top 10 pathways account for {top10Share.toFixed(0)}%</strong> of {data.clinicalSubmissions !== undefined ? 'clinical' : 'medical'} requests. </>
              : null}
            Focus pathway reviews and automation work on these high-volume pathways.
          </p>
        </div>
      </Card>

      {/* Month-by-month comparison */}
      {monthSummaries.length > 1 && (
        <Card>
          <h3 className="text-lg font-semibold text-slate-900 mb-1">Month by Month</h3>
          <p className="text-sm text-slate-500 mb-4">
            {monthSummaries[0].workingDays !== null
              ? 'Requests per working day, so part-months compare fairly. Change compares the first and last months with at least 10 working days.'
              : 'Requests per month.'}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                  {monthSummaries.map(m => (
                    <th key={m.key} className="text-center py-2 px-3 font-medium text-slate-600">
                      {m.label}
                      {m.partial && <span className="block text-xs font-normal text-slate-400">part month · {m.workingDays} days</span>}
                    </th>
                  ))}
                  <th className="text-center py-2 px-3 font-medium text-slate-600">Change</th>
                </tr>
              </thead>
              <tbody>
                {data.paretoData.slice(0, 10).map(({ symptom }) => {
                  const first = firstMonth ? perDay(firstMonth, symptom) : 0;
                  const last = lastMonth ? perDay(lastMonth, symptom) : 0;
                  const change = comparable.length >= 2 && first > 0 ? ((last - first) / first) * 100 : null;
                  return (
                    <tr key={symptom} className="border-b border-slate-100">
                      <td className="py-2 px-3 font-medium text-slate-700">{symptom}</td>
                      {monthSummaries.map(m => (
                        <td key={m.key} className={`text-center py-2 px-3 tabular-nums ${m.partial ? 'text-slate-400' : 'text-slate-600'}`}>
                          {m.workingDays !== null ? perDay(m, symptom).toFixed(1) : (data.byMonthSymptom[m.label]?.[symptom] || 0).toLocaleString()}
                        </td>
                      ))}
                      <td className={`text-center py-2 px-3 font-medium ${
                        change === null ? 'text-slate-400' : change > 0 ? 'text-red-600' : change < 0 ? 'text-green-600' : 'text-slate-600'
                      }`}>
                        {change === null ? '-' : `${change > 0 ? '+' : ''}${change.toFixed(0)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* All Pathways Table */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">All Pathways by Volume</h3>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">#</th>
                <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                {data.topGuidelineByPathway && <th className="text-left py-2 px-3 font-medium text-slate-600">Guideline</th>}
                <th className="text-right py-2 px-3 font-medium text-slate-600">Count</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">% of Total</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.symptomCounts)
                .sort((a, b) => b[1] - a[1])
                .map(([symptom, count], i) => (
                  <tr key={symptom} className="border-b border-slate-100">
                    <td className="py-2 px-3 text-slate-400">{i + 1}</td>
                    <td className="py-2 px-3 font-medium text-slate-700">{symptom}</td>
                    {data.topGuidelineByPathway && <td className="py-2 px-3 text-slate-500">{data.topGuidelineByPathway[symptom] || '–'}</td>}
                    <td className="text-right py-2 px-3 text-slate-600">{count.toLocaleString()}</td>
                    <td className="text-right py-2 px-3 text-slate-600">{(count / totalSymptoms * 100).toFixed(1)}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// === URGENCY TAB ===
const urgencyLabel = (u) => (u === 'BLACK' ? 'Black' : u.charAt(0) + u.slice(1).toLowerCase());

function UrgencyTab({ data }) {
  // Shared dashboards from before BLACK was tracked only carry the four slot urgencies
  const urgencies = ALL_URGENCIES.filter(u => data.urgencyCounts[u] !== undefined && (u !== 'BLACK' || data.urgencyCounts[u] > 0));
  const ae = data.aeOverride;
  const stackedByUrgency = (source, labels) => urgencies.map(u => ({
    label: urgencyLabel(u),
    data: labels.map(key => source[key]?.[u] || 0),
    backgroundColor: URGENCY_COLORS[u].chart,
    borderColor: '#ffffff',
    borderWidth: 1,
    stack: 'stack1',
  }));

  return (
    <div className="space-y-6">
      {/* Urgency Donut */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Overall Urgency Distribution</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-64">
            <Doughnut
              data={{
                labels: urgencies.map(urgencyLabel),
                datasets: [{
                  data: urgencies.map(u => data.urgencyCounts[u]),
                  backgroundColor: urgencies.map(u => URGENCY_COLORS[u].chart),
                  borderColor: '#ffffff',
                  borderWidth: 2,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'right' },
                },
              }}
            />
          </div>
          <div className="space-y-3">
            {urgencies.map(urgency => {
              const count = data.urgencyCounts[urgency];
              const pct = data.totalUrgency > 0 ? (count / data.totalUrgency * 100).toFixed(1) : 0;
              const colors = URGENCY_COLORS[urgency];
              return (
                <div key={urgency} className={`p-3 rounded-lg ${colors.bg} border-l-4 ${colors.border}`}>
                  <div className="flex justify-between items-center">
                    <span className={`font-medium ${colors.text}`}>{urgency === 'BLACK' ? 'BLACK - signposted to emergency care' : urgency}</span>
                    <span className={`font-bold ${colors.text}`}>{count.toLocaleString()} ({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Automation Rate by Urgency */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Automation Rate by Urgency (Medical Requests)</h3>
        <p className="text-sm text-slate-500 mb-4">
          Percentage of medical requests that were automatically booked by the triage system for each urgency level.
          The Automation tab explains why the rest went to the inbox.
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {URGENCY_LEVELS.map(urgency => {
            const autoData = data.automationByUrgency[urgency];
            if (!autoData) return null;
            const colors = URGENCY_COLORS[urgency];
            return (
              <div key={urgency} className={`p-4 rounded-lg ${colors.bg} border-l-4 ${colors.border}`}>
                <p className={`text-3xl font-bold ${colors.text}`}>{autoData.percentage.toFixed(1)}%</p>
                <p className={`text-sm ${colors.text}`}>{urgency} Automated</p>
                <p className={`text-xs ${colors.text} opacity-75 mt-1`}>
                  {autoData.automated.toLocaleString()} / {autoData.total.toLocaleString()}
                </p>
              </div>
            );
          })}
        </div>
      </Card>

      {/* A&E override */}
      {data.capabilities?.aeOverride && ae?.count > 0 && (
        <Card>
          <SectionTitle
            title="A&E override"
            description="Medical requests carrying Rapid Health's A&E override flag. Review these with your Rapid Health configuration to confirm how the flag is set for your practice."
          />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <StatTile label="Requests flagged" value={formatCount(ae.count)} sub={`${formatPct(ae.pctOfMedical)} of medical requests`} accent="red" />
            <StatTile label="Share of RED requests" value={formatPct(ae.pctOfRed)} sub={`${formatCount(ae.redTotal)} RED requests`} />
            <StatTile label="Auto-booked" value={formatCount(ae.automated)} sub={`${formatPct(share(ae.automated, ae.count))} of flagged requests`} />
            <StatTile
              label="Missed auto-booking"
              value={formatCount((ae.outcomes?.noAppointments || 0) + (ae.outcomes?.noValidEmail || 0))}
              sub="No slots free or no valid email"
              accent="amber"
            />
          </div>
          <h4 className="text-sm font-semibold text-slate-700 mb-2">Most common pathways</h4>
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2">
            {ae.topPathways.map(p => (
              <li key={p.label} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm">
                <p className="font-medium text-slate-700">{p.label}</p>
                <p className="text-slate-500 tabular-nums">{formatCount(p.count)} ({formatPct(share(p.count, ae.count))})</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Urgency by Day */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Urgency by Day of Week</h3>
        <div className="h-64">
          <Bar
            data={{ labels: DAYS_ORDER, datasets: stackedByUrgency(data.urgencyByDay, DAYS_ORDER) }}
            options={stackedChartOptions()}
          />
        </div>
      </Card>

      {/* Urgency by Hour */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Urgency by Hour of Day</h3>
        <div className="h-64">
          <Bar
            data={{
              labels: Array.from({ length: 24 }, (_, i) => `${i}:00`),
              datasets: stackedByUrgency(data.urgencyByHour, Array.from({ length: 24 }, (_, i) => i)),
            }}
            options={stackedChartOptions()}
          />
        </div>
      </Card>

      {/* Urgency by Symptom */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Urgency by Pathway (Top 15)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                {urgencies.map(u => (
                  <th key={u} className={`text-center py-2 px-3 font-medium ${URGENCY_COLORS[u].text}`}>{urgencyLabel(u)}</th>
                ))}
                <th className="text-right py-2 px-3 font-medium text-slate-600">Total</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.urgencyBySymptom)
                .sort((a, b) => b[1].total - a[1].total)
                .slice(0, 15)
                .map(([symptom, counts]) => (
                  <tr key={symptom} className="border-b border-slate-100">
                    <td className="py-2 px-3 font-medium text-slate-700">{symptom}</td>
                    {urgencies.map(u => (
                      <td key={u} className={`text-center py-2 px-3 tabular-nums ${URGENCY_COLORS[u].text}`}>{counts[u] || 0}</td>
                    ))}
                    <td className="text-right py-2 px-3 font-bold text-slate-700">{counts.total.toLocaleString()}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// === NON-AUTOMATED INBOX TAB ===
function NonAutomatedInboxTab({ data }) {
  const [expandedItems, setExpandedItems] = useState(new Set());
  const [selectedUrgency, setSelectedUrgency] = useState('ALL');
  const inboxData = data.nonAutomatedInboxData;

  const toggleItem = (key) => {
    setExpandedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return newSet;
    });
  };

  // Filter pathway+urgency list by selected urgency
  const filteredPathwayUrgency = selectedUrgency === 'ALL'
    ? inboxData.pathwayUrgencySlotTypeList
    : inboxData.pathwayUrgencySlotTypeList.filter(item => item.urgency === selectedUrgency);

  return (
    <div className="space-y-6">
      {/* Overview metrics */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Non-Automated Request Analysis</h3>
        <p className="text-sm text-slate-500 mb-4">
          Analyse how clinicians manually triage requests - which slot types they assign compared to the urgency Rapid Health recommended. Slot colours are read from slot type names (RED, AMBER, YELLOW, GREEN).
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-50 rounded-lg text-center">
            <p className="text-3xl font-bold text-slate-700">{inboxData.totalNonAutomated.toLocaleString()}</p>
            <p className="text-sm text-slate-500">Non-Automated Requests</p>
          </div>
          <div className="p-4 bg-purple-50 rounded-lg text-center">
            <p className="text-3xl font-bold text-purple-600">{inboxData.pathwayUrgencySlotTypeList.length}</p>
            <p className="text-sm text-slate-500">Pathway + Urgency Combinations</p>
          </div>
          <div className="p-4 bg-amber-50 rounded-lg text-center">
            <p className="text-3xl font-bold text-amber-600">{inboxData.pathwayUrgencySlotTypeList.filter(p => p.hasVariation).length}</p>
            <p className="text-sm text-slate-500">With Multiple Slot Types</p>
          </div>
          <div className="p-4 bg-red-50 rounded-lg text-center">
            <p className="text-3xl font-bold text-red-600">{inboxData.outlierCount.toLocaleString()}</p>
            <p className="text-sm text-slate-500">Urgency Mismatches</p>
          </div>
        </div>
      </Card>

      {/* Urgency → Slot Type breakdown */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-2">Clinician Slot Type Decisions by Urgency</h3>
        <p className="text-sm text-slate-500 mb-4">
          What slot types are clinicians assigning to non-automated requests for each urgency level?
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {['RED', 'AMBER', 'YELLOW', 'GREEN'].map(urg => {
            const urgData = inboxData.urgencyToSlotType[urg];
            const colors = URGENCY_COLORS[urg];
            return (
              <div key={urg} className={`p-4 rounded-lg border-l-4 ${colors.bg} ${colors.border}`}>
                <div className="flex items-center justify-between mb-3">
                  <h4 className={`font-bold ${colors.text}`}>{urg}</h4>
                  <span className="text-sm text-slate-500">{urgData.total} requests</span>
                </div>
                {urgData.slotTypeList.length === 0 ? (
                  <p className="text-sm text-slate-400 italic">No data</p>
                ) : (
                  <div className="space-y-2">
                    {urgData.slotTypeList.slice(0, 5).map((st, idx) => (
                      <div key={idx} className="flex items-center justify-between text-sm">
                        <span className="text-slate-700 truncate flex-1 mr-2" title={st.slotType}>{st.slotType}</span>
                        <span className={`font-medium ${colors.text}`}>{st.percentage.toFixed(1)}%</span>
                      </div>
                    ))}
                    {urgData.slotTypeList.length > 5 && (
                      <p className="text-xs text-slate-400">+{urgData.slotTypeList.length - 5} more...</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Pathway + Urgency → Slot Type breakdown */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Pathway + Urgency Combinations</h3>
            <p className="text-sm text-slate-500">
              See which slot types clinicians assign for each pathway and urgency combination.
              Sorted by variation score (combinations where clinicians assign different slot types).
            </p>
          </div>
          <select
            value={selectedUrgency}
            onChange={(e) => setSelectedUrgency(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none text-sm"
          >
            <option value="ALL">All Urgencies</option>
            <option value="RED">RED Only</option>
            <option value="AMBER">AMBER Only</option>
            <option value="YELLOW">YELLOW Only</option>
            <option value="GREEN">GREEN Only</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-[32rem]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white z-10">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600 w-8"></th>
                <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                <th className="text-center py-2 px-3 font-medium text-slate-600">Urgency</th>
                <th className="text-center py-2 px-3 font-medium text-slate-600">Requests</th>
                <th className="text-left py-2 px-3 font-medium text-slate-600">Top Slot Type</th>
                <th className="text-center py-2 px-3 font-medium text-slate-600">Variation</th>
              </tr>
            </thead>
            <tbody>
              {filteredPathwayUrgency.map((item) => {
                const key = `${item.pathway}|||${item.urgency}`;
                const isExpanded = expandedItems.has(key);
                const colors = URGENCY_COLORS[item.urgency] || { bg: 'bg-slate-100', text: 'text-slate-700' };
                return (
                  <React.Fragment key={key}>
                    <tr
                      className={`border-b border-slate-100 hover:bg-slate-50 cursor-pointer ${item.hasVariation ? 'bg-amber-50/50' : ''}`}
                      onClick={() => toggleItem(key)}
                    >
                      <td className="py-2 px-3 text-slate-400">
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-700">{item.label || item.pathway}</td>
                      <td className="text-center py-2 px-3">
                        <span className={`px-2 py-1 rounded text-xs font-bold ${colors.bg} ${colors.text}`}>
                          {item.urgency}
                        </span>
                      </td>
                      <td className="text-center py-2 px-3 text-slate-600">{item.total}</td>
                      <td className="py-2 px-3 text-slate-600">
                        <span className="truncate block max-w-[200px]" title={item.topSlotType}>{item.topSlotType}</span>
                        <span className="text-xs text-slate-400">({item.topSlotTypePct.toFixed(0)}%)</span>
                      </td>
                      <td className="text-center py-2 px-3">
                        {item.hasVariation ? (
                          <span className="text-amber-600 font-medium">{item.variationScore.toFixed(0)}%</span>
                        ) : (
                          <span className="text-green-600">-</span>
                        )}
                      </td>
                    </tr>
                    {isExpanded && item.slotTypeList.length > 0 && (
                      <tr className="bg-slate-50">
                        <td colSpan="6" className="py-3 px-3">
                          <div className="ml-6 border-l-2 border-slate-200 pl-4">
                            <p className="text-xs font-medium text-slate-500 mb-2">All Slot Types Assigned:</p>
                            <div className="space-y-1">
                              {item.slotTypeList.map((st, idx) => (
                                <div key={idx} className="flex items-center gap-3 text-sm">
                                  <div className="w-32 bg-slate-200 rounded-full h-2">
                                    <div
                                      className="bg-purple-500 h-2 rounded-full"
                                      style={{ width: `${st.percentage}%` }}
                                    ></div>
                                  </div>
                                  <span className="font-medium text-slate-700">{st.percentage.toFixed(1)}%</span>
                                  <span className="text-slate-600">{st.slotType}</span>
                                  <span className="text-slate-400">({st.count})</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredPathwayUrgency.length === 0 && (
          <div className="text-center py-8 text-slate-500">
            <Inbox size={48} className="mx-auto mb-2 text-slate-300" />
            <p>No pathway + urgency combinations found with sufficient data.</p>
          </div>
        )}

        <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <p className="text-sm text-blue-700 flex items-start gap-2">
            <Info size={16} className="flex-shrink-0 mt-0.5" />
            <span>
              High variation scores indicate inconsistent clinician decisions - the same pathway + urgency combination
              results in different slot type assignments. This may indicate training needs or pathway ambiguity.
            </span>
          </p>
        </div>
      </Card>

      {/* Urgency Mismatches / Outliers */}
      <Card>
        <h3 className="text-lg font-semibold text-slate-900 mb-2">Urgency Mismatches</h3>
        <p className="text-sm text-slate-500 mb-4">
          Cases where the slot type assigned by the clinician implies a different urgency than what the automation recommended.
          For example, an AMBER urgency request given a RED slot type.
        </p>

        {inboxData.outlierList.length === 0 ? (
          <div className="text-center py-8 text-slate-500">
            <CheckCircle size={48} className="mx-auto mb-2 text-green-500" />
            <p>No significant urgency mismatches detected.</p>
            <p className="text-sm">Clinicians are generally assigning slot types matching the automated urgency.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[24rem]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white z-10">
                  <tr className="border-b border-slate-200">
                    <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Recommended</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600"></th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Assigned</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Count</th>
                    <th className="text-left py-2 px-3 font-medium text-slate-600">Slot Types Used</th>
                  </tr>
                </thead>
                <tbody>
                  {inboxData.outlierList.slice(0, 30).map((item, idx) => {
                    const recColors = URGENCY_COLORS[item.recommendedUrgency] || {};
                    const assColors = URGENCY_COLORS[item.assignedUrgency] || {};
                    const isUpgrade = item.direction === 'upgraded';
                    return (
                      <tr key={idx} className={`border-b border-slate-100 ${isUpgrade ? 'bg-red-50/50' : 'bg-green-50/50'}`}>
                        <td className="py-2 px-3 font-medium text-slate-700">{item.label || item.pathway}</td>
                        <td className="text-center py-2 px-3">
                          <span className={`px-2 py-1 rounded text-xs font-bold ${recColors.bg} ${recColors.text}`}>
                            {item.recommendedUrgency}
                          </span>
                        </td>
                        <td className="text-center py-2 px-3">
                          {isUpgrade ? (
                            <ArrowUpRight size={16} className="text-red-500 mx-auto" title="Upgraded urgency" />
                          ) : (
                            <ArrowDownRight size={16} className="text-green-500 mx-auto" title="Downgraded urgency" />
                          )}
                        </td>
                        <td className="text-center py-2 px-3">
                          <span className={`px-2 py-1 rounded text-xs font-bold ${assColors.bg} ${assColors.text}`}>
                            {item.assignedUrgency}
                          </span>
                        </td>
                        <td className="text-center py-2 px-3 font-medium text-slate-700">{item.count}</td>
                        <td className="py-2 px-3 text-slate-600">
                          <span className="truncate block max-w-[250px]" title={item.slotTypeList.map(st => st.slotType).join(', ')}>
                            {item.slotTypeList.slice(0, 2).map(st => st.slotType).join(', ')}
                            {item.slotTypeList.length > 2 && ` +${item.slotTypeList.length - 2} more`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <ArrowUpRight size={16} className="text-red-500" />
                  <span className="font-medium text-red-700">Upgraded</span>
                </div>
                <p className="text-sm text-red-600">
                  {inboxData.outlierList.filter(o => o.direction === 'upgraded').reduce((sum, o) => sum + o.count, 0)} requests
                  given higher urgency slot types than recommended
                </p>
              </div>
              <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <ArrowDownRight size={16} className="text-green-500" />
                  <span className="font-medium text-green-700">Downgraded</span>
                </div>
                <p className="text-sm text-green-600">
                  {inboxData.outlierList.filter(o => o.direction === 'downgraded').reduce((sum, o) => sum + o.count, 0)} requests
                  given lower urgency slot types than recommended
                </p>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
