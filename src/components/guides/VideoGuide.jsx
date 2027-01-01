import { useRef, useState } from 'react';
import { ArrowLeft, Captions, Check, ChevronDown, Copy, Download, FileText, ListVideo, RectangleHorizontal, RectangleVertical } from 'lucide-react';
import Brand from '../home/Brand';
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

/** One film with its chapters, captions, downloads and transcript. */
export default function VideoGuide({ guide, chapters, length, title, summary, note, narrator, captionsOn = false }) {
  const player = useRef(null);
  const resume = useRef(null);
  const [vertical, setVertical] = useState(() =>
    Boolean(guide.verticalMedia && window.matchMedia('(max-width: 680px) and (orientation: portrait)').matches)
  );
  const media = vertical ? guide.verticalMedia : guide.media;
  const [current, setCurrent] = useState(0);
  const [failed, setFailed] = useState(false);
  const [prompt, setPrompt] = useState('');

  function switchFormat(next) {
    if (next === vertical) return;
    const video = player.current;
    resume.current ??= { time: video.ended ? 0 : video.currentTime, playing: !video.paused };
    setFailed(false);
    setPrompt('');
    setVertical(next);
  }

  function restorePosition() {
    const position = resume.current;
    if (!position) return;
    resume.current = null;
    const video = player.current;
    if (position.time) video.currentTime = position.time;
    if (position.playing) video.play().catch(error => {
      if (error.name !== 'AbortError') setPrompt('Press play to continue watching.');
    });
  }

  function jump(time) {
    resume.current = null;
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
          <p>Video guide for GP practices <span>·</span> {length}</p>
          <h1>{title}</h1>
          <p>{summary}</p>
        </div>
        {guide.verticalMedia && (
          <div className="guide-formats" role="group" aria-label="Video format">
            <button type="button" aria-pressed={!vertical} onClick={() => switchFormat(false)}>
              <RectangleHorizontal size={19} aria-hidden="true" />Horizontal
            </button>
            <button type="button" aria-pressed={vertical} onClick={() => switchFormat(true)}>
              <RectangleVertical size={19} aria-hidden="true" />Vertical
            </button>
          </div>
        )}
        <div className={vertical ? 'guide-layout guide-vertical' : 'guide-layout'}>
          <div className="guide-player">
            <video aria-label={`${guide.name} video guide`} ref={player}
              controls playsInline preload="metadata" poster={media + '.jpg'} src={media + '.mp4'}
              onLoadedMetadata={restorePosition}
              onPlaying={() => setPrompt('')} onError={() => setFailed(true)}
              onTimeUpdate={event => {
                const time = event.currentTarget.currentTime;
                setCurrent(chapters.findLastIndex(chapter => chapter.time <= time));
              }}>
              <track kind="captions" src={guide.media + '.en-GB.vtt'} srcLang="en-GB" label="English (UK)" default={captionsOn} />
            </video>
            {(failed || prompt) && <p role="status">{failed ? 'Video unavailable. Try downloading the MP4 or read the transcript below.' : prompt}</p>}
            <div className="guide-actions">
              <a href={guide.media + '.mp4'} download>
                <Download size={17} aria-hidden="true" />Download MP4{guide.verticalMedia && ' · Horizontal'}
              </a>
              {guide.verticalMedia && (
                <a href={guide.verticalMedia + '.mp4'} download>
                  <Download size={17} aria-hidden="true" />Download MP4 · Vertical
                </a>
              )}
              <a href={guide.media + '.en-GB.vtt'} download><Captions size={19} aria-hidden="true" />Captions (VTT)</a>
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
        <p className="guide-note">{note}</p>
        <details className="guide-transcript">
          <summary><FileText size={20} aria-hidden="true" />Video transcript<ChevronDown size={19} aria-hidden="true" /></summary>
          {chapters.map(({ title, time, transcript }) => (
            <section key={time}>
              <h2>{title}</h2>
              {transcript.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            </section>
          ))}
          <p>Narrated with {narrator}. CAIP Analytics was built in Rushcliffe PCN with Partners Health and Nottingham West PCN with CoreCare West.</p>
        </details>
      </main>
    </div>
  );
}
