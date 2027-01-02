import { useCallback, useState } from 'react';
import { ExternalLink, History, Plus, Search, ShieldCheck } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account';
import { useLoad, useTask } from '../portal/hooks';
import { formatTime } from '../portal/format';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Stat, Stats, Status, Table } from '../portal/ui';
import { RuleSummary } from '../../report-maker/ClinicalReview';
import ClinicalEditor from './ClinicalEditor';
import './clinicalKnowledge.css';

const path = '/api/admin/clinical-knowledge';
const load = () => callPrivateApi(path);
const money = (n) => '£' + Number(n).toFixed(3);
const status = (r) => (r.active ? 'Approved' : r.state === 'draft' ? 'Draft' : 'On hold');

function Evidence({ row, run, busy }) {
  const [share, setShare] = useState(false);
  const { body, research } = row;
  return (
    <Panel
      title="Guidance research"
      intro="Check the latest evidence for England. A search can suggest concepts and links. It cannot change a rule or approve a code."
    >
      <div className="ck-stack">
        {research && (
          <div className="ck-stack">
            <strong>
              Research notes · {formatTime(research.at)} · {research.searches} searches{' '}
              {research.gbp != null ? '· ' + money(research.gbp) : ''}
            </strong>
            {research.guidance.map(({ point, source }, i) => (
              <p key={i}>
                {point}{' '}
                <a href={source} target="_blank" rel="noopener noreferrer">
                  {new URL(source).hostname} <ExternalLink size={12} />
                </a>
              </p>
            ))}
            {!!research.uncertainties.length && (
              <Notice tone="warning" title="Still to check">
                <ul>
                  {research.uncertainties.map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <p>Suggested searches · {research.concepts.join(', ')}</p>
            <details>
              <summary>Possible SystmOne groups · {research.candidates.length}</summary>
              {research.candidates.map((c) => (
                <p key={c.key}>
                  <strong>{c.key}</strong> · {c.description}
                </p>
              ))}
            </details>
          </div>
        )}
        <label className="ck-tick">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />I confirm “
          {body.title}” is a public topic without personal information. Send this title to OpenAI for a restricted
          web search.
        </label>
        <div className="ap-actions">
          <Button
            icon={Search}
            busy={busy === 'research'}
            disabled={!share || !!busy}
            onClick={() => {
              setShare(false);
              run('research', { confirmTitle: body.title });
            }}
          >
            {research ? 'Refresh research' : 'Research guidance'}
          </Button>
          <span>Up to two searches · 30 requests per day across CAIP</span>
        </div>
      </div>
    </Panel>
  );
}

function Dictionary() {
  const [query, set] = useState('');
  const [found, show] = useState();
  const task = useTask();
  return (
    <details>
      <summary>Find a group or individual CTV3 code</summary>
      <p>Enter a public term. Check individual results against the current local dictionary before use.</p>
      <form
        className="ap-actions"
        onSubmit={(event) => {
          event.preventDefault();
          task.run('find', async () => {
            const results = await callPrivateApi(path, { action: 'dictionary', query });
            show(results);
          });
        }}
      >
        <input
          type="search"
          aria-label="Dictionary term"
          placeholder="e.g. zoster"
          value={query}
          onChange={(e) => {
            set(e.target.value);
            show(null);
          }}
        />
        <Button type="submit" icon={Search} disabled={query.trim().length < 2} busy={!!task.busy}>
          Find codes
        </Button>
      </form>
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {found && (
        <div className="ck-dictionary">
          <p>
            {found.total} CTV3 results · showing up to 100 · edition {found.edition}
          </p>
          {found.rows.map((r) => (
            <p key={r.code}>
              <strong>{r.code}</strong> · {r.term} {r.warning && ' · ' + r.warning}
            </p>
          ))}
          {found.groups.map((r) => (
            <p key={r.key}>
              <strong>{r.key}</strong> · {r.description}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}

function Versions({ row }) {
  const loadVersions = useCallback(() => callPrivateApi(path + '?topic=' + row.topic), [row.topic]);
  const state = useLoad(loadVersions);
  const [index, set] = useState(1);
  const history = state.data?.history;
  if (!history) return <LoadState {...state} retry={state.reload} />;
  const previous = history[index];
  return (
    <Panel
      title="Version history"
      intro="The latest 40 versions include the saved criteria and who reviewed them."
    >
      <div className="ck-stack">
        {previous && (
          <>
            <label>
              Compare with
              <select value={index} onChange={(e) => set(Number(e.target.value))}>
                {history.slice(1).map((h, i) => (
                  <option key={h.revision} value={i + 1}>
                    Version {h.revision} · {formatTime(h.created_at)}
                  </option>
                ))}
              </select>
            </label>
            <div className="ck-versions">
              {[previous, row].map((h) => (
                <div key={h.revision}>
                  <strong>
                    v{h.revision} · {h.body.title} · {h.state}
                  </strong>
                  <p>
                    {h.body.from} to {h.body.until}
                  </p>
                  <RuleSummary body={h.body} />
                </div>
              ))}
            </div>
            {Object.keys(row.body)
              .filter((key) => JSON.stringify(previous.body[key]) !== JSON.stringify(row.body[key]))
              .map((key) => (
                <details key={key}>
                  <summary>Changed · {key}</summary>
                  <div className="ck-versions">
                    {[previous, row].map((h) => (
                      <pre key={h.revision}>
                        v{h.revision}
                        {'\n'}
                        {JSON.stringify(h.body[key], null, 2)}
                      </pre>
                    ))}
                  </div>
                </details>
              ))}
          </>
        )}
        {history.map((h) => (
          <p key={h.revision}>
            v{h.revision} · {formatTime(h.created_at)} · {h.author} · {h.state}
            {h.reviewer && ' · Reviewed by ' + h.reviewer + ' on ' + formatTime(h.approved_at)} {h.reason}
          </p>
        ))}
      </div>
    </Panel>
  );
}

function Review({ row, run, busy, edit }) {
  const [attested, attest] = useState(false);
  const [history, showHistory] = useState(false);
  const { body, state, issues, revision, observation, checked_at, cases } = row;
  const ready = !issues.length && observation?.length && observation.every((s) => s.digest);
  return (
    <>
      <Panel
        title={body.title + ' · v' + revision}
        intro={'England · ' + body.from + ' to ' + body.until + ' · ' + status(row)}
        actions={
          <>
            <Button icon={History} onClick={() => showHistory(!history)}>
              History
            </Button>
            <Button disabled={!!busy} onClick={edit}>
              Edit definition
            </Button>
          </>
        }
      >
        <div className="ck-stack">
          <RuleSummary body={body} />
          {row.reason && <Notice tone="error">{row.reason}</Notice>}
          {state === 'approved' && (
            <p>
              Approved by {row.reviewer} · {formatTime(row.approved_at)}
            </p>
          )}
          {!!issues.length && (
            <Notice tone="warning" title="Before approval">
              <ul>
                {issues.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </Notice>
          )}
          <details>
            <summary>
              Synthetic checks · {cases.filter((c) => c.passed).length} of {cases.length} passed
            </summary>
            {cases.map((result, i) => {
              const test = body.tests[i];
              return (
                <p key={i}>
                  <strong>
                    {result.passed ? 'Pass' : 'Fail'} · {result.actual ? 'Included' : 'Excluded'}
                  </strong>{' '}
                  · Born {test.born} · assessed {test.asOf}
                  {test.events.map((e) => ' · ' + e.set + ' ' + e.ago + ' days before')} ·{' '}
                  {result.routes.map((j) => body.routes[j].name).join(', ') || 'No route'}
                </p>
              );
            })}
          </details>
          <div className="ck-stack">
            <strong>Source checks · {checked_at ? formatTime(checked_at) : 'Awaiting first check'}</strong>
            {observation?.map((s, i) => (
              <p key={i}>
                {s.digest ? 'Verified page' : 'Unavailable'} · {s.title || s.url}
                {s.digest && row.baseline?.[i]?.digest !== undefined && row.baseline[i].digest !== s.digest
                  ? ' · Content changed'
                  : ''}
              </p>
            ))}
            <p>
              Check each link for current guidance. Automatic checks pause approved versions if content changes or
              verification lapses for 48 hours.
            </p>
            {state === 'draft' && (
              <label className="ck-tick">
                <input
                  type="checkbox"
                  disabled={!ready || !!busy}
                  checked={attested}
                  onChange={(e) => attest(e.target.checked)}
                />
                I confirm qualified clinical sign-off for this scope, local verification of every code and
                exclusion, and review of the sources and synthetic tests.
              </label>
            )}
            <div className="ap-actions">
              <Button
                disabled={!!busy || !body.sources.length}
                busy={busy === 'monitor'}
                onClick={() => {
                  attest(false);
                  run('monitor');
                }}
              >
                Check sources
              </Button>
              {state === 'draft' && (
                <Button
                  disabled={!attested || !ready || !!busy}
                  kind="primary"
                  icon={ShieldCheck}
                  busy={busy === 'approve'}
                  onClick={() => run('approve', { attested, digests: observation.map((s) => s.digest) })}
                >
                  Approve version
                </Button>
              )}
              {state === 'approved' && (
                <ConfirmButton disabled={!!busy} question="Pause reports?" onConfirm={() => run('suspend')}>
                  Suspend
                </ConfirmButton>
              )}
            </div>
          </div>
        </div>
      </Panel>
      {history && <Versions row={row} />}
      <Evidence row={row} run={run} busy={busy} />
    </>
  );
}

const messages = {
  approve: 'Clinical review recorded.',
  save: 'Saved a new draft.',
  research: 'Research notes saved for review.',
  monitor: 'Source checks finished.',
  suspend: 'Reports paused.',
};

export default function ClinicalKnowledge() {
  const state = useLoad(load);
  const task = useTask();
  const params = new URLSearchParams(window.location.search);
  const [selected, choose] = useState(params.get('topic') || 'shingles');
  const [editing, edit] = useState(params.has('new') ? 'new' : '');
  if (!state.data) return <LoadState {...state} retry={state.reload} />;
  const { definitions, totals, today, clusters } = state.data;
  const row = definitions.find((r) => r.topic === selected) || definitions[0];
  const run = (action, data = {}, callback) =>
    task.run(action, async () => {
      const result = await callPrivateApi(path, { action, topic: row?.topic, revision: row?.revision, ...data });
      if (callback) {
        callback(result);
        return;
      }
      await state.reload();
      choose(result.definition.topic);
      edit('');
      return messages[action];
    });
  const count = (prop, pattern = /./) =>
    totals.filter((r) => pattern.test(r.event)).reduce((n, r) => n + Number(r[prop]), 0);
  return (
    <Page
      title="Clinical knowledge"
      intro="Review the guidance and local coding behind eligibility searches in SystmOne Report Maker."
      actions={
        <Button
          icon={Plus}
          kind="primary"
          disabled={!!editing || !!task.busy}
          onClick={() => {
            edit('new');
            task.clear();
          }}
        >
          New topic
        </Button>
      }
    >
      <div className="ck-admin">
        {!editing && (
          <>
            <Stats>
              <Stat
                label="Approved"
                value={definitions.filter((d) => d.active).length + ' / ' + definitions.length}
                detail="Available for review reports"
              />
              <Stat
                label="Needs review"
                value={count('hits', /Blocked|Unsupported/)}
                detail="Blocked or unsupported · 30 days"
              />
              <Stat label="Web searches" value={count('searches')} detail="Last 30 days" />
              <Stat
                label="Estimated API cost"
                value={money(count('gbp'))}
                detail="Planning and research · 30 days"
              />
            </Stats>
            <details>
              <summary>Usage by topic and action</summary>
              <Table
                label="Usage over 30 days"
                rows={totals}
                rowKey={(r) => r.event + ':' + r.topic}
                columns={[
                  { key: 'event', label: 'Action' },
                  { key: 'topic', label: 'Topic', render: (r) => r.topic || 'General' },
                  { key: 'hits', label: 'Requests', numeric: true },
                  { key: 'searches', label: 'Searches', numeric: true },
                  { key: 'gbp', label: 'Estimated cost', numeric: true, render: (r) => money(r.gbp) },
                ]}
              />
            </details>
            <div className="ck-choices" aria-label="Clinical topics">
              {definitions.map((r) => (
                <button
                  type="button"
                  key={r.topic}
                  aria-pressed={row?.topic === r.topic}
                  disabled={!!task.busy}
                  onClick={() => {
                    choose(r.topic);
                    task.clear();
                  }}
                >
                  <strong>{r.body.title}</strong>
                  <Status tone={r.active ? 'success' : r.state === 'draft' ? 'waiting' : 'warning'}>
                    {status(r)} · v{r.revision}
                  </Status>
                </button>
              ))}
            </div>
          </>
        )}
        {state.error && <LoadState error={state.error} retry={state.reload} />}
        {!editing && task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
        {editing ? (
          <ClinicalEditor
            row={editing === 'new' ? null : row}
            {...{ today, clusters, run }}
            busy={task.busy}
            close={() => {
              edit('');
              task.clear();
            }}
          />
        ) : (
          row && (
            <Review
              key={[row.topic, row.revision, row.state, row.checked_at].join('/')}
              row={row}
              run={run}
              busy={task.busy}
              edit={() => {
                edit('edit');
                task.clear();
              }}
            />
          )
        )}
        {editing && task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
        <Dictionary />
      </div>
    </Page>
  );
}
