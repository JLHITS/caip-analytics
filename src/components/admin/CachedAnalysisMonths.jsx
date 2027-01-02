import { Archive, Trash2 } from 'lucide-react';
import { previousMonthLabel } from '../../utils/caipAnalysisHistory.js';
import { formatDay, formatNumber } from './portal/format';
import { ConfirmButton, Notice, Panel, Status, Table } from './portal/ui';
import { useChange } from './useCaipAdmin.js';

const analyses = (count) => `${formatNumber(count)} ${count === 1 ? 'analysis' : 'analyses'}`;

function generatedRange({ firstGeneratedAt, lastGeneratedAt }) {
  const [first, last] = [formatDay(firstGeneratedAt), formatDay(lastGeneratedAt)];
  return first === last ? first : `${first} to ${last}`;
}

/** What the newest month's analyses are compared with, and what to do if that is missing. */
function Comparison({ latestMonth, months }) {
  const month = previousMonthLabel(latestMonth);
  const { count = 0, archived = 0 } = months.find((group) => group.month === month) ?? {};
  if (count > 0 && archived === 0) {
    return (
      <Notice tone="warning" title={`None of ${month} is archived yet.`}>
        {latestMonth} analyses are compared with {month}. Archive the {formatNumber(count)} saved from {month} to show those
        practices what has changed as soon as they generate their {latestMonth} analysis.
      </Notice>
    );
  }
  return <p>{latestMonth} analyses are compared with {month}, which has {formatNumber(archived)} archived.</p>;
}

/** The analyses month by month. One month can be archived or deleted without touching the others. */
export default function CachedAnalysisMonths({ latestMonth, months, reload }) {
  const { busy, message, change } = useChange(reload);

  const archive = (month) => change(`archive ${month}`, { action: 'archive-month', month }, ({ archived }) => (
    `Archived ${analyses(archived)} from ${month}. Those practices get a fresh one next time, with what has changed since ${month}.`
  ));
  const remove = (month) => change(`delete ${month}`, { action: 'delete-month', month }, ({ deleted }) => (
    `Deleted ${analyses(deleted)} ${month ? `from ${month}` : 'with no month recorded'}.`
  ));

  const actions = ({ month, count }) => count > 0 && (
    <div className="ap-actions justify-end">
      {month && (
        <ConfirmButton
          icon={Archive} busy={busy === `archive ${month}`} disabled={Boolean(busy)}
          question={`Archive ${formatNumber(count)}?`} onConfirm={() => archive(month)}
        >
          Archive
        </ConfirmButton>
      )}
      <ConfirmButton
        icon={Trash2} busy={busy === `delete ${month}`} disabled={Boolean(busy)}
        question={`Delete ${formatNumber(count)} for good?`} onConfirm={() => remove(month)}
      >
        Delete
      </ConfirmButton>
    </div>
  );

  return (
    <Panel
      title="By month"
      intro="Archive keeps a month’s analyses for “What changed since last month”. Delete removes them for good. Either way, those practices get a fresh analysis next time."
    >
      <div className="grid gap-4">
        {latestMonth && <Comparison latestMonth={latestMonth} months={months} />}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <Table
          label="Analyses by month" rows={months} rowKey={({ month }) => month ?? 'none'} empty="No analyses are saved."
          columns={[
            {
              key: 'month',
              label: 'Data month',
              render: ({ month, scheduled }) => (
                <>
                  {month ?? 'No month recorded'}
                  {month && month === latestMonth && <div><Status tone="success">Live data</Status></div>}
                  {scheduled > 0 && <small>{formatNumber(scheduled)} from monthly runs</small>}
                </>
              ),
            },
            { key: 'count', label: 'Saved', numeric: true, render: ({ count }) => formatNumber(count) },
            { key: 'generated', label: 'Generated', render: generatedRange },
            { key: 'archived', label: 'Archived', numeric: true, render: ({ archived }) => formatNumber(archived) },
            { key: 'actions', label: <span className="sr-only">Actions</span>, render: actions },
          ]}
        />
      </div>
    </Panel>
  );
}
