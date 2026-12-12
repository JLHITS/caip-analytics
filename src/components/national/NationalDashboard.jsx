import React, { useId, useMemo } from 'react';
import {
  ArrowDownRight, ArrowUpRight, CalendarDays, Clock3, HeartPulse, Info,
  Monitor, Phone, PhoneIncoming, PhoneMissed, Stethoscope, UserRoundCheck, Users,
} from 'lucide-react';
import ActivityChart from './ActivityChart';
import MixChart from './MixChart';
import NationalPosition from './NationalPosition';
import NationalBenchmarks from './NationalBenchmarks';
import { calculatePercentile } from '../../utils/caipAnalysisPrompt';
import { METRIC_SOURCES } from '../../constants/caipMetricSources';
import { getAffectedSuppliers } from '../../constants/nhsDataNotes';
import { BookingWaits, CallPeriods, RoleBreakdown, UrgencyMeasures, WorkforceSummary } from './Breakdowns';
import { colours, dashboardPoint, lineSegments, measures, median, monthlyChange, number, sortedValues } from './dashboardMetrics';
import './dashboard.css';

const appointments = { key: 'totalAppointments', label: 'Appointments', icon: CalendarDays, section: 'appointments' };
const calls = { key: 'inboundCalls', label: 'Inbound calls', icon: Phone, section: 'telephony' };
const online = { key: 'ocSubmissions', label: 'Online requests', icon: Monitor, section: 'online-consultations' };
const sameDay = { key: 'sameDayPct', label: 'Same-day bookings', icon: Clock3, section: 'appointments', unit: '%', digits: 1 };
const pages = {
  overview: {
    title: 'Demand and capacity over time',
    metrics: [appointments, calls, online, sameDay],
  },
  appointments: {
    title: 'Appointments by staff group',
    metrics: [
      appointments,
      { key: 'gpAppointments', label: 'GP appointments', icon: Stethoscope },
      { key: 'otherAppointments', label: 'Other staff', icon: Users },
      { key: 'dnaPct', label: 'Did not attend', icon: Clock3, unit: '%', digits: 2 },
    ],
  },
  telephony: {
    title: 'Call activity',
    metrics: [
      calls,
      { key: 'answeredCalls', label: 'Answered', icon: PhoneIncoming },
      { key: 'missedCalls', label: 'Missed calls', icon: PhoneMissed },
      { key: 'missedCallPct', label: 'Missed call rate', icon: PhoneMissed, unit: '%', digits: 1 },
    ],
  },
  'online-consultations': {
    title: 'Online consultation activity',
    metrics: [
      online,
      { key: 'ocClinicalSubmissions', label: 'Medical requests', icon: HeartPulse },
      { key: 'ocAdminSubmissions', label: 'Admin requests', icon: UserRoundCheck },
      { key: 'ocMedicalPct', label: 'Medical share', icon: Stethoscope, unit: '%', digits: 1 },
    ],
  },
  workforce: {
    metrics: [
      { key: 'totalWte', label: 'Total workforce', icon: Users, digits: 2, note: 'Whole-time equivalents' },
      { key: 'gpWte', label: 'GP workforce', icon: Stethoscope, digits: 2, note: 'Whole-time equivalents' },
      { key: 'clinicalWte', label: 'Clinical workforce', icon: HeartPulse, digits: 2, note: 'WTE including GPs' },
      { key: 'adminWte', label: 'Non-clinical staff', icon: UserRoundCheck, digits: 2, note: 'Whole-time equivalents' },
    ],
  },
};

function Sparkline({ values, colour }) {
  const id = useId();
  const valid = values.filter(Number.isFinite);
  if (valid.length < 2) return null;
  const min = Math.min(...valid);
  const range = Math.max(...valid) - min;
  const segments = lineSegments(values, i => 3 + 94 * i / (values.length - 1), v => range ? 35 - 31 * (v - min) / range : 20);
  return (
    <svg viewBox="0 0 100 42" className="dc-spark" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colour} stopOpacity=".22" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      {segments.map(segment => {
        const d = 'M' + segment.map(p => p.x + ',' + p.y).join(' L');
        const end = segment.at(-1);
        return (
          <g key={end.index}>
            <path d={d + ' V42 H' + segment[0].x + ' Z'} fill={`url(#${id})`} />
            <path d={d} stroke={colour} strokeWidth="2" fill="none" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={end.x} cy={end.y} r="2.8" fill={colour} />
          </g>
        );
      })}
    </svg>
  );
}

function Headline({ metric, point, history, colour, loading, onClick }) {
  const { key, label, icon: Icon, unit, digits, note } = metric;
  const value = point[key];
  const prior = history.at(-2);
  const change = monthlyChange(value, prior?.[key], unit === '%');
  const Wrapper = onClick ? 'button' : 'div';
  const Direction = change < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <Wrapper className="dc-tile" type={onClick ? 'button' : undefined} onClick={onClick} style={{ '--metric': colour }}>
      <span className="dc-tile-label"><span><Icon size={16} aria-hidden="true" /></span>{label}</span>
      <span className="dc-tile-figure">
        <strong>{number(value, digits, unit)}</strong>
        {!note && !loading && <Sparkline values={history.map(p => p[key])} colour={colour} />}
      </span>
      <span className="dc-tile-foot">
        {!Number.isFinite(value) ? 'Unavailable' : note || (loading ? 'Loading trend…' : change != null ? (
          <>
            <b title={unit === '%' ? 'Percentage point change' : 'Percentage change'}>
              {change !== 0 && <Direction size={14} aria-hidden="true" />}
              {change > 0 ? '+' : ''}{number(change, 1, unit === '%' ? ' pts' : '%')}
            </b>
            vs {prior.month.slice(0, 3)} {prior.month.slice(-4)}
          </>
        ) : prior ? 'No comparable change' : point.month)}
      </span>
    </Wrapper>
  );
}

export default function NationalDashboard({
  section, month, metrics, timeline, loading, national, averages, england,
  workforce, workforceRecord, workforceFallback, onSection, onOpenMetric,
}) {
  const { title, metrics: cards } = pages[section];
  const overview = section === 'overview';
  const partialStaff = metrics.isPcnAggregate && workforceRecord?.practicesWithData < metrics.memberCount;
  const point = useMemo(() => dashboardPoint({ ...metrics, month }, partialStaff ? null : workforce),
    [metrics, month, workforce, partialStaff]);
  const history = useMemo(() => timeline.map(p => dashboardPoint(p)), [timeline]);
  const rows = useMemo(() => measures
    .filter(([key]) => overview || METRIC_SOURCES[key].tab === section)
    .map(([key, label, digits, unit]) => {
      const sorted = sortedValues(national[key]);
      return {
        key, label, digits, unit, sorted, midpoint: median(sorted),
        position: Number.isFinite(point[key]) ? calculatePercentile(point[key], sorted) : null,
      };
    }), [overview, section, point, national]);
  const missing = [
    !point.hasTelephonyData && (overview || section === 'telephony') && 'telephony',
    !point.hasOCData && (overview || section === 'online-consultations') && 'online consultations',
    !workforceFallback && (!workforce || partialStaff) && (overview || section === 'workforce') && 'workforce',
  ].filter(Boolean);
  const affected = getAffectedSuppliers({ month, dataset: 'online-consultations', suppliers: point.oc?.suppliers || [] });
  return (
    <div className="dc-dashboard">
      {missing.length > 0 && (
        <p className="dc-missing" role="note">
          <Info size={16} aria-hidden="true" />Full {month} figures are unavailable for {missing.join(', ')}. The dashboard leaves those values blank.
        </p>
      )}
      {affected.length > 0 && (overview || section === 'online-consultations') && (
        <p className="dc-missing" role="note"><Info size={16} aria-hidden="true" />
          NHS England flagged partial submissions from {affected.join(', ')}. Online requests for {month} may be understated.
        </p>
      )}
      <section className="dc-tiles" aria-label={month + ' headline figures'}>
        {cards.map((item, index) => (
          <Headline key={item.key} metric={item} point={point} history={history} colour={colours[index]}
            loading={loading} onClick={overview ? () => onSection(item.section) : undefined} />
        ))}
      </section>
      <div className="dc-pair dc-primary">
        {section === 'workforce'
          ? <RoleBreakdown record={partialStaff ? null : workforceRecord} month={month} />
          : <ActivityChart title={title} lines={cards.slice(0, 3).map((item, i) => ({ ...item, colour: colours[i] }))} history={history} loading={loading} />}
        {overview
          ? <NationalPosition point={point} rows={rows} />
          : <MixChart section={section} point={point} />}
      </div>
      {(overview || section === 'appointments') && (
        <div className={overview ? 'dc-pair dc-breakdowns' : 'dc-pair'}>
          {overview && <MixChart section={section} point={point} />}
          <BookingWaits point={point} />
          {overview ? <WorkforceSummary point={point} onOpen={() => onSection('workforce')} /> : <UrgencyMeasures point={point} england={england} />}
        </div>
      )}
      {section === 'telephony' && <CallPeriods point={point} />}
      <NationalBenchmarks section={section} point={point} rows={rows} averages={averages} onOpenMetric={onOpenMetric} />
    </div>
  );
}
