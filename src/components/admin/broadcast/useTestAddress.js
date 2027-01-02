import { useState } from 'react';

let last = '';

/** Where test emails go: to the administrator, or to whichever address they used last while the portal is open. */
export function useTestAddress(own) {
  const [address, setAddress] = useState(last || own);
  return { address, setAddress, remember: () => { last = address; } };
}
