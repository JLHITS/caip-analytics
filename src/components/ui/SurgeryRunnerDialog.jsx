import { Component, lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Gamepad2, X } from 'lucide-react';
import GPRunnerGame, { GPManIcon } from './GPRunnerGame';

// The 3D game brings three.js with it, so it only loads when someone plays.
const SurgeryRunner3D = lazy(() => import('../../games/surgery-runner-3d/ui/SurgeryRunner3D'));

/** If the 3D game cannot load or crashes, there is still a game to play. */
class GameBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="runner-fallback" role="alert">
        <p>Surgery Runner 3D could not load. Check your connection, or play the classic game.</p>
        <button type="button" onClick={this.props.onClassic}><Gamepad2 size={18} /> Play the classic game</button>
        <button type="button" onClick={this.props.onClose}>Close</button>
      </div>
    );
  }
}

export default function SurgeryRunnerDialog({ onClose }) {
  const ref = useRef(null);
  const [classic, setClassic] = useState(false);

  // Open before the game measures its canvas. The native dialog also keeps
  // keyboard focus inside the game and returns it to the launch button.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  if (!classic) {
    return (
      // In 3D, Escape pauses or steps back a screen, and a stray click on the
      // backdrop must not throw a level away.
      <dialog className="runner-dialog runner-dialog-3d print:hidden" ref={ref} aria-label="Surgery Runner 3D"
        onCancel={event => event.preventDefault()}
        onClose={() => { if (ref.current && !ref.current.open) onClose(); }}>
        <GameBoundary onClassic={() => setClassic(true)} onClose={onClose}>
          <Suspense fallback={<p className="runner-fallback" role="status">Opening the surgery…</p>}>
            <SurgeryRunner3D onClose={onClose} onClassic={() => setClassic(true)} />
          </Suspense>
        </GameBoundary>
      </dialog>
    );
  }

  return (
    <dialog className="runner-dialog print:hidden" ref={ref} aria-labelledby="runner-title"
      onCancel={onClose} onClick={event => { if (event.target === ref.current) onClose(); }}>
      <div className="p-3 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 id="runner-title" className="flex items-center gap-3 font-bold text-lg tracking-tight">
            <GPManIcon size={26} /> Surgery Runner Classic
          </h2>
          <button type="button" onClick={onClose} aria-label="Close Surgery Runner"
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-full">
            <X size={18} />
          </button>
        </div>
        <GPRunnerGame />
        <p className="mt-3 text-center text-xs text-slate-300">
          Press <strong className="text-teal-200">SPACE</strong> or tap to jump · clear a full day's work for a (measly) bonus
        </p>
        <button type="button" onClick={() => setClassic(false)}
          className="mt-3 mx-auto flex items-center gap-2 text-sm font-semibold text-teal-200 hover:text-white px-3 py-2 rounded-lg hover:bg-white/10">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Surgery Runner 3D
        </button>
      </div>
    </dialog>
  );
}
