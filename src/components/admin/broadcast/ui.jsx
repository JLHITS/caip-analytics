import { cloneElement, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { CAIP_LINKS } from './starters.js';

export const INPUT = 'w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400';
export const PRIMARY = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
export const SECONDARY = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

export function Dialog({ title, wide, onClose, children }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[88vh] p-0 rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-900/60`}
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 id={id} className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 -m-1 rounded text-slate-500 hover:text-slate-800"><X size={20} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** A labelled control. The hint describes the control without becoming part of its name. */
export function Field({ label, hint, children }) {
  const id = useId();
  return (
    <div>
      <label className="block">
        <span className="block text-xs font-semibold text-slate-700 mb-1">{label}</span>
        {hint ? cloneElement(children, { 'aria-describedby': id }) : children}
      </label>
      {hint && <p id={id} className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}

/** A link box that suggests CAIP's own pages. */
export function LinkField({ label = 'Link', hint, value, onChange, ...props }) {
  const list = useId();
  return (
    <>
      <Field label={label} hint={hint}>
        <input {...props} type="text" inputMode="url" autoComplete="off" list={list} value={value} onChange={(event) => onChange(event.target.value)} placeholder="caip.app/qof-compass" className={INPUT} />
      </Field>
      <datalist id={list}>{CAIP_LINKS.map((item) => <option key={item.href} value={item.href}>{item.label}</option>)}</datalist>
    </>
  );
}

/** One of a few options, shown side by side. */
export function Choice({ label, value, options, onChange }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="text-xs font-semibold text-slate-700 mb-1">{label}</legend>
      <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
        {options.map((option) => (
          <label key={option.id} className={`flex-1 text-center px-2 py-1.5 text-xs font-semibold rounded-md cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500 ${value === option.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
            <input type="radio" name={name} className="sr-only" checked={value === option.id} onChange={() => onChange(option.id)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Message({ type = 'error', children }) {
  return (
    <p role={type === 'error' ? 'alert' : 'status'} className={`text-sm rounded-lg px-3 py-2 ${type === 'error' ? 'bg-red-50 text-red-800' : type === 'warning' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>{children}</p>
  );
}
