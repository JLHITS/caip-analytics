import { useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, ShieldCheck } from 'lucide-react';
import summarySheetsButton from '../../assets/systmone-print-summary-sheets.webp';
import { QofFileError, importQofFiles } from '../../utils/qof/upload';
import { keepsYearEnd } from '../../utils/qof/storage';
import { FocusPreview } from './Focus';
import { Dialog, Explain, NumberField } from './parts';
import { count, day, percent, plural, points } from './format';

/** SystmOne's two sheets give different totals, so say which one is used and why. */
function SheetNote({ result, kept }) {
  const { sheet, headline, today } = result;
  if (kept) return <p>You’ve already added today’s 31 March sheet, so its results stay in use. This adds the total for today.</p>;
  if (sheet === 'yearEnd') {
    return (
      <p>If nothing more is recorded, SystmOne puts you on <strong>{headline ? `${points(headline.points)} of ${points(headline.maximumPoints)} points` : 'these results'}</strong> on 31 March. {today
        ? `Today it’s ${points(today.points)}, but some of those checks will be out of date by then. `
        : ''}QOF is scored on 31 March, so that’s what we’ll plan from.</p>
    );
  }
  if (sheet === 'today') {
    return (
      <p className="qof-notice">This sheet scores you as if the year ended today{headline && `: ${points(headline.points)} of ${points(headline.maximumPoints)} points`}. Some of those checks will be out of date by 31 March, so your gaps will look smaller than they are. For the right list, add <b>GMSContractResultsEofy</b> as well.</p>
    );
  }
  return headline && <p>The report’s own total is {points(headline.points)} of {points(headline.maximumPoints)} points.</p>;
}

function SystmOneSteps() {
  return (
    <section className="qof-steps">
      <h3>SystmOne</h3>
      <ol>
        <li>Open <b>Reporting</b>, then <b>QOF Indicators</b>.</li>
        <li>Press <b>Print QOF Summary Sheets</b>, at the top left.</li>
        <li>You’ll get two files. Save them both, then add them here together.</li>
      </ol>
      <div className="qof-shot">
        <div>
          <img src={summarySheetsButton} width="640" height="246" alt="SystmOne’s QOF screen, with the Print QOF Summary Sheets button highlighted at the top left, under the toolbar." />
          <span aria-hidden="true" />
        </div>
      </div>
      <p><b>GMSContractResults</b> is where you stand today. <b>GMSContractResultsEofy</b> is where you’d be on 31 March if nothing more was recorded. If you only add one, add Eofy.</p>
    </section>
  );
}

function Preview({ result, names, kept, listSize, onUse, onCancel }) {
  const registers = result.used.filter((item) => item.kind === 'register');
  const indicators = result.used.filter((item) => item.kind === 'indicator');
  return (
    <div className="qof-preview">
      <p><strong>{names.length === 1 ? names[0] : `Your ${names.length} files`}</strong> {names.length === 1 ? 'has' : 'have'} {[indicators.length && plural(indicators.length, 'result'), registers.length && plural(registers.length, 'register')].filter(Boolean).join(' and ')} we can use.</p>
      <SheetNote result={result} kept={kept} />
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

  const read = async (list) => {
    const files = [...list];
    if (files.length === 0) return;
    setBusy(true);
    setError('');
    setDone('');
    setJustLoaded(false);
    setPreview(null);
    try {
      const result = await importQofFiles(files, model.listSize);
      setPreview({ result, names: files.map((file) => file.name), kept: keepsYearEnd(record, result, new Date().toISOString()) });
    } catch (failure) {
      setError(failure instanceof QofFileError ? failure.message : 'This file couldn’t be opened. Save it again as RTF, CSV or Excel and retry.');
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
            onDrop={(event) => { event.preventDefault(); setDragging(false); read(event.dataTransfer.files); }}>
            <input ref={input} type="file" multiple accept=".rtf,.doc,.csv,.txt,.tsv,.xlsx,.xls,.xlsm" className="sr-only" disabled={busy} onChange={(event) => read(event.target.files)} />
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileUp aria-hidden="true" />}
            <span><strong>{busy ? 'Reading your files' : 'Choose your files'}</strong> or drop them here. RTF, CSV or Excel.</span>
          </label>
          {error && <p className="qof-notice" role="alert">{error}</p>}
          {done && <p className="qof-done" role="status"><CheckCircle2 size={17} aria-hidden="true" /> {done}</p>}
          {justLoaded && focus?.first && <FocusPreview focus={focus} onOpen={onFocus} />}
          <p className="qof-safe"><ShieldCheck size={16} aria-hidden="true" /> Files are read in your browser and aren’t uploaded. Use reports with totals only. Patient lists are refused.</p>
          <Explain title="Which report do I need?" open={!hasOwn}>
            <SystmOneSteps />
            <section className="qof-steps">
              <h3>EMIS and others</h3>
              <p>Export the QOF achievement report to CSV or Excel. It needs a column with indicator codes, such as DM020, and either patient numbers or a percentage.</p>
              <p>Reports that still use last year’s codes are matched to this year’s where there’s a true replacement.</p>
            </section>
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
