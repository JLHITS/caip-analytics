import { useEffect, useRef, useState } from 'react';
import { HEROES } from '../../games/surgery-runner-3d/engine/heroes';
import Face from '../../games/surgery-runner-3d/ui/Face';

// Seconds. Rare enough to be a surprise, and over in under five.
const FIRST = [10, 20];
const AGAIN = [75, 170];
const LEAD = 0.3;
const SPEED = 205; // pixels a second

const between = ([a, b]) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const eyes = (y) => (
  <>
    <circle cx="16" cy={y} r="4" fill="#fff" />
    <circle cx="26" cy={y} r="4" fill="#fff" />
    <circle cx="17.4" cy={y + 0.6} r="2" fill="#14233f" />
    <circle cx="27.4" cy={y + 0.6} r="2" fill="#14233f" />
    <path d={`M11 ${y - 6} L19 ${y - 3} M31 ${y - 6} L23 ${y - 3}`} stroke="#14233f" strokeWidth="2.4" strokeLinecap="round" />
  </>
);

/** Three of the game's villains, small enough to run along a border. */
const VILLAINS = {
  germ: (
    <>
      <path d="M21 1v8M7 7l6 6M35 7l-6 6M2 21h7M40 21h-7M7 35l6-6M35 35l-6-6" stroke="#4c9a3a" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="21" cy="21" r="14" fill="#74cc55" />
      {eyes(19)}
      <path d="M15 28 Q21 24 27 28" stroke="#14233f" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
  phone: (
    <>
      <path d="M9 17 H33 L38 37 H4 Z" fill="#e2434d" strokeLinejoin="round" stroke="#e2434d" strokeWidth="3" />
      <path d="M5 13 C5 3 37 3 37 13 L37 16 H29 V11 H13 V16 H5 Z" fill="#b92c38" />
      {eyes(24)}
      <path d="M15 34 Q21 30 27 34" stroke="#14233f" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
  letter: (
    <>
      <rect x="2" y="8" width="38" height="28" rx="3" fill="#fff6e2" />
      <path d="M3 10 L21 22 L39 10" stroke="#d3b98a" strokeWidth="2.4" fill="none" />
      {eyes(22)}
      <path d="M15 32 Q21 28 27 32" stroke="#14233f" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
};

/**
 * Now and then, someone from the game chases a villain along the bottom of
 * the header and into the game button. Decoration only: it never takes a
 * click, never speaks to a screen reader, and stays away for reduced motion.
 */
export default function HeaderChase({ button }) {
  const strip = useRef(null);
  const [run, setRun] = useState(null);

  useEffect(() => {
    if (run) return undefined;
    const clear = () => {
      const header = strip.current?.parentElement;
      return (
        !document.hidden &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        !document.querySelector('[role="dialog"], dialog[open]') &&
        !header?.querySelector('[aria-expanded="true"]') &&
        header?.getBoundingClientRect().bottom > 30
      );
    };
    let timer;
    const wait = (range) => {
      timer = setTimeout(() => {
        if (!clear()) {
          wait(FIRST);
          return;
        }
        const from = strip.current.getBoundingClientRect().left;
        const to = Math.max(60, Math.round(button.current.getBoundingClientRect().left - from + 4));
        setRun({
          hero: pick(HEROES),
          villain: pick(Object.keys(VILLAINS)),
          to,
          seconds: Math.min(4.2, Math.max(1.8, to / SPEED)),
        });
      }, between(range) * 1000);
    };
    wait(strip.current.dataset.seen ? AGAIN : FIRST);
    return () => clearTimeout(timer);
  }, [run, button]);

  const caught = (event) => {
    if (event.animationName !== 'caip-chase') return;
    strip.current.dataset.seen = 'true';
    button.current?.animate?.(
      [{ transform: 'none' }, { transform: 'rotate(-2deg) scale(1.04)' }, { transform: 'rotate(1.5deg)' }, { transform: 'none' }],
      { duration: 420, easing: 'ease-out' },
    );
    setRun(null);
  };

  return (
    <div className="home-chase" ref={strip} aria-hidden="true">
      {run && (
        <div style={{ '--to': `${run.to}px`, '--time': `${run.seconds}s` }}>
          <span className="home-chase-villain">
            <i><svg viewBox="0 0 42 42">{VILLAINS[run.villain]}</svg></i>
          </span>
          <span
            className="home-chase-hero"
            style={{ animationDelay: `${LEAD}s`, '--legs': run.hero.trousers, '--shoes': run.hero.shoes }}
            onAnimationEnd={caught}
          >
            <i><Face hero={run.hero} /><b /><b /></i>
          </span>
        </div>
      )}
    </div>
  );
}
