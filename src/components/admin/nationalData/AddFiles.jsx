import { useRef, useState } from 'react';
import { FileUp, Link2 } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import { uploadDataFile } from '../../../utils/dataFiles.js';
import { formatBytes } from '../portal/format.js';
import { Button, Panel, Status } from '../portal/ui';
import { DATASETS, datasetName, monthName } from './datasets.js';

/** One file on its way in: what happened to it, and any decision it is waiting for. */
function AddedFile({ item, add, busy }) {
  const { name, size, state, result, problem, canReplace, needsDataset } = item;
  return (
    <li>
      <div>
        <strong>{name}</strong>
        <small>{result ? `${datasetName(result.dataset)}, ${monthName(result.month)}` : formatBytes(size)}</small>
      </div>
      <div>
        {state === 'sending' && <Status tone="info">Sending</Status>}
        {state === 'importing' && <Status tone="info">Checking and importing</Status>}
        {state === 'added' && <Status tone="success">Added</Status>}
        {state === 'failed' && <><Status tone={canReplace ? 'warning' : 'error'}>{canReplace ? 'Waiting for you' : 'Not added'}</Status><small>{problem}</small></>}
        {state === 'failed' && canReplace && (
          <Button disabled={busy} onClick={() => add(item, { ...item.choices, replace: true })}>Replace it with this file</Button>
        )}
        {state === 'failed' && needsDataset && (
          <select aria-label={`Dataset for ${name}`} value="" disabled={busy} onChange={(event) => add(item, { dataset: event.target.value })}>
            <option value="">Choose which dataset it is…</option>
            {DATASETS.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}
          </select>
        )}
      </div>
    </li>
  );
}

// Telephony takes its list sizes from the patient list file, so that goes first.
const listSizesFirst = (files) => [...files].sort((a, b) => /reg-pat-prac/i.test(b.name) - /reg-pat-prac/i.test(a.name));

/** For when NHS England's website will not let CAIP fetch a file, or a file is corrected. */
export default function AddFiles({ task, finish, reload }) {
  const [items, setItems] = useState([]);
  const [links, setLinks] = useState('');
  const [isOver, setIsOver] = useState(false);
  const chooser = useRef(null);
  const busy = Boolean(task.busy);
  const update = (id, change) => setItems((before) => before.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function importItem(item, choices = {}) {
    update(item.id, { state: 'importing', problem: '', choices });
    try {
      const result = await item.add(choices);
      update(item.id, { state: 'added', result });
      return result;
    } catch (error) {
      const { canReplace = false, needsDataset = false } = error.data || {};
      update(item.id, { state: 'failed', problem: error.message, canReplace, needsDataset });
      return null;
    }
  }

  const addOne = (item, choices) => task.run('add', async () => {
    const result = await importItem(item, choices);
    if (result) await finish(result.runId);
  });

  const addFiles = (files) => task.run('add', async () => {
    const added = listSizesFirst(files).map((file) => ({ id: crypto.randomUUID(), name: file.name, size: file.size, state: 'sending', file }));
    setItems(added);
    const runs = new Set();
    for (const item of added) {
      try {
        item.add = await uploadDataFile(item.file);
        update(item.id, { add: item.add });
        const result = await importItem(item);
        if (result) runs.add(result.runId);
      } catch (error) {
        update(item.id, { state: 'failed', problem: error.message });
      }
      await reload();
    }
    for (const runId of runs) await finish(runId);
  });

  const addLinks = () => task.run('links', async () => {
    const { message } = await callPrivateApi('/api/admin/national-data', { action: 'links', urls: links.split(/\s+/) });
    setLinks('');
    await reload();
    return message;
  });

  return (
    <Panel title="Add files yourself" intro="Drop in NHS England’s files with the names they came with. CAIP works out which dataset and month each one is, checks it and imports it. A corrected file for an earlier month goes here too.">
      <div
        className="nd-drop" data-over={isOver || undefined}
        onDragOver={(event) => { event.preventDefault(); setIsOver(true); }} onDragLeave={() => setIsOver(false)}
        onDrop={(event) => { event.preventDefault(); setIsOver(false); if (!busy) addFiles([...event.dataTransfer.files]); }}
      >
        <FileUp size={26} aria-hidden="true" />
        <p>Drop the files here, all together if you like</p>
        <Button busy={task.busy === 'add'} disabled={busy} onClick={() => chooser.current.click()}>Choose files</Button>
        <input
          ref={chooser} type="file" multiple hidden accept=".xlsx,.csv,.zip" aria-label="Data files"
          onChange={(event) => { const files = [...event.target.files]; event.target.value = ''; if (files.length > 0) addFiles(files); }}
        />
      </div>
      {items.length > 0 && <ul className="nd-files">{items.map((item) => <AddedFile key={item.id} item={item} add={addOne} busy={busy} />)}</ul>}
      <form className="ap-form-row nd-links" onSubmit={(event) => { event.preventDefault(); addLinks(); }}>
        <label className="ap-field">
          Or paste links to the files
          <small>Right-click each file on NHS England’s page and copy its link. One on each line.</small>
          <textarea rows={2} value={links} onChange={(event) => setLinks(event.target.value)} placeholder="https://files.digital.nhs.uk/…" />
        </label>
        <Button type="submit" icon={Link2} busy={task.busy === 'links'} disabled={busy || !links.trim()}>Add links</Button>
      </form>
    </Panel>
  );
}
