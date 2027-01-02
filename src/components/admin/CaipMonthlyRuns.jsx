import { useEffect } from 'react';
import { RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { COMPLETION_WINDOW_LABELS } from '../../utils/caipSchedule';
import AiModelCard from './AiModelCard';
import { formatNumber, formatTime } from './portal/format';
import { useLoad } from './portal/hooks';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Stat, Stats, Status, Table } from './portal/ui';
import StartMonthlyRun from './StartMonthlyRun';
import { loadRuns, useChange } from './useCaipAdmin.js';

const REFRESH_MS = 30_000;

const RUN_STATUS = {
  running: ['info', 'In progress'],
  completed: ['success', 'Finished'],
  cancelled: ['waiting', 'Cancelled'],
  superseded: ['waiting', 'Replaced'],
};
const JOB_STATUS = {
  queued: ['waiting', 'Queued'],
  submitting: ['waiting', 'Submitting'],
  submitted: ['info', 'With OpenAI'],
  notifying: ['info', 'Emailing'],
  completed: ['success', 'Finished'],
  failed: ['error', 'Failed'],
  skipped: ['warning', 'Skipped'],
  cancelled: ['waiting', 'Cancelled'],
};

function StatusOf({ status, names }) {
  const [tone, name] = names[status];
  return <Status tone={tone}>{name}</Status>;
}

/** `[[3, 'queued'], [0, 'failed'], …]` as "3 queued, …", without those that are none. */
const listCounts = (counts) => counts.filter(([count]) => count > 0).map(([count, what]) => `${formatNumber(count)} ${what}`).join(', ');

const describeProgress = ({ progress }) => {
  if (progress.idle) return 'Nothing is in progress.';
  const news = listCounts([
    [progress.submitted, 'sent to OpenAI'], [progress.reused, 'already written'], [progress.completed, 'finished'],
    [progress.emailed, 'emailed'], [progress.failed, 'failed'], [progress.skipped, 'skipped'],
  ]);
  return news ? `Since the last check: ${news}.` : 'Nothing has changed since the last check.';
};

/** The newest run: how far it has got, and every analysis in it. */
function NewestRun({ run, jobs, progress, check }) {
  const { busy, message, change } = progress;
  const { counts } = run;
  const unfinished = [
    [(counts.queued || 0) + (counts.submitting || 0), 'queued'], [counts.submitted || 0, 'with OpenAI'], [counts.notifying || 0, 'being emailed'],
  ];
  const canRetry = ['running', 'completed'].includes(run.status);

  const cancel = () => change('cancel', { action: 'cancel-run', runId: run.id }, ({ cancelledJobs }) => (
    `The run is cancelled. ${formatNumber(cancelledJobs)} unfinished ${cancelledJobs === 1 ? 'analysis was' : 'analyses were'} stopped.`
  ));
  const retry = ({ odsCode, practiceName }) => change(`retry ${odsCode}`, { action: 'retry-job', runId: run.id, odsCode }, () => (
    `${practiceName} is back in the queue, and will be sent to OpenAI at the next check.`
  ));

  return (
    <Panel
      title={`${run.month} run`}
      intro={[
        `Started ${formatTime(run.startedAt)}${run.startedBy ? ` by ${run.startedBy}` : ''}`,
        run.endedAt && `ended ${formatTime(run.endedAt)}`,
        `${run.model}, ${COMPLETION_WINDOW_LABELS[run.completionWindow] || run.completionWindow}`,
      ].filter(Boolean).join(' · ')}
      actions={(
        <>
          <StatusOf status={run.status} names={RUN_STATUS} />
          {run.status === 'running' && (
            <>
              <Button icon={RefreshCw} busy={busy === 'check'} disabled={Boolean(busy)} onClick={check}>Check progress now</Button>
              <ConfirmButton icon={XCircle} question="Stop this run?" busy={busy === 'cancel'} disabled={Boolean(busy)} onConfirm={cancel}>Cancel run</ConfirmButton>
            </>
          )}
        </>
      )}
    >
      <div className="grid gap-5">
        {busy === 'check' && <Notice tone="waiting">Checking with OpenAI, and sending what is ready. This can take a few minutes.</Notice>}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {run.lastError && <Notice tone="error" title="The last check had a problem.">{run.lastError}</Notice>}
        <Stats>
          <Stat label="Still to do" value={formatNumber(unfinished.reduce((total, [count]) => total + count, 0))} detail={listCounts(unfinished)} />
          <Stat label="Finished" value={formatNumber(counts.completed || 0)} detail={`Of ${formatNumber(run.practiceCount)}`} />
          <Stat label="Failed" value={formatNumber(counts.failed || 0)} detail={counts.skipped ? `And ${formatNumber(counts.skipped)} skipped` : undefined} />
          <Stat label="Emails sent" value={formatNumber(run.emailsSent)} detail={run.emailsFailed ? `${formatNumber(run.emailsFailed)} failed` : undefined} />
          <Stat label="Tokens used" value={formatNumber(run.inputTokens + run.outputTokens)} detail={`${formatNumber(run.inputTokens)} in, ${formatNumber(run.outputTokens)} out`} />
        </Stats>
        <Table
          label={`Analyses in the ${run.month} run`} rows={jobs} rowKey={({ odsCode }) => odsCode} empty="Nothing was scheduled for this run."
          columns={[
            {
              key: 'practiceName',
              label: 'Practice or PCN',
              render: ({ practiceName, odsCode, reason }) => <>{practiceName}<small>{odsCode}{reason === 'popular' && ', most viewed'}</small></>,
            },
            {
              key: 'status',
              label: 'Status',
              render: ({ status, reused }) => <><StatusOf status={status} names={JOB_STATUS} />{reused && <small>Already written</small>}</>,
            },
            { key: 'submittedAt', label: 'Sent to OpenAI', render: ({ submittedAt }) => formatTime(submittedAt) },
            { key: 'completedAt', label: 'Finished', render: ({ completedAt }) => formatTime(completedAt) },
            {
              key: 'emailsSent',
              label: 'Emails',
              numeric: true,
              render: ({ reason, emailsSent, emailsFailed }) => (
                <>
                  {reason === 'popular' && !emailsSent ? '–' : formatNumber(emailsSent)}
                  {emailsFailed > 0 && <small>{formatNumber(emailsFailed)} failed</small>}
                </>
              ),
            },
            {
              key: 'error',
              label: 'Detail',
              render: ({ error, windowError }) => <>{error}{windowError && <small>Full price: {windowError}</small>}</>,
            },
            {
              key: 'retry',
              label: <span className="sr-only">Try again</span>,
              render: (job) => canRetry && ['failed', 'skipped'].includes(job.status) && (
                <Button className="whitespace-nowrap" icon={RotateCcw} busy={busy === `retry ${job.odsCode}`} disabled={Boolean(busy)} onClick={() => retry(job)}>
                  Try again
                </Button>
              ),
            },
          ]}
        />
      </div>
    </Panel>
  );
}

function Subscribers({ practices, reload }) {
  const { busy, message, change } = useChange(reload);
  const remove = ({ id, email }, { practiceName }) => change(id, { action: 'remove-subscriber', id }, () => (
    `${email} no longer receives the ${practiceName} analysis.`
  ));
  return (
    <Panel title="Scheduled practices and PCNs" intro="People sign up with “Email me monthly” on the page of a practice or PCN.">
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <Table
          label="Scheduled practices and PCNs" rows={practices} rowKey={({ odsCode }) => odsCode} empty="Nobody has signed up yet."
          columns={[
            { key: 'practiceName', label: 'Practice or PCN', render: ({ practiceName, odsCode }) => <>{practiceName}<small>{odsCode}</small></> },
            {
              key: 'subscribers',
              label: 'Subscribers',
              render: (practice) => (
                <ul>
                  {practice.subscribers.map((subscriber) => (
                    <li key={subscriber.id} className="flex flex-wrap items-center gap-x-2">
                      {subscriber.email}
                      <ConfirmButton
                        kind="quiet" question="Remove?" busy={busy === subscriber.id} disabled={Boolean(busy)}
                        onConfirm={() => remove(subscriber, practice)}
                      >
                        Remove
                      </ConfirmButton>
                    </li>
                  ))}
                </ul>
              ),
            },
            { key: 'lastMonth', label: 'Last analysis' },
          ]}
        />
      </div>
    </Panel>
  );
}

const RecentRuns = ({ runs }) => (
  <Panel title="Recent runs">
    <Table
      label="Recent runs" rows={runs} empty="No run has been started yet."
      columns={[
        { key: 'month', label: 'Data month' },
        { key: 'status', label: 'Status', render: ({ status }) => <StatusOf status={status} names={RUN_STATUS} /> },
        { key: 'startedAt', label: 'Started', render: ({ startedAt, startedBy }) => <>{formatTime(startedAt)}{startedBy && <small>{startedBy}</small>}</> },
        {
          key: 'finished',
          label: 'Finished',
          numeric: true,
          render: ({ counts, practiceCount, popularCount }) => (
            <>
              {formatNumber(counts.completed || 0)} of {formatNumber(practiceCount)}
              {popularCount > 0 && <small>{formatNumber(popularCount)} most viewed</small>}
            </>
          ),
        },
        { key: 'failed', label: 'Failed', numeric: true, render: ({ counts }) => formatNumber(counts.failed || 0) },
        { key: 'emailsSent', label: 'Emails', numeric: true, render: ({ emailsSent }) => formatNumber(emailsSent) },
        { key: 'archivedAnalyses', label: 'Archived', numeric: true, render: ({ archivedAnalyses }) => formatNumber(archivedAnalyses) },
      ]}
    />
  </Panel>
);

/**
 * Once NHS England's new data is live, an administrator confirms it here. Every
 * scheduled practice and PCN then gets its analysis, and its subscribers are
 * emailed. A timer carries the run on every 15 minutes, or it can be checked now.
 */
export default function CaipMonthlyRuns() {
  const { data, error, loading, reload } = useLoad(loadRuns);
  const progress = useChange(reload);
  const check = () => progress.change('check', { action: 'check-run' }, describeProgress);
  const newest = data?.runs[0];
  const running = newest?.status === 'running';

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, reload]);

  return (
    <Page
      title="Monthly runs"
      intro="When NHS England’s new data is live, confirm it here. Every scheduled practice and PCN gets a fresh analysis, emailed to its subscribers."
      actions={<Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>}
    >
      <LoadState loading={loading && !data} error={error} retry={reload} />
      {data && (
        <>
          <StartMonthlyRun data={data} reload={reload} onStarted={check} />
          {newest && <NewestRun run={newest} jobs={data.jobs} progress={progress} check={check} />}
          <Subscribers practices={data.practices} reload={reload} />
          {newest && <RecentRuns runs={data.runs} />}
          <AiModelCard ai={data.ai} />
        </>
      )}
    </Page>
  );
}
