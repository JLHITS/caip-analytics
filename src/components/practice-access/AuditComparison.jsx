import { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import Card from '../ui/Card';
import { formatDate } from '../../utils/practiceWebsite/exports';
import { Button, SectionTitle, StatusBadge } from './shared';

function Changes({ title, changes, empty }) {
  return (
    <div>
      <h3 className="font-bold text-slate-900">{title} ({changes.length})</h3>
      {!changes.length && <p className="mt-1 text-sm text-slate-600">{empty}</p>}
      <ul className="mt-2 divide-y divide-slate-200">
        {changes.map((change) => (
          <li key={change.id} className="py-3">
            <p className="font-semibold text-slate-900">{change.checkName}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <StatusBadge status={change.from} /><span>to</span><StatusBadge status={change.to} />
              {change.checked && <span>Rated by a person in at least one audit</span>}
            </p>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-700">{change.evidence}</p>
            {change.previousNote && <p className="mt-1 text-sm text-slate-700"><strong>Last time’s note:</strong> {change.previousNote}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What has changed since an earlier audit of the same website. */
export default function AuditComparison({ comparison, previous, earlier, onChoose, onOpenFile }) {
  const fileRef = useRef(null);
  const [error, setError] = useState('');

  const openFile = async (event) => {
    const [file] = event.target.files || [];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      onOpenFile(await file.text());
    } catch (problem) {
      setError(problem?.message || 'That file could not be read.');
    }
  };

  const before = comparison?.before.usability;
  const after = comparison?.after.usability;
  return (
    <section data-report-section="comparison" aria-labelledby="comparison-heading">
      <SectionTitle id="comparison-heading" detail={previous ? null : 'This is the first audit of this website saved in this browser. After the next one, the changes will be listed here. If someone else has an earlier audit, open the JSON file they exported.'}>
        Changes since the last audit
      </SectionTitle>
      <Card className="space-y-5 p-5">
        <div className="no-print flex flex-wrap items-end gap-3">
          {earlier.length > 0 && (
            <label className="text-sm font-semibold text-slate-700">
              Compare with
              <select
                value={earlier.some((entry) => entry.id === previous?.id) ? previous.id : ''}
                onChange={(event) => onChoose(event.target.value)}
                className="mt-1 block min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {!earlier.some((entry) => entry.id === previous?.id) && <option value="">{previous ? 'Audit from a file' : 'Choose an audit'}</option>}
                {earlier.map((entry) => <option key={entry.id} value={entry.id}>{formatDate(entry.inspectedAt, { time: true })}</option>)}
              </select>
            </label>
          )}
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={openFile} className="sr-only" tabIndex={-1} aria-label="Earlier audit file" />
          <Button icon={FileUp} onClick={() => fileRef.current?.click()}>Open an earlier audit file</Button>
        </div>
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}

        {comparison && (
          <>
            {!comparison.samePractice && (
              <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">These two audits are for different practices. Check you opened the right file.</p>
            )}
            {!comparison.sameRules && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">The inspector’s rules have been updated since the earlier audit, so some changes may come from the rules and not the website.</p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Results of the two audits</caption>
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-600">
                    <th scope="col" className="py-2 pr-1 align-bottom text-xs font-semibold sm:pr-3 sm:text-sm">Audit</th>
                    <th scope="col" className="px-1 py-2 text-right align-bottom text-xs font-semibold sm:px-2 sm:text-sm">Well</th>
                    <th scope="col" className="px-1 py-2 text-right align-bottom text-xs font-semibold sm:px-2 sm:text-sm">Adequate</th>
                    <th scope="col" className="px-1 py-2 text-right align-bottom text-xs font-semibold sm:px-2 sm:text-sm">Inadequate</th>
                    <th scope="col" className="px-1 py-2 text-right align-bottom text-xs font-semibold sm:px-2 sm:text-sm">Progress score (of 100)</th>
                  </tr>
                </thead>
                <tbody>
                  {[[formatDate(previous.report.inspectedAt), before, comparison.before], ['This audit', after, comparison.after]].map(([label, counts, summary]) => (
                    <tr key={label} className="border-b border-slate-100">
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-slate-800">{label}</th>
                      <td className="px-1 py-2 text-right tabular-nums sm:px-2">{counts.well}</td>
                      <td className="px-1 py-2 text-right tabular-nums sm:px-2">{counts.adequate}</td>
                      <td className="px-1 py-2 text-right tabular-nums sm:px-2">{counts.inadequate}</td>
                      <td className="px-1 py-2 text-right tabular-nums sm:px-2">{summary.overallScore ?? 'Not scored'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-slate-700">{comparison.same.length} checks did not change.{comparison.notComparable.length > 0 && ` ${comparison.notComparable.length} could not be compared because one of the audits has no rating for them.`}</p>
            <div className="grid gap-6 lg:grid-cols-2">
              <Changes title="Improved" changes={comparison.improved} empty="Nothing has improved yet." />
              <Changes title="Got worse" changes={comparison.worse} empty="Nothing has got worse." />
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
