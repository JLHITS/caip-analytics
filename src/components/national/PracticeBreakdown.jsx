import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { summariseTimeOfDay } from '../../utils/telephonyTimeOfDay';
import { coverageLabel, dashboardPoint, number, percentage, sourceOf } from './dashboardMetrics';

const patients = { key: 'listSize', label: 'Patients', count: true };
const gpPerDay = { key: 'gpApptPerDayPct', label: 'GP appts / working day', digits: 2, unit: '%' };
const sameDay = { key: 'sameDayPct', label: 'Same-day bookings', digits: 1, unit: '%' };
const missed = { key: 'missedCallPct', label: 'Missed calls', digits: 1, unit: '%' };
const dna = { key: 'dnaPct', label: 'Did not attend', digits: 1, unit: '%' };
const onlineRate = { key: 'ocPer1000', label: 'Online requests per 1,000', digits: 1 };
const perGp = { key: 'patientsPerGpWte', label: 'Patients per GP WTE' };

const columnsFor = {
  overview: [patients, gpPerDay, sameDay, missed, onlineRate, dna, perGp],
  appointments: [
    patients,
    { key: 'totalApptsPer1000', label: 'Appts per 1,000' },
    gpPerDay,
    { key: 'otherApptPerDayPct', label: 'Other staff / working day', digits: 2, unit: '%' },
    sameDay,
    { key: 'urgentSameDayPct', label: 'Urgent, same day', digits: 1, unit: '%' },
    { key: 'nonUrgentWithin14DaysPct', label: 'Non-urgent, 14 days', digits: 1, unit: '%' },
    dna,
  ],
  telephony: [
    { key: 'inboundCalls', label: 'Inbound calls', count: true },
    { key: 'inboundCallsPer1000', label: 'Calls per 1,000', digits: 1 },
    { key: 'answeredCallPct', label: 'Answered', digits: 1, unit: '%' },
    missed,
    { key: 'peakCallAnsweredPct', label: 'Answered, 8am–10am', digits: 1, unit: '%' },
    { key: 'coreCallWithin2MinPct', label: 'Within 2 min, core hours', digits: 1, unit: '%' },
  ],
  'online-consultations': [
    { key: 'ocSubmissions', label: 'Requests', count: true },
    onlineRate,
    { key: 'ocMedicalPct', label: 'Medical share', digits: 1, unit: '%' },
    { key: 'gpApptOrOCPerDayPct', label: 'GP appts + medical / working day', digits: 2, unit: '%' },
    { key: 'ocSuppliers', label: 'Supplier', text: true },
  ],
  workforce: [
    patients,
    { key: 'totalWte', label: 'Total WTE', digits: 1, count: true },
    { key: 'gpWte', label: 'GP WTE', digits: 1, count: true },
    { key: 'clinicalWte', label: 'Clinical WTE', digits: 1, count: true },
    perGp,
    { key: 'patientsPerClinicalWte', label: 'Patients per clinical WTE' },
  ],
};

const gaps = {
  telephony: point => !point.hasCalls && 'No telephony figures',
  'online-consultations': point => !point.hasOnline && 'No online consultation figures',
  workforce: point => !point.totalWte && 'No workforce figures',
};

const asPercent = fraction => (Number.isFinite(fraction) ? fraction * 100 : null);

// Suppliers are mostly published in capitals, with legal suffixes. Short names are initials.
const supplierName = name => name
  .replace(/\s+(LIMITED|LTD|PLC|LLP)\.?$/i, '')
  .replace(/\b[A-Z]{4,}\b/g, word => word[0] + word.slice(1).toLowerCase());

// NHS England lists these practices with zero requests and the supplier "No Data".
const withoutOnlineFigures = member => Boolean(member.oc?.suppliers?.includes('No Data'));

function practiceRow(member) {
  const reported = {
    ...member,
    ...(withoutOnlineFigures(member) && { oc: null, hasOCData: false }),
    ...(!member.workforce && { gpWte: null, patientsPerGpWte: null }),
  };
  return withExtras(dashboardPoint(reported, member.workforce));
}

function withExtras(point) {
  const periods = point.hasCalls ? summariseTimeOfDay(point.telephony?.timeOfDayData) : null;
  return {
    ...point,
    answeredCallPct: percentage(point.answeredCalls, point.inboundCalls),
    peakCallAnsweredPct: asPercent(periods?.peak.answerRate),
    coreCallWithin2MinPct: asPercent(periods?.core.within2MinPct),
    ocSuppliers: (point.oc?.suppliers || []).map(supplierName).join(', '),
  };
}

function compare(a, b, { key, text }, direction) {
  const [x, y] = [a[key], b[key]];
  const empty = value => (text ? !value : !Number.isFinite(value));
  // Practices without a figure stay at the bottom whichever way the column is sorted.
  if (empty(x) || empty(y)) return empty(x) - empty(y);
  return (text ? x.localeCompare(y) : x - y) * direction;
}

/** Every practice in the PCN next to the PCN's own figure. */
export default function PracticeBreakdown({ section, month, point, members, onOpenPractice }) {
  const [sort, setSort] = useState({ key: null, direction: -1 });
  const columns = columnsFor[section].filter(({ key }) => (
    key !== 'peakCallAnsweredPct' && key !== 'coreCallWithin2MinPct' || point.telephony?.timeOfDayData
  ));
  const rows = useMemo(() => members.map(practiceRow), [members]);
  const pcn = useMemo(() => withExtras(point), [point]);
  const zeroed = columns.some(({ key }) => sourceOf(key) === 'online') ? members.filter(withoutOnlineFigures).length : 0;
  const name = { key: 'gpName', label: 'Practice', text: true };
  const column = [name, ...columns].find(item => item.key === sort.key);
  const sorted = [...rows].sort((a, b) => (
    column && compare(a, b, column, sort.direction) || b.listSize - a.listSize || a.gpName.localeCompare(b.gpName)
  ));
  const highest = Object.fromEntries(columns.filter(item => !item.count && !item.text).map(({ key }) => (
    [key, Math.max(0, ...[...rows, pcn].map(row => row[key]).filter(Number.isFinite))]
  )));
  const sortBy = ({ key, text }) => setSort(current => ({
    key, direction: current.key === key ? -current.direction : text ? 1 : -1,
  }));
  const heading = item => {
    const active = sort.key === item.key;
    const Arrow = sort.direction > 0 ? ArrowUp : ArrowDown;
    return (
      <th key={item.key} scope="col" aria-sort={active ? (sort.direction > 0 ? 'ascending' : 'descending') : undefined}>
        <button type="button" onClick={() => sortBy(item)}>{item.label}{active && <Arrow size={12} aria-hidden="true" />}</button>
      </th>
    );
  };
  return (
    <section className="dc-panel dc-practices" aria-label="Practice breakdown">
      <div className="dc-panel-head">
        <div>
          <h3>Practice by practice</h3>
          <p>{month} · {rows.length} {rows.length === 1 ? 'practice' : 'practices'} · Choose a heading to sort, or a practice to open it</p>
        </div>
        <p className="dc-key"><i />Practice<span />PCN</p>
      </div>
      <div className="dc-practice-table" tabIndex={0} role="region" aria-label="Figures for each practice">
        <table>
          <thead><tr>{heading(name)}{columns.map(heading)}</tr></thead>
          <tbody>
            <tr className="dc-pcn-row">
              <th scope="row">Whole PCN</th>
              {columns.map(({ key, digits, unit, text }) => {
                const partial = coverageLabel(pcn[sourceOf(key)]);
                return (
                  <td key={key}>
                    {!text && <strong>{number(pcn[key], digits, unit)}</strong>}
                    {!text && partial && Number.isFinite(pcn[key]) && <small>{partial}</small>}
                  </td>
                );
              })}
            </tr>
            {sorted.map(row => {
              const gap = gaps[section]?.(row);
              return (
                <tr key={row.odsCode}>
                  <th scope="row">
                    <button type="button" onClick={() => onOpenPractice(row.odsCode)}>{row.gpName}</button>
                    {gap && <small>{gap}</small>}
                  </th>
                  {columns.map(({ key, digits, unit, text }) => (
                    <td key={key}>
                      {text ? row[key] || '—' : number(row[key], digits, unit)}
                      {highest[key] > 0 && Number.isFinite(row[key]) && (
                        <div className="dc-practice-bar" aria-hidden="true">
                          <i style={{ width: row[key] / highest[key] * 100 + '%' }} />
                          {Number.isFinite(pcn[key]) && <span style={{ left: pcn[key] / highest[key] * 100 + '%' }} />}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="dc-caption">Bars compare practices within a column. Higher is not always better. A dash means no figure was published.
        {zeroed > 0 && ` Online requests from ${zeroed === 1 ? '1 practice' : `${zeroed} practices`} without figures count as zero in the PCN total.`}
      </p>
    </section>
  );
}
