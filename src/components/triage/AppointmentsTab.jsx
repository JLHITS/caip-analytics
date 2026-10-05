import React from 'react';
import { Bar } from 'react-chartjs-2';
import Card from '../ui/Card';
import { DAYS_ORDER, LEAD_TIME_BUCKETS, URGENCY_LEVELS, URGENCY_TARGET_WORKING_DAYS } from '../../utils/rapidHealthParser';
import {
  BarList, InfoNote, SectionTitle, SplitBar, StatTile,
} from './triageUi';
import {
  ORDINAL_BLUES, SERIES_COLORS, URGENCY_COLORS, formatCount, formatMinutes, formatPct, share, stackedChartOptions,
} from './triageTheme';

const TARGET_TEXT = { RED: 'same open day', AMBER: 'next open day', YELLOW: 'within 3 open days', GREEN: 'within 5 open days' };
const SLOT_COLOURS = ['RED', 'AMBER', 'YELLOW', 'GREEN'];
const URGENT_FIRST = [...URGENCY_LEVELS].reverse();

export default function AppointmentsTab({ data }) {
  if (!data.leadTimeByUrgency) {
    return (
      <Card>
        <p className="text-sm text-slate-500">This shared dashboard was created with an earlier version of the tool and has no appointment analysis.</p>
      </Card>
    );
  }

  const journey = data.bookingJourney;
  const mix = data.appointmentMix;
  const attended = journey.booked + journey.rescheduled;
  const leadRows = URGENT_FIRST.filter(u => data.leadTimeByUrgency[u]?.total > 0);
  const roleItems = Object.entries(mix.byRole).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const modalityItems = Object.entries(mix.byModality).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const typeItems = Object.entries(mix.byRequestType).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const openDays = DAYS_ORDER.filter(d => mix.bookedPerDay[d].total > 0);

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle title="Booking journey" description="From a request arriving, to a clinician sending a booking invite, to the patient choosing a slot." />
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <StatTile label="Appointments booked" value={formatCount(attended)} sub={`${formatCount(journey.rescheduled)} rescheduled`} accent="purple" />
          <StatTile label="Median time to invite" value={formatMinutes(journey.medianMinsToInvite)} sub={`${formatPct(journey.pctInvitedWithin1h)} invited within 1 hour`} />
          <StatTile label="Median invite to booking" value={formatMinutes(journey.medianMinsInviteToBook)} sub={`90% book within ${formatMinutes(journey.p90MinsInviteToBook)}`} />
          <StatTile label="Invites not booked (2+ days)" value={formatCount(journey.stalePending)} sub={`${formatPct(share(journey.pending, journey.invited))} of invites still pending`} accent={journey.stalePending > 0 ? 'amber' : 'slate'} />
          <StatTile label="Cancelled" value={formatCount(journey.cancelled)} sub={`${formatPct(share(journey.cancelled, attended + journey.cancelled), 1)} of bookings`} />
        </div>
        {journey.inviteByUrgency && (
          <div className="overflow-x-auto mt-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Medical urgency</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Invites sent</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Median time to invite</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">90th percentile</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Within 1 hour</th>
                </tr>
              </thead>
              <tbody>
                {URGENT_FIRST.map(u => {
                  const row = journey.inviteByUrgency[u];
                  if (!row?.count) return null;
                  return (
                    <tr key={u} className="border-b border-slate-100">
                      <td className="py-2 px-3"><Chip urgency={u} /></td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatCount(row.count)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatMinutes(row.median)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatMinutes(row.p90)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatPct(row.within60)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle
          title="Seen within the urgency target"
          description="Booked medical appointments, counted in open (Mon–Fri) days from the request. A weekend request counts from Monday."
        />
        {leadRows.length === 0 ? (
          <p className="text-sm text-slate-500">No booked medical appointments with an appointment date in this extract.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              {leadRows.map(u => {
                const l = data.leadTimeByUrgency[u];
                const c = URGENCY_COLORS[u];
                return (
                  <div key={u} className={`p-4 rounded-xl border-l-4 ${c.bg} ${c.border}`}>
                    <p className={`text-xs font-bold ${c.text}`}>{u} · {TARGET_TEXT[u]}</p>
                    <p className="text-3xl font-bold text-slate-900 tabular-nums mt-1">{formatPct(l.pctWithinTarget)}</p>
                    <p className="text-xs text-slate-600 mt-1">{formatCount(l.withinTarget)} of {formatCount(l.total)} within target</p>
                    <p className="text-xs text-slate-600">
                      Auto-booked {l.automatedPctWithinTarget === null ? '–' : formatPct(l.automatedPctWithinTarget)} ·
                      clinician {l.clinicianPctWithinTarget === null ? '–' : formatPct(l.clinicianPctWithinTarget)}
                    </p>
                  </div>
                );
              })}
            </div>
            <div className="h-56">
              <Bar
                data={{
                  labels: leadRows,
                  datasets: LEAD_TIME_BUCKETS.map((bucket, i) => ({
                    label: bucket === 'Same day' ? 'Same day' : `${bucket} open day${bucket === '1' ? '' : 's'}`,
                    data: leadRows.map(u => share(data.leadTimeByUrgency[u].buckets[bucket], data.leadTimeByUrgency[u].total)),
                    counts: leadRows.map(u => data.leadTimeByUrgency[u].buckets[bucket]),
                    backgroundColor: ORDINAL_BLUES[i],
                    borderColor: '#ffffff',
                    borderWidth: 1,
                  })),
                }}
                options={stackedChartOptions({
                  indexAxis: 'y',
                  scales: {
                    x: { stacked: true, max: 100, grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%` } },
                    y: { stacked: true, grid: { display: false } },
                  },
                  plugins: {
                    legend: { position: 'top', labels: { boxWidth: 12, boxHeight: 12 } },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCount(ctx.dataset.counts[ctx.dataIndex])} (${ctx.parsed.x.toFixed(1)}%)` } },
                  },
                })}
              />
            </div>
            <InfoNote>
              Targets follow the slot model used on the Slot Analysis tab (RED {URGENCY_TARGET_WORKING_DAYS.RED}, AMBER {URGENCY_TARGET_WORKING_DAYS.AMBER},
              YELLOW {URGENCY_TARGET_WORKING_DAYS.YELLOW}, GREEN {URGENCY_TARGET_WORKING_DAYS.GREEN} open days). Low-urgency requests seen the same day can be a
              sign that urgent capacity is being used for routine care.
            </InfoNote>
          </>
        )}
      </Card>

      {data.slotColourMatch && (data.slotColourMatch.automated.total + data.slotColourMatch.clinician.total) > 0 && (
        <Card>
          <SectionTitle
            title="Slot colour vs triage urgency"
            description="Did the appointment's slot colour match the urgency Rapid Health assigned? Medical requests offered an appointment."
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {[['automated', 'Auto-booked by the patient'], ['clinician', 'Booked after clinician review']].map(([key, title]) => {
              const g = data.slotColourMatch[key];
              if (!g.total) return null;
              return (
                <div key={key}>
                  <h4 className="text-sm font-semibold text-slate-700 mb-2">{title} <span className="font-normal text-slate-500">({formatCount(g.total)})</span></h4>
                  <SplitBar
                    total={g.total}
                    parts={[
                      { key: 'same', label: 'Same colour', value: g.same, color: SERIES_COLORS[0] },
                      { key: 'more', label: 'More urgent slot', value: g.moreUrgent, color: SERIES_COLORS[1] },
                      { key: 'less', label: 'Less urgent slot', value: g.lessUrgent, color: SERIES_COLORS[2] },
                      { key: 'none', label: 'No colour in slot name', value: g.uncoloured, color: '#94a3b8' },
                    ]}
                  />
                  <ColourMatrix matrix={g.matrix} />
                </div>
              );
            })}
          </div>
          <InfoNote>
            Lower-urgency requests booked into RED slots use same-day capacity. When those slots run out, auto-booking RED
            requests fail with &quot;no slots free&quot; (see Automation). Auto-booked requests landing in a less urgent slot reflect the
            slot types each urgency is allowed to book in Rapid Health.
          </InfoNote>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <SectionTitle title="Who patients saw" description={`${formatCount(mix.total)} appointments, from slot type names`} />
          <BarList items={roleItems} total={mix.total} />
        </Card>
        <Card>
          <SectionTitle title="Appointment type" />
          <BarList items={modalityItems} total={mix.total} color="#6366f1" />
        </Card>
        <Card>
          <SectionTitle title="Booked from" description="Request type that led to the booking" />
          <BarList items={typeItems} total={mix.total} color="#0ea5e9" />
        </Card>
      </div>

      {openDays.length > 0 && (
        <Card>
          <SectionTitle
            title="Appointments booked per day, by slot colour"
            description="Average Rapid Health bookings on each appointment day within the extract window. Appointments booked outside Rapid Health are not included."
          />
          <div className="h-64">
            <Bar
              data={{
                labels: openDays,
                datasets: [...SLOT_COLOURS, 'Other'].map(colour => ({
                  label: colour === 'Other' ? 'No colour' : colour,
                  data: openDays.map(d => mix.bookedPerDay[d][colour]),
                  backgroundColor: URGENCY_COLORS[colour].chart,
                  borderColor: '#ffffff',
                  borderWidth: 1,
                })),
              }}
              options={stackedChartOptions()}
            />
          </div>
        </Card>
      )}
    </div>
  );
}

const Chip = ({ urgency }) => {
  const c = URGENCY_COLORS[urgency] || URGENCY_COLORS.Other;
  return <span className={`px-2 py-0.5 rounded text-xs font-bold ${c.bg} ${c.text}`}>{urgency}</span>;
};

function ColourMatrix({ matrix }) {
  const rows = ['BLACK', ...[...URGENCY_LEVELS].reverse()].filter(u => matrix[u] && Object.values(matrix[u]).some(v => v > 0));
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto mt-4">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200">
            <th className="text-left py-1.5 px-2 font-medium text-slate-600">Triage ↓ / Slot →</th>
            {SLOT_COLOURS.map(c => <th key={c} className="text-right py-1.5 px-2 font-medium text-slate-600">{c}</th>)}
            <th className="text-right py-1.5 px-2 font-medium text-slate-600">None</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(u => {
            const total = Object.values(matrix[u]).reduce((a, b) => a + b, 0);
            return (
              <tr key={u} className="border-b border-slate-100">
                <td className="py-1.5 px-2"><Chip urgency={u} /></td>
                {[...SLOT_COLOURS, 'none'].map(c => {
                  const v = matrix[u][c];
                  const isMatch = c === u;
                  return (
                    <td key={c} className={`text-right py-1.5 px-2 tabular-nums ${isMatch ? 'font-semibold text-slate-900 bg-slate-50' : 'text-slate-600'}`}>
                      {v ? `${formatCount(v)} (${formatPct(share(v, total))})` : '–'}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
