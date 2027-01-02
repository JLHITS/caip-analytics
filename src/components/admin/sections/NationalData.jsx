import { useCallback } from 'react';
import { callPrivateApi } from '../../../utils/account.js';
import AddFiles from '../nationalData/AddFiles';
import { MonthsHeld, Releases } from '../nationalData/DataHeld';
import DataNotes from '../nationalData/DataNotes';
import ImportRun from '../nationalData/ImportRun';
import NextMonth from '../nationalData/NextMonth';
import { monthName } from '../nationalData/datasets.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { LoadState, Notice, Page } from '../portal/ui';
import '../nationalData/national-data.css';

const PATH = '/api/admin/national-data';

/** NHS England's monthly data: what is due, what is being brought in and what is on the dashboards. */
export default function NationalData() {
  const { data: state, error, loading, reload } = useLoad(useCallback(() => callPrivateApi(PATH), []));
  const task = useTask();

  // Work through a run a file at a time. If this page is closed, the scheduled
  // check carries on from the same place.
  const finish = async (runId) => {
    let step;
    do {
      ({ step } = await callPrivateApi(PATH, { action: 'advance', runId }));
      await reload();
    } while (step.did && step.did !== 'published');
  };
  const fetchAll = () => task.run('fetch', async () => {
    const { runId } = await callPrivateApi(PATH, { action: 'fetch' });
    await reload();
    await finish(runId);
  });
  const act = (action, details, done, name = action) => task.run(name, async () => {
    await callPrivateApi(PATH, { action, ...details });
    if (action === 'retry') await finish(details.runId);
    await reload();
    return done;
  });

  const open = state?.runs.filter(({ status }) => status === 'fetching' || status === 'ready') || [];
  return (
    <Page title="National data" intro="NHS England’s monthly figures: what is due next, and what the dashboards are showing now.">
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {!state && <LoadState loading={loading} error={error} retry={reload} />}
      {state && !state.latestMonth && <Notice tone="warning">There is no national data yet. Run <code>npm run national -- setup</code> to load it.</Notice>}
      {state?.latestMonth && (
        <>
          {open.map((run) => <ImportRun key={run.id} run={run} state={state} task={task} act={act} />)}
          <NextMonth key={monthName(state.nextMonth)} state={state} run={open.find(({ month }) => month === state.nextMonth)} task={task} fetchAll={fetchAll} reload={reload} />
          <AddFiles task={task} finish={finish} reload={reload} />
          <DataNotes />
          <Releases releases={state.releases} task={task} act={act} />
          <MonthsHeld months={state.months} />
        </>
      )}
    </Page>
  );
}
