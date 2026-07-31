import React from 'react';
import { Phone, PhoneMissed, PhoneCall, Monitor, UserCheck, Users, Activity } from 'lucide-react';
import MetricCard from './ui/MetricCard';
import { formatMetricValue } from '../utils/demandCapacityMetrics';

/**
 * Inline PCN-aggregated panels for the delegated national tabs (Telephony,
 * Online Consultations, Workforce). These render summed/recomputed figures for
 * the whole network plus a member-practice breakdown, since the standalone
 * child components are single-practice (ODS-keyed) only.
 */

const pctFromFraction = (v) => (v == null ? null : v * 100);

function MemberTable({ title, columns, rows, emptyLabel }) {
  if (!rows || rows.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
        {emptyLabel || 'No member-practice data available.'}
      </div>
    );
  }
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100">
        <h4 className="text-sm font-bold text-slate-800">{title}</h4>
        <p className="text-xs text-slate-500">{rows.length} member practices</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              {columns.map((c) => (
                <th key={c.key} className={`px-3 py-2 font-semibold text-slate-600 ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.odsCode} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-2 ${c.align === 'right' ? 'text-right tabular-nums' : 'text-left'} ${c.key === 'gpName' ? 'text-slate-800' : 'text-slate-600'}`}>
                    {c.render ? c.render(row) : row[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Member-practice breakdown for the appointments / overview view: shows each
 * practice in the PCN with its core access metrics.
 */
export function PcnMemberBreakdown({ rows }) {
  return (
    <MemberTable
      title="Member practices — appointments & access"
      rows={rows}
      columns={[
        { key: 'gpName', header: 'Practice' },
        { key: 'listSize', header: 'List size', align: 'right', render: (r) => (r.listSize || 0).toLocaleString() },
        { key: 'gpApptPerDayPct', header: 'GP Appts/Day %', align: 'right', render: (r) => formatMetricValue(r.gpApptPerDayPct, 'percent2') },
        { key: 'gpApptOrOCPerDayPct', header: 'GP+OC/Day %', align: 'right', render: (r) => formatMetricValue(r.gpApptOrOCPerDayPct, 'percent2') },
        { key: 'dnaPct', header: 'DNA %', align: 'right', render: (r) => formatMetricValue(r.dnaPct, 'percent1') },
        { key: 'sameDayPct', header: 'Same day %', align: 'right', render: (r) => formatMetricValue(r.sameDayPct, 'percent1') },
        { key: 'urgentSameDayPct', header: 'Urgent same day %', align: 'right', render: (r) => formatMetricValue(r.urgentSameDayPct, 'percent1') },
        { key: 'nonUrgentWithin14DaysPct', header: 'Non-urgent ≤14d %', align: 'right', render: (r) => formatMetricValue(r.nonUrgentWithin14DaysPct, 'percent1') },
      ]}
    />
  );
}

export function PcnTelephonyPanel({ record, memberRows, pcnListSize }) {
  if (!record || record.inboundCalls === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">
        <Phone className="mx-auto mb-3 text-slate-300" size={32} />
        <p className="font-medium">No telephony data for this PCN</p>
        <p className="text-sm mt-1">None of the member practices have cloud-based telephony data for this month.</p>
      </div>
    );
  }
  const callsPer1000 = pcnListSize > 0 ? (record.inboundCalls / pcnListSize) * 1000 : null;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard title="Inbound Calls" value={record.inboundCalls.toLocaleString()} subtext={`${record.practicesWithData} practices with data`} icon={PhoneCall} className="border-blue-200 bg-blue-50" color="text-blue-700" />
        <MetricCard title="Answered" value={formatMetricValue(pctFromFraction(record.answeredPct), 'percent1')} subtext={`${record.answered.toLocaleString()} calls`} icon={Phone} className="border-green-200 bg-green-50" color="text-green-700" />
        <MetricCard title="Missed" value={formatMetricValue(pctFromFraction(record.missedPct), 'percent1')} subtext={`${record.missed.toLocaleString()} calls`} icon={PhoneMissed} className={pctFromFraction(record.missedPct) > 10 ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'} color={pctFromFraction(record.missedPct) > 10 ? 'text-red-700' : 'text-amber-700'} />
        <MetricCard title="Calls / 1000" value={callsPer1000 == null ? 'N/A' : formatMetricValue(callsPer1000, 'decimal1')} subtext="Per registered patients" icon={Activity} className="border-indigo-200 bg-indigo-50" color="text-indigo-700" />
      </div>
      <MemberTable
        title="Member practices — telephony"
        rows={memberRows.filter((r) => r.telephony)}
        emptyLabel="No member practices have telephony data this month."
        columns={[
          { key: 'gpName', header: 'Practice' },
          { key: 'inbound', header: 'Inbound', align: 'right', render: (r) => (r.telephony?.inboundCalls || 0).toLocaleString() },
          { key: 'answered', header: 'Answered %', align: 'right', render: (r) => formatMetricValue(pctFromFraction(r.telephony?.answeredPct), 'percent1') },
          { key: 'missed', header: 'Missed %', align: 'right', render: (r) => formatMetricValue(pctFromFraction(r.telephony?.missedPct), 'percent1') },
        ]}
      />
    </div>
  );
}

export function PcnOnlineConsultationsPanel({ record, memberRows }) {
  if (!record || record.submissions === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">
        <Monitor className="mx-auto mb-3 text-slate-300" size={32} />
        <p className="font-medium">No online-consultation data for this PCN</p>
        <p className="text-sm mt-1">None of the member practices submitted online-consultation data for this month.</p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard title="Total Submissions" value={record.submissions.toLocaleString()} subtext={`${record.practicesWithData} practices with data`} icon={Monitor} className="border-blue-200 bg-blue-50" color="text-blue-700" />
        <MetricCard title="Rate / 1000" value={formatMetricValue(record.ratePer1000, 'decimal1')} subtext="Per registered patients" icon={Activity} className="border-indigo-200 bg-indigo-50" color="text-indigo-700" />
        <MetricCard title="Clinical %" value={formatMetricValue(pctFromFraction(record.clinicalPct), 'percent1')} subtext={`${record.clinicalSubmissions.toLocaleString()} clinical`} icon={UserCheck} className="border-green-200 bg-green-50" color="text-green-700" />
        <MetricCard title="Admin %" value={formatMetricValue(pctFromFraction(record.adminPct), 'percent1')} subtext={`${record.adminSubmissions.toLocaleString()} admin`} icon={Users} className="border-purple-200 bg-purple-50" color="text-purple-700" />
      </div>
      <MemberTable
        title="Member practices — online consultations"
        rows={memberRows.filter((r) => r.oc)}
        emptyLabel="No member practices have online-consultation data this month."
        columns={[
          { key: 'gpName', header: 'Practice' },
          { key: 'submissions', header: 'Submissions', align: 'right', render: (r) => (r.oc?.submissions || 0).toLocaleString() },
          { key: 'rate', header: 'Rate / 1000', align: 'right', render: (r) => formatMetricValue(r.oc?.ratePer1000, 'decimal1') },
          { key: 'clinical', header: 'Clinical %', align: 'right', render: (r) => formatMetricValue(pctFromFraction(r.oc?.clinicalPct), 'percent1') },
        ]}
      />
    </div>
  );
}

export function PcnWorkforcePanel({ record, memberRows, pcnListSize }) {
  if (!record || !record.workforce?.totals) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">
        <UserCheck className="mx-auto mb-3 text-slate-300" size={32} />
        <p className="font-medium">No workforce data for this PCN</p>
        <p className="text-sm mt-1">None of the member practices have workforce data for this month.</p>
      </div>
    );
  }
  const totals = record.workforce.totals;
  const listSize = pcnListSize || record.listSize || 0;
  const patientsPerGpWte = totals.totalWteGP > 0 && listSize > 0 ? listSize / totals.totalWteGP : null;
  const patientsPerClinicalWte = totals.totalWteClinical > 0 && listSize > 0 ? listSize / totals.totalWteClinical : null;
  const roleRows = Object.entries(record.workforce.roleTotals || {})
    .map(([role, v]) => ({ role, wte: v.wte || 0, headcount: v.headcount || 0 }))
    .filter((r) => r.wte > 0)
    .sort((a, b) => b.wte - a.wte);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard title="Total WTE" value={formatMetricValue(totals.totalWte, 'decimal1')} subtext={`${record.practicesWithData} practices`} icon={Users} className="border-blue-200 bg-blue-50" color="text-blue-700" />
        <MetricCard title="GP WTE" value={formatMetricValue(totals.totalWteGP, 'decimal1')} subtext="Fully-qualified GPs" icon={UserCheck} className="border-green-200 bg-green-50" color="text-green-700" />
        <MetricCard title="Patients / GP WTE" value={patientsPerGpWte == null ? 'N/A' : Math.round(patientsPerGpWte).toLocaleString()} subtext="Lower is better" icon={Activity} className="border-amber-200 bg-amber-50" color="text-amber-700" />
        <MetricCard title="Patients / Clinical WTE" value={patientsPerClinicalWte == null ? 'N/A' : Math.round(patientsPerClinicalWte).toLocaleString()} subtext="All clinical staff" icon={Activity} className="border-indigo-200 bg-indigo-50" color="text-indigo-700" />
      </div>

      {roleRows.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h4 className="text-sm font-bold text-slate-800">Workforce by role group (aggregated WTE)</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">Role group</th>
                  <th className="px-3 py-2 text-right font-semibold text-slate-600">WTE</th>
                  <th className="px-3 py-2 text-right font-semibold text-slate-600">Headcount</th>
                </tr>
              </thead>
              <tbody>
                {roleRows.map((r) => (
                  <tr key={r.role} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-3 py-2 text-slate-800">{r.role}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{formatMetricValue(r.wte, 'decimal1')}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.headcount ? Math.round(r.headcount).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <MemberTable
        title="Member practices — workforce"
        rows={memberRows.filter((r) => r.gpWte > 0)}
        emptyLabel="No member practices have workforce data this month."
        columns={[
          { key: 'gpName', header: 'Practice' },
          { key: 'listSize', header: 'List size', align: 'right', render: (r) => (r.listSize || 0).toLocaleString() },
          { key: 'gpWte', header: 'GP WTE', align: 'right', render: (r) => formatMetricValue(r.gpWte, 'decimal1') },
          { key: 'ppg', header: 'Patients / GP WTE', align: 'right', render: (r) => (r.patientsPerGpWte == null ? 'N/A' : Math.round(r.patientsPerGpWte).toLocaleString()) },
        ]}
      />
    </div>
  );
}

export default { PcnMemberBreakdown, PcnTelephonyPanel, PcnOnlineConsultationsPanel, PcnWorkforcePanel };
