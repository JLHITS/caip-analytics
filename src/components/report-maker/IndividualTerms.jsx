import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, ListChecks, LoaderCircle, Search, X } from 'lucide-react';
import { adminFetch } from '../../utils/account.js';
import { inputWarning } from '../../utils/reportRequest';

import SelectionActions from './SelectionActions';

const limit = 500;

function Choice({ item, value, change, onExpired, manual, searching }) {
  const [expand, setExpand] = useState(manual);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(item?.results);
  const [name, setName] = useState(item?.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);
  const seen = useRef(new Set(item?.results?.rows.map(row => row.code)));
  useEffect(() => () => active.current?.abort(), []);
  const { selected, placeholder } = value;
  const rows = results?.rows || [];

  const checkedCodes = new Set(selected.map(row => row.code));
  const unchecked = rows.filter(row => !checkedCodes.has(row.code));
  const flagged = selected.filter(row => row.warning);
  const overLimit = selected.length + unchecked.length > limit;

  function choose(next) {
    change({ selected: next, placeholder: false, name, edition: results.edition });
  }

  function toggle(row) {
    choose(checkedCodes.has(row.code) ? selected.filter(t => t.code !== row.code) : [...selected, row]);
  }

  async function lookup() {
    const text = query.trim();
    if (busy || text.length < 2) return;
    const warning = inputWarning(text);
    if (warning) { setError(warning); return; }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    searching(true);
    setError('');
    try {
      const response = await adminFetch('/api/systmone-report', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lookup: 'terms', query: text, expand }),
      });
      if (controller.signal.aborted) return;
      if ([401, 403].includes(response.status)) { onExpired(); return; }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (manual && !selected.length && [422, 503].includes(response.status)) {
          setName(text);
          change({ selected: [], placeholder: false, name: text });
          setResults(null);
        }
        setError(data.error || 'Search failed.');
        return;
      }
      if (selected.length && value.edition !== data.edition) {
        setError('The dictionary has changed. Start a new review.');
        return;
      }
      // Tick new suggestions, preserving previous choices when a code reappears.
      const nextName = manual && !selected.length ? text : name;
      const fresh = data.rows.filter(row => !seen.current.has(row.code));
      const fits = selected.length + fresh.length <= limit;
      if (fits) data.rows.forEach(row => seen.current.add(row.code));
      setName(nextName);
      change({ selected: fits && !item?.requireCodes ? [...selected, ...fresh] : selected, placeholder: false,
        name: nextName, edition: data.edition });
      setResults(data);
      setQuery('');
    } catch {
      if (controller.signal.aborted) return;
      setError('Search could not finish. Please try again.');
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        searching(false);
      }
    }
  }

  return (
    <fieldset className="rm-term-group" disabled={busy} aria-label={name || 'Term search'}>
      {item && <div>
        <strong>{item.role === 'exclude' ? 'Exclude' : 'Include'} · {item.name}</strong>
        <p>{item.detail}</p>
      </div>}
      {results?.variants.length > 0 && <p className="rm-synonyms"><strong>AI search variants</strong> {results.variants.join(' · ')}</p>}
      {results?.literalOnly && <p>No AI variants available. Showing direct matches.</p>}
      <div className="rm-term-query">
        <input type="search" aria-label="Find an individual clinical term or code" autoComplete="off"
          maxLength={72} spellCheck={false} value={query} placeholder="Clinical term or exact code"
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } }} />
        <button type="button" className="rm-secondary" disabled={busy || query.trim().length < 2} onClick={lookup}>
          {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Search size={15} />} Search
        </button>
      </div>
      <label className="rm-list-option">
        <input type="checkbox" checked={expand} onChange={e => setExpand(e.target.checked)} />
        Suggest variants with AI for this search · sends the term to OpenAI
      </label>
      {error && <p role="alert">{error}</p>}
      {item && results !== item.results && <button type="button" className="rm-reset" onClick={() => { setResults(item.results); setError(''); }}>
        <ArrowLeft size={14} /> Back to suggestions
      </button>}
      {item && results === null && <p className="rm-attention">The dictionary is unavailable. Retry the search.</p>}
      {results && <p aria-live="polite">{results.total === 0
        ? item?.requireCodes ? 'No matches. Try a different term.' : 'No matches. Search another term or use a placeholder.'
        : results.total > rows.length ? `Showing ${rows.length} of ${results.total}. Refine the search for more specific terms.`
          : `${rows.length} ${rows.length === 1 ? 'match' : 'matches'} · Review exact terms below`}</p>}
      {(rows.length > 0 || selected.length > 0) && <SelectionActions count={selected.length}
        label={'Code selection for ' + name} allSelected={!unchecked.length || overLimit}
        select={() => choose([...selected, ...unchecked])} clear={() => choose([])} />}
      {overLimit && <p className="rm-attention">Choose up to 500 codes. Deselect some codes before adding all these results.</p>}
      {flagged.length > 0 && <div className="rm-flagged">
        <details>
          <summary><CircleAlert size={15} /> Check {flagged.length} selected {flagged.length === 1 ? 'term' : 'terms'} for negation or context</summary>
          <ul>{flagged.map(row => <li key={row.code}>{row.term} · {row.code}</li>)}</ul>
        </details>
        <button type="button" className="rm-reset" onClick={() => choose(selected.filter(row => !row.warning))}>
          Deselect flagged
        </button>
      </div>}
      {!!rows.length && <div className="rm-term-list" role="group" aria-label={'Results for ' + name}>
        {rows.map(row => {
          const checked = checkedCodes.has(row.code);
          return (
            <label key={row.code} className={checked ? 'is-checked' : ''}>
              <input type="checkbox" checked={checked} disabled={selected.length >= limit && !checked}
                onChange={() => toggle(row)} />
              <span>{row.term}
                <small><code>{row.code}</code> · {row.source === 'TPP' ? 'TPP local' : 'CTV3'}</small>
                {row.warning && <small className="rm-attention"><CircleAlert size={13} /> {row.warning}</small>}
              </span>
            </label>
          );
        })}
      </div>}
      {selected.length > 0 && <details className="rm-picked">
        <summary>View selected codes · Match any of these codes</summary>
        <div>{selected.map(row => (
          <button type="button" key={row.code} onClick={() => toggle(row)} aria-label={'Remove ' + row.term + ' ' + row.code}>
            {row.term} · {row.code} <X size={13} />
          </button>
        ))}</div>
      </details>}
      {item?.requireCodes && <p>Select the exact entries to count. A placeholder cannot establish a count or invitation.</p>}
      {name && !item?.requireCodes && !selected.length && <label className="rm-placeholder">
        <input type="checkbox" checked={placeholder}
          onChange={e => change({ selected: [], name, placeholder: e.target.checked })} />
        <span><strong>Use a placeholder for {name}</strong><br />Keep this report in the joins. Complete it in SystmOne Code Browser before use.</span>
      </label>}
    </fieldset>
  );
}

export default function IndividualTerms({ review, onExpired, cancel, confirm, attach, busy }) {
  const [pending, setPending] = useState(0);
  const [role, setRole] = useState('include');
  const [choices, setChoices] = useState(() => (review?.items || [null]).map(item => ({
    selected: item?.requireCodes ? [] : item?.results?.rows || [], edition: item?.results?.edition,
    placeholder: !item?.requireCodes && item?.results?.total === 0, name: item?.name,
  })));
  const complete = !pending && choices.every(c => c.placeholder || c.selected.length);
  const held = choices.some(c => c.placeholder);
  const needsHold = choices.some((c, i) => c.placeholder && (review?.items[i].role ?? role) === 'include');
  function submit() {
    if (!complete || busy) return;
    const picks = choices.map(c => c.placeholder ? { placeholder: true }
      : { edition: c.edition, codes: c.selected.map(t => t.code) });
    if (review) confirm({ ticket: review.ticket, picks });
    else {
      const label = choices[0].name;
      attach({ name: label, selected: choices[0].selected.length,
        request: { kind: 'individual', label, role, pick: picks[0] } });
    }
  }
  return (
    <section className="rm-library rm-term-review" aria-label="Individual code review">
      <div className="rm-top">
        <strong><ListChecks size={18} /> {review ? 'Review clinical terms' : 'Find individual codes'}</strong>
        <button type="button" disabled={busy} onClick={cancel} aria-label="Close individual code review"><X size={18} /></button>
      </div>
      <p>{review?.items.some(item=>item.requireCodes) ? 'Choose the exact entries for counts and invitations. Review the other suggestions before building.' : review ? 'All suggestions start selected. Untick terms that do not fit your request.' :
        'Search by clinical term or exact code. New matches start selected. Earlier choices carry over. Keep patient details out.'}</p>
      <fieldset className="rm-review-fields" disabled={busy}>
        {choices.map((value, i) => (
          <Choice key={i} item={review?.items[i]} manual={!review} value={value} onExpired={onExpired}
            searching={active => setPending(n => n + (active ? 1 : -1))}
            change={choice => setChoices(all => all.map((c, j) => i === j ? choice : c))} />
        ))}
        {!review && <label className="rm-list-option">Role in report
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option value="include">Require a match</option>
            <option value="exclude">Exclude matches</option>
          </select>
        </label>}
      </fieldset>
      <p>Historical <a href="https://biobank.ndph.ox.ac.uk/showcase/coding.cgi?id=7128" target="_blank" rel="noreferrer">CTV3</a> and <a href="https://biobank.ndph.ox.ac.uk/showcase/coding.cgi?id=8708" target="_blank" rel="noreferrer">TPP local</a> dictionaries from UK Biobank. Check local availability. Exact codes only.</p>
      {held && <p className="rm-attention">Incomplete draft. {needsHold
        ? 'A safety hold excludes everyone in the selected registration statuses from the final report until you complete the placeholders and remove the hold.'
        : 'Each unfinished exclusion matches everyone in the selected registration statuses. Add the missing code in the placeholder in SystmOne. Keep the joins unchanged.'}</p>}
      <div className="rm-term-buttons">
        <button type="button" className="rm-action" disabled={!complete || busy} onClick={submit}>
          <Check size={16} /> {review ? held ? 'Build incomplete draft' : 'Build with selected codes'
            : held ? 'Attach placeholder' : 'Attach selected codes'}
        </button>
        <button type="button" className="rm-reset" disabled={busy} onClick={cancel}>{review ? 'Edit request' : 'Cancel'}</button>
      </div>
    </section>
  );
}
