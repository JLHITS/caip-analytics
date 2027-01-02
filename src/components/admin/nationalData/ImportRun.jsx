import { useState } from 'react';
import { RotateCcw, Send } from 'lucide-react';
import { Button, ConfirmButton, Notice, Panel, Status, Table } from '../portal/ui';
import { checkChange, checkLimits, checkValue, datasetName, monthName } from './datasets.js';

function heading({ month, status, files }, isCorrection) {
  const name = isCorrection ? `${monthName(month)} correction` : monthName(month);
  if (status === 'ready') return `${name} is ready to publish`;
  if (files.some((file) => file.status === 'working')) return `Importing ${name}`;
  const left = files.filter((file) => file.status !== 'imported').length;
  return `${name}: ${left} of ${files.length} files still to import`;
}

function Checks({ files }) {
  const [showAll, setShowAll] = useState(false);
  const checks = files.flatMap(({ dataset, checks: all }) => all.map((check) => ({ dataset, ...check })));
  const unusual = checks.filter(({ ok }) => !ok);
  if (checks.length === 0) return null;
  return (
    <>
      {unusual.length > 0 ? (
        <Notice tone="warning" title={unusual.length === 1 ? 'One figure needs a look' : `${unusual.length} figures need a look`}>
          <p>These moved further than they normally do from one month to the next. Compare them with NHS England’s page before you publish.</p>
        </Notice>
      ) : <Status tone="success">All {checks.length} checks passed</Status>}
      {(showAll || unusual.length > 0) && (
        <Table
          label="Checks" rows={showAll ? checks : unusual} rowKey={({ dataset, name }) => `${dataset} ${name}`}
          columns={[
            { key: 'name', label: 'Figure', render: ({ dataset, name }) => <>{name}<small>{datasetName(dataset)}</small></> },
            { key: 'value', label: 'This month', numeric: true, render: checkValue },
            { key: 'change', label: 'Change', numeric: true, render: checkChange },
            { key: 'limits', label: 'Usual range', numeric: true, render: checkLimits },
            { key: 'ok', label: 'Result', render: ({ ok }) => <Status tone={ok ? 'success' : 'warning'}>{ok ? 'As expected' : 'Unusual'}</Status> },
          ]}
        />
      )}
      <Button kind="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide the checks' : `Show all ${checks.length} checks`}</Button>
    </>
  );
}

/** A month being brought in: how far it has got, what the checks say, and the buttons to finish it. */
export default function ImportRun({ run, state, task, act }) {
  const isCorrection = run.month <= state.latestMonth;
  const failed = run.files.filter(({ status }) => status === 'failed');
  const hasUnusual = run.files.some(({ checks }) => checks.some(({ ok }) => !ok));
  const label = `Publish ${monthName(run.month)}`;
  const publish = () => act('publish', { runId: run.id }, `${monthName(run.month)} is on the dashboards.`);

  return (
    <Panel
      title={heading(run, isCorrection)}
      intro={run.status === 'ready' ? 'Nothing changes on the dashboards until you publish.' : undefined}
      actions={(
        <>
          {!isCorrection && (
            <ConfirmButton question="Cancel this import?" busy={task.busy === 'cancel'} disabled={Boolean(task.busy)} onConfirm={() => act('cancel', { runId: run.id }, 'The import was cancelled.')}>
              Cancel import
            </ConfirmButton>
          )}
          {run.status === 'ready' && (hasUnusual ? (
            <ConfirmButton kind="primary" icon={Send} question="Publish these figures as they are?" busy={task.busy === 'publish'} disabled={Boolean(task.busy)} onConfirm={publish}>{label}</ConfirmButton>
          ) : (
            <Button kind="primary" icon={Send} busy={task.busy === 'publish'} disabled={Boolean(task.busy)} onClick={publish}>{label}</Button>
          ))}
        </>
      )}
    >
      <div className="nd-stack">
        {run.problem && <Notice tone="error" title="Publishing did not work">{run.problem}</Notice>}
        {failed.map(({ dataset, fileName, problem, url }) => (
          <Notice key={dataset} tone="error" title={`${datasetName(dataset)}${fileName ? `: ${fileName}` : ''}`}>
            <p>{problem} {url ? 'Try again, or add a different file below.' : 'Add the right file below.'}</p>
            {url && <Button icon={RotateCcw} disabled={Boolean(task.busy)} busy={task.busy === `retry-${dataset}`} onClick={() => act('retry', { runId: run.id, dataset }, '', `retry-${dataset}`)}>Try again</Button>}
          </Notice>
        ))}
        <Checks files={run.files} />
      </div>
    </Panel>
  );
}
