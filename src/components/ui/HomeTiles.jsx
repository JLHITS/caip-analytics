import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, CircleHelp, LockKeyhole, Pause, Play, ShieldCheck, Wrench, X } from 'lucide-react';
import { inspector, practiceTools, qofCompass, reportMaker } from './practiceTools';
import { isPracticeAccessRoute } from '../../utils/practiceAccessRouting';
import { isQofRoute } from '../../utils/qof/route';
import GuideLink from '../guides/GuideLink';
import DataWave from '../home/DataWave';
import ExperimentalBadge from './ExperimentalBadge';

const national = { dataSource: 'national', mainTab: 'demand-capacity' };

/** The tool a shared link was heading for before the notice was accepted. */
const linkedTool = () => {
  const path = window.location.pathname;
  if (isPracticeAccessRoute(path)) return inspector;
  return isQofRoute(path) ? qofCompass : null;
};

function HomeDialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog className="home-dialog" ref={ref} aria-labelledby="home-dialog-title"
      onCancel={onClose} onClick={event => { if (event.target === ref.current) onClose(); }}>
      <div>
        <button type="button" className="home-dismiss" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
        <h2 id="home-dialog-title">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

function Hero({ maintenance, latestExtract, onLaunch, onExplain, paused, onToggleMotion }) {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <DataWave paused={paused} />
      <div className="home-wrap home-hero-inner">
        <div className="home-intro">
          <div className={maintenance ? 'home-status is-offline' : 'home-status'}>
            {maintenance ? <><Wrench size={15} /> Under maintenance</> : (
              <>
                <span className="home-beacon" aria-hidden="true" />
                NHS England data
                {latestExtract && <span className="home-extract">{latestExtract}</span>}
              </>
            )}
          </div>
          <h1 id="home-title">Demand <span>&amp;</span><br /> Capacity</h1>
          <p>
            {maintenance
              ? 'We’re updating the national benchmarks with the latest NHS England data. All other practice tools remain available.'
              : 'Compare your GP practice or PCN with peers across England, explore trends and generate a tailored AI analysis.'}
          </p>
          <div className="home-actions">
            <div className="home-dashboard">
              <button type="button" className="home-launch" onClick={onLaunch}>
                {maintenance ? 'View maintenance details' : 'Open dashboard'}
                <ArrowRight size={20} />
              </button>
              {!maintenance && <GuideLink guide="demandCapacity" variant="home" />}
            </div>
            {!maintenance && (
              <button type="button" className="home-info" onClick={onExplain}>
                <CircleHelp size={18} /> How it works
              </button>
            )}
          </div>
        </div>
        <button type="button" className="home-motion" onClick={onToggleMotion}
          aria-label={paused ? 'Play animation' : 'Pause animation'}
          title={paused ? 'Play animation' : 'Pause animation'}>
          {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
        </button>
      </div>
    </section>
  );
}

export default function HomeTiles({
  onSelectTool, disclaimerAccepted, onAcceptDisclaimer, nationalMaintenance = false,
  latestExtract, paused, onToggleMotion,
}) {
  const [showGuide, setShowGuide] = useState(false);
  const [pending, setPending] = useState(() => (disclaimerAccepted ? null : linkedTool()));

  // While the home page is mounted an unacknowledged tool link can also be
  // reached with the browser's Back and Forward buttons.
  useEffect(() => {
    if (disclaimerAccepted) return;
    const sync = () => {
      setShowGuide(false);
      setPending(linkedTool());
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [disclaimerAccepted]);

  const launch = (tool) => {
    setShowGuide(false);
    if (disclaimerAccepted) onSelectTool(tool);
    else setPending(tool);
  };

  const cancel = () => {
    if (linkedTool()) window.history.replaceState(null, '', '/');
    setPending(null);
  };

  return (
    <>
      <Hero maintenance={nationalMaintenance} latestExtract={latestExtract}
        onLaunch={() => launch(national)} onExplain={() => setShowGuide(true)}
        paused={paused} onToggleMotion={onToggleMotion} />

      <section id="practice-tools" tabIndex={-1} aria-labelledby="tools-title" className="home-wrap home-tools">
        <div className="home-section-title">
          <h2 id="tools-title">More practice tools</h2>
          <p><ShieldCheck size={17} /> Free to use <span aria-hidden="true">·</span> Sign in with your NHS.net email</p>
        </div>
        <div className="home-tool-grid">
          {practiceTools.map(tool => {
            const { title, description, tone, icon: Icon, destination } = tool;
            return (
              <button type="button" key={destination.mainTab} className="home-tool" data-tone={tone}
                onClick={() => launch(destination)}>
                <span className="home-icon"><Icon /></span>
                <ArrowUpRight className="home-tool-arrow" size={20} />
                <span className="home-tool-name">{title}</span>
                <span className="home-tool-summary">{description}</span>
              </button>
            );
          })}
          <div className="home-tool home-report-maker" data-tone={reportMaker.tone}>
            <span className="home-icon"><reportMaker.icon aria-hidden="true" /></span>
            <ArrowUpRight className="home-tool-arrow" size={20} aria-hidden="true" />
            <span className="home-report-title">
              <a className="home-tool-name" href={reportMaker.href} aria-describedby="report-maker-stage report-maker-access report-maker-summary">{reportMaker.title}</a>
              <ExperimentalBadge id="report-maker-stage" />
            </span>
            <span id="report-maker-summary" className="home-tool-summary">Describe a patient group, review the criteria and download a draft SystmOne report.</span>
            <div className="home-report-actions">
              <span id="report-maker-access"><LockKeyhole size={14} aria-hidden="true" /> Admin only</span>
              <GuideLink guide="reportMaker" variant="tool" />
            </div>
          </div>
        </div>
      </section>

      {showGuide && (
        <HomeDialog title="How Demand & Capacity works" onClose={() => setShowGuide(false)}>
          <ol>
            <li><strong>Find your practice or PCN</strong>
              Search by name or ODS code. The dashboard uses published NHS England data, so you can start without uploading files.</li>
            <li><strong>Compare trends</strong>
              Choose a date range and explore appointments, telephony, online consultations and workforce against national benchmarks.</li>
            <li><strong>Plan your next steps</strong>
              Generate a CAIP AI Analysis to highlight changes and areas to discuss with your team.</li>
          </ol>
          <button type="button" className="home-launch" onClick={() => launch(national)}>
            Open dashboard <ArrowRight size={19} />
          </button>
        </HomeDialog>
      )}
      {pending && (
        <HomeDialog title="Before you continue" onClose={cancel}>
          <p>CAIP provides improvement and planning tools for general practice. Its outputs are
            <strong> not official performance, compliance or regulatory assessments</strong>.</p>
          <p>Never enter or upload patient-identifiable information.</p>
          <button type="button" className="home-launch" onClick={() => {
            onAcceptDisclaimer();
            onSelectTool(pending);
            setPending(null);
          }}>I understand <ArrowRight size={19} /></button>
        </HomeDialog>
      )}
    </>
  );
}
