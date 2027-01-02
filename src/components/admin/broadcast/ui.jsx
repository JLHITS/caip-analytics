import { cloneElement, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { CAIP_LINKS } from './starters.js';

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
    <div className="ap-field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/** A link box that suggests CAIP's own pages. */
export function LinkField({ label = 'Link', hint, value, onChange, ...props }) {
  const list = useId();
  return (
    <>
      <Field label={label} hint={hint}>
        <input {...props} type="text" inputMode="url" autoComplete="off" list={list} value={value} onChange={(event) => onChange(event.target.value)} placeholder="caip.app/qof-compass" />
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
