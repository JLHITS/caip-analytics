import { Plus, Trash2 } from 'lucide-react';
import Card from '../ui/Card';
import { PRIORITY_STATUSES, REVIEW_LIMITS } from '../../utils/practiceWebsite/review';
import { SavedText } from './CriterionCard';
import { Button, SectionTitle } from './shared';

const fieldClass = 'mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30';

const newPriority = () => ({ id: `priority-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, title: '', status: 'not_started' });

/** Who reviewed the site and how, and anything the practice or ICB wants to track beside NHS England's list. */
export default function ReviewDetails({ review, onChange }) {
  const setPriorities = (change) => onChange((current) => ({ ...current, priorities: change(current.priorities) }));
  const setPriority = (id, change) => setPriorities((items) => items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  return (
    <section data-report-section="review" aria-labelledby="review-heading">
      <SectionTitle id="review-heading" detail="These details appear on the exported report. They stay in this browser unless you export them.">Your review</SectionTitle>
      <Card className="space-y-6 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Reviewed by
            <SavedText type="text" autoComplete="off" maxLength={REVIEW_LIMITS.detail} value={review.reviewer} onSave={(reviewer) => onChange((current) => ({ ...current, reviewer }))} className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Website supplier or template
            <SavedText type="text" autoComplete="off" maxLength={REVIEW_LIMITS.detail} value={review.supplier} onSave={(supplier) => onChange((current) => ({ ...current, supplier }))} className={fieldClass} />
          </label>
        </div>
        <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
          <input type="checkbox" checked={review.testedOnPhone} onChange={(event) => onChange((current) => ({ ...current, testedOnPhone: event.target.checked }))} className="h-4 w-4 accent-[#005EB8]" />
          I checked the site on a phone, as NHS England advises
        </label>

        <div className="border-t border-slate-200 pt-5">
          <h3 className="font-bold text-slate-900">Local priorities</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">Add anything your practice, PCN or ICB wants to track. Unfinished priorities carry over to the next audit.</p>
          <ul className="mt-3 space-y-2">
            {review.priorities.map((item, index) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2">
                <SavedText type="text" aria-label={`Local priority ${index + 1}`} maxLength={REVIEW_LIMITS.priority} value={item.title} onSave={(title) => setPriority(item.id, { title })} className={`${fieldClass} mt-0 min-w-0 flex-1 basis-56`} />
                <select aria-label={`Status of local priority ${index + 1}`} value={item.status} onChange={(event) => setPriority(item.id, { status: event.target.value })} className={`${fieldClass} mt-0 w-auto`}>
                  {Object.entries(PRIORITY_STATUSES).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
                </select>
                <Button quiet icon={Trash2} onClick={() => setPriorities((items) => items.filter((other) => other.id !== item.id))} aria-label={`Remove local priority ${index + 1}`} />
              </li>
            ))}
          </ul>
          <Button icon={Plus} className="no-print mt-3" disabled={review.priorities.length >= REVIEW_LIMITS.priorities} onClick={() => setPriorities((items) => [...items, newPriority()])}>Add a priority</Button>
        </div>
      </Card>
    </section>
  );
}
