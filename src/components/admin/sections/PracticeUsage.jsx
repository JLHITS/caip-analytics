import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account';
import FirstRows from '../portal/FirstRows';
import { downloadText, formatNumber, formatTime } from '../portal/format';
import { useLoad } from '../portal/hooks';
import { Button, LoadState, Page, Panel, Table } from '../portal/ui';

const loadPractices = async () => (await callPrivateApi('/api/admin/usage?show=practices')).practices;

const COLUMNS = [
  { key: 'practiceName', label: 'Practice', render: (practice) => practice.practiceName || 'Unknown' },
  { key: 'odsCode', label: 'ODS code' },
  { key: 'pcnName', label: 'PCN' },
  { key: 'icbName', label: 'ICB' },
  { key: 'lastUsedAt', label: 'Last used', render: (practice) => <span className="whitespace-nowrap">{formatTime(practice.lastUsedAt)}</span> },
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
  const wanted = search.trim().toLowerCase();
  const found = useMemo(
    () => practices?.filter((practice) => textOf(practice).includes(wanted)),
    [practices, wanted],
  );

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
            <p role="status" className="py-2 text-slate-600">
              {wanted
                ? `${formatNumber(found.length)} of ${formatNumber(practices.length)} practices`
                : `${formatNumber(practices.length)} practices recorded`}
            </p>
          </div>
          <FirstRows rows={found}>
            {(rows) => (
              <Table
                label="Practices looked up"
                columns={COLUMNS}
                rows={rows}
                rowKey={(practice) => practice.odsCode}
                empty={wanted ? 'No practice matches.' : 'No practice usage recorded yet.'}
              />
            )}
          </FirstRows>
        </Panel>
      )}
    </Page>
  );
}
