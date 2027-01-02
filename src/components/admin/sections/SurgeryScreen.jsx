import { isoMonthToLabel } from '../../../data/appointmentTrendSchema.js';
import { searchOrganisations } from '../../../data/organisations';
import { callPrivateApi } from '../../../utils/account';
import PracticeLookup from '../../ui/PracticeLookup';
import { useLoad, useTask } from '../portal/hooks';
import { ConfirmButton, LoadState, Notice, Page, Panel, Status, Table } from '../portal/ui';

const ENDPOINT = '/api/admin/surgeryscreen';
const loadChosen = async () => (await callPrivateApi(ENDPOINT)).chosen;

/** PCNs and practices together, as the search box wants them. */
async function search(query) {
  const [pcns, practices] = await Promise.all([searchOrganisations('pcn', query, 10), searchOrganisations('practice', query, 40)]);
  return [
    ...pcns.map(({ code, name }) => ({ odsCode: code, practiceName: name, area: 'Every practice in this PCN' })),
    ...practices.map(({ code, name, place }) => ({ odsCode: code, practiceName: name, postcode: place })),
  ];
}

function Shown({ isPcn, practices, latestMonth }) {
  if (!practices) return <Status tone="warning">No figures found</Status>;
  return <>{isPcn ? `${practices} ${practices === 1 ? 'practice' : 'practices'}` : 'Yes'}<small>Up to {isoMonthToLabel(latestMonth)}</small></>;
}

/** The practices that SurgeryScreen's waiting-room displays can show figures for. */
export default function SurgeryScreen() {
  const { data: chosen, loading, error, reload } = useLoad(loadChosen);
  const task = useTask();
  const change = (details, done) => task.run('change', async () => {
    await callPrivateApi(ENDPOINT, details);
    await reload();
    return done;
  });

  return (
    <Page title="SurgeryScreen" intro="SurgeryScreen’s waiting-room displays can show a few published figures for each practice listed here.">
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      <LoadState loading={loading && !chosen} error={error} retry={reload} />
      {chosen && (
        <>
          <Panel title="Add a practice or PCN">
            <PracticeLookup
              searchFn={search} what="practices or PCNs" inputLabel="Add a practice or PCN" placeholder="Search by name, ODS code or postcode"
              showLabel={false} searchDescription={null} helperText={null}
              onSelect={({ odsCode, practiceName }) => change({ add: odsCode }, `${practiceName} has been added.`)}
            />
          </Panel>
          <Panel title="Shown on displays" intro="Displays pick up a change within an hour, and a new month of data as soon as it is published.">
            <Table
              label="Shown on displays" rows={chosen} rowKey={({ code }) => code} empty="No practices yet."
              columns={[
                { key: 'name', label: 'Practice or PCN', render: ({ name, code }) => name || code },
                { key: 'code', label: 'ODS code' },
                { key: 'practices', label: 'Figures', render: Shown },
                {
                  key: 'remove',
                  label: 'Change',
                  render: ({ code, name }) => (
                    <ConfirmButton kind="quiet" disabled={Boolean(task.busy)} aria-label={`Remove ${name || code}`} question="Remove it?" onConfirm={() => change({ remove: code }, `${name || code} has been removed.`)}>
                      Remove
                    </ConfirmButton>
                  ),
                },
              ]}
            />
          </Panel>
        </>
      )}
    </Page>
  );
}
