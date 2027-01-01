import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ChevronDown, ChevronUp, Minus, Plus, TriangleAlert } from 'lucide-react';
import './report-information.css';

const tones = [
  ['in', 'Green', 'Patients must be in this report'],
  ['out', 'Red', 'Patients must not be in this report'],
  ['any', 'Blue', 'Patients can be in any one of these reports'],
];
const BASE = 12; // px at 100%. Every length in the diagram is in em, so zooming changes this alone.
const zoomLimits = [0.3, 1.6];
const PAPER = [1040, 590]; // px left for the diagram on A4 landscape, under its title and key
const clamp = value => Math.min(zoomLimits[1], Math.max(zoomLimits[0], value));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

/** Each block's place in the diagram. A report joined twice is drawn twice, as in SystmOne. */
function places({ blocks, roots }) {
  const all = [];
  const visit = (index, path) => {
    all.push(path);
    blocks[index].joins.forEach((join, i) => visit(join.to, `${path}.${i}`));
  };
  roots.forEach(root => visit(root, String(root)));
  return all;
}

const toggled = (set, key) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

function Line({ line }) {
  const [open, setOpen] = useState(false);
  return (
    <li data-todo={line.todo || undefined}>
      {line.text}
      {line.codes && (
        <button type="button" className="ri-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide codes' : `Show ${line.codes.length} ${line.codes.length === 1 ? 'code' : 'codes'}`}
        </button>
      )}
      {open && (
        <ul className="ri-codes">
          {line.codes.map(([code, term]) => <li key={code}>{term ? `${term} (${code})` : code}</li>)}
        </ul>
      )}
      {line.note && <small>{line.note}</small>}
    </li>
  );
}

function Block({ index, path, tone = 'root', view }) {
  const { blocks, open, shown, toggleJoin, toggleInfo } = view;
  const { title, folder, lines, joins, glue } = blocks[index];
  const info = shown.has(path);
  const visible = joins.map((join, i) => ({ ...join, path: `${path}.${i}` })).filter(join => open.has(join.path));
  return (
    <div className="ri-node">
      <section className="ri-block" data-tone={tone} data-place={path} aria-label={title}>
        <header>
          <div>
            <h3>{title}</h3>
            <p>{folder}</p>
          </div>
          <button type="button" aria-expanded={info} onClick={() => toggleInfo(path)}
            aria-label={`${info ? 'Hide' : 'Show'} information for ${title}`}>
            {info ? <ChevronUp /> : <ChevronDown />}
          </button>
        </header>
        {info && <ul className="ri-lines">{lines.map((line, i) => <Line key={i} line={line} />)}</ul>}
      </section>
      {joins.length > 0 && (
        <ol className="ri-joins">
          {joins.map((join, i) => {
            const at = `${path}.${i}`;
            const expanded = open.has(at);
            return (
              <li key={at}>
                {i > 0 && <span className="ri-glue">{glue}</span>}
                <span className="ri-join" data-tone={join.tone} data-join={at}>
                  {join.label}
                  <button type="button" aria-expanded={expanded} onClick={() => toggleJoin(at)}
                    aria-label={`${expanded ? 'Hide' : 'Show'} joined report ${blocks[join.to].title}`}>
                    {expanded ? <Minus /> : <Plus />}
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {visible.length > 0 && (
        <div className="ri-children">
          {visible.map(join => <Block key={join.path} index={join.to} path={join.path} tone={join.tone} view={view} />)}
        </div>
      )}
    </div>
  );
}

/** Lines from each join to the report it opens, measured from where the browser put the blocks. */
function measure(canvas) {
  const origin = canvas.getBoundingClientRect();
  const groups = new Map();
  for (const join of canvas.querySelectorAll('[data-join]')) {
    const block = canvas.querySelector(`[data-place="${join.dataset.join}"]`);
    if (!block) continue;
    const from = join.getBoundingClientRect(), to = block.getBoundingClientRect();
    const parent = join.dataset.join.replace(/\.\d+$/, '');
    groups.set(parent, [...(groups.get(parent) || []), {
      key: join.dataset.join, tone: join.dataset.tone,
      x1: from.right - origin.left, y1: from.top + from.height / 2 - origin.top,
      x2: to.left - origin.left, y2: to.top + to.height / 2 - origin.top,
    }]);
  }
  // Stagger the upright parts so that the lines of one report never cross.
  return [...groups.values()].flatMap(lines => lines.map(({ key, tone, x1, y1, x2, y2 }, i) => {
    const rank = y2 < y1 ? i : lines.length - 1 - i;
    const middle = x1 + (x2 - x1) * (rank + 1) / (lines.length + 1);
    return { key, tone, d: `M${x1} ${y1}H${middle}V${y2}H${x2}` };
  }));
}

export default function ReportInformation({ title, structure, incomplete, onClose }) {
  const dialog = useRef(null), viewport = useRef(null), canvas = useRef(null);
  const every = useMemo(() => places(structure), [structure]);
  const [open, setOpen] = useState(() => new Set(every));
  const [shown, setShown] = useState(() => new Set(every));
  const [zoom, setZoom] = useState(1);
  const [links, setLinks] = useState([]);
  const allOpen = every.every(path => open.has(path));
  const allShown = every.every(path => shown.has(path));

  const fit = useCallback((width, height, smallest = zoomLimits[0]) => {
    const box = canvas.current.getBoundingClientRect();
    const scale = parseFloat(getComputedStyle(canvas.current).fontSize) / BASE;
    if (!box.width || !scale) return;
    setZoom(Math.min(1, Math.max(smallest, Math.floor(Math.min(width / box.width, height / box.height) * scale * 50) / 50)));
  }, []);
  const fitWindow = smallest => fit(viewport.current.clientWidth, viewport.current.clientHeight, smallest);

  useEffect(() => {
    const window = dialog.current, view = viewport.current;
    window.showModal();
    // Open on the whole diagram where it stays readable, otherwise on the first report.
    const frame = requestAnimationFrame(async () => {
      fit(view.clientWidth, view.clientHeight, 0.75);
      await nextFrame();
      view.scrollTop = (view.scrollHeight - view.clientHeight) / 2;
    });
    return () => { cancelAnimationFrame(frame); window.close(); };
  }, [fit]);

  // Observing a block reports its size once straight away, so every change to the diagram is measured.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setLinks(measure(canvas.current)));
    observer.observe(canvas.current);
    canvas.current.querySelectorAll('[data-place]').forEach(block => observer.observe(block));
    return () => observer.disconnect();
  }, [open, shown, zoom]);

  // One landscape page, whether printed from the button or with Ctrl+P. The lines are redrawn here
  // because the browser does not wait for the observer before it prints.
  useEffect(() => {
    let before;
    const shrink = () => {
      before = parseFloat(canvas.current.style.fontSize) / BASE;
      flushSync(() => fit(...PAPER));
      flushSync(() => setLinks(measure(canvas.current)));
    };
    const restore = () => setZoom(before);
    window.addEventListener('beforeprint', shrink);
    window.addEventListener('afterprint', restore);
    return () => { window.removeEventListener('beforeprint', shrink); window.removeEventListener('afterprint', restore); };
  }, [fit]);

  const view = {
    blocks: structure.blocks, open, shown,
    toggleJoin: path => setOpen(set => toggled(set, path)),
    toggleInfo: path => setShown(set => toggled(set, path)),
  };
  return createPortal(
    <dialog className="ri-window" ref={dialog} aria-labelledby="ri-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      {/* A named page does nothing for an open dialog, so the page is turned for as long as this is open. */}
      <style>{'@page { size: A4 landscape; margin: 10mm; }'}</style>
      <h2 id="ri-title">Report Information: {title}</h2>
      <div className="ri-toolbar">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" onClick={() => setOpen(new Set(allOpen ? [] : every))}>{allOpen ? 'Collapse' : 'Expand'} All Joins</button>
        <button type="button" onClick={() => setShown(new Set(allShown ? [] : every))}>Toggle All Information</button>
        <button type="button" onClick={() => window.print()}>Print Diagram</button>
        <div className="ri-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(clamp(zoom - 0.1))}><Minus /></button>
          <output>{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(clamp(zoom + 0.1))}><Plus /></button>
          <button type="button" onClick={() => fitWindow()}>Fit</button>
        </div>
      </div>
      <ul className="ri-key" aria-label="Colour key">
        {tones.map(([tone, colour, meaning]) => <li key={tone} data-tone={tone}><strong>{colour}</strong> {meaning}</li>)}
      </ul>
      {incomplete && <p className="ri-warning"><TriangleAlert /> Incomplete draft. Blocks marked PLACEHOLDER still need their codes adding in SystmOne.</p>}
      <div className="ri-view" ref={viewport} tabIndex={0} role="region" aria-label="Report diagram">
        <div className="ri-canvas" ref={canvas} style={{ fontSize: BASE * zoom }}>
          <svg className="ri-links" aria-hidden="true">
            {links.map(({ key, tone, d }) => <path key={key} data-tone={tone} d={d} />)}
          </svg>
          {structure.roots.map(root => <Block key={root} index={root} path={String(root)} view={view} />)}
        </div>
      </div>
      <p className="ri-foot">CAIP preview, drawn from the finished report definitions. Wording can differ slightly in SystmOne. Patient counts appear there once the report has been run.</p>
    </dialog>,
    document.body,
  );
}
