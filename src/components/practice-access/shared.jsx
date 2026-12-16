import { AlertCircle, CheckCircle2, Circle, ExternalLink, MinusCircle, UserCheck, XCircle } from 'lucide-react';
import { STATUS_LABELS } from '../../utils/practiceWebsite/criteria';
import { STATUS_TONES } from './statusTones';

// Pieces used by several parts of the inspector.

const ICONS = { good: CheckCircle2, middling: AlertCircle, bad: XCircle, waiting: UserCheck, neutral: MinusCircle, quiet: Circle };

export function StatusBadge({ status, provisional = false, className = '' }) {
  const tone = STATUS_TONES[status] || STATUS_TONES.not_applicable;
  const Icon = ICONS[tone.icon];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${tone.chip} ${className}`}>
      <Icon size={13} className={tone.iconClass} aria-hidden="true" />
      {STATUS_LABELS[status] || status}
      {provisional && <span className="font-medium">(provisional)</span>}
    </span>
  );
}

const safeHttpUrl = (value) => {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
};

export function PageLink({ url, children, className = '' }) {
  const href = safeHttpUrl(url);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex max-w-full items-center gap-1 text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 ${className}`}
    >
      <span className="break-all">{children || href.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '')}</span>
      <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function Button({ icon: Icon, children, primary = false, quiet = false, className = '', ...props }) {
  const look = primary
    ? 'border border-[#005EB8] bg-[#005EB8] text-white hover:bg-[#003087]'
    : quiet
      ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      : 'border border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800';
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${look} ${className}`}
    >
      {Icon && <Icon size={15} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function SectionTitle({ id, children, detail }) {
  return (
    <div className="mb-3">
      <h2 id={id} className="text-xl font-bold text-slate-900">{children}</h2>
      {detail && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">{detail}</p>}
    </div>
  );
}
