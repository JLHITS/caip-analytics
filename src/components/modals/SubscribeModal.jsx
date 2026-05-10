import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mail, X, Bell, Check, AlertCircle } from 'lucide-react';
import { NHS_BLUE } from '../../constants/colors';
import { trackEvent } from '../../firebase/config';
import { loadAppointmentsData } from '../../data/dataLoader';
import { searchAppointmentPractices } from '../../utils/parseNationalAppointments';
import { getPracticeByODS } from '../../utils/pracPopUtils';
import { MONTHS_NEWEST_FIRST } from '../../assets/appt/index.js';
import PracticeLookup from '../ui/PracticeLookup';

const NHS_EMAIL_PATTERN = /^[^\s@]+@nhs\.(net|uk)$/i;
const EMAIL_ERROR = 'Please use your NHS email address (@nhs.net or @nhs.uk)';

const isNhsEmail = (value) => NHS_EMAIL_PATTERN.test(String(value || '').trim());

/**
 * Single subscription modal — "Subscribe to CAIP.app updates & news".
 *
 * Props:
 *   isOpen, onClose             — modal control
 *   odsCode, practiceName       — when supplied, the modal is locked to that
 *                                 practice. When omitted, the user must pick
 *                                 one before they can subscribe.
 *   signupSource                — analytics tag for where the modal was opened
 */
const SubscribeModal = ({
  isOpen,
  onClose,
  odsCode = null,
  practiceName = null,
  signupSource = 'unknown',
}) => {
  const [email, setEmail] = useState('');
  const [chosenPractice, setChosenPractice] = useState(null);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  const latestApptRef = useRef(null);
  const latestApptPromiseRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setEmail('');
    setChosenPractice(odsCode ? { odsCode, practiceName: practiceName || odsCode } : null);
    setConsent(false);
    setSubmitted(false);
    setError(null);
  }, [isOpen, odsCode, practiceName]);

  const getLatestApptMonth = useCallback(async () => {
    if (latestApptRef.current) return latestApptRef.current;
    if (!latestApptPromiseRef.current) {
      latestApptPromiseRef.current = loadAppointmentsData()
        .then((data) => {
          if (!data) return null;
          const month =
            MONTHS_NEWEST_FIRST.find((m) => data?.[m]?.practices?.length) ||
            data?.metadata?.months?.find((m) => data?.[m]?.practices?.length) ||
            Object.keys(data).find((k) => k !== 'metadata' && data?.[k]?.practices?.length) ||
            null;
          latestApptRef.current = month ? data[month] : null;
          return latestApptRef.current;
        })
        .finally(() => { latestApptPromiseRef.current = null; });
    }
    return latestApptPromiseRef.current;
  }, []);

  const searchPractices = useCallback(async (query, limit = 20) => {
    const latest = await getLatestApptMonth();
    if (!latest?.practices?.length) return [];
    return searchAppointmentPractices(latest, query, limit).map((p) => {
      const pop = getPracticeByODS(p.odsCode);
      return {
        odsCode: p.odsCode,
        practiceName: p.gpName,
        pcnName: p.pcnName || '',
        icbName: p.subICBName || p.icbName || '',
        postcode: pop?.postcode || '',
        population: pop?.population ?? p.listSize ?? null,
      };
    });
  }, [getLatestApptMonth]);

  const handleSelectPractice = useCallback((p) => {
    setChosenPractice({
      odsCode: p.odsCode,
      practiceName: p.practiceName || p.gpName || p.odsCode,
    });
  }, []);

  if (!isOpen) return null;

  const practiceLocked = !!odsCode;
  const effectivePractice = chosenPractice;
  const hasPractice = !!effectivePractice?.odsCode;
  const emailError = email.trim() && !isNhsEmail(email) ? EMAIL_ERROR : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (emailError) {
      setError(EMAIL_ERROR);
      return;
    }
    if (!hasPractice) {
      setError('Please choose your practice.');
      return;
    }
    if (!consent) {
      setError('Please tick the consent box to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        email: email.trim(),
        odsCode: effectivePractice.odsCode,
        practiceName: effectivePractice.practiceName,
        signupSource,
        consent: true,
      };

      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Subscription failed.');
      }

      trackEvent('subscription_submitted', {
        signup_source: signupSource,
        ods_code: effectivePractice.odsCode,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err.message || 'Could not subscribe. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors"
          aria-label="Close"
        >
          <X size={24} />
        </button>

        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${NHS_BLUE}15` }}>
            <Bell size={22} style={{ color: NHS_BLUE }} />
          </div>
          <h3 className="text-xl font-bold text-slate-800">Subscribe to CAIP.app updates &amp; news</h3>
        </div>
        <p className="text-sm text-slate-600 mb-5 leading-relaxed">
          One email a month, sent when new NHS data lands. It&rsquo;ll link straight to your practice&rsquo;s
          National Demand &amp; Capacity dashboard, offer a one-tap AI analysis on the latest figures, and
          include any platform news. Unsubscribe in one click any time.
        </p>

        {submitted ? (
          <div className="text-center py-6">
            <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-3">
              <Check size={32} className="text-green-600" />
            </div>
            <p className="text-lg font-semibold text-slate-800 mb-1">Check your inbox</p>
            <p className="text-sm text-slate-600 mb-6 leading-relaxed">
              We&rsquo;ve sent a confirmation email to <strong>{email}</strong>.
              Click the link inside to activate your subscription.
            </p>
            <button
              onClick={onClose}
              className="px-5 py-2.5 text-white font-semibold rounded-lg"
              style={{ backgroundColor: NHS_BLUE }}
            >
              Got it
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="mb-4">
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                NHS email address
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoFocus
                autoComplete="email"
                spellCheck={false}
                className={`w-full px-3 py-2 border rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  emailError
                    ? 'border-red-300 focus:ring-red-500'
                    : 'border-slate-300 focus:ring-blue-500'
                }`}
                placeholder="you@nhs.net"
              />
              {emailError && (
                <p className="mt-1 text-xs text-red-600">{emailError}</p>
              )}
            </div>

            <div className="mb-4">
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                Your practice
              </label>
              {practiceLocked ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {effectivePractice?.practiceName || effectivePractice?.odsCode}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">{effectivePractice?.odsCode}</p>
                </div>
              ) : effectivePractice ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {effectivePractice.practiceName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{effectivePractice.odsCode}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChosenPractice(null)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-700"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <PracticeLookup
                  onSelect={handleSelectPractice}
                  searchFn={searchPractices}
                  showLabel={false}
                  searchDescription={null}
                  helperText={null}
                  placeholder="Search practice name, ODS code or postcode"
                />
              )}
            </div>

            <label className="flex items-start gap-2 mb-4 text-xs text-slate-600 leading-relaxed cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={e => setConsent(e.target.checked)}
                className="mt-0.5 w-4 h-4"
              />
              <span>
                I consent to receiving these emails. CAIP Analytics will use my email solely to send the
                monthly update and platform news. Emails are sent via Brevo on our behalf. I can unsubscribe
                in one click from any email.
              </span>
            </label>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-3 flex items-start gap-2">
                <AlertCircle size={16} className="text-red-600 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}

            <div className="flex justify-end gap-3 mt-5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !email.trim() || Boolean(emailError) || !consent || !hasPractice}
                className="px-5 py-2 text-white font-semibold rounded-lg shadow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                style={{ backgroundColor: NHS_BLUE }}
              >
                <Mail size={16} />
                {submitting ? 'Sending…' : 'Send confirmation email'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default SubscribeModal;
