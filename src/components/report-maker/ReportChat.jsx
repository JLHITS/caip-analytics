import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, ArrowUpRight, BookOpenCheck, CheckCircle2, CircleHelp, Download, FileArchive, FileSearch,
  Library, ListChecks, ListFilter, LoaderCircle, Network, RefreshCcw, ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import ClinicalReview from './ClinicalReview';
import IndividualTerms from './IndividualTerms';
import OpenCodelists, { AttachedList } from './OpenCodelists';
import ReportInformation from './ReportInformation';
import { adminFetch } from '../../utils/account.js';
import { inputWarning, registrationStatuses } from '../../utils/reportRequest';

const examples = [
  [BookOpenCheck, 'Eligibility review', 'One invite for shingles in the last 7 days and only patients eligible for shingles.'],
  [Users, 'QOF register', 'Build the QOF diabetes register for GMS patients at the run date.'],
  [ListFilter, 'Combined criteria', 'Find current smokers aged 65 or over on the QOF COPD register.'],
  [FileSearch, 'Case finder', 'Create a case finder for clinical review. Include patients aged 18 or over with a latest HbA1c of at least 48 mmol/mol in the last 12 months. Exclude the QOF diabetes register.'],
];

function download(report, type) {
  const bytes = Uint8Array.from(atob(report[type]), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: type === 'zip' ? 'application/zip' : 'application/octet-stream' }));
  const a = document.createElement('a');
  a.download = report.filename + '.' + type;
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReportResult({ report }) {
  const [diagram, setDiagram] = useState(false);
  const { manifest, rpt, structure } = report;
  const offline = manifest.report_file?.mode === 'offline';
  const incomplete = !!report.completion?.length;
  return (
    <section className="rm-card rm-result" aria-label="Report review">
      {incomplete && <div className="rm-check rm-incomplete" role="alert">
        <strong>INCOMPLETE · Do not use for patient lists</strong>
        {report.completion.map(line => <p key={line}>{line}</p>)}
      </div>}
      <div className="rm-kicker">{!incomplete && <CheckCircle2 size={17} />} {incomplete && rpt ? 'Placeholder draft · Safety hold applied' : !rpt ? 'Manual setup required' : offline ? 'Offline draft · Expect import refusal' : 'Configured file · Definitions checked'}</div>
      <h2>{manifest.final_reports[0]}</h2>
      <p>{report.summary}</p>
      <p>{report.purpose}</p>
      <div className="rm-counts">
        <span>{manifest.reports} {manifest.reports === 1 ? 'report' : 'reports'}</span>
        <span>{manifest.joins} {manifest.joins === 1 ? 'join' : 'joins'}</span>
        <span>{manifest.criteria} criteria</span>
      </div>
      <details>
        <summary>Review criteria and assumptions</summary>
        <pre>{report.criteria}</pre>
      </details>
      <div className="rm-downloads">
        {rpt && <button className="rm-action" onClick={() => download(report, 'rpt')}><Download size={17} /> Download {incomplete ? 'incomplete ' : ''}{offline ? 'offline ' : ''}.rpt</button>}
        <button className={rpt ? 'rm-secondary' : 'rm-action'} onClick={() => download(report, 'zip')}>
          <FileArchive size={17} /> Download {rpt ? 'full' : 'manual'} pack
        </button>
      </div>
      <p className="rm-note">The ZIP includes the plan, criteria, build steps, checks{rpt ? ' and report file' : ''}.</p>
      {structure ? <div className="rm-information">
        <button className="rm-secondary" onClick={() => setDiagram(true)}><Network size={17} /> Generate Report Information</button>
        <p className="rm-note">See every report, criterion and join as a diagram, laid out like Report Information in SystmOne.</p>
      </div> : <p className="rm-note">A diagram isn’t available for this report. Read its criteria above.</p>}
      {diagram && <ReportInformation title={manifest.final_reports[0]} structure={structure} incomplete={incomplete} onClose={() => setDiagram(false)} />}
      {!rpt && <p className="rm-note">For a hub or PCN, select the same organisation group on every definition, including exclusions.</p>}
    </section>
  );
}

function QuickStart({ choose }) {
  return (
    <aside className="rm-card rm-start">
      <h2>Start with an example</h2>
      <p>Choose a draft to edit before sending.</p>
      {examples.map(example => {
        const [Icon, title, prompt] = example;
        return (
          <button key={title} className="rm-example" onClick={() => choose(prompt)}>
            <Icon size={18} /><span><strong>{title}</strong>{prompt}</span><ArrowUpRight size={16} />
          </button>
        );
      })}
    </aside>
  );
}

export default function ReportChat({ onExpired }) {
  const [review, setReview] = useState(null);
  const [selection, setSelection] = useState(null);
  const [browsing, setBrowsing] = useState(false);
  const [unit, setUnit] = useState('practice');
  const [statuses, setStatuses] = useState(['active']);
  const activeOnly = statuses.length === 1 && statuses[0] === 'active';
  const [history, setHistory] = useState([]);
  const [draft, setDraft] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(null);
  const messages = useRef(null);
  const input = useRef(null);
  const last = history.at(-1);
  const full = history.length >= 8;

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    messages.current.scrollTop = messages.current.scrollHeight;
  }, [history, busy, error, review]);

  function reset() {
    active.current?.abort();
    active.current = null;
    setBrowsing(false);
    setSelection(null);
    setReview(null);
    setStatuses(['active']);
    setHistory([]);
    setReport(null);
    setError('');
    setBusy(false);
    setDraft('');
  }


  function changeStatus(status) {
    setStatuses(current => current.includes(status)
      ? current.filter(s => s !== status) : [...current, status]);
    setError('');
    if (report) {
      // A previous download belongs to the previous patient population.
      setReport(null);
      if (!draft.trim()) setDraft('Apply the selected registration statuses to the same report.');
    }
  }

  function attach(value) {
    const prompt = value.request.role === 'include'
      ? 'Find GMS patients with any code from the attached list at any time.'
      : 'Find GMS patients with no code from the attached list at any time.';
    setSelection({ ...value, prompt });
    setBrowsing(false);
    setError('');
    if (!draft.trim()) setDraft(prompt);
    input.current.focus({ preventScroll: true });
  }

  async function submit(event, confirmation, clinical) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !statuses.length || full || browsing || active.current || (review && !confirmation && !clinical)) return;
    const warning = inputWarning(text);
    if (warning) { setError(warning); return; }
    const turn = { text, answerTo: last?.ask || null, about: last?.about || undefined };
    const turns = [...history.map(entry => entry.turn), turn];
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const response = await adminFetch('/api/systmone-report', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turns, unit, statuses: activeOnly ? undefined : statuses,
          attachment: selection?.request, confirm: confirmation, clinical }),
      });
      if (controller.signal.aborted) return;
      if ([401, 403].includes(response.status)) { onExpired(); return; }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) { setError(data.error || 'That search could not be completed. Try again.'); return; }
      if (data.clinical) { setReview({clinical:data.clinical}); return; }
      if (data.review) { setReview(data.review); return; }
      if (!data.ask && !data.report) throw new Error();
      setReview(null);
      setHistory([...history, { turn, ask: data.ask, about: data.about, reply: data.question || data.report.summary }]);
      setReport(data.report || null);
      setDraft('');
    } catch {
      if (controller.signal.aborted) return;
      setError('The report service could not be reached. Your draft is still here. Please try again.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      }
    }
  }

  return (
    <div className="rm-layout">
      <div className="rm-card rm-chat">
        <div className="rm-top">
          <h2><Sparkles size={19} /> Report chat</h2>
          <button type="button" className="rm-reset" onClick={reset} disabled={activeOnly && !draft && !history.length && !busy && !error && !selection && !browsing}>
            <RefreshCcw size={14} /> New report
          </button>
        </div>
        <div className="rm-context">
          <label htmlFor="report-unit">Run at</label>
          <select id="report-unit" value={unit} disabled={busy || !!review}
            onChange={e => {
              if (history.length && last?.ask !== 'scope') reset();
              setUnit(e.target.value);
            }}>
            <option value="practice">GP practice</option>
            <option value="hub">Hub or PCN</option>
          </select>
          <span>{unit === 'practice' ? 'GMS registrations' : 'Manual steps only'}</span>
        </div>
        <fieldset className="rm-statuses" disabled={busy || !!review}>
          <legend>Registration status</legend>
          <div>
            {registrationStatuses.map(status => (
              <label key={status}>
                <input type="checkbox" checked={statuses.includes(status)} onChange={() => changeStatus(status)} />
                {status[0].toUpperCase() + status.slice(1)}
              </label>
            ))}
          </div>
          {!statuses.length ? <p role="alert">Choose at least one registration status.</p>
            : !activeOnly && <p>For retrospective review only. Exclude deducted and deceased patients from recall and contact lists.</p>}
        </fieldset>
        {selection ? <AttachedList selection={selection} remove={!history.length && !busy && !review ? () => {
          if (draft === selection.prompt) setDraft('');
          setSelection(null);
          setError('');
        } : null} />
          : browsing === 'terms' ? <IndividualTerms cancel={() => setBrowsing(false)} attach={attach} onExpired={onExpired} />
            : browsing ? <OpenCodelists attach={attach} close={() => setBrowsing(false)} onExpired={onExpired} />
            : !busy && !review && (!history.length || last?.ask) && <div className="rm-tools">
              <button type="button" className="rm-reset rm-add-list" onClick={() => setBrowsing('terms')}>
                <ListChecks size={16} /> Find individual codes
              </button>
              <button type="button" className="rm-reset rm-add-list" onClick={() => setBrowsing(true)}>
                <Library size={16} /> Add CTV3 codes from OpenCodelists
              </button>
            </div>}
        <div className="rm-messages" ref={messages} role="log" aria-label="Report conversation" aria-live="polite">
          <div className="rm-bot">
            <strong>Who should the report find?</strong>
            <p>Include the group, dates and exclusions. Put each date next to what it applies to, for example “dementia patients with stomach pain in the last 2 weeks”. Describe symptoms in your own words. I’ll suggest coding variants for you to review.</p>
          </div>
          {history.map(({ turn, reply, ask }, i) => (
            <div key={i}>
              <p className="rm-user">{turn.text}</p>
              <div className="rm-bot">
                {ask ? <CircleHelp size={17} /> : <CheckCircle2 size={17} />}
                <strong>{ask ? 'One detail to check' : 'Review your draft'}</strong>
                <p>{reply}</p>
                {ask && i === history.length - 1 && <p className="rm-kept">Just answer this question. The rest of your request is kept.</p>}
              </div>
            </div>
          ))}
          {review && !busy && <p className="rm-user">{draft}</p>}
          {busy && <>
            <p className="rm-user">{draft}</p>
            <div role="status" className="rm-busy"><LoaderCircle size={17} className="animate-spin" /> Checking your report criteria…</div>
          </>}
        </div>
        {review?.clinical && <button type="button" className="rm-secondary" disabled={busy} onClick={() => setReview(null)}>Change request</button>}
        {review && !review.clinical && <IndividualTerms review={review} busy={busy} onExpired={onExpired}
          cancel={() => { setReview(null); setError(''); }}
          confirm={choice => submit(null, choice)} />}
        {error && <p role="alert">{error}</p>}
        <form onSubmit={submit} hidden={!!review}>
          <label className="sr-only" htmlFor="report-text">Report request or clarification</label>
          <textarea ref={input} id="report-text" rows={3} maxLength={1500} autoComplete="off" spellCheck={false}
            disabled={busy || full} value={draft} aria-describedby="report-privacy"
            onChange={event => { setDraft(event.target.value); setError(''); }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form.requestSubmit();
              }
            }}
            placeholder={full ? 'Start a new report to continue.' : last?.ask ? /\n1\. /.test(last.reply) ? 'Reply with a number or in your own words…' : 'Reply in your own words…' : history.length ? 'Describe a change to this report…' : 'Describe your SystmOne report…'} />
          <div className="rm-send">
            <span>{draft.length.toLocaleString('en-GB')} / 1,500</span>
            <button className="rm-action" disabled={busy || browsing || full || !statuses.length || !draft.trim()}>
              {last?.ask ? 'Send reply' : history.length ? 'Update report' : 'Send request'} <ArrowUp size={16} />
            </button>
          </div>
        </form>
        <div id="report-privacy">
          <ShieldCheck size={20} />
          <p><strong>Keep patient details out of chat.</strong> Only describe groups. Standard requests go to OpenAI. Eligibility reviews use the CAIP library. CAIP does not connect to SystmOne or retrieve records.</p>
        </div>
      </div>
      <div className="rm-side">
        {review?.clinical ? <ClinicalReview review={review.clinical} busy={busy}
          edit={() => { setReview(null); setError(''); }}
          confirm={choice => submit(null, undefined, choice)} /> : report ? <ReportResult report={report} /> : !history.length && !busy && !selection && !browsing && !review
          ? <QuickStart choose={prompt => { setDraft(prompt); setError(''); input.current.focus(); }} />
          : <aside className="rm-card rm-await"><FileSearch size={25} /><h2>Your report</h2>
            <p>{review ? 'Check each group below your request. Only ticked codes go into the report. You can keep a placeholder for a missing code.' : selection || browsing ? 'Attach your chosen codes or a published list and describe other criteria in chat. Use New report to change an attachment after sending.' : unit === 'hub' ? 'Manual build steps will appear here once the criteria are clear.' : 'Once the criteria are clear, the builder creates the file and checks it against the plan.'}</p></aside>}
        <p className="rm-note rm-version">SystmOne Report Builder v1.6 · QOF v51 (2026/27) · Run-date drafts for local clinical review. Use official reports for payment figures.</p>
      </div>
    </div>
  );
}
