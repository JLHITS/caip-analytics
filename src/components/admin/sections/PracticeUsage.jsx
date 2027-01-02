import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { callAdminApi } from '../../../utils/account';
import { downloadText, formatNumber, formatTime } from '../portal/format';
import { useLoad } from '../portal/hooks';
import { Button, LoadState, Page, Panel, Table } from '../portal/ui';

// Drawing thousands of rows at once makes typing in the search box slow.
const SHOWN = 200;

const loadPractices = async () => (await callAdminApi('/api/admin/usage?show=practices')).practices;

const COLUMNS = [
  { key: 'practiceName', label: 'Practice', render: (practice) => practice.practiceName || 'Unknown' },
  { key: 'odsCode', label: 'ODS code' },
  { key: 'pcnName', label: 'PCN' },
  { key: 'icbName', label: 'ICB' },
  { key: 'lastUsedAt', label: 'Last used', render: (practice) => formatTime(practice.lastUsedAt) },
];

const textOf = ({ practiceName, odsCode, pcnName, icbName }) => [practiceName, odsCode, pcnName, icbName].join(' ').toLowerCase();

function exportPractices(practices) {
  const lines = practices.map(({ practiceName, odsCode, pcnName, icbName, lastUsedAt }) => [
    practiceName || 'Unknown', odsCode, pcnName || '', icbName || '', formatTime(lastUsedAt),
  ].join('\t'));
  downloadText('caip-practice-usage.txt', ['Practice Name\tODS Code\tPCN\tICB\tLast Used', ...lines].join('\n'));
}

export default function PracticeUsage() {
  const { data: practices, loading, error, reload } = useLoad(loadPractices);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const wanted = search.trim().toLowerCase();
  const found = practices?.filter((practice) => textOf(practice).includes(wanted));

  return (
    <Page
      title="Practice usage"
      intro="Every practice and PCN looked up in the national dashboards, the most recent first."
      actions={practices && (
        <>
          <Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>
          <Button icon={Download} disabled={!practices.length} onClick={() => exportPractices(practices)}>Export all as .txt</Button>
        </>
      )}
    >
      <LoadState loading={loading && !practices} error={error} retry={reload} />
      {practices && (
        <Panel>
          <div className="ap-form-row">
            <label className="ap-field">
              Find a practice
              <input type="search" placeholder="Name, ODS code, PCN or ICB" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <p role="status">
              {wanted
                ? `${formatNumber(found.length)} of ${formatNumber(practices.length)} practices`
                : `${formatNumber(practices.length)} practices recorded`}
            </p>
          </div>
          <Table
            label="Practices looked up"
            columns={COLUMNS}
            rows={showAll ? found : found.slice(0, SHOWN)}
            rowKey={(practice) => practice.odsCode}
            empty={wanted ? 'No practice matches.' : 'No practice usage recorded yet.'}
          />
          {!showAll && found.length > SHOWN && (
            <div className="ap-actions">
              <span>The {SHOWN} most recent are shown.</span>
              <Button kind="quiet" onClick={() => setShowAll(true)}>Show all {formatNumber(found.length)}</Button>
            </div>
          )}
        </Panel>
      )}
    </Page>
  );
}
