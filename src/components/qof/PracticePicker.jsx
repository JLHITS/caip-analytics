import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Loader2, Search, Star } from 'lucide-react';
import { loadQofDirectory, searchQofPractices } from '../../data/qofRepository';
import { count } from './format';

/** Finds a practice by name, ODS code, postcode or network. */
export default function PracticePicker({ onSelect, autoFocus }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const list = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    loadQofDirectory({ signal: controller.signal })
      .then(setDirectory, (error) => { if (error.name !== 'AbortError') setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  const results = directory && query.trim().length > 1 ? searchQofPractices(directory, query, 12) : [];
  const showing = open && query.trim().length > 1;
  const choose = (practice) => { setOpen(false); setQuery(''); onSelect(practice.odsCode); };

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <div className="qof-picker" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <label htmlFor={id}>Find your practice</label>
      <div className="qof-search">
        <Search size={19} aria-hidden="true" />
        <input id={id} type="text" role="combobox" autoComplete="off" autoFocus={autoFocus} spellCheck="false"
          placeholder="Name, ODS code or postcode" value={query}
          aria-expanded={showing} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={showing && results[active] ? `${id}-${results[active].odsCode}` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              if (results.length) setActive((active + step + results.length) % results.length);
            } else if (event.key === 'Enter' && results[active]) {
              event.preventDefault();
              choose(results[active]);
            } else if (event.key === 'Escape') setOpen(false);
          }} />
        {!directory && !failed && query && <Loader2 size={18} className="animate-spin" aria-label="Loading practices" />}
      </div>
      {showing && results.length > 0 && (
        <ul id={`${id}-list`} ref={list} role="listbox" aria-label="Practices" className="qof-results">
          {results.map((practice, position) => (
            <li key={practice.odsCode} id={`${id}-${practice.odsCode}`} role="option" aria-selected={position === active}
              onMouseEnter={() => setActive(position)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(practice)}>
              <strong>{practice.name}</strong>
              <span>{[practice.odsCode, practice.postcode, practice.pcnName].filter(Boolean).join(' · ')}</span>
              <em>{count(practice.listSize)} patients</em>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="qof-picker-status">
        {failed && (
          <>The practice list didn’t load. <button type="button" className="dc-link" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button></>
        )}
        {showing && directory && results.length === 0 && `No open practice in England matches “${query.trim()}”.`}
      </p>
    </div>
  );
}

export function SavedPractices({ bookmarks, last, onSelect }) {
  const saved = bookmarks.filter((item) => /^[A-Z]\d{5}$/.test(item.odsCode || ''));
  const recent = last && !saved.some((item) => item.odsCode === last) ? last : null;
  if (saved.length === 0 && !recent) return null;
  return (
    <div className="qof-saved">
      {recent && <button type="button" onClick={() => onSelect(recent)}><ArrowRight size={15} aria-hidden="true" /> Carry on with {recent}</button>}
      {saved.map((item) => (
        <button type="button" key={item.odsCode} onClick={() => onSelect(item.odsCode)}>
          <Star size={15} fill="currentColor" aria-hidden="true" /> {item.name || item.gpName || item.odsCode}
        </button>
      ))}
    </div>
  );
}
