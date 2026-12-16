import { memo, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CRITERIA_BY_ID, SCALE_STATUSES, STATUS_LABELS } from '../../utils/practiceWebsite/criteria';
import { REVIEW_LIMITS } from '../../utils/practiceWebsite/review';
import { PageLink, StatusBadge } from './shared';

const SAVE_DELAY_MS = 400;

/** A text box that saves shortly after typing stops, and when it is left. */
export function SavedText({ value, onSave, multiline = false, ...props }) {
  const [draft, setDraft] = useState(value);
  const saved = useRef(value);
  const latest = useRef({ draft: value, onSave });

  useEffect(() => { latest.current = { draft, onSave }; });
  const save = () => {
    const current = latest.current;
    if (current.draft === saved.current) return;
    saved.current = current.draft;
    current.onSave(current.draft);
  };
  useEffect(() => {
    const timer = window.setTimeout(save, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);
  useEffect(() => save, []);

  const Field = multiline ? 'textarea' : 'input';
  return <Field {...props} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={save} />;
}

function Standards({ criterion }) {
  const rows = SCALE_STATUSES[criterion.scale]
    .map((status) => [status, criterion[status === 'not_found' ? 'notFound' : status]]).filter(([, text]) => text);
  if (!rows.length) return null;
  return (
    <dl className="space-y-2">
      {rows.map(([status, text]) => (
        <div key={status} className="gap-3 sm:flex">
          <dt className="w-28 shrink-0"><StatusBadge status={status} /></dt>
          <dd className="mt-1 text-sm leading-relaxed text-slate-700 sm:mt-0">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Review({ finding, criterion, previous, onRate }) {
  const name = `rating-${finding.id}`;
  const options = [...SCALE_STATUSES[criterion.scale], 'not_applicable'];
  const choices = [['', finding.automaticStatus === 'to_check' ? 'Not rated yet' : `Keep automatic (${STATUS_LABELS[finding.automaticStatus]})`],
    ...options.map((status) => [status, STATUS_LABELS[status]])];
  const chosen = finding.reviewed ? finding.status : '';
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
      {previous && (
        <p className="mb-3 text-sm leading-relaxed text-slate-700">
          Last time: <strong>{STATUS_LABELS[previous.status]}</strong>{previous.reviewed ? ', rated by a person' : ', rated automatically'}.
          {previous.note && <> Note: “{previous.note}”</>}
        </p>
      )}
      <fieldset>
        <legend className="text-sm font-bold text-slate-900">Your rating</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {choices.map(([status, label]) => (
            <label
              key={status || 'automatic'}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 has-[:checked]:border-[#005EB8] has-[:checked]:bg-blue-50 has-[:checked]:text-blue-950 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-600"
            >
              <input type="radio" name={name} value={status} checked={chosen === status} onChange={() => onRate(finding.id, { status })} className="h-4 w-4 accent-[#005EB8]" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor={`note-${finding.id}`} className="mt-3 block text-sm font-bold text-slate-900">Note</label>
      <SavedText
        multiline
        id={`note-${finding.id}`}
        rows={2}
        maxLength={REVIEW_LIMITS.note}
        value={finding.note}
        onSave={(note) => onRate(finding.id, { note })}
        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
      />
    </div>
  );
}

/** One standard: what was found, what good looks like, and a person's own rating. */
function CriterionCard({ finding, previous, onRate }) {
  const [open, setOpen] = useState(false);
  const criterion = CRITERIA_BY_ID[finding.id];
  const panelId = `criterion-${finding.id}`;
  const number = criterion.item || criterion.row;
  const actionable = ['inadequate', 'adequate', 'fail'].includes(finding.status);
  return (
    <li className="p-4 sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h4 className="font-semibold text-slate-900">
            {number && <span className="mr-1.5 font-normal tabular-nums text-slate-500"><span className="sr-only">NHS England item </span>{number}</span>}
            {criterion.title}
          </h4>
          <p className="mt-1 break-words text-sm leading-relaxed text-slate-700">{finding.evidence}</p>
          <PageLink url={finding.pageUrl} className="mt-1 text-sm" />
          {finding.note && !open && <p className="mt-1 text-sm text-slate-700"><strong>Note:</strong> {finding.note}</p>}
        </div>
        <div className="flex shrink-0 flex-row flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <StatusBadge status={finding.status} provisional={finding.provisional} />
          {finding.reviewed && <span className="text-xs font-semibold text-slate-600">Rated by you</span>}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="no-print mt-2 inline-flex min-h-8 items-center gap-1 rounded text-sm font-semibold text-blue-700 hover:text-blue-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        <ChevronDown size={15} className={open ? 'rotate-180' : ''} aria-hidden="true" />
        {open ? 'Hide details' : finding.status === 'to_check' ? 'Check and rate' : 'Details and your rating'}
        <span className="sr-only"> for {criterion.title}</span>
      </button>

      {open && (
        <div id={panelId} className="mt-3 space-y-4">
          {criterion.why && <p className="text-sm leading-relaxed text-slate-700">{criterion.why}</p>}
          <Standards criterion={criterion} />
          {criterion.howToCheck && <p className="text-sm leading-relaxed text-slate-700"><strong className="text-slate-900">How to check:</strong> {criterion.howToCheck}</p>}
          {actionable && criterion.action && (
            <p className="text-sm leading-relaxed text-slate-700"><strong className="text-slate-900">What to do:</strong> {criterion.action} Who can fix it: {criterion.owner}.</p>
          )}
          {criterion.sourceUrl && <PageLink url={criterion.sourceUrl} className="text-sm">Read the guidance</PageLink>}
          <Review finding={finding} criterion={criterion} previous={previous} onRate={onRate} />
        </div>
      )}
    </li>
  );
}

export default memo(CriterionCard);
