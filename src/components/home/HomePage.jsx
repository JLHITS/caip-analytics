import { useEffect, useRef, useState } from 'react';
import { Gamepad2, Heart, Menu, MessageSquare, X } from 'lucide-react';
import HomeTiles from '../ui/HomeTiles';
import HomeNewsSubscribe from '../ui/HomeNewsSubscribe';
import SubscribeButton from '../ui/SubscribeButton';
import rushcliffeLogo from '../../assets/rushcliffe.png';
import nottsWestLogo from '../../assets/nottswest.png';
import './home.css';

function Brand() {
  return (
    <a className="home-brand" href="#caip-home" aria-label="CAIP Analytics home">
      <svg viewBox="0 0 106 88" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="caip-silk" x1="0" y1="1" x2="0.85" y2="0.2">
            <stop stopColor="#387aff" />
            <stop offset=".55" stopColor="#32d6fc" />
            <stop offset="1" stopColor="#61ffe0" />
          </linearGradient>
          <linearGradient id="caip-bars" x1="0" y1="1" x2=".75" y2=".2">
            <stop stopColor="#6176ff" />
            <stop offset="1" stopColor="#39d5ff" />
          </linearGradient>
        </defs>
        <g fill="url(#caip-bars)">
          <rect x="57" y="56" width="12" height="26" rx="3" />
          <rect x="72" y="45" width="12" height="33" rx="3" />
          <rect x="87" y="29" width="12" height="41" rx="3" />
          <path d="M50 83Q77 77 99 66Q81 87 50 83" />
        </g>
        <g className="home-flight">
          <circle cx="86" cy="11" r="8" fill="#83fce5" />
          <path fill="url(#caip-silk)" d="M47 31Q69 15 81 21C89 25 93 15 103 22Q100 28 95 27Q87 26 81 29Q83 23 72 24Q64 24 47 31" />
          <path className="home-cape" fill="url(#caip-silk)"
            d="M2 53C10 36 26 48 47 31Q65 23 77 25C62 33 48 75 40 77C22 79 23 48 2 53Z" />
        </g>
      </svg>
      <span><strong>CAIP</strong> Analytics</span>
    </a>
  );
}

function Navigation({ onLearnMore, onOpenFeedback }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef(null);
  const header = useRef(null);

  useEffect(() => {
    if (!expanded) return;
    const dismiss = (event) => {
      if (!header.current?.contains(event.target)) setExpanded(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [expanded]);

  return (
    <header className="home-header" ref={header} onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        setExpanded(false);
        toggle.current.focus();
      }
    }}>
      <div className="home-wrap home-header-inner">
        <Brand />
        <button
          type="button" className="home-nav-toggle" ref={toggle}
          aria-expanded={expanded} aria-controls="home-navigation"
          aria-label={expanded ? 'Close menu' : 'Open menu'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <X /> : <Menu />}
        </button>
        <nav id="home-navigation" aria-label="Main" data-open={expanded}
          onClick={() => setExpanded(false)}>
          <a href="#practice-tools">Practice tools</a>
          <a href="#caip-news">News</a>
          <button type="button" onClick={onLearnMore}>About CAIP</button>
          <button type="button" className="home-feedback" onClick={onOpenFeedback}>
            <MessageSquare size={16} /> Feedback
          </button>
        </nav>
        <SubscribeButton label="Monthly analysis" signupSource="home-header" className="home-mail" />
      </div>
    </header>
  );
}

function Footer({ onPlay, onOpenProcessing, onOpenTestimonial }) {
  return (
    <footer className="home-footer">
      <div className="home-wrap">
        <div className="home-partners">
          <span>Made in</span>
          <a href="https://www.rushcliffehealth.org" target="_blank" rel="noopener noreferrer">
            <img src={rushcliffeLogo} alt="Rushcliffe PCN" />
          </a>
          <a href="https://www.nottinghamwestpcn.co.uk" target="_blank" rel="noopener noreferrer">
            <img src={nottsWestLogo} alt="Nottingham West PCN" />
          </a>
        </div>
        <nav aria-label="More about CAIP">
          <button type="button" onClick={onOpenProcessing}>Data processing</button>
          <button type="button" onClick={onOpenTestimonial}><Heart size={15} /> Share a testimonial</button>
          <a href="https://www.linkedin.com/in/jason-gomez-02a280115/" target="_blank" rel="noopener noreferrer">LinkedIn</a>
          <button type="button" onClick={onPlay}><Gamepad2 size={17} /> Play Surgery Runner</button>
          <span>v{__APP_VERSION__}</span>
        </nav>
      </div>
    </footer>
  );
}

const motionQuery = '(prefers-reduced-motion: reduce)';

export default function HomePage({
  onLearnMore, onOpenFeedback, onPlay, onOpenProcessing, onOpenTestimonial, ...toolProps
}) {
  const [paused, setPaused] = useState(() => window.matchMedia(motionQuery).matches);
  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const update = () => setPaused(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return (
    <div id="caip-home" className="caip-home print:hidden" data-paused={paused}>
      <Navigation onLearnMore={onLearnMore} onOpenFeedback={onOpenFeedback} />
      <main>
        <HomeTiles {...toolProps} paused={paused} onToggleMotion={() => setPaused(value => !value)} />
        <HomeNewsSubscribe />
      </main>
      <Footer onPlay={onPlay} onOpenTestimonial={onOpenTestimonial} onOpenProcessing={onOpenProcessing} />
    </div>
  );
}
