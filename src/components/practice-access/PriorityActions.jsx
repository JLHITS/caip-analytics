import { useState } from 'react';
import Card from '../ui/Card';
import { CRITERIA_BY_ID } from '../../utils/practiceWebsite/criteria';
import { Button, PageLink, SectionTitle, StatusBadge } from './shared';

const FIRST = 5;

/** What to fix, most important first, with who is able to fix it. */
export default function PriorityActions({ priorities }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? priorities : priorities.slice(0, FIRST);
  return (
    <section data-report-section="actions" aria-labelledby="priority-actions-heading">
      <SectionTitle id="priority-actions-heading" detail="Critical faults come first, then Inadequate patient priorities, as NHS England advises, then the rest by importance.">
        What to fix first
      </SectionTitle>
      {!priorities.length && <Card className="text-sm text-slate-700">Nothing is rated Inadequate or Fail.</Card>}
      {priorities.length > 0 && (
        <Card>
          <ol className="divide-y divide-slate-200">
            {shown.map((finding, index) => {
              const criterion = CRITERIA_BY_ID[finding.id];
              return (
                <li key={finding.id} className="flex gap-3 py-5 first:pt-0 last:pb-0">
                  <span className="min-w-5 shrink-0 font-bold tabular-nums text-slate-500" aria-hidden="true">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-900">{criterion.title}</h3>
                      <StatusBadge status={finding.status} provisional={finding.provisional} />
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{criterion.action}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{finding.evidence}</p>
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                      <span>Who can fix it: <strong className="font-semibold text-slate-800">{criterion.owner}</strong></span>
                      <PageLink url={finding.pageUrl} />
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      )}
      {priorities.length > FIRST && (
        <Button className="mt-3" onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>
          {showAll ? `Show the first ${FIRST} only` : `Show all ${priorities.length}`}
        </Button>
      )}
    </section>
  );
}
