import { useId, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { saveAccountDetails } from '../../utils/account.js';
import OrganisationPicker from './OrganisationPicker';
import { field, fieldLabel, primaryButton, quietButton } from './styles.js';

/** Who the person is and where they work: registration, and changes to it later. */
export default function DetailsForm({ account, onSaved, onCancel }) {
  const id = useId();
  const [name, setName] = useState(account.name);
  const [organisation, setOrganisation] = useState(account.organisation || { type: '', code: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await saveAccountDetails({ name, organisation });
      onSaved?.(saved);
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={save}>
      <label htmlFor={`${id}-name`} className={fieldLabel}>Full name</label>
      <input id={`${id}-name`} autoComplete="name" value={name} disabled={busy} className={field(false)}
        onChange={(event) => setName(event.target.value)} />
      <OrganisationPicker value={organisation} disabled={busy} onChange={setOrganisation} />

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
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {busy ? 'Saving…' : account.registered ? 'Save' : 'Register'}
        </button>
      </div>
    </form>
  );
}
