import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Search } from 'lucide-react';
import { AREAS } from '../../utils/qof/rules';
import { BASIS } from '../../utils/qof/model';
import { FOCUS_GROUPS } from '../../utils/qof/focus';
import { achievementTable } from '../../utils/qof/exports';
import officialWording from '../../utils/qof/officialWording.json';
import { FocusTag } from './Focus';
import { BasisTag, Choice, NumberField, Panel, ResultTrack, StateDot, TrackKey } from './parts';
import { count, day, money, percent, plural, points } from './format';

const SHOW = [
  ['all', 'All'],
  ['quick', 'Quick wins'],
  ['open', 'Still to earn'],
  ['clinical', 'Clinical'],
  ['public', 'Public health'],
  ['changed', 'New or changed'],
];
const TESTS = {
  all: () => true,
  focus: (row, focus) => Boolean(focus?.byCode.has(row.code)),
  quick: (row) => row.quickWin,
  open: (row) => row.gapValue > 0.5,
  clinical: (row) => !row.publicHealth,
  public: (row) => row.publicHealth,
  changed: (row) => Boolean(row.change),
};
const SORTS = {
  focus: ['Focus order', null],
  area: ['QOF area', null],
  gap: ['Most still available', (a, b) => b.gapValue - a.gapValue],
  patient: ['Best value per patient', (a, b) => b.perPatient - a.perPatient],
  fewest: ['Fewest patients to go', (a, b) => (a.gapValue > 0.5 ? a.toFull ?? 1e9 : 1e9 + 1) - (b.gapValue > 0.5 ? b.toFull ?? 1e9 : 1e9 + 1)],
};

function patientsText(row) {
  if (row.state === 'full') return 'Done';
  if (row.toFull === null) return 'Add your count';
  return row.approximate ? `About ${count(row.toFull)}` : count(row.toFull);
}

/** Edit one result. Patient numbers win over a percentage, because reports round percentages. */
function EditResult({ row, record, update }) {
  const own = record.indicators[row.code];
  const start = () => ({
    numerator: own?.numerator ?? '', denominator: own?.denominator ?? '', percentage: own && own.numerator === null ? own.percentage : '',
  });
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState('');
  const set = (key) => (value) => { setDraft((previous) => ({ ...previous, [key]: value ?? '' })); setError(''); };
  const save = (event) => {
    event.preventDefault();
    const has = (key) => draft[key] !== '';
    let entry;
    if (has('numerator') && has('denominator')) {
      if (draft.denominator < 1) { setError('Eligible patients has to be at least 1.'); return; }
      if (draft.numerator > draft.denominator) { setError('Achieved can’t be more than eligible.'); return; }
      entry = { numerator: draft.numerator, denominator: draft.denominator, percentage: (draft.numerator / draft.denominator) * 100 };
    } else if (has('percentage')) {
      entry = { numerator: null, denominator: has('denominator') ? draft.denominator : null, percentage: draft.percentage };
    } else {
      setError('Enter patients achieved and eligible, or a percentage.');
      return;
    }
    update((previous) => ({ ...previous, indicators: { ...previous.indicators, [row.code]: { ...entry, source: 'entered', at: new Date().toISOString() } } }));
  };
  const remove = () => {
    update((previous) => {
      const indicators = { ...previous.indicators };
      delete indicators[row.code];
      return { ...previous, indicators };
    });
    setDraft({ numerator: '', denominator: '', percentage: '' });
  };
  return (
    <form className="qof-edit" onSubmit={save} noValidate>
      <h5>Use your own figure</h5>
      <div>
        <NumberField label="Achieved" value={draft.numerator === '' ? null : draft.numerator} onCommit={set('numerator')} width="84px" />
        <NumberField label="Eligible" value={draft.denominator === '' ? null : draft.denominator} onCommit={set('denominator')} width="84px" />
        <span className="qof-or">or</span>
        <NumberField label="Result" value={draft.percentage === '' ? null : draft.percentage} onCommit={set('percentage')} max={100} step={0.1} suffix="%" width="84px" />
        <button type="submit" className="qof-button" data-small>Save</button>
        {own && <button type="button" className="qof-button" data-small data-quiet onClick={remove}>Remove mine</button>}
      </div>
      {error && <p role="alert" className="qof-field-error">{error}</p>}
    </form>
  );
}

function Details({ row, record, update }) {
  const facts = [
    ['Patients', row.denominator === null ? 'Not known. Add your count of eligible patients below.'
      : `${count(row.numerator)} of ${count(row.denominator)} eligible${row.approximate ? ', based on last year’s similar indicator' : ''}`],
    ['Pays', `From ${percent(row.startsAt, Number.isInteger(row.startsAt) ? 0 : 1)}, full points at ${percent(row.fullAt, Number.isInteger(row.fullAt) ? 0 : 1)}`],
    ['Each point', `${money(row.pointValue)}, so ${money(row.maximumValue)} for all ${row.points}`],
    ['England', `${percent(row.england)}${row.englandEstimated ? ', our estimate as nothing is published yet' : ''}`],
    ...(row.spread ? [['Most practices', `${percent(row.spread[0], 0)} to ${percent(row.spread[4], 0)}`]] : []),
    ...(row.lastPercentage !== null ? [['Last year', `${percent(row.lastPercentage)}${row.beforePercentage !== null ? `, and ${percent(row.beforePercentage)} the year before` : ''}`]] : []),
    ...(row.basis === 'yours' ? [['Your figure', record.indicators[row.code]?.at ? `${row.source === 'upload' ? 'From your report' : 'Entered'} ${day(record.indicators[row.code].at)}` : 'Entered by you']] : [['Based on', BASIS[row.basis].label]]),
  ];
  return (
    <div className="qof-details">
      <div>
        <p className="qof-tip"><strong>What helps:</strong> {row.tip}</p>
        {row.change && <p><strong>New for 2026/27:</strong> {row.change}</p>}
        {row.improvement?.available && row.state !== 'full' && (
          <p><strong>Improvement points:</strong> your starting point is {percent(row.improvement.baseline)}, so points build from {percent(row.improvement.startsAt)} even below the usual threshold.</p>
        )}
        {row.outOfReach && <p><strong>Out of reach this year:</strong> it would take {plural(row.toStart, 'more child', 'more children')} before any points are paid, and children can’t be caught up once they pass the age limit.</p>}
        <p className="qof-wording">{officialWording.indicators[row.code]}</p>
        <EditResult key={record.indicators[row.code]?.at || 'none'} row={row} record={record} update={update} />
      </div>
      <dl>{facts.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
    </div>
  );
}

export default function Achievement({ model, record, update, focus: priorities, target, exportCsv }) {
  const [area, setArea] = useState(target?.area || 'all');
  const [show, setShow] = useState(target?.show || 'all');
  const [sort, setSort] = useState({ quick: 'patient', focus: 'focus' }[target?.show] || 'area');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(target?.code || null);

  useEffect(() => {
    if (target?.show) document.querySelector('.qof-achievement')?.scrollIntoView?.({ block: 'start' });
    if (!target?.code) return;
    const row = document.getElementById(`qof-${target.code}`);
    row?.scrollIntoView?.({ block: 'center' });
    row?.querySelector('button')?.focus({ preventScroll: true });
  }, [target]);

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = model.indicators.filter((row) => TESTS[show](row, priorities) && (area === 'all' || row.area === area)
      && words.every((word) => `${row.code} ${row.from.join(' ')} ${row.title} ${AREAS[row.area].name}`.toLowerCase().includes(word)));
    if (sort === 'focus' && priorities) {
      const place = new Map([...priorities.byCode.keys()].map((code, position) => [code, position]));
      return [...matches].sort((a, b) => (place.get(a.code) ?? 999) - (place.get(b.code) ?? 999));
    }
    const order = SORTS[sort][1];
    return order ? [...matches].sort(order) : matches;
  }, [model, priorities, area, show, sort, query]);
  const groupOf = (row) => priorities?.byCode.get(row?.code)?.focus;
  const total = rows.reduce((sum, row) => ({ points: sum.points + row.earned, of: sum.of + row.points, gap: sum.gap + row.gapValue }), { points: 0, of: 0, gap: 0 });

  return (
    <Panel title="Achievement" note={`${plural(rows.length, 'indicator')}: ${points(total.points)} of ${points(total.of)} points, ${money(total.gap)} still available.`}
      className="qof-achievement"
      action={<button type="button" className="dc-link" onClick={() => exportCsv(achievementTable(model, priorities), 'achievement')}><Download size={14} aria-hidden="true" /> CSV</button>}>
      <div className="qof-filters">
        <Choice label="Show" value={show} options={priorities ? [['focus', 'Focus first'], ...SHOW.filter(([key]) => key !== 'quick')] : SHOW}
          onChange={(value) => { setShow(value); if (value === 'focus') setSort('focus'); else if (sort === 'focus') setSort('area'); }} />
        <label><span className="sr-only">Area</span>
          <select value={area} onChange={(event) => setArea(event.target.value)}>
            <option value="all">All areas</option>
            {Object.entries(AREAS).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
          </select>
        </label>
        <label><span className="sr-only">Sort by</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            {Object.entries(SORTS).filter(([key]) => key !== 'focus' || priorities).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="qof-filter-search"><span className="sr-only">Search indicators</span><Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Code or word" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      <TrackKey />
      {rows.length === 0 ? <p className="qof-empty">Nothing matches those filters.</p> : (
        <table className="qof-table qof-indicators">
          <caption className="sr-only">QOF indicators with result, points, patients to full points and money still available</caption>
          <thead>
            <tr>
              <th scope="col">Indicator</th><th scope="col" className="qof-left">Result</th><th scope="col">Points</th>
              <th scope="col">Patients to full points</th><th scope="col">Still available</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, position) => (
              <Fragment key={row.code}>
                {sort === 'focus' && show === 'focus' && groupOf(row) !== groupOf(rows[position - 1]) && (
                  <tr className="qof-group"><th scope="rowgroup" colSpan={5}><FocusTag group={groupOf(row)} heading /> <small>{FOCUS_GROUPS[groupOf(row)].note}</small></th></tr>
                )}
                {sort === 'area' && row.area !== rows[position - 1]?.area && (
                  <tr className="qof-group"><th scope="rowgroup" colSpan={5}>{AREAS[row.area].name}</th></tr>
                )}
                <tr id={`qof-${row.code}`} data-open={expanded === row.code || undefined} data-done={row.state === 'full' || undefined}>
                  <th scope="row">
                    <button type="button" className="qof-row-toggle" aria-expanded={expanded === row.code} aria-controls={`qof-${row.code}-details`}
                      onClick={() => setExpanded(expanded === row.code ? null : row.code)}>
                      <ChevronDown size={16} aria-hidden="true" />
                      <span><b>{row.title}</b><small>{row.code} <StateDot state={row.state} /> {sort !== 'focus' && priorities?.byCode.has(row.code) && <FocusTag group={priorities.byCode.get(row.code).focus} />} <BasisTag basis={row.basis} /></small></span>
                    </button>
                  </th>
                  <td data-label="Result" className="qof-cell-track"><span>{percent(row.percentage)}</span><ResultTrack row={row} /></td>
                  <td data-label="Points">{points(row.earned)} <small>of {row.points}</small></td>
                  <td data-label="Patients to full points">{patientsText(row)}</td>
                  <td data-label="Still available"><strong>{row.gapValue > 0.5 ? money(row.gapValue) : '–'}</strong>{row.toFull > 0 && row.gapValue > 0.5 && <small> {money(row.perPatient)} each</small>}</td>
                </tr>
                {expanded === row.code && (
                  <tr className="qof-details-row" id={`qof-${row.code}-details`}><td colSpan={5}><Details row={row} record={record} update={update} /></td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
