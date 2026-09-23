import React from 'react';
import { X, Download, ChevronRight, MousePointer2, RefreshCw, FileText, AlertTriangle, HelpCircle, Upload, ListChecks } from 'lucide-react';
import rptFileUrl from '../../assets/gsf.rpt?url';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from '../../utils/localToolAnalytics';
import { GSF_REPORT } from '../../utils/gsfCodes';

/* Full list of fields to tick in the Breakdown, mirroring the SystmOne guide. */
const BREAKDOWN_GROUPS = [
  { group: 'Coded Entries', items: ['Read Code'] },
  { group: 'Event Details', items: ['Event Date', 'Event Done by'] },
  { group: 'Demographics', items: ['Date of Death'] },
  { group: 'Registration', items: ['Registered GP (GMS)', 'Registered Practice', 'Registration Status'] },
  { group: 'GSF Info - Patient Carer', items: ['Relationship'] },
  { group: 'GSF Info - ReSPECT Letter Scanned', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'Palliative Care Register', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'QOF - Heart Failure', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'QOF - Dementia', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'QOF - COPD', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'QOF - CKD', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
  { group: 'QOF - Cancer', items: ['Strategic Reporting ID', 'Patient ID (Original Format)'] },
];

const TickBox = () => (
  <div className="w-3.5 h-3.5 border-2 border-amber-500 bg-amber-500 rounded-sm flex items-center justify-center flex-shrink-0">
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M1 4L3 6L7 2" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </div>
);

const GSFGuideModal = ({ isOpen, onClose, onOpenCodes }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl max-w-4xl w-full p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors z-10"
        >
          <X size={24} />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center">
            <HelpCircle className="text-amber-600" size={24} />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-800">How to Run the GSF Report</h3>
            <p className="text-sm text-slate-500">TPP SystmOne Clinical Reporting - Step by Step Guide</p>
          </div>
        </div>

        {/* Step 1: Download the .rpt file */}
        <div className="mb-8 p-4 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-200 rounded-xl">
          <h4 className="font-bold text-amber-800 mb-2 flex items-center gap-2">
            <Download size={18} />
            Step 1: Download the Report Template
          </h4>
          <p className="text-sm text-amber-700 mb-3">
            Download the SystmOne report file (.rpt) below. You'll import this into TPP SystmOne in the next step.
          </p>
          <a
            href={rptFileUrl}
            download="GSF Register All Patients.rpt"
            onClick={() => trackLocalToolEvent({
              tool: LOCAL_TOOL_IDS.GSF,
              action: 'rpt_downloaded',
              eventName: 'gsf_rpt_downloaded',
              surface: 'guide',
            })}
            className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors font-medium text-sm shadow-sm"
          >
            <Download size={16} />
            Download SystmOne Report (.rpt)
          </a>
        </div>

        {/* Steps */}
        <div className="space-y-8">

          {/* Step 2: Import into Clinical Reporting */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">2</div>
              <h4 className="font-bold text-slate-800">Go to Clinical Reporting in SystmOne and import the .rpt file</h4>
            </div>
            <div className="ml-11 text-sm text-slate-500">
              Open <strong className="text-slate-700">Reporting &rsaquo; Clinical Reporting</strong>, then press the <strong className="text-slate-700">Import</strong> button and select the downloaded file.
            </div>
            {/* Mock UI */}
            <div className="ml-11 border border-slate-200 rounded-lg overflow-hidden shadow-sm">
              <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-400"></div>
                <div className="w-3 h-3 rounded-full bg-amber-400"></div>
                <div className="w-3 h-3 rounded-full bg-green-400"></div>
                <span className="text-xs text-slate-500 ml-2">SystmOne - Clinical Reporting</span>
              </div>
              <div className="p-4 bg-white">
                {/* Toolbar with Import highlighted */}
                <div className="flex items-center gap-2 flex-wrap">
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">New</button>
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Join</button>
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Copy</button>
                  <button className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded font-medium text-xs shadow-sm ring-2 ring-blue-300 ring-offset-1">
                    <Upload size={14} />
                    Import
                  </button>
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Export</button>
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Report Queue</button>
                  <button className="px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Refresh</button>
                </div>
              </div>
            </div>
          </div>

          {/* Step 3: Run the report, Refresh, right-click Breakdown Results */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">3</div>
              <h4 className="font-bold text-slate-800">Run "GSF Register All Patients (To Run)", then right-click and choose "Breakdown Results"</h4>
            </div>
            <ul className="ml-11 text-sm text-slate-500 list-disc pl-4 space-y-1">
              <li>
                Run the report called <strong className="text-slate-700">*GSF Register All Patients (To Run)*</strong>
                {' '}(it imports as <span className="font-mono text-xs text-slate-600">{GSF_REPORT.name}</span>)
              </li>
              <li>Press <strong className="text-slate-700">Refresh</strong> to check whether the report has finished running</li>
              <li>Once it has run, right-click the report and select <strong className="text-slate-700">Breakdown Results</strong></li>
            </ul>
            {/* Mock UI */}
            <div className="ml-11 border border-slate-200 rounded-lg overflow-hidden shadow-sm">
              <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-400"></div>
                <div className="w-3 h-3 rounded-full bg-amber-400"></div>
                <div className="w-3 h-3 rounded-full bg-green-400"></div>
                <span className="text-xs text-slate-500 ml-2">SystmOne - Clinical Reporting</span>
              </div>
              <div className="p-4 bg-white">
                <div className="flex gap-4">
                  {/* Left panel - report tree */}
                  <div className="w-64 border border-slate-200 rounded bg-slate-50 p-2 text-xs">
                    <div className="flex items-center gap-1 py-1 text-slate-500">
                      <ChevronRight size={12} />
                      <span>Local Reports</span>
                    </div>
                    <div className="flex items-center gap-1 py-1 pl-4 bg-amber-100 border border-amber-300 rounded text-amber-800 font-medium">
                      <FileText size={12} />
                      <span>*GSF Register All Patients (To Run)*</span>
                    </div>
                  </div>
                  {/* Right click context menu */}
                  <div className="border border-slate-300 rounded shadow-lg bg-white text-xs w-48 h-fit">
                    <div className="px-3 py-1.5 hover:bg-slate-50 text-slate-600 border-b border-slate-100">Run Report</div>
                    <div className="px-3 py-1.5 hover:bg-slate-50 text-slate-600 border-b border-slate-100">Edit Report</div>
                    <div className="px-3 py-2 bg-amber-50 text-amber-700 font-bold border-b border-slate-100 flex items-center gap-2">
                      <MousePointer2 size={12} />
                      Breakdown Results
                    </div>
                    <div className="px-3 py-1.5 hover:bg-slate-50 text-slate-600 border-b border-slate-100">Show Patients</div>
                    <div className="px-3 py-1.5 hover:bg-slate-50 text-slate-600">Delete Report</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Step 4: Tick the breakdown items */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">4</div>
              <h4 className="font-bold text-slate-800">Tick each item below in the breakdown</h4>
            </div>
            <p className="ml-11 text-sm text-slate-500">
              To add an item to the breakdown, its box must be <strong className="text-slate-700">ticked</strong>. Tick all of the items shown,
              then press <strong className="text-slate-700">Refresh</strong>. <strong className="text-slate-700">Read code</strong> and{' '}
              <strong className="text-slate-700">Event Date</strong> matter most: they carry the GSF stage, CPR status, preferred places and
              the other codes. Without them those columns can&rsquo;t be filled in.
            </p>

            {/* Mock UI: ticked tree example */}
            <div className="ml-11 border border-slate-200 rounded-lg overflow-hidden shadow-sm">
              <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-400"></div>
                <div className="w-3 h-3 rounded-full bg-amber-400"></div>
                <div className="w-3 h-3 rounded-full bg-green-400"></div>
                <span className="text-xs text-slate-500 ml-2">Breakdown Results</span>
              </div>
              <div className="p-4 bg-white">
                <p className="text-xs text-slate-500 mb-3">Tick the box next to each field to include it in the breakdown:</p>
                <div className="border border-slate-200 rounded bg-slate-50 p-2 text-xs space-y-0.5 w-72">
                  <div className="flex items-center gap-1 py-1 text-slate-800 font-medium">
                    <ChevronRight size={12} className="rotate-90 text-amber-500" />
                    <span>Coded Entries (1)</span>
                  </div>
                  <div className="pl-6 space-y-0.5">
                    <div className="flex items-center gap-2 py-1 text-slate-500">
                      <div className="w-3.5 h-3.5 border-2 border-slate-300 rounded-sm"></div>
                      <span>Episodicity</span>
                    </div>
                    <div className="flex items-center gap-2 py-1">
                      <TickBox />
                      <span className="text-amber-700 font-medium">Read code</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Full breakdown checklist */}
            <div className="ml-11 border border-slate-200 rounded-lg p-4 bg-slate-50">
              <p className="text-sm font-bold text-slate-700 mb-3">Full breakdown — tick all of these:</p>
              <p className="text-xs text-slate-500 mb-4 font-mono">*GSF Register All Patients (To Run)*</p>
              <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
                {BREAKDOWN_GROUPS.map((g) => (
                  <div key={g.group}>
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1.5">
                      <ChevronRight size={12} className="text-amber-500" />
                      {g.group}
                    </div>
                    <ul className="pl-4 space-y-1">
                      {g.items.map((item) => (
                        <li key={item} className="flex items-center gap-2 text-xs text-slate-600">
                          <TickBox />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            {/* Note about repeating breakdown */}
            <div className="ml-11 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-600 mt-0.5 flex-shrink-0" />
              <div className="text-xs text-amber-800">
                <p>This process only needs to be done once. However, if anyone amends the GSF Report the breakdown will be reset and you'll have to repeat this step.</p>
              </div>
            </div>
          </div>

          {/* Step 5: Export breakdown to CSV */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">5</div>
              <h4 className="font-bold text-slate-800">Press "Refresh", then export the breakdown results to CSV</h4>
            </div>
            <div className="ml-11 border border-slate-200 rounded-lg overflow-hidden shadow-sm">
              <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-400"></div>
                <div className="w-3 h-3 rounded-full bg-amber-400"></div>
                <div className="w-3 h-3 rounded-full bg-green-400"></div>
                <span className="text-xs text-slate-500 ml-2">Breakdown Results</span>
              </div>
              <div className="p-4 bg-white">
                <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-200">
                  <button className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded font-medium text-xs shadow-sm">
                    <RefreshCw size={14} />
                    Refresh
                  </button>
                  <button className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white rounded font-medium text-xs shadow-sm ring-2 ring-emerald-300 ring-offset-1">
                    <Download size={14} />
                    Save to CSV
                  </button>
                  <button className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">Print</button>
                </div>
                <div className="text-xs">
                  <div className="grid grid-cols-4 gap-px bg-slate-200">
                    <div className="bg-slate-100 p-2 font-bold text-slate-700">Read code</div>
                    <div className="bg-slate-100 p-2 font-bold text-slate-700">Event Date</div>
                    <div className="bg-slate-100 p-2 font-bold text-slate-700">Registration Status</div>
                    <div className="bg-slate-100 p-2 font-bold text-slate-700">Patient ID</div>
                    <div className="bg-white p-2 text-slate-600">GSF Blue</div>
                    <div className="bg-white p-2 text-slate-600">12-Jan-26</div>
                    <div className="bg-white p-2 text-slate-600">Current</div>
                    <div className="bg-white p-2 text-slate-600">…</div>
                    <div className="bg-slate-50 p-2 text-slate-600">GSF Amber</div>
                    <div className="bg-slate-50 p-2 text-slate-600">09-Jan-26</div>
                    <div className="bg-slate-50 p-2 text-slate-600">Current</div>
                    <div className="bg-slate-50 p-2 text-slate-600">…</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Step 6: Upload */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-amber-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">6</div>
              <h4 className="font-bold text-slate-800">Upload the CSV to the GSF Report tool</h4>
            </div>
            <div className="ml-11 p-4 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-sm text-amber-800">
                Close this guide and use the upload area to select your saved CSV. The report is processed entirely in your
                browser — no patient data is sent to any server.
              </p>
            </div>
            {onOpenCodes && (
              <button
                onClick={onOpenCodes}
                className="ml-11 inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 hover:text-amber-800"
              >
                <ListChecks size={16} />
                Which codes does the report use?
              </button>
            )}
          </div>

        </div>

        {/* Footer */}
        <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-between">
          <p className="text-xs text-slate-400">
            This guide is for TPP SystmOne users. Data is processed locally in your browser.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors text-sm font-medium"
          >
            Close Guide
          </button>
        </div>
      </div>
    </div>
  );
};

export default GSFGuideModal;
