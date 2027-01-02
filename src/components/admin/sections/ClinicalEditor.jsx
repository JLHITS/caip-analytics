import { useState } from 'react';
import { useTask } from '../portal/hooks';
import { callPrivateApi } from '../../../utils/account';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Button, ConfirmButton, Notice, Panel } from '../portal/ui';

const lines = (value) =>
  value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
const blank = () => ({ name: '', min: 0, max: 130, bornFrom: '', bornTo: '', conditions: [] });
const shift = (date) => new Date(Date.parse(date) + 180 * 86400000).toISOString().slice(0, 10);

function Items({ values, onChange, add, make, children }) {
  return (
    <>
      {values.map((v, i) => (
        <div className="ck-item" key={i}>
          <div>
            {children(
              v,
              (patch) => onChange(values.map((item, j) => (i === j ? { ...item, ...patch } : item))),
              i,
            )}
          </div>
          <Button
            kind="quiet"
            icon={Trash2}
            aria-label={'Remove ' + add + ' ' + (i + 1)}
            onClick={() => onChange(values.filter((_, j) => i !== j))}
          />
        </div>
      ))}
      <Button icon={Plus} onClick={() => onChange([...values, make()])}>
        Add {add}
      </Button>
    </>
  );
}

function Field({ label, value, onChange, type = 'text', ...rest }) {
  const props = {
    value,
    ...rest,
    onChange: (e) =>
      onChange(type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value),
  };
  return (
    <label>
      {label}
      {type === 'area' ? <textarea {...props} /> : <input type={type} {...props} />}
    </label>
  );
}

function TestResults({ results }) {
  return (
    <div className="ck-stack" role="status">
      {results.issues.length ? (
        <Notice tone="warning">
          <ul>
            {results.issues.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </Notice>
      ) : (
        <Notice tone="success">Draft checks passed. Review the evidence and codes before approval.</Notice>
      )}
      {results.cases.map((c, i) => (
        <span key={i}>
          Case {i + 1} · {c.actual ? 'Included' : 'Excluded'} · {c.passed ? 'Pass' : 'Fail'}
        </span>
      ))}
    </div>
  );
}

const inviteTerms = {
  shingles: 'Herpes zoster vaccination invitation',
  flu: 'Influenza vaccination invitation',
  covid: 'COVID vaccination invitation',
  rsv: 'RSV vaccination invitation',
  pneumococcal: 'Pneumococcal vaccination invitation',
};

function InvitationSearch({ topic, body, add }) {
  const [found, show] = useState();
  const [selected, pick] = useState([]);
  const [query, set] = useState(inviteTerms[topic] || body.title + ' invitation');
  const task = useTask();
  return (
    <div className="ck-stack">
      <div className="ap-actions">
        <input
          type="search"
          aria-label="Invitation search term"
          value={query}
          onChange={(e) => {
            set(e.target.value);
            show(null);
            pick([]);
          }}
        />
        <Button
          icon={Search}
          disabled={!query.trim()}
          busy={!!task.busy}
          onClick={() =>
            task.run('lookup', async () => {
              const result = await callPrivateApi('/api/admin/clinical-knowledge', {
                action: 'dictionary',
                query,
              });
              show(result);
              pick([]);
            })
          }
        >
          Find invitation codes
        </Button>
      </div>
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {found && (
        <>
          <p>
            {found.total} matches · Check which entries represent a sent invitation in your unit. One contact can
            have several codes.
          </p>
          {found.rows.map(({ code, term }) => (
            <label className="ck-tick" key={code}>
              <input
                type="checkbox"
                checked={selected.includes(code)}
                onChange={(e) => pick(e.target.checked ? [...selected, code] : selected.filter((c) => c !== code))}
              />
              {code} · {term}
            </label>
          ))}
          <Button
            disabled={!selected.length}
            onClick={() =>
              add({
                key: body.invitation,
                system: 'ctv3',
                evidence: 'UK Biobank ' + found.edition,
                entries: found.rows
                  .filter((r) => selected.includes(r.code))
                  .map(({ code, term }) => ({ code, term })),
              })
            }
          >
            Add selected codes to draft
          </Button>
        </>
      )}
    </div>
  );
}

export default function ClinicalEditor({ row, today, clusters, run, busy, close }) {
  const [draft, update] = useState(
    row?.body || {
      title: '',
      summary: 'Requires clinical review and local code validation.',
      aliases: [],
      from: today,
      until: shift(today),
      sources: [],
      invitation: '',
      routes: [],
      sets: [],
      tests: [],
    },
  );
  const [sources, setSources] = useState(draft.sources.join('\n'));
  const [aliases, setAliases] = useState(draft.aliases.join(', '));
  const [results, setResults] = useState();
  const change = (patch) => {
    update({ ...draft, ...patch });
    setResults(null);
  };
  const topic =
    row?.topic ||
    draft.title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 59);
  const action = (key) =>
    run(
      key,
      {
        topic,
        revision: row?.revision || 0,
        body: {
          ...draft,
          sources: lines(sources),
          aliases: aliases.trim() ? aliases.split(',').map((s) => s.trim()) : [draft.title],
        },
      },
      key === 'validate' ? setResults : null,
    );
  const field = (label, name, type, options) => (
    <Field {...options} {...{ label, type }} value={draft[name]} onChange={(v) => change({ [name]: v })} />
  );
  const required = [
    ...new Set([draft.invitation, ...draft.routes.flatMap((r) => r.conditions.map((c) => c.set))].filter(Boolean)),
  ];
  const missing = required.filter((key) => key.startsWith('@') && !draft.sets.some((s) => s.key === key));
  const lookup = (label, value, onChange) => (
    <Field {...{ label, value, onChange }} list="ck-groups" placeholder="Cluster or @LocalName" />
  );
  return (
    <Panel
      title={row ? 'Draft version ' + (row.revision + 1) : 'New clinical topic'}
      intro="Use public programme information and fictitious scenarios only. You can save just a title first and research it from the next screen."
    >
      <div className="ck-stack">
        <datalist id="ck-groups">
          {[...missing, ...draft.sets.map((s) => s.key)].map((k, i) => (
            <option key={i} value={k} />
          ))}
          {clusters.map((c) => (
            <option key={c.key} value={c.key}>
              {c.description}
            </option>
          ))}
        </datalist>
        <div className="ck-fields">
          {field('Public topic', 'title', 'text', { placeholder: 'e.g. Bowel screening' })}
          <Field
            label="Names to recognise, separated by commas"
            value={aliases}
            placeholder={draft.title}
            onChange={(s) => {
              setAliases(s);
              setResults(null);
            }}
          />
          {field('Effective from', 'from', 'date')}
          {field('Review by', 'until', 'date')}
        </div>
        {field('Scope, exceptions and local checks', 'summary', 'area', { rows: 3 })}
        <Field
          label="Official guidance pages, one HTTPS address per line"
          value={sources}
          type="area"
          rows={3}
          onChange={(s) => {
            setSources(s);
            setResults(null);
          }}
        />
        <p>
          Use public HTML pages from NHS, NHS England, GOV.UK, NICE or CDRC. Remove query strings and fragments.
        </p>
        {lookup('Invitation set, if applicable', draft.invitation, (v) => change({ invitation: v }))}
        {missing.includes(draft.invitation) && (
          <InvitationSearch topic={topic} body={draft} add={(set) => change({ sets: [...draft.sets, set] })} />
        )}
        <details open={!!row}>
          <summary>Eligibility routes · {draft.routes.length}</summary>
          <p>
            Include patients who meet any route. Within each route all conditions apply. Age and birth limits are
            inclusive. Use zero days for no time limit.
          </p>
          <Items add="route" values={draft.routes} onChange={(routes) => change({ routes })} make={blank}>
            {(r, patch) => (
              <>
                <div className="ck-fields">
                  <Field label="Route name" value={r.name} onChange={(name) => patch({ name })} />
                  <Field label="Minimum age" type="number" value={r.min} onChange={(min) => patch({ min })} />
                  <Field label="Maximum age" type="number" value={r.max} onChange={(max) => patch({ max })} />
                  <Field
                    label="Born from"
                    type="date"
                    value={r.bornFrom}
                    onChange={(bornFrom) => patch({ bornFrom })}
                  />
                  <Field label="Born by" type="date" value={r.bornTo} onChange={(bornTo) => patch({ bornTo })} />
                </div>
                <Items
                  add="condition"
                  values={r.conditions}
                  onChange={(conditions) => patch({ conditions })}
                  make={() => ({ set: '', exclude: false, within: 0, gap: 0 })}
                >
                  {(c, edit) => (
                    <div className="ck-fields">
                      {lookup('Clinical set', c.set, (set) => edit({ set }))}
                      <label>
                        Rule
                        <select
                          value={c.exclude ? 'exclude' : 'include'}
                          onChange={(e) => edit({ exclude: e.target.value === 'exclude' })}
                        >
                          <option value="include">Require</option>
                          <option value="exclude">Exclude</option>
                        </select>
                      </label>
                      <Field
                        label="Within last days"
                        type="number"
                        value={c.within}
                        onChange={(within) => edit({ within })}
                      />
                      <Field
                        label="At least days ago"
                        type="number"
                        value={c.gap}
                        onChange={(gap) => edit({ gap })}
                      />
                    </div>
                  )}
                </Items>
              </>
            )}
          </Items>
        </details>
        <details open={!!missing.length || !!draft.sets.length}>
          <summary>Local code sets · {draft.sets.length}</summary>
          <p>
            Use @ followed by letters or digits. Verify every exact entry against the local SystmOne Code Browser.
            Record the source and edition in the evidence field. Descendants are excluded.
          </p>
          {!!missing.length && <p>Still to map · {missing.join(', ')}</p>}
          <Items
            add="code set"
            values={draft.sets}
            onChange={(sets) => change({ sets })}
            make={() => ({
              key: missing[0] || '@',
              system: 'ctv3',
              evidence: '',
              entries: [{ code: '', term: '' }],
            })}
          >
            {(s, patch) => (
              <>
                <div className="ck-fields">
                  <Field label="Set name" value={s.key} onChange={(key) => patch({ key })} />
                  <label>
                    Terminology
                    <select value={s.system} onChange={(e) => patch({ system: e.target.value })}>
                      <option value="ctv3">CTV3</option>
                      <option value="snomed">SNOMED CT</option>
                    </select>
                  </label>
                  <Field
                    label="Local evidence and edition"
                    value={s.evidence}
                    onChange={(evidence) => patch({ evidence })}
                  />
                </div>
                <Items
                  add="code"
                  values={s.entries}
                  onChange={(entries) => patch({ entries })}
                  make={() => ({ code: '', term: '' })}
                >
                  {(e, edit) => (
                    <div className="ck-fields">
                      <Field label="Exact code" value={e.code} onChange={(code) => edit({ code })} />
                      <Field label="Exact term" value={e.term} onChange={(term) => edit({ term })} />
                    </div>
                  )}
                </Items>
              </>
            )}
          </Items>
        </details>
        <details>
          <summary>Synthetic scenarios · {draft.tests.length}</summary>
          <p>
            Invent a positive example for every route and at least one excluded example. Check boundaries, prior
            events and resolution. Never enter patient data.
          </p>
          <Items
            add="scenario"
            values={draft.tests}
            onChange={(tests) => change({ tests })}
            make={() => ({ born: '', asOf: today, expected: true, events: [] })}
          >
            {(t, patch, i) => (
              <>
                <div className="ck-fields">
                  <Field
                    label={'Case ' + (i + 1) + ' · fictional birth date'}
                    type="date"
                    value={t.born}
                    onChange={(born) => patch({ born })}
                  />
                  <Field label="Assessment date" type="date" value={t.asOf} onChange={(asOf) => patch({ asOf })} />
                  <label>
                    Expected
                    <select
                      value={String(t.expected)}
                      onChange={(e) => patch({ expected: e.target.value === 'true' })}
                    >
                      <option value="true">Included</option>
                      <option value="false">Excluded</option>
                    </select>
                  </label>
                </div>
                <Items
                  add="event"
                  values={t.events}
                  onChange={(events) => patch({ events })}
                  make={() => ({ set: '', ago: 0 })}
                >
                  {(e, edit) => (
                    <div className="ck-fields">
                      {lookup('Clinical set', e.set, (set) => edit({ set }))}
                      <Field
                        label="Days before assessment"
                        type="number"
                        value={e.ago}
                        onChange={(ago) => edit({ ago })}
                      />
                    </div>
                  )}
                </Items>
              </>
            )}
          </Items>
        </details>
        {results && <TestResults results={results} />}
        {row?.active && (
          <Notice tone="warning">
            Saving replaces the approved version and pauses generation until the new version is approved.
          </Notice>
        )}
        <div className="ap-actions">
          <Button disabled={!!busy} onClick={close}>
            Cancel
          </Button>
          <Button busy={busy === 'validate'} disabled={!topic || !!busy} onClick={() => action('validate')}>
            Run checks
          </Button>
          {row?.active ? (
            <ConfirmButton
              disabled={!!busy}
              question="Pause generation and save?"
              onConfirm={() => action('save')}
            >
              Save draft
            </ConfirmButton>
          ) : (
            <Button
              kind="primary"
              busy={busy === 'save'}
              disabled={!topic || !!busy}
              onClick={() => action('save')}
            >
              Save draft
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}
