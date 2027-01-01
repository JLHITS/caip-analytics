import { useEffect, useRef, useState } from 'react';
import { Gamepad2, Heart, Menu, MessageSquare, X } from 'lucide-react';
import AccountButton from '../account/AccountButton';
import SubscribeButton from '../ui/SubscribeButton';
import rushcliffeLogo from '../../assets/rushcliffe.png';
import nottsWestLogo from '../../assets/nottswest.png';
import Brand from './Brand';
import HeaderChase from './HeaderChase';

export function SiteHeader({ onLearnMore, onOpenFeedback, onPlay, onHome, chase = false }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef(null);
  const header = useRef(null);
  const runner = useRef(null);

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

  // Leave modified clicks to the browser, including links opened in a new tab.
  const navigate = (event) => {
    setExpanded(false);
    if (!onHome || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onHome(event.currentTarget.hash.slice(1));
  };
  const home = onHome ? '/' : '';

  return (
    <header className="home-header print:hidden" ref={header} onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        setExpanded(false);
        toggle.current.focus();
      }
    }}>
      <div className="home-wrap home-header-inner">
        <Brand href={onHome ? '/' : '#caip-home'} onNavigate={navigate} />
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
          <a href={home + '#practice-tools'} onClick={navigate}>Practice tools</a>
          <a href={home + '#caip-news'} onClick={navigate}>News</a>
          <button type="button" onClick={onLearnMore}>About CAIP</button>
          <button type="button" className="home-feedback" onClick={onOpenFeedback}>
            <MessageSquare size={16} /> Feedback
          </button>
          <AccountButton className="home-account" />
        </nav>
        <button type="button" className="home-runner" ref={runner} onClick={() => { setExpanded(false); onPlay?.(); }}
          aria-label="Play Surgery Runner 3D" title="Play Surgery Runner 3D">
          <Gamepad2 size={19} aria-hidden="true" /> <span>Surgery Runner 3D</span>
        </button>
        <SubscribeButton label="Monthly analysis" signupSource={onHome ? 'tool-header' : 'home-header'} className="home-mail" />
      </div>
      {chase && <HeaderChase button={runner} />}
    </header>
  );
}

export function SiteFooter({ onPlay, onOpenProcessing, onOpenTestimonial }) {
  return (
    <footer className="home-footer print:hidden">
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
          <button type="button" onClick={onPlay}><Gamepad2 size={17} /> Play Surgery Runner 3D</button>
          <span>v{__APP_VERSION__}</span>
        </nav>
      </div>
    </footer>
  );
}
