import { useMemo } from 'react';
import { Activity, Download, Sparkles } from 'lucide-react';
import { LOCAL_TOOL_IDS } from '../../../constants/localTools';
import { formatAnalyticsDay } from '../../../utils/adminDashboardAnalytics';
import { formatNumber } from '../portal/format';
import { LoadState } from '../portal/ui';
import { useFigures } from './figures';
import { StatCard, TableFrame } from './parts';

const TOOLS = [
  { key: LOCAL_TOOL_IDS.TRIAGE, label: 'Triage Analysis' },
  { key: LOCAL_TOOL_IDS.FOLLOW_UP, label: 'Follow Up Rate Analysis' },
  { key: LOCAL_TOOL_IDS.GSF, label: 'GSF Report' },
  { key: LOCAL_TOOL_IDS.DEMAND_CAPACITY, label: 'Local Demand & Capacity' },
  { key: LOCAL_TOOL_IDS.PRACTICE_ACCESS, label: 'Practice Website Inspector' },
  { key: LOCAL_TOOL_IDS.QOF, label: 'QOF Compass' },
];
const COLUMNS = ['opened', 'analysis_completed', 'rpt_downloaded', 'report_exported'];

const total = (actions) => actions.reduce((sum, { count }) => sum + count, 0);

/** What was done in the local tools in the reporting period. */
export default function LocalTools({ range }) {
  const { figures, loading, error, reload } = useFigures(useMemo(() => ({ show: 'tools', range }), [range]));
  const actions = figures?.actions || [];
  const count = (action, surface) => total(
    actions.filter((item) => item.action === action && (!surface || item.surface === surface)),
  );
  const rows = TOOLS.map((tool) => {
    const done = actions.filter((item) => item.tool === tool.key);
    const counts = COLUMNS.map((action) => total(done.filter((item) => item.action === action)));
    return {
      ...tool,
      counts,
      other: total(done.filter((item) => !COLUMNS.includes(item.action))),
      lastDay: done.map((item) => item.lastDay).sort().at(-1),
    };
  });

  return (
    <section className="admin-panel" aria-labelledby="local-usage-title">
      <div className="admin-panel-heading">
        <div>
          <h3 id="local-usage-title">Local tool usage</h3>
          <p>
            Recorded actions in the selected reporting period. These tools do not collect practice
            or network identifiers.
          </p>
        </div>
      </div>
      <LoadState loading={loading && !figures} error={error} retry={reload} />
      {figures && (
        <div className="admin-figures" aria-busy={loading}>
          <div className="admin-stat-grid admin-stat-grid--four">
            <StatCard icon={Activity} label="Tool opens" value={count('opened')} sub="Navigation entries" tone="blue" />
            <StatCard icon={Sparkles} label="Analyses run" value={count('analysis_completed')} sub="Uploads or sample data" tone="purple" />
            <StatCard
              icon={Download}
              label="RPT downloads"
              value={count('rpt_downloaded')}
              sub={`${formatNumber(count('rpt_downloaded', 'main'))} main · ${formatNumber(count('rpt_downloaded', 'guide'))} guide`}
            />
            <StatCard icon={Download} label="Report exports" value={count('report_exported')} sub="PDF or workbook" />
          </div>
          {!actions.length && (
            <p className="admin-note">No local tool events recorded in this period.</p>
          )}
          <TableFrame label="Local tool activity">
            <table>
              <thead>
                <tr>
                  <th>Local tool</th>
                  <th className="numeric">Opens</th>
                  <th className="numeric">Analyses</th>
                  <th className="numeric">RPT downloads</th>
                  <th className="numeric">Exports</th>
                  <th className="numeric">Other actions</th>
                  <th>Last active</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    {row.counts.map((value, index) => (
                      <td key={COLUMNS[index]} className="numeric">{formatNumber(value)}</td>
                    ))}
                    <td className="numeric">{formatNumber(row.other)}</td>
                    <td>{formatAnalyticsDay(row.lastDay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        </div>
      )}
    </section>
  );
}
