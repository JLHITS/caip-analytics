// The building blocks every admin section is made from.

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Info, Loader2, OctagonAlert } from 'lucide-react';
import './portal.css';

/** A section: its heading, one line on what it is for, and its content. */
export function Page({ title, intro, actions, children }) {
  return (
    <div className="ap-page">
      <div className="ap-page-heading">
        <div>
          <h2>{title}</h2>
          {intro && <p>{intro}</p>}
        </div>
        {actions && <div className="ap-actions">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Panel({ title, intro, actions, children }) {
  return (
    <section className="ap-panel">
      {(title || actions) && (
        <div className="ap-panel-heading">
          <div>
            {title && <h3>{title}</h3>}
            {intro && <p>{intro}</p>}
          </div>
          {actions && <div className="ap-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** `kind` is plain, primary, danger or quiet (looks like a link). */
export function Button({ kind = 'plain', icon: Icon, busy = false, disabled, className = '', children, ...rest }) {
  return (
    <button type="button" className={`ap-button ap-button-${kind} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Loader2 size={15} className="ap-spin" aria-hidden="true" /> : Icon && <Icon size={15} aria-hidden="true" />}
      {children}
    </button>
  );
}

/** For anything that can't be undone: the first press asks, the second does it. */
export function ConfirmButton({ question, onConfirm, children, kind = 'plain', 'aria-label': name, ...rest }) {
  const [asking, setAsking] = useState(false);
  return (
    <Button
      {...rest} aria-label={asking ? undefined : name} kind={asking ? 'danger' : kind} onBlur={() => setAsking(false)}
      onClick={() => { if (asking) onConfirm(); setAsking(!asking); }}
    >
      {asking ? question : children}
    </Button>
  );
}

const TONES = {
  info: Info, success: CheckCircle2, warning: AlertTriangle, error: OctagonAlert, waiting: CircleDashed,
};

/** A message in the page. Errors and successes are announced to screen readers. */
export function Notice({ tone = 'info', title, children }) {
  const Icon = TONES[tone];
  return (
    <div className={`ap-notice ap-tone-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden="true" />
      <div>{title && <strong>{title}</strong>}{children}</div>
    </div>
  );
}

/** A state in a word or two, never shown by colour alone. */
export function Status({ tone = 'waiting', children }) {
  const Icon = TONES[tone];
  return <span className={`ap-status ap-tone-${tone}`}><Icon size={14} aria-hidden="true" />{children}</span>;
}

export const Stats = ({ children }) => <dl className="ap-stats">{children}</dl>;

export function Stat({ label, value, detail }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {detail && <p>{detail}</p>}
    </div>
  );
}

/** How much of a limit has been used. */
export function Meter({ label, used, limit, text, tone = 'info' }) {
  const share = limit > 0 ? Math.min(1, used / limit) : 0;
  return (
    <div className="ap-meter">
      <div><span>{label}</span><span>{text}</span></div>
      <div className={`ap-meter-track ap-tone-${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)} aria-valuetext={text}>
        <span style={{ width: `${Math.max(share * 100, used > 0 ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

/**
 * `columns` are `{ key, label, render?, numeric? }`. `render(row)` defaults to
 * `row[key]`. The first column names the row.
 */
export function Table({ label, columns, rows, rowKey = (row) => row.id, empty = 'Nothing here yet.' }) {
  return (
    <div className="ap-table" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>{columns.map((column) => <th key={column.key} scope="col" className={column.numeric ? 'ap-number' : undefined}>{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={columns.length} className="ap-empty">{empty}</td></tr>}
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column, index) => {
                const Cell = index === 0 ? 'th' : 'td';
                return (
                  <Cell key={column.key} scope={index === 0 ? 'row' : undefined} className={column.numeric ? 'ap-number' : undefined}>
                    {column.render ? column.render(row) : row[column.key] ?? '–'}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Loading = ({ children = 'Loading…' }) => (
  <p className="ap-loading" role="status"><Loader2 size={17} className="ap-spin" aria-hidden="true" /> {children}</p>
);

/** What a section shows until its first answer arrives, and when that fails. */
export function LoadState({ loading, error, retry }) {
  if (error) {
    return (
      <Notice tone="error" title="This couldn’t be loaded.">
        <p>{error}</p>
        {retry && <Button onClick={retry}>Try again</Button>}
      </Notice>
    );
  }
  return loading ? <Loading /> : null;
}
