import { useState } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import Composer from './Composer.jsx';
import { NewDialog, OpenDialog } from './dialogs.jsx';
import { blankEmail } from './starters.js';
import { PRIMARY } from './ui.jsx';
import { hasContent, newEmailId, readLocal, signature, writeLocal } from './working.js';
import './broadcast.css';

const fresh = (email = blankEmail()) => ({ id: newEmailId(), email, saved: null });

function resume() {
  const kept = readLocal();
  return kept && hasContent(kept.email) ? kept : fresh();
}

function Sent({ result, onNew }) {
  const Icon = result.failed ? TriangleAlert : CircleCheck;
  return (
    <div role="status" className="max-w-lg mx-auto my-10 p-8 text-center bg-white border border-slate-200 rounded-2xl">
      <Icon size={40} className={`mx-auto mb-3 ${result.failed ? 'text-amber-600' : 'text-emerald-600'}`} />
      <h2 className="text-lg font-bold text-slate-900">{result.sent ? `Sent to ${result.sent} of ${result.targeted} subscribers` : 'Nobody was sent this email'}</h2>
      <p className="mt-2 mb-5 text-sm text-slate-600">
        {!result.sent ? `${result.failures?.[0]?.error || 'The email service didn’t accept it.'} It’s still a draft, under Saved emails.`
          : result.failed ? `It couldn’t be delivered to ${result.failed}: ${result.failures.slice(0, 10).map((failure) => failure.email).join(', ')}${result.failed > 10 ? ' and others' : ''}.`
            : 'It’s kept under Saved emails if you want to use it again.'}
      </p>
      <button type="button" className={PRIMARY} onClick={onNew}>Write another</button>
    </div>
  );
}

/** Write, preview and send an email to every subscriber. */
export default function BroadcastStudio({ newsItems, adminEmail, onSent }) {
  const [working, setWorking] = useState(resume);
  const [dialog, setDialog] = useState(null);
  const [result, setResult] = useState(null);
  const load = (next) => { setWorking(next); setResult(null); setDialog(null); };

  return (
    <>
      {result ? <Sent result={result} onNew={() => setDialog('new')} /> : (
        <Composer
          key={working.id} id={working.id} initial={working.email} saved={working.saved}
          newsItems={newsItems} adminEmail={adminEmail}
          onNew={() => setDialog('new')} onOpen={() => setDialog('open')}
          onSent={(outcome) => { writeLocal(null); setResult(outcome); onSent(); }}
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
