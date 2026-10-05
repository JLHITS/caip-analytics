import React from 'react';
import { Bar } from 'react-chartjs-2';
import Card from '../ui/Card';
import { formatChannel } from '../../utils/rapidHealthParser';
import {
  BarList, InfoNote, NotInExtract, SectionTitle, SplitBar, StatTile,
} from './triageUi';
import {
  CHANNEL_COLORS, NEUTRAL_COLOR, baseChartOptions, formatCount, formatPct, share, stackedChartOptions,
} from './triageTheme';

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export default function AccessTab({ data }) {
  const access = data.access;
  const hasChannel = Boolean(data.capabilities?.channel) && access && Object.keys(access.channelCounts).length > 0;
  const contact = data.contactDetails;
  const adminTypes = data.adminTypes || [];
  const ageBands = data.ageBands || [];
  const preferenceItems = Object.entries(data.patientPreferenceCounts || {}).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const channels = hasChannel ? Object.keys(access.channelCounts).sort((a, b) => access.channelCounts[b] - access.channelCounts[a]) : [];
  const channelColor = (c) => CHANNEL_COLORS[c] || NEUTRAL_COLOR;
  const types = hasChannel ? Object.keys(access.channelByRequestType) : [];
  const activeHours = HOURS.filter(h => (access?.onlineByHour?.[h] || 0) + (access?.staffByHour?.[h] || 0) > 0);
  const hourLabels = activeHours.map(h => `${String(h).padStart(2, '0')}:00`);
  const deviceItems = Object.entries(access?.deviceCounts || {}).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const onlineTotal = access?.channelCounts?.PUBLIC || 0;

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle title="How requests reach the practice" description="Submitted by patients online, or entered by staff for patients who walked in or phoned." />
        {!hasChannel ? (
          <NotInExtract what="The submission channel" />
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <StatTile label="Patient self-service" value={formatPct(access.selfServiceRate)} sub={`${formatCount(onlineTotal)} requests submitted online`} accent="blue" />
              <StatTile label="Staff-entered" value={formatCount(access.staffEntered)} sub="On behalf of walk-in or phone patients" />
              <StatTile label="Online from a phone or tablet" value={formatPct(access.mobileShareOfOnline)} sub="Design patient messages for small screens" />
              <StatTile label="Peak online hour" value={peakHourLabel(access.onlineByHour)} sub="Most online submissions" />
            </div>
            <SplitBar parts={channels.map(c => ({ key: c, label: formatChannel(c), value: access.channelCounts[c], color: channelColor(c) }))} />

            <h4 className="text-sm font-semibold text-slate-700 mt-6 mb-2">Channel by request type</h4>
            <div className="h-56">
              <Bar
                data={{
                  labels: types,
                  datasets: channels.map(c => ({
                    label: formatChannel(c),
                    data: types.map(t => share(access.channelByRequestType[t][c] || 0, Object.values(access.channelByRequestType[t]).reduce((a, b) => a + b, 0))),
                    counts: types.map(t => access.channelByRequestType[t][c] || 0),
                    backgroundColor: channelColor(c),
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
          </>
        )}
      </Card>

      {hasChannel && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <SectionTitle title="Patients online, by hour" description="Requests submitted by patients" />
            <div className="h-56">
              <Bar data={{ labels: hourLabels, datasets: [{ label: 'Online', data: activeHours.map(h => access.onlineByHour[h]), backgroundColor: CHANNEL_COLORS.PUBLIC, borderRadius: 4 }] }} options={baseChartOptions} />
            </div>
          </Card>
          <Card>
            <SectionTitle title="Staff-entered, by hour" description="Front-desk workload entering requests for patients" />
            <div className="h-56">
              <Bar data={{ labels: hourLabels, datasets: [{ label: 'Staff-entered', data: activeHours.map(h => access.staffByHour[h]), backgroundColor: CHANNEL_COLORS.PRACTICE_F2F, borderRadius: 4 }] }} options={baseChartOptions} />
            </div>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <SectionTitle title="Contact details" description="Auto-booking sends the patient a booking link by email." />
          {data.capabilities?.inboxReason && contact ? (
            <>
              <div className="grid grid-cols-3 gap-3 mb-4">
                <StatTile label="Missed auto-booking: no valid email" value={formatCount(contact.noValidEmail)} sub={`${formatPct(contact.pctOfEligible)} of auto-bookable`} accent="amber" />
                <StatTile label="Contact detail updates" value={formatCount(contact.contactUpdates)} sub="Patients who updated details" />
                <StatTile label="Declined to update" value={formatCount(contact.declinedUpdates)} sub="Prompted but did not update" />
              </div>
              <h4 className="text-sm font-semibold text-slate-700 mb-2">Auto-bookable requests with no valid email, by age</h4>
              <BarList
                items={ageBands.filter(b => b.eligible > 0).map(b => ({ label: b.band, value: b.noValidEmailPct }))}
                formatValue={v => `${v.toFixed(0)}%`}
                color="#1baf7a"
              />
              <InfoNote>
                Checking email addresses at registration, flu clinics and reception contacts - especially for older patients -
                converts these into self-booked appointments with no clinician or receptionist time.
              </InfoNote>
            </>
          ) : (
            <NotInExtract what="The reason requests missed auto-booking" />
          )}
        </Card>

        <Card>
          <SectionTitle title="Requests by age band" description="All request types. Online share is of requests with a known channel." />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Age</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Requests</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Share</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Medical</th>
                  {hasChannel && <th className="text-right py-2 px-3 font-medium text-slate-600">Online</th>}
                </tr>
              </thead>
              <tbody>
                {ageBands.map(b => (
                  <tr key={b.band} className="border-b border-slate-100">
                    <td className="py-2 px-3 font-medium text-slate-700">{b.band}</td>
                    <td className="text-right py-2 px-3 tabular-nums">{formatCount(b.total)}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-slate-600">{formatPct(share(b.total, data.totalSubmissions), 1)}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-slate-600">{formatCount(b.medical)}</td>
                    {hasChannel && <td className="text-right py-2 px-3 tabular-nums text-slate-600">{b.online + b.staff > 0 ? formatPct(b.onlinePct) : '–'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <SectionTitle title="Admin requests by type" description="Includes contact-detail prompts recorded against Under 16 requests" />
          <BarList items={adminTypes.map(a => ({ key: a.type, label: a.label, value: a.count }))} total={adminTypes.reduce((s, a) => s + a.count, 0)} emptyText="No admin types in this extract" />
        </Card>
        {hasChannel && (
          <Card>
            <SectionTitle title="Online device" description="Devices used by patients submitting online" />
            <BarList items={deviceItems} total={onlineTotal} color={CHANNEL_COLORS.PUBLIC} />
            {preferenceItems.length > 0 && (
              <>
                <h4 className="text-sm font-semibold text-slate-700 mt-6 mb-2">Patient preference</h4>
                <BarList items={preferenceItems} total={preferenceItems.reduce((s, p) => s + p.value, 0)} />
              </>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}

const peakHourLabel = (byHour) => {
  let peak = 0;
  byHour.forEach((v, h) => { if (v > byHour[peak]) peak = h; });
  return byHour[peak] ? `${String(peak).padStart(2, '0')}:00` : 'N/A';
};
