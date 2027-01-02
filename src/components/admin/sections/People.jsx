import { useCallback, useState } from 'react';
import { RefreshCw, UserPlus } from 'lucide-react';
import { callAdminApi } from '../../../utils/account';
import { useSettled } from '../dashboard/figures';
import { formatNumber, formatTime } from '../portal/format';
import { useLoad, useTask } from '../portal/hooks';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Stat, Stats, Status, Table } from '../portal/ui';

const WORKPLACES = { practice: 'GP practice', pcn: 'PCN', icb: 'ICB', other: 'Other NHS organisation' };

function Access({ person }) {
  if (person.blockedAt) return <Status tone="error">Blocked</Status>;
  if (person.isAdmin) return <Status tone="success">{person.isOwner ? 'Owner' : 'Administrator'}</Status>;
  return person.registeredAt ? 'Practice tools' : <Status>Not registered</Status>;
}

const Workplace = ({ organisation }) => (organisation
  ? <>{organisation.name}<small>{[WORKPLACES[organisation.type], organisation.code].filter(Boolean).join(' ')}</small></>
  : '–');

function GiveAccess({ task, change }) {
  const [email, setEmail] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    const given = await change('give-admin', { email: address }, `${address} can now sign in at caip.app/admin.`);
    if (given) setEmail('');
  };
  return (
    <Panel title="Give someone admin access" intro="They can use every part of this portal, and are emailed about problems with CAIP. Only you, the owner, can give admin access or take it away.">
      <form className="ap-form-row" onSubmit={submit}>
        <label className="ap-field">
          NHS.net email address
          <input type="email" required placeholder="name@nhs.net" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <Button kind="primary" type="submit" icon={UserPlus} busy={task.busy === 'give-admin'} disabled={Boolean(task.busy)}>Give admin access</Button>
      </form>
    </Panel>
  );
}

/** What the signed-in administrator may do to this person's account. */
function Actions({ admin, person, task, change }) {
  if (person.isOwner || (person.isAdmin && !admin.isOwner)) return null;
  const { id, email, isAdmin, blockedAt } = person;
  const button = (action, label, done, question) => {
    const shared = { kind: 'quiet', busy: task.busy === `${action}-${id}`, disabled: Boolean(task.busy), 'aria-label': `${label}: ${email}` };
    const run = () => change(action, { id, ...(action === 'give-admin' && { email }) }, done, `${action}-${id}`);
    return question
      ? <ConfirmButton {...shared} question={question} onConfirm={run}>{label}</ConfirmButton>
      : <Button {...shared} onClick={run}>{label}</Button>;
  };
  return (
    <div className="ap-actions">
      {admin.isOwner && (isAdmin
        ? button('remove-admin', 'Remove admin', `${email} no longer has admin access.`, 'Remove access?')
        : !blockedAt && button('give-admin', 'Make admin', `${email} can now sign in at caip.app/admin.`, 'Give admin access?'))}
      {blockedAt
        ? button('unblock', 'Unblock', `${email} can sign in again.`)
        : button('block', 'Block', `${email} has been signed out and cannot sign in.`, 'Block and sign out?')}
      {button('delete', 'Delete', `${email}’s account has been deleted.`, 'Delete for good?')}
    </div>
  );
}

/** Everyone who has signed in, and who may use this portal. */
export default function People({ admin }) {
  const [search, setSearch] = useState('');
  const wanted = useSettled(search.trim());
  const load = useCallback(() => callAdminApi(`/api/admin/people?${new URLSearchParams({ search: wanted })}`), [wanted]);
  const { data, loading, error, reload } = useLoad(load);
  const task = useTask();
  const change = (action, details, done, name = action) => task.run(name, async () => {
    await callAdminApi('/api/admin/people', { action, ...details });
    await reload();
    return done;
  });

  return (
    <Page
      title="People" intro="Everyone who has signed in to CAIP, and who can use this portal."
      actions={data && <Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>}
    >
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {admin.isOwner && <GiveAccess task={task} change={change} />}
      <LoadState loading={loading && !data} error={error} retry={reload} />
      {data && (
        <>
          <Panel>
            <Stats>
              <Stat label="Registered" value={formatNumber(data.totals.registered)} />
              <Stat label="Signed in, not registered" value={formatNumber(data.totals.people - data.totals.registered)} />
              <Stat label="Signed in this month" value={formatNumber(data.totals.recent)} detail="In the last 30 days" />
              <Stat label="Administrators" value={formatNumber(data.totals.admins)} />
            </Stats>
          </Panel>
          <Panel>
            <div className="ap-form-row">
              <label className="ap-field">
                Find someone
                <input type="search" placeholder="Name, email or organisation" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <p role="status" className="py-2 text-slate-600">
                {data.more ? `The first ${formatNumber(data.accounts.length)} are shown. Search to find others.` : `${formatNumber(data.accounts.length)} shown`}
              </p>
            </div>
            <Table
              label="People" rows={data.accounts} empty={wanted ? 'Nobody matches.' : 'Nobody has signed in yet.'}
              columns={[
                { key: 'person', label: 'Person', render: ({ name, email }) => <>{name || email}{name && <small>{email}</small>}</> },
                { key: 'organisation', label: 'Works at', render: Workplace },
                { key: 'access', label: 'Access', render: (person) => <Access person={person} /> },
                { key: 'lastSignedInAt', label: 'Last signed in', render: ({ lastSignedInAt }) => (lastSignedInAt ? formatTime(lastSignedInAt) : 'Not yet') },
                { key: 'actions', label: 'Change', render: (person) => <Actions admin={admin} person={person} task={task} change={change} /> },
              ]}
            />
          </Panel>
        </>
      )}
    </Page>
  );
}
