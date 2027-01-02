import { useCallback, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { OC_SUPPLIERS, isOcPlaceholderSupplier, resolveOcSupplier } from '../../../constants/ocSuppliers.js';
import { callPrivateApi } from '../../../utils/account.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, ConfirmButton, LoadState, Notice, Panel } from '../portal/ui';
import { DATASETS, datasetName, monthName } from './datasets.js';

const PATH = '/api/admin/data-notes';
const NEWEST = 4;
const NOTED = DATASETS.filter(({ id }) => id !== 'population');
const systemName = (id, known) => (known.find((system) => system.id === id) || OC_SUPPLIERS.find((system) => system.id === id))?.product || id;

/** A set of tick boxes. `options` are `{ id, name }`. */
function Choices({ legend, hint, options, value, onChange }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  return (
    <fieldset className="nd-options">
      <legend>{legend}</legend>
      {hint && <small>{hint}</small>}
      <div>
        {options.map(({ id, name }) => (
          <label key={id} className="ap-check"><input type="checkbox" checked={value.includes(id)} onChange={() => toggle(id)} /><span>{name}</span></label>
        ))}
      </div>
    </fieldset>
  );
}

function NoteForm({ note: original, months, systems, task, save, close }) {
  const [note, setNote] = useState(original);
  const [allMonths, setAllMonths] = useState(false);
  const set = (change) => setNote((before) => ({ ...before, ...change }));
  // Nearly every note is about the newest few months.
  const shown = months.filter((month, index) => allMonths || index < 6 || note.months.includes(month));
  return (
    <form className="nd-note-form" onSubmit={(event) => { event.preventDefault(); save(note); }}>
      <Choices legend="Months" options={shown.map((id) => ({ id, name: monthName(id) }))} value={note.months} onChange={(chosen) => set({ months: chosen })} />
      {shown.length < months.length && <Button kind="quiet" onClick={() => setAllMonths(true)}>Show earlier months</Button>}
      <Choices legend="Datasets" options={NOTED} value={note.datasets} onChange={(datasets) => set({ datasets })} />
      <label className="ap-field">Title<input required maxLength={120} value={note.title} onChange={(event) => set({ title: event.target.value })} placeholder="Incomplete data for November 2026" /></label>
      <label className="ap-field">
        What NHS England says
        <small>One or two plain sentences, shown beside the figures.</small>
        <textarea required rows={3} maxLength={1000} value={note.summary} onChange={(event) => set({ summary: event.target.value })} />
      </label>
      <label className="ap-field">
        More detail, if it helps
        <small>Shown when someone asks to read more.</small>
        <textarea rows={4} maxLength={3000} value={note.detail} onChange={(event) => set({ detail: event.target.value })} />
      </label>
      {note.datasets.includes('online-consultations') && (
        <>
          <Choices legend="Systems with incomplete data" hint="Practices using these are told their own figures may be low." options={systems.map(({ id, product }) => ({ id, name: product }))} value={note.affectedSystems} onChange={(affectedSystems) => set({ affectedSystems })} />
          <Choices legend="Systems supplying data for the first time" options={systems.map(({ id, product }) => ({ id, name: product }))} value={note.newSystems} onChange={(newSystems) => set({ newSystems })} />
        </>
      )}
      <div className="ap-actions">
        <Button kind="primary" type="submit" busy={task.busy === 'save'} disabled={Boolean(task.busy)}>Save note</Button>
        <Button onClick={close} disabled={Boolean(task.busy)}>Cancel</Button>
      </div>
    </form>
  );
}

/** NHS England's remarks about a month, which the dashboards show beside its figures. */
export default function DataNotes() {
  const { data, error, loading, reload } = useLoad(useCallback(() => callPrivateApi(PATH), []));
  const [editing, setEditing] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const task = useTask();
  const save = (note) => task.run('save', async () => {
    await callPrivateApi(PATH, { note });
    setEditing(null);
    await reload();
    return 'Saved. The dashboards show it now.';
  });
  const remove = (note) => task.run(`delete-${note.id}`, async () => {
    await callPrivateApi(PATH, { id: note.id }, { method: 'DELETE' });
    await reload();
    return 'The note was deleted.';
  });

  const systems = data ? [...new Map([
    ...data.suppliers.filter((name) => !isOcPlaceholderSupplier(name)).map(resolveOcSupplier),
    ...[...(editing?.affectedSystems || []), ...(editing?.newSystems || [])].map((id) => OC_SUPPLIERS.find((system) => system.id === id) || { id, product: id }),
  ].map((system) => [system.id, system])).values()].sort((a, b) => a.product.localeCompare(b.product)) : [];
  const blank = { months: data?.months.slice(0, 1), datasets: [], title: '', summary: '', detail: '', affectedSystems: [], newSystems: [] };

  return (
    <Panel
      title="Notes about the figures" intro="NHS England’s page for each month says if a supplier’s data was late or incomplete. Add it here and the dashboards show it beside the figures it affects."
      actions={data && !editing && <Button icon={Plus} onClick={() => setEditing(blank)}>Add a note</Button>}
    >
      <div className="nd-stack">
        {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
        {!data && <LoadState loading={loading} error={error} retry={reload} />}
        {editing && <NoteForm key={editing.id || 'new'} note={editing} months={data.months} systems={systems} task={task} save={save} close={() => setEditing(null)} />}
        {data && !editing && data.notes.length === 0 && <p>There are no notes yet.</p>}
        {data && !editing && (
          <ul className="nd-notes">
            {[...data.notes].reverse().slice(0, showAll ? undefined : NEWEST).map((note) => (
              <li key={note.id}>
                <div>
                  <strong>{note.title}</strong>
                  <small>{[note.datasets.map(datasetName).join(', '), note.months.length > 2 ? `${monthName(note.months[0])} to ${monthName(note.months.at(-1))}` : note.months.map(monthName).join(', ')].join(' · ')}</small>
                  <p>{note.summary}</p>
                  {note.affectedSystems.length > 0 && <small>Incomplete for {note.affectedSystems.map((id) => systemName(id, systems)).join(', ')}</small>}
                </div>
                <div className="ap-actions">
                  <Button kind="quiet" icon={Pencil} disabled={Boolean(task.busy)} onClick={() => { task.clear(); setEditing(note); }} aria-label={`Edit ${note.title}`}>Edit</Button>
                  <ConfirmButton kind="quiet" icon={Trash2} question="Delete this note?" disabled={Boolean(task.busy)} busy={task.busy === `delete-${note.id}`} onConfirm={() => remove(note)} aria-label={`Delete ${note.title}`}>Delete</ConfirmButton>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && !editing && !showAll && data.notes.length > NEWEST && (
          <Button kind="quiet" onClick={() => setShowAll(true)}>Show all {data.notes.length} notes</Button>
        )}
      </div>
    </Panel>
  );
}
