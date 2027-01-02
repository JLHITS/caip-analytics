import { COMPLETION_WINDOW_LABELS } from '../../utils/caipSchedule';
import { formatNumber } from './portal/format';
import { Notice, Panel, Stat, Stats, Status } from './portal/ui';

const origin = (source) => (source === 'default' ? 'built-in default' : `from ${source}`);

/** The AI model and settings in force. They are set as environment variables. */
export default function AiModelCard({ ai }) {
  const { onDemand, scheduled } = ai;
  return (
    <Panel
      title="AI model"
      intro="Set with environment variables in Vercel, and used from the next deployment."
      actions={(
        <Status tone={ai.apiKeyConfigured ? 'success' : 'error'}>{ai.apiKeyConfigured ? 'OPENAI_KEY is set' : 'OPENAI_KEY is missing'}</Status>
      )}
    >
      <Stats>
        <Stat
          label="Generate button" value={onDemand.model}
          detail={(
            <>
              Model {origin(onDemand.modelSource)}. Reasoning effort {onDemand.reasoningEffort} ({origin(onDemand.reasoningSource)}).
              {' '}Up to {formatNumber(onDemand.maxOutputTokens)} output tokens.
            </>
          )}
        />
        <Stat
          label="Monthly runs" value={scheduled.model}
          detail={(
            <>
              Model {origin(scheduled.modelSource)}. Written in the background. Time allowed:
              {' '}{COMPLETION_WINDOW_LABELS[scheduled.completionWindow] || scheduled.completionWindow}.
            </>
          )}
        />
      </Stats>
      {!scheduled.windowSupported && (
        <div className="mt-4">
          <Notice tone="warning" title="Monthly runs may cost the full price.">
            OpenAI lists the discounted windows only for GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra and GPT-6 Luna. If it refuses
            this model, runs fall back to the background at full price.
          </Notice>
        </div>
      )}
    </Panel>
  );
}
