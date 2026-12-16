import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  Send,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import {
  createPracticeAccessFeedbackId,
  PRACTICE_ACCESS_EVENT_TYPES,
  PRACTICE_ACCESS_FEEDBACK_STATE_KEY,
  submitPracticeAccessFeedback,
  trackPracticeAccessEvent,
} from '../../utils/practiceAccessAnalytics';

export const PRACTICE_ACCESS_FEEDBACK_DELAY_MS = 12_000;
export const PRACTICE_ACCESS_FEEDBACK_SCROLL_PX = 320;

const SESSION_DISMISS_PREFIX = 'caip.practiceAccess.feedback.dismissed.v1';
const MAX_FEEDBACK_LENGTH = 2_000;
// Someone rating checks or writing notes is never interrupted.
const WORKING_AREAS = '[data-report-section="findings"], [data-report-section="review"]';

const safeStorageRead = (storage, key) => {
  try {
    return storage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const safeStorageWrite = (storage, key, value) => {
  try {
    storage?.setItem(key, value);
  } catch {
    // Feedback remains usable when storage is blocked or unavailable.
  }
};

function FeedbackDialog({ report, onDismiss, onCompleted }) {
  const [usefulness, setUsefulness] = useState('');
  const [feedbackId] = useState(createPracticeAccessFeedbackId);
  const [feedback, setFeedback] = useState('');
  const [ratingState, setRatingState] = useState('idle');
  const [commentState, setCommentState] = useState('idle');
  const [error, setError] = useState('');
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const textareaRef = useRef(null);
  const usefulnessRef = useRef('');

  useEffect(() => {
    usefulnessRef.current = usefulness;
  }, [usefulness]);

  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('[data-initial-focus]')?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onDismiss({ hadRating: Boolean(usefulnessRef.current) });
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll(
        'button:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      returnFocusRef.current?.focus?.();
    };
  }, [onDismiss]);

  useEffect(() => {
    if (usefulness) textareaRef.current?.focus();
  }, [usefulness]);

  const recordRating = async (nextUsefulness) => {
    if (usefulness || ratingState === 'saving') return;

    setUsefulness(nextUsefulness);
    setRatingState('saving');
    setError('');

    try {
      await submitPracticeAccessFeedback({ feedbackId, usefulness: nextUsefulness, report });
      safeStorageWrite(window.localStorage, PRACTICE_ACCESS_FEEDBACK_STATE_KEY, JSON.stringify({
        version: 1,
        feedbackId,
        usefulness: nextUsefulness,
        recordedAt: new Date().toISOString(),
      }));
      setRatingState('saved');
      onCompleted?.(nextUsefulness);
    } catch (submitError) {
      setRatingState('error');
      setError(`${submitError.message} Your rating has not been recorded; please retry below.`);
    }
  };

  const retryRating = async () => {
    if (!usefulness || ratingState === 'saving') return;
    setRatingState('saving');
    setError('');
    try {
      await submitPracticeAccessFeedback({ feedbackId, usefulness, report });
      safeStorageWrite(window.localStorage, PRACTICE_ACCESS_FEEDBACK_STATE_KEY, JSON.stringify({
        version: 1,
        feedbackId,
        usefulness,
        recordedAt: new Date().toISOString(),
      }));
      setRatingState('saved');
      onCompleted?.(usefulness);
    } catch (submitError) {
      setRatingState('error');
      setError(`${submitError.message} Your rating has not been recorded.`);
    }
  };

  const submitComment = async (event) => {
    event.preventDefault();
    const message = feedback.trim();
    if (!message || commentState === 'saving') return;
    setCommentState('saving');
    setError('');
    try {
      await submitPracticeAccessFeedback({ feedbackId, usefulness, feedback: message, report });
      safeStorageWrite(window.localStorage, PRACTICE_ACCESS_FEEDBACK_STATE_KEY, JSON.stringify({
        version: 1,
        feedbackId,
        usefulness,
        recordedAt: new Date().toISOString(),
      }));
      setCommentState('saved');
      setRatingState('saved');
      onCompleted?.(usefulness);
    } catch (submitError) {
      setCommentState('error');
      setError(submitError.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss({ hadRating: Boolean(usefulness) });
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="practice-access-feedback-title"
        aria-describedby="practice-access-feedback-description"
        className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-in zoom-in-95 duration-200"
      >
        <button
          type="button"
          onClick={() => onDismiss({ hadRating: Boolean(usefulness) })}
          aria-label="Close feedback prompt"
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <X size={23} aria-hidden="true" />
        </button>

        <div className="p-5 pr-16 sm:p-7 sm:pr-16">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-100 text-[#005EB8]">
            <MessageSquareText size={25} aria-hidden="true" />
          </div>
          <h2 id="practice-access-feedback-title" className="mt-4 text-xl font-bold text-slate-950 sm:text-2xl">
            Was this report useful?
          </h2>
          <p id="practice-access-feedback-description" className="mt-2 text-sm leading-relaxed text-slate-600">
            One quick, anonymous rating helps us improve the Practice Website Inspector.
          </p>
        </div>

        {!usefulness ? (
          <div className="px-5 pb-5 sm:px-7 sm:pb-7">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                data-initial-focus
                onClick={() => void recordRating('useful')}
                className="group flex min-h-32 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-emerald-200 bg-emerald-50 px-3 py-5 text-emerald-900 transition hover:border-emerald-500 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/30"
              >
                <ThumbsUp size={42} strokeWidth={2.2} className="transition-transform group-hover:-rotate-6 group-hover:scale-105" aria-hidden="true" />
                <span className="text-base font-bold sm:text-lg">Useful</span>
              </button>
              <button
                type="button"
                onClick={() => void recordRating('not_useful')}
                className="group flex min-h-32 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-rose-200 bg-rose-50 px-3 py-5 text-rose-900 transition hover:border-rose-500 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-500/30"
              >
                <ThumbsDown size={42} strokeWidth={2.2} className="transition-transform group-hover:rotate-6 group-hover:scale-105" aria-hidden="true" />
                <span className="text-base font-bold sm:text-lg">Not useful</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => onDismiss({ hadRating: false })}
              className="mt-3 min-h-11 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Not now
            </button>
          </div>
        ) : (
          <form onSubmit={submitComment} className="border-t border-slate-100 bg-slate-50/70 px-5 py-5 sm:px-7 sm:py-6">
            <div
              className={`flex items-start gap-3 rounded-xl border p-3 ${ratingState === 'error'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}
              role="status"
            >
              {ratingState === 'saving' ? (
                <Loader2 size={20} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : ratingState === 'error' ? (
                <AlertCircle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p className="text-sm font-bold">
                  {ratingState === 'saving'
                    ? 'Recording your rating…'
                    : ratingState === 'error'
                      ? 'Rating not yet recorded'
                      : 'Thank you — rating recorded'}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed">Add a comment if you would like to tell us more. It is optional and anonymous.</p>
              </div>
            </div>

            <label htmlFor="practice-access-feedback-comment" className="mt-4 block text-sm font-bold text-slate-800">
              Anything else to share? <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <p className="mt-1 text-xs font-medium text-amber-800">
              Please do not include patient or personal information.
            </p>
            <textarea
              ref={textareaRef}
              id="practice-access-feedback-comment"
              value={feedback}
              onChange={(event) => setFeedback(event.target.value.slice(0, MAX_FEEDBACK_LENGTH))}
              rows={4}
              maxLength={MAX_FEEDBACK_LENGTH}
              disabled={commentState === 'saving' || commentState === 'saved'}
              placeholder="What was useful, or what should we improve?"
              className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:bg-slate-100"
            />
            <p className="mt-1 text-right text-xs text-slate-400">{feedback.length}/{MAX_FEEDBACK_LENGTH}</p>

            {error && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                {error}
                {ratingState === 'error' && (
                  <button type="button" onClick={() => void retryRating()} className="ml-1 font-bold underline underline-offset-2">
                    Retry rating
                  </button>
                )}
              </div>
            )}
            {commentState === 'saved' && (
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-800" role="status">
                <CheckCircle2 size={17} aria-hidden="true" /> Your comment was sent. Thank you.
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onDismiss({ hadRating: true })}
                className="min-h-12 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                Done
              </button>
              <button
                type="submit"
                disabled={!feedback.trim() || ratingState === 'saving' || commentState === 'saving' || commentState === 'saved'}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#005EB8] px-4 py-3 text-sm font-bold text-white hover:bg-[#003087] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                {commentState === 'saving' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Send size={18} aria-hidden="true" />}
                {commentState === 'saving' ? 'Sending…' : commentState === 'saved' ? 'Comment sent' : 'Send comment'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function PracticeAccessFeedbackPrompt({ report }) {
  const [isOpen, setIsOpen] = useState(false);
  const dwellReadyRef = useRef(false);
  const scrollReadyRef = useRef(false);
  const stoppedRef = useRef(false);
  const workingRef = useRef(false);
  const inspectionId = String(report?.inspectionId || report?.normalizedUrl || 'report').slice(0, 160);
  const sessionDismissKey = `${SESSION_DISMISS_PREFIX}:${inspectionId}`;

  const tryOpen = useCallback(() => {
    if (stoppedRef.current || !dwellReadyRef.current || !scrollReadyRef.current || workingRef.current) return;
    if (safeStorageRead(window.localStorage, PRACTICE_ACCESS_FEEDBACK_STATE_KEY)) return;
    if (safeStorageRead(window.sessionStorage, sessionDismissKey)) return;
    stoppedRef.current = true;
    setIsOpen(true);
    void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.FEEDBACK_PROMPT_SHOWN, { report });
  }, [report, sessionDismissKey]);

  useEffect(() => {
    if (safeStorageRead(window.localStorage, PRACTICE_ACCESS_FEEDBACK_STATE_KEY)
      || safeStorageRead(window.sessionStorage, sessionDismissKey)) {
      stoppedRef.current = true;
      return undefined;
    }

    const dwellTimer = window.setTimeout(() => {
      dwellReadyRef.current = true;
      tryOpen();
    }, PRACTICE_ACCESS_FEEDBACK_DELAY_MS);

    const handleScroll = () => {
      const scrollTop = Math.max(
        Number(window.scrollY || window.pageYOffset || 0),
        Number(document.documentElement?.scrollTop || 0),
      );
      if (scrollTop < PRACTICE_ACCESS_FEEDBACK_SCROLL_PX) return;
      scrollReadyRef.current = true;
      tryOpen();
    };

    const noteWork = (event) => { workingRef.current = Boolean(event.target?.closest?.(WORKING_AREAS)); };

    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', noteWork);
    document.addEventListener('focusin', noteWork);
    return () => {
      window.clearTimeout(dwellTimer);
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', noteWork);
      document.removeEventListener('focusin', noteWork);
    };
  }, [sessionDismissKey, tryOpen]);

  const dismiss = useCallback(({ hadRating = false } = {}) => {
    safeStorageWrite(window.sessionStorage, sessionDismissKey, new Date().toISOString());
    stoppedRef.current = true;
    setIsOpen(false);
    if (!hadRating) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.FEEDBACK_DISMISSED, { report });
    }
  }, [report, sessionDismissKey]);

  if (!isOpen) return null;
  return (
    <FeedbackDialog
      report={report}
      onDismiss={dismiss}
      onCompleted={() => { stoppedRef.current = true; }}
    />
  );
}
