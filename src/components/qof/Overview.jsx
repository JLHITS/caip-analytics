import { useEffect, useState } from 'react';
import { ArrowRight, CalendarClock, FileSpreadsheet, SearchCheck, TrendingUp } from 'lucide-react';
import { AREAS, QOF_YEAR, VISITS } from '../../utils/qof/rules';
import { nextSteps, patientRange } from '../../utils/qof/model';
import { comparePace } from '../../utils/qof/pace';
import { FocusPanel } from './Focus';
import { BasisTag, Panel } from './parts';
import { count, day, money, percent, plural, points } from './format';

function Headline({ model }) {
  const { totals } = model;
  const share = (totals.value / totals.maximumValue) * 100;
  const own = model.basisCounts.yours > 0;
  const lead = own ? 'Worth to your practice on your figures so far'
    : model.hasPublished ? 'Worth to your practice if you repeat last year’s results' : 'Worth to a practice like yours at the England average';
  return (
    <section className="dc-panel dc-position qof-headline" aria-labelledby="qof-headline">
      <h3 id="qof-headline">{lead}</h3>
      <strong className="qof-hero">{money(totals.value)}</strong>
      <div className="qof-headline-bar" role="img" aria-label={`${money(totals.value)} of a possible ${money(totals.maximumValue)}, ${percent(share, 0)}`}>
        <span style={{ width: `${share}%` }} />
      </div>
      <dl>
        <div><dt>Points</dt><dd>{points(totals.points)} <small>of {totals.maximumPoints}</small></dd></div>
        <div><dt>Still available</dt><dd>{money(totals.gapValue)}</dd></div>
        <div><dt>Most it could be</dt><dd>{money(totals.maximumValue)}</dd></div>
      </dl>
    </section>
  );
}

function Areas({ model, open }) {
  const [onlyGaps, setOnlyGaps] = useState(false);
  const rows = Object.values(model.areas)
    .filter((row) => !onlyGaps || row.gapValue > 0.5)
    .sort((a, b) => (onlyGaps ? b.gapValue - a.gapValue : b.maximumValue - a.maximumValue));
  const largest = Math.max(1, ...rows.map((row) => (onlyGaps ? row.gapValue : row.maximumValue)));
  return (
    <Panel title="Where the money is" note="Choose an area to see its indicators."
      action={<label className="qof-check"><input type="checkbox" checked={onlyGaps} onChange={(event) => setOnlyGaps(event.target.checked)} /> Only what’s left to earn</label>}>
      <div className="qof-key" aria-hidden="true">
        {!onlyGaps && <span><i data-key="earned" /> Earned</span>}
        <span><i data-key="left" /> Still available</span>
      </div>
      <ul className="qof-areas">
        {rows.map((row) => (
          <li key={row.key}>
            <button type="button" onClick={() => open('achievement', { area: row.key })}
              aria-label={`${row.name}: ${money(row.value)} earned, ${money(row.gapValue)} still available`}
              title={`${row.name}: ${money(row.value)} earned, ${money(row.gapValue)} still available`}>
              <span className="qof-area-name">{row.name}</span>
              <span className="qof-area-bar" aria-hidden="true">
                {!onlyGaps && row.value > 0 && <i data-key="earned" style={{ width: `${(row.value / largest) * 100}%` }} />}
                {row.gapValue > 0.5 && <i data-key="left" style={{ width: `${(row.gapValue / largest) * 100}%` }} />}
              </span>
              <span className="qof-area-value">{row.gapValue > 0.5 ? money(row.gapValue) : row.maximumValue > 0.5 ? 'Full points' : 'No patients'}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function StartHere({ model, open }) {
  const { rows, quick } = nextSteps(model);
  return (
    <Panel title="Start here" note={quick ? 'Small groups of patients that would bring in the most for each person seen.' : 'The patients who would bring in the most from here.'}
      action={quick && <button type="button" className="dc-link" onClick={() => open('achievement', { show: 'quick' })}>All quick wins <ArrowRight size={14} aria-hidden="true" /></button>}>
      {rows.length === 0 ? <p className="qof-empty">There’s nothing left to earn on the figures shown. Keep it up.</p> : (
        <ol className="qof-wins">
          {rows.map((row) => (
            <li key={row.code}>
              <span className="qof-wins-count"><strong>{count(row.toFull)}</strong> more {Math.round(row.toFull) === 1 ? 'patient' : 'patients'}</span>
              <div>
                <h4>{row.title} <small>{AREAS[row.area].short} <BasisTag basis={row.basis} /></small></h4>
                <p>{row.tip}</p>
              </div>
              <span className="qof-wins-value"><strong>{money(row.gapValue)}</strong><button type="button" className="dc-link" onClick={() => open('achievement', { code: row.code })}>{row.code}</button></span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Visits({ model, open }) {
  const rows = VISITS.map((visit) => {
    const gaps = visit.codes.map((code) => model.byCode.get(code)).filter((row) => row.gapValue > 0.5 && row.toFull);
    return { ...visit, gaps, value: gaps.reduce((sum, row) => sum + row.gapValue, 0), ...patientRange(gaps, visit.apart) };
  }).filter((visit) => visit.gaps.length > 0).sort((a, b) => b.value - a.value);
  if (rows.length === 0) return null;
  return (
    <Panel title="One visit, several gaps closed" note="People often count towards more than one indicator, so the real number falls inside the range.">
      <ul className="qof-visits">
        {rows.map((visit) => (
          <li key={visit.id}>
            <div><h4>{visit.title}</h4><p>{visit.summary}</p></div>
            <dl>
              <div><dt>Patients</dt><dd>{visit.least === visit.most ? count(visit.least) : `${count(visit.least)} to ${count(visit.most)}`}</dd></div>
              <div><dt>Worth</dt><dd>{money(visit.value)}</dd></div>
            </dl>
            <p className="qof-codes">{visit.gaps.map((row) => (
              <button type="button" key={row.code} className="dc-link" title={row.title} onClick={() => open('achievement', { code: row.code })}>{row.code}</button>
            ))}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Snapshots({ snapshots }) {
  const [active, setActive] = useState(null);
  const width = 560;
  const height = 150;
  const start = Date.parse(snapshots[0].at);
  const range = Math.max(1, Date.parse(snapshots.at(-1).at) - start);
  const top = Math.max(...snapshots.map((item) => item.of || item.points), 1);
  const place = (item) => [
    12 + ((Date.parse(item.at) - start) / range) * (width - 24),
    height - 26 - (item.points / top) * (height - 50),
  ];
  const spots = snapshots.map(place);
  const shown = active ?? snapshots.length - 1;
  return (
    <figure className="qof-progress">
      <figcaption>{day(snapshots[shown].at)}: <strong>{points(snapshots[shown].points)} points</strong> of the {points(snapshots[shown].of)} in that report</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Points at each report: ${snapshots.map((item) => `${day(item.at)} ${points(item.points)}`).join(', ')}`}>
        <line x1="0" x2={width} y1={height - 26} y2={height - 26} className="qof-axis" />
        <polyline points={spots.map((spot) => spot.join(',')).join(' ')} className="qof-line" />
        {spots.map(([x, y], position) => (
          <g key={snapshots[position].at} onMouseEnter={() => setActive(position)} onMouseLeave={() => setActive(null)}>
            <circle cx={x} cy={y} r="14" fill="transparent" />
            <circle cx={x} cy={y} r={position === shown ? 6 : 4.5} className="qof-spot" />
          </g>
        ))}
        <text x="0" y={height - 7}>{day(snapshots[0].at)}</text>
        <text x={width} y={height - 7} textAnchor="end">{day(snapshots.at(-1).at)}</text>
      </svg>
    </figure>
  );
}

const VERDICTS = {
  ahead: ['Ahead of last year', 'more points than you’d usually have by now'],
  on: ['On track', 'about where you’d usually be by now'],
  behind: ['Behind last year', 'fewer points than you’d usually have by now'],
};

function Progress({ model, record, today, open, onAdd }) {
  const pace = comparePace(model, today);
  if (pace.rows.length === 0) {
    return (
      <Panel title="Are you on track?" className="qof-invite">
        <p>Add a QOF report from your clinical system to compare today with where you’d normally be at this point in the year.</p>
        <button type="button" className="qof-button" onClick={onAdd}><FileSpreadsheet size={16} aria-hidden="true" /> Add your figures</button>
      </Panel>
    );
  }
  const [title, text] = VERDICTS[pace.verdict];
  const { headline, sheet, today: scoredToday } = record.upload || {};
  // SystmOne's two sheets score the same day differently, so only like is compared with like.
  const asIfToday = (item) => item?.sheet === 'today';
  const latest = record.snapshots.at(-1);
  const snapshots = record.snapshots.filter((item) => asIfToday(item) === asIfToday(latest));
  const previous = snapshots.at(-2);
  const moves = previous && latest ? Object.keys(latest.results || {})
    .filter((code) => Number.isFinite(previous.results?.[code]))
    .map((code) => ({ code, from: previous.results[code], to: latest.results[code], change: latest.results[code] - previous.results[code] }))
    .filter((item) => Math.abs(item.change) >= 0.5)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 4) : [];
  const off = headline && record.upload.indicators ? latest?.points - headline.points : 0;
  return (
    <Panel title="Are you on track?" note={`${sheet === 'today' ? 'Compared with last year’s finish, because this sheet scores you as if the year ended today.' : 'Compared with last year’s finish at the same stage.'} ${plural(pace.rows.length, 'indicator')} in your report.`}>
      <p className="qof-verdict" data-verdict={pace.verdict}>
        <TrendingUp size={18} aria-hidden="true" /> <strong>{title}</strong>
        <span>{pace.verdict === 'on' ? text : `${points(Math.abs(pace.difference))} ${text}`}</span>
      </p>
      {sheet === 'yearEnd' && headline && scoredToday && (
        <p className="qof-moves">SystmOne scores you at {points(scoredToday.points)} points today. That becomes {points(headline.points)} on 31 March if nothing more is recorded.</p>
      )}
      {snapshots.length > 1 && <Snapshots snapshots={snapshots} />}
      {moves.length > 0 && (
        <p className="qof-moves">Since your last report: {moves.map((item) => (
          <span key={item.code}><button type="button" className="dc-link" onClick={() => open('achievement', { code: item.code })}>{item.code}</button> {percent(item.from)} to {percent(item.to)}</span>
        ))}</p>
      )}
      {pace.behind.length > 0 && (
        <table className="qof-table">
          <caption className="sr-only">Indicators furthest behind</caption>
          <thead><tr><th scope="col">Furthest behind</th><th scope="col">Now</th><th scope="col">Usual by now</th><th scope="col">Last year’s finish</th></tr></thead>
          <tbody>
            {pace.behind.slice(0, 5).map((row) => (
              <tr key={row.code}>
                <th scope="row"><button type="button" className="dc-link" onClick={() => open('achievement', { code: row.code })}>{row.code}</button> {row.title}</th>
                <td data-label="Now">{percent(row.percentage, 0)}</td><td data-label="Usual by now">{percent(row.expectedPercentage, 0)}</td>
                <td data-label="Last year’s finish">{percent(row.finish, 0)}{row.finishIsEngland && ' (England)'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {headline && Math.abs(off) >= 1 && (
        <p className="dc-caption">Your clinical system’s report says {points(headline.points)} points. We make it {points(latest.points)}. Its total can include points this tool scores differently, such as the vaccination improvement route, or indicators missing from the file.</p>
      )}
    </Panel>
  );
}

export default function Overview(props) {
  const { model, prevalence, position, focus, target, open } = props;
  useEffect(() => {
    if (!target?.focus) return;
    const panel = document.querySelector('[data-focus]');
    panel?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    panel?.querySelector('.qof-focus-first')?.focus({ preventScroll: true });
  }, [target]);
  const paid = prevalence.rows.filter((row) => row.pays && !row.subsetOf && row.missing > 0).sort((a, b) => b.value - a.value);
  return (
    <div className="dc-dashboard">
      <div className="qof-top">
        <Headline model={model} />
        <div className="qof-side">
          <button type="button" className="dc-tile" onClick={() => open('prevalence')}>
            <span className="dc-tile-label"><span><SearchCheck size={16} aria-hidden="true" /></span> May be missing from registers</span>
            <span className="dc-tile-figure"><strong>{prevalence.known ? plural(prevalence.missing, 'patient') : 'Not known yet'}</strong></span>
            <span className="dc-tile-foot">{!prevalence.known ? 'Add your register sizes to compare them with England.' : paid.length > 0 ? `Finding them could add ${money(prevalence.value)} a year. Look first at: ${paid[0].name}.` : 'Your registers are as big as you’d expect, or bigger.'}</span>
          </button>
          <div className="dc-tile">
            <span className="dc-tile-label"><span><CalendarClock size={16} aria-hidden="true" /></span> Until QOF closes</span>
            <span className="dc-tile-figure"><strong>{position.isToolYear ? plural(position.weeksLeft, 'week') : 'Closed'}</strong></span>
            <span className="dc-tile-foot">{position.isToolYear && `${plural(position.daysLeft, 'day')} left. `}Scored on {QOF_YEAR.closes}.</span>
          </div>
        </div>
      </div>
      {focus ? <FocusPanel focus={focus} open={open} /> : <StartHere {...props} />}
      <div className="dc-pair">
        <Areas {...props} />
        <div className="qof-stack"><Progress {...props} /><Visits {...props} /></div>
      </div>
    </div>
  );
}
