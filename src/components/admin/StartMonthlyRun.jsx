import { useState } from 'react';
import { Archive, Play } from 'lucide-react';
import { COMPLETION_WINDOW_LABELS } from '../../utils/caipSchedule';
import { formatNumber } from './portal/format';
import { Button, Notice, Panel, Stat, Stats } from './portal/ui';
import { useChange } from './useCaipAdmin.js';

const DEFAULT_POPULAR_COUNT = 25;
const MAX_POPULAR_COUNT = 500;
const NAMES_SHOWN = 6;

const analyses = (count) => `${formatNumber(count)} ${count === 1 ? 'analysis' : 'analyses'}`;

/** What confirming a month does, what to check first, and how many extra practices to prepare. */
function ConfirmForm({ data, again, busy, onStart, onCancel }) {
  const { ai, latestMonth, practices, mostViewed, runs } = data;
  const [checkedLive, setCheckedLive] = useState(false);
  const [replace, setReplace] = useState(false);
  const [popularCount, setPopularCount] = useState(runs[0]?.popularRequested ?? DEFAULT_POPULAR_COUNT);

  const followed = new Set(practices.map(({ odsCode }) => odsCode));
  const extra = mostViewed.slice(0, popularCount).filter(({ odsCode }) => !followed.has(odsCode));
  const subscribers = practices.reduce((total, practice) => total + practice.subscribers.length, 0);
  const ready = ai.apiKeyConfigured && checkedLive && (!again || replace);

  const chooseCount = (event) => {
    const count = Math.floor(Number(event.target.value)) || 0;
    setPopularCount(Math.max(0, Math.min(MAX_POPULAR_COUNT, count)));
  };

  return (
    <form
      className="grid gap-4" aria-label={`Confirm ${latestMonth}`}
      onSubmit={(event) => { event.preventDefault(); onStart({ month: latestMonth, force: again, popularCount }); }}
    >
      <div>
        <strong>This will:</strong>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Archive the saved analyses of earlier months, so that every practice gets one written from {latestMonth} data and can still read last month’s.</li>
          <li>
            Queue {formatNumber(practices.length)} scheduled {practices.length === 1 ? 'practice or PCN' : 'practices and PCNs'}, and
            {' '}{formatNumber(extra.length)} of the most viewed, to be written by {ai.scheduled.model} in the background.
            Time allowed: {COMPLETION_WINDOW_LABELS[ai.scheduled.completionWindow] || ai.scheduled.completionWindow}.
          </li>
          <li>
            {again
              ? `Write every one of them again, even those already written from ${latestMonth} data.`
              : `Send any ${latestMonth} analysis that a practice has already generated, rather than pay for it again.`}
          </li>
          <li>
            Email {subscribers === 1 ? 'the subscriber' : `the ${formatNumber(subscribers)} subscribers`} as each analysis is ready,
            and email you a summary at the end. Most-viewed practices are prepared but not emailed.
          </li>
        </ol>
      </div>
      <div className="ap-field">
        <label htmlFor="most-viewed-count">Most-viewed practices to prepare as well</label>
        <input id="most-viewed-count" type="number" min={0} max={MAX_POPULAR_COUNT} style={{ maxWidth: 120 }} value={popularCount} onChange={chooseCount} />
        <small>
          From the practices opened most in the last 60 days, so that most visitors find an analysis waiting.
          {' '}Adds {formatNumber(extra.length)} not already scheduled
          {extra.length > 0 && `: ${extra.slice(0, NAMES_SHOWN).map(({ practiceName }) => practiceName).join(', ')}`}
          {extra.length > NAMES_SHOWN && ` and ${formatNumber(extra.length - NAMES_SHOWN)} more`}.
        </small>
      </div>
      <label className="ap-check">
        <input type="checkbox" checked={checkedLive} onChange={(event) => setCheckedLive(event.target.checked)} />
        I’ve checked that the {latestMonth} data is live and correct on CAIP.
      </label>
      {again && (
        <label className="ap-check">
          <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
          Run again: stop the {latestMonth} run there is, write every analysis afresh and email everyone again.
        </label>
      )}
      {!ai.apiKeyConfigured && <Notice tone="error">OPENAI_KEY is not set, so nothing can be generated.</Notice>}
      <div className="ap-actions">
        <Button type="submit" kind="primary" icon={Archive} busy={busy} disabled={!ready}>
          Archive and prepare {analyses(practices.length + extra.length)}
        </Button>
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

/** The live data month, whether its analyses have been run, and running them. */
export default function StartMonthlyRun({ data, reload, onStarted }) {
  const [open, setOpen] = useState(false);
  const { busy, message, change } = useChange(reload);
  const { latestMonth, latestMonthProblem, practices, runs, savedAnalyses } = data;
  const run = runs[0];
  const confirmed = Boolean(latestMonth) && run?.month === latestMonth && ['running', 'completed'].includes(run.status);

  const start = async (request) => {
    const started = await change('start', { action: 'start-run', ...request }, ({ run: { archivedAnalyses, practiceCount } }) => (
      `Archived ${analyses(archivedAnalyses)} and queued ${formatNumber(practiceCount)}. Each is emailed as soon as it is ready, and progress is checked every 15 minutes.`
    ));
    if (started) {
      setOpen(false);
      onStarted();
    }
  };

  return (
    <Panel>
      <div className="grid gap-5">
        <Stats>
          <Stat label="Live data month" value={latestMonth ?? '–'} />
          <Stat label="Scheduled practices and PCNs" value={formatNumber(practices.length)} />
          <Stat label="Subscribers" value={formatNumber(practices.reduce((total, practice) => total + practice.subscribers.length, 0))} />
          <Stat label="Saved analyses" value={formatNumber(savedAnalyses)} />
        </Stats>
        {!latestMonth && <Notice tone="warning" title="The site’s newest data month could not be read.">{latestMonthProblem}</Notice>}
        {confirmed && (
          <Notice tone="success" title={`${latestMonth} is confirmed, and its analyses are ${run.status === 'running' ? 'in progress' : 'finished'}.`}>
            There is nothing to do until NHS England’s next data is live on CAIP. This page will ask again then.
          </Notice>
        )}
        {latestMonth && !confirmed && (
          <Notice title={`${latestMonth} data is live, but its monthly analyses haven’t been sent.`}>
            Confirm it once, and the rest is automatic. Practices can still generate their own analysis at any time.
          </Notice>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {latestMonth && (open ? (
          <ConfirmForm data={data} again={confirmed} busy={Boolean(busy)} onStart={start} onCancel={() => setOpen(false)} />
        ) : (
          <div className="ap-actions">
            <Button kind={confirmed ? 'plain' : 'primary'} icon={Play} onClick={() => setOpen(true)}>
              {confirmed ? `Run ${latestMonth} again…` : `Confirm ${latestMonth} and run its analyses…`}
            </Button>
          </div>
        ))}
      </div>
    </Panel>
  );
}
