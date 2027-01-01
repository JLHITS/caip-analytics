import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, Library, LoaderCircle, Plus, X } from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth';
import SelectionActions from './SelectionActions';

const batch = 50;
const codesText = n => `${n} exact ${n === 1 ? 'code' : 'codes'}`;

function Review({ list, attach, back }) {
  const [term, setTerm] = useState('');
  const [role, setRole] = useState('include');
  const [only, setOnly] = useState(null);
  const [limit, setLimit] = useState(batch);
  const { name, owner, version, sha256, count, url } = list;
  const rows = list.rows.filter(([code, label]) =>
    code.includes(term.trim()) || label.toLowerCase().includes(term.toLowerCase().trim()));
  const selected = only?.length ?? count;
  const checkedCodes = only && new Set(only);
  const tooMany = only !== null && selected > 500;

  function choose(code, checked) {
    const next = checked ? [...only, code] : (only ?? list.rows.map(row => row[0])).filter(id => id !== code);
    setOnly(next.length === count ? null : next);
  }

  return (
    <>
      <button type="button" onClick={back} className="rm-reset"><ChevronLeft size={15} /> Back to lists</button>
      <div>
        <strong>{name}</strong>
        <p>{owner} · {version} · {codesText(count)}</p>
        <a href={url} target="_blank" rel="noopener noreferrer">Check source and purpose <ArrowUpRight size={14} /></a>
      </div>
      <SelectionActions count={selected} label="Codelist selection" allSelected={only === null}
        select={() => setOnly(null)} clear={() => setOnly([])} />
      <input type="search" aria-label="Filter reviewed codes" autoComplete="off" value={term}
        placeholder="Find a code or term" onChange={e => { setTerm(e.target.value); setLimit(batch); }} />
      <div className="rm-code-table" role="group" aria-label="Reviewed CTV3 codes" tabIndex={0}>
        {rows.slice(0, limit).map(([code, label]) => (
          <label key={code}>
            <input type="checkbox" checked={!checkedCodes || checkedCodes.has(code)}
              onChange={e => choose(code, e.target.checked)} />
            <code>{code}</code><span>{label}</span>
          </label>
        ))}
        {rows.length === 0 && <p>No matching codes.</p>}
        {rows.length > limit && <button type="button" className="rm-reset" onClick={() => setLimit(limit + batch)}>Show more codes</button>}
      </div>
      <p>{count} codes in this list. Select all and Deselect all apply to the whole list, including filtered codes.</p>
      {tooMany && <p role="alert">Select the whole list or choose up to 500 individual codes.</p>}
      <label className="rm-list-option">Role in report
        <select value={role} onChange={e => setRole(e.target.value)}>
          <option value="include">Require a match</option>
          <option value="exclude">Exclude matches</option>
        </select>
      </label>
      <p>Check that the codes fit your question. Only exact matches count. Verify them in your unit before acting.</p>
      <button type="button" className="rm-action" disabled={!selected || tooMany}
        onClick={() => attach({ name, selected, url, request: { role, version, sha256, ...(only ? { only } : {}) } })}>
        <Plus size={16} /> Attach {codesText(selected)}
      </button>
    </>
  );
}

export function AttachedList({ selection, remove }) {
  const { name, request, url, selected } = selection;
  return (
    <div className="rm-list-attached">
      <Library size={18} />
      <div>
        <strong>{request.role === 'include' ? 'Require' : 'Exclude'} · {name}</strong>
        {request.kind === 'individual' ? <p>{request.pick.placeholder ? 'PLACEHOLDER · Complete in SystmOne' : codesText(selected) + ' · ' + request.pick.codes.join(', ')}</p> :
          <p><a href={url} target="_blank" rel="noopener noreferrer">CTV3 · {request.version} <ArrowUpRight size={13} /></a> · {codesText(selected)}</p>}
        {request.only && <details><summary>Selected codes</summary>{request.only.join(', ')}</details>}
      </div>
      {remove && <button type="button" aria-label="Remove list" onClick={remove}><X size={18} /></button>}
    </div>
  );
}

export default function OpenCodelists({ attach, close, onExpired }) {
  const [lists, setLists] = useState([]);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batch);
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);

  async function load(version) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await adminFetch('/api/systmone-report', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(version ? { lookup: 'review', version } : { lookup: 'catalogue' }),
      });
      if (controller.signal.aborted) return;
      if ([401, 403].includes(response.status)) { onExpired(); return; }
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) { setError(result.error || 'Unable to load this list.'); return; }
      if (version) setList(result.list);
      else setLists(result.lists);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.code?.startsWith('admin-auth/')) onExpired();
      else setError('Cannot load OpenCodelists. Please try again.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    load();
    return () => { active.current?.abort(); active.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const words = query.toLowerCase().trim().split(/\s+/);
  const results = lists.filter(item => words.every(word =>
    [item.name, item.url, item.tagged].some(field => field.toLowerCase().includes(word))));

  return (
    <section className="rm-library" aria-label="OpenCodelists">
      <div className="rm-top">
        <strong><Library size={17} /> OpenCodelists · CTV3</strong>
        <button type="button" onClick={close} aria-label="Close OpenCodelists"><X size={18} /></button>
      </div>
      <p>Published research lists cover part of SystmOne. OpenCodelists dates its latest CTV3 extensions to November 2022. Individual lists may be older.</p>
      {error && <p role="alert">{error}</p>}
      {busy && <div role="status" className="rm-busy"><LoaderCircle className="animate-spin" size={16} /> Checking OpenCodelists…</div>}
      {!busy && error && !lists.length && <button type="button" className="rm-secondary" onClick={() => load()}>Try again</button>}
      {list ? <Review list={list} attach={attach} back={() => setList(null)} /> : !busy && lists.length > 0 && <>
        <input type="search" aria-label="Find a published CTV3 list" value={query} autoComplete="off" spellCheck={false}
          placeholder="Search by list name or paste a version link"
          onChange={e => { setQuery(e.target.value); setLimit(batch); }} />
        <p aria-live="polite">{results.length} published {results.length === 1 ? 'version' : 'versions'} · Search stays in your browser.</p>
        <div className="rm-list-results">
          {results.slice(0, limit).map(item => (
            <button type="button" className="rm-list-result" key={item.version} onClick={() => load(item.version)}>
              <strong>{item.name}</strong>
              <span>{item.owner} · {item.tag !== item.version && item.tag + ' · '}{item.version}</span>
            </button>
          ))}
          {results.length > limit && <button type="button" onClick={() => setLimit(limit + batch)} className="rm-reset">Show more lists</button>}
        </div>
      </>}
    </section>
  );
}
