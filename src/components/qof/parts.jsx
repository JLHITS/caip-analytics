import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { BASIS } from '../../utils/qof/model';
import { count, percent } from './format';

export function Panel({ title, note, action, children, className = '', ...rest }) {
  const id = useId();
  return (
    <section className={`dc-panel ${className}`} aria-labelledby={id} {...rest}>
      <div className="dc-panel-head">
        <div><h3 id={id}>{title}</h3>{note && <p>{note}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A small set of choices where one is always on. */
export function Choice({ label, value, options, onChange }) {
  return (
    <div className="qof-choice" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export const BasisTag = ({ basis }) => (
  basis === 'published' ? null : <span className="qof-tag" data-basis={basis} title={BASIS[basis].label}>{BASIS[basis].short}</span>
);

export function Explain({ title, children, open }) {
  return (
    <details className="qof-explain" open={open}>
      <summary><ChevronDown size={15} aria-hidden="true" /> {title}</summary>
      <div>{children}</div>
    </details>
  );
}

/**
 * A number that is saved when the person leaves the box or presses Enter.
 * An empty box goes back to the default; anything out of range is refused.
 */
export function NumberField({ label, value, onCommit, min = 0, max = Infinity, step = 1, prefix, suffix, placeholder, hideLabel, width }) {
  const id = useId();
  const [draft, setDraft] = useState(null);
  const [invalid, setInvalid] = useState(false);
  const shown = draft ?? (value ?? '');
  const commit = () => {
    if (draft === null) return;
    const text = String(draft).replace(/[,£%\s]/g, '');
    const parsed = Number(text);
    if (text !== '' && (!Number.isFinite(parsed) || parsed < min || parsed > max)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(null);
    const next = text === '' ? null : parsed;
    if (next !== (value ?? null)) onCommit(next);
  };
  return (
    <span className="qof-field" data-invalid={invalid || undefined}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <span className="qof-input" style={width ? { width } : undefined}>
        {prefix && <span aria-hidden="true">{prefix}</span>}
        <input id={id} type="text" inputMode={Number.isInteger(step) ? 'numeric' : 'decimal'} autoComplete="off"
          value={shown} placeholder={placeholder} aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={(event) => { setDraft(event.target.value); setInvalid(false); }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); commit(); }
            if (event.key === 'Escape' && draft !== null) { event.stopPropagation(); setDraft(null); setInvalid(false); }
          }} />
        {suffix && <span aria-hidden="true">{suffix}</span>}
      </span>
      {invalid && (
        <span id={`${id}-error`} role="alert" className="qof-field-error">
          {Number.isFinite(max) ? `Enter ${count(min)} to ${count(max)}` : `Enter ${count(min)} or more`}
        </span>
      )}
    </span>
  );
}

export function Dialog({ title, onClose, children, wide }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="qof-dialog" data-wide={wide || undefined} aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === ref.current) onClose(); }}>
      <div>
        <button type="button" className="qof-dismiss" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

const STATES = { full: 'Full points', earning: 'Earning some', none: 'Not earning yet' };
export const StateDot = ({ state }) => (
  <span className="qof-state" data-state={state}>
    {state === 'full' ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i aria-hidden="true" />}
    {STATES[state]}
  </span>
);

/** The result on a 0 to 100% line, with the stretch that pays shaded. */
export function ResultTrack({ row }) {
  const place = (value) => `${Math.min(100, Math.max(0, value))}%`;
  return (
    <span className="qof-track" data-state={row.state} role="img"
      aria-label={`${percent(row.percentage)}. Pays from ${percent(row.startsAt, 0)} to ${percent(row.fullAt, 0)}. England ${percent(row.england)}${row.englandEstimated ? ' (our estimate)' : ''}.`}>
      <span className="qof-track-pays" style={{ left: place(row.startsAt), width: `${Math.min(100, row.fullAt) - row.startsAt}%` }} />
      <span className="qof-track-england" style={{ left: place(row.england) }} />
      <span className="qof-track-you" style={{ left: place(row.percentage) }} />
    </span>
  );
}

export const TrackKey = () => (
  <span className="qof-key" aria-hidden="true">
    <span><i data-key="you" /> You</span>
    <span><i data-key="pays" /> Where points build up</span>
    <span><i data-key="england" /> England</span>
  </span>
);
