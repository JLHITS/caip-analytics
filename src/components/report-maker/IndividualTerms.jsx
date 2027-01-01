import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, ListChecks, LoaderCircle, Search, X } from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth';
import { inputWarning } from '../../utils/reportRequest';

function Choice({ item, value, change, onExpired, manual, onUsage }) {
  const [expand, setExpand] = useState(manual);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(item?.results);
  const [name, setName] = useState(item?.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  const { selected, placeholder } = value;
  const rows = results?.rows || [];

  function toggle(row) {
    const next = selected.some(t => t.code === row.code)
      ? selected.filter(t => t.code !== row.code) : [...selected, row];
    change({ selected: next, placeholder: false, name, edition: results.edition });
  }

  async function lookup() {
    const text = query.trim();
    if (busy || text.length < 2) return;
    const warning = inputWarning(text);
    if (warning) { setError(warning); return; }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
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
      if (data.usage) onUsage(data.usage.gbp);
      if (selected.length && value.edition !== data.edition) {
        setError('The dictionary has changed. Start a new review.');
        return;
      }
      if (manual && !selected.length) {
        setName(text);
        change({ selected: [], placeholder: false, name: text });
      }
      setResults(data);
      setQuery('');
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.code?.startsWith('admin-auth/')) onExpired();
      else setError('Search could not finish. Please try again.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="rm-term-group">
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
      {item && results === null && <p className="rm-attention">The dictionary is unavailable. Retry the search or add a placeholder.</p>}
      {results && <p aria-live="polite">{results.total === 0
        ? 'No matches. Search another term or use a placeholder.'
        : results.total > rows.length ? `Showing ${rows.length} of ${results.total}. Refine the search for more specific terms.`
          : `${rows.length} ${rows.length === 1 ? 'match' : 'matches'} · Choose exact terms below`}</p>}
      {!!rows.length && <div className="rm-term-list" role="group" aria-label={'Results for ' + name}>
        {rows.map(row => {
          const checked = selected.some(x => x.code === row.code);
          return (
            <label key={row.code} className={checked ? 'is-checked' : ''}>
              <input type="checkbox" checked={checked} disabled={selected.length >= 500 && !checked}
                onChange={() => toggle(row)} />
              <span>{row.term}
                <small><code>{row.code}</code> · {row.source === 'TPP' ? 'TPP local' : 'CTV3'}</small>
                {row.warning && <small className="rm-attention"><CircleAlert size={13} /> {row.warning}</small>}
              </span>
            </label>
          );
        })}
      </div>}
      {selected.length > 0 && <div className="rm-picked">
        <strong>{selected.length} selected · Match any of these codes</strong>
        <div>{selected.map(row => (
          <button type="button" key={row.code} onClick={() => toggle(row)} aria-label={'Remove ' + row.term + ' ' + row.code}>
            {row.term} · {row.code} <X size={13} />
          </button>
        ))}</div>
      </div>}
      {name && !selected.length && <label className="rm-placeholder">
        <input type="checkbox" checked={placeholder}
          onChange={e => change({ selected: [], name, placeholder: e.target.checked })} />
        <span><strong>Use a placeholder for {name}</strong><br />Keep this report in the joins. Complete it in SystmOne Code Browser before use.</span>
      </label>}
    </div>
  );
}

export default function IndividualTerms({ review, onExpired, onUsage, cancel, confirm, attach, busy }) {
  const [role, setRole] = useState('include');
  const [choices, setChoices] = useState(() => (review?.items || [null]).map(item => ({
    selected: [], placeholder: item?.results?.total === 0, name: item?.name,
  })));
  const complete = choices.every(c => c.placeholder || c.selected.length);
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
      <p>{review ? 'Choose the terms that fit your request. Check negation, history and context.' :
        'Search by clinical term or exact code. Your selections carry over between searches. Keep patient details out.'}</p>
      <fieldset className="rm-review-fields" disabled={busy}>
        {choices.map((value, i) => (
          <Choice key={i} item={review?.items[i]} manual={!review} value={value} onExpired={onExpired} onUsage={onUsage}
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
        ? 'A safety hold excludes all GMS patients from the final report until you complete the placeholders and remove the hold.'
        : 'Each unfinished exclusion matches all active GMS patients. Add the missing code in the placeholder in SystmOne. Keep the joins unchanged.'}</p>}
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
