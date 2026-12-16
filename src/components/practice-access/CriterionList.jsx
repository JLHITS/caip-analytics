import { useCallback, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import Card from '../ui/Card';
import { CATEGORY_DEFINITIONS, CRITERIA_BY_ID, SECTION_DEFINITIONS, STATUS_LABELS } from '../../utils/practiceWebsite/criteria';
import CriterionCard from './CriterionCard';
import { Button, SectionTitle } from './shared';

const VIEWS = [
  ['all', 'Everything', () => true],
  ['fix', 'To fix', (finding) => ['inadequate', 'fail'].includes(finding.status)],
  ['improve', 'Adequate', (finding) => finding.status === 'adequate'],
  ['check', 'Needs a person', (finding) => finding.status === 'to_check'],
  ['provisional', 'Provisional', (finding) => finding.provisional],
  ['good', 'Well and Pass', (finding) => ['well', 'pass', 'found'].includes(finding.status)],
];
const OWNERS = ['Practice', 'Website supplier', 'Practice and supplier'];
const ORDER = ['well', 'adequate', 'inadequate', 'pass', 'fail', 'found', 'not_found', 'to_check', 'not_applicable'];

const groupCounts = (findings) => ORDER.map((status) => [status, findings.filter((finding) => finding.status === status).length])
  .filter(([, total]) => total).map(([status, total]) => `${total} ${STATUS_LABELS[status]}`).join(', ');

const selectClass = 'mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30';

/** Every standard, grouped by what the patient or practice is trying to do. */
export default function CriterionList({ findings, previousFindings, onRate }) {
  const [view, setView] = useState('all');
  const [section, setSection] = useState('all');
  const [owner, setOwner] = useState('all');
  // A check rated while a filter is on would otherwise vanish mid-edit.
  const [kept, setKept] = useState(() => new Set());
  const filterBy = (setter) => (value) => {
    setKept(new Set());
    setter(value);
  };
  const rate = useCallback((id, change) => {
    setKept((ids) => new Set(ids).add(id));
    onRate(id, change);
  }, [onRate]);

  const inScope = useMemo(() => findings.filter((finding) => (
    (section === 'all' || finding.section === section)
    && (owner === 'all' || CRITERIA_BY_ID[finding.id].owner === owner)
  )), [findings, section, owner]);
  const test = VIEWS.find(([id]) => id === view)[2];
  const shown = inScope.filter((finding) => test(finding) || kept.has(finding.id));
  const filtered = view !== 'all' || section !== 'all' || owner !== 'all';
  const groups = CATEGORY_DEFINITIONS
    .map((category) => ({ ...category, findings: shown.filter((finding) => finding.category === category.id) }))
    .filter((group) => group.findings.length);

  return (
    <section data-report-section="findings" aria-labelledby="findings-heading">
      <SectionTitle id="findings-heading" detail="Open any check to see what each rating means, how to test it, and to record your own rating. Your rating replaces the automatic one.">
        All checks
      </SectionTitle>

      <fieldset className="no-print rounded-xl border border-slate-200 bg-slate-50 p-4">
        <legend className="px-1 text-sm font-bold text-slate-800">Show</legend>
        <div className="flex flex-wrap gap-2">
          {VIEWS.map(([id, label, matches]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => filterBy(setView)(id)}
              className={`min-h-9 rounded-full border px-3 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${view === id ? 'border-[#005EB8] bg-[#005EB8] text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300'}`}
            >
              {label} ({inScope.filter(matches).length})
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Section
            <select value={section} onChange={(event) => filterBy(setSection)(event.target.value)} className={selectClass}>
              <option value="all">All sections</option>
              {SECTION_DEFINITIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Who can fix it
            <select value={owner} onChange={(event) => filterBy(setOwner)(event.target.value)} className={selectClass}>
              <option value="all">Anyone</option>
              {OWNERS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
      </fieldset>

      <p className="mt-3 text-sm text-slate-600" role="status">Showing {shown.length} of {findings.length} checks.</p>

      <div className="mt-3 space-y-3">
        {groups.map((group) => (
          // The key changes with the filter so that a filtered list starts open.
          <details key={`${group.id}-${filtered}`} open={filtered || undefined} className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3.5 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span>
                <h3 className="inline font-bold text-slate-900">{group.label}</h3>
                <span className="mt-0.5 block text-sm text-slate-600">{groupCounts(group.findings)}</span>
              </span>
              <ChevronDown size={18} className="shrink-0 text-slate-500 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="divide-y divide-slate-200 border-t border-slate-200">
              {group.findings.map((finding) => (
                <CriterionCard key={finding.id} finding={finding} previous={previousFindings?.get(finding.id)} onRate={rate} />
              ))}
            </ul>
          </details>
        ))}
        {!groups.length && (
          <Card className="p-6 text-center text-sm text-slate-700">
            <p>No checks match these filters.</p>
            <Button className="mt-3" onClick={() => { setKept(new Set()); setView('all'); setSection('all'); setOwner('all'); }}>Clear filters</Button>
          </Card>
        )}
      </div>
    </section>
  );
}
