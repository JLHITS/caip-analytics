import { CalendarClock, Download, Loader2 } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import { formatNumber, formatTime } from '../portal/format.js';
import { Button, Panel, Status, Table } from '../portal/ui';
import { datasetName, monthName } from './datasets.js';

/** Where things stand, in a sentence or two. */
function summary({ nextMonth, publications, fetchAutomatically, publishAutomatically }, run, stillNeeded) {
  if (run?.files.every(({ status }) => status === 'imported')) return `Every ${monthName(nextMonth)} file has been imported.`;
  const out = publications.filter(({ isOut }) => isOut).length;
  if (publications.every(({ checkedAt }) => !checkedAt)) return 'Choose Check for new data to look up the release dates.';
  const undated = publications.filter(({ isOut, releaseAt }) => !isOut && !releaseAt);
  const last = Math.max(...publications.map(({ releaseAt }) => releaseAt ?? 0));
  const then = fetchAutomatically
    ? `CAIP then fetches and checks them${publishAutomatically ? ', and publishes them if every check passes' : ', and waits for you to publish them'}.`
    : 'Automatic fetching is off, so come back then and choose Fetch every file.';
  if (out === publications.length) {
    return stillNeeded === 0
      ? `Every ${monthName(nextMonth)} dataset is out and CAIP has found all the files.`
      : `Every ${monthName(nextMonth)} dataset is out. CAIP still needs ${stillNeeded === 1 ? 'one file' : `${stillNeeded} files`}: download ${stillNeeded === 1 ? 'it' : 'them'} from NHS England and add ${stillNeeded === 1 ? 'it' : 'them'} below.`;
  }
  if (undated.length > 0) {
    return `${out} of 5 are out. GOV.UK has no date yet for ${undated.map(({ dataset }) => datasetName(dataset).toLowerCase()).join(' or ')}.`;
  }
  return `${out} of 5 are out, and the last is due ${formatTime(last)}. ${then}`;
}

function FileStatus({ publication, file }) {
  if (file?.status === 'imported') return <Status tone="success">Imported</Status>;
  if (file?.status === 'working') return <span className="ap-status ap-tone-info"><Loader2 size={14} className="ap-spin" aria-hidden="true" />Importing</span>;
  if (file?.status === 'failed') return <><Status tone="error">Not imported</Status><small>{file.problem}</small></>;
  if (publication.fileUrl) return <Status tone="success">Out, file found</Status>;
  if (publication.isOut) return <><Status tone="warning">Out, file needed</Status>{publication.fileProblem && <small>{publication.fileProblem}</small>}</>;
  return <Status tone="waiting">Not out yet</Status>;
}

function FileLink({ publication, file }) {
  const name = file?.fileName || publication.fileName;
  const url = file?.url || publication.fileUrl;
  if (!name) return <a className="ap-link" href={publication.pageUrl} target="_blank" rel="noreferrer">NHS England page</a>;
  return (
    <>
      {url ? <a className="ap-link" href={url} target="_blank" rel="noreferrer">{name}</a> : name}
      {file?.practices && <small>{formatNumber(file.practices)} practices</small>}
    </>
  );
}

/** When the next month is due, dataset by dataset, and the means to fetch it. */
export default function NextMonth({ state, run, task, fetchAll, reload }) {
  const { publications, nextMonth, latestMonth } = state;
  const fileOf = (dataset) => run?.files.find((file) => file.dataset === dataset);
  const needed = publications.filter(({ dataset, fileUrl }) => !fileUrl && fileOf(dataset)?.status !== 'imported');
  const canFetch = needed.length === 0 && (!run || run.files.some(({ status }) => status === 'waiting'));

  const check = () => task.run('check', async () => {
    await callPrivateApi('/api/admin/national-data', { action: 'check' });
    await reload();
    return 'Checked GOV.UK and NHS England just now.';
  });
  const setChoice = (name, value) => task.run(name, async () => {
    await callPrivateApi('/api/admin/settings', { name, value });
    await reload();
  });

  return (
    <Panel
      title={`Next: ${monthName(nextMonth)}`} intro={summary(state, run, needed.length)}
      actions={(
        <>
          <Button icon={CalendarClock} busy={task.busy === 'check'} disabled={Boolean(task.busy)} onClick={check}>Check for new data</Button>
          <Button kind={canFetch ? 'primary' : 'plain'} icon={Download} busy={task.busy === 'fetch'} disabled={Boolean(task.busy) || !canFetch} onClick={fetchAll}>Fetch every file</Button>
        </>
      )}
    >
      <Table
        label={`${monthName(nextMonth)} datasets`} rows={publications} rowKey={({ dataset }) => dataset}
        columns={[
          { key: 'dataset', label: 'Dataset', render: ({ dataset }) => <>{datasetName(dataset)}<small>Now showing {monthName(latestMonth)}</small></> },
          {
            key: 'release',
            label: 'Released',
            render: ({ releaseAt, isConfirmed, isOut, govUkUrl }) => (
              <>
                {releaseAt ? formatTime(releaseAt) : 'No date yet'}
                <small>
                  {releaseAt && !isOut && !isConfirmed && 'Provisional. '}
                  {govUkUrl && <a className="ap-link" href={govUkUrl} target="_blank" rel="noreferrer">GOV.UK</a>}
                </small>
              </>
            ),
          },
          { key: 'status', label: 'Status', render: (publication) => <FileStatus publication={publication} file={fileOf(publication.dataset)} /> },
          { key: 'file', label: 'File', render: (publication) => <FileLink publication={publication} file={fileOf(publication.dataset)} /> },
        ]}
      />
      <div className="nd-choices">
        <label className="ap-check">
          <input type="checkbox" checked={state.fetchAutomatically} disabled={Boolean(task.busy)} onChange={(event) => setChoice('fetchAutomatically', event.target.checked)} />
          <span>Fetch each month automatically once every dataset is out</span>
        </label>
        <label className="ap-check">
          <input type="checkbox" checked={state.publishAutomatically} disabled={Boolean(task.busy)} onChange={(event) => setChoice('publishAutomatically', event.target.checked)} />
          <span>Publish it automatically if every check passes</span>
        </label>
      </div>
    </Panel>
  );
}
