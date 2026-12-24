import { useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, ShieldCheck } from 'lucide-react';
import { QofFileError, importQofFile } from '../../utils/qof/upload';
import { FocusPreview } from './Focus';
import { Dialog, Explain, NumberField } from './parts';
import { count, day, percent, plural, points } from './format';

function Preview({ result, fileName, listSize, onUse, onCancel }) {
  const registers = result.used.filter((item) => item.kind === 'register');
  const indicators = result.used.filter((item) => item.kind === 'indicator');
  return (
    <div className="qof-preview">
      <p><strong>{fileName}</strong> has {[indicators.length && plural(indicators.length, 'result'), registers.length && plural(registers.length, 'register')].filter(Boolean).join(' and ')} we can use.</p>
      {result.headline && <p>The report’s own total is {points(result.headline.points)} of {points(result.headline.maximumPoints)} points.</p>}
      {result.rounded && <p>Some registers were worked out from a rounded percentage of your {count(listSize)} patients, so they may be a few patients out.</p>}
      <details open={result.used.length <= 6}>
        <summary>See what will be loaded</summary>
        <ul>{result.used.map((item) => (
          <li key={`${item.kind}${item.name}`}><span>{item.name}{item.kind === 'indicator' && !item.name.startsWith(item.label) && ` (from ${item.label})`}</span><b>{item.kind === 'indicator' ? percent(item.value) : count(item.value)}</b></li>
        ))}</ul>
      </details>
      {result.ignored.length > 0 && (
        <details>
          <summary>{plural(result.ignored.length, 'row')} not used</summary>
          <ul>{result.ignored.map((item, position) => <li key={position}><span>{item.label}</span><em>{item.reason}</em></li>)}</ul>
        </details>
      )}
      <div className="qof-actions">
        <button type="button" className="qof-button" onClick={onUse} autoFocus>Use these figures</button>
        <button type="button" className="qof-button" data-quiet onClick={onCancel}>Choose another file</button>
      </div>
    </div>
  );
}

export default function YourFigures({ model, record, focus, update, onUpload, onReset, onClose, onFocus }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState('');
  const [justLoaded, setJustLoaded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const results = Object.keys(record.indicators).length;
  const registers = Object.keys(record.registers).length;
  const hasOwn = results > 0 || registers > 0;

  const read = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setDone('');
    setJustLoaded(false);
    setPreview(null);
    try {
      setPreview({ result: await importQofFile(file, model.listSize), fileName: file.name });
    } catch (failure) {
      setError(failure instanceof QofFileError ? failure.message : 'This file couldn’t be opened. Save it again as CSV or Excel and retry.');
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  return (
    <Dialog title="Your figures" onClose={onClose} wide>
      {preview ? (
        <Preview {...preview} listSize={model.listSize} onCancel={() => setPreview(null)}
          onUse={() => {
            onUpload(preview.result);
            setDone('Your figures are loaded. Every page now uses them.');
            setPreview(null);
            setJustLoaded(true);
          }} />
      ) : (
        <>
          <p>Load a QOF or prevalence report from SystmOne, EMIS or another clinical system.</p>
          <label className="qof-drop" data-dragging={dragging || undefined}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); read(event.dataTransfer.files[0]); }}>
            <input ref={input} type="file" accept=".csv,.txt,.tsv,.xlsx,.xls,.xlsm" className="sr-only" disabled={busy} onChange={(event) => read(event.target.files[0])} />
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileUp aria-hidden="true" />}
            <span><strong>{busy ? 'Reading your file' : 'Choose a file'}</strong> or drop it here. CSV or Excel.</span>
          </label>
          {error && <p className="qof-notice" role="alert">{error}</p>}
          {done && <p className="qof-done" role="status"><CheckCircle2 size={17} aria-hidden="true" /> {done}</p>}
          {justLoaded && focus?.first && <FocusPreview focus={focus} onOpen={onFocus} />}
          <p className="qof-safe"><ShieldCheck size={16} aria-hidden="true" /> The file is read in your browser and isn’t uploaded. Use reports with totals only. Patient lists are refused.</p>
          <Explain title="Which report do I need?">
            <p><strong>SystmOne:</strong> open the QOF screen, right-click the list of indicators and save the table as CSV. The Prevalence screen works in the same way.</p>
            <p><strong>EMIS and others:</strong> export the QOF achievement report to CSV or Excel. It needs a column with indicator codes, such as DM020, and either patient numbers or a percentage.</p>
            <p>Reports that still use last year’s codes are matched to this year’s where there’s a true replacement.</p>
          </Explain>
          <div className="qof-dialog-section">
            <NumberField label={`List size (${model.index.listMonth.label}: ${count(model.practice.listSize)})`} value={record.listSize} placeholder={count(model.practice.listSize)} min={1} max={200000} width="120px"
              onCommit={(value) => update((previous) => ({ ...previous, listSize: value }))} />
            <p>QOF uses your list on 1 January. It changes the price of points that aren’t tied to a register.</p>
          </div>
          {(hasOwn || record.listSize || record.snapshots.length > 0) && (
            <div className="qof-dialog-section">
              <h3>Saved in this browser</h3>
              <p>{hasOwn ? `${[results && plural(results, 'result'), registers && plural(registers, 'register')].filter(Boolean).join(' and ')} of your own${record.upload ? `, last loaded ${day(record.upload.at)}` : ''}.` : 'Your settings for this practice.'} Nobody else can see them.</p>
              {confirming ? (
                <div className="qof-actions" role="group" aria-label="Confirm">
                  <span>Remove everything you’ve added for this practice?</span>
                  <button type="button" className="qof-button" data-danger onClick={() => { onReset(); setConfirming(false); setDone('Your figures have been removed.'); }}>Remove</button>
                  <button type="button" className="qof-button" data-quiet onClick={() => setConfirming(false)}>Keep them</button>
                </div>
              ) : (
                <div className="qof-actions">
                  {hasOwn && <button type="button" className="qof-button" data-quiet onClick={() => { update((previous) => ({ ...previous, registers: {}, indicators: {}, upload: null })); setDone('Published results are back. Your team plan and progress are kept.'); }}>Go back to published results</button>}
                  <button type="button" className="qof-button" data-quiet onClick={() => setConfirming(true)}>Start again</button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
