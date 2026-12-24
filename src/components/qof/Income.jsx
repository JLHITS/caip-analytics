import { Download } from 'lucide-react';
import { ENGLAND_AVERAGE_LIST, POINT_VALUE, QOF_YEAR, PREVIOUS_POINT_VALUE, TOTAL_POINTS, payerName } from '../../utils/qof/rules';
import { balancingPayment, estimateAspiration, pointValueBreakdown } from '../../utils/qof/income';
import { pointValueTable } from '../../utils/qof/exports';
import { Explain, NumberField, Panel } from './parts';
import { count, exactMoney, money, percent, points } from './format';

function CashFlow({ model, record, update, position }) {
  const estimate = estimateAspiration(model);
  const own = record.aspirationMonthly;
  const known = own !== null || estimate !== null;
  const monthly = own ?? estimate?.monthly ?? 0;
  const annual = monthly * 12;
  const { value, maximumValue, gapValue } = model.totals;
  const { balance, monthlyRecovery } = balancingPayment(value, annual);
  const scale = Math.max(maximumValue, annual);
  // A report from part-way through the year always looks short of what has been paid.
  const soFar = model.usesOwnFigures && position.isToolYear && position.daysLeft > 0;
  const parts = [
    ['paid', 'Paid monthly', Math.min(annual, value)],
    ...(balance >= 0 ? [['due', 'Final payment', balance]] : [['repay', 'To pay back', -balance]]),
    ['left', 'Still available', Math.max(0, scale - Math.max(value, annual))],
  ];
  return (
    <Panel title="When the money arrives" note="Practices are paid part of QOF monthly, then the rest once the year is scored.">
      <div className="qof-cash" role="img" aria-label={parts.map(([, name, amount]) => `${name} ${money(amount)}`).join(', ')}>
        {parts.filter(([, , amount]) => amount > scale * 0.004).map(([key, , amount]) => <span key={key} data-key={key} style={{ flexGrow: amount }} />)}
      </div>
      <dl className="qof-cash-key">
        <div><dt><i data-key="paid" /> Paid monthly</dt><dd>{known ? money(annual) : 'Not known'}</dd><dd>{known ? `${money(monthly)} a month, April to March${own === null ? ' (our estimate)' : ''}` : 'Enter your monthly payment below'}</dd></div>
        {balance >= 0
          ? <div><dt><i data-key="due" /> {known ? 'Final payment' : 'Total for the year'}</dt><dd>{money(balance)}</dd><dd>{known ? 'Due' : 'The rest is due'} by the end of June, after the year closes on {QOF_YEAR.closes}</dd></div>
          : <div><dt><i data-key="repay" /> To pay back</dt><dd>{money(-balance)}</dd><dd>{soFar ? `On your figures so far. Points you earn by ${QOF_YEAR.closes} will reduce this.` : `Taken from next year’s monthly payments, ${money(monthlyRecovery)} a month`}</dd></div>}
        <div><dt><i data-key="left" /> Still available</dt><dd>{money(gapValue)}</dd><dd>If every indicator reached full points</dd></div>
      </dl>
      <div className="qof-inline-edit">
        <NumberField label="Your actual monthly payment" value={own} placeholder={estimate ? count(estimate.monthly) : ''} prefix="£" step={0.01} width="130px"
          onCommit={(next) => update((previous) => ({ ...previous, aspirationMonthly: next }))} />
        <p>It’s on your CQRS or Open Exeter statement as the QOF aspiration payment.{estimate ? '' : ' There are no published results to estimate it from.'}</p>
      </div>
      {estimate && (
        <Explain title="How the monthly payment is estimated">
          <p>It’s based on 80% of last year’s QOF: {points(estimate.points)} of {estimate.maximumPoints} points, each paid at {exactMoney(PREVIOUS_POINT_VALUE)} and adjusted for how common each condition was. That is raised to this year’s {exactMoney(POINT_VALUE)}, multiplied by {TOTAL_POINTS} ÷ {estimate.maximumPoints} because more points are available, and split into 12.</p>
          <p>The payment is set in April and doesn’t change. Your ICB may have used the other method, which pays a third of the points you agreed, so use the figure on your statement if it differs.</p>
        </Explain>
      )}
    </Panel>
  );
}

function PointValues({ model, exportCsv }) {
  const rows = pointValueBreakdown(model);
  return (
    <Panel title="What a point is worth" note={`England’s price is ${exactMoney(POINT_VALUE)}. Yours moves with how many patients you have on each register.`}
      action={<button type="button" className="dc-link" onClick={() => exportCsv(pointValueTable(model), 'point-values')}><Download size={14} aria-hidden="true" /> CSV</button>}>
      <table className="qof-table" data-columns="5">
        <caption className="sr-only">Value of a QOF point for each register</caption>
        <thead><tr><th scope="col">Paid on</th><th scope="col">Your rate</th><th scope="col">England</th><th scope="col">A point is worth</th><th scope="col">Points</th><th scope="col">Most it could be</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row"><b>{payerName(row.key)}</b><small>{row.codes.join(', ')}</small></th>
              <td data-label="Your rate">{row.kind === 'flat' ? `${count(model.listSize)} patients` : percent(row.practiceRate, 2)}</td>
              <td data-label="England">{row.kind === 'flat' ? `${count(ENGLAND_AVERAGE_LIST)} patients` : percent(row.englandRate, 2)}</td>
              <td data-label="A point is worth"><strong>{exactMoney(row.pointValue)}</strong></td>
              <td data-label="Points">{row.points}</td>
              <td data-label="Most it could be">{money(row.maximumValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Explain title="How the price is worked out">
        <p>Price of a point = {exactMoney(POINT_VALUE)} × (your list ÷ {count(ENGLAND_AVERAGE_LIST)}) × (your rate ÷ England’s rate).</p>
        <p>Vaccinations, blood pressure checks and support for smokers use list size only. Cervical screening uses your share of women aged 25 to 64, estimated from last year’s eligible patients.</p>
        <p>Some indicators cover several conditions, such as heart disease and stroke. NHS England doesn’t publish those joined registers, so we allow for people who have more than one.</p>
      </Explain>
    </Panel>
  );
}

function Vaccinations({ model, record, update }) {
  const rows = model.indicators.filter((row) => row.improvement);
  const setBaseline = (code) => (value) => update((previous) => {
    const baselines = { ...previous.baselines };
    if (value === null) delete baselines[code];
    else baselines[code] = value;
    return { ...previous, baselines };
  });
  return (
    <Panel title="Childhood vaccinations: improvement points" note="You’re paid for reaching the usual thresholds or for improving, whichever is worth more.">
      <table className="qof-table" data-columns="5">
        <caption className="sr-only">Vaccination improvement route</caption>
        <thead><tr><th scope="col">Vaccination</th><th scope="col">Starting point</th><th scope="col">Now</th><th scope="col">Improvement pays between</th><th scope="col">Usual route</th><th scope="col">Improvement</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <th scope="row"><b>{row.title}</b><small>{row.code}</small></th>
              <td data-label="Starting point"><NumberField hideLabel label={`${row.code} starting point`} value={record.baselines[row.code]} max={100} step={0.1} suffix="%" width="88px"
                placeholder={row.improvement.available ? row.improvement.baseline.toFixed(1) : 'None'} onCommit={setBaseline(row.code)} /></td>
              <td data-label="Now">{percent(row.percentage)}</td>
              <td data-label="Improvement pays between">{!row.improvement.available ? 'Not available'
                : row.improvement.startsAt >= 100 ? 'No room to improve' : `${percent(row.improvement.startsAt)} and ${percent(Math.min(100, row.improvement.fullAt))}`}</td>
              <td data-label="Usual route">{points(row.standardPoints)} points</td>
              <td data-label="Improvement">{row.improvement.available ? `${points(row.improvement.points)} points` : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dc-caption">The starting point is the average of your 2024/25 and 2025/26 results. A practice without both years can’t use the improvement route.</p>
    </Panel>
  );
}

function History({ model }) {
  const years = [['previous', model.index.years.at(-2)], ['current', model.index.years.at(-1)]]
    .map(([key, year]) => ({ year, record: model.results?.[key] }))
    .filter((item) => item.record);
  if (years.length === 0) return null;
  return (
    <Panel title="Published results" note="The points on offer change each year, so compare the share. In 2024/25 some points were paid without being scored, and those aren’t counted here.">
      <table className="qof-table">
        <caption className="sr-only">Published QOF points by year</caption>
        <thead><tr><th scope="col">Year</th><th scope="col">Your points</th><th scope="col">Share</th><th scope="col">Middle practice</th><th scope="col">List size</th></tr></thead>
        <tbody>
          {years.map(({ year, record }) => (
            <tr key={year.id}>
              <th scope="row"><b>{year.label}</b></th>
              <td data-label="Your points">{points(record.pointsTotal)} <small>of {year.scoredPoints}</small></td>
              <td data-label="Share">{percent((record.pointsTotal / year.scoredPoints) * 100)}</td>
              <td data-label="Middle practice">{points(year.national.points.spread[2])}</td>
              <td data-label="List size">{count(record.listSize)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

export default function Income(props) {
  return (
    <div className="dc-dashboard">
      <CashFlow {...props} />
      <PointValues {...props} />
      <Vaccinations {...props} />
      <History {...props} />
    </div>
  );
}
