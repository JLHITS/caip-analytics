import { signOut } from '../../utils/account.js';
import ToolHeading from '../ui/ToolHeading';
import DetailsForm from './DetailsForm';
import { CheckingSignIn, GateCard } from './GateCard';
import SignInForm from './SignInForm';
import { quietButton } from './styles.js';
import { useCheckedAccount } from './useAccount.js';

/**
 * Stands in for a practice tool, or for something shared from one, until the
 * person has signed in and, the first time, said who they are.
 */
export default function ToolSignIn({ tool, title = `Sign in to use ${tool.title}` }) {
  const { checking, error, account } = useCheckedAccount();
  const heading = tool ? 'h2' : 'h1';
  return (
    <>
      {tool && <ToolHeading tool={tool}>{tool.description}</ToolHeading>}
      {checking && <CheckingSignIn />}
      {!checking && !account && (
        <GateCard heading={heading} title={title} error={error}
          intro="It’s free for anyone with an NHS.net email, and you’ll stay signed in on this device for 14 days.">
          <SignInForm />
        </GateCard>
      )}
      {!checking && account && (
        <GateCard heading={heading} title="Finish registering" intro="We only ask once, so we know who’s using CAIP.">
          <DetailsForm account={account} />
          <p className="mt-5 border-t border-slate-200 pt-4 text-sm text-slate-500">
            Signed in as <span className="break-all">{account.email}</span>.{' '}
            <button type="button" className={`${quietButton} underline`} onClick={() => signOut().catch(() => {})}>Use a different email</button>
          </p>
        </GateCard>
      )}
    </>
  );
}
