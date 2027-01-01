import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { sendSignInCode, signIn } from '../../utils/account.js';
import { NHS_NET_EMAIL_ERROR, isNhsNetEmail } from '../../utils/nhsEmail.js';
import { field, fieldLabel, primaryButton, quietButton } from './styles.js';

const RESEND_SECONDS = 45;

/** Sign in with an NHS.net address and the six-digit code emailed to it. */
export default function SignInForm({ onSignedIn }) {
  const id = useId();
  const input = useRef(null);
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => { input.current?.focus(); }, [step]);
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const attempt = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (problem) {
      setError(problem.message);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () => attempt(async () => {
    if (!isNhsNetEmail(email)) throw new Error(NHS_NET_EMAIL_ERROR);
    await sendSignInCode(email.trim());
    setCode('');
    setResendIn(RESEND_SECONDS);
    setStep('code');
  });

  const submitCode = (digits) => attempt(async () => {
    if (digits.length !== 6) throw new Error('Enter the 6-digit code from the email.');
    const account = await signIn(email.trim(), digits);
    onSignedIn?.(account);
  });

  const changeCode = (value) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setError('');
    // Nothing else to fill in, so the sixth digit is enough.
    if (digits.length === 6 && digits !== code) submitCode(digits);
  };

  const problem = error && (
    <p id={`${id}-error`} role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-red-700">
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
    </p>
  );
  const described = `${id}-hint${error ? ` ${id}-error` : ''}`;

  if (step === 'email') {
    return (
      <form noValidate onSubmit={(event) => { event.preventDefault(); sendCode(); }}>
        <label htmlFor={`${id}-email`} className={fieldLabel}>NHS.net email address</label>
        <input
          ref={input} id={`${id}-email`} type="email" inputMode="email" autoComplete="email" placeholder="name@nhs.net"
          value={email} disabled={busy} aria-invalid={Boolean(error)} aria-describedby={described} className={field(error)}
          onChange={(event) => { setEmail(event.target.value); setError(''); }}
        />
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-slate-500">We’ll email you a 6-digit code. There’s no password.</p>
        {problem}
        <button type="submit" disabled={busy} className={`${primaryButton} mt-5 w-full`}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {busy ? 'Sending code…' : 'Email me a code'}
        </button>
      </form>
    );
  }

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); submitCode(code); }}>
      <p className="text-sm text-slate-600">We’ve sent a code to <strong className="break-all">{email.trim()}</strong>. It lasts 10 minutes.</p>
      <label htmlFor={`${id}-code`} className={`${fieldLabel} mt-4`}>6-digit code</label>
      <input
        ref={input} id={`${id}-code`} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={12}
        value={code} disabled={busy} aria-invalid={Boolean(error)} aria-describedby={described}
        className={`${field(error)} text-center font-mono text-2xl tracking-[0.35em]`}
        onChange={(event) => changeCode(event.target.value)}
      />
      <p id={`${id}-hint`} className="mt-1.5 text-sm text-slate-500">It can take a minute to arrive. Check your junk folder too.</p>
      {problem}
      <button type="submit" disabled={busy} className={`${primaryButton} mt-5 w-full`}>
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <div className="mt-4 flex flex-wrap justify-between gap-x-4 gap-y-2">
        <button type="button" className={quietButton} disabled={busy} onClick={() => { setStep('email'); setError(''); }}>Use a different email</button>
        <button type="button" className={quietButton} disabled={busy || resendIn > 0} onClick={sendCode}>
          {resendIn > 0 ? `Send again in ${resendIn}s` : 'Send another code'}
        </button>
      </div>
    </form>
  );
}
