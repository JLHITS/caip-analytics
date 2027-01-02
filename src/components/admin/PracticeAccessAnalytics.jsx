import { useCallback, useMemo } from 'react';
import { Activity, CheckCircle2, Download, Eye, Users, XCircle } from 'lucide-react';
import { callAdminApi } from '../../utils/account';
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

/** practice_not_verified is Practice Not Verified. */
const humanise = (key) => key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

const BREAKDOWNS = [
  { list: 'sections', title: 'Sections viewed' },
  { list: 'scrolls', title: 'Scroll milestones', labelOf: (depth) => `${depth}%` },
  { list: 'exports', title: 'Export formats', labelOf: (format) => format.toUpperCase() },
  { list: 'stops', title: 'Stops by reason' },
  { list: 'outcomes', title: 'Report outcomes' },
  { list: 'sources', title: 'Live and cached', labelOf: (key) => (key === 'cached' ? 'Cached reports' : 'Live inspections') },
];
const LISTED = 8;

const share = (part, whole) => (whole ? formatPercent(part / whole) : '–');

/** What to add when only the first rows of a list are here. */
const shownOf = (rows, which) => (
  rows.length < rows[0]?.total ? `${which} ${rows.length} of ${formatNumber(rows[0].total)} are shown.` : ''
);

const When = ({ at }) => <span className="whitespace-nowrap">{formatTime(at)}</span>;

const Practice = ({ of: { practiceName, domain, odsCode }, missing }) => (
  <>
    {practiceName || domain || odsCode || missing}
    <small>{[odsCode, domain].filter(Boolean).join(' · ')}</small>
  </>
);

/** Enough of an anonymous ID to tell two apart. The whole of it shows on hover. */
const AnonymousId = ({ kind, id }) => <span className="whitespace-nowrap" title={id}>{kind} {id.slice(0, 12)}…</span>;

const Rating = ({ usefulness }) => (
  usefulness === 'useful' ? <Status tone="success">Useful</Status> : <Status tone="error">Not useful</Status>
);

const PRACTICE_COLUMNS = [
  { key: 'practice', label: 'Practice / website', render: (row) => <Practice of={row} /> },
  { key: 'visitors', label: 'Browsers', numeric: true, render: (row) => formatNumber(row.visitors) },
  { key: 'completed', label: 'Completed', numeric: true, render: (row) => formatNumber(row.completed) },
  { key: 'stopped', label: 'Stopped', numeric: true, render: (row) => formatNumber(row.stopped) },
  { key: 'averageScore', label: 'Avg score', numeric: true },
  { key: 'lastAt', label: 'Last activity', render: (row) => <When at={row.lastAt} /> },
];

const FEEDBACK_COLUMNS = [
  { key: 'usefulness', label: 'Rating', render: (row) => <Rating usefulness={row.usefulness} /> },
  {
    key: 'comment',
    label: 'Anonymous feedback',
    render: (row) => (row.comment
      ? <p className="min-w-56 max-w-md whitespace-pre-wrap break-words">{row.comment}</p>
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
  { key: 'emailStatus', label: 'Email', render: (row) => humanise(row.emailStatus) },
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
  { key: 'website', label: 'Website', render: (row) => <span className="break-all">{row.domain || row.website || '–'}</span> },
  {
    key: 'reason',
    label: 'Why matching failed',
    render: (row) => <p className="min-w-48">{row.automatedReason || row.automatedState || '–'}</p>,
  },
  {
    key: 'ipAddress',
    label: 'IP address',
    render: (row) => (
      <span className="whitespace-nowrap">
        {row.ipAddress || '–'}{' '}
        {row.ipAddress && row.fromAddress > 1 && <Status tone="error">×{row.fromAddress}</Status>}
      </span>
    ),
  },
  {
    key: 'outcome',
    label: 'Outcome',
    render: (row) => `${humanise(row.outcome)}${row.overallScore === null ? '' : ` (${row.overallScore})`}`,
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

function Counts({ items, labelOf = humanise, empty }) {
  if (!items.length) return <p className="text-slate-500">{empty}</p>;
  return (
    <dl className="grid gap-1.5">
      {items.map(({ key, count }) => (
        <div key={key} className="flex justify-between gap-4">
          <dt className="min-w-0 break-words text-slate-600">{labelOf(key)}</dt>
          <dd className="font-semibold tabular-nums">{formatNumber(count)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Figures({ totals, breakdowns, practices, feedback, selfVerifications, events }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={Users} label="Browsers" value={totals.visitors} sub={`${formatNumber(totals.sessions)} sessions`} tone="blue" />
        <StatCard icon={Activity} label="Started" value={totals.started} sub="inspections" tone="purple" />
        <StatCard icon={CheckCircle2} label="Completed" value={totals.completed} sub={`${share(totals.completed, totals.started)} completion`} />
        <StatCard icon={XCircle} label="Stopped" value={totals.stopped} sub="failed or validation stopped" />
        <StatCard icon={Eye} label="Engaged" value={totals.engaged} sub={`${formatNumber(totals.averageSeconds)}s average`} />
        <StatCard icon={Download} label="Exports" value={totals.exports} sub="all report formats" />
      </div>

      <Panel title="How reports are used">
        <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2 xl:grid-cols-3">
          {BREAKDOWNS.map(({ list, title, labelOf }) => (
            <div key={list}>
              <h4 className="mb-2 font-semibold">{title}</h4>
              <Counts items={breakdowns[list].slice(0, LISTED)} labelOf={labelOf} empty="No data yet" />
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <Panel title="Practices and websites inspected" intro={shownOf(practices, 'The most inspected')}>
            <Table
              label="Inspected practices and websites" columns={PRACTICE_COLUMNS} rows={practices} rowKey={(row) => row.key}
              empty="No inspected websites in this period."
            />
          </Panel>
        </div>
        <Panel title="Interactions">
          <Counts items={breakdowns.events} labelOf={eventLabel} empty="No interactions yet." />
        </Panel>
      </div>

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
  const load = useCallback(async () => ({ figures: await callAdminApi(wanted.address), address: wanted.address }), [wanted]);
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
      </Panel>
      <LoadState loading={loading && !figures} error={error} retry={reload} />
      {figures && <Figures {...figures} />}
    </div>
  );
}
