import { useEffect, useRef, useState } from 'react';
import { BookOpenCheck, ExternalLink } from 'lucide-react';
import './clinicalReview.css';

const format = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function RuleSummary({ body }) {
  return (
    <div className="ck-summary">
      <p>{body.summary}</p>
      <details>
        <summary>Review routes and codes</summary>
        <p>Any one route can qualify. All requirements within it must hold.</p>
        {body.routes.map((route, i) => (
          <div key={i}>
            <strong>{route.name}</strong> · age {route.min}–{route.max}
            {route.bornFrom && ' · born from ' + format(route.bornFrom)}
            {route.bornTo && ' · born by ' + format(route.bornTo)}
            {route.conditions.map((c, j) => (
              <p key={j}>
                {c.exclude ? 'Exclude' : 'Require'} {c.set}
                {c.within ? ' within ' + c.within + ' days' : ' at any time'}
                {c.gap ? ' and at least ' + c.gap + ' days ago' : ''}
              </p>
            ))}
          </div>
        ))}
        {body.invitation && (
          <p>
            Count invitations using <strong>{body.invitation}</strong>.
          </p>
        )}
        {body.sets.map((s) => (
          <div key={s.key}>
            <strong>{s.key}</strong> · {s.system.toUpperCase()} · {s.evidence}
            {s.entries.map((e) => (
              <p key={e.code}>
                {e.code} · {e.term}
              </p>
            ))}
          </div>
        ))}
      </details>
      <div className="ck-sources">
        {body.sources.map((url, i) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
            {i + 1}. {new URL(url).hostname.replace('www.', '')} <ExternalLink size={12} />
          </a>
        ))}
      </div>
    </div>
  );
}

export default function ClinicalReview({ review, busy, edit, confirm }) {
  const { topic, body, revision, day, active, message, initial, problems, reason, ticket } = review;
  const panel = useRef(null);
  useEffect(() => {
    if (window.innerWidth < 900) panel.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const [choice, set] = useState(initial);
  const [accepted, accept] = useState(false);
  const field = (name, value) => {
    set({ ...choice, [name]: value });
    accept(false);
  };
  const invite = choice?.mode !== 'none';
  const atEvent = choice?.when === 'invitation';
  const first =
    choice?.days && choice.days <= 365 ? new Date(Date.parse(day) - (choice.days - 1) * 86400000) : null;
  const when = atEvent ? 'on at least one invitation day' : 'on the report date';
  const limit = atEvent ? 31 : 365;
  const valid =
    choice &&
    (!invite ||
      (Number.isInteger(choice.days) &&
        choice.days > 0 &&
        choice.days <= limit &&
        (choice.mode === 'first' || (Number.isInteger(choice.n) && choice.n > 0 && choice.n <= 1000)) &&
        (!atEvent || first.toISOString().slice(0, 10) >= body.from))) &&
    !(atEvent && choice.mode === 'at most');
  return (
    <section ref={panel} className="rm-card ck-review" aria-label="Clinical review">
      <div className="rm-kicker">
        <BookOpenCheck size={17} /> Clinical knowledge {topic && ' · v' + revision}
      </div>
      <h2>{body?.title || 'Guidance needed'}</h2>
      {!active && (
        <div className="ck-hold" role="status">
          <strong>{message || reason || 'Clinical review required before a report can be built.'}</strong>
          {topic === 'shingles' && !message && (
            <p>Check how the practice records invitations and confirms current severe immunosuppression.</p>
          )}
          {!!problems?.length && (
            <ul>
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          <a
            href={'/admin/clinical-knowledge' + (topic ? '?topic=' + topic : '?new=1')}
            target="_blank"
            rel="noopener noreferrer"
          >
            {topic ? 'Review definition' : 'Research a new topic'} <ExternalLink size={14} />
          </a>
        </div>
      )}
      {body && (
        <>
          <p>
            {active ? 'Approved' : 'Preview only'} · Active GMS · {format(day)}
          </p>
          <RuleSummary body={body} />
          {invite && (
            <fieldset disabled={busy}>
              <legend>How should invitations count?</legend>
              <div className="ck-options">
                <label>
                  Recorded invitations
                  <select value={choice.mode} onChange={(e) => field('mode', e.target.value)}>
                    <option value="exactly">Exactly</option>
                    <option value="at least">At least</option>
                    <option value="at most">At most, including zero</option>
                    <option value="first">First ever</option>
                  </select>
                </label>
                {choice.mode !== 'first' && (
                  <label>
                    Number
                    <input
                      type="number"
                      min="1"
                      max="1000"
                      value={choice.n || ''}
                      onChange={(e) => field('n', Number(e.target.value))}
                    />
                  </label>
                )}
                <label>
                  Last calendar days
                  <input
                    type="number"
                    min="1"
                    max={limit}
                    value={choice.days || ''}
                    placeholder="Days"
                    onChange={(e) => field('days', Number(e.target.value))}
                  />
                </label>
                <label>
                  Eligible when?
                  <select value={choice.when} onChange={(e) => field('when', e.target.value)}>
                    <option value="today">On the report date</option>
                    <option value="invitation">When invited</option>
                  </select>
                </label>
              </div>
              {valid ? (
                <p>
                  {format(first)} to {format(day)} inclusive. Check eligibility {when}. Count every matching coded
                  entry, including duplicates. Uncoded messages won’t count.
                </p>
              ) : (
                <p role="status">
                  {atEvent && choice.mode === 'at most'
                    ? 'At most includes people with no invitation. Choose the report date.'
                    : 'Enter a count from 1 to 1,000 and a window of 1–' +
                      limit +
                      ' days within the applicable dates.'}
                </p>
              )}
            </fieldset>
          )}
        </>
      )}
      {active && (
        <label className="ck-accept">
          <input type="checkbox" checked={accepted} disabled={busy} onChange={(e) => accept(e.target.checked)} />
          These are all the criteria I intend. I’ll check the results clinically before use.
        </label>
      )}
      <div className="ck-actions">
        <button type="button" className="rm-secondary" disabled={busy} onClick={edit}>
          Edit request
        </button>
        {active && (
          <button
            type="button"
            className="rm-action"
            disabled={!accepted || !valid || busy}
            onClick={() =>
              confirm({ ...choice, n: choice.mode === 'first' ? 1 : choice.n, confirmed: true, ticket })
            }
          >
            Build review report
          </button>
        )}
      </div>
    </section>
  );
}
