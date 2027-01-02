import { useCallback } from 'react';
import { Activity } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import { formatBytes, formatNumber, formatTime } from '../portal/format.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, LoadState, Meter, Notice, Page, Panel, Status, Table } from '../portal/ui';

const PATH = '/api/admin/database';
const STATES = {
  critical: { tone: 'error', text: 'Act now' },
  warning: { tone: 'warning', text: 'Look into this' },
  unknown: { tone: 'waiting', text: 'Not known' },
  ok: { tone: 'success', text: 'Fine' },
};
const ORDER = Object.keys(STATES);
const METERS = ['storage', 'compute', 'transfer'];
const State = ({ of }) => <Status tone={STATES[of].tone}>{STATES[of].text}</Status>;

function Overall({ latest }) {
  if (!latest) return <Notice tone="info">The database has not been checked yet.</Notice>;
  const count = latest.results.filter(({ status }) => status === 'warning' || status === 'critical').length;
  const unknown = latest.results.filter(({ status }) => status === 'unknown').map(({ name }) => name);
  const allClear = !count && !unknown.length;
  const title = count ? `${count === 1 ? 'One thing needs' : `${count} things need`} attention.`
    : allClear ? 'Everything is fine.' : 'Some results are unavailable.';
  return (
    <Notice tone={count || allClear ? STATES[latest.status].tone : 'info'} title={title}>
      {unknown.length > 0 && <p>CAIP could not check {unknown.join(', ')}.</p>}
      <p>Checked {formatTime(latest.at)}{latest.trigger === 'scheduled' ? '' : ` by ${latest.trigger}`}.</p>
    </Notice>
  );
}

function PlanChoice({ value, task, reload }) {
  const choose = (event) => task.run('plan', async () => {
    await callPrivateApi('/api/admin/settings', { name: 'neonPlan', value: event.target.value });
    await callPrivateApi(PATH, {});
    await reload();
    return 'The plan has been changed and everything checked again.';
  });
  return (
    <label className="ap-field">
      Which Neon plan CAIP is on
      <select value={value} disabled={task.busy === 'plan'} onChange={choose}>
        <option value="free">Free</option>
        <option value="launch">Launch</option>
      </select>
    </label>
  );
}

function PlanUse({ state, task, reload }) {
  const { latest, neonPlan, hasNeonKey } = state;
  const found = (id) => latest?.results.find((result) => result.id === id);
  const meters = METERS.map(found).filter((result) => result?.reading);
  return (
    <Panel title="Neon plan" intro={hasNeonKey ? found('plan')?.summary : 'What the plan allows each month, and how much of it is used.'}>
      {meters.map(({ id, name, status, used, limit, reading }) => (
        limit
          ? <Meter key={id} label={name} used={used} limit={limit} text={reading} tone={status === 'ok' ? 'info' : STATES[status].tone} />
          : <p key={id}><strong>{name}:</strong> {reading}</p>
      ))}
      {!hasNeonKey && (
        <>
          <Notice tone="info" title="Compute hours and network transfer are not being watched yet.">
            <p>Only Neon knows them, and CAIP needs a key to ask. Setting one up takes a few minutes:</p>
            <ol>
              <li>In Vercel, open Storage, choose caip-analytics and press <b>Open in Neon</b>.</li>
              <li>In Neon, open the organisation’s Settings, then API keys. Create a <b>project-scoped</b> key for caip-analytics and copy it.</li>
              <li>In Vercel, open the caip-analytics project’s Settings, then Environment Variables. Save the key as <code>NEON_API_KEY</code> for Production, then redeploy.</li>
            </ol>
          </Notice>
          <PlanChoice value={neonPlan} task={task} reload={reload} />
        </>
      )}
    </Panel>
  );
}

const CHECK_COLUMNS = [
  { key: 'name', label: 'What' },
  { key: 'status', label: 'State', render: ({ status }) => <State of={status} /> },
  { key: 'summary', label: 'What was found', render: ({ summary, advice }) => <>{summary}{advice && <small>{advice}</small>}</> },
];
const ALERT_COLUMNS = [
  { key: 'message', label: 'What' },
  { key: 'level', label: 'How serious', render: ({ level }) => <State of={level} /> },
  { key: 'since', label: 'Started', render: ({ since }) => formatTime(since) },
  { key: 'until', label: 'Ended', render: ({ until }) => (until ? formatTime(until) : 'Still going on') },
];
const TABLE_COLUMNS = [
  { key: 'name', label: 'Table', render: ({ name, about }) => <>{name}{about && <small>{about}</small>}</> },
  { key: 'rows', label: 'Rows, roughly', numeric: true, render: ({ rows }) => formatNumber(rows) },
  { key: 'bytes', label: 'Size', numeric: true, render: ({ bytes }) => formatBytes(bytes) },
];

/** How the Neon database is doing, how much of its plan is used, and what has gone wrong lately. */
export default function DatabaseHealth({ go }) {
  const { data: state, error, loading, reload } = useLoad(useCallback(() => callPrivateApi(PATH), []));
  const task = useTask();
  const checkNow = () => task.run('check', async () => {
    await callPrivateApi(PATH, {});
    await reload();
    return 'Everything has been checked again.';
  });

  return (
    <Page
      title="Database health"
      intro="CAIP checks its database every six hours, and sooner if something goes wrong. Administrators are emailed when something needs attention."
      actions={state && <Button kind="primary" icon={Activity} busy={task.busy === 'check'} onClick={checkNow}>Check now</Button>}
    >
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {!state && <LoadState loading={loading} error={error} retry={reload} />}
      {state && (
        <>
          <Overall latest={state.latest} />
          <PlanUse state={state} task={task} reload={reload} />
          {state.latest && (
            <Panel title="Checks">
              <Table label="Checks" columns={CHECK_COLUMNS}
                rows={[...state.latest.results].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))} />
            </Panel>
          )}
          <Panel
            title="Alerts"
            intro={`Emailed to ${state.emailed.join(', ')}, when each one starts and again if it gets worse.`}
            actions={<Button onClick={() => go('people')}>Change who is emailed</Button>}
          >
            <Table label="Alerts" columns={ALERT_COLUMNS} rows={[...state.alerts, ...state.past]} rowKey={({ key }) => key}
              empty="Nothing has needed attention in the last three months." />
          </Panel>
          <Panel title="Where the space goes" intro="The largest tables in the database.">
            <Table label="Largest tables" columns={TABLE_COLUMNS} rows={state.tables} rowKey={({ name }) => name} />
          </Panel>
        </>
      )}
    </Page>
  );
}
