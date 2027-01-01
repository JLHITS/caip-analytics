import { lazy, Suspense, useState } from 'react';
import { UserRound } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useAccount } from './useAccount.js';

const AccountDialog = lazy(() => import('./AccountDialog'));

/** "Sign in" in the site header, or the person's name once they have. */
export default function AccountButton({ className = '' }) {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const firstName = account?.name.split(' ')[0];

  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <UserRound size={16} aria-hidden="true" /> {account ? firstName || 'Your account' : 'Sign in'}
      </button>
      {open && createPortal(<Suspense fallback={null}><AccountDialog onClose={() => setOpen(false)} /></Suspense>, document.body)}
    </>
  );
}
