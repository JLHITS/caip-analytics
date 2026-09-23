import React, { useMemo } from 'react';
import { X, Download, ListChecks, AlertTriangle, ChevronRight, Info } from 'lucide-react';
import { trackEvent } from '../../firebase/config';
import {
  GSF_REPORT,
  getGsfCodesByGroup,
  describeSearchMatch,
  findGsfCode,
  buildGsfCodesCsv,
} from '../../utils/gsfCodes';

// Groups opened by default: the ones practices ask about most
const OPEN_GROUPS = new Set(['stage', 'respect']);

const downloadCodesCsv = () => {
  const blob = new Blob([`\uFEFF${buildGsfCodesCsv()}`], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = 'GSF-Report-codes.csv';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  trackEvent('gsf_codes_downloaded');
};

const CodeChip = ({ code }) => {
  const entry = findGsfCode(code);
  return (
    <span
      title={entry?.term || 'TPP local code'}
      className="inline-block font-mono text-[11px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700"
    >
      {code}
    </span>
  );
};

const GSFCodesModal = ({ isOpen, onClose }) => {
  const groups = useMemo(() => getGsfCodesByGroup(), []);
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl max-w-5xl w-full p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors z-10"
        >
          <X size={24} />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-5 pr-8">
          <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <ListChecks className="text-amber-600" size={24} />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-800">Codes used by the GSF Report</h3>
            <p className="text-sm text-slate-500">What the SystmOne report searches for, and how each code shows in the tool</p>
          </div>
        </div>

        {/* How it works */}
        <div className="mb-6 p-4 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-200 rounded-xl">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <ul className="text-sm text-amber-900 space-y-1.5 list-disc pl-4">
              <li>
                The SystmOne report <strong className="font-mono text-xs">{GSF_REPORT.name}</strong> finds
                patients with any of the codes below (CTV3 Read codes).
              </li>
              <li>In the breakdown CSV each row is one coded entry. The tool reads the <strong>Read code</strong> column row by row and each code fills a column.</li>
              <li>Where a patient has more than one code for the same thing, the most recent (by <strong>Event date</strong>) wins.</li>
            </ul>
            <button
              onClick={downloadCodesCsv}
              className="flex-shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors font-medium text-sm shadow-sm"
            >
              <Download size={16} />
              Download code list (CSV)
            </button>
          </div>
        </div>

        {/* Things to check */}
        <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl">
          <h4 className="font-bold text-amber-800 mb-2 flex items-center gap-2 text-sm">
            <AlertTriangle size={16} />
            Worth checking against your own EPaCCS coding
          </h4>
          <ul className="text-sm text-amber-900 space-y-2 list-disc pl-4">
            <li>
              <strong>GSF stage (RAG):</strong> the stage codes (<span className="font-mono text-xs">XaZb7, XaZbA, XaZbD, XaZbE</span>) are
              not named in the search. They only come through if SystmOne files them under
              <span className="font-mono text-xs"> XaJv2</span> &ldquo;On gold standards palliative care framework&rdquo;, which the
              search includes with its child codes. If stages are missing, add those four codes to the report&rsquo;s coded entries search.
            </li>
            <li>
              <strong>ReSPECT:</strong> there is no ReSPECT Read code in CTV3. The report finds scanned ReSPECT forms through the
              &ldquo;GSF Info - ReSPECT Letter Scanned&rdquo; linked report, which looks for letter type ID 288466. Check that this matches
              the letter type your practice files ReSPECT forms under, and tick a field for it in the breakdown.
            </li>
            <li>
              <strong>Y codes</strong> (e.g. <span className="font-mono text-xs">YA477</span>) are TPP local codes. TPP does not publish
              their descriptions, so check them in SystmOne.
            </li>
            <li>
              The report definition also carries date settings (730 days and 90 days). If older codes are not coming through,
              check the date ranges on the report in SystmOne.
            </li>
          </ul>
        </div>

        {/* Codes named in the search */}
        <div className="mb-6">
          <h4 className="font-bold text-slate-800 mb-3">Codes named in the SystmOne search</h4>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-xs font-semibold text-slate-600 mb-2">Matched exactly ({GSF_REPORT.exactCodes.length})</p>
              <div className="flex flex-wrap gap-1">
                {GSF_REPORT.exactCodes.map((code) => <CodeChip key={code} code={code} />)}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-xs font-semibold text-slate-600 mb-2">Matched with all their child codes ({GSF_REPORT.withChildCodes.length})</p>
              <div className="flex flex-wrap gap-1">
                {GSF_REPORT.withChildCodes.map((code) => <CodeChip key={code} code={code} />)}
              </div>
            </div>
          </div>
        </div>

        {/* Linked reports */}
        <div className="mb-6">
          <h4 className="font-bold text-slate-800 mb-1">Linked reports</h4>
          <p className="text-xs text-slate-500 mb-3">
            These appear in the breakdown tree. Tick a field under each one (the guide uses Strategic Reporting ID and Patient ID) so the column reaches the CSV.
          </p>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Linked report</th>
                  <th className="px-3 py-2 text-left font-semibold">What it finds</th>
                  <th className="px-3 py-2 text-left font-semibold">Tool column</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {GSF_REPORT.childReports.map((child) => (
                  <tr key={child.name}>
                    <td className="px-3 py-2 text-slate-700 font-medium">{child.name}</td>
                    <td className="px-3 py-2 text-slate-600">{child.finds}</td>
                    <td className="px-3 py-2 text-slate-600">{child.column}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Column by column */}
        <div>
          <h4 className="font-bold text-slate-800 mb-1">Column by column</h4>
          <p className="text-xs text-slate-500 mb-3">Every code the tool reads, grouped by the column it fills. Click a heading to expand it.</p>
          <div className="space-y-2">
            {groups.map((group) => (
              <details key={group.id} open={OPEN_GROUPS.has(group.id)} className="group border border-slate-200 rounded-lg overflow-hidden">
                <summary className="flex items-start gap-2 px-3 py-2.5 bg-slate-50 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-slate-100">
                  <ChevronRight size={16} className="text-amber-500 mt-0.5 flex-shrink-0 transition-transform group-open:rotate-90" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">
                      {group.column}
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        {group.codes.length > 0 ? `${group.codes.length} code${group.codes.length !== 1 ? 's' : ''}` : 'linked report'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">{group.rule}</p>
                  </div>
                </summary>
                {group.codes.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-3 py-1.5 text-left font-semibold w-20">Code</th>
                          <th className="px-3 py-1.5 text-left font-semibold">Description</th>
                          <th className="px-3 py-1.5 text-left font-semibold">In the SystmOne search</th>
                          <th className="px-3 py-1.5 text-left font-semibold">Shows in the tool</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.codes.map((entry) => (
                          <tr key={entry.code}>
                            <td className="px-3 py-1.5 font-mono text-slate-800 whitespace-nowrap">{entry.code}</td>
                            <td className="px-3 py-1.5 text-slate-700">{entry.term || <span className="italic text-slate-400">TPP local code - check in SystmOne</span>}</td>
                            <td className="px-3 py-1.5 text-slate-600">{describeSearchMatch(entry)}</td>
                            <td className="px-3 py-1.5 text-slate-600">{entry.shows}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </details>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-6 pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-slate-400 flex items-start gap-1.5">
            <Info size={14} className="flex-shrink-0 mt-px" />
            Descriptions are CTV3 terms. The tool also accepts the equivalent SNOMED CT concept IDs, and reads the description of any code it does not know.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors text-sm font-medium flex-shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default GSFCodesModal;
