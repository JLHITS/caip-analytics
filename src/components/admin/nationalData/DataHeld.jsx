import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { formatBytes, formatDay, formatNumber, formatTime } from '../portal/format.js';
import { ConfirmButton, Panel, Status, Table } from '../portal/ui';
import { DATASETS, datasetName, monthName } from './datasets.js';

const monthsBetween = (first, last) => {
  const count = ([year, month]) => Number(year) * 12 + Number(month);
  return count(last.split('-')) - count(first.split('-')) + 1;
};

/** Each time the dashboards moved on, and the way back. */
export function Releases({ releases, task, act }) {
  return (
    <Panel title="On the dashboards" intro="Every dataset moves on together. Going back to an earlier release takes effect at once, and you can return to the latest the same way.">
      <Table
        label="Releases" rows={releases}
        columns={[
          { key: 'month', label: 'Latest month', render: ({ month, note }) => <>{monthName(month)}{note && <small>{note}</small>}</> },
          { key: 'publishedAt', label: 'Published', render: ({ publishedAt }) => formatTime(publishedAt) },
          { key: 'publishedBy', label: 'By' },
          {
            key: 'isCurrent',
            label: 'Showing',
            render: ({ id, month, isCurrent }) => (isCurrent ? <Status tone="success">Now</Status> : (
              <ConfirmButton
                kind="quiet" icon={Undo2} question={`Show ${monthName(month)}?`} disabled={Boolean(task.busy)} busy={task.busy === `restore-${id}`}
                onConfirm={() => act('restore', { releaseId: id }, `The dashboards now show data up to ${monthName(month)}.`, `restore-${id}`)}
              >
                Go back to this
              </ConfirmButton>
            )),
          },
        ]}
      />
    </Panel>
  );
}

/** What is in the database, and the file behind each month. */
export function MonthsHeld({ months }) {
  const [dataset, setDataset] = useState('');
  const held = DATASETS.map(({ id, name }) => {
    const own = months.filter((month) => month.dataset === id);
    const gaps = own.length > 0 ? monthsBetween(own[0].month, own.at(-1).month) - own.length : 0;
    return { id, name, count: own.length, first: own[0]?.month, last: own.at(-1)?.month, gaps };
  });
  const files = months.filter((month) => month.dataset === dataset).reverse();
  return (
    <Panel title="Months held" intro="Everything the dashboards can draw on, and the NHS England file each month came from.">
      <Table
        label="Months held" rows={held}
        columns={[
          { key: 'name', label: 'Dataset' },
          { key: 'first', label: 'From', render: ({ first }) => (first ? monthName(first) : '–') },
          { key: 'last', label: 'To', render: ({ last }) => (last ? monthName(last) : '–') },
          { key: 'count', label: 'Months', numeric: true, render: ({ count, gaps }) => <>{count}{gaps > 0 && <small>{gaps} missing</small>}</> },
        ]}
      />
      <div className="ap-form-row nd-files-of">
        <label className="ap-field">
          Show the files for
          <select value={dataset} onChange={(event) => setDataset(event.target.value)}>
            <option value="">Choose a dataset</option>
            {DATASETS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
      {dataset && (
        <Table
          label={`${datasetName(dataset)} files`} rows={files} rowKey={({ month }) => month}
          columns={[
            { key: 'month', label: 'Month', render: ({ month }) => monthName(month) },
            {
              key: 'fileName',
              label: 'File',
              render: ({ fileName, url, bytes }) => <>{url ? <a className="ap-link" href={url} target="_blank" rel="noreferrer">{fileName}</a> : fileName}<small>{formatBytes(bytes)}</small></>,
            },
            { key: 'practices', label: 'Practices', numeric: true, render: ({ practices }) => formatNumber(practices) },
            { key: 'importedAt', label: 'Imported', render: ({ importedAt, importedBy }) => <>{formatDay(importedAt)}<small>{importedBy}</small></> },
            { key: 'isPublished', label: 'On the dashboards', render: ({ isPublished }) => <Status tone={isPublished ? 'success' : 'waiting'}>{isPublished ? 'Yes' : 'Not yet'}</Status> },
          ]}
        />
      )}
    </Panel>
  );
}
