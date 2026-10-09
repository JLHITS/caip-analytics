import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Check, ChevronDown, Code2, Copy, Download, FileCode2, Layers, Loader2, MessageSquareText, Sparkles, X } from 'lucide-react';
import { adminFetch } from '../../firebase/adminAuth.js';
import QofCodingDetails from './QofCodingDetails.jsx';

const EXAMPLES = [
  { label: 'Diabetes QOF', prompt: 'Create a diabetes annual review template covering all the England 2026/27 QOF diabetes requirements, including the eight care processes. Use the published QOF clusters and show verified SNOMED references. Include population differences, measurement thresholds, timing, education referral and medication review.' },
  { label: 'Asthma review', prompt: 'Create a structured asthma annual review template as a starting point for the asthma QOF requirements in England. Include symptom control, exacerbations, inhaler technique, adherence, smoking, personalised action plan and follow-up. Clearly flag any coding or current QOF requirements that need verification.' },
  { label: 'Hypertension', prompt: 'Create a hypertension review template with blood pressure, cardiovascular risk review, medication adherence and side effects, lifestyle, monitoring and follow-up. Keep it concise for a routine primary care consultation.' },
  { label: 'Frailty review', prompt: 'Create a holistic frailty review template covering function, falls, medicines review, nutrition, cognition, social support, patient priorities and an agreed follow-up plan. Group related items into clear sections.' },
];
const BLUE = '#005eb8';
const short = (text, length = 68) => text.length > length ? `${text.slice(0, length - 1)}…` : text;

function PreviewControl({ field }) {
  const { type, x, y, w, h, label } = field;
  if (type === 'formattedText') return (
    <foreignObject x={x} y={y} width={w} height={h}>
      <div xmlns="http://www.w3.org/1999/xhtml" style={{ fontFamily: 'Arial, sans-serif', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: field.heading ? 22 : 16, fontWeight: field.heading ? 700 : 400, color: field.heading ? BLUE : '#475569', lineHeight: 1.35 }}>{field.text || label}</div>
    </foreignObject>
  );
  if (type === 'hline' || type === 'vline') return <line x1={x} y1={y + 8} x2={type === 'hline' ? x + w : x} y2={type === 'hline' ? y + 8 : y + h} stroke="#cbd5e1" />;
  if (type === 'pageLink' || type === 'hyperLink') return <text x={x} y={y + 26} fill={BLUE} fontSize="16" textDecoration="underline">{label}</text>;
  if (type === 'tabGroup') return <g><rect x={x} y={y} width={w} height={h} rx="5" fill="#f8fafc" stroke="#cbd5e1" /><text x={x + 15} y={y + 24} fontWeight="bold" fill="#334155" fontSize="16">{label}</text>{field.children.map((child) => <PreviewControl key={child.id} field={child} />)}</g>;
  if (type === 'drawing') return <g><rect x={x} y={y} width={w} height={h} fill="#f8fafc" stroke="#cbd5e1" /><text x={x + 20} y={y + 40} fontSize="17" fill="#475569">Arms Posterior — built-in medical drawing</text><text x={x + 20} y={y + 75} fontSize="15" fill="#64748b">The SystmOne drawing is displayed after import.</text></g>;
  const isSelection = ['comboBox', 'qualifiedComboBox', 'radio', 'multiple'].includes(type);
  const inputX = x + w * 0.65;
  return (
    <g>
      <title>{label}{field.requestedType ? ` — configure ${field.requestedType} in SystmOne` : ''}</title>
      <text x={x + 6} y={y + 26} fontSize="16" fill="#0f172a">{short(label, w < 850 ? 58 : 68)}</text>
      {type === 'checkBox' ? <rect x={x + w - 40} y={y + 10} width="20" height="20" rx="2" fill="white" stroke="#94a3b8" /> : type === 'radio' || type === 'multiple' ? field.options.map((option, index) => (
        <g key={`${option.code}-${index}`}><rect x={inputX} y={y + 5 + index * 28} width="18" height="18" rx={type === 'radio' ? 9 : 2} fill="white" stroke="#94a3b8" /><text x={inputX + 26} y={y + 20 + index * 28} fontSize="14" fill="#475569">{short(option.label, 30)}</text></g>
      )) : type === 'scoredAssessment' ? field.questions.map((question, index) => <g key={index}><text x={x + 12} y={y + 60 + index * 48} fontSize="14" fill="#475569">{short(question.text, 65)}</text><rect x={inputX} y={y + 40 + index * 48} width="245" height="28" fill="white" stroke="#94a3b8" /></g>) : <>
        <rect x={inputX} y={y + 7} width={type === 'readCode' || type === 'notes' || isSelection ? 260 : 150} height={type === 'notes' ? 45 : 30} rx="2" fill={type === 'readCode' && field.code === '.....' ? '#fffbeb' : 'white'} stroke="#94a3b8" />
        {type === 'readCode' && field.code === '.....' && <text x={inputX + 10} y={y + 27} fontSize="13" fill="#92400e">Select clinical code in SystmOne</text>}
        {type === 'bp' && <text x={inputX + 65} y={y + 28} fontSize="16" fill="#94a3b8">/</text>}
        {isSelection && <text x={inputX + 235} y={y + 27} fontSize="13" fill="#64748b">▼</text>}
        {field.unit && <text x={inputX + 160} y={y + 27} fontSize="14" fill="#475569">{field.unit}</text>}
      </>}
    </g>
  );
}

export default function SystmOneTemplateCreator({ isOpen, onClose }) {
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activePage, setActivePage] = useState(0);
  const [view, setView] = useState('preview');
  const [copied, setCopied] = useState(false);
  const [generatedPrompt, setGeneratedPrompt] = useState('');
  const [showReview, setShowReview] = useState(true);
  const [model, setModel] = useState('default');
  const [usage, setUsage] = useState(null);
  const dialogRef = useRef(null);
  const promptRef = useRef(null);
  const requestRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    promptRef.current?.focus();
    function onKeyDown(event) {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key !== 'Tab') return;
      const elements = [...dialogRef.current.querySelectorAll('button:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')];
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [isOpen, onClose]);
  useEffect(() => () => { requestRef.current?.abort(); clearTimeout(copyTimerRef.current); }, []);

  async function generate(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const response = await adminFetch('/api/systmone-template', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model }), signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to create this template. Please try again.');
      if (!data.template?.xml || !data.template.pages?.length) throw new Error('The server returned an incomplete template. Please try again.');
      setResult(data.template);
      setUsage(data.usage || null);
      setGeneratedPrompt(prompt);
      setActivePage(0);
      setView('preview');
      setCopied(false);
      setShowReview(true);
    } catch (failure) {
      if (failure.name !== 'AbortError') setError(failure.message || 'Unable to create this template.');
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setBusy(false); }
    }
  }
  function cancelGeneration() { requestRef.current?.abort(); }
  function download() {
    const url = URL.createObjectURL(new Blob([result.xml], { type: 'application/xml;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = result.filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.xml);
      setCopied(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch { setError('Copy is unavailable in this browser. Use Download XML to save your template.'); }
  }
  if (!isOpen) return null;
  const page = result?.pages[activePage];
  const reviewCount = (result?.issues.length || 0) + (result?.reviewNotes.length || 0);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-2 backdrop-blur-sm sm:p-5">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="systmone-title" className="flex max-h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-3 text-[#005eb8]"><FileCode2 size={24} /></div>
            <div><div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500"><span>CAIP local tools</span><span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">Admin testing</span></div><h2 id="systmone-title" className="text-base font-bold text-slate-900 sm:text-xl">TPP SystmOne Auto Template Creator</h2></div>
          </div>
          <button type="button" aria-label="Close template creator" onClick={onClose} className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"><X size={22} /></button>
        </header>
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[370px_1fr] lg:overflow-hidden">
          <aside className="space-y-6 border-b border-slate-200 bg-slate-50/70 p-5 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:p-6">
            <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#005eb8]">Describe it. Generate it. Make it yours.</p><h3 className="text-2xl font-bold tracking-tight text-slate-900">A head start for your next template.</h3><p className="mt-3 text-sm leading-6 text-slate-600">Tell us what the consultation needs to capture. Get a structured SystmOne template, ready to review and refine in SystmOne.</p></div>
            <form onSubmit={generate} className="space-y-3">
              <label htmlFor="systmone-prompt" className="flex items-center gap-2 text-sm font-semibold text-slate-800"><MessageSquareText size={16} /> What would you like to create?</label>
              <textarea ref={promptRef} id="systmone-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={busy} minLength={10} maxLength={6000} required rows={9} placeholder="Create me a template for an asthma annual review, with all the asthma QOF requirements…" aria-describedby="systmone-prompt-help" className="w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-sm leading-6 text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60" />
              <div id="systmone-prompt-help" className="flex justify-between gap-3 text-[11px] text-slate-500"><span>Include sections, fields and any known codes.</span><span className="shrink-0">{prompt.length.toLocaleString()} / 6,000</span></div>
              <div className="space-y-1.5"><label htmlFor="systmone-model" className="text-xs font-medium text-slate-600">Generation model</label><select id="systmone-model" value={model} onChange={(event) => setModel(event.target.value)} disabled={busy} aria-describedby="systmone-model-help" className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-700 focus:outline focus:outline-2 focus:outline-blue-600 disabled:opacity-60"><option value="default">CAIP configured model</option><option value="gpt-6.1-sol">GPT-6.1 Sol</option><option value="gpt-6-luna">GPT-6 Luna · lower cost trial</option></select><p id="systmone-model-help" className="text-[11px] leading-5 text-slate-500">Luna’s uncached input and output rates are 20× cheaper than Sol. Compare its QOF coverage and coding before choosing it as your default.</p></div>
              <button type="submit" disabled={busy || prompt.trim().length < 10} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#005eb8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">{busy ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}{busy ? 'Creating your template…' : result ? 'Generate new version' : 'Create template'}{!busy && <ArrowRight size={16} />}</button>
              {busy && <div className="text-center"><p role="status" className="text-xs leading-5 text-slate-500">Designing fields and checking the export. This can take a few minutes.</p><button type="button" onClick={cancelGeneration} className="mt-2 text-xs text-slate-600 underline">Cancel generation</button></div>}
            </form>
            {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</div>}
            <div><p className="mb-2 text-xs font-medium text-slate-500">Try a starting prompt</p><div className="flex flex-wrap gap-2">{EXAMPLES.map((example) => <button key={example.label} type="button" disabled={busy} onClick={() => { setPrompt(example.prompt); promptRef.current?.focus(); }} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50">{example.label}</button>)}</div></div>
            <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-xs leading-5 text-slate-600"><p className="font-semibold text-blue-900">Grounded in official QOF sources</p><p className="mt-1">England 2026/27 rules and SNOMED cluster lists are available for all 19 QOF areas. Review the coding and import in SystmOne. Use template requirements only; do not include patient information. Your prompt is sent to CAIP’s existing OpenAI connection.</p></div>
          </aside>
          <section className="flex min-h-[480px] min-w-0 flex-col bg-white lg:overflow-y-auto" aria-label="Generated template">
            {!result ? <div className="flex flex-1 flex-col items-center justify-center px-8 py-16 text-center"><div className="relative mb-6 rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-7"><Layers size={52} strokeWidth={1.3} className="text-[#005eb8]" /><span className="absolute -right-2 -top-2 rounded-full bg-white p-2 shadow-sm"><Sparkles size={18} className="text-blue-500" /></span></div><h3 className="text-xl font-bold text-slate-900">Your next template starts here</h3><p className="mt-3 max-w-md text-sm leading-6 text-slate-500">A clear layout, sensible sections and an XML export built from real SystmOne controls.</p><div className="mt-8 grid w-full max-w-md grid-cols-3 gap-3 text-xs text-slate-600">{['Describe your template', 'Review the preview', 'Download & import'].map((step, index) => <div key={step}><span className="mx-auto mb-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 font-semibold text-blue-700">{index + 1}</span>{step}</div>)}</div></div> : <>
              <div className="space-y-3 border-b border-slate-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-slate-900">{result.name}</h3><p className="mt-1 text-xs text-slate-500">{result.pages.length} page{result.pages.length === 1 ? '' : 's'} · {result.fieldCount} fields · {result.category}</p></div><button type="button" onClick={download} disabled={busy} className="flex items-center gap-2 rounded-lg bg-[#005eb8] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"><Download size={15} /> Download XML</button></div>
                <p className="text-sm leading-6 text-slate-600">{result.summary}</p>
                {usage && <details className="text-[11px] leading-5 text-slate-500"><summary className="cursor-pointer">{usage.model} · {usage.estimatedCostUsd == null ? 'Token usage' : `Estimated API cost $${usage.estimatedCostUsd.toFixed(4)}`}</summary><p>{usage.inputTokens.toLocaleString()} input tokens ({usage.cachedInputTokens.toLocaleString()} cached) · {usage.outputTokens.toLocaleString()} output tokens, including {usage.reasoningTokens.toLocaleString()} reasoning tokens · {Math.round(usage.durationMs / 1000)} seconds</p><p>{usage.pricingBasis} Prices checked {usage.pricingDate}.</p></details>}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]"><span className="flex items-center gap-1 text-emerald-700"><Check size={13} /> XML structure checked</span><span className="flex items-center gap-1 text-emerald-700"><Check size={13} /> Export checksum checked</span><span className="text-amber-700">SystmOne import test pending</span></div>
                {generatedPrompt !== prompt && <p className="rounded-lg bg-slate-100 p-2 text-xs text-slate-600">This preview belongs to your last generated prompt. Generate a new version to apply your changes.</p>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3"><div className="flex rounded-lg bg-slate-100 p-1">{(result.qof ? ['preview', 'codes', 'xml'] : ['preview', 'xml']).map((tab) => <button key={tab} type="button" onClick={() => setView(tab)} aria-pressed={view === tab} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${view === tab ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500'}`}>{tab === 'preview' ? <Layers size={14} /> : <Code2 size={14} />}{tab === 'preview' ? 'Template preview' : tab === 'codes' ? 'Coding & QOF' : 'XML'}</button>)}</div><button type="button" onClick={copy} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-blue-700">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy XML'}</button></div>
              {view === 'codes' && result.qof ? <QofCodingDetails qof={result.qof} /> : view === 'preview' ? <div className="bg-slate-100 p-4 sm:p-5"><div className="mb-3 flex flex-wrap gap-1" aria-label="Template pages">{result.pages.map((item, index) => <button type="button" key={item.id} onClick={() => setActivePage(index)} aria-pressed={activePage === index} className={`rounded-t-lg border px-3 py-2 text-xs font-medium ${activePage === index ? 'border-slate-300 bg-white text-blue-800' : 'border-transparent text-slate-500 hover:bg-slate-200'}`}>{item.name}</button>)}</div><div className="overflow-hidden rounded-lg border border-slate-300 bg-white p-2 shadow-sm"><svg viewBox={`0 0 ${result.width} ${page.height}`} className="w-full" role="img" aria-label={`${page.name} — read-only template preview`}><rect width={result.width} height={page.height} fill="white" />{page.controls.map((field) => <PreviewControl key={field.id} field={field} />)}</svg></div><p className="mt-3 text-[11px] leading-5 text-slate-500">Read-only layout preview. Amber selectors need coding in SystmOne; QOF selectors restrict choices to a source cluster. Final rendering and cluster resolution need an import test.</p></div> : <div className="bg-slate-950 p-4"><pre tabIndex={0} aria-label="Generated SystmOne XML" className="max-h-[440px] overflow-auto whitespace-pre-wrap break-all text-[11px] leading-5 text-blue-100">{result.xml}</pre></div>}
              <div className="space-y-3 p-5">
                <div className="rounded-xl border border-amber-200 bg-amber-50/60"><button type="button" onClick={() => setShowReview(!showReview)} aria-expanded={showReview} className="flex w-full items-center justify-between p-3 text-left text-xs font-semibold text-amber-900"><span>Review before use{reviewCount ? ` · ${reviewCount} items` : ''}</span><ChevronDown size={16} className={showReview ? 'rotate-180' : ''} /></button>{showReview && <div className="space-y-3 px-4 pb-4 text-xs leading-5 text-amber-900"><p>Test this file in SystmOne, verify the clinical content and configure unbound fields before publishing for clinical use.</p>{result.assumptions.length > 0 && <div><p className="font-semibold">Assumptions</p><ul className="mt-1 list-disc space-y-1 pl-4">{result.assumptions.map((note, index) => <li key={index}>{note}</li>)}</ul></div>}{result.reviewNotes.length > 0 && <ul className="list-disc space-y-1 pl-4">{result.reviewNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>}{result.issues.length > 0 && <div><p className="font-semibold">Coding and configuration</p><ul className="mt-1 max-h-44 list-disc space-y-2 overflow-y-auto pl-4">{result.issues.map((issue, index) => <li key={index}><span className="font-semibold">{issue.label}:</span> {issue.reason}</li>)}</ul></div>}</div>}</div>
                <details className="rounded-xl border border-slate-200 p-3 text-xs text-slate-600"><summary className="cursor-pointer font-semibold text-slate-800">How to import into SystmOne</summary><ol className="mt-3 list-decimal space-y-2 pl-4"><li>Download the XML file.</li><li>In SystmOne, open Setup → Data Entry → New Template Maintenance and choose Import Templates.</li><li>Select the downloaded file, then open it in the template editor to check the layout and configure codes.</li><li>Preview and test it before publishing. You need the relevant template management rights.</li></ol><p className="mt-3 text-[11px]">Version 1 uses the demonstrated icon and control structures. Quick actions, handover, patient notes and signatures require internal configuration.</p></details>
              </div>
            </>}
          </section>
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[10px] text-slate-500"><span>Experimental · A starting point for review in SystmOne</span><span className="hidden sm:block">Powered by CAIP’s OpenAI connection</span></footer>
      </div>
    </div>
  );
}
