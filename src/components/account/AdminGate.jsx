import { signOut } from '../../utils/account.js';
import { CheckingSignIn, GateCard } from './GateCard';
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
  if (checking) return <CheckingSignIn />;
  return account ? (
    <GateCard title={title} intro={(
      <><strong className="break-all">{account.email}</strong> doesn’t have administrator access. Ask the CAIP owner to add you.</>
    )}>
      <button type="button" className={quietButton} onClick={() => signOut()}>Sign in with a different email</button>
    </GateCard>
  ) : (
    <GateCard title={title} error={error} intro="For CAIP administrators. Sign in with your NHS.net email.">
      <SignInForm />
    </GateCard>
  );
}
