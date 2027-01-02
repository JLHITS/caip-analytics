import { useState } from 'react';
import { CircleCheck, Send, TriangleAlert } from 'lucide-react';
import { useTask } from '../portal/hooks.js';
import { Button, Notice, Panel } from '../portal/ui';
import { formatNumber } from '../portal/format.js';
import { sendToTheRest } from './api.js';
import Composer from './Composer.jsx';
import { NewDialog, OpenDialog } from './dialogs.jsx';
import { blankEmail } from './starters.js';
import { describeMissed, people } from './words.js';
import { hasContent, newEmailId, readLocal, signature, writeLocal } from './working.js';
import './broadcast.css';

const fresh = (email = blankEmail()) => ({ id: newEmailId(), email, saved: null });

function resume() {
  const kept = readLocal();
  return kept && hasContent(kept.email) ? kept : fresh();
}

function Sent({ id, outcome, onNew }) {
  const [result, setResult] = useState(outcome);
  const task = useTask();
  const missed = result.sent > 0 ? result.failed + result.remaining : 0;
  const allWell = result.sent > 0 && missed === 0;
  const Icon = allWell ? CircleCheck : TriangleAlert;
  const finish = () => task.run('send', async () => {
    const rest = await sendToTheRest(id);
    setResult((before) => ({ ...rest, sent: before.sent + rest.sent, targeted: before.targeted }));
  });
  return (
    <Panel>
      <div role="status" className="grid justify-items-center gap-3 max-w-xl mx-auto py-6 text-center">
        <Icon size={38} className={allWell ? 'text-emerald-700' : 'text-amber-700'} aria-hidden="true" />
        <h3 className="text-lg font-bold">{result.sent ? `Sent to ${formatNumber(result.sent)} of ${people(result.targeted)}` : 'Nobody was sent this email'}</h3>
        <p className="text-slate-600">
          {!result.sent ? `${result.failures[0]?.error || 'The email service didn’t accept it.'} It’s still a draft, under Saved emails.`
            : describeMissed(result) || 'It’s kept under Saved emails if you want to use it again.'}
        </p>
        {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
        <div className="ap-actions">
          {missed > 0 && <Button kind="primary" icon={Send} busy={Boolean(task.busy)} onClick={finish}>Send to the {formatNumber(missed)} who didn’t get it</Button>}
          <Button kind={missed > 0 ? 'plain' : 'primary'} disabled={Boolean(task.busy)} onClick={onNew}>Write another</Button>
        </div>
      </div>
    </Panel>
  );
}

/** Write, preview and send an email to every subscriber. */
export default function BroadcastStudio({ newsItems, adminEmail }) {
  const [working, setWorking] = useState(resume);
  const [dialog, setDialog] = useState(null);
  const [sent, setSent] = useState(null);
  const load = (next) => { setWorking(next); setSent(null); setDialog(null); };

  return (
    <>
      {sent ? <Sent id={sent.id} outcome={sent.outcome} onNew={() => setDialog('new')} /> : (
        <Composer
          key={working.id} id={working.id} initial={working.email} saved={working.saved}
          newsItems={newsItems} adminEmail={adminEmail}
          onNew={() => setDialog('new')} onOpen={() => setDialog('open')}
          onSent={(id, outcome) => { writeLocal(null); setSent({ id, outcome }); }}
        />
      )}
      {dialog === 'new' && <NewDialog onClose={() => setDialog(null)} onChoose={(starter) => load(fresh(starter.build(newsItems)))} />}
      {dialog === 'open' && (
        <OpenDialog
          onClose={() => setDialog(null)}
          onOpen={({ id, email, status }) => load(status === 'draft' ? { id, email, saved: signature(email) } : fresh(email))}
        />
      )}
    </>
  );
}
