import { X } from 'lucide-react';

export default function SiteDialogHeading({
  icon, title, id, children, onClose, busy, closeLabel = 'Close', sticky = false,
}) {
  const Icon = icon;
  return (
    <div className={`flex items-center gap-3 bg-[#0d203c] text-white px-5 py-4 ${sticky ? 'sticky top-0 z-10' : '-mx-6 -mt-6 mb-5'}`}>
      <Icon size={23} className="shrink-0 text-teal-300" aria-hidden="true" />
      <div className="flex-1">
        <h3 className="text-xl font-bold tracking-tight leading-tight" id={id}>{title}</h3>
        {children && <p className="text-sm text-slate-300 mt-1">{children}</p>}
      </div>
      <button type="button" onClick={onClose} disabled={busy} aria-label={closeLabel}
        className="shrink-0 rounded-full p-2 text-slate-200 hover:text-white hover:bg-white/10 disabled:opacity-50">
        <X size={20} />
      </button>
    </div>
  );
}
