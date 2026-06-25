import React, { useState } from 'react';
import { Star, Heart, CheckCircle, Loader2, Send, X } from 'lucide-react';
import { NHS_BLUE } from '../../constants/colors';
import { submitTestimonial } from '../../utils/caipAnalysisStorage';

// Power-user thank-you prompt. Triggered (from App.jsx) once a browser has
// opened CAIP.app more than five times. Collects a star rating, a written
// testimonial, and consent to display it publicly on caip.app.
const TestimonialModal = ({ isOpen, onClose, onSubmitted, timesUsed }) => {
  const [stars, setStars] = useState(0);
  const [hoverStars, setHoverStars] = useState(0);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [displayConsent, setDisplayConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const canSubmit = stars > 0 && text.trim().length > 0 && !submitting;
  const activeStars = hoverStars || stars;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await submitTestimonial({ stars, text, displayConsent, name, role });

      // Best-effort email notification — never block/fail the submission on it.
      fetch('/api/send-testimonial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stars, text, displayConsent, name, role }),
      }).catch(() => {});

      setSubmitted(true);
      setTimeout(() => (onSubmitted ? onSubmitted() : onClose()), 2500);
    } catch (submitError) {
      console.error('Failed to submit testimonial:', submitError);
      setError(submitError?.message || 'Something went wrong. Please try again.');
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
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors"
          aria-label="Close"
        >
          <X size={24} />
        </button>

        {submitted ? (
          <div className="text-center py-8">
            <div className="text-green-600 mb-3">
              <CheckCircle size={48} className="mx-auto" />
            </div>
            <p className="text-lg font-semibold text-slate-800">Thank you!</p>
            <p className="text-slate-600">Your feedback means a lot and helps CAIP.app improve.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="flex items-center gap-3 mb-3">
              <Heart className="text-rose-500" size={28} />
              <h3 className="text-xl font-bold text-slate-800">You're a CAIP.app power user!</h3>
            </div>
            <p className="text-slate-600 mb-6 leading-relaxed text-sm">
              Thanks for coming back to CAIP.app{timesUsed ? ` — you've used it ${timesUsed} times` : ''}.
              It would be hugely appreciated if you could rate your experience and share a few
              words about how it helps your work in primary care.
            </p>

            {/* Star rating */}
            <div className="mb-5">
              <p className="block text-sm font-semibold text-slate-700 mb-2">
                Your rating <span className="text-red-500">*</span>
              </p>
              <div className="flex items-center gap-1" onMouseLeave={() => setHoverStars(0)}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStars(value)}
                    onMouseEnter={() => setHoverStars(value)}
                    className="p-1 transition-transform hover:scale-110"
                    aria-label={`${value} star${value === 1 ? '' : 's'}`}
                  >
                    <Star
                      size={32}
                      className={value <= activeStars ? 'text-amber-400' : 'text-slate-300'}
                      fill={value <= activeStars ? 'currentColor' : 'none'}
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Testimonial */}
            <div className="mb-5">
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                Your testimonial <span className="text-red-500">*</span>
              </label>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                required
                rows={5}
                maxLength={2000}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                placeholder="What do you find most useful about CAIP.app? How does it help your practice or PCN?"
              />
            </div>

            {/* Optional attribution */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Name (optional)
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Your name"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Role / practice (optional)
                </label>
                <input
                  type="text"
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. Practice Manager, Riverside MC"
                />
              </div>
            </div>

            {/* Public display consent */}
            <label className="flex items-start gap-3 mb-5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={displayConsent}
                onChange={(event) => setDisplayConsent(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-slate-600">
                I'm happy for this testimonial to be displayed publicly on CAIP.app
                {name.trim() ? ', attributed to me as above' : ''}.
              </span>
            </label>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
              >
                Maybe later
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="px-5 py-2.5 text-white font-bold rounded-lg transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: NHS_BLUE }}
                onMouseEnter={(event) => canSubmit && (event.currentTarget.style.opacity = '0.9')}
                onMouseLeave={(event) => (event.currentTarget.style.opacity = '1')}
              >
                {submitting ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                {submitting ? 'Submitting…' : 'Submit'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default TestimonialModal;
