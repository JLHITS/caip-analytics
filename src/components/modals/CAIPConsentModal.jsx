import React, { useId, useState } from 'react';
import { AlertCircle, AlertTriangle, Sparkles, ExternalLink, BadgeCheck, Mail } from 'lucide-react';
import { NHS_BLUE } from '../../constants/colors';
import {
  CAIP_ANALYSIS_INFO_HEADING,
  CAIP_ANALYSIS_INFO_PARAGRAPHS,
} from '../../constants/caipAnalysisInfo';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from '../../utils/nhsEmail';
import {
  ANALYSIS_EMAIL_HINT,
  loadRememberedAnalysisEmail,
  rememberAnalysisEmail,
} from '../../utils/caipAnalysisEmail';

/**
 * CAIP Analysis Consent Modal
 *
 * Displays privacy notice before running AI analysis on national data.
 * Includes beta testing notice and link to feedback form, plus an optional
 * request to email the analysis automatically once it has been generated.
 * `onProceed({ emailTo })` receives the NHS address, or null when not wanted.
 * The dialog unmounts when closed, so every opening starts with the option off.
 */
const CAIPConsentModal = ({ isOpen, ...props }) => (isOpen ? <CAIPConsentDialog {...props} /> : null);

const CAIPConsentDialog = ({ onClose, onProceed, onOpenFeedback, practiceName }) => {
  const id = useId();
  const [emailWhenReady, setEmailWhenReady] = useState(false);
  const [email, setEmail] = useState(loadRememberedAnalysisEmail);
  const [emailError, setEmailError] = useState(null);

  const handleProceed = () => {
    if (!emailWhenReady) {
      onProceed({ emailTo: null });
      return;
    }
    const recipient = email.trim();
    if (!isNhsNetOrUkEmail(recipient)) {
      setEmailError(NHS_NET_OR_UK_EMAIL_ERROR);
      return;
    }
    rememberAnalysisEmail(recipient);
    onProceed({ emailTo: recipient });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header with gradient background */}
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-lg">
            <Sparkles className="text-white" size={24} />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-800">CAIP Analysis</h3>
            <p className="text-sm text-slate-500">AI-Powered Demand & Capacity Analysis</p>
          </div>
        </div>

        {/* What this analysis actually is */}
        <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 mb-4">
          <div className="flex items-start gap-2">
            <BadgeCheck className="text-indigo-500 flex-shrink-0 mt-0.5" size={18} />
            <div className="text-sm">
              <p className="font-semibold text-indigo-800">{CAIP_ANALYSIS_INFO_HEADING}</p>
              <div className="text-indigo-700 space-y-1.5 mt-1">
                {CAIP_ANALYSIS_INFO_PARAGRAPHS.map(paragraph => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Beta notice */}
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
          <div className="flex items-start gap-2">
            <AlertTriangle className="text-amber-500 flex-shrink-0 mt-0.5" size={18} />
            <div className="text-sm">
              <p className="font-semibold text-amber-800">Beta Testing</p>
              <p className="text-amber-700">
                This feature is currently in beta testing. Analysis quality may vary and should be validated by clinical leads.
              </p>
            </div>
          </div>
        </div>

        {/* Practice info */}
        {practiceName && (
          <p className="text-sm text-slate-600 mb-3">
            Analysing: <strong>{practiceName}</strong>
          </p>
        )}

        {/* Privacy notice */}
        <div className="text-slate-600 mb-4 leading-relaxed text-sm space-y-2">
          <p>
            Clicking 'Proceed' will send <strong>anonymized practice metrics</strong> to{' '}
            <strong>OpenAI</strong> for analysis. This includes:
          </p>
          <ul className="list-disc list-inside ml-2 text-slate-500">
            <li>Appointment, telephony, and online consultation statistics</li>
            <li>National percentile benchmarks</li>
            <li>Trend data over time</li>
          </ul>
          <p className="text-slate-500">
            <strong>No patient-identifiable information</strong> is included in the analysis.
          </p>
        </div>

        {/* Optional: email the analysis automatically once it is ready */}
        <div className="rounded-lg border border-slate-200 p-3 mb-4">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={emailWhenReady}
              onChange={event => { setEmailWhenReady(event.target.checked); setEmailError(null); }}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                <Mail size={15} className="text-indigo-500" aria-hidden="true" />
                Email me the analysis when it’s ready
              </span>
              <span className="block mt-0.5 text-xs text-slate-500">
                A formatted copy is sent automatically once it has been generated. Keep this page open until then.
              </span>
            </span>
          </label>
          {emailWhenReady && (
            <div className="mt-3 pl-[26px]">
              <label htmlFor={`${id}-email`} className="block text-xs font-semibold text-slate-700">
                NHS email address
              </label>
              <input
                id={`${id}-email`}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="name@nhs.net"
                value={email}
                onChange={event => { setEmail(event.target.value); setEmailError(null); }}
                onKeyDown={event => { if (event.key === 'Enter') handleProceed(); }}
                aria-invalid={Boolean(emailError)}
                aria-describedby={`${id}-hint${emailError ? ` ${id}-error` : ''}`}
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-slate-800 outline-none focus:ring-2
                  ${emailError ? 'border-red-300 focus:ring-red-200' : 'border-slate-300 focus:border-indigo-400 focus:ring-indigo-100'}`}
              />
              <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">{ANALYSIS_EMAIL_HINT}</p>
              {emailError && (
                <p id={`${id}-error`} role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-red-600">
                  <AlertCircle size={14} className="mt-px shrink-0" aria-hidden="true" />
                  {emailError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Rate limiting notice */}
        <p className="text-xs text-slate-400 mb-4">
          Analysis results are saved and reused for 30 days to reduce API usage.
        </p>

        {/* Action buttons */}
        <div className="flex flex-col gap-3">
          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleProceed}
              className="px-5 py-2.5 text-white font-bold rounded-lg transition-all shadow-sm
                bg-gradient-to-r from-purple-600 to-indigo-600
                hover:from-purple-700 hover:to-indigo-700"
            >
              {emailWhenReady ? 'I Understand, Generate & Email' : 'I Understand, Proceed'}
            </button>
          </div>

          {/* Feedback link */}
          {onOpenFeedback && (
            <div className="pt-2 border-t border-slate-100">
              <button
                onClick={() => {
                  onClose();
                  onOpenFeedback();
                }}
                className="text-xs text-slate-400 hover:text-slate-600 flex items-center gap-1 transition-colors"
              >
                <ExternalLink size={12} />
                Have feedback about CAIP Analysis? Let us know
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CAIPConsentModal;
