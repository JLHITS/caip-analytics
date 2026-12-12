import React, { useState } from 'react';
import { colours, number, percentage } from './dashboardMetrics';

const modes = ['Mode', 'Staff', 'Status'];

function appointmentRows(point, mode) {
  if (mode === 'Staff') {
    const staff = point.staffBreakdown;
    return staff && [['GP', staff.gpAppointments], ['Other staff', staff.otherStaffAppointments], ['Unknown', staff.unknownStaff]];
  }
  if (mode === 'Status') {
    const status = point.appointmentStatus;
    return status && [['Attended', status.attended], ['Did not attend', status.dna], ['Unknown', status.unknownStatus]];
  }
  const data = point.appointmentModes;
  return data && [
    ['Face to face', data.faceToFace], ['Telephone', data.telephone], ['Video / online', data.video],
    ['Home visit', data.homeVisit], ['Unknown', data.unknown],
  ];
}

function getMix(section, point, mode) {
  if (section === 'telephony') {
    const { inboundCalls, answeredCalls, missedCalls, telephony } = point;
    const rows = [
      ['Answered', answeredCalls], ['Missed', missedCalls],
      ['Ended in phone menu', telephony?.endedDuringIVR], ['Callback requested', telephony?.callbackRequested],
    ];
    return { title: 'Call outcomes', total: inboundCalls, unit: 'inbound calls', rows };
  }
  if (section === 'online-consultations') {
    return {
      title: 'Request types', total: point.ocSubmissions, unit: 'online requests',
      rows: [['Medical', point.ocClinicalSubmissions], ['Admin', point.ocAdminSubmissions], ['Other', point.oc?.otherSubmissions]],
    };
  }
  if (section === 'workforce') {
    return {
      title: 'Workforce mix', total: point.totalWte, unit: 'total WTE',
      rows: [['GP', point.gpWte], ['Other clinical', point.clinicalWte - point.gpWte], ['Non-clinical', point.adminWte]],
    };
  }
  return { title: 'Appointment mix', total: point.totalAppointments, unit: 'appointments', rows: appointmentRows(point, mode), modes };
}

function Donut({ rows, total, unit, digits }) {
  const [highlight, setHighlight] = useState(null);
  const current = rows[highlight];
  const arcs = [];
  for (const [label, value] of rows) {
    const last = arcs.at(-1);
    const start = last ? last.start + last.size : 0;
    arcs.push({ label, size: percentage(value, total), start });
  }
  return (
    <>
      <div className="dc-ring" aria-hidden="true">
        <svg viewBox="0 0 120 120">
          {arcs.map(({ label, size, start }, i) => (
            <circle key={label} cx="60" cy="60" r="51" transform="rotate(-90 60 60)" pathLength="100"
              fill="none" stroke={colours[i]} strokeWidth={i === highlight ? 16 : 13}
              strokeDasharray={`${size - Math.min(size * 0.15, 0.45)} 100`} strokeDashoffset={-start}
              opacity={current && highlight !== i ? 0.38 : 1}
              onPointerEnter={() => setHighlight(i)} onPointerLeave={() => setHighlight(null)}
            />
          ))}
        </svg>
        <div><strong>{number(current ? current[1] : total, digits)}</strong><span>{current ? current[0] : unit}</span></div>
      </div>
      <span className="sr-only">{number(total, digits)} {unit}</span>
      <ul className="dc-ring-key">
        {rows.map(([label, value], i) => (
          <li key={label} onPointerEnter={() => setHighlight(i)} onPointerLeave={() => setHighlight(null)}>
            <i style={{ background: colours[i] }} />{label}
            <b>{number(value, digits)}</b><span>{number(percentage(value, total), 1, '%')}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function MixChart({ section, point }) {
  const [mode, setMode] = useState(modes[0]);
  const mix = getMix(section, point, mode);
  const rows = (mix.rows || []).filter(([, value]) => Number.isFinite(value) && value >= 0);
  const residual = mix.total - rows.reduce((sum, [, value]) => sum + value, 0);
  // Pooled call records, for example, only distinguish answered and missed.
  if (rows.length && residual > 0.001) rows.push(['Unclassified', residual]);
  return (
    <section className="dc-panel dc-mix" aria-label={mix.title}>
      <div className="dc-panel-head">
        <h3>{mix.title}</h3>
        {mix.modes && (
          <select value={mode} onChange={event => setMode(event.target.value)} aria-label="Group appointments by">
            {mix.modes.map(item => <option key={item}>{item}</option>)}
          </select>
        )}
      </div>
      {mix.total > 0 && rows.length > 0 && residual >= -0.001
        ? <Donut key={mode} rows={rows} total={mix.total} unit={mix.unit} digits={section === 'workforce' ? 2 : 0} />
        : <div className="dc-empty">No breakdown available for {point.month}.</div>}
    </section>
  );
}
