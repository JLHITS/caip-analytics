import React, { useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { CheckCircle, ChevronDown, ChevronUp } from 'lucide-react';
import Card from '../ui/Card';
import { ALL_URGENCIES, AUTOMATION_OUTCOMES, DAYS_ORDER } from '../../utils/rapidHealthParser';
import {
  DayHourHeatmap, InfoNote, SectionTitle, SplitBar, StatTile,
} from './triageUi';
import {
  OUTCOME_COLORS, URGENCY_COLORS, formatCount, formatMinutes, formatPct, share, stackedChartOptions,
} from './triageTheme';

const ELIGIBLE_KEYS = ['automated', 'noAppointments', 'noValidEmail'];

export default function AutomationTab({ data }) {
  const [expanded, setExpanded] = useState(new Set());
  const funnel = data.automationFunnel;
  const hasReasons = Boolean(data.capabilities?.inboxReason);

  // Dashboards shared before the 2026 format only carry the older automation fields
  if (!funnel) return <LegacyAutomation data={data} />;

  const outcomes = AUTOMATION_OUTCOMES.filter(o => funnel.outcomes[o.key] > 0);
  const toggle = (key) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const urgencies = ALL_URGENCIES.filter(u => data.automationOutcomesByUrgency[u]?.total > 0);
  const hourRows = data.automationByHour.filter(h => h.total >= 10);
  const weeks = data.weeklyTrend.filter(w => w.medical > 0);
  const opportunities = data.pathwayOpportunities || [];

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle
          title="How medical requests left triage"
          description={hasReasons
            ? 'Every medical request either auto-booked, or went to the clinician inbox for one of the reasons below.'
            : 'This extract shows whether a request auto-booked, but not why the others went to the inbox.'}
        />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <StatTile label="Auto-booked" value={formatPct(funnel.automationRate)} sub={`${formatCount(funnel.outcomes.automated)} of ${formatCount(funnel.total)} medical requests`} accent="blue" />
          {hasReasons && (
            <>
              <StatTile label="Routed to auto-book" value={formatPct(funnel.potentialRate)} sub="Ceiling if every slot and email were available" accent="purple" />
              <StatTile label="Blocked: no slots free" value={formatCount(funnel.outcomes.noAppointments)} sub={`${formatPct(share(funnel.outcomes.noAppointments, funnel.eligible))} of auto-bookable requests`} accent="amber" />
              <StatTile label="Blocked: no valid email" value={formatCount(funnel.outcomes.noValidEmail)} sub={`${formatPct(share(funnel.outcomes.noValidEmail, funnel.eligible))} of auto-bookable requests`} accent="amber" />
            </>
          )}
        </div>
        <SplitBar parts={outcomes.map(o => ({ key: o.key, label: o.label, value: funnel.outcomes[o.key], color: OUTCOME_COLORS[o.key] }))} total={funnel.total} />
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 mt-4 text-xs text-slate-500">
          {outcomes.map(o => (
            <div key={o.key}><dt className="inline font-medium text-slate-600">{o.label}: </dt><dd className="inline">{o.description}</dd></div>
          ))}
        </dl>
      </Card>

      <Card>
        <SectionTitle title="Outcome by urgency" description="Share of each urgency that auto-booked or went to the inbox, and why." />
        <div className="h-64">
          <Bar
            data={{
              labels: urgencies,
              datasets: outcomes.map(o => ({
                label: o.label,
                data: urgencies.map(u => share(data.automationOutcomesByUrgency[u][o.key], data.automationOutcomesByUrgency[u].total)),
                counts: urgencies.map(u => data.automationOutcomesByUrgency[u][o.key]),
                backgroundColor: OUTCOME_COLORS[o.key],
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
                tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatCount(ctx.dataset.counts[ctx.dataIndex])} (${ctx.parsed.x.toFixed(1)}%)` } },
              },
            })}
          />
        </div>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-3 font-medium text-slate-600">Urgency</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">Requests</th>
                {outcomes.map(o => <th key={o.key} className="text-right py-2 px-3 font-medium text-slate-600">{o.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {urgencies.map(u => {
                const row = data.automationOutcomesByUrgency[u];
                return (
                  <tr key={u} className="border-b border-slate-100">
                    <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded text-xs font-bold ${URGENCY_COLORS[u].bg} ${URGENCY_COLORS[u].text}`}>{u}</span></td>
                    <td className="text-right py-2 px-3 tabular-nums">{formatCount(row.total)}</td>
                    {outcomes.map(o => (
                      <td key={o.key} className="text-right py-2 px-3 tabular-nums text-slate-600">
                        {row[o.key] ? `${formatCount(row[o.key])} (${formatPct(share(row[o.key], row.total))})` : '–'}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {hasReasons && funnel.outcomes.noAppointments > 0 && (
        <Card>
          <SectionTitle
            title="When auto-booking runs out of slots"
            description="Requests that would have auto-booked but found no free appointment, by when they were submitted."
          />
          <div className="h-56 mb-6">
            <Bar
              data={{
                labels: hourRows.map(h => `${String(h.hour).padStart(2, '0')}:00`),
                datasets: [{
                  label: 'No slots free',
                  data: hourRows.map(h => share(h.noAppointments, ELIGIBLE_KEYS.reduce((s, k) => s + h[k], 0))),
                  counts: hourRows.map(h => [h.noAppointments, ELIGIBLE_KEYS.reduce((s, k) => s + h[k], 0)]),
                  backgroundColor: OUTCOME_COLORS.noAppointments,
                  borderRadius: 4,
                }],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: { callbacks: { label: (ctx) => `${ctx.parsed.y.toFixed(0)}% found no slot (${ctx.dataset.counts[ctx.dataIndex][0]} of ${ctx.dataset.counts[ctx.dataIndex][1]} auto-bookable)` } },
                },
                scales: {
                  y: { beginAtZero: true, max: 100, grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%` }, title: { display: true, text: '% of auto-bookable requests' } },
                  x: { grid: { display: false } },
                },
              }}
            />
          </div>
          <h4 className="text-sm font-semibold text-slate-700 mb-2">No-slot requests by day and hour submitted</h4>
          <DayHourHeatmap grid={data.noAppointmentsHeatmap} unit="no-slot requests" hours={Array.from({ length: 15 }, (_, i) => i + 6)} />
          <InfoNote>
            A rising share through the day means bookable slots are used up early. Releasing more slots for auto-booking
            later in the day, or protecting them from manual booking, lets more patients self-book. The Slot Analysis tab shows
            the average number of no-slot requests per weekday.
          </InfoNote>
        </Card>
      )}

      {weeks.length > 2 && (
        <Card>
          <SectionTitle title="Weekly trend" description="Share of medical requests each week. Weeks at the edges of the extract may be partial." />
          <div className="h-64">
            <Line
              data={{
                labels: weeks.map(w => `${new Date(`${w.weekStart}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}${w.partial ? '*' : ''}`),
                datasets: [
                  { label: 'Auto-booked', data: weeks.map(w => share(w.automated, w.medical)), borderColor: OUTCOME_COLORS.automated, backgroundColor: OUTCOME_COLORS.automated, borderWidth: 2, pointRadius: 4, tension: 0 },
                  ...(hasReasons ? [
                    { label: 'No slots free', data: weeks.map(w => share(w.noAppointments, w.medical)), borderColor: OUTCOME_COLORS.noAppointments, backgroundColor: OUTCOME_COLORS.noAppointments, borderWidth: 2, pointRadius: 4, tension: 0 },
                    { label: 'No valid email', data: weeks.map(w => share(w.noValidEmail, w.medical)), borderColor: OUTCOME_COLORS.noValidEmail, backgroundColor: OUTCOME_COLORS.noValidEmail, borderWidth: 2, pointRadius: 4, tension: 0 },
                  ] : []),
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                  legend: { position: 'top', labels: { boxWidth: 12, boxHeight: 12 } },
                  tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%` } },
                },
                scales: {
                  y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%` } },
                  x: { grid: { display: false } },
                },
              }}
            />
          </div>
          <p className="text-xs text-slate-400 mt-2">* Partial week</p>
        </Card>
      )}

      <Card>
        <SectionTitle
          title="Quick wins: pathways to consider for auto-booking"
          description={hasReasons
            ? 'Adult requests sent to the inbox by design, where clinicians almost always end up offering an appointment. Auto-booking these would save clinician review time.'
            : 'Adult requests a clinician reviewed, where an appointment was usually offered anyway.'}
        />
        {opportunities.length === 0 ? (
          <div className="text-center py-8 text-slate-500">
            <CheckCircle size={40} className="mx-auto mb-2 text-green-500" />
            <p>No pathways with at least 5 reviewed requests.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-4 mb-4">
              <StatTile label="Pathways reviewed" value={opportunities.length} />
              <StatTile label="High priority (≥70% offered)" value={opportunities.filter(p => p.priority === 'High').length} accent="red" />
              <StatTile label="Medium priority (40–69%)" value={opportunities.filter(p => p.priority === 'Medium').length} accent="amber" />
            </div>
            <div className="overflow-x-auto max-h-[28rem]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white z-10">
                  <tr className="border-b border-slate-200">
                    <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">Reviewed</th>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">Appointment offered</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Usual urgency</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Usual slot</th>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">Median time to invite</th>
                    <th className="text-center py-2 px-3 font-medium text-slate-600">Priority</th>
                  </tr>
                </thead>
                <tbody>
                  {opportunities.slice(0, 25).map(p => (
                    <tr key={p.pathway} className="border-b border-slate-100">
                      <td className="py-2 px-3 font-medium text-slate-700">{p.label || p.pathway}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.total)}</td>
                      <td className="text-right py-2 px-3 tabular-nums text-purple-700 font-medium">{formatCount(p.withAppointment)} ({formatPct(p.appointmentRate)})</td>
                      <td className="text-center py-2 px-3">{p.topUrgency ? <UrgencyChip urgency={p.topUrgency} /> : '–'}</td>
                      <td className="text-center py-2 px-3">{p.topColour ? <UrgencyChip urgency={p.topColour} /> : '–'}</td>
                      <td className="text-right py-2 px-3 tabular-nums text-slate-600">{formatMinutes(p.medianMinsToInvite)}</td>
                      <td className="text-center py-2 px-3"><PriorityChip priority={p.priority} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <InfoNote tone="warning">
              Only change a pathway after clinical review. &quot;Usual slot&quot; is the slot colour clinicians most often booked, which may differ
              from the triage urgency.
            </InfoNote>
          </>
        )}
      </Card>

      <Card>
        <SectionTitle title="All pathways" description="Medical requests by pathway and how they left triage. Select a row for the urgency breakdown." />
        <div className="overflow-x-auto max-h-[32rem]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white z-10">
              <tr className="border-b border-slate-200">
                <th className="w-8" />
                <th className="text-left py-2 px-3 font-medium text-slate-600">Pathway</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">Requests</th>
                <th className="text-right py-2 px-3 font-medium text-slate-600">Auto-booked</th>
                {hasReasons && (
                  <>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">No slots</th>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">No email</th>
                    <th className="text-right py-2 px-3 font-medium text-slate-600">Inbox by design</th>
                  </>
                )}
                <th className="text-right py-2 px-3 font-medium text-slate-600">% not automated</th>
              </tr>
            </thead>
            <tbody>
              {data.pathwayAutomationList.map(p => {
                const isOpen = expanded.has(p.pathway);
                return (
                  <React.Fragment key={p.pathway}>
                    <tr className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => toggle(p.pathway)}>
                      <td className="py-2 px-3 text-slate-400">{isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</td>
                      <td className="py-2 px-3 font-medium text-slate-700">{p.label || p.pathway}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.total)}</td>
                      <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.automated)}</td>
                      {hasReasons && (
                        <>
                          <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.outcomes?.noAppointments || 0)}</td>
                          <td className="text-right py-2 px-3 tabular-nums">{formatCount(p.outcomes?.noValidEmail || 0)}</td>
                          <td className="text-right py-2 px-3 tabular-nums">{formatCount((p.outcomes?.mappedToInbox || 0) + (p.outcomes?.emergency || 0))}</td>
                        </>
                      )}
                      <td className="text-right py-2 px-3">
                        <span className={`font-medium ${p.notAutomatedPct >= 50 ? 'text-red-600' : p.notAutomatedPct >= 25 ? 'text-amber-600' : 'text-green-600'}`}>
                          {formatPct(p.notAutomatedPct, 1)}
                        </span>
                      </td>
                    </tr>
                    {isOpen && p.byUrgency.length > 0 && (
                      <tr className="bg-slate-50">
                        <td colSpan={hasReasons ? 8 : 5} className="py-2 px-3">
                          <div className="ml-6 border-l-2 border-slate-200 pl-4 grid grid-cols-2 md:grid-cols-5 gap-2">
                            {p.byUrgency.map(u => (
                              <div key={u.urgency} className={`p-2 rounded ${URGENCY_COLORS[u.urgency].bg} border-l-2 ${URGENCY_COLORS[u.urgency].border}`}>
                                <p className={`text-xs font-medium ${URGENCY_COLORS[u.urgency].text}`}>{u.urgency}</p>
                                <p className="text-sm text-slate-700"><span className="font-medium">{u.notAutomated}</span><span className="text-slate-500"> / {u.total} not automated</span></p>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {data.automationByWeekday && (
        <Card>
          <SectionTitle title="Outcome by weekday submitted" />
          <div className="h-64">
            <Bar
              data={{
                labels: DAYS_ORDER,
                datasets: outcomes.map(o => ({
                  label: o.label,
                  data: DAYS_ORDER.map(d => data.automationByWeekday[d][o.key]),
                  backgroundColor: OUTCOME_COLORS[o.key],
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

const UrgencyChip = ({ urgency }) => {
  const c = URGENCY_COLORS[urgency] || URGENCY_COLORS.Other;
  return <span className={`px-2 py-0.5 rounded text-xs font-bold ${c.bg} ${c.text}`}>{urgency}</span>;
};

const PriorityChip = ({ priority }) => {
  const styles = { High: 'text-red-700 bg-red-50', Medium: 'text-amber-700 bg-amber-50', Low: 'text-green-700 bg-green-50' };
  return <span className={`px-2 py-1 rounded-full text-xs font-medium ${styles[priority]}`}>{priority}</span>;
};

// Renders dashboards shared before the analysis carried automation outcomes
function LegacyAutomation({ data }) {
  return (
    <Card>
      <SectionTitle title="Automation by urgency" description="This shared dashboard was created with an earlier version of the tool." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {['GREEN', 'YELLOW', 'AMBER', 'RED'].map(u => {
          const a = data.automationByUrgency?.[u];
          if (!a) return null;
          return <StatTile key={u} label={`${u} auto-booked`} value={formatPct(a.percentage, 1)} sub={`${formatCount(a.automated)} / ${formatCount(a.total)}`} />;
        })}
      </div>
    </Card>
  );
}
