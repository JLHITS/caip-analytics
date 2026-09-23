import React, { useState, useMemo, useCallback, useRef } from 'react';
import {
  Upload, FileSpreadsheet, AlertCircle, AlertTriangle, Info, Shield,
  Users, UserCheck, UserX, Activity, BarChart3, Table2, Printer, Filter,
  Check, X, Minus, ChevronUp, ChevronDown, ChevronRight, Play, RefreshCw, Loader2,
  Download, HelpCircle, Copy, ListChecks, CheckCircle2, XCircle,
} from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import Card from './ui/Card';
import GSFGuideModal from './modals/GSFGuideModal';
import GSFCodesModal from './modals/GSFCodesModal';
import { trackEvent } from '../firebase/config';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from '../utils/localToolAnalytics';
import tppLogo from '../assets/tpp.webp';
import rptFileUrl from '../assets/gsf.rpt?url';
import {
  parseGSFReport,
  generateSampleReport,
  generateSummary,
  filterPatients,
  sortPatients,
  groupByStage,
  getStageClasses,
  formatNhsNumber,
  isDataAvailable,
  GSF_INDICATORS,
  INDICATOR_CATEGORIES,
  DIAGNOSIS_CATEGORIES,
  PLACE_OPTIONS,
} from '../utils/gsfParser';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Stage display config (red → blue, deteriorating → stable)
const STAGE_ROWS = [
  { key: 'red', label: 'Red', dot: 'bg-red-500', text: 'text-red-700' },
  { key: 'amber', label: 'Amber', dot: 'bg-amber-500', text: 'text-amber-700' },
  { key: 'green', label: 'Green', dot: 'bg-green-500', text: 'text-green-700' },
  { key: 'blue', label: 'Blue', dot: 'bg-blue-500', text: 'text-blue-700' },
  { key: 'none', label: 'No Stage', dot: 'bg-slate-400', text: 'text-slate-600' },
];

const STAGE_DOT = { red: 'bg-red-500', amber: 'bg-amber-500', green: 'bg-green-500', blue: 'bg-blue-500', none: 'bg-slate-400' };

export default function GSFReport() {
  const [report, setReport] = useState(null);
  const [isViewingExample, setIsViewingExample] = useState(false);
  const [error, setError] = useState(null);
  const [isParsing, setIsParsing] = useState(false);
  const [fileName, setFileName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showCodes, setShowCodes] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState('overview');
  const [stageFilter, setStageFilter] = useState('all');
  const [deceasedFilter, setDeceasedFilter] = useState('included');
  const [sortColumn, setSortColumn] = useState('gsfStage');
  const [sortDirection, setSortDirection] = useState('desc');
  const [exporting, setExporting] = useState(false);

  const printableRef = useRef(null);
  const fileInputRef = useRef(null);

  /* ----------------------------- Parsing ------------------------------ */

  const handleFile = useCallback(async (file) => {
    if (!file) return;
    const isValid = file.name.toLowerCase().endsWith('.csv') ||
      ['text/csv', 'application/csv', 'application/vnd.ms-excel'].includes(file.type);
    if (!isValid) {
      setError('Please upload a CSV file (.csv). Excel files should be saved as CSV first.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('File size exceeds the 50MB limit. Please reduce the file size.');
      return;
    }

    setIsParsing(true);
    setError(null);
    try {
      const parsed = await parseGSFReport(file);
      if (!parsed || parsed.patients.length === 0) {
        setError(parsed?.warnings?.length ? parsed.warnings.join(' ') : 'No valid patient records found in this file. Please check the format.');
        setIsParsing(false);
        return;
      }
      setReport(parsed);
      setIsViewingExample(false);
      setFileName(file.name);
      setActiveTab('overview');
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.GSF,
        action: 'analysis_completed',
        eventName: 'gsf_file_uploaded',
        source: 'upload',
        params: { file_count: 1 },
      });
    } catch (err) {
      setError(err.message || 'Failed to parse file.');
    } finally {
      setIsParsing(false);
    }
  }, []);

  const handleFileInput = useCallback((e) => {
    const file = e.target.files?.[0];
    handleFile(file);
    e.target.value = '';
  }, [handleFile]);

  const handleDrag = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  }, [handleFile]);

  const loadExample = useCallback(() => {
    const sample = generateSampleReport();
    setReport(sample);
    setIsViewingExample(true);
    setFileName('Example GSF register');
    setActiveTab('overview');
    setError(null);
    trackLocalToolEvent({
      tool: LOCAL_TOOL_IDS.GSF,
      action: 'analysis_completed',
      eventName: 'gsf_sample_loaded',
      source: 'sample',
    });
  }, []);

  const handleReset = useCallback(() => {
    setReport(null);
    setIsViewingExample(false);
    setError(null);
    setFileName('');
    setStageFilter('all');
  }, []);

  /* ---------------------------- Derived data -------------------------- */

  const summary = useMemo(() => (report ? generateSummary(report) : null), [report]);
  const filteredPatients = useMemo(() => {
    if (!report) return [];
    const filtered = filterPatients(report.patients, stageFilter, 'all', deceasedFilter);
    return sortPatients(filtered, sortColumn, sortDirection);
  }, [report, stageFilter, deceasedFilter, sortColumn, sortDirection]);

  const handleSort = (column) => {
    if (sortColumn === column) setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    else { setSortColumn(column); setSortDirection('desc'); }
  };

  const openCodes = useCallback((surface) => {
    setShowGuide(false);
    setShowCodes(true);
    trackEvent('gsf_codes_opened', { surface });
  }, []);

  /* ------------------------------ Export ------------------------------ */

  const exportToPDF = useCallback(async () => {
    setExporting(true);
    const previousTab = activeTab;
    try {
      // Ensure the printable report is rendered (it only mounts on the print tab)
      setActiveTab('print');
      await wait(500);
      if (document.fonts?.ready) await document.fonts.ready;

      const root = printableRef.current;
      if (!root) { setExporting(false); return; }

      const pdf = new jsPDF('portrait', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const usableWidth = pageWidth - margin * 2;
      const usableHeight = pageHeight - margin * 2;
      let y = margin;

      const addImageCanvas = (canvas) => {
        const fullHeightMm = (canvas.height * usableWidth) / canvas.width;
        if (fullHeightMm <= usableHeight) {
          if (y + fullHeightMm > pageHeight - margin) { pdf.addPage(); y = margin; }
          pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin, y, usableWidth, fullHeightMm);
          y += fullHeightMm + 4;
          return;
        }
        // Tall block: slice across pages
        const sliceHeightPx = Math.max(1, Math.floor((usableHeight * canvas.width) / usableWidth));
        let sourceY = 0;
        while (sourceY < canvas.height) {
          if (y !== margin) { pdf.addPage(); y = margin; }
          const currentSlicePx = Math.min(sliceHeightPx, canvas.height - sourceY);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = currentSlicePx;
          const ctx = sliceCanvas.getContext('2d');
          if (!ctx) break;
          ctx.drawImage(canvas, 0, sourceY, canvas.width, currentSlicePx, 0, 0, canvas.width, currentSlicePx);
          const sliceHeightMm = (currentSlicePx * usableWidth) / canvas.width;
          pdf.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', margin, y, usableWidth, sliceHeightMm);
          sourceY += currentSlicePx;
          y += sliceHeightMm;
        }
        y += 4;
      };

      pdf.setTextColor(15, 23, 42);
      pdf.setFontSize(16);
      pdf.text('GSF Register Summary', margin, y);
      y += 6;
      pdf.setFontSize(10);
      pdf.text(
        `${summary.totalPatients} patients | ${summary.currentPatients} current | ${summary.deceasedPatients} deceased | Generated ${new Date().toLocaleDateString('en-GB')}`,
        margin, y,
      );
      y += 6;

      const cards = Array.from(root.querySelectorAll('[data-card="true"]'));
      const blocks = cards.length ? cards : [root];
      for (const block of blocks) {
        const canvas = await html2canvas(block, { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff', windowWidth: 1200 });
        addImageCanvas(canvas);
      }

      pdf.save('GSF-Register-Summary.pdf');
      trackLocalToolEvent({
        tool: LOCAL_TOOL_IDS.GSF,
        action: 'report_exported',
        eventName: 'gsf_pdf_exported',
        surface: 'main',
        params: { export_format: 'pdf' },
      });
    } catch (err) {
      console.error('GSF PDF export error:', err);
      setError('Failed to export PDF. Please try again.');
    } finally {
      setActiveTab(previousTab === 'print' ? 'print' : previousTab);
      setExporting(false);
    }
  }, [activeTab, summary]);

  /* ============================ UPLOAD VIEW =========================== */

  if (!report) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        {/* Header */}
        <Card className="bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 border-2 border-amber-200">
          <div className="text-center py-4">
            <FileSpreadsheet className="mx-auto text-amber-600 mb-3" size={48} />
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <h2 className="text-2xl font-bold text-slate-800">GSF Report</h2>
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wide px-2 py-1 rounded-full font-bold bg-white text-slate-600 border border-slate-200">
                <img src={tppLogo} alt="TPP SystmOne" className="h-3.5 w-auto" />
                TPP SystmOne
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
              Analyse your Gold Standard Framework register for end of life patients instantly — stage breakdowns,
              completion rates and a print-ready summary for your GSF/MDT meeting.
            </p>
          </div>
        </Card>

        {/* Privacy notice */}
        <Card className="bg-emerald-50 border-emerald-200">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0 text-emerald-600">
              <Shield size={20} />
            </div>
            <div>
              <h3 className="font-bold text-emerald-800 mb-1">Privacy first</h3>
              <p className="text-sm text-emerald-700">
                All data is processed entirely in your browser. No patient information is uploaded, stored or
                transmitted to any server. Patient names appear only in the on-screen patient list to help you
                action your register; the printable summary uses NHS numbers only.
              </p>
            </div>
          </div>
        </Card>

        {/* How to use */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <HelpCircle size={20} className="text-amber-600" />
            How to use GSF Report
          </h3>
          <ol className="space-y-2.5 text-sm text-slate-600">
            {[
              'Export your GSF / palliative care register from TPP SystmOne as a CSV file',
              'Drag and drop or browse to select your CSV file below',
              'View the interactive dashboard with patient counts, stage breakdowns and completion rates',
              'Export the report for your GSF / MDT meetings',
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="w-5 h-5 bg-amber-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </Card>

        {/* Upload */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <Upload size={20} />
            Upload your GSF export
          </h3>

          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => !isParsing && fileInputRef.current?.click()}
            className={`relative border-2 border-dashed rounded-xl p-8 transition-all cursor-pointer ${
              dragActive ? 'border-amber-400 bg-amber-50' : 'border-amber-300 hover:bg-amber-50'
            } ${isParsing ? 'pointer-events-none opacity-70' : ''}`}
          >
            <input ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={handleFileInput} className="hidden" />
            {isParsing ? (
              <div className="text-center py-2">
                <Loader2 size={40} className="mx-auto text-amber-600 animate-spin mb-3" />
                <p className="font-medium text-slate-700">Processing your GSF report…</p>
                <p className="text-sm text-slate-500 mt-1">Analysing patient data locally in your browser</p>
              </div>
            ) : (
              <div className="text-center py-2">
                <div className="w-14 h-14 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-3 text-amber-600">
                  <Upload size={28} />
                </div>
                <p className="font-medium text-slate-700 mb-1">Drag and drop your GSF register CSV here</p>
                <p className="text-sm text-slate-500">or click to browse for a CSV file</p>
              </div>
            )}
          </div>

          {/* See example */}
          <div className="mt-4 flex flex-col sm:flex-row gap-3">
            <button
              onClick={loadExample}
              className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors"
            >
              <Play size={18} className="text-slate-600" />
              <span className="font-medium text-slate-700">See Example Report</span>
            </button>
          </div>

          {/* SystmOne data helpers */}
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <a
              href={rptFileUrl}
              download="GSF Register All Patients.rpt"
              onClick={() => trackLocalToolEvent({
                tool: LOCAL_TOOL_IDS.GSF,
                action: 'rpt_downloaded',
                eventName: 'gsf_rpt_downloaded',
                surface: 'main',
              })}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-amber-600 border border-amber-600 rounded-xl text-sm font-semibold text-white hover:bg-amber-700 transition-colors shadow-sm"
            >
              <Download size={18} />
              Download SystmOne Report (.rpt)
            </a>
            <button
              onClick={() => {
                setShowGuide(true);
                trackLocalToolEvent({
                  tool: LOCAL_TOOL_IDS.GSF,
                  action: 'guide_opened',
                  eventName: 'gsf_guide_opened',
                  surface: 'main',
                });
              }}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-white border border-amber-300 rounded-xl text-sm font-medium text-amber-700 hover:bg-amber-50 transition-colors"
            >
              <HelpCircle size={18} />
              How do I get this data from SystmOne?
            </button>
            <button
              onClick={() => openCodes('main')}
              className="sm:col-span-2 flex items-center justify-center gap-2 px-4 py-3 bg-white border border-amber-300 rounded-xl text-sm font-medium text-amber-700 hover:bg-amber-50 transition-colors"
            >
              <ListChecks size={18} />
              Which codes does the report use?
            </button>
          </div>

          {error && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-sm text-red-700">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              {error}
            </div>
          )}
        </Card>

        {/* About */}
        <Card className="bg-slate-50">
          <div className="flex items-start gap-3">
            <Info className="text-slate-400 mt-0.5 flex-shrink-0" size={16} />
            <div className="text-xs text-slate-500 space-y-1">
              <p><strong>What this tool analyses:</strong></p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>GSF stage distribution (Red / Amber / Green / Blue) across your current register</li>
                <li>Completion rates for key indicators — ReSPECT, DS1500, anticipatory meds, PPC/PPD and more</li>
                <li>Preferred vs actual place of death for deceased patients</li>
                <li>A print-ready summary grouped by stage for GSF / MDT meetings</li>
              </ul>
              <p className="mt-2">This tool is for TPP SystmOne GSF register exports. Data is processed entirely in your browser.</p>
            </div>
          </div>
        </Card>

        <GSFGuideModal isOpen={showGuide} onClose={() => setShowGuide(false)} onOpenCodes={() => openCodes('guide')} />
        <GSFCodesModal isOpen={showCodes} onClose={() => setShowCodes(false)} />
      </div>
    );
  }

  /* ============================ DASHBOARD ============================= */

  const TABS = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'table', label: 'Patient List', icon: Table2 },
    { id: 'print', label: 'Print Report', icon: Printer },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card className="bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 border-2 border-amber-200">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-slate-800">GSF Report Dashboard</h2>
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full font-bold bg-white text-slate-600 border border-slate-200">
                <img src={tppLogo} alt="TPP SystmOne" className="h-3.5 w-auto" />
                TPP SystmOne
              </span>
            </div>
            <p className="text-sm text-slate-600">
              {report.patients.length.toLocaleString()} patients | {summary.currentPatients} current | {summary.deceasedPatients} deceased
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {fileName && <span>{fileName} | </span>}Processed {new Date(report.parseDate).toLocaleDateString('en-GB')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 text-xs font-medium text-slate-600"
            >
              <RefreshCw size={14} />
              Upload New Report
            </button>
            <button
              onClick={exportToPDF}
              disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 text-xs font-medium text-slate-600 disabled:opacity-50"
            >
              {exporting ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
              {exporting ? 'Exporting…' : 'Export PDF'}
            </button>
          </div>
        </div>
      </Card>

      {/* Example banner */}
      {isViewingExample && (
        <Card className="bg-amber-50 border-amber-200">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-amber-100 rounded-lg flex items-center justify-center text-amber-600 flex-shrink-0">
              <Play size={16} />
            </div>
            <div>
              <p className="font-medium text-slate-800">Viewing example data</p>
              <p className="text-sm text-slate-600">This shows a randomly generated sample GSF register to demonstrate the tool. Upload your own export to analyse real data.</p>
            </div>
          </div>
        </Card>
      )}

      {/* Warnings */}
      {report.warnings?.length > 0 && (
        <Card className="bg-amber-50 border-amber-200">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-slate-800">Parsing notes</p>
              <ul className="text-sm text-slate-600 mt-1 space-y-1 list-disc pl-4">
                {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          </div>
        </Card>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); trackEvent('gsf_tab_changed', { tab: tab.id }); }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg font-medium transition-all text-sm ${
                isActive ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-600 hover:text-slate-800 hover:bg-white/50'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {activeTab === 'overview' && summary && (
        <div className="space-y-6">
          {report.diagnostics && (
            <DataCheckCard diagnostics={report.diagnostics} onOpenCodes={() => openCodes('data_check')} />
          )}

          <SummaryCards summary={summary} />

          <div className="grid lg:grid-cols-2 gap-6">
            <StageBreakdown summary={summary} patients={report.patients} available={isDataAvailable(report, 'gsf_stage')} />
            <PlaceOfDeathCard summary={summary} />
          </div>

          <IndicatorGrid summary={summary} />

          {/* Diagnosis breakdown */}
          <Card>
            <h3 className="text-sm font-bold text-slate-700 mb-4">Diagnosis Breakdown</h3>
            {!isDataAvailable(report, 'diagnosis') && (
              <p className="text-xs text-slate-500 mb-3">
                No QOF disease register columns were in this export. Tick a field under each QOF register in the SystmOne breakdown to fill this in.
              </p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
              {Object.entries(DIAGNOSIS_CATEGORIES).map(([key, label]) => (
                <div key={key} className="text-center p-3 bg-slate-50 rounded-lg">
                  <p className="text-xl font-bold text-slate-800">{summary.byDiagnosis[key] || 0}</p>
                  <p className="text-xs text-slate-500 mt-1">{label}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* PATIENT LIST */}
      {activeTab === 'table' && (
        <div className="space-y-4">
          <Card>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <Filter size={16} className="text-slate-400" />
                <span className="text-sm font-medium text-slate-700">Filters:</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-slate-500">Stage:</label>
                <select
                  value={stageFilter || 'all'}
                  onChange={(e) => setStageFilter(e.target.value)}
                  className="text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-slate-700 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                >
                  <option value="all">All Stages</option>
                  <option value="red">Red</option>
                  <option value="amber">Amber</option>
                  <option value="green">Green</option>
                  <option value="blue">Blue</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-slate-500">Deceased:</label>
                <select
                  value={deceasedFilter}
                  onChange={(e) => setDeceasedFilter(e.target.value)}
                  className="text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-slate-700 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                >
                  <option value="included">Included</option>
                  <option value="excluded">Excluded</option>
                  <option value="only">Only deceased</option>
                </select>
              </div>
              <div className="ml-auto text-sm text-slate-500">
                Showing {filteredPatients.length} of {report.patients.length} patients
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-start gap-1.5 text-xs text-slate-500">
              <Info size={13} className="text-amber-500 flex-shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-600">Open a record in SystmOne:</strong> click a patient's NHS number to copy it,
                then paste it into SystmOne's patient search (Retrieve Patient) to open the record — no retyping needed.
              </span>
            </div>
          </Card>

          <PatientTable patients={filteredPatients} availability={report.dataAvailable} sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
        </div>
      )}

      {/* PRINT REPORT */}
      {activeTab === 'print' && (
        <div className="space-y-6">
          <Card>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h3 className="font-bold text-slate-700">Print / export GSF report</h3>
                <p className="text-sm text-slate-500 mt-1">A printable summary grouped by GSF stage for your GSF / MDT meeting. Only NHS numbers are included.</p>
              </div>
              <button
                onClick={exportToPDF}
                disabled={exporting}
                className="flex items-center gap-2 px-4 py-2.5 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors text-sm font-semibold shadow-sm disabled:opacity-50"
              >
                {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {exporting ? 'Exporting…' : 'Download PDF'}
              </button>
            </div>
          </Card>

          <div ref={printableRef}>
            <PrintableReport report={report} summary={summary} />
          </div>
        </div>
      )}

      {/* About */}
      <Card className="bg-slate-50 border-slate-200">
        <div className="flex items-start gap-3">
          <Info className="text-slate-400 mt-0.5 flex-shrink-0" size={16} />
          <div className="text-xs text-slate-500 space-y-1">
            <p><strong>About this analysis:</strong> The Gold Standard Framework (GSF) supports proactive, coordinated care for people approaching the end of life. Stages range from Blue (years) through Green (months) and Amber (weeks) to Red (days).</p>
            <p>Completion rates show the proportion of patients with each indicator recorded. This data is processed entirely in your browser — no patient data is sent to any server.</p>
            <button onClick={() => openCodes('about')} className="inline-flex items-center gap-1 font-medium text-amber-700 hover:text-amber-800">
              <ListChecks size={13} />
              Which codes does the report use?
            </button>
          </div>
        </div>
      </Card>

      <GSFCodesModal isOpen={showCodes} onClose={() => setShowCodes(false)} />
    </div>
  );
}

/* ============================ Sub-components ========================== */

function SummaryCards({ summary }) {
  const cards = [
    { label: 'Total Patients', value: summary.totalPatients, icon: Users, color: 'bg-blue-100 text-blue-600' },
    { label: 'Current Patients', value: summary.currentPatients, icon: UserCheck, color: 'bg-green-100 text-green-600' },
    { label: 'Deceased', value: summary.deceasedPatients, icon: UserX, color: 'bg-slate-100 text-slate-600' },
    {
      label: 'On QOF Register',
      value: summary.indicatorRates.qof_register?.available === false ? '–' : `${summary.indicatorRates.qof_register?.percentage || 0}%`,
      icon: Activity,
      color: 'bg-purple-100 text-purple-600',
    },
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.label}>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-slate-500">{card.label}</p>
                <p className="text-3xl font-bold text-slate-800 mt-1">{card.value}</p>
              </div>
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${card.color}`}>
                <Icon size={20} />
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function StageBreakdown({ summary, patients, available = true }) {
  const total = summary.currentPatients || 1;
  const currentCounts = useMemo(() => {
    const counts = { red: 0, amber: 0, green: 0, blue: 0, none: 0 };
    for (const p of patients) {
      if (p.registrationStatus !== 'current') continue;
      counts[p.gsfStage || 'none']++;
    }
    return counts;
  }, [patients]);
  const maxCount = Math.max(...Object.values(currentCounts), 1);

  return (
    <Card>
      <h3 className="text-sm font-bold text-slate-700 mb-1">GSF Stage Distribution</h3>
      <p className="text-sm text-slate-500 mb-4">Current patients by prognostic indicator stage</p>
      {!available && (
        <p className="mb-4 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
          Stages come from the Read code column, which isn&rsquo;t in this export — see Data check above.
        </p>
      )}
      <div className="space-y-4">
        {STAGE_ROWS.map((stage) => {
          const count = currentCounts[stage.key] || 0;
          const percentage = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={stage.key}>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <div className={`w-3 h-3 rounded-full ${stage.dot}`} />
                  <span className="text-sm font-medium text-slate-700">{stage.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-bold ${stage.text}`}>{count}</span>
                  <span className="text-xs text-slate-400">({percentage}%)</span>
                </div>
              </div>
              <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full ${stage.dot} rounded-full transition-all duration-500`} style={{ width: `${(count / maxCount) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-6 pt-4 border-t border-slate-200">
        <p className="text-xs text-slate-400 mb-2">Stage meanings:</p>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div><span className="font-medium text-red-600">Red:</span> Days prognosis</div>
          <div><span className="font-medium text-amber-600">Amber:</span> Weeks prognosis</div>
          <div><span className="font-medium text-green-600">Green:</span> Months prognosis</div>
          <div><span className="font-medium text-blue-600">Blue:</span> Years prognosis</div>
        </div>
      </div>
    </Card>
  );
}

function PlaceOfDeathCard({ summary }) {
  const { matched, notMatched, unknown } = summary.placeOfDeathMatch;
  const decided = matched + notMatched;
  return (
    <Card>
      <h3 className="text-sm font-bold text-slate-700 mb-1">Place of Death Analysis</h3>
      <p className="text-sm text-slate-500 mb-4">Comparing preferred vs actual place of death for deceased patients</p>
      {summary.deceasedPatients > 0 ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="text-center p-4 bg-emerald-50 rounded-lg">
              <p className="text-2xl font-bold text-emerald-600">{matched}</p>
              <p className="text-xs text-slate-500 mt-1">Matched PPD</p>
            </div>
            <div className="text-center p-4 bg-red-50 rounded-lg">
              <p className="text-2xl font-bold text-red-600">{notMatched}</p>
              <p className="text-xs text-slate-500 mt-1">Different from PPD</p>
            </div>
            <div className="text-center p-4 bg-slate-100 rounded-lg">
              <p className="text-2xl font-bold text-slate-600">{unknown}</p>
              <p className="text-xs text-slate-500 mt-1">PPD Unknown</p>
            </div>
          </div>
          {decided > 0 && (
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-slate-500">PPD Achievement Rate</span>
                <span className="font-medium text-slate-700">{Math.round((matched / decided) * 100)}%</span>
              </div>
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(matched / decided) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="text-center text-slate-500 py-8">No deceased patients in this report</p>
      )}
    </Card>
  );
}

// What the uploaded export contained, so a practice can see why a column is empty
function DataCheckCard({ diagnostics, onOpenCodes }) {
  const { columns, codedEntries, recognisedEntries, unrecognised } = diagnostics;
  const sources = [
    { label: 'Read code', found: columns.readCode.length > 0, fills: 'Stage, Resus, EPaCCS, LPA, ADRT, PPC, PPD, Ant. Meds, DS1500, Fast Track', fix: 'Coded Entries > Read code' },
    { label: 'Event date', found: !!columns.eventDate, fills: 'picking the most recent code', fix: 'Event Details > Event Date' },
    { label: 'Palliative Care Register', found: columns.palliativeRegister.length > 0, fills: 'QOF', fix: 'a field under Palliative Care Register' },
    { label: 'QOF disease registers', found: columns.qofDiseases.length > 0, fills: 'Diagnosis breakdown', fix: 'a field under each QOF register' },
    { label: 'GSF Info - ReSPECT Letter Scanned', found: columns.respect.length > 0, fills: 'ReSPECT', fix: 'a field under GSF Info - ReSPECT Letter Scanned' },
    { label: 'GSF Info - Patient carer', found: columns.carer.length > 0, fills: 'Carer Recorded', fix: 'Relationship under GSF Info - Patient carer' },
    { label: 'Date of Death / Registration Status', found: !!(columns.dateOfDeath || columns.registrationStatus), fills: 'current or deceased', fix: 'Demographics > Date of Death and Registration > Registration Status' },
  ];
  const missing = sources.filter((s) => !s.found);
  const needsAttention = missing.length > 0 || (codedEntries > 0 && recognisedEntries === 0);

  return (
    <Card className={needsAttention ? 'border-amber-300' : ''}>
      <details open={needsAttention} className="group">
        <summary className="flex items-start gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <ChevronRight size={18} className="text-amber-500 mt-0.5 flex-shrink-0 transition-transform group-open:rotate-90" />
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold text-slate-700">Data check</h3>
            <p className="text-sm text-slate-500">
              {missing.length === 0
                ? 'All expected columns found'
                : `${missing.length} expected column${missing.length !== 1 ? 's' : ''} missing from this export`}
              {codedEntries > 0 && ` · ${recognisedEntries.toLocaleString()} of ${codedEntries.toLocaleString()} coded entries recognised`}
            </p>
          </div>
        </summary>

        <div className="mt-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-2">
            {sources.map((s) => (
              <div key={s.label} className={`flex items-start gap-2 p-2.5 rounded-lg ${s.found ? 'bg-slate-50' : 'bg-amber-50'}`}>
                {s.found
                  ? <CheckCircle2 size={16} className="text-green-600 mt-0.5 flex-shrink-0" />
                  : <XCircle size={16} className="text-amber-600 mt-0.5 flex-shrink-0" />}
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-slate-700">{s.label}</p>
                  <p className="text-slate-500">{s.found ? `Used for ${s.fills}` : `Not in this export. In the SystmOne breakdown, tick ${s.fix}.`}</p>
                </div>
              </div>
            ))}
          </div>

          {unrecognised.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">
                Codes in your file the tool doesn&rsquo;t recognise ({(codedEntries - recognisedEntries).toLocaleString()} {codedEntries - recognisedEntries === 1 ? 'entry' : 'entries'})
              </p>
              <ul className="text-xs text-slate-600 space-y-0.5 max-h-40 overflow-y-auto">
                {unrecognised.map((u) => (
                  <li key={u.label}><span className="font-mono">{u.label}</span> <span className="text-slate-400">×{u.count}</span></li>
                ))}
              </ul>
            </div>
          )}

          <button onClick={onOpenCodes} className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 hover:text-amber-800">
            <ListChecks size={14} />
            See which codes the tool reads for each column
          </button>
        </div>
      </details>
    </Card>
  );
}

function IndicatorGrid({ summary }) {
  const getRateColor = (r) => (r >= 80 ? 'text-green-600' : r >= 60 ? 'text-amber-600' : r >= 40 ? 'text-orange-600' : 'text-red-600');
  const getRateBg = (r) => (r >= 80 ? 'bg-green-500' : r >= 60 ? 'bg-amber-500' : r >= 40 ? 'bg-orange-500' : 'bg-red-500');

  return (
    <Card>
      <h3 className="text-sm font-bold text-slate-700 mb-1">Indicator Completion Rates</h3>
      <p className="text-sm text-slate-500 mb-5">Percentage of patients with each indicator recorded</p>

      <div className="space-y-6">
        {INDICATOR_CATEGORIES.map((category) => {
          const indicators = GSF_INDICATORS.filter((i) => i.category === category.id);
          return (
            <div key={category.id}>
              <div className="flex items-center gap-2 mb-3">
                <div className={`w-2 h-2 rounded-full ${category.color}`} />
                <h4 className="text-sm font-semibold text-slate-700">{category.label}</h4>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {indicators.map((indicator) => {
                  const data = summary.indicatorRates[indicator.id] || { count: 0, percentage: 0 };
                  if (data.available === false) {
                    return (
                      <div key={indicator.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                        <p className="text-sm font-medium text-slate-500 truncate">{indicator.name}</p>
                        <span className="ml-2 text-xs text-slate-400 whitespace-nowrap">Not in export</span>
                      </div>
                    );
                  }
                  return (
                    <div key={indicator.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-700 truncate">{indicator.name}</p>
                        <p className="text-xs text-slate-400">{data.count} of {summary.totalPatients}</p>
                      </div>
                      <div className="flex items-center gap-2 ml-2">
                        <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${getRateBg(data.percentage)}`} style={{ width: `${data.percentage}%` }} />
                        </div>
                        <span className={`text-sm font-bold ${getRateColor(data.percentage)} w-10 text-right`}>{data.percentage}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 pt-4 border-t border-slate-200 flex items-center gap-4 flex-wrap text-xs">
        <span className="text-slate-400">Completion rate:</span>
        <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm bg-green-500" /><span>80%+</span></div>
        <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm bg-amber-500" /><span>60-79%</span></div>
        <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm bg-orange-500" /><span>40-59%</span></div>
        <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm bg-red-500" /><span>&lt;40%</span></div>
      </div>
    </Card>
  );
}

// A dash, not a cross, when the export had no column for this item
function NotInExport() {
  return (
    <span title="Not included in this export" className="inline-flex">
      <Minus size={16} className="text-slate-300 mx-auto" />
    </span>
  );
}

function BooleanCell({ value, available = true }) {
  if (!available) return <NotInExport />;
  if (value === true) return <Check size={16} className="text-green-600 mx-auto" />;
  if (value === false) return <X size={16} className="text-red-400 mx-auto" />;
  return <Minus size={16} className="text-slate-300 mx-auto" />;
}

const FAST_TRACK_CHIPS = {
  granted: { label: 'Granted', className: 'bg-green-100 text-green-700' },
  applied: { label: 'Applied', className: 'bg-amber-100 text-amber-700' },
  refused: { label: 'Refused', className: 'bg-red-100 text-red-700' },
  withdrawn: { label: 'Withdrawn', className: 'bg-slate-100 text-slate-600' },
};

function StageBadge({ stage, size = 8 }) {
  if (!stage) return <span className="text-slate-400">-</span>;
  const c = getStageClasses(stage);
  const dim = size === 8 ? 'w-8 h-8 text-sm' : 'w-5 h-5 text-[10px]';
  return (
    <span className={`inline-flex items-center justify-center ${dim} rounded-full font-bold ${c.bg} ${c.text}`}>
      {stage.charAt(0).toUpperCase()}
    </span>
  );
}

function SortIcon({ column, sortColumn, sortDirection }) {
  if (sortColumn !== column) return <ChevronUp size={14} className="text-slate-300" />;
  return sortDirection === 'asc' ? <ChevronUp size={14} className="text-amber-600" /> : <ChevronDown size={14} className="text-amber-600" />;
}

function PatientTable({ patients, availability, sortColumn, sortDirection, onSort }) {
  const [copiedNhs, setCopiedNhs] = useState(null);
  const has = (id) => availability?.[id] !== false;

  const onCopyNhs = useCallback(async (nhs) => {
    const digits = (nhs || '').replace(/\D/g, '');
    if (!digits) return;
    try {
      await navigator.clipboard.writeText(digits);
    } catch {
      // Fallback for non-secure contexts / older browsers
      const ta = document.createElement('textarea');
      ta.value = digits;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopiedNhs(nhs);
    trackEvent('gsf_nhs_copied');
    setTimeout(() => setCopiedNhs((cur) => (cur === nhs ? null : cur)), 1800);
  }, []);

  if (patients.length === 0) {
    return <Card className="text-center"><p className="text-slate-500 py-8">No patients match the current filters</p></Card>;
  }

  const headers = ['QOF', 'EPaCCS', 'LPA', 'ADRT', 'ReSPECT', 'Resus', 'PPC', 'PPD', 'Ant. Meds', 'DS1500', 'Fast Track'];

  return (
    <Card className="!p-0 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-3 py-3 text-left font-semibold text-slate-700 cursor-pointer hover:bg-slate-100" onClick={() => onSort('name')}>
                <div className="flex items-center gap-1">Patient Name <SortIcon column="name" sortColumn={sortColumn} sortDirection={sortDirection} /></div>
              </th>
              <th className="px-3 py-3 text-left font-semibold text-slate-700 cursor-pointer hover:bg-slate-100" onClick={() => onSort('nhsNumber')}>
                <div className="flex items-center gap-1">NHS Number <SortIcon column="nhsNumber" sortColumn={sortColumn} sortDirection={sortDirection} /></div>
              </th>
              <th className="px-3 py-3 text-center font-semibold text-slate-700 cursor-pointer hover:bg-slate-100" onClick={() => onSort('gsfStage')}>
                <div className="flex items-center justify-center gap-1">Stage <SortIcon column="gsfStage" sortColumn={sortColumn} sortDirection={sortDirection} /></div>
              </th>
              <th className="px-3 py-3 text-center font-semibold text-slate-700 cursor-pointer hover:bg-slate-100" onClick={() => onSort('status')}>
                <div className="flex items-center justify-center gap-1">Status <SortIcon column="status" sortColumn={sortColumn} sortDirection={sortDirection} /></div>
              </th>
              {headers.map((h) => <th key={h} className="px-2 py-3 text-center text-xs font-semibold text-slate-700">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {patients.map((patient) => (
              <tr key={patient.nhsNumber} className={`hover:bg-slate-50 ${patient.registrationStatus === 'deceased' ? 'opacity-60' : ''}`}>
                <td className="px-3 py-3 font-medium text-slate-700 whitespace-nowrap">{patient.name || <span className="text-slate-300">-</span>}</td>
                <td className="px-3 py-3">
                  <button
                    type="button"
                    onClick={() => onCopyNhs(patient.nhsNumber)}
                    title="Copy NHS number, then paste into SystmOne's patient search to open the record"
                    className="inline-flex items-center gap-1.5 font-mono text-slate-700 hover:text-amber-700 transition-colors whitespace-nowrap"
                  >
                    {formatNhsNumber(patient.nhsNumber)}
                    {copiedNhs === patient.nhsNumber
                      ? <Check size={12} className="text-green-600 flex-shrink-0" />
                      : <Copy size={12} className="text-slate-300 flex-shrink-0" />}
                  </button>
                </td>
                <td className="px-2 py-3 text-center"><StageBadge stage={patient.gsfStage} /></td>
                <td className="px-2 py-3 text-center">
                  {patient.registrationStatus === 'deceased'
                    ? <span className="text-xs px-2 py-1 bg-slate-100 text-slate-600 rounded">Deceased</span>
                    : <span className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded">Current</span>}
                </td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.onQofRegister} available={has('qof_register')} /></td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.epaccsSharing} available={has('epaccs_sharing')} /></td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.lpa} available={has('lpa')} /></td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.adrt} available={has('adrt')} /></td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.respect || patient.respectScanned} available={has('respect')} /></td>
                <td className="px-2 py-3 text-center">
                  {!has('resus_status') ? <NotInExport />
                    : patient.resuscitationStatus === 'for_resus' ? <span className="text-xs px-1.5 py-0.5 bg-green-100 text-green-700 rounded whitespace-nowrap">For CPR</span>
                    : patient.resuscitationStatus === 'not_for_resus' ? <span className="text-xs px-1.5 py-0.5 bg-red-100 text-red-700 rounded">DNACPR</span>
                    : <Minus size={16} className="text-slate-300 mx-auto" />}
                </td>
                <td className="px-2 py-3 text-center text-xs text-slate-600">
                  {!has('ppc') ? <NotInExport /> : patient.preferredPlaceCare ? (PLACE_OPTIONS[patient.preferredPlaceCare] || patient.preferredPlaceCare) : <Minus size={16} className="text-slate-300 mx-auto" />}
                </td>
                <td className="px-2 py-3 text-center text-xs text-slate-600">
                  {!has('ppd') ? <NotInExport /> : patient.preferredPlaceDeath1 ? (PLACE_OPTIONS[patient.preferredPlaceDeath1] || patient.preferredPlaceDeath1) : <Minus size={16} className="text-slate-300 mx-auto" />}
                </td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.anticipatoryPrescribing} available={has('anticipatory_meds')} /></td>
                <td className="px-2 py-3 text-center"><BooleanCell value={patient.ds1500} available={has('ds1500')} /></td>
                <td className="px-2 py-3 text-center">
                  {!has('fast_track') ? <NotInExport />
                    : FAST_TRACK_CHIPS[patient.fastTrack]
                      ? <span className={`text-xs px-1.5 py-0.5 rounded ${FAST_TRACK_CHIPS[patient.fastTrack].className}`}>{FAST_TRACK_CHIPS[patient.fastTrack].label}</span>
                      : <Minus size={16} className="text-slate-300 mx-auto" />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 text-sm text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>Showing {patients.length} patient{patients.length !== 1 ? 's' : ''}</span>
        <span className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1"><Check size={13} className="text-green-600" /> Recorded</span>
          <span className="inline-flex items-center gap-1"><X size={13} className="text-red-400" /> Not recorded</span>
          <span className="inline-flex items-center gap-1"><Minus size={13} className="text-slate-400" /> None, or not in this export</span>
        </span>
      </div>
    </Card>
  );
}

// Text-based yes/no for the printable report — html2canvas does not reliably
// render inline SVG icons, so the PDF uses words instead of ticks/crosses.
function BoolText({ value, available = true }) {
  if (!available) return <span className="text-slate-300">-</span>;
  return value
    ? <span className="font-semibold text-green-700">Yes</span>
    : <span className="text-slate-400">No</span>;
}

function PrintableReport({ report, summary }) {
  const grouped = groupByStage(report.patients);
  const has = (id) => isDataAvailable(report, id);

  const stageSections = [
    { key: 'red', label: 'Red - Deteriorating (days)' },
    { key: 'amber', label: 'Amber - Unstable (weeks)' },
    { key: 'green', label: 'Green - Stable (months)' },
    { key: 'blue', label: 'Blue - Stable (years)' },
    { key: 'none', label: 'No Stage Recorded' },
  ];

  return (
    <div className="space-y-4">
      {/* Summary */}
      <Card>
        <div className="text-center mb-4">
          <h2 className="text-xl font-bold text-slate-800">GSF Register Summary</h2>
          <p className="text-sm text-slate-500 mt-1">
            Generated {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div className="grid grid-cols-4 gap-4 text-center">
          <div><p className="text-2xl font-bold text-slate-800">{summary.totalPatients}</p><p className="text-xs text-slate-500">Total</p></div>
          <div><p className="text-2xl font-bold text-green-600">{summary.currentPatients}</p><p className="text-xs text-slate-500">Current</p></div>
          <div><p className="text-2xl font-bold text-slate-600">{summary.deceasedPatients}</p><p className="text-xs text-slate-500">Deceased</p></div>
          <div><p className="text-2xl font-bold text-purple-600">{has('qof_register') ? `${summary.indicatorRates.qof_register?.percentage || 0}%` : '-'}</p><p className="text-xs text-slate-500">On QOF</p></div>
        </div>
      </Card>

      {/* Stage sections */}
      {stageSections.map((section) => {
        const patients = grouped[section.key] || [];
        if (patients.length === 0) return null;
        return (
          <Card key={section.key}>
            <div className="flex items-center gap-2 mb-3">
              <div className={`w-4 h-4 rounded-full ${STAGE_DOT[section.key]}`} />
              <h3 className="font-bold text-slate-800">{section.label}</h3>
              <span className="text-sm text-slate-500">({patients.length} patient{patients.length !== 1 ? 's' : ''})</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="px-2 py-1 text-left font-semibold">NHS Number</th>
                    {['QOF', 'EPaCCS', 'LPA', 'ADRT', 'ReSPECT', 'Resus', 'PPC', 'PPD', 'Ant. Meds', 'DS1500'].map((h) => (
                      <th key={h} className="px-2 py-1 text-center font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patients.map((p) => (
                    <tr key={p.nhsNumber}>
                      <td className="px-2 py-1 font-mono text-slate-700">{formatNhsNumber(p.nhsNumber)}</td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.onQofRegister} available={has('qof_register')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.epaccsSharing} available={has('epaccs_sharing')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.lpa} available={has('lpa')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.adrt} available={has('adrt')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.respect || p.respectScanned} available={has('respect')} /></td>
                      <td className="px-2 py-1 text-center">
                        {p.resuscitationStatus === 'for_resus' ? <span className="font-semibold text-green-700">For CPR</span>
                          : p.resuscitationStatus === 'not_for_resus' ? <span className="font-semibold text-red-700">DNACPR</span>
                          : <span className="text-slate-400">-</span>}
                      </td>
                      <td className="px-2 py-1 text-center text-[10px]">{p.preferredPlaceCare ? (PLACE_OPTIONS[p.preferredPlaceCare] || '-').substring(0, 10) : '-'}</td>
                      <td className="px-2 py-1 text-center text-[10px]">{p.preferredPlaceDeath1 ? (PLACE_OPTIONS[p.preferredPlaceDeath1] || '-').substring(0, 10) : '-'}</td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.anticipatoryPrescribing} available={has('anticipatory_meds')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.ds1500} available={has('ds1500')} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      {/* Deceased section */}
      {grouped.deceased?.length > 0 && (
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-4 h-4 rounded-full bg-slate-600" />
            <h3 className="font-bold text-slate-800">Deceased Patients</h3>
            <span className="text-sm text-slate-500">({grouped.deceased.length} patient{grouped.deceased.length !== 1 ? 's' : ''})</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="px-2 py-1 text-left font-semibold">NHS Number</th>
                  <th className="px-2 py-1 text-center font-semibold">Stage</th>
                  <th className="px-2 py-1 text-center font-semibold">PPD</th>
                  <th className="px-2 py-1 text-center font-semibold">APD</th>
                  <th className="px-2 py-1 text-center font-semibold">Match</th>
                  <th className="px-2 py-1 text-center font-semibold">GSF Discussed</th>
                  <th className="px-2 py-1 text-center font-semibold">Bereavement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {grouped.deceased.map((p) => {
                  const ppdMatch = p.preferredPlaceDeath1 && p.actualPlaceDeath ? p.preferredPlaceDeath1 === p.actualPlaceDeath : null;
                  return (
                    <tr key={p.nhsNumber}>
                      <td className="px-2 py-1 font-mono text-slate-700">{formatNhsNumber(p.nhsNumber)}</td>
                      <td className="px-2 py-1 text-center"><StageBadge stage={p.gsfStage} size={5} /></td>
                      <td className="px-2 py-1 text-center text-[10px]">{p.preferredPlaceDeath1 ? (PLACE_OPTIONS[p.preferredPlaceDeath1] || '-').substring(0, 10) : '-'}</td>
                      <td className="px-2 py-1 text-center text-[10px]">{p.actualPlaceDeath ? (PLACE_OPTIONS[p.actualPlaceDeath] || '-').substring(0, 10) : '-'}</td>
                      <td className="px-2 py-1 text-center">
                        {ppdMatch === true ? <span className="font-semibold text-green-700">Yes</span>
                          : ppdMatch === false ? <span className="font-semibold text-red-700">No</span>
                          : <span className="text-slate-400">-</span>}
                      </td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.deathDiscussedAtGsf} available={has('death_discussed')} /></td>
                      <td className="px-2 py-1 text-center"><BoolText value={p.bereavementSupport} available={has('bereavement_support')} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <p className="text-center text-xs text-slate-400">
        Generated by CAIP Analytics GSF Report · Only NHS numbers shown — no other patient identifiable information included
      </p>
    </div>
  );
}
