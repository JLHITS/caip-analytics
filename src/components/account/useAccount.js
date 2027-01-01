import { useEffect, useState, useSyncExternalStore } from 'react';
import { checkAccount, getAccount, onAccountChange } from '../../utils/account.js';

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
  const [state, setState] = useState({ checking: true, error: '' });
  useEffect(() => {
    let current = true;
    checkAccount({ now: true }).then(
      () => current && setState({ checking: false, error: '' }),
      (error) => current && setState({ checking: false, error: error.message }),
    );
    return () => { current = false; };
  }, []);
  return { ...state, account: state.checking || state.error ? null : account };
}
