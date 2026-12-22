import { useRef, useState } from 'react';
import { ArrowLeft, Captions, Check, ChevronDown, Copy, Download, FileText, ListVideo } from 'lucide-react';
import Brand from '../../home/Brand';
import chapters from './chapters.json';
import { mediaPath } from './paths';
import './guide.css';

function timestamp(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function ShareGuide() {
  const [result, setResult] = useState(null);
  const url = window.location.origin + window.location.pathname;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setResult('copied');
    } catch {
      setResult('manual');
    }
  }

  if (result === 'manual') {
    return <input aria-label="Guide link to copy" readOnly value={url} onFocus={event => event.target.select()} />;
  }
  return (
    <button type="button" onClick={copyLink} aria-live="polite">
      {result === 'copied'
        ? <><Check size={17} aria-hidden="true" />Link copied</>
        : <><Copy size={17} aria-hidden="true" />Copy guide link</>}
    </button>
  );
}

export default function DemandCapacityGuide() {
  const player = useRef(null);
  const [current, setCurrent] = useState(0);
  const [failed, setFailed] = useState(false);
  const [prompt, setPrompt] = useState('');

  function jump(time) {
    const video = player.current;
    video.currentTime = time;
    video.scrollIntoView({ block: 'nearest' });
    video.play().catch(error => {
      if (error.name !== 'AbortError') setPrompt('Press play on the video to start this chapter.');
    });
  }

  return (
    <div className="caip-shell caip-guide">
      <header className="home-header">
        <div className="home-wrap home-header-inner">
          <Brand />
          <a className="guide-home" href="/"><ArrowLeft size={16} aria-hidden="true" />Back to CAIP</a>
        </div>
      </header>
      <main className="home-wrap">
        <div className="guide-intro">
          <p>Video guide for GP practices <span>·</span> 5 min 57 sec</p>
          <h1>National Demand <span>&amp;</span> Capacity</h1>
          <p>Why do the phones still feel busy when calls are down? Follow one practice’s figures from the dashboard to a team discussion.</p>
        </div>
        <div className="guide-layout">
          <div className="guide-player">
            <video aria-label="National Demand and Capacity video guide" ref={player}
              controls playsInline preload="metadata" poster={mediaPath + '.jpg'} src={mediaPath + '.mp4'}
              onPlaying={() => setPrompt('')} onError={() => setFailed(true)}
              onTimeUpdate={event => {
                const time = event.currentTarget.currentTime;
                setCurrent(chapters.findLastIndex(chapter => chapter.time <= time));
              }}>
              <track kind="captions" src={mediaPath + '.en-GB.vtt'} srcLang="en-GB" label="English (UK)" />
            </video>
            {(failed || prompt) && <p role="status">{failed ? 'Video unavailable. Try downloading the MP4 or read the transcript below.' : prompt}</p>}
            <div className="guide-actions">
              <a href={mediaPath + '.mp4'} download><Download size={17} aria-hidden="true" />Download MP4</a>
              <a href={mediaPath + '.en-GB.vtt'} download><Captions size={19} aria-hidden="true" />Captions (VTT)</a>
              <ShareGuide />
            </div>
          </div>
          <nav className="guide-chapters" aria-label="Video chapters">
            <h2><ListVideo size={21} aria-hidden="true" />Chapters</h2>
            <ol>
              {chapters.map(({ time, title }, index) => (
                <li key={time}>
                  <button type="button" aria-current={current === index ? 'time' : undefined} onClick={() => jump(time)}>
                    <span>{timestamp(time)}</span>{title}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </div>
        <p className="guide-note">This example uses October 2026 figures published by NHS England. The AI report is illustrative. Check your own figures and review suggestions with your clinical lead.</p>
        <details className="guide-transcript">
          <summary><FileText size={20} aria-hidden="true" />Video transcript<ChevronDown size={19} aria-hidden="true" /></summary>
          {chapters.map(({ title, time, transcript }) => (
            <section key={time}>
              <h2>{title}</h2>
              {transcript.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            </section>
          ))}
          <p>Narrated with Google Gemini 3.8 Flash TTS. CAIP Analytics was built in Rushcliffe PCN with Partners Health and Nottingham West PCN with CoreCare West.</p>
        </details>
      </main>
    </div>
  );
}
