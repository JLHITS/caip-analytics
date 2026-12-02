import React from 'react';
import { AlertTriangle, Cpu } from 'lucide-react';

import { COMPLETION_WINDOW_LABELS as WINDOW_LABELS } from '../../utils/caipSchedule';

const formatNumber = value => Number(value || 0).toLocaleString('en-GB');

const sourceLabel = source => (source === 'default' ? 'built-in default' : source);

/** The AI model and settings in force, read from the server's environment. */
export default function AiModelCard({ config }) {
  if (!config) return null;
  const { onDemand, scheduled } = config;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Cpu size={15} className="text-purple-600" aria-hidden="true" />
          AI model for CAIP Analyses
        </p>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${config.apiKeyConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
          {config.apiKeyConfigured ? 'OPENAI_KEY set' : 'OPENAI_KEY missing'}
        </span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">On demand (Generate button)</p>
          <p className="mt-1 font-mono text-base font-semibold text-slate-900" data-testid="ai-model-on-demand">{onDemand.model}</p>
          <p className="text-xs text-slate-500">from {sourceLabel(onDemand.modelSource)}</p>
          <p className="mt-2 text-xs text-slate-600">
            Reasoning <strong>{onDemand.reasoningEffort}</strong> ({sourceLabel(onDemand.reasoningSource)}) · Max output {formatNumber(onDemand.maxOutputTokens)} tokens
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Monthly scheduled runs</p>
          <p className="mt-1 font-mono text-base font-semibold text-slate-900">{scheduled.model}</p>
          <p className="text-xs text-slate-500">from {sourceLabel(scheduled.modelSource)}</p>
          <p className="mt-2 text-xs text-slate-600">
            Background mode · window <strong>{WINDOW_LABELS[scheduled.completionWindow] || scheduled.completionWindow}</strong>
          </p>
          {!scheduled.windowSupported && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              OpenAI lists the discounted windows only for GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra and GPT-6 Luna.
              If this model is refused, runs fall back to standard background priority at full price.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
