import { ArrowLeft, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import Card from '../ui/Card';

const hasWorkUnitProgress = (stage) => (
  Number.isFinite(Number(stage?.completed))
  && Number.isFinite(Number(stage?.total))
  && Number(stage.total) > 0
);

export default function InspectionProgress({ stages = [], onCancel, onExit }) {
  const currentStage = stages.find((stage) => stage.status === 'current') || stages.at(-1);

  return (
    <div className="min-h-[58vh] flex items-center justify-center py-8">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {currentStage?.label || 'Starting inspection'}. {currentStage?.message || ''}
      </div>

      <Card className="w-full max-w-xl p-6 sm:p-8" aria-busy="true">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Loader2 size={20} className="animate-spin" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900">Inspecting the practice website</h1>
            <p className="mt-1 text-sm text-slate-500">
              This can take a few minutes. You can leave the address alone while the checks run.
            </p>
          </div>
        </div>

        <ol className="mt-6 space-y-2" aria-label="Inspection progress">
          {stages.map((stage) => {
            const done = stage.status === 'done';
            const current = stage.status === 'current';
            const showUnits = hasWorkUnitProgress(stage);
            const completed = showUnits ? Math.max(0, Number(stage.completed)) : 0;
            const total = showUnits ? Math.max(1, Number(stage.total)) : 1;
            const percentage = showUnits ? Math.min(100, Math.round((completed / total) * 100)) : null;

            return (
              <li
                key={stage.id}
                className={`rounded-xl border px-3.5 py-3 transition-colors ${
                  current
                    ? 'border-blue-200 bg-blue-50/70'
                    : done
                      ? 'border-emerald-100 bg-emerald-50/40'
                      : 'border-slate-100 bg-slate-50/60'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {done ? (
                      <CheckCircle2 size={18} className="text-emerald-600" aria-hidden="true" />
                    ) : current ? (
                      <Loader2 size={18} className="text-blue-600 animate-spin" aria-hidden="true" />
                    ) : (
                      <Circle size={18} className="text-slate-300" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className={`text-sm font-semibold ${current ? 'text-blue-900' : done ? 'text-emerald-900' : 'text-slate-500'}`}>
                        {stage.label}
                      </p>
                      <span className={`text-xs font-semibold shrink-0 ${current ? 'text-blue-700' : done ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {done ? 'Done' : current ? (showUnits ? `${completed} of ${total}` : 'In progress') : 'Pending'}
                      </span>
                    </div>
                    {stage.message && (
                      <p className={`mt-0.5 text-xs leading-relaxed ${current ? 'text-blue-700' : 'text-slate-500'}`}>
                        {stage.message}
                      </p>
                    )}
                    {current && showUnits && (
                      <div className="mt-2">
                        <div
                          className="h-1.5 overflow-hidden rounded-full bg-blue-100"
                          role="progressbar"
                          aria-label={`${stage.label} progress`}
                          aria-valuemin="0"
                          aria-valuemax={total}
                          aria-valuenow={Math.min(completed, total)}
                        >
                          <div
                            className="h-full rounded-full bg-blue-600 transition-[width] duration-300"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Cancel inspection
          </button>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              Return to tools
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
