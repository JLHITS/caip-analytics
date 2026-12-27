import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote, ChevronDown, ClipboardCheck, Compass, Download, FileSpreadsheet, Loader2, Network, PencilLine,
  Printer, Search, Star, Users, UsersRound,
} from 'lucide-react';
import GuideLink from '../guides/GuideLink';
import ToolHeading from '../ui/ToolHeading';
import { loadQofPractice } from '../../data/qofRepository';
import { BASIS, buildModel, buildPrevalence } from '../../utils/qof/model';
import { QOF_YEAR, REGISTER_KEYS, ROLES } from '../../utils/qof/rules';
import { buildFocus } from '../../utils/qof/focus';
import { yearPosition } from '../../utils/qof/pace';
import { planTeam } from '../../utils/qof/team';
import {
  addSnapshot, applyUpload, clearRecord, emptyRecord, keepsYearEnd, lastPractice, loadRecord, rememberPractice, saveRecord,
} from '../../utils/qof/storage';
import {
  achievementTable, downloadCsv, downloadWorkbook, fileName, pointValueTable, prevalenceTable, teamTable,
} from '../../utils/qof/exports';
import { parseQofRoute, qofPath } from '../../utils/qof/route';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from '../../utils/localToolAnalytics';
import PracticePicker, { SavedPractices } from './PracticePicker';
import Overview from './Overview';
import Achievement from './Achievement';
import Prevalence from './Prevalence';
import Income from './Income';
import PcnView from './PcnView';
import Team from './Team';
import YourFigures from './YourFigures';
import PartnerSummary from './PartnerSummary';
import { count, day } from './format';
import '../national/navigation.css';
import '../national/dashboard.css';
import './qof.css';

const VIEWS = [
  ['overview', 'Overview', Compass],
  ['achievement', 'Achievement', ClipboardCheck],
  ['prevalence', 'Prevalence', Search],
  ['income', 'Income', Banknote],
  ['pcn', 'PCN', Network],
  ['team', 'Team', Users],
];

const track = (action, eventName, params) => trackLocalToolEvent({
  tool: LOCAL_TOOL_IDS.QOF, action, eventName, surface: 'qof_compass', params,
});

const readRoute = () => parseQofRoute(window.location.pathname) || { odsCode: null, view: 'overview' };

function Start({ bookmarks, onSelect }) {
  return (
    <div className="qof-narrow">
      <ToolHeading tool="qof" badge={QOF_YEAR.label} actions={<GuideLink guide="qofCompass" />}>
        See what QOF is worth to your practice this year, which patients to see next, and who may be missing from your registers.
      </ToolHeading>
      <section className="dc-panel qof-start">
        <PracticePicker onSelect={onSelect} autoFocus />
        <SavedPractices bookmarks={bookmarks} last={lastPractice()} onSelect={onSelect} />
      </section>
      <ul className="qof-start-points">
        <li><ClipboardCheck aria-hidden="true" /><strong>Starts with your results</strong>
          Every practice’s published QOF results are already here, scored against the {QOF_YEAR.label} rules.</li>
        <li><FileSpreadsheet aria-hidden="true" /><strong>Add this year’s report</strong>
          Load a QOF report from SystmOne, EMIS or another system to see where you stand.</li>
        <li><UsersRound aria-hidden="true" /><strong>Stays with you</strong>
          Files are read in your browser and never uploaded. Use totals only, never patient lists.</li>
      </ul>
    </div>
  );
}

function ExportMenu({ onSummary, onWorkbook, onCsv }) {
  const ref = useRef(null);
  const close = () => { ref.current.open = false; };
  return (
    <details className="qof-menu" ref={ref}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') { close(); ref.current.querySelector('summary').focus(); } }}>
      <summary><Download size={16} aria-hidden="true" /> Export <ChevronDown size={14} aria-hidden="true" /></summary>
      <div>
        <button type="button" onClick={() => { close(); onSummary(); }}><Printer size={16} aria-hidden="true" /> <span>One-page summary<small>Print it or save as a PDF</small></span></button>
        <button type="button" onClick={() => { close(); onWorkbook(); }}><FileSpreadsheet size={16} aria-hidden="true" /> <span>Everything in Excel<small>One sheet for each view</small></span></button>
        <button type="button" onClick={() => { close(); onCsv(); }}><Download size={16} aria-hidden="true" /> <span>Achievement as CSV<small>One row for each indicator</small></span></button>
      </div>
    </details>
  );
}

/** Says plainly which figures are on the page, because they change what it means. */
function Basis({ model, record, onEdit }) {
  const uploaded = record.upload;
  const own = model.basisCounts.yours || 0;
  const registers = Object.keys(record.registers).length;
  let text = `These are your published ${model.index.years.at(-1).label} results, scored with this year’s rules.`;
  if (own > 0 || registers > 0) {
    const from = uploaded ? `from your report of ${day(uploaded.at)}` : 'entered by you';
    const parts = [own > 0 && `${count(own)} of ${count(model.indicators.length)} results`, registers > 0 && `${count(registers)} ${registers === 1 ? 'register' : 'registers'}`].filter(Boolean);
    text = own === model.indicators.length && registers === REGISTER_KEYS.length
      ? `All ${count(own)} results and ${count(registers)} registers are ${from}.`
      : `${parts.join(' and ')} ${from}. The rest are ${model.hasPublished ? 'your published results' : BASIS.england.label.toLowerCase()}.`;
    if (own > 0 && uploaded?.sheet === 'yearEnd') text += ' They show where you’d be on 31 March if nothing more was recorded.';
    if (own > 0 && uploaded?.sheet === 'today') text += ' They show today’s position, so some gaps will be bigger by 31 March.';
  } else if (!model.hasPublished) {
    text = 'This practice has no published results yet, so these are England averages. Add your own figures to make them yours.';
  }
  return (
    <div className="qof-basis" data-own={own > 0 || registers > 0 || undefined}>
      <p>{text}</p>
      <button type="button" className="dc-link" onClick={onEdit}><PencilLine size={14} aria-hidden="true" /> Your figures</button>
    </div>
  );
}

export default function QofCompass({ bookmarks = [], onBookmarksChange, today: fixedToday }) {
  const today = useMemo(() => fixedToday || new Date(), [fixedToday]);
  const [route, setRoute] = useState(readRoute);
  const [loaded, setLoaded] = useState(null); // { key, source } or { key, error } for one practice
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState(emptyRecord);
  const latestRecord = useRef(record);
  const [saveFailed, setSaveFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [target, setTarget] = useState(null); // where a link inside the tool should land
  const { odsCode, view } = route;
  const loadKey = `${odsCode} ${attempt}`;
  const { source = null, error = null } = loaded?.key === loadKey ? loaded : {};

  const go = useCallback((nextOds, nextView = 'overview', nextTarget = null) => {
    window.history.pushState(null, '', qofPath(nextOds, nextView));
    setTarget(nextTarget);
    setRoute({ odsCode: nextOds, view: nextView });
  }, []);

  useEffect(() => {
    const sync = () => { setTarget(null); setRoute(readRoute()); };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const replaceRecord = useCallback((next) => {
    latestRecord.current = next;
    setRecord(next);
  }, []);

  useEffect(() => {
    if (!odsCode) return undefined;
    const controller = new AbortController();
    loadQofPractice(odsCode, { signal: controller.signal }).then((found) => {
      replaceRecord(loadRecord(odsCode));
      setSaveFailed(false);
      setLoaded({ key: loadKey, source: found });
      rememberPractice(odsCode);
      track('analysis_completed', 'qof_practice_opened');
    }, (failure) => { if (failure.name !== 'AbortError') setLoaded({ key: loadKey, error: failure }); });
    return () => controller.abort();
  }, [odsCode, loadKey, replaceRecord]);

  const update = useCallback((change) => {
    const next = change(latestRecord.current);
    replaceRecord(next);
    setSaveFailed(!saveRecord(odsCode, next));
  }, [odsCode, replaceRecord]);

  const model = useMemo(() => (source ? buildModel({ ...source, saved: record }) : null), [source, record]);
  const prevalence = useMemo(() => (model ? buildPrevalence(model, record.prevalence) : null), [model, record.prevalence]);
  const position = useMemo(() => yearPosition(today), [today]);
  const focus = useMemo(() => (model ? buildFocus(model, today) : null), [model, today]);

  if (!odsCode) return <div className="dc-view qof"><Start bookmarks={bookmarks} onSelect={(code) => go(code)} /></div>;

  if (error || !model) {
    return (
      <div className="dc-view qof qof-narrow">
        <ToolHeading tool="qof" badge={QOF_YEAR.label}>{odsCode}</ToolHeading>
        <section className="dc-panel qof-status" role={error ? 'alert' : 'status'}>
          {error ? (
            <>
              <p>{error.code === 'unknown-practice'
                ? `${odsCode} isn’t an open practice in England. It may have closed or merged.`
                : 'The QOF results didn’t load. Check your connection and try again.'}</p>
              <div>
                {error.code !== 'unknown-practice' && <button type="button" className="qof-button" onClick={() => setAttempt(attempt + 1)}>Try again</button>}
                <button type="button" className="qof-button" data-quiet onClick={() => go(null)}>Choose another practice</button>
              </div>
            </>
          ) : <p><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Loading results for {odsCode}</p>}
        </section>
      </div>
    );
  }

  const { practice } = model;
  const saved = bookmarks.some((item) => item.odsCode === odsCode);
  const toggleSaved = () => onBookmarksChange?.(saved
    ? bookmarks.filter((item) => item.odsCode !== odsCode)
    : [...bookmarks, {
      odsCode, name: practice.name, gpName: practice.name, pcnCode: practice.pcnCode, pcnName: practice.pcnName,
      icbCode: practice.icbCode, icbName: practice.icbName, timestamp: Date.now(),
    }]);

  const loadUpload = (result) => {
    const at = new Date().toISOString();
    update((previous) => {
      const next = applyUpload(previous, result, at);
      if (Object.keys(result.indicators).length === 0 || keepsYearEnd(previous, result, at)) return next;
      const rows = buildModel({ ...source, saved: next }).indicators.filter((row) => row.basis === 'yours');
      return {
        ...next,
        snapshots: addSnapshot(previous.snapshots, {
          at,
          sheet: result.sheet,
          points: rows.reduce((sum, row) => sum + row.earned, 0),
          of: rows.reduce((sum, row) => sum + row.points, 0),
          results: Object.fromEntries(rows.map((row) => [row.code, Math.round(row.percentage * 10) / 10])),
        }),
      };
    });
    track('dashboard_imported', 'qof_figures_added', { row_count: Object.keys(result.indicators).length + Object.keys(result.registers).length });
  };
  const reset = () => {
    clearRecord(odsCode);
    replaceRecord(emptyRecord());
    setSaveFailed(false);
  };

  const exported = (format) => track('report_exported', 'qof_exported', { export_format: format });
  const exportWorkbook = async () => {
    await downloadWorkbook([
      { name: 'Achievement', rows: achievementTable(model, focus) },
      { name: 'Prevalence', rows: prevalenceTable(model, prevalence) },
      { name: 'Value of a point', rows: pointValueTable(model) },
      { name: 'Team', rows: teamTable(planTeam(model, record.plan), (role) => ROLES[role].name) },
    ], fileName(odsCode));
    exported('xlsx');
  };
  const exportCsv = (rows, part) => { downloadCsv(rows, fileName(odsCode, part)); exported('csv'); };
  const shared = { model, prevalence, record, update, position, focus, today, open: (next, nextTarget) => go(odsCode, next, nextTarget), exportCsv };

  return (
    <div className="dc-view qof">
      <ToolHeading tool="qof" title={practice.name} badge={`QOF ${QOF_YEAR.label}`} actions={(
        <>
          <button type="button" className="tool-primary" onClick={() => setEditing(true)}><FileSpreadsheet size={17} aria-hidden="true" /> Add your figures</button>
          <ExportMenu onSummary={() => setPrinting(true)} onWorkbook={exportWorkbook} onCsv={() => exportCsv(achievementTable(model, focus), 'achievement')} />
          {onBookmarksChange && (
            <button type="button" className="qof-ghost" aria-pressed={saved} onClick={toggleSaved} title={saved ? 'Remove from saved practices' : 'Save this practice'} aria-label="Save this practice">
              <Star size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="qof-ghost" onClick={() => go(null)}><Search size={16} aria-hidden="true" /> Change practice</button>
          <GuideLink guide="qofCompass" />
        </>
      )}>
        <p>{[practice.odsCode, `${count(model.listSize)} patients`, practice.pcnName].filter(Boolean).join(' · ')}</p>
        {practice.imdDecile && <p>Deprivation decile {practice.imdDecile}, where 1 is the most deprived</p>}
      </ToolHeading>

      <nav className="dc-nav qof-nav" aria-label="QOF Compass">
        {VIEWS.map((item) => {
          const [key, label, Icon] = item;
          return (
            <button type="button" key={key} className="dc-nav-item" aria-current={view === key ? 'page' : undefined} onClick={() => go(odsCode, key)}>
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          );
        })}
      </nav>

      <Basis model={model} record={record} onEdit={() => setEditing(true)} />
      {!position.isToolYear && (
        <p className="qof-notice" role="note">This tool uses the {QOF_YEAR.label} rules and prices, and today falls in {position.label}. Treat the money as a guide.</p>
      )}
      {saveFailed && (
        <p className="qof-notice" role="alert">Your browser wouldn’t save that change. It will last until you close this page, so export anything you need.</p>
      )}

      <div className="qof-view" key={view}>
        {view === 'overview' && <Overview {...shared} target={target} onAdd={() => setEditing(true)} />}
        {view === 'achievement' && <Achievement {...shared} target={target} />}
        {view === 'prevalence' && <Prevalence {...shared} />}
        {view === 'income' && <Income {...shared} />}
        {view === 'pcn' && <PcnView {...shared} onSelect={(code) => go(code)} />}
        {view === 'team' && <Team {...shared} />}
      </div>

      <p className="qof-sources">
        Results: <a href={model.index.years.at(-1).sourceUrl || 'https://digital.nhs.uk/data-and-information/publications/statistical/quality-and-outcomes-framework-achievement-prevalence-and-exceptions-data'} target="_blank" rel="noreferrer">NHS England QOF {model.index.years.at(-1).label}</a>.
        List size: {model.index.listMonth.label}. Forecasts are planning estimates, not a payment statement.
      </p>

      {editing && (
        <YourFigures model={model} record={record} focus={focus} update={update} onUpload={loadUpload} onReset={reset} onClose={() => setEditing(false)}
          onFocus={() => { setEditing(false); go(odsCode, 'overview', { focus: true }); }} />
      )}
      {printing && (
        <PartnerSummary {...shared} onDone={() => { setPrinting(false); exported('pdf'); }} />
      )}
    </div>
  );
}
