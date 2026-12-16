import { Globe2, RefreshCw, ShieldCheck } from 'lucide-react';
import Card from '../ui/Card';
import { STATUS_LABELS } from '../../utils/practiceWebsite/criteria';
import { MINIMUM_RATED_ITEMS } from '../../utils/practiceWebsite/scoring';
import { formatDate } from '../../utils/practiceWebsite/exports';
import { STATUS_TONES } from './statusTones';
import { Button, PageLink, StatusBadge } from './shared';

const RATINGS = ['well', 'adequate', 'inadequate', 'to_check'];

function RatingBar({ counts }) {
  const shown = RATINGS.filter((status) => counts[status] > 0);
  return (
    <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
      {shown.map((status) => (
        <div key={status} className={STATUS_TONES[status].bar} style={{ flexGrow: counts[status], flexBasis: 0 }} />
      ))}
    </div>
  );
}

const TALLIES = [
  ['compliance', 'Compliance requirements', 'NHS England rows 71 to 104'],
  ['contract', 'Newer contract requirements', 'Since NHS England’s tool came out'],
  ['technical', 'Links, safety and accessibility code', 'CAIP’s own checks'],
];

/** The practice, when it was inspected, and the result in NHS England's own terms. */
export default function ReportHeadline({ report, summary, waiting, provisional, onFreshCheck }) {
  const practice = report.validation?.practice || {};
  const { usability } = summary;
  return (
    <Card data-report-section="summary" className="p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-500">Website audit</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{practice.name || 'Practice website'}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            {practice.odsCode && <span>ODS code <strong className="text-slate-800">{practice.odsCode}</strong></span>}
            <span className="inline-flex min-w-0 items-center gap-1"><Globe2 size={14} aria-hidden="true" /><PageLink url={report.normalizedUrl || report.submittedUrl} /></span>
            <span className="inline-flex items-center gap-1"><ShieldCheck size={14} aria-hidden="true" />{report.validation?.label || 'Likely GP practice'}</span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Inspected {formatDate(report.inspectedAt, { time: true })}. {report.pages?.succeeded ?? 0} pages read.
            {report.cached && ' This is a recent result, not a new inspection.'}
          </p>
        </div>
        <Button icon={RefreshCw} onClick={onFreshCheck} className="no-print shrink-0">Run a fresh check</Button>
      </div>

      <div className="mt-6 border-t border-slate-200 pt-5">
        <h2 className="font-bold text-slate-900">NHS England’s {usability.total} usability standards</h2>
        <div className="mt-3"><RatingBar counts={usability} /></div>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {RATINGS.map((status) => (
            <div key={status} className="flex flex-col-reverse gap-1">
              <dt><StatusBadge status={status} /></dt>
              <dd className="text-3xl font-bold tabular-nums text-slate-900">{usability[status]}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Ratings for patient and practice priorities</caption>
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th scope="col" className="py-2 pr-1 text-left align-bottom text-xs font-semibold sm:pr-3 sm:text-sm">Priority group</th>
                {RATINGS.map((status) => <th key={status} scope="col" className="px-1 py-2 text-right align-bottom text-xs font-semibold sm:px-2 sm:text-sm">{STATUS_LABELS[status]}</th>)}
              </tr>
            </thead>
            <tbody>
              {[['patient', 'Patient priorities'], ['practice', 'Practice priorities']].map(([id, label]) => (
                <tr key={id} className="border-b border-slate-100">
                  <th scope="row" className="py-2 pr-1 text-left font-medium text-slate-800 sm:pr-3">{label}</th>
                  {RATINGS.map((status) => <td key={status} className="px-1 py-2 text-right tabular-nums text-slate-800 sm:px-2">{summary[id][status]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(waiting > 0 || provisional > 0) && (
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-600">
            {waiting > 0 && `${waiting} ${waiting === 1 ? 'check needs' : 'checks need'} a person to look. `}
            {provisional > 0 && `${provisional} automatic ratings are provisional: read the evidence and change any you disagree with.`}
          </p>
        )}
      </div>

      <dl className="mt-5 grid gap-x-6 gap-y-4 border-t border-slate-200 pt-5 sm:grid-cols-2 lg:grid-cols-4">
        {TALLIES.map(([id, label, detail]) => (
          <div key={id}>
            <dt className="text-sm font-semibold text-slate-800">{label}</dt>
            <dd className="mt-1 text-sm text-slate-700">
              <strong className="text-lg tabular-nums text-slate-900">{summary[id].fail}</strong> failed, {summary[id].pass} passed
              {summary[id].to_check > 0 && `, ${summary[id].to_check} to check`}
              <span className="mt-0.5 block text-xs text-slate-500">{detail}</span>
            </dd>
          </div>
        ))}
        <div>
          <dt className="text-sm font-semibold text-slate-800">Progress score</dt>
          <dd className="mt-1 text-sm text-slate-700">
            {summary.overallScore == null ? (
              <>Not scored yet. At least {MINIMUM_RATED_ITEMS} of the {usability.total} standards need a rating.</>
            ) : (
              <><strong className="text-lg tabular-nums text-slate-900">{summary.overallScore}</strong> out of 100. {summary.scoreBand}.</>
            )}
            <span className="mt-0.5 block text-xs text-slate-500">CAIP’s own score, for tracking this site over time. NHS England does not score websites.</span>
          </dd>
        </div>
      </dl>
    </Card>
  );
}
