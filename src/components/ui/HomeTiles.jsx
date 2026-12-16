import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, ChartColumnIncreasing, CircleHelp, ClipboardList,
  Globe, Pause, Play, Route, ShieldCheck, UserRoundCheck, Wrench, X,
} from 'lucide-react';
import { isPracticeAccessRoute } from '../../utils/practiceAccessRouting';
import DataWave from '../home/DataWave';

const national = { dataSource: 'national', mainTab: 'demand-capacity' };
const inspector = { dataSource: 'practice-access', mainTab: 'inspector' };

const practiceTools = [
  {
    title: 'Practice Website Inspector',
    description: 'Check your site against NHS England’s 50 usability standards.',
    icon: <Globe />, tone: 'blue', destination: inspector,
  },
  {
    title: 'Triage Analysis',
    description: 'See how patient requests turn into appointment slots.',
    icon: <Route />, tone: 'purple', destination: { dataSource: 'local', mainTab: 'triage' },
  },
  {
    title: 'Follow-up Rates',
    description: 'Compare follow-up patterns across clinicians.',
    icon: <UserRoundCheck />, tone: 'teal', destination: { dataSource: 'local', mainTab: 'followup' },
  },
  {
    title: 'GSF Report',
    description: 'Review stages and indicator completion on your GSF register.',
    icon: <ClipboardList />, tone: 'orange', destination: { dataSource: 'local', mainTab: 'gsf' },
  },
  {
    title: 'Local Demand & Capacity',
    description: 'Upload your own appointment and call data for analysis.',
    icon: <ChartColumnIncreasing />, tone: 'indigo', destination: { dataSource: 'local', mainTab: 'demand' },
  },
];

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
            <button type="button" className="home-launch" onClick={onLaunch}>
              {maintenance ? 'View maintenance details' : 'Open dashboard'}
              <ArrowRight size={20} />
            </button>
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
  const [pending, setPending] = useState(() =>
    !disclaimerAccepted && isPracticeAccessRoute(window.location.pathname) ? inspector : null
  );

  // While the home page is mounted an unacknowledged inspector deep link
  // can also be reached with the browser's Back and Forward buttons.
  useEffect(() => {
    if (disclaimerAccepted) return;
    const sync = () => {
      setShowGuide(false);
      setPending(isPracticeAccessRoute(window.location.pathname) ? inspector : null);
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
    if (isPracticeAccessRoute(window.location.pathname)) window.history.replaceState(null, '', '/');
    setPending(null);
  };

  return (
    <>
      <Hero maintenance={nationalMaintenance} latestExtract={latestExtract}
        onLaunch={() => launch(national)} onExplain={() => setShowGuide(true)}
        paused={paused} onToggleMotion={onToggleMotion} />

      <section id="practice-tools" aria-labelledby="tools-title" className="home-wrap home-tools">
        <div className="home-section-title">
          <h2 id="tools-title">More practice tools</h2>
          <p><ShieldCheck size={17} /> Free to use <span aria-hidden="true">·</span> No sign-in required</p>
        </div>
        <div className="home-tool-grid">
          {practiceTools.map(({ title, description, tone, icon, destination }) => (
            <button type="button" key={destination.mainTab} className="home-tool" data-tone={tone}
              onClick={() => launch(destination)}>
              <span className="home-icon">{icon}</span>
              <ArrowUpRight className="home-tool-arrow" size={20} />
              <span className="home-tool-name">{title}</span>
              <span className="home-tool-summary">{description}</span>
            </button>
          ))}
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
