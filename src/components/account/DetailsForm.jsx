import { useId, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { saveAccountDetails } from '../../utils/account.js';
import { searchPracticesByName } from '../../utils/practiceSearch.js';
import PracticeLookup from '../ui/PracticeLookup';
import { field, fieldLabel, primaryButton, quietButton } from './styles.js';

const ROLES = [
  'GP',
  'Practice or business manager',
  'Nurse or other clinician',
  'Reception or administration',
  'PCN role',
  'ICB role',
  'Regional or national NHS role',
  'Other NHS role',
];

/** Who the person is and where they work: registration, and changes to it later. */
export default function DetailsForm({ account, onSaved, onCancel }) {
  const id = useId();
  const [name, setName] = useState(account.name);
  const [jobRole, setJobRole] = useState(account.jobRole);
  const [practice, setPractice] = useState(account.odsCode ? { odsCode: account.odsCode, practiceName: account.practiceName } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await saveAccountDetails({ name, jobRole, odsCode: practice?.odsCode || '', practiceName: practice?.practiceName || '' }));
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={save}>
      <label htmlFor={`${id}-name`} className={fieldLabel}>Your name</label>
      <input id={`${id}-name`} autoComplete="name" value={name} disabled={busy} className={field(false)}
        onChange={(event) => setName(event.target.value)} />

      <label htmlFor={`${id}-role`} className={`${fieldLabel} mt-4`}>Your role</label>
      <select id={`${id}-role`} value={jobRole} disabled={busy} className={field(false)} onChange={(event) => setJobRole(event.target.value)}>
        <option value="">Choose your role</option>
        {ROLES.map((role) => <option key={role}>{role}</option>)}
      </select>

      <p className={`${fieldLabel} mt-4`}>Your practice <span className="font-normal text-slate-500">(optional)</span></p>
      {practice ? (
        <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{practice.practiceName || practice.odsCode}</p>
            <p className="mt-0.5 text-xs text-slate-500">{practice.odsCode}</p>
          </div>
          <button type="button" className={quietButton} disabled={busy} onClick={() => setPractice(null)}>Change</button>
        </div>
      ) : (
        <div className="mt-1.5">
          <PracticeLookup
            onSelect={setPractice} searchFn={searchPracticesByName} showLabel={false} searchDescription={null} helperText={null}
            placeholder="Search practice name, ODS code or postcode"
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-red-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
        </p>
      )}
      <p className="mt-4 text-xs text-slate-500">
        We use these details to run your account and to understand who uses CAIP. We don’t share them, and you can delete your account at any time.
      </p>
      <div className="mt-5 flex items-center justify-end gap-4">
        {onCancel && <button type="button" className={quietButton} disabled={busy} onClick={onCancel}>Cancel</button>}
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
