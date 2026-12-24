import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { loadQofNetwork } from '../../data/qofRepository';
import { AREAS } from '../../utils/qof/rules';
import { buildModel } from '../../utils/qof/model';
import { buildNetwork } from '../../utils/qof/pcn';
import { loadRecord } from '../../utils/qof/storage';
import { networkAchievementTable, networkPracticeTable, networkPrevalenceTable } from '../../utils/qof/exports';
import { Choice, Panel } from './parts';
import { count, money, percent, plural, points } from './format';

/** One hue, pale to dark. The top step stands apart and is the only one dark enough for white text. */
const shade = (share) => ({ '--fill': `${share > 0.995 ? 94 : Math.round(7 + share * 58)}%`, color: share > 0.995 ? '#fff' : '#0d1b34' });

function Heatmap({ network, view, odsCode, open, onSelect }) {
  const achievement = view === 'achievement';
  const rows = achievement
    ? network.indicators.filter((row) => row.measured > 0)
    : network.registers.filter((row) => row.pays);
  return (
    <div className="qof-heat-scroll" tabIndex={0} role="region" aria-label={achievement ? 'Achievement by practice' : 'Missing patients by practice'}>
      <table className="qof-heat">
        <thead>
          <tr>
            <th scope="col">{achievement ? 'Indicator' : 'Register'}</th>
            {network.measured.map((member) => (
              <th scope="col" key={member.odsCode} data-you={member.odsCode === odsCode || undefined}>
                <button type="button" title={`Open ${member.name}`} onClick={() => (member.odsCode === odsCode ? open('overview') : onSelect(member.odsCode))}>{member.name}</button>
              </th>
            ))}
            <th scope="col">{achievement ? 'Middle' : 'Network'}</th>
            <th scope="col">{achievement ? 'Best' : 'Worth a year'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const most = achievement ? 1 : Math.max(...row.cells.map((cell) => (cell.base > 0 ? cell.missing / cell.base : 0))) || 1;
            return (
              <tr key={row.code || row.key}>
                <th scope="row">{achievement
                  ? <button type="button" onClick={() => open('achievement', { code: row.code })}><b>{row.title}</b><small>{row.code} · {AREAS[row.area].short}</small></button>
                  : <span><b>{row.name}</b><small>{percent(row.rate)}, England {percent(row.englandRate)}</small></span>}</th>
                {row.cells.map((cell) => {
                  if (!achievement) {
                    const share = cell.base > 0 ? Math.min(1, (cell.missing / cell.base) / most) : 0;
                    return <td key={cell.odsCode} style={shade(share * 0.9)} title={`${cell.name}: ${percent(cell.rate, 2)} against ${percent(cell.target, 2)}`}>{cell.missing > 0 ? count(cell.missing) : '–'}</td>;
                  }
                  if (cell.percentage === null) return <td key={cell.odsCode} className="qof-heat-none">–</td>;
                  const share = network.byPractice.get(cell.odsCode).byCode.get(row.code).earned / row.points;
                  return (
                    <td key={cell.odsCode} style={shade(share)} title={`${cell.name}: ${percent(cell.percentage)}, ${points(share * row.points)} of ${row.points} points${cell.gapValue > 0.5 ? `, ${money(cell.gapValue)} still available` : ''}`}>
                      {percent(cell.percentage, 0)}
                    </td>
                  );
                })}
                <td>{achievement ? percent(row.median, 0) : <strong>{count(row.missing)}</strong>}</td>
                <td>{achievement ? (row.spread < 1 ? 'All close' : row.best?.name) : row.value > 0.5 ? money(row.value) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function PcnView({ model, record, onSelect, open, exportCsv }) {
  const { practice } = model;
  const [loaded, setLoaded] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState('achievement');
  // A practice's own targets are for that practice alone, not its neighbours.
  const mode = record.prevalence.mode === 'england' ? 'england' : 'similar';
  const { fullPoints } = record.prevalence;
  useEffect(() => {
    if (!practice.pcnCode) return undefined;
    const controller = new AbortController();
    loadQofNetwork(practice.pcnCode, { signal: controller.signal })
      .then(setLoaded, (error) => { if (error.name !== 'AbortError') setFailed(true); });
    return () => controller.abort();
  }, [practice.pcnCode, attempt]);

  const network = useMemo(() => {
    if (!loaded) return null;
    // Figures saved on this computer for a neighbouring practice are used too.
    const models = loaded.members.map((member) => (member.practice.odsCode === practice.odsCode ? model
      : buildModel({ ...member, index: loaded.index, saved: loadRecord(member.practice.odsCode) })));
    return { ...buildNetwork(models, { mode, fullPoints }), byPractice: new Map(models.map((item) => [item.practice.odsCode, item])) };
  }, [loaded, model, practice.odsCode, mode, fullPoints]);

  if (!practice.pcnCode) return <Panel title="No PCN"><p className="qof-empty">NHS England doesn’t list this practice as part of a primary care network.</p></Panel>;
  if (failed) {
    return (
      <Panel title={practice.pcnName}><p className="qof-empty" role="alert">The network’s results didn’t load.{' '}
        <button type="button" className="dc-link" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button></p></Panel>
    );
  }
  if (!network) return <Panel title={practice.pcnName}><p className="qof-empty" role="status"><Loader2 size={17} className="animate-spin" aria-hidden="true" /> Loading the network</p></Panel>;

  const others = network.measured.filter((member) => member.usesOwnFigures);
  const widest = network.indicators.filter((row) => row.measured > 1 && row.spread >= 1 && row.gapValue > 0).sort((a, b) => b.gapValue - a.gapValue).slice(0, 3);
  return (
    <div className="dc-dashboard">
      <section className="dc-panel dc-position qof-headline" aria-label={`${practice.pcnName} totals`}>
        <h3>{practice.pcnName}</h3>
        <dl className="qof-headline-row">
          <div><dt>Practices</dt><dd>{count(network.members.length)}</dd></div>
          <div><dt>Patients</dt><dd>{count(network.listSize)}</dd></div>
          <div><dt>QOF worth now</dt><dd>{money(network.value)}</dd></div>
          <div><dt>Still available</dt><dd>{money(network.gapValue)}</dd></div>
          <div><dt>May be missing from registers</dt><dd>{count(network.missing)}</dd></div>
        </dl>
      </section>
      <Panel title="Practices" note={others.length > 0 ? `Uses the figures saved on this computer for ${others.map((member) => member.name).join(', ')}, and published results for the rest.` : 'Based on published results, scored with this year’s rules.'}
        action={<button type="button" className="dc-link" onClick={() => exportCsv(networkPracticeTable(network), 'pcn-practices')}><Download size={14} aria-hidden="true" /> CSV</button>}>
        <table className="qof-table">
          <caption className="sr-only">Practices in {practice.pcnName}</caption>
          <thead><tr><th scope="col">Practice</th><th scope="col">Points</th><th scope="col">Worth now</th><th scope="col">Still available</th><th scope="col">For each 1,000 patients</th><th scope="col">May be missing</th></tr></thead>
          <tbody>
            {network.members.map((member) => {
              const known = network.measured.includes(member);
              return (
                <tr key={member.odsCode} data-you={member.odsCode === practice.odsCode || undefined}>
                  <th scope="row">
                    {member.odsCode === practice.odsCode ? <b>{member.name}</b> : <button type="button" className="dc-link" onClick={() => onSelect(member.odsCode)}>{member.name}</button>}
                    <small>{member.odsCode} · {plural(member.listSize, 'patient')}</small>
                  </th>
                  {known ? (
                    <>
                      <td data-label="Points">{points(member.points)}</td><td data-label="Worth now">{money(member.value)}</td>
                      <td data-label="Still available"><strong>{money(member.gapValue)}</strong></td>
                      <td data-label="For each 1,000 patients">{money((member.gapValue / member.listSize) * 1000)}</td>
                      <td data-label="May be missing">{count(member.prevalence.missing)}</td>
                    </>
                  ) : <td colSpan={5} className="qof-none">No published results yet</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
      {widest.length > 0 && (
        <Panel title="Learn from each other" note="Where the network has most to gain and at least one practice is doing well.">
          <ul className="qof-learn">
            {widest.map((row) => (
              <li key={row.code}>
                <h4>{row.title}</h4>
                <p><strong>{row.best.name}</strong> reaches {percent(row.best.percentage, 0)}. The lowest is {percent(row.lowest, 0)}. Closing the gaps is worth {money(row.gapValue)} across the network.</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {network.measured.length > 1 && <Panel title="Practice by practice" note={view === 'achievement' ? 'Darker means more of the points are earned.' : `Patients who may be missing, compared with ${mode === 'england' ? 'the England average' : 'practices like each one'}. In each row, darker means a bigger share of the practice’s patients.`}
        action={(
          <div className="qof-actions">
            <Choice label="Show" value={view} options={[['achievement', 'Achievement'], ['registers', 'Registers']]} onChange={setView} />
            <button type="button" className="dc-link" onClick={() => (view === 'achievement' ? exportCsv(networkAchievementTable(network), 'pcn-achievement') : exportCsv(networkPrevalenceTable(network), 'pcn-registers'))}><Download size={14} aria-hidden="true" /> CSV</button>
          </div>
        )}>
        <Heatmap network={network} view={view} odsCode={practice.odsCode} open={open} onSelect={onSelect} />
      </Panel>}
      {network.measured.length < 2 && <p className="qof-notice">There’s only one practice with published results in this network, so there’s nothing to compare it with.</p>}
    </div>
  );
}
