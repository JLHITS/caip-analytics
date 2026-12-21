import { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import GPRunnerGame, { GPManIcon } from './GPRunnerGame';

export default function SurgeryRunnerDialog({ onClose }) {
  const ref = useRef(null);

  // Open before the game measures its canvas. The native dialog also keeps
  // keyboard focus inside the game and returns it to the launch button.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog className="runner-dialog print:hidden" ref={ref} aria-labelledby="runner-title"
      onCancel={onClose} onClick={event => { if (event.target === ref.current) onClose(); }}>
      <div className="p-3 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 id="runner-title" className="flex items-center gap-3 font-bold text-lg tracking-tight">
            <GPManIcon size={26} /> Surgery Runner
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
      </div>
    </dialog>
  );
}
