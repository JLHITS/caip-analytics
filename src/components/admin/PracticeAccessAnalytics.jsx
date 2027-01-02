import { useCallback, useMemo } from 'react';
import { Activity, CheckCircle2, Download, Eye, Users, XCircle } from 'lucide-react';
import { callPrivateApi } from '../../utils/account';
import { StatCard } from './dashboard/parts';
import { formatNumber, formatPercent, formatTime } from './portal/format';
import { useLoad } from './portal/hooks';
import { LoadState, Panel, Status, Table } from './portal/ui';

const EVENT_LABELS = {
  tool_opened: 'Tool opened',
  inspection_started: 'Inspection started',
  inspection_completed: 'Inspection completed',
  inspection_failed: 'Inspection failed',
  inspection_cancelled: 'Inspection cancelled',
  validation_failed: 'Validation stopped',
  self_verification_used: 'Self-verified by user',
  report_viewed: 'Report viewed',
  report_engaged: 'Report engaged',
  scroll_depth: 'Scroll milestone',
  section_viewed: 'Report section viewed',
  export_used: 'Export used',
  new_inspection_started: 'New inspection',
  feedback_prompt_shown: 'Feedback prompt shown',
  feedback_dismissed: 'Feedback dismissed',
  feedback_submitted: 'Feedback submitted',
};
const eventLabel = (type) => EVENT_LABELS[type] || type;

/** failed:request_timeout is 'Failed: request timeout'. */
function inWords(key) {
  const words = key.replace(/[_-]+/g, ' ').replace(':', ': ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const BREAKDOWNS = [
  { list: 'events', title: 'Interactions', labelOf: eventLabel, most: Object.keys(EVENT_LABELS).length },
  { list: 'sections', title: 'Sections viewed' },
  { list: 'scrolls', title: 'Scroll milestones', labelOf: (depth) => `${depth}%` },
  { list: 'exports', title: 'Export formats', labelOf: (format) => format.toUpperCase() },
  { list: 'stops', title: 'Stops by reason' },
  { list: 'outcomes', title: 'Report outcomes' },
  { list: 'sources', title: 'Live and cached', labelOf: (source) => (source === 'cached' ? 'Cached reports' : 'Live inspections') },
];

const share = (part, whole) => (whole ? formatPercent(part / whole) : '–');

/** Says so when only the first rows of a list are here. */
const shownOf = (rows, which) => (
  rows.length < rows[0]?.total ? `${which} ${rows.length} of ${formatNumber(rows[0].total)} are shown.` : ''
);

const When = ({ at }) => <span className="whitespace-nowrap">{formatTime(at)}</span>;

function Practice({ of: { practiceName, domain, odsCode }, missing }) {
  const name = practiceName || domain || odsCode || missing;
  return (
    <div className="max-w-44 break-words sm:max-w-none">
      {name}
      <small>{[odsCode, domain].filter((detail) => detail && detail !== name).join(' · ')}</small>
    </div>
  );
}

/** Enough of an anonymous ID to tell two apart. The whole of it shows on hover. */
const AnonymousId = ({ kind, id }) => <span className="whitespace-nowrap" title={id}>{kind} {id.slice(0, 12)}…</span>;

const PRACTICE_COLUMNS = [
  { key: 'practice', label: 'Practice / website', render: (row) => <Practice of={row} /> },
  { key: 'visitors', label: 'Browsers', numeric: true, render: (row) => formatNumber(row.visitors) },
  { key: 'completed', label: 'Completed', numeric: true, render: (row) => formatNumber(row.completed) },
  { key: 'stopped', label: 'Stopped', numeric: true, render: (row) => formatNumber(row.stopped) },
  { key: 'averageScore', label: 'Avg score', numeric: true },
  { key: 'lastAt', label: 'Last activity', render: (row) => <When at={row.lastAt} /> },
];

const FEEDBACK_COLUMNS = [
  {
    key: 'usefulness',
    label: 'Rating',
    render: ({ usefulness }) => (
      usefulness === 'useful' ? <Status tone="success">Useful</Status> : <Status tone="error">Not useful</Status>
    ),
  },
  {
    key: 'comment',
    label: 'Anonymous feedback',
    render: ({ comment }) => (comment
      ? <p className="min-w-56 max-w-md whitespace-pre-wrap break-words">{comment}</p>
      : <em className="text-slate-500">Rating only</em>),
  },
  {
    key: 'report',
    label: 'Report',
    render: (row) => (
      <>
        {row.practiceName || row.domain || row.odsCode || 'Not recorded'}
        <small><AnonymousId kind="Browser" id={row.visitorId} /></small>
      </>
    ),
  },
  { key: 'createdAt', label: 'Recorded', render: (row) => <When at={row.createdAt} /> },
  { key: 'emailStatus', label: 'Email', render: (row) => <span className="whitespace-nowrap">{inWords(row.emailStatus)}</span> },
];

const SELF_VERIFICATION_COLUMNS = [
  { key: 'createdAt', label: 'When', render: (row) => <When at={row.createdAt} /> },
  {
    key: 'practice',
    label: 'Declared practice',
    render: (row) => (
      <>
        {row.declaredPracticeName || 'Not recorded'}
        {row.declaredOdsCode && <small>ODS {row.declaredOdsCode}</small>}
      </>
    ),
  },
  { key: 'website', label: 'Website', render: (row) => row.domain || row.website || '–' },
  {
    key: 'reason',
    label: 'Why matching failed',
    render: (row) => <p className="min-w-44">{row.automatedReason || row.automatedState || '–'}</p>,
  },
  {
    key: 'ipAddress',
    label: 'IP address',
    render: ({ ipAddress, fromAddress }) => (
      <>
        <p className="min-w-32 break-all">{ipAddress || '–'}</p>
        {ipAddress && fromAddress > 1 && <small><Status tone="error">{fromAddress} in this period</Status></small>}
      </>
    ),
  },
  {
    key: 'outcome',
    label: 'Outcome',
    render: (row) => <>{inWords(row.outcome)}{row.overallScore !== null && <small>Score {row.overallScore}</small>}</>,
  },
];

const detailOf = (event) => [
  event.source && `source ${event.source}`,
  event.status && `status ${event.status}`,
  event.section && `section ${event.section}`,
  event.exportFormat && `export ${event.exportFormat}`,
  event.scrollDepth !== null && `scroll ${event.scrollDepth}%`,
  event.durationSeconds !== null && `${event.durationSeconds}s`,
].filter(Boolean).join(' · ');

const EVENT_COLUMNS = [
  { key: 'createdAt', label: 'When', render: (row) => <When at={row.createdAt} /> },
  { key: 'type', label: 'Interaction', render: (row) => eventLabel(row.type) },
  { key: 'practice', label: 'Practice / website', render: (row) => <Practice of={row} missing="Not yet resolved" /> },
  {
    key: 'browser',
    label: 'Anonymous use',
    render: (row) => (
      <>
        <AnonymousId kind="Browser" id={row.visitorId} />
        <small><AnonymousId kind="Session" id={row.sessionId} /></small>
      </>
    ),
  },
  { key: 'detail', label: 'Detail', render: (row) => detailOf(row) || '–' },
];

function Totals({ totals }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
      <StatCard icon={Users} label="Browsers" value={totals.visitors} sub={`${formatNumber(totals.sessions)} sessions`} tone="blue" />
      <StatCard icon={Activity} label="Started" value={totals.started} sub="inspections" tone="purple" />
      <StatCard icon={CheckCircle2} label="Completed" value={totals.completed} sub={`${share(totals.completed, totals.started)} completion`} />
      <StatCard icon={XCircle} label="Stopped" value={totals.stopped} sub="failed or validation stopped" />
      <StatCard icon={Eye} label="Engaged" value={totals.engaged} sub={`${formatNumber(totals.averageSeconds)}s average`} />
      <StatCard icon={Download} label="Exports" value={totals.exports} sub="all report formats" />
    </div>
  );
}

function Breakdown({ title, items, labelOf = inWords, most = 8 }) {
  return (
    <div className="mb-7 break-inside-avoid last:mb-0">
      <h4 className="mb-2 font-semibold">{title}</h4>
      {items.length ? (
        <dl className="grid gap-1.5">
          {items.slice(0, most).map(({ key, count }) => (
            <div key={key} className="flex justify-between gap-4">
              <dt className="min-w-0 break-words text-slate-600">{labelOf(key)}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(count)}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-slate-500">No data yet</p>}
    </div>
  );
}

function Details({ totals, breakdowns, practices, feedback, selfVerifications, events }) {
  return (
    <>
      <Panel title="How it is used">
        <div className="gap-x-10 sm:columns-2 xl:columns-3">
          {BREAKDOWNS.map(({ list, ...breakdown }) => <Breakdown key={list} items={breakdowns[list]} {...breakdown} />)}
        </div>
      </Panel>

      <Panel title="Practices and websites inspected" intro={shownOf(practices, 'The most inspected')}>
        <Table
          label="Inspected practices and websites" columns={PRACTICE_COLUMNS} rows={practices} rowKey={(row) => row.key}
          empty="No inspected websites in this period."
        />
      </Panel>

      <Panel
        title="Feedback"
        intro={shownOf(feedback, 'The latest')}
        actions={(
          <>
            <Status tone="success">{formatNumber(totals.useful)} useful</Status>
            <Status tone="error">{formatNumber(totals.notUseful)} not useful</Status>
            <span className="text-slate-600">
              {share(totals.useful, totals.useful + totals.notUseful)} useful · {formatNumber(totals.dismissed)} dismissed
            </span>
          </>
        )}
      >
        <Table label="Inspector feedback" columns={FEEDBACK_COLUMNS} rows={feedback} empty="No feedback in this period." />
      </Panel>

      <Panel
        title="Self-verified inspections"
        intro={`These inspections ran after a user confirmed the practice themselves because automated NHS organisation matching failed. The request IP address is retained here for abuse review only, is not shown in any report or analytics event, and is deleted after 180 days. ${shownOf(selfVerifications, 'The latest')}`}
        actions={<Status tone="warning">{formatNumber(selfVerifications[0]?.total ?? 0)} in this period</Status>}
      >
        <Table
          label="Self-verified inspections" columns={SELF_VERIFICATION_COLUMNS} rows={selfVerifications}
          empty="No self-verified inspections in this period."
        />
      </Panel>

      <Panel title="Recent interactions" intro="The latest 150.">
        <Table label="Recent inspector interactions" columns={EVENT_COLUMNS} rows={events} empty="No interactions in this period." />
      </Panel>

      <p className="text-slate-600">
        Interactions are kept for 400 days and feedback for 730. Free text is seen only by administrators, and is emailed only when
        supplied.
      </p>
    </>
  );
}

/** What the Practice Website Inspector is used for. A new `refreshKey` loads the figures again. */
export default function PracticeAccessAnalytics({ dateRange: { start, end, allTime }, refreshKey }) {
  const address = `/api/practice-access-events?${new URLSearchParams({ ...(allTime ? {} : { from: start }), to: end })}`;
  const wanted = useMemo(() => ({ address, refreshKey }), [address, refreshKey]);
  const load = useCallback(async () => ({ figures: await callPrivateApi(wanted.address), address: wanted.address }), [wanted]);
  const { data, loading, error, reload } = useLoad(load);
  // If these could not be loaded, those of another period must not pass for them.
  const figures = error && data?.address !== address ? null : data?.figures;

  return (
    <div className="admin-figures" aria-busy={loading && Boolean(figures)}>
      <Panel
        title="Practice Website Inspector"
        intro="Anonymous browser and session IDs show repeat use without collecting accounts, full URLs or browser fingerprints. IP addresses are recorded only for self-verified inspections, listed separately below."
      >
        <p>Uses the dashboard reporting period. National organisation filters do not apply to inspector events.</p>
        {figures && <Totals totals={figures.totals} />}
      </Panel>
      <LoadState loading={loading && !figures} error={error} retry={reload} />
      {figures && <Details {...figures} />}
    </div>
  );
}
