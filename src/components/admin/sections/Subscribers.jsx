import { Download, PenLine, RefreshCw } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import MonthlyUpdate from '../newsAndEmail/MonthlyUpdate';
import FirstRows from '../portal/FirstRows';
import { downloadText, formatNumber, formatTime } from '../portal/format.js';
import { useLoad } from '../portal/hooks.js';
import { Button, LoadState, Page, Panel, Stat, Stats, Status, Table } from '../portal/ui';
import '../newsAndEmail/news-and-email.css';

const loadSubscribers = () => callPrivateApi('/api/subscriptions-list');

const STATUSES = {
  active: { tone: 'success', label: 'Verified' },
  pending: { tone: 'waiting', label: 'Waiting to confirm' },
  unsubscribed: { tone: 'waiting', label: 'Unsubscribed' },
};
const SUBSCRIBER_COLUMNS = [
  { key: 'email', label: 'Email' },
  { key: 'status', label: 'Status', render: ({ status }) => <Status tone={STATUSES[status].tone}>{STATUSES[status].label}</Status> },
  { key: 'practiceName', label: 'Practice', render: ({ practiceName }) => <div className="min-w-44">{practiceName || '–'}</div> },
  { key: 'odsCode', label: 'ODS code' },
  { key: 'signupSource', label: 'Signed up from' },
];

const KINDS = {
  'monthly-update': 'Monthly update', 'custom-update': 'Update', 'news-digest': 'News', 'news-blast': 'News', 'all-data': 'New data', 'data-release': 'New data',
};
const detailOf = ({ heading, dataset, month, odsCode, newsId }) => heading || [dataset, month, odsCode].filter(Boolean).join(' · ') || newsId;
const EMAIL_COLUMNS = [
  { key: 'startedAt', label: 'When', render: ({ startedAt }) => <span className="whitespace-nowrap">{formatTime(startedAt)}</span> },
  {
    key: 'type',
    label: 'Email',
    render: ({ type, detail, failures }) => (
      <div className="min-w-44">
        {KINDS[type] || type}
        <small>{detailOf(detail)}</small>
        {failures.length > 0 && (
          <details className="ne-failures">
            <summary>Who it couldn’t be delivered to</summary>
            <ul>{failures.map(({ email, error }) => <li key={email}>{email}<small>{error}</small></li>)}</ul>
          </details>
        )}
      </div>
    ),
  },
  { key: 'sentBy', label: 'Sent by' },
  { key: 'sent', label: 'Sent', numeric: true, render: ({ sent, targeted }) => `${formatNumber(sent)} of ${formatNumber(targeted)}` },
  { key: 'failed', label: 'Failed', numeric: true, render: ({ failed }) => formatNumber(failed) },
];

function exportVerified(subscribers) {
  const lines = subscribers.filter(({ status }) => status === 'active').map(({ email, odsCode, practiceName, signupSource, verifiedAt }) => [
    email, odsCode || '', practiceName || '', signupSource || '', formatTime(verifiedAt),
  ].join('\t'));
  downloadText('caip-subscribers.txt', ['Email\tODS\tPractice\tSource\tVerified', ...lines].join('\n'));
}

/** The people who get CAIP's updates and news, and what has been sent to them. */
export default function Subscribers({ admin, go }) {
  const { data, error, loading, reload } = useLoad(loadSubscribers);
  return (
    <Page
      title="Subscribers"
      intro="The people who signed up for updates and news."
      actions={data && (
        <>
          <Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>
          <Button icon={Download} disabled={data.totals.verified === 0} onClick={() => exportVerified(data.subscribers)}>Export verified as .txt</Button>
          <Button icon={PenLine} onClick={() => go('write-email')}>Write an email</Button>
        </>
      )}
    >
      <LoadState loading={loading && !data} error={error} retry={reload} />
      {data && (
        <>
          <Panel>
            <Stats>
              <Stat label="Verified" value={formatNumber(data.totals.verified)} detail="These are the people who are emailed" />
              <Stat label="With a practice" value={formatNumber(data.totals.withPractice)} detail="Of those verified" />
              <Stat label="Waiting to confirm" value={formatNumber(data.totals.pending)} />
              <Stat label="Unsubscribed" value={formatNumber(data.totals.unsubscribed)} />
            </Stats>
          </Panel>
          <MonthlyUpdate adminEmail={admin.email} onSent={reload} />
          <Panel title="Emails sent" intro="The latest 20.">
            <Table label="Emails sent" columns={EMAIL_COLUMNS} rows={data.dispatches} empty="No emails have been sent yet." />
          </Panel>
          <Panel title="Everyone who has signed up" intro="Subscribers to the monthly CAIP Analysis are on the Monthly runs page.">
            <FirstRows rows={data.subscribers}>
              {(rows) => <Table label="Subscribers" columns={SUBSCRIBER_COLUMNS} rows={rows} empty="No subscribers yet." />}
            </FirstRows>
          </Panel>
        </>
      )}
    </Page>
  );
}
