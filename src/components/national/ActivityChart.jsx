import React, { useId, useRef, useState, useEffect } from 'react';
import { ChartLine, Table2 } from 'lucide-react';
import { CHART_MODES, chartValue, indexBase, lineSegments, number } from './dashboardMetrics';

const HEIGHT = 230;
const left = 46;
const top = 12;
const bottom = HEIGHT - 28;
const plotHeight = bottom - top;

function axisStep(max) {
  if (max <= 0) return 1;
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * power >= raw) * power;
}

function tickLabel(value) {
  return value.toLocaleString('en-GB', { notation: 'compact', maximumSignificantDigits: 3 });
}

function LinePlot({ months, series, digits, label }) {
  const id = useId();
  const container = useRef(null);
  const [width, setWidth] = useState(640);
  const [cursor, setCursor] = useState(null);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(entry.contentRect.width);
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  const last = months.length - 1;
  const plotWidth = width - left - 24;
  const step = axisStep(Math.max(0, ...series.flatMap(line => line.values).filter(Number.isFinite)));
  const x = index => left + (last ? index / last : 0.5) * plotWidth;
  const y = value => bottom - value / (step * 4) * plotHeight;
  const nearest = index => Math.min(last, Math.max(0, index));
  const active = nearest(cursor ?? last);
  const labelYear = last >= 12;
  const tickCount = Math.min(last, Math.max(1, Math.floor(plotWidth / (labelYear ? 64 : 42))));
  const labels = Array.from({ length: tickCount + 1 }, (_, i) => Math.round(i * last / (tickCount || 1)));
  const readout = series.map(line => ({
    ...line,
    text: Number.isFinite(line.values[active]) ? number(line.values[active], digits) : 'Unavailable',
  }));
  const moveCursor = event => {
    const at = event.clientX - container.current.getBoundingClientRect().left;
    setCursor(nearest(Math.round((at - left) / plotWidth * last)));
  };

  return (
    <div
      className="dc-plot"
      ref={container}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={active}
      aria-valuetext={[months[active], ...readout.map(line => line.label + ' ' + line.text)].join(', ')}
      tabIndex={0}
      onPointerMove={moveCursor}
      onPointerDown={moveCursor}
      onPointerLeave={event => { if (event.pointerType === 'mouse') setCursor(null); }}
      onFocus={() => setCursor(current => current ?? last)}
      onBlur={() => setCursor(null)}
      onKeyDown={event => {
        const keys = { ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1, ArrowUp: active + 1, Home: 0, End: last };
        if (event.key === 'Escape') setCursor(null);
        if (Object.hasOwn(keys, event.key)) {
          event.preventDefault();
          setCursor(nearest(keys[event.key]));
        }
      }}
    >
      <svg width="100%" height={HEIGHT} aria-hidden="true">
        {[0, 1, 2, 3, 4].map(tick => (
          <g key={tick}>
            <text x={left - 10} y={y(step * tick) + 4} textAnchor="end">{tickLabel(step * tick)}</text>
            <line x1={left} x2={left + plotWidth} y1={y(step * tick)} y2={y(step * tick)} stroke="#dde5f0" strokeDasharray={tick ? '3 4' : undefined} />
          </g>
        ))}
        {labels.map(i => (
          <text key={i} x={x(i)} y={HEIGHT - 5} textAnchor="middle">
            {months[i].slice(0, 3)}{labelYear && ' ’' + months[i].slice(-2)}
          </text>
        ))}
        {cursor !== null && <line x1={x(active)} x2={x(active)} y1={top} y2={bottom} stroke="#8192aa" strokeDasharray="4 3" />}
        {series.map(({ key, colour, values }) => (
          <g key={key}>
            <defs>
              <linearGradient id={id + key} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={colour} stopOpacity=".14" />
                <stop offset="100%" stopColor={colour} stopOpacity="0" />
              </linearGradient>
            </defs>
            {lineSegments(values, x, y).map(segment => {
              const path = 'M' + segment.map(p => p.x + ',' + p.y).join(' L');
              return (
                <g key={segment[0].index}>
                  <path d={path + ' V' + bottom + ' H' + segment[0].x + ' Z'} fill={`url(#${id + key})`} />
                  <path d={path} fill="none" stroke={colour} strokeWidth="2.6" strokeLinejoin="round" />
                  {segment.map(p => {
                    const highlighted = cursor !== null && active === p.index;
                    if (!highlighted && segment.length > 1 && last > 14 && p.index !== last) return null;
                    return <circle key={p.index} cx={p.x} cy={p.y} r={highlighted ? 5 : 3.4} fill="white" stroke={colour} strokeWidth="2.2" />;
                  })}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      {cursor !== null && (
        <div className="dc-tooltip" aria-hidden="true" style={{ left: Math.max(0, Math.min(width - 208, x(active) + (x(active) > width / 2 ? -220 : 12))) }}>
          <strong>{months[active]}</strong>
          {readout.map(line => (
            <div key={line.key}><i style={{ background: line.colour }} />{line.label}<b>{line.text === 'Unavailable' ? '—' : line.text}</b></div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ActivityChart({ title, lines, history, loading, coverage }) {
  const [mode, setMode] = useState(CHART_MODES[0]);
  const [table, setTable] = useState(false);
  const [hidden, setHidden] = useState([]);
  const digits = mode === 'Monthly' ? 0 : 1;
  const base = mode === 'Indexed' ? indexBase(history, lines.map(line => line.key)) : null;
  const series = lines.map(line => ({
    ...line, values: history.map(point => chartValue(point, line.key, mode, base)),
  }));
  const shown = series.filter(line => !hidden.includes(line.key));
  const months = history.map(p => p.month);
  const hasValues = shown.some(line => line.values.some(Number.isFinite));
  const range = months.length > 1 ? months[0] + ' – ' + months.at(-1) : months[0];
  return (
    <section className="dc-panel dc-activity" aria-label={title}>
      <div className="dc-panel-head">
        <div><h3>{title}</h3><p>{range}</p></div>
        <div className="dc-plot-controls">
          <select value={mode} aria-label="Chart units" onChange={event => setMode(event.target.value)}>
            {CHART_MODES.map(option => <option key={option} value={option}>{option === 'Per 1,000' ? 'Per 1,000 patients' : option}</option>)}
          </select>
          <button type="button" className="dc-icon-button" aria-label={table ? 'Show line chart' : 'Show data table'} title={table ? 'Show line chart' : 'Show data table'} onClick={() => setTable(!table)}>
            {table ? <ChartLine size={16} /> : <Table2 size={16} />}
          </button>
        </div>
      </div>
      <div className="dc-legend" role="group" aria-label="Visible series">
        {series.map(({ key, label, colour }) => {
          const visible = !hidden.includes(key);
          return (
            <button
              key={key} type="button" aria-pressed={visible}
              disabled={visible && shown.length === 1}
              onClick={() => setHidden(visible ? [...hidden, key] : hidden.filter(item => item !== key))}
            >
              <i style={{ background: colour }} />{label}
            </button>
          );
        })}
      </div>
      {loading ? <div role="status" className="dc-empty">Loading monthly figures…</div>
        : !hasValues ? <div className="dc-empty">{mode === 'Indexed' ? 'No common month with positive counts. Try another unit or date range.' : 'No figures for this selection and date range.'}</div>
        : table ? (
          <div className="dc-data-table" tabIndex={0} role="region" aria-label="Monthly data">
            <table>
              <caption className="sr-only">{title} · {mode}</caption>
              <thead><tr><th scope="col">Month</th>{shown.map(line => <th scope="col" key={line.key}>{line.label}</th>)}</tr></thead>
              <tbody>{months.map((month, i) => (
                <tr key={month}><th scope="row">{month}</th>{shown.map(line => <td key={line.key}>{number(line.values[i], digits)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        ) : <LinePlot series={shown} months={months} digits={digits} label={title + ' · ' + mode} />}
      {!loading && hasValues && (
        <p className="dc-caption">{months.length === 1
          ? 'Select a longer date range to compare months.'
          : base ? `100 = the activity in ${base.month} for each series. A value of 120 means 20% more activity.`
          : shown.some(line => line.values.some(value => value == null))
            ? 'Gaps indicate unavailable or incomplete figures.'
            : table ? 'Select a series to hide its column.'
              : 'Select a series to hide it. Use the arrow keys on the chart to read each month.'}</p>
      )}
      {!loading && hasValues && coverage && <p className="dc-caption dc-coverage">{coverage}</p>}
    </section>
  );
}
