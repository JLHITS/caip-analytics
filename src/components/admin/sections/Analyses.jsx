import { useState } from 'react';
import { CalendarClock, RefreshCw, Trash2 } from 'lucide-react';
import AiModelCard from '../AiModelCard';
import CachedAnalysisMonths from '../CachedAnalysisMonths';
import { formatNumber, formatTime } from '../portal/format';
import { useLoad } from '../portal/hooks';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Stat, Stats, Table } from '../portal/ui';
import { loadAnalyses, useChange } from '../useCaipAdmin';

function Summary({ latestMonth, latestMonthProblem, months, analyses }) {
  const archived = months.reduce((total, month) => total + month.archived, 0);
  return (
    <Panel>
      <Stats>
        <Stat label="Saved analyses" value={formatNumber(analyses.length)} detail="One for each practice or PCN" />
        {latestMonth
          ? <Stat label={`From ${latestMonth}`} value={formatNumber(analyses.filter(({ month }) => month === latestMonth).length)} detail="The newest data on the site" />
          : <Stat label="From the newest data" value="–" detail={`The site’s data could not be read: ${latestMonthProblem}`} />}
        <Stat label="Archived" value={formatNumber(archived)} detail="From earlier months" />
      </Stats>
    </Panel>
  );
}

function SavedAnalyses({ analyses, reload }) {
  const [search, setSearch] = useState('');
  const { busy, message, change } = useChange(reload);
  const words = search.trim().toLowerCase();
  const shown = analyses.filter(({ practiceName, odsCode }) => `${practiceName} ${odsCode}`.toLowerCase().includes(words));

  const remove = ({ odsCode, practiceName }) => change(odsCode, { action: 'delete-analysis', odsCode }, ({ deleted }) => (
    deleted ? `Deleted the analysis of ${practiceName} (${odsCode}).` : `${practiceName} (${odsCode}) no longer had an analysis.`
  ));

  return (
    <Panel title="Saved analyses" intro="Delete one to let that practice or PCN generate a fresh analysis.">
      <div className="grid gap-4">
        <label className="ap-field">
          Find a practice or PCN
          <input type="search" placeholder="Name or code" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <Table
          label="Saved analyses" rows={shown} rowKey={({ odsCode }) => odsCode}
          empty={words ? `No analyses found for “${search.trim()}”.` : 'No analyses are saved yet.'}
          columns={[
            { key: 'practiceName', label: 'Practice or PCN', render: ({ practiceName, odsCode }) => <>{practiceName}<small>{odsCode}</small></> },
            { key: 'month', label: 'Data month', render: ({ month }) => month ?? 'Not recorded' },
            { key: 'generatedAt', label: 'Generated', render: ({ generatedAt, source }) => <>{formatTime(generatedAt)}{source === 'scheduled' && <small>Monthly run</small>}</> },
            { key: 'promptVersion', label: 'Prompt version' },
            {
              key: 'delete',
              label: <span className="sr-only">Delete</span>,
              render: (analysis) => (
                <div className="ap-actions justify-end">
                  <ConfirmButton icon={Trash2} question="Delete for good?" busy={busy === analysis.odsCode} disabled={Boolean(busy)} onConfirm={() => remove(analysis)}>
                    Delete
                  </ConfirmButton>
                </div>
              ),
            },
          ]}
        />
      </div>
    </Panel>
  );
}

function DeleteEverything({ count, reload, go }) {
  const { busy, message, change } = useChange(reload);
  const remove = () => change('everything', { action: 'delete-everything' }, ({ deleted }) => `Deleted all ${formatNumber(deleted)} saved analyses.`);
  return (
    <Panel
      title="Delete every saved analysis"
      intro="Every practice then gets a fresh analysis next time. Nothing is archived, so there will be no last month to compare with. Archived analyses, lifetime totals and the dashboard’s history are kept."
      actions={<Button icon={CalendarClock} onClick={() => go('monthly-runs')}>Open Monthly runs</Button>}
    >
      <div className="grid justify-items-start gap-4">
        <p>For new data, use Monthly runs instead. It archives earlier months, then writes and emails every scheduled analysis.</p>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <ConfirmButton icon={Trash2} question={`Delete all ${formatNumber(count)} for good?`} busy={Boolean(busy)} disabled={count === 0} onConfirm={remove}>
          Delete all
        </ConfirmButton>
      </div>
    </Panel>
  );
}

export default function Analyses({ go }) {
  const { data, error, loading, reload } = useLoad(loadAnalyses);
  return (
    <Page
      title="Analyses"
      intro="The CAIP Analysis that each practice and PCN can open now, and those kept from earlier months."
      actions={<Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>}
    >
      <LoadState loading={loading && !data} error={error} retry={reload} />
      {data && (
        <>
          <Summary {...data} />
          <AiModelCard ai={data.ai} />
          <CachedAnalysisMonths latestMonth={data.latestMonth} months={data.months} reload={reload} />
          <SavedAnalyses analyses={data.analyses} reload={reload} />
          <DeleteEverything count={data.analyses.length} reload={reload} go={go} />
        </>
      )}
    </Page>
  );
}
