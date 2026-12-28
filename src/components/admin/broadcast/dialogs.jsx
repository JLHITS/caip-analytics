import { useEffect, useState } from 'react';
import { Copy, FolderOpen, LoaderCircle, Send, Trash2 } from 'lucide-react';
import { emailProblems, subjectFor } from '../../../../api/_lib/broadcastEmail.js';
import { countAudience, deleteDraft, listEmails, sendToEveryone } from './api.js';
import { STARTERS } from './starters.js';
import { Dialog, Message, PRIMARY, SECONDARY } from './ui.jsx';

const when = (time) => new Date(time).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const people = (count) => `${count.toLocaleString('en-GB')} subscriber${count === 1 ? '' : 's'}`;

export function NewDialog({ onChoose, onClose }) {
  return (
    <Dialog title="Start a new email" onClose={onClose}>
      <ul className="space-y-2">
        {STARTERS.map((starter) => (
          <li key={starter.id}>
            <button type="button" onClick={() => onChoose(starter)} className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50">
              <strong className="block text-sm">{starter.name}</strong><span className="text-sm text-slate-600">{starter.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function statusOf({ status, sentAt, updatedAt, sent }) {
  if (status === 'sent') return `Sent to ${people(sent)}, ${when(sentAt)}`;
  if (status === 'sending') return `Started sending ${when(updatedAt)}`;
  return `Draft, saved ${when(updatedAt)}`;
}

export function OpenDialog({ onOpen, onClose }) {
  const [emails, setEmails] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    listEmails().then((list) => current && setEmails(list), (problem) => current && setError(problem.message));
    return () => { current = false; };
  }, []);
  const remove = async (item) => {
    if (!window.confirm(`Delete the draft “${item.heading || 'Untitled'}”?`)) return;
    try {
      await deleteDraft(item.id);
      setEmails((list) => list.filter((other) => other.id !== item.id));
    } catch (problem) {
      setError(problem.message);
    }
  };
  return (
    <Dialog title="Saved emails" wide onClose={onClose}>
      {error && <Message>{error}</Message>}
      {!emails && !error && <p className="text-sm text-slate-600">Loading…</p>}
      {emails?.length === 0 && <p className="text-sm text-slate-600">Nothing saved yet. Emails save themselves as you write.</p>}
      <ul className="divide-y divide-slate-200">
        {emails?.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="flex-1 min-w-48">
              <strong className="block text-sm break-words">{item.heading || 'Untitled'}</strong>
              <span className="text-xs text-slate-600">{statusOf(item)}</span>
            </div>
            <button type="button" className={SECONDARY} onClick={() => onOpen(item)}>{item.status === 'draft' ? <><FolderOpen size={15} />Open</> : <><Copy size={15} />Use again</>}</button>
            {item.status === 'draft' && <button type="button" aria-label={`Delete ${item.heading || 'untitled draft'}`} onClick={() => remove(item)} className="p-2 rounded-lg text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function NewsDialog({ newsItems, onChoose, onClose }) {
  return (
    <Dialog title="Add a news item" onClose={onClose}>
      {newsItems.length === 0 && <p className="text-sm text-slate-600">There are no news items yet. Write one on the News tab first.</p>}
      <ul className="space-y-2">
        {[...newsItems].sort((a, b) => Number(b.active) - Number(a.active)).map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => onChoose(item)} className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50">
              <strong className="block text-sm">{item.headline}{!item.active && <span className="font-normal text-slate-500"> (hidden on the site)</span>}</strong>
              <span className="text-xs text-slate-600 line-clamp-2">{item.body}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** The last look before an email goes to everyone. */
export function SendDialog({ id, email, news, tested, onSent, onClose }) {
  const [audience, setAudience] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    countAudience().then((count) => current && setAudience(count), (problem) => current && setError(problem.message));
    return () => { current = false; };
  }, []);
  const problems = emailProblems(email, { news });
  const blocked = problems.some((problem) => problem.level === 'error');
  const send = async () => {
    setSending(true);
    setError('');
    try {
      onSent(await sendToEveryone(id, email));
    } catch (problem) {
      setError(problem.offline ? 'We lost contact while sending, so some or all of it may have gone. Check recent dispatches on the Subscribers tab.' : problem.message);
      setSending(false);
    }
  };
  return (
    <Dialog title="Send to every subscriber" onClose={sending ? () => {} : onClose}>
      <div className="space-y-4">
        <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-slate-500">To</dt><dd className="font-semibold">{audience === null ? 'Counting…' : people(audience)}</dd>
          <dt className="text-slate-500">Subject</dt><dd className="font-semibold break-words">{subjectFor(email)}</dd>
        </dl>
        {problems.map((problem) => <Message key={problem.text} type={problem.level}>{problem.text}</Message>)}
        {!blocked && !tested && <Message type="warning">You haven’t sent yourself a test of this version.</Message>}
        {error && <Message>{error}</Message>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={SECONDARY} disabled={sending} onClick={onClose}>Keep editing</button>
          <button type="button" className={PRIMARY} disabled={blocked || sending || !audience} onClick={send}>
            {sending ? <><LoaderCircle size={15} className="animate-spin" />Sending…</> : <><Send size={15} />Send to {audience === null ? 'subscribers' : people(audience)}</>}
          </button>
        </div>
        {sending && <p role="status" className="text-sm text-slate-600">This can take a few minutes. Keep this page open.</p>}
      </div>
    </Dialog>
  );
}
