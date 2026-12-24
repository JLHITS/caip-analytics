import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { buildPrevalence } from '../../utils/qof/model';
import { prevalenceTable } from '../../utils/qof/exports';
import { BasisTag, Choice, Explain, NumberField, Panel } from './parts';
import { count, exactMoney, money, percent, plural } from './format';

const COMPARE = [['similar', 'Similar practices'], ['england', 'England'], ['custom', 'My own targets']];

function RateBar({ row, scale }) {
  const place = (value) => `${Math.min(100, (value / scale) * 100)}%`;
  return (
    <span className="qof-rate" role="img" aria-label={`${percent(row.rate, 2)} against ${percent(row.target, 2)}`}>
      {row.spread && <span className="qof-rate-spread" style={{ left: place(row.spread[0]), width: `${((row.spread[4] - row.spread[0]) / scale) * 100}%` }} />}
      <span className="qof-rate-you" style={{ width: place(row.rate) }} />
      <span className="qof-rate-target" style={{ left: place(row.target) }} />
    </span>
  );
}

function Details({ row, record, update }) {
  const setRegister = (value) => update((previous) => {
    const registers = { ...previous.registers };
    if (value === null) delete registers[row.key];
    else registers[row.key] = { count: value, source: 'entered', at: new Date().toISOString() };
    return { ...previous, registers };
  });
  const setTarget = (value) => update((previous) => {
    const custom = { ...previous.prevalence.custom };
    if (value === null) delete custom[row.key];
    else custom[row.key] = value;
    return { ...previous, prevalence: { ...previous.prevalence, mode: value === null ? previous.prevalence.mode : 'custom', custom } };
  });
  return (
    <div className="qof-details">
      <div>
        <p className="qof-tip"><strong>Where to look:</strong> {row.find}</p>
        {row.subsetOf && <p>These patients are also on the main heart failure register, so they’re left out of the total number missing.</p>}
        <div className="qof-edit">
          <h5>Use your own figure</h5>
          <div>
            <NumberField label="Patients on your register" value={record.registers[row.key]?.count} placeholder={count(row.count)} max={row.base} onCommit={setRegister} width="110px" />
            <NumberField label="My target rate" value={record.prevalence.custom[row.key]} placeholder={row.target.toFixed(1)} max={100} step={0.1} suffix="%" onCommit={setTarget} width="96px" />
          </div>
        </div>
      </div>
      <dl>
        <div><dt>On your register</dt><dd>{count(row.count)} of {count(row.base)} ({row.baseLabel})</dd></div>
        <div><dt>Similar practices</dt><dd>{percent(row.similarRate, 2)}</dd></div>
        <div><dt>England</dt><dd>{percent(row.englandRate, 2)}</dd></div>
        {row.spread && <div><dt>Most practices</dt><dd>{percent(row.spread[0], 1)} to {percent(row.spread[4], 1)}</dd></div>}
        {row.pays && <div><dt>Each patient</dt><dd>{exactMoney(row.perPatient)} a year</dd></div>}
      </dl>
    </div>
  );
}

function Registers({ title, note, rows, action, ...props }) {
  const [expanded, setExpanded] = useState(null);
  const paid = rows.some((row) => row.pays);
  return (
    <Panel title={title} note={note} action={action}>
      <span className="qof-key" aria-hidden="true">
        <span><i data-key="bar" /> You</span><span><i data-key="target" /> Comparison</span><span><i data-key="pays" /> 8 in 10 practices</span>
      </span>
      <table className="qof-table qof-registers">
        <caption className="sr-only">{title}</caption>
        <thead><tr>
          <th scope="col">Register</th><th scope="col" className="qof-left">Your rate</th><th scope="col">Comparison</th><th scope="col">May be missing</th>
          {paid && <th scope="col">Worth a year</th>}
        </tr></thead>
        <tbody>
          {rows.map((row) => {
            const scale = Math.max(row.rate, row.target, row.spread?.[4] || 0) * 1.08 || 1;
            return (
              <Fragment key={row.key}>
                <tr data-open={expanded === row.key || undefined}>
                  <th scope="row">
                    <button type="button" className="qof-row-toggle" aria-expanded={expanded === row.key} aria-controls={`qof-${row.key}-register`}
                      onClick={() => setExpanded(expanded === row.key ? null : row.key)}>
                      <ChevronDown size={16} aria-hidden="true" />
                      <span><b>{row.name}</b><small>{plural(row.count, 'patient')} <BasisTag basis={row.basis} /></small></span>
                    </button>
                  </th>
                  <td data-label="Your rate" className="qof-cell-track"><span>{percent(row.rate)}</span><RateBar row={row} scale={scale} /></td>
                  <td data-label="Comparison">{percent(row.target)}</td>
                  <td data-label="May be missing"><strong>{row.missing > 0 ? count(row.missing) : '–'}</strong></td>
                  {paid && <td data-label="Worth a year">{row.value > 0.5 ? money(row.value) : '–'}</td>}
                </tr>
                {expanded === row.key && (
                  <tr className="qof-details-row" id={`qof-${row.key}-register`}><td colSpan={paid ? 5 : 4}><Details row={row} {...props} /></td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}

const rank = ({ rows }) => [...rows].sort((a, b) => b.value - a.value || b.missing - a.missing).map((row) => row.key);

export default function Prevalence({ model, prevalence, record, update, exportCsv }) {
  const options = record.prevalence;
  // Biggest first, but rows stay put while someone is typing in one of them.
  const [order, setOrder] = useState(() => rank(prevalence));
  const setOption = (key) => (value) => {
    setOrder(rank(buildPrevalence(model, { ...options, [key]: value })));
    update((previous) => ({ ...previous, prevalence: { ...previous.prevalence, [key]: value } }));
  };
  const hasSimilar = prevalence.rows.some((row) => row.similarRate !== null);
  const [paid, unpaid] = useMemo(() => {
    const ordered = order.map((key) => prevalence.rows.find((row) => row.key === key));
    return [ordered.filter((row) => row.pays), ordered.filter((row) => !row.pays)];
  }, [prevalence, order]);
  return (
    <div className="dc-dashboard">
      <section className="dc-panel dc-position qof-headline" aria-label="Patients who may be missing">
        <div className="qof-headline-split">
          <div>
            <h3>May be missing from your registers</h3>
            <strong className="qof-hero">{prevalence.known ? plural(prevalence.missing, 'patient') : 'Not known yet'}</strong>
            {prevalence.known
              ? <p>Finding and coding them could add <b>{money(prevalence.value)}</b> a year, and get them the care they need.</p>
              : <p>Add your register sizes to see how they compare. Until then the rates below are England’s.</p>}
          </div>
          <div className="qof-headline-options">
            <div><span>Compare with</span><Choice label="Compare with" value={options.mode} options={COMPARE} onChange={setOption('mode')} /></div>
            <div><span>Value each patient at</span><Choice label="Value each patient at" value={options.fullPoints ? 'full' : 'now'}
              options={[['now', 'Points you earn now'], ['full', 'Full points']]} onChange={(value) => setOption('fullPoints')(value === 'full')} /></div>
          </div>
        </div>
      </section>
      {prevalence.known && options.mode === 'similar' && !hasSimilar && (
        <p className="qof-notice">There aren’t enough published details to match this practice with similar ones, so England is used instead.</p>
      )}
      {options.mode === 'custom' && Object.keys(options.custom).length === 0 && (
        <p className="qof-notice">Open a register to set your own target. Until then, similar practices are used.</p>
      )}
      <Registers title="Registers that affect your QOF income" note="Open a row to see where to look, or to use your own count." rows={paid} record={record} update={update}
        action={<button type="button" className="dc-link" onClick={() => exportCsv(prevalenceTable(model, prevalence), 'prevalence')}><Download size={14} aria-hidden="true" /> CSV</button>} />
      <Registers title="Registers with no payment this year" note="Still worth getting right for patient care." rows={unpaid} record={record} update={update} />
      <Explain title="How these figures are worked out">
        <p><strong>Similar practices</strong> are the {count(model.index.similarPractices)} whose patients are closest to yours in age and deprivation. It’s a fairer test than the England average: a university practice will always have few people with heart failure.</p>
        <p><strong>May be missing</strong> is the difference between your register and the number you’d have at the comparison rate. It’s a prompt to search, not proof that patients are there.</p>
        <p><strong>Worth a year</strong> uses the QOF prevalence rule. Each point pays more when your register is bigger than average, so every extra patient raises the value of all the points in that area. It leaves out the cost of finding and treating them.</p>
        <p>Each register is measured against the age group NHS England uses, on the list size it was counted with.</p>
      </Explain>
    </div>
  );
}
