import { useEffect, useId, useState } from 'react';
import { LogOut, MonitorSmartphone, UserRound } from 'lucide-react';
import { deleteAccount, listDevices, signOut, signOutEverywhere } from '../../utils/account.js';
import SiteDialogHeading from '../modals/SiteDialogHeading';
import DetailsForm from './DetailsForm';
import SignInForm from './SignInForm';
import { useAccount } from './useAccount.js';
import { quietButton } from './styles.js';

const dateText = (value) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

function AccountDetails({ account, onEdit }) {
  const [devices, setDevices] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    listDevices().then((found) => current && setDevices(found), () => {});
    return () => { current = false; };
  }, []);

  const leave = async (work) => {
    setError('');
    try {
      await work();
      // A fresh page, so nothing of theirs is left on this one.
      window.location.assign('/');
    } catch (problem) {
      setError(problem.message);
    }
  };

  return (
    <div className="text-sm text-slate-600">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-bold text-slate-900">{account.name}</p>
          <p className="break-all">{account.email}</p>
          {account.organisation && <p className="mt-1">{account.organisation.name}</p>}
        </div>
        <button type="button" className={quietButton} onClick={onEdit}>Edit</button>
      </div>
      {account.isAdmin && <p className="mt-4"><a href="/admin" className="font-semibold text-teal-700 hover:underline">Open the admin portal</a></p>}

      <div className="mt-5 border-t border-slate-200 pt-4">
        <p>You’ll stay signed in on this device until {dateText(account.signedInUntil)}.</p>
        {devices?.length > 1 && (
          <ul className="mt-3 space-y-1.5" aria-label="Where you’re signed in">
            {devices.map((device, index) => (
              <li key={index} className="flex items-center gap-2">
                <MonitorSmartphone size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
                {device.device}{device.current ? ' (this device)' : `, last used ${dateText(device.lastUsedAt)}`}
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" className="inline-flex items-center gap-2 rounded-full border border-slate-300 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50"
          onClick={() => leave(signOut)}>
          <LogOut size={15} aria-hidden="true" /> Sign out
        </button>
        {devices?.length > 1 && <button type="button" className={quietButton} onClick={() => leave(signOutEverywhere)}>Sign out on every device</button>}
        {!account.isAdmin && (
          <button type="button" className={`${quietButton} ${confirming ? 'text-red-700' : ''}`}
            onClick={() => (confirming ? leave(deleteAccount) : setConfirming(true))}>
            {confirming ? 'Delete for good?' : 'Delete my account'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Sign in, register, or look after an account, whichever the person needs next. */
export default function AccountDialog({ onClose }) {
  const id = useId();
  const account = useAccount();
  const [editing, setEditing] = useState(false);
  // Opened to look after an account, rather than to sign in and carry on.
  const [managing] = useState(Boolean(account?.registered));

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const registering = Boolean(account) && !account.registered;
  const title = !account ? 'Sign in to CAIP' : registering ? 'Finish registering' : 'Your account';
  const intro = !account ? 'For anyone with an NHS.net email' : registering ? 'We only ask once, so we know who’s using CAIP' : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(event) => event.stopPropagation()}
        className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 text-left text-slate-900 shadow-2xl">
        <SiteDialogHeading icon={UserRound} title={title} id={`${id}-title`} onClose={onClose}>{intro}</SiteDialogHeading>
        {!account && <SignInForm onSignedIn={(signedIn) => { if (signedIn.registered) onClose(); }} />}
        {account && (registering || editing) && (
          <DetailsForm account={account} onSaved={() => (registering ? onClose() : setEditing(false))} onCancel={editing ? () => setEditing(false) : undefined} />
        )}
        {managing && account && !registering && !editing && <AccountDetails account={account} onEdit={() => setEditing(true)} />}
      </div>
    </div>
  );
}
