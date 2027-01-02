import { useEffect, useState, useSyncExternalStore } from 'react';
import { checkAccount, getAccount, mayBeSignedIn, onAccountChange } from '../../utils/account.js';

/** The signed-in account or null, kept up to date across the page. */
export function useAccount() {
  const account = useSyncExternalStore(onAccountChange, getAccount);
  useEffect(() => { checkAccount().catch(() => {}); }, []);
  return account;
}

/**
 * The account as the server sees it right now, for pages that need one.
 * `checking` is true until the server has answered.
 */
export function useCheckedAccount() {
  const account = useSyncExternalStore(onAccountChange, getAccount);
  const [{ checking, error, unconfirmed }, setState] = useState(() => ({ checking: mayBeSignedIn(), error: '' }));
  useEffect(() => {
    let current = true;
    checkAccount({ now: true }).then(
      () => current && setState({ checking: false, error: '' }),
      // What this browser remembers is not enough. Signing in again is.
      (problem) => current && setState({ checking: false, error: problem.message, unconfirmed: getAccount() }),
    );
    return () => { current = false; };
  }, []);
  return { checking, error, account: checking || account === unconfirmed ? null : account };
}

/**
 * Who may use the practice tools: anyone signed in who has registered.
 * `opened` stays true once someone has been let in, so that a tool can wait out of
 * sight, with the person's work in it, if their sign-in ends while it is open.
 */
export function useToolAccess() {
  const account = useAccount();
  const registered = Boolean(account?.registered);
  const [openedBy, setOpenedBy] = useState(null);
  if (registered && !openedBy) setOpenedBy(account.email);

  const someoneElse = registered && openedBy && account.email !== openedBy;
  useEffect(() => {
    // Anything still on the page belongs to whoever was here before.
    if (someoneElse) window.location.reload();
  }, [someoneElse]);
  return { account, registered: registered && !someoneElse, opened: registered || Boolean(openedBy) };
}
