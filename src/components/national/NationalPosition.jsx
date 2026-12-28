import React, { useMemo, useState } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { distribution, measures, number } from './dashboardMetrics';

function ordinal(value) {
  const suffix = new Intl.PluralRules('en-GB', { type: 'ordinal' }).select(value);
  return value + ({ one: 'st', two: 'nd', few: 'rd' }[suffix] || 'th');
}

function Histogram({ row, value, entity }) {
  const [hover, setHover] = useState(null);
  const { digits, unit, midpoint, sorted, position } = row;
  const { bins, step } = useMemo(() => distribution(sorted, digits), [sorted, digits]);
  const format = n => number(n, digits, unit);
  const high = Math.max(...bins);
  const last = bins.length - 1;
  const location = v => Math.min(v / step, last + 0.5) / bins.length * 100 + '%';
  const selected = Math.min(Math.floor(value / step), last);
  const readout = hover ?? selected;
  const start = readout * step;
  const range = readout === last ? format(start) + '+' : format(start) + ' to <' + format(start + step);
  return (
    <>
      <div className="dc-position-value">
        <strong>{format(value)}</strong>
        <span>{ordinal(position)} percentile</span>
      </div>
      <div className="dc-histogram" role="img"
        aria-label={`${entity} at ${format(value)}, ${ordinal(position)} national percentile. Median ${format(midpoint)}. ${number(bins[selected])} of ${number(sorted.length)} peers in the same band.`}
        onPointerLeave={() => setHover(null)}
      >
        {bins.map((count, i) => (
          <div key={i} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
            <i className={i === selected ? 'dc-highlight' : ''} style={{ height: count / high * 100 + '%' }} />
          </div>
        ))}
        <span className="dc-marker-median" style={{ left: location(midpoint) }} />
        <span className="dc-marker-value" style={{ left: location(value) }} />
      </div>
      <div className="dc-histogram-axis" aria-hidden="true">
        <span>0{unit}</span><span>{format(bins.length / 2 * step)}</span><span>{format(last * step)}+</span>
      </div>
      <div className="dc-position-key">
        <span>{entity} <b>{format(value)}</b></span><span>Median <b>{format(midpoint)}</b></span>
      </div>
      <p>{number(bins[readout])} of {number(sorted.length)} {entity === 'PCN' ? 'PCNs' : 'practices'} in the {range} band</p>
      {row.coverage && <p>Your figure covers {row.coverage}.{row.completePeers && ' Peers are PCNs where every practice reported.'}</p>}
    </>
  );
}

export default function NationalPosition({ point, rows }) {
  const [metric, setMetric] = useState(measures[0][0]);
  const current = rows.find(row => row.key === metric);
  return (
    <section className="dc-panel dc-position" aria-label="National position">
      <div className="dc-panel-head">
        <h3><ChartNoAxesColumn size={19} aria-hidden="true" />National position</h3>
        <span>{point.month}</span>
      </div>
      <select aria-label="National position measure" value={metric} onChange={event => setMetric(event.target.value)}>
        {rows.map(row => <option key={row.key} value={row.key}>{row.label}</option>)}
      </select>
      {current.position == null
        ? <p className="dc-empty">No comparison available. Choose another measure.</p>
        : <Histogram key={metric} row={current} value={point[metric]} entity={point.isPcnAggregate ? 'PCN' : 'Practice'} />}
    </section>
  );
}
