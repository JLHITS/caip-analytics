import { Loader2, LockKeyhole } from 'lucide-react';
import { signOut } from '../../utils/account.js';
import SignInForm from './SignInForm';
import { quietButton } from './styles.js';
import { useCheckedAccount } from './useAccount.js';

/**
 * Shows its page only to administrators, and a sign-in form to anyone else.
 * `children` is given the account. The server checks every request as well.
 */
export default function AdminGate({ title, children }) {
  const { checking, error, account } = useCheckedAccount();
  if (account?.isAdmin) return children(account);

  if (checking) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-24 text-sm text-slate-600">
        <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Checking your sign-in…
      </p>
    );
  }
  return (
    <section className="mx-auto my-12 max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
      <LockKeyhole size={26} className="text-teal-700" aria-hidden="true" />
      <h2 className="mb-1 mt-3 text-xl font-bold tracking-tight text-slate-900">{title}</h2>
      {account ? (
        <>
          <p className="text-sm text-slate-600">
            <strong className="break-all">{account.email}</strong> doesn’t have administrator access. Ask the CAIP owner to add you.
          </p>
          <button type="button" className={`${quietButton} mt-4`} onClick={() => signOut()}>Sign in with a different email</button>
        </>
      ) : (
        <>
          <p className="mb-5 text-sm text-slate-600">For CAIP administrators. Sign in with your NHS.net email.</p>
          {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
          <SignInForm />
        </>
      )}
    </section>
  );
}
