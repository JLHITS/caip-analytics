import { useCallback, useMemo, useState } from 'react';
import { Activity, Building2, Calendar, RefreshCw, Sparkles, Stethoscope } from 'lucide-react';
import { callPrivateApi } from '../../utils/account';
import { ANALYTICS_PRESETS, describeRange, resolveAnalyticsRange } from '../../utils/adminDashboardAnalytics';
import { useSettled } from './dashboard/figures';
import LocalTools from './dashboard/LocalTools';
import NationalUsage from './dashboard/NationalUsage';
import { StatCard } from './dashboard/parts';
import PracticeAccessAnalytics from './PracticeAccessAnalytics.jsx';
import { useLoad } from './portal/hooks';
import { Button, LoadState, Notice, Page } from './portal/ui';
import './admin-dashboard.css';

const VIEWS = [
  { key: 'national', label: 'National usage', description: 'Look-ups & CAIP analyses' },
  { key: 'local', label: 'Local tools', description: 'Opens, analyses & downloads' },
  { key: 'inspector', label: 'Practice Website Inspector', description: 'Inspections & engagement' },
];

const loadOverview = () => callPrivateApi('/api/admin/usage?show=overview');

/** What needs an administrator anywhere in CAIP, with a way to the page that deals with it. */
function Alerts({ alerts, go }) {
  return alerts.map(({ key, level, message }) => {
    const section = key.startsWith('data-release:') ? { path: 'data', label: 'Open national data' } : { path: 'database', label: 'Open database health' };
    return (
      <Notice key={key} tone={level === 'critical' ? 'error' : 'warning'} title={message}>
        <Button onClick={() => go(section.path)}>{section.label}</Button>
      </Notice>
    );
  });
}

function Lifetime({ lifetime, networks }) {
  return (
    <section className="admin-lifetime" aria-labelledby="admin-lifetime-title">
      <div className="admin-section-caption">
        <h3 id="admin-lifetime-title">Lifetime national usage</h3>
        <span>Running totals · unaffected by the filters below</span>
      </div>
      <div className="admin-stat-grid admin-stat-grid--four">
        <StatCard icon={Activity} label="Data look-ups" value={lifetime.checks} tone="blue" />
        <StatCard icon={Sparkles} label="AI analyses" value={lifetime.analyses} tone="purple" />
        <StatCard icon={Stethoscope} label="Practices tracked" value={lifetime.practices} />
        <StatCard icon={Building2} label="ICBs reached" value={networks.filter((network) => network.icb).length} />
      </div>
    </section>
  );
}

function ReportingPeriod({ period, range, onChange }) {
  return (
    <section className="admin-period" aria-labelledby="admin-period-title">
      <div className="admin-section-caption">
        <h3 id="admin-period-title">
          <Calendar size={16} aria-hidden="true" />
          Reporting period
        </h3>
        <span>Applies to all three views · UK calendar dates</span>
      </div>
      <div className="admin-period-buttons" role="group" aria-label="Reporting period">
        {ANALYTICS_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            aria-pressed={period.timeframe === preset.key}
            onClick={() => onChange({ timeframe: preset.key })}
          >
            {preset.label}
          </button>
        ))}
      </div>
      {period.timeframe === 'custom' && (
        <div className="admin-custom-dates">
          <label>
            Start date
            <input
              type="date"
              value={period.customStart}
              onChange={(event) => onChange({ customStart: event.target.value })}
              aria-invalid={!range.valid}
            />
          </label>
          <label>
            End date
            <input
              type="date"
              value={period.customEnd}
              onChange={(event) => onChange({ customEnd: event.target.value })}
            />
          </label>
          <span>Leave the end date blank to include today.</span>
        </div>
      )}
      {range.valid ? (
        <p className="admin-range-summary">
          {describeRange(range)}
          {['6m', '12m'].includes(period.timeframe) && ' · calendar months, including the current month to date'}
        </p>
      ) : (
        <p role="alert" className="admin-range-error">{range.error}</p>
      )}
    </section>
  );
}

export default function AdminDashboard({ go }) {
  const { data: overview, loading, error, reload } = useLoad(loadOverview);
  const [view, setView] = useState('national');
  const [period, setPeriod] = useState({ timeframe: 'all', customStart: '', customEnd: '' });
  const [choices, setChoices] = useState({ icb: '', pcn: '', practice: '', dimension: 'icb', groupBy: 'auto' });
  const choose = useCallback((change) => setChoices((before) => ({ ...before, ...change })), []);
  const customStart = useSettled(period.customStart);
  const customEnd = useSettled(period.customEnd);
  const range = useMemo(
    () => resolveAnalyticsRange({
      timeframe: period.timeframe,
      customStart,
      customEnd,
      earliestDay: Object.values(overview?.firstDays || {}).filter(Boolean).sort()[0],
      now: overview?.loadedAt,
    }),
    [period.timeframe, customStart, customEnd, overview],
  );

  return (
    <Page
      title="Usage dashboard"
      intro="National activity, local tools and inspection engagement."
      actions={(
        <>
          {overview && (
            <span className="admin-updated">
              Updated{' '}
              {new Date(overview.loadedAt).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })}
              {' '}UK time
            </span>
          )}
          <Button icon={RefreshCw} busy={loading} onClick={reload}>{loading ? 'Refreshing…' : 'Refresh dashboard'}</Button>
        </>
      )}
    >
      {error && overview && (
        <Notice tone="error" title="The figures could not be refreshed.">
          <p>{error} Showing the last successful snapshot.</p>
        </Notice>
      )}
      {!overview && <LoadState loading={loading} error={error} retry={reload} />}
      {overview && <Alerts alerts={overview.alerts} go={go} />}
      {overview && (
        <div className="admin-analytics">
          <Lifetime {...overview} />
          <ReportingPeriod period={period} range={range} onChange={(change) => setPeriod((before) => ({ ...before, ...change }))} />
          <div className="admin-view-switch" role="group" aria-label="Analytics views">
            {VIEWS.map((item) => (
              <button key={item.key} type="button" aria-pressed={view === item.key} onClick={() => setView(item.key)}>
                <span>{item.label}</span>
                <small>{item.description}</small>
              </button>
            ))}
          </div>
          {!range.valid && <p className="admin-empty">Choose a valid reporting period to see activity.</p>}
          {range.valid && view === 'national' && (
            <NationalUsage range={range} overview={overview} choices={choices} onChoose={choose} />
          )}
          {range.valid && view === 'local' && <LocalTools range={range} />}
          {range.valid && view === 'inspector' && (
            <PracticeAccessAnalytics dateRange={range} refreshKey={new Date(overview.loadedAt).getTime()} />
          )}
        </div>
      )}
    </Page>
  );
}
