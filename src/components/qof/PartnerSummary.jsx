import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AREAS, QOF_YEAR } from '../../utils/qof/rules';
import { FOCUS_GROUPS, topFocus } from '../../utils/qof/focus';
import { nextSteps } from '../../utils/qof/model';
import { balancingPayment, estimateAspiration } from '../../utils/qof/income';
import { comparePace } from '../../utils/qof/pace';
import { count, day, money, percent, points } from './format';

const PACE = { ahead: 'Ahead', on: 'On track', behind: 'Behind' };

/** One A4 page for a partners' meeting. It exists only while the print window is open. */
export default function PartnerSummary({ model, prevalence, record, position, focus, today, onDone }) {
  useEffect(() => {
    const title = document.title;
    document.title = `QOF ${QOF_YEAR.id} summary ${model.practice.odsCode}`;
    document.body.classList.add('qof-printing');
    let finished = false;
    const finish = () => { if (!finished) { finished = true; onDone(); } };
    window.addEventListener('afterprint', finish);
    // Two frames, so the page has been laid out before the browser captures it.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', finish);
      document.body.classList.remove('qof-printing');
      document.title = title;
    };
    // The page is captured once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { totals, practice } = model;
  const estimate = estimateAspiration(model);
  const monthly = record.aspirationMonthly ?? estimate?.monthly;
  const { balance } = balancingPayment(totals.value, (monthly || 0) * 12);
  const pace = comparePace(model, today);
  const actions = focus?.first ? topFocus(focus, 6) : nextSteps(model, 6).rows;
  const missing = prevalence.rows.filter((row) => row.pays && !row.subsetOf && row.missing > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const basis = model.basisCounts.yours > 0 ? `${model.basisCounts.yours === model.indicators.length ? 'All' : `${count(model.basisCounts.yours)} of ${count(model.indicators.length)}`} results come from the practice’s own figures${record.upload ? ` (${day(record.upload.at)})` : ''}.${model.basisCounts.yours === model.indicators.length ? '' : ` The rest are published ${model.index.years.at(-1).label} results.`}${record.upload?.sheet === 'yearEnd' ? ' They show the position on 31 March if nothing more is recorded.' : ''}`
    : model.hasPublished ? `Based on published ${model.index.years.at(-1).label} results, scored with ${QOF_YEAR.label} rules.` : 'Based on England averages, as no results are published for this practice.';

  return createPortal((
    <article className="qof-paper">
      <header>
        <div><h1>{practice.name}</h1><p>{[practice.odsCode, `${count(model.listSize)} patients`, practice.pcnName].filter(Boolean).join(' · ')}</p></div>
        <div><strong>QOF {QOF_YEAR.label}</strong><p>{day(today)}</p></div>
      </header>
      <section className="qof-paper-totals">
        <div><span>Worth now</span><strong>{money(totals.value)}</strong><small>{points(totals.points)} of {totals.maximumPoints} points</small></div>
        <div><span>Still available</span><strong>{money(totals.gapValue)}</strong><small>of {money(totals.maximumValue)}</small></div>
        <div><span>{balance >= 0 ? 'Final payment' : 'To pay back'}</span><strong>{monthly ? money(Math.abs(balance)) : '–'}</strong><small>{monthly ? `${balance < 0 && model.usesOwnFigures && position.daysLeft > 0 ? 'on figures so far, ' : ''}after ${money(monthly)} a month${record.aspirationMonthly === null ? ' (estimate)' : ''}` : 'no monthly payment known'}</small></div>
        <div><span>{pace.rows.length > 0 ? 'Compared with last year' : 'Time left'}</span><strong>{pace.rows.length > 0 ? PACE[pace.verdict] : `${count(position.weeksLeft)} weeks`}</strong><small>{count(position.daysLeft)} days to 31 March</small></div>
      </section>
      <section>
        <h2>Do first</h2>
        {actions.length === 0 ? <p>There is nothing left to earn on these figures.</p> : (
          <table><thead><tr><th>Indicator</th><th>Now</th><th>Patients to full points</th><th>Worth</th></tr></thead>
            <tbody>{actions.map((row) => (
              <tr key={row.code}><td><b>{row.title}</b><small>{row.focus && `${FOCUS_GROUPS[row.focus].name.replace(/s$/, '')}. `}{AREAS[row.area].short}, {row.code}. {row.tip}</small></td><td>{percent(row.percentage, 0)}</td><td>{count(row.toFull)}</td><td>{money(row.gapValue)}</td></tr>
            ))}</tbody></table>
        )}
      </section>
      <section>
        <h2>Patients who may be missing from registers</h2>
        {missing.length === 0 ? <p>No register is below the comparison rate.</p> : (
          <table><thead><tr><th>Register</th><th>Your rate</th><th>Compared with</th><th>May be missing</th><th>Worth a year</th></tr></thead>
            <tbody>{missing.map((row) => (
              <tr key={row.key}><td><b>{row.name}</b><small>{row.find}</small></td><td>{percent(row.rate)}</td><td>{percent(row.target)}</td><td>{count(row.missing)}</td><td>{money(row.value)}</td></tr>
            ))}</tbody></table>
        )}
      </section>
      <footer>
        <p>{basis} Registers are compared with {record.prevalence.mode === 'england' ? 'the England average' : record.prevalence.mode === 'custom' ? 'the practice’s own targets' : 'practices with similar patients'}. These are planning estimates from QOF Compass on caip.app, not a payment statement.</p>
      </footer>
    </article>
  ), document.body);
}
