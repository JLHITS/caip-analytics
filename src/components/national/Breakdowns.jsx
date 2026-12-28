import React, { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ROLE_LABELS } from '../../utils/workforceSchema';
import { summariseTimeOfDay } from '../../utils/telephonyTimeOfDay';
import { colours, coverageLabel, number, percentage } from './dashboardMetrics';

function Bars({ rows, total, digits = 0 }) {
  return (
    <ul className="dc-bars">
      {rows.map(([label, value], i) => {
        const pct = percentage(value, total);
        return (
          <li key={label}>
            <span>{label}</span>
            <div aria-hidden="true"><i style={{ width: (pct ?? 0) + '%', background: colours[i === 0 ? 0 : 1] }} /></div>
            <b>{number(value, digits)}</b><span>{number(pct, 1, '%')}</span>
          </li>
        );
      })}
    </ul>
  );
}

const cohorts = { bookingWait: 'All appointments', urgentBookingWait: 'Clinically urgent', nonUrgentBookingWait: 'Non-urgent' };

export function BookingWaits({ point }) {
  const [cohort, setCohort] = useState('bookingWait');
  const wait = point[cohort];
  return (
    <section className="dc-panel" aria-label="Booking waits">
      <div className="dc-panel-head">
        <h3>Booking waits</h3>
        <select value={cohort} onChange={event => setCohort(event.target.value)} aria-label="Booking cohort">
          {Object.entries(cohorts).map(([key, name]) => <option key={key} value={key} disabled={!point[key]}>{name}</option>)}
        </select>
      </div>
      {wait?.total > 0 ? (
        <>
          <Bars total={wait.total} rows={[
            ['Same day', wait.sameDay], ['1–7 days', wait.oneDay + wait.twoToSevenDays],
            ['8–14 days', wait.eightToFourteenDays], ['15–21 days', wait.fifteenToTwentyOneDays],
            ['22–28 days', wait.twentyTwoToTwentyEightDays], ['Over 28 days', wait.moreThan28Days],
            ...(wait.unknown ? [['Unknown', wait.unknown]] : []),
          ]} />
          <p className="dc-caption">{number(wait.total)} appointments · Days between booking and appointment</p>
        </>
      ) : <p className="dc-empty">No booking wait data for {point.month}.</p>}
    </section>
  );
}

export function WorkforceSummary({ point, onOpen }) {
  const groups = [['GP', point.gpWte], ['Other clinical', point.clinicalWte - point.gpWte], ['Non-clinical', point.adminWte]];
  return (
    <section className="dc-panel" aria-label="Workforce">
      <div className="dc-panel-head">
        <h3>Workforce</h3>
        <button type="button" className="dc-link" onClick={onOpen}>Explore workforce <ArrowUpRight size={14} /></button>
      </div>
      {point.totalWte > 0 ? (
        <>
          <div className="dc-staff-total"><strong>{number(point.totalWte, 2)}</strong> whole-time equivalents{point.staff?.partial && <small>{coverageLabel(point.staff)}</small>}</div>
          <div className="dc-staff-bar" aria-hidden="true">
            {groups.map(([label, value], i) => value > 0 && <div key={label} style={{ flex: value, background: colours[i] }} />)}
          </div>
          <ul className="dc-staff-key">
            {groups.map(([label, value], i) => (
              <li key={label}><span><i style={{ background: colours[i] }} />{label}</span><b>{number(value, 2)}</b></li>
            ))}
          </ul>
          <dl className="dc-ratios">
            <div><dt>Patients per GP WTE</dt><dd>{number(point.patientsPerGpWte)}</dd></div>
            <div><dt>Patients per clinical WTE</dt><dd>{number(point.patientsPerClinicalWte)}</dd></div>
          </dl>
        </>
      ) : <p className="dc-empty">No matching workforce figures for {point.month}.</p>}
    </section>
  );
}

export function RoleBreakdown({ record, month }) {
  const [unit, setUnit] = useState('wte');
  const data = record?.workforce;
  const roles = data?.roleTotals
    ? Object.entries(data.roleTotals).map(([roleGroup, role]) => ({ roleGroup, ...role }))
    : data?.records || [];
  const rows = roles.filter(role => role[unit] > 0).sort((a, b) => b[unit] - a[unit])
    .map(role => [ROLE_LABELS[role.roleGroup] || role.roleGroup, role[unit]]);
  const total = unit === 'wte' ? data?.totals?.totalWte : data?.totals?.totalHeadcount;
  return (
    <section className="dc-panel" aria-label="Staff by role">
      <div className="dc-panel-head">
        <div><h3>Staff by role</h3><p>{month} · {unit === 'wte' ? 'Whole-time equivalents' : 'Headcount by staff group'}</p></div>
        <select value={unit} onChange={event => setUnit(event.target.value)} aria-label="Staffing units">
          <option value="wte">WTE</option><option value="headcount">Headcount</option>
        </select>
      </div>
      {rows.length ? <Bars rows={rows} total={total} digits={unit === 'wte' ? 2 : 0} />
        : <p className="dc-empty">No staff breakdown for {month}.</p>}
    </section>
  );
}

export function CallPeriods({ point }) {
  const source = point.telephony?.timeOfDayData;
  const periods = summariseTimeOfDay(source);
  if (!point.hasCalls || !periods) return null;
  const coverage = point.isPcnAggregate && coverageLabel({
    practices: source.practicesWithData, of: point.memberCount, partial: source.practicesWithData < point.memberCount,
  });
  return (
    <section className="dc-panel" aria-label="Call demand by time of day">
      <div className="dc-panel-head"><h3>Call demand by time of day</h3><p>{point.month}</p></div>
      <Bars total={periods.total.inbound} rows={[
        ['8am–10am', periods.peak.inbound],
        ['10am–6.30pm', periods.restOfCore.inbound],
        ['Outside core hours', periods.outsideCore.inbound],
      ]} />
      <p className="dc-caption">Share of inbound calls across the whole day{coverage && ` · ${coverage}`}</p>
    </section>
  );
}

export function UrgencyMeasures({ point, england }) {
  const rows = [
    ['Urgent on the same day', point.urgentSameDayPct, england?.urgent?.sameDayPct],
    ['Non-urgent within 7 days', point.nonUrgentWithin7DaysPct, england?.nonUrgent?.within7DaysPct],
    ['Non-urgent within 14 days', point.nonUrgentWithin14DaysPct, england?.nonUrgent?.within14DaysPct],
    ['Urgency coverage', point.urgencyCoveragePct, england?.coveragePct],
  ];
  return (
    <section className="dc-panel">
      <div className="dc-panel-head"><h3>Access by urgency</h3><p>{point.month}</p></div>
      <table className="dc-urgency">
        <thead><tr><th scope="col">Measure</th><th scope="col">{point.isPcnAggregate ? 'PCN' : 'Practice'}</th><th scope="col">England</th></tr></thead>
        <tbody>{rows.map(([label, value, national]) => (
          <tr key={label}><th scope="row">{label}</th><td><strong>{number(value, 1, '%')}</strong></td><td>{number(national, 1, '%')}</td></tr>
        ))}</tbody>
      </table>
      <p className="dc-caption">England figures pool all appointments in the relevant group. Urgency data starts in June 2026.</p>
    </section>
  );
}
