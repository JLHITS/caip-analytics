import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account';
import { formatTime } from '../portal/format';
import { useLoad, useTask } from '../portal/hooks';
import { Button, LoadState, Notice, Page, Panel, Table } from '../portal/ui';

const loadPage = (before) => callPrivateApi(`/api/admin/activity${before ? `?before=${before}` : ''}`);
const loadNewest = () => loadPage();

const inWords = (key) => key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
const details = (detail) => Object.entries(detail || {})
  .map(([key, value]) => `${inWords(key)}: ${Array.isArray(value) ? value.join(', ') : value}`)
  .join(' · ');

const COLUMNS = [
  { key: 'at', label: 'When', render: ({ at }) => <span className="whitespace-nowrap">{formatTime(at)}</span> },
  { key: 'by', label: 'Who', render: ({ by }) => (by === 'system' ? 'CAIP, automatically' : by) },
  { key: 'action', label: 'What' },
  { key: 'target', label: 'Details', render: ({ target, detail }) => <>{target || (details(detail) ? '' : '–')}{details(detail) && <small>{details(detail)}</small>}</> },
];

/** Every change made in this portal. */
export default function ActivityLog() {
  const { data, loading, error, reload } = useLoad(loadNewest);
  const [older, setOlder] = useState({ actions: [], more: null });
  const task = useTask();
  const actions = [...(data?.actions || []), ...older.actions];

  const showOlder = () => task.run('older', async () => {
    const page = await loadPage(actions.at(-1).id);
    setOlder({ actions: [...older.actions, ...page.actions], more: page.more });
  });
  const refresh = () => {
    setOlder({ actions: [], more: null });
    reload();
  };

  return (
    <Page
      title="Activity log" intro="Every change made in this portal, by whom, and what CAIP did by itself."
      actions={data && <Button icon={RefreshCw} busy={loading} onClick={refresh}>Refresh</Button>}
    >
      <LoadState loading={loading && !data} error={error} retry={refresh} />
      {task.message && <Notice tone="error">{task.message.text}</Notice>}
      {data && (
        <Panel>
          <Table label="Activity" columns={COLUMNS} rows={actions} empty="Nothing has been changed yet." />
          {(older.more ?? data.more) && (
            <div className="ap-actions ap-first-rows">
              <Button busy={task.busy === 'older'} onClick={showOlder}>Show older changes</Button>
            </div>
          )}
        </Panel>
      )}
    </Page>
  );
}
