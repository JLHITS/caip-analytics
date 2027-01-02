import { Copy, FolderOpen, Send, Trash2 } from 'lucide-react';
import { emailProblems, subjectFor } from '../../../../api/_lib/broadcastEmail.js';
import { formatNumber, formatTime } from '../portal/format.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, ConfirmButton, LoadState, Notice } from '../portal/ui';
import { countAudience, deleteDraft, listEmails, sendToEveryone, sendToTheRest } from './api.js';
import { STARTERS } from './starters.js';
import { Dialog } from './ui.jsx';
import { describeResult, people } from './words.js';

const OPTION = 'w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50';

export function NewDialog({ onChoose, onClose }) {
  return (
    <Dialog title="Start a new email" onClose={onClose}>
      <ul className="grid gap-2">
        {STARTERS.map((starter) => (
          <li key={starter.id}>
            <button type="button" onClick={() => onChoose(starter)} className={OPTION}>
              <strong className="block">{starter.name}</strong><span className="text-slate-600">{starter.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function statusOf({ status, sentAt, updatedAt, sent, targeted }) {
  if (status === 'sent') return `Sent to ${formatNumber(sent)}${targeted > sent ? ` of ${formatNumber(targeted)}` : ''} subscribers, ${formatTime(sentAt)}`;
  if (status === 'sending') return `Being sent since ${formatTime(updatedAt)}`;
  if (status === 'stopped') return `Stopped before everyone had it, ${formatTime(updatedAt)}`;
  return `Draft, saved ${formatTime(updatedAt)}`;
}

export function OpenDialog({ onOpen, onClose }) {
  const { data: emails, error, loading, reload } = useLoad(listEmails);
  const task = useTask();
  const remove = ({ id }) => task.run(id, async () => {
    await deleteDraft(id);
    await reload();
    return 'The draft was deleted.';
  });
  const finish = ({ id }) => task.run(id, async () => {
    const result = await sendToTheRest(id);
    await reload();
    return describeResult(result);
  });
  return (
    <Dialog title="Saved emails" wide onClose={onClose}>
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      <LoadState loading={loading && !emails} error={error} retry={reload} />
      {emails?.length === 0 && <p className="text-slate-600">Nothing saved yet. Emails save themselves as you write.</p>}
      <ul className="divide-y divide-slate-200">
        {emails?.map((item) => {
          const name = item.email.heading || 'Untitled';
          return (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <strong className="block break-words">{name}</strong>
                <span className="text-slate-600">{statusOf(item)}</span>
              </div>
              <div className="ap-actions">
                {['sent', 'stopped'].includes(item.status) && item.unsent > 0 && (
                  <ConfirmButton icon={Send} question={`Send it to ${people(item.unsent)} now?`} busy={task.busy === item.id} disabled={Boolean(task.busy)} onConfirm={() => finish(item)}>
                    Send to the {formatNumber(item.unsent)} who didn’t get it
                  </ConfirmButton>
                )}
                <Button icon={item.status === 'draft' ? FolderOpen : Copy} disabled={Boolean(task.busy)} onClick={() => onOpen(item)}>{item.status === 'draft' ? 'Open' : 'Use again'}</Button>
                {item.status === 'draft' && <ConfirmButton kind="quiet" icon={Trash2} question="Delete this draft?" disabled={Boolean(task.busy)} onConfirm={() => remove(item)} aria-label={`Delete ${name}`}>Delete</ConfirmButton>}
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

export function NewsDialog({ newsItems, onChoose, onClose }) {
  return (
    <Dialog title="Add a news item" onClose={onClose}>
      {newsItems.length === 0 && <p className="text-slate-600">There are no news items yet. Write one on the News page first.</p>}
      <ul className="grid gap-2">
        {[...newsItems].sort((a, b) => Number(b.active) - Number(a.active)).map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => onChoose(item)} className={OPTION}>
              <strong className="block">{item.headline}{!item.active && <span className="font-normal text-slate-500"> (hidden on the site)</span>}</strong>
              <span className="text-slate-600 line-clamp-2">{item.body}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** The last look before an email goes to everyone. */
export function SendDialog({ id, email, news, tested, onSent, onClose }) {
  const { data: audience, error } = useLoad(countAudience);
  const task = useTask();
  const problems = emailProblems(email, { news });
  const blocked = problems.some((problem) => problem.level === 'error');
  const sending = Boolean(task.busy);
  const send = () => task.run('send', async () => { onSent(await sendToEveryone(id, email)); });
  const problem = error || task.message?.text;
  return (
    <Dialog title="Send to every subscriber" onClose={sending ? () => {} : onClose}>
      <div className="grid gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-slate-500">To</dt><dd className="font-semibold">{audience === null ? 'Counting…' : people(audience)}</dd>
          <dt className="text-slate-500">Subject</dt><dd className="font-semibold break-words">{subjectFor(email)}</dd>
        </dl>
        {problems.map(({ level, text }) => <Notice key={text} tone={level}>{text}</Notice>)}
        {!blocked && !tested && <Notice tone="warning">You haven’t sent yourself a test of this version.</Notice>}
        {problem && <Notice tone="error">{problem}</Notice>}
        <div className="ap-actions justify-end">
          <Button disabled={sending} onClick={onClose}>Keep editing</Button>
          <Button kind="primary" icon={Send} busy={sending} disabled={blocked || !audience} onClick={send}>
            {sending ? 'Sending…' : `Send to ${audience === null ? 'subscribers' : people(audience)}`}
          </Button>
        </div>
        {sending && <p role="status" className="text-slate-600">This can take a few minutes. Keep this page open.</p>}
      </div>
    </Dialog>
  );
}
