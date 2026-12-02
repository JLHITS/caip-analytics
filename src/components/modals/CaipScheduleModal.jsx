import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CalendarClock, CheckCircle2, History, Loader2, Mail, Megaphone, Users, X } from 'lucide-react';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from '../../utils/nhsEmail';
import { loadRememberedAnalysisEmail, rememberAnalysisEmail } from '../../utils/caipAnalysisEmail';
import { FIRST_ANALYSIS_MESSAGES, confirmScheduleCode, requestScheduleCode } from '../../utils/caipSchedule';
import { getAppointmentSnapshot, loadAppointmentIndex } from '../../data/nationalDataRepository.js';
import { searchAppointmentPractices } from '../../utils/parseNationalAppointments';
import { getPracticeByODS } from '../../utils/pracPopUtils';
import PracticeLookup from '../ui/PracticeLookup';

const RESEND_SECONDS = 60;

/**
 * CAIP.app's one monthly email: a practice's (or PCN's) CAIP Analysis, sent when
 * NHS England publishes new data, with what changed since last month and any
 * CAIP.app news. Enter an NHS email, then the 6-digit code sent to it. Everyone
 * who subscribes to a practice shares one monthly analysis.
 *
 * Opened from a practice or PCN, the dialog is locked to it; opened anywhere
 * else (the home page, the news panel), the person picks their practice first.
 * It unmounts when closed, so it always starts fresh.
 */
const CaipScheduleModal = ({ isOpen, ...props }) => (isOpen ? <CaipScheduleDialog {...props} /> : null);

// Practice search for the unlocked dialog, over the latest published month.
function usePracticeSearch() {
  const latestRef = useRef(null);
  const pendingRef = useRef(null);
  return useCallback(async (query, limit = 20) => {
    if (!latestRef.current) {
      pendingRef.current ||= loadAppointmentIndex()
        .then(index => (index?.latest ? getAppointmentSnapshot(index.latest) : null))
        .finally(() => { pendingRef.current = null; });
      latestRef.current = await pendingRef.current;
    }
    if (!latestRef.current?.practices?.length) return [];
    return searchAppointmentPractices(latestRef.current, query, limit).map((practice) => {
      const population = getPracticeByODS(practice.odsCode);
      return {
        odsCode: practice.odsCode,
        practiceName: practice.gpName,
        pcnName: practice.pcnName || '',
        icbName: practice.subICBName || practice.icbName || '',
        postcode: population?.postcode || '',
        population: population?.population ?? practice.listSize ?? null,
      };
    });
  }, []);
}

const CaipScheduleDialog = ({ onClose, onConfirmed, practiceName, odsCode, alreadyScheduled = false }) => {
  const id = useId();
  const emailRef = useRef(null);
  const codeRef = useRef(null);
  const searchPractices = usePracticeSearch();
  const locked = Boolean(odsCode);
  const [chosen, setChosen] = useState(() => (odsCode ? { odsCode, practiceName: practiceName || odsCode } : null));
  const entity = String(chosen?.odsCode || '').startsWith('PCN-') ? 'PCN' : 'practice';
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(loadRememberedAnalysisEmail);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (step === 'email' && chosen) emailRef.current?.focus();
    if (step === 'code') codeRef.current?.focus();
  }, [step, chosen]);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  const sendCode = async () => {
    const recipient = email.trim();
    if (!chosen) {
      setError('Choose your practice first.');
      return;
    }
    if (!isNhsNetOrUkEmail(recipient)) {
      setError(NHS_NET_OR_UK_EMAIL_ERROR);
      emailRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestScheduleCode({ email: recipient, odsCode: chosen.odsCode, practiceName: chosen.practiceName });
      rememberAnalysisEmail(recipient);
      setCode('');
      setResendIn(RESEND_SECONDS);
      setStep('code');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter the 6-digit code from the email.');
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const confirmed = await confirmScheduleCode({ email: email.trim(), odsCode: chosen.odsCode, code: digits });
      setResult(confirmed);
      setStep('done');
      onConfirmed?.({ ...confirmed, odsCode: chosen.odsCode });
    } catch (confirmError) {
      setError(confirmError.message);
      if (['expired', 'locked', 'no-code'].includes(confirmError.reason)) setCode('');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (step === 'email') sendCode();
    if (step === 'code') confirm();
  };

  const primaryButton = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 text-white font-bold rounded-lg shadow-sm bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-70 disabled:cursor-wait';
  const secondaryButton = 'px-4 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="relative bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200"
        onClick={event => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-3 mb-4 pr-8">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-lg">
            <CalendarClock className="text-white" size={24} aria-hidden="true" />
          </div>
          <div>
            <h3 id={`${id}-title`} className="text-xl font-bold text-slate-800">Monthly CAIP Analysis</h3>
            <p className="text-sm text-slate-500">Emailed when new NHS data is published</p>
          </div>
        </div>

        {step === 'done' ? (
          <div>
            <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800" role="status">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-green-600" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-semibold">
                  {result?.alreadyActive
                    ? `You already receive the monthly analysis for ${chosen?.practiceName}.`
                    : `You’re set up for ${chosen?.practiceName}.`}
                </p>
                {result?.joinedExisting && !result?.alreadyActive && (
                  <p>This {entity} already had a monthly analysis, so you’ve joined it. It’s still generated just once and sent to everyone on it.</p>
                )}
                <p>{FIRST_ANALYSIS_MESSAGES[result?.firstAnalysis] || FIRST_ANALYSIS_MESSAGES['next-release']}</p>
                <p className="text-green-700">Each email has a link to stop them at any time.</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={onClose} className={primaryButton}>Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {step === 'email' && (
              <>
                <p className="text-sm text-slate-600">
                  {chosen
                    ? <>Get a fresh CAIP Analysis of <strong>{chosen.practiceName}</strong> in your inbox every month, as soon as NHS England publishes new appointment, telephony, online consultation and workforce data.</>
                    : <>Each month, as soon as NHS England publishes new data, we’ll email you your practice’s CAIP Analysis: its figures, what they mean and what to consider next.</>}
                </p>
                <ul className="mt-3 space-y-1.5 text-sm text-slate-600">
                  <li className="flex items-start gap-2">
                    <Mail size={16} className="mt-0.5 shrink-0 text-indigo-500" aria-hidden="true" />
                    <span>The full report, with its figures, sent to your NHS inbox.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <History size={16} className="mt-0.5 shrink-0 text-indigo-500" aria-hidden="true" />
                    <span>What changed since last month, figure by figure.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Megaphone size={16} className="mt-0.5 shrink-0 text-indigo-500" aria-hidden="true" />
                    <span>Any CAIP.app news too, so it’s the only monthly email you need from us.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Users size={16} className="mt-0.5 shrink-0 text-indigo-500" aria-hidden="true" />
                    <span>
                      {alreadyScheduled
                        ? `Colleagues already receive this ${entity}’s analysis; you’ll be added to the same schedule.`
                        : `Colleagues can join too. The ${entity}’s analysis is generated once and sent to everyone.`}
                    </span>
                  </li>
                </ul>

                {!locked && (
                  <div className="mt-4">
                    <p className="text-sm font-semibold text-slate-700">Your practice</p>
                    {chosen ? (
                      <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{chosen.practiceName}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{chosen.odsCode}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setChosen(null); setError(null); }}
                          disabled={busy}
                          className="text-xs font-medium text-slate-500 hover:text-slate-700"
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1.5">
                        <PracticeLookup
                          onSelect={(practice) => {
                            setChosen({ odsCode: practice.odsCode, practiceName: practice.practiceName || practice.gpName || practice.odsCode });
                            setError(null);
                          }}
                          searchFn={searchPractices}
                          showLabel={false}
                          searchDescription={null}
                          helperText={null}
                          placeholder="Search practice name, ODS code or postcode"
                        />
                      </div>
                    )}
                  </div>
                )}

                <label htmlFor={`${id}-email`} className="mt-4 block text-sm font-semibold text-slate-700">NHS email address</label>
                <input
                  ref={emailRef}
                  id={`${id}-email`}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="name@nhs.net"
                  value={email}
                  onChange={event => { setEmail(event.target.value); setError(null); }}
                  disabled={busy}
                  aria-invalid={Boolean(error)}
                  aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
                  className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-sm text-slate-800 outline-none focus:ring-2 disabled:bg-slate-50
                    ${error ? 'border-red-300 focus:ring-red-200' : 'border-slate-300 focus:border-indigo-400 focus:ring-indigo-100'}`}
                />
                <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
                  We’ll email you a 6-digit code to confirm. Only @nhs.net and nhs.uk addresses can be used.
                  Emails are sent through Resend, or Brevo as a backup, and every one has a link to stop them.
                </p>
              </>
            )}

            {step === 'code' && (
              <>
                <p className="text-sm text-slate-600">
                  We’ve sent a 6-digit code to <strong className="break-all">{email.trim()}</strong>. It expires in 15 minutes.
                </p>
                <label htmlFor={`${id}-code`} className="mt-4 block text-sm font-semibold text-slate-700">Confirmation code</label>
                <input
                  ref={codeRef}
                  id={`${id}-code`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={7}
                  placeholder="123456"
                  value={code}
                  onChange={event => { setCode(event.target.value.replace(/[^\d ]/g, '')); setError(null); }}
                  disabled={busy}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? `${id}-error` : undefined}
                  className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-center font-mono text-2xl tracking-[0.4em] text-slate-800 outline-none focus:ring-2 disabled:bg-slate-50
                    ${error ? 'border-red-300 focus:ring-red-200' : 'border-slate-300 focus:border-indigo-400 focus:ring-indigo-100'}`}
                />
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <button
                    type="button"
                    onClick={sendCode}
                    disabled={busy || resendIn > 0}
                    className="font-medium text-indigo-600 hover:text-indigo-800 disabled:text-slate-400"
                  >
                    {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setStep('email'); setError(null); }}
                    disabled={busy}
                    className="font-medium text-slate-500 hover:text-slate-700"
                  >
                    Use a different email
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">Can’t see it? Check your junk folder.</p>
              </>
            )}

            {error && (
              <p id={`${id}-error`} role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-red-600">
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>Cancel</button>
              <button type="submit" disabled={busy} className={primaryButton}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {step === 'email'
                  ? (busy ? 'Sending code…' : 'Email me a code')
                  : (busy ? 'Confirming…' : 'Confirm')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default CaipScheduleModal;
