import { useRef, useState } from 'react';
import { Download, FileUp, Trash2 } from 'lucide-react';
import Card from '../ui/Card';
import { downloadAuditsOverview, formatDate } from '../../utils/practiceWebsite/exports';
import { deleteSavedAudit, listSavedAudits, loadSavedAudit } from '../../utils/practiceWebsite/savedAudits';
import { Button } from './shared';

const FIRST = 8;

/** Audits kept in this browser, and a way to open one exported from another. */
export default function SavedAudits({ onOpen, onOpenFile, onCheckAgain }) {
  const [entries, setEntries] = useState(listSavedAudits);
  const [confirming, setConfirming] = useState('');
  const [message, setMessage] = useState('');
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef(null);

  const openFile = async (event) => {
    const [file] = event.target.files || [];
    event.target.value = '';
    if (!file) return;
    setMessage('');
    try {
      onOpenFile(await file.text());
    } catch (problem) {
      setMessage(problem?.message || 'That file could not be read.');
    }
  };

  const open = (entry) => {
    const audit = loadSavedAudit(entry.id);
    if (audit) onOpen(audit);
    else {
      setEntries(deleteSavedAudit(entry.id));
      setMessage('That audit could no longer be read, so it was removed from the list.');
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="font-bold text-slate-900">Your audits</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            {entries.length
              ? 'Saved in this browser only. Export an audit file to keep a copy or share it.'
              : 'Audits you run are saved here, in this browser only, so you can return to them and see what has changed next time.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={openFile} className="sr-only" tabIndex={-1} aria-label="Audit file" />
          <Button icon={FileUp} onClick={() => fileRef.current?.click()}>Open an audit file</Button>
          {entries.length > 1 && (
            <Button icon={Download} onClick={() => downloadAuditsOverview(entries.map((entry) => loadSavedAudit(entry.id)).filter(Boolean))}>Download all as CSV</Button>
          )}
        </div>
      </div>
      <p role="status" className="text-sm font-medium text-red-700">{message}</p>

      {entries.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
          {(showAll ? entries : entries.slice(0, FIRST)).map((entry) => {
            const name = entry.name || entry.host;
            const date = formatDate(entry.inspectedAt);
            return (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{name} {entry.odsCode && <span className="font-normal text-slate-500">{entry.odsCode}</span>}</p>
                  <p className="text-sm text-slate-600">
                    {date}. {entry.well} Well, {entry.adequate} Adequate, {entry.inadequate} Inadequate.
                    {entry.reviewed > 0 && ` ${entry.reviewed} rated by a person.`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {confirming === entry.id ? (
                    <>
                      <Button onClick={() => { setEntries(deleteSavedAudit(entry.id)); setConfirming(''); }} className="border-red-300 text-red-800 hover:border-red-400 hover:bg-red-50 hover:text-red-900">Delete for good</Button>
                      <Button quiet onClick={() => setConfirming('')}>Keep</Button>
                    </>
                  ) : (
                    <>
                      <Button onClick={() => open(entry)} aria-label={`Open the audit of ${name} from ${date}`}>Open</Button>
                      {entry.url && <Button onClick={() => onCheckAgain(entry)} aria-label={`Check again: ${name}`}>Check again</Button>}
                      <Button quiet icon={Trash2} onClick={() => setConfirming(entry.id)} aria-label={`Delete the audit of ${name} from ${date}`} />
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {entries.length > FIRST && (
        <Button onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>
          {showAll ? `Show the latest ${FIRST} only` : `Show all ${entries.length}`}
        </Button>
      )}
    </Card>
  );
}
