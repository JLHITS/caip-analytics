import React, { useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { METRIC_SOURCES } from '../../constants/caipMetricSources';
import { number } from './dashboardMetrics';

export default function NationalBenchmarks({ section, point, rows, averages, onOpenMetric }) {
  const [expanded, setExpanded] = useState(false);
  const overview = section === 'overview';
  const hasPcn = !point.isPcnAggregate && point.pcnCode && averages;
  const visible = overview && !expanded ? rows.slice(0, 7) : rows;

  return (
    <section className="dc-panel dc-benchmarks" aria-label="National benchmarks">
      <div className="dc-panel-head">
        <div>
          <h3>National benchmarks</h3>
          <p>{point.month} · Compared with {point.isPcnAggregate ? 'PCNs' : 'practices'} in England reporting each measure</p>
        </div>
        <p className="dc-key"><i />Middle 50%<span />Median</p>
      </div>
      <div className="dc-benchmark-table" tabIndex={0} role="region" aria-label="National comparison table">
        <table>
          <thead>
            <tr>
              <th scope="col">Measure</th><th scope="col">{point.isPcnAggregate ? 'PCN' : 'Practice'}</th>
              {hasPcn && <th scope="col">PCN mean</th>}
              <th scope="col">National median</th><th scope="col">National percentile</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ key, label, digits, unit, position, midpoint, coverage }) => (
              <tr key={key}>
                <th scope="row">
                  <button type="button" onClick={() => onOpenMetric(key)} title={`View ${METRIC_SOURCES[key].label}`}>
                    {label} <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                  {coverage && <small>{coverage}</small>}
                </th>
                <td><strong>{number(point[key], digits, unit)}</strong></td>
                {hasPcn && <td data-label="PCN mean">{number(averages[key], digits, unit)}</td>}
                <td data-label="National median">{number(midpoint, digits, unit)}</td>
                <td data-label="Percentile">
                  {position == null ? '—' : (
                    <div className="dc-percentile">
                      <div aria-hidden="true"><i style={{ left: position + '%' }} /></div>
                      <b>{position}</b>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {overview && (
        <button type="button" className="dc-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show key measures' : `Show all ${rows.length} measures`} <ChevronDown size={15} />
        </button>
      )}
      <p className="dc-caption">
        Percentiles show the share of peers below this value. Higher is not always better. A dash means no comparable figure.
        {visible.some(row => row.coverage && row.completePeers) && ' Call and online figures with gaps are compared with PCNs where every practice reported.'}
        {(overview || section === 'appointments') && ' Daily percentages use the registered list size. Demand contacts include inbound calls and medical online requests.'}
      </p>
    </section>
  );
}
