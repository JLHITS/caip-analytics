import { useMemo, useState } from 'react';
import { Download, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { loadWorkforceDataSet } from '../../data/supplementalDataRepository';
import { AREAS, ROLES, ROLE_SKILLS } from '../../utils/qof/rules';
import {
  FULL_TIME_HOURS, WEEKS_PER_MONTH, assignTeam, planTeam, rateFor, rosterFromWorkforce, visitsFor,
} from '../../utils/qof/team';
import { teamTable } from '../../utils/qof/exports';
import { Choice, Explain, NumberField, Panel } from './parts';
import { count, joined, money, plural } from './format';

const hours = (value) => (value > 0 && value < 10 ? String(Number(value.toFixed(1))) : count(value));
const roleName = (role) => ROLES[role].name;

function Workload({ model, team, plan, setPlan, exportCsv }) {
  const setPatients = (area) => (value) => setPlan((previous) => {
    const patients = { ...previous.patients };
    if (value === null) delete patients[area];
    else patients[area] = value;
    return { ...previous, patients };
  });
  const setVisit = (area, position, change) => setPlan((previous) => ({
    ...previous,
    visits: { ...previous.visits, [area]: visitsFor(previous, area).map((visit, index) => (index === position ? { ...visit, ...change } : visit)) },
  }));
  const addVisit = (area) => setPlan((previous) => ({
    ...previous, visits: { ...previous.visits, [area]: [...visitsFor(previous, area), { role: 'ADMIN', minutes: 5 }] },
  }));
  const removeVisit = (area, position) => setPlan((previous) => ({
    ...previous, visits: { ...previous.visits, [area]: visitsFor(previous, area).filter((_, index) => index !== position) },
  }));
  return (
    <Panel title="The work" note={plan.mode === 'gaps' ? 'The fewest patients who’d need seeing to reach full points in each area. Change any number to fit your plan.' : 'Patients counted as done last year, to cost a full year of QOF.'}
      action={<button type="button" className="dc-link" onClick={() => exportCsv(teamTable(team, roleName), 'team')}><Download size={14} aria-hidden="true" /> CSV</button>}>
      {team.rows.length === 0 ? <p className="qof-empty">There are no gaps left to close on the figures shown.</p> : (
        <table className="qof-table qof-work">
          <caption className="sr-only">Patients, staff time, cost and income by area</caption>
          <thead><tr><th scope="col">Area</th><th scope="col">Patients</th><th scope="col" className="qof-left">Who sees them, and for how long</th><th scope="col">Hours</th><th scope="col">Staff cost</th><th scope="col">QOF income</th></tr></thead>
          <tbody>
            {team.rows.map((row) => (
              <tr key={row.area}>
                <th scope="row"><b>{row.name}</b>{row.overridden && <small>Suggested: {count(row.modelled)}</small>}</th>
                <td data-label="Patients"><NumberField hideLabel label={`${row.name} patients`} value={plan.patients[row.area]} placeholder={count(row.modelled)} max={model.listSize} width="76px" onCommit={setPatients(row.area)} /></td>
                <td data-label="Who and how long">
                  {row.visits.map((visit, position) => (
                    <span className="qof-visit" key={position}>
                      <select aria-label={`${row.name} staff ${position + 1}`} value={visit.role} onChange={(event) => setVisit(row.area, position, { role: event.target.value })}>
                        {Object.entries(ROLES).map(([key, role]) => <option key={key} value={key}>{role.name}</option>)}
                      </select>
                      <NumberField hideLabel label={`${row.name} minutes ${position + 1}`} value={visit.minutes} min={1} max={240} suffix="min" width="78px" onCommit={(value) => setVisit(row.area, position, { minutes: value ?? AREAS[row.area].team.minutes })} />
                      {row.visits.length > 1 && <button type="button" className="qof-icon" aria-label={`Remove ${ROLES[visit.role].name} from ${row.name}`} onClick={() => removeVisit(row.area, position)}><Trash2 size={14} aria-hidden="true" /></button>}
                      {position === row.visits.length - 1 && row.visits.length < 4 && <button type="button" className="qof-icon" aria-label={`Add another person to ${row.name}`} title="Add another person" onClick={() => addVisit(row.area)}><Plus size={14} aria-hidden="true" /></button>}
                    </span>
                  ))}
                </td>
                <td data-label="Hours">{hours(row.hours)}</td>
                <td data-label="Staff cost">{money(row.cost)}</td>
                <td data-label="QOF income">{money(row.income)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Total</th><td data-label="Patients">{count(team.patients)}</td><td className="qof-hide-small" /><td data-label="Hours">{hours(team.hours)}</td><td data-label="Staff cost">{money(team.cost)}</td><td data-label="QOF income">{money(team.income)}</td></tr></tfoot>
        </table>
      )}
      <Explain title="How this is worked out">
        <p>Some people are due in more than one area. Set how much time you expect to save by combining visits at the top of the page.</p>
        <p>If you plan to see fewer patients than suggested, income is reduced in proportion. Seeing more earns nothing extra, because points stop at the upper threshold.</p>
        <p>Minutes and staff costs are starting points, not guidance. Areas with no patient count, such as weight-loss medicines, aren’t included until you add one.</p>
      </Explain>
    </Panel>
  );
}

function Roster({ model, plan, setPlan, cover, weeks }) {
  const [status, setStatus] = useState('');
  const change = (id, next) => setPlan((previous) => ({ ...previous, roster: previous.roster.map((person) => (person.id === id ? { ...person, ...next } : person)) }));
  const add = () => setPlan((previous) => ({
    ...previous,
    roster: [...previous.roster, { id: `${Date.now()}-${previous.roster.length}`, name: '', role: 'NURSE', hoursPerWeek: 4, skills: [...ROLE_SKILLS.NURSE] }],
  }));
  const prefill = async () => {
    setStatus('loading');
    try {
      const { dataByMonth, latest } = await loadWorkforceDataSet();
      const practices = dataByMonth[latest]?.practices;
      if (!practices) throw new Error('Workforce figures are unavailable');
      const published = practices.find((practice) => practice.odsCode === model.practice.odsCode);
      const roster = rosterFromWorkforce(published?.workforce?.records);
      if (roster.length === 0) { setStatus('No published workforce figures were found for this practice.'); return; }
      setPlan((previous) => ({ ...previous, roster }));
      setStatus(`Added from NHS England’s ${latest} workforce figures, assuming a tenth of each person’s week goes on QOF. Change the hours to match your plan.`);
    } catch {
      setStatus('The workforce figures didn’t load. Try again in a moment.');
    }
  };
  return (
    <Panel title="Your team" note={`Hours each person can give to QOF, over the ${count(weeks)} weeks planned.`}
      action={(
        <div className="qof-actions">
          <button type="button" className="qof-button" data-small data-quiet onClick={prefill} disabled={status === 'loading'}>
            {status === 'loading' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Users size={14} aria-hidden="true" />} Use published workforce
          </button>
          <button type="button" className="qof-button" data-small onClick={add}><Plus size={14} aria-hidden="true" /> Add someone</button>
        </div>
      )}>
      <p role="status" className="dc-caption" hidden={!status || status === 'loading'}>{status}</p>
      {plan.roster.length === 0 ? <p className="qof-empty">Add the people who’ll do the work to see whether you have enough time.</p> : (
        <ul className="qof-roster">
          {plan.roster.map((person, position) => {
            const used = cover.people[position];
            const label = person.name || `Person ${position + 1}`;
            return (
              <li key={person.id}>
                <label><span>Name or job</span><input type="text" value={person.name} maxLength={60} placeholder={ROLES[person.role].name} onChange={(event) => change(person.id, { name: event.target.value })} /></label>
                <label><span>Role</span>
                  <select value={person.role} onChange={(event) => change(person.id, { role: event.target.value, skills: [...ROLE_SKILLS[event.target.value]] })}>
                    {Object.entries(ROLES).map(([key, role]) => <option key={key} value={key}>{role.name}</option>)}
                  </select>
                </label>
                <NumberField label="Hours a week" value={person.hoursPerWeek} max={500} step={0.5} width="80px" onCommit={(value) => change(person.id, { hoursPerWeek: value ?? 0 })} />
                <details className="qof-skills">
                  <summary>Covers {plural(person.skills.length, 'area')} <Plus size={13} aria-hidden="true" /></summary>
                  <fieldset><legend className="sr-only">Areas {label} covers</legend>
                    {Object.entries(AREAS).map(([key, area]) => (
                      <label key={key}><input type="checkbox" checked={person.skills.includes(key)}
                        onChange={(event) => change(person.id, { skills: event.target.checked ? [...person.skills, key] : person.skills.filter((skill) => skill !== key) })} /> {area.short}</label>
                    ))}
                  </fieldset>
                </details>
                <span className="qof-used">{hours(used?.used || 0)} of {hours(used?.capacity || 0)} hours used</span>
                <button type="button" className="qof-icon" aria-label={`Remove ${label}`} onClick={() => setPlan((previous) => ({ ...previous, roster: previous.roster.filter((item) => item.id !== person.id) }))}><Trash2 size={15} aria-hidden="true" /></button>
              </li>
            );
          })}
        </ul>
      )}
      {plan.roster.length > 0 && (
        <table className="qof-table">
          <caption className="sr-only">Hours needed and available by role</caption>
          <thead><tr><th scope="col">Role</th><th scope="col">Needed</th><th scope="col">Available</th><th scope="col">Short by</th></tr></thead>
          <tbody>
            {cover.roles.map((role) => (
              <tr key={role.role}>
                <th scope="row"><b>{role.name}</b>{role.areas.length > 0 && <small>Not fully covered: {joined(role.areas)}</small>}</th>
                <td data-label="Needed">{hours(role.needed)} hours</td><td data-label="Available">{hours(role.available)} hours</td>
                <td data-label="Short by">{role.short > 0.05 ? <strong className="qof-short">{hours(role.short)} hours <small>({role.wte.toFixed(2)} full-time)</small></strong> : 'Covered'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export default function Team({ model, record, update, position, exportCsv }) {
  const { plan } = record;
  const setPlan = (change) => update((previous) => ({ ...previous, plan: change(previous.plan) }));
  const defaultMonths = plan.mode === 'year' ? 12 : Math.max(0.5, position.isToolYear ? position.monthsLeft : 12);
  const months = plan.months ?? defaultMonths;
  const weeks = months * WEEKS_PER_MONTH;
  const team = useMemo(() => planTeam(model, plan), [model, plan]);
  const cover = useMemo(() => assignTeam(team, plan.roster, weeks), [team, plan.roster, weeks]);
  const set = (key) => (value) => setPlan((previous) => ({ ...previous, [key]: value ?? undefined }));
  return (
    <div className="dc-dashboard">
      <section className="dc-panel dc-position qof-headline" aria-label="Team plan">
        <div className="qof-headline-split">
          <div>
            <h3>{plan.mode === 'gaps' ? 'To close the gaps' : 'To repeat last year’s work'}</h3>
            <strong className="qof-hero">{hours(team.hours)} hours</strong>
            <p>{hours(weeks > 0 ? team.hours / weeks : 0)} hours a week for {count(weeks)} weeks, about {(weeks > 0 ? team.hours / weeks / FULL_TIME_HOURS : 0).toFixed(1)} full-time staff.
              {plan.roster.length > 0 && (cover.short > 0.05 ? ` Your team is ${hours(cover.short)} hours short.` : ' Your team can cover it.')}</p>
          </div>
          <dl className="qof-headline-row">
            <div><dt>Staff cost</dt><dd>{money(team.cost)}</dd></div>
            <div><dt>QOF income</dt><dd>{money(team.income)}</dd></div>
            <div><dt>{team.net >= 0 ? 'Left over' : 'Costs more by'}</dt><dd>{money(Math.abs(team.net))}</dd></div>
          </dl>
        </div>
      </section>
      <Panel title="Plan for" action={<Choice label="Plan for" value={plan.mode} options={[['gaps', 'Closing the gaps'], ['year', 'Last year’s work']]}
        onChange={(mode) => setPlan((previous) => ({ ...previous, mode, months: undefined, patients: {} }))} />}>
        <div className="qof-plan-fields">
          <NumberField label="Months to do it in" value={plan.months} placeholder={String(defaultMonths)} min={0.5} max={12} step={0.5} width="84px" onCommit={set('months')} />
          <NumberField label="Time saved by combining visits" value={plan.saving || null} placeholder="0" max={90} suffix="%" width="84px" onCommit={(value) => set('saving')(value ?? 0)} />
        </div>
        <h4 className="qof-plan-title">Staff cost for an hour</h4>
        <div className="qof-plan-fields">
          {Object.keys(ROLES).map((role) => (
            <NumberField key={role} label={ROLES[role].name} value={plan.rates[role]} placeholder={String(rateFor({}, role))} prefix="£" step={0.01} max={1000} width="84px"
              onCommit={(value) => setPlan((previous) => {
                const rates = { ...previous.rates };
                if (value === null) delete rates[role];
                else rates[role] = value;
                return { ...previous, rates };
              })} />
          ))}
        </div>
      </Panel>
      <Workload model={model} team={team} plan={plan} setPlan={setPlan} exportCsv={exportCsv} />
      <Roster model={model} plan={plan} setPlan={setPlan} cover={cover} weeks={weeks} />
    </div>
  );
}
