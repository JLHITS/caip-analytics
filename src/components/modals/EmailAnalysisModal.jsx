import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Mail, X } from 'lucide-react';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from '../../utils/nhsEmail';
import {
  ANALYSIS_EMAIL_HINT,
  loadRememberedAnalysisEmail,
  rememberAnalysisEmail,
} from '../../utils/caipAnalysisEmail';

/**
 * Email a saved CAIP Analysis to an NHS inbox.
 *
 * `onSend(email)` performs the request and rejects with a user-safe message.
 * The dialog unmounts when closed, so every opening starts with a fresh form.
 */
const EmailAnalysisModal = ({ isOpen, ...props }) => (isOpen ? <EmailAnalysisDialog {...props} /> : null);

const EmailAnalysisDialog = ({ onClose, onSend, practiceName }) => {
  const id = useId();
  const inputRef = useRef(null);
  const [email, setEmail] = useState(loadRememberedAnalysisEmail);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [sentTo, setSentTo] = useState('');

  useEffect(() => {
    if (status === 'idle') inputRef.current?.focus();
  }, [status]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && status !== 'sending') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [status, onClose]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const recipient = email.trim();
    if (!isNhsNetOrUkEmail(recipient)) {
      setError(NHS_NET_OR_UK_EMAIL_ERROR);
      inputRef.current?.focus();
      return;
    }
    setError(null);
    setStatus('sending');
    try {
      await onSend(recipient);
      rememberAnalysisEmail(recipient);
      setSentTo(recipient);
      setStatus('sent');
    } catch (sendError) {
      setError(sendError.message);
      setStatus('idle');
    }
  };

  const sending = status === 'sending';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={() => { if (!sending) onClose(); }}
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
          disabled={sending}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-3 mb-4 pr-8">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-lg">
            <Mail className="text-white" size={24} aria-hidden="true" />
          </div>
          <div>
            <h3 id={`${id}-title`} className="text-xl font-bold text-slate-800">Email this analysis</h3>
            <p className="text-sm text-slate-500">A formatted copy, sent to an NHS inbox</p>
          </div>
        </div>

        {status === 'sent' ? (
          <div>
            <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800" role="status">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-green-600" aria-hidden="true" />
              <p>
                Sent to <strong className="break-all">{sentTo}</strong>. It should arrive within a few minutes;
                check your junk folder if it doesn’t.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setStatus('idle')}
                className="px-4 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
              >
                Send to another address
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-white font-bold rounded-lg shadow-sm bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {practiceName && (
              <p className="text-sm text-slate-600 mb-3">
                Analysis for: <strong>{practiceName}</strong>
              </p>
            )}
            <label htmlFor={`${id}-email`} className="block text-sm font-semibold text-slate-700">
              NHS email address
            </label>
            <input
              ref={inputRef}
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="name@nhs.net"
              value={email}
              onChange={event => { setEmail(event.target.value); setError(null); }}
              disabled={sending}
              aria-invalid={Boolean(error)}
              aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
              className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-sm text-slate-800 outline-none focus:ring-2 disabled:bg-slate-50
                ${error ? 'border-red-300 focus:ring-red-200' : 'border-slate-300 focus:border-indigo-400 focus:ring-indigo-100'}`}
            />
            <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">{ANALYSIS_EMAIL_HINT}</p>
            {error && (
              <p id={`${id}-error`} role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-red-600">
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={sending}
                className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-white font-bold rounded-lg shadow-sm bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-70 disabled:cursor-wait"
              >
                {sending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />}
                {sending ? 'Sending…' : 'Send email'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default EmailAnalysisModal;
