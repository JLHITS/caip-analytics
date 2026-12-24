import { ArrowRight, Mountain, Target, TrendingDown, Zap } from 'lucide-react';
import { AREAS } from '../../utils/qof/rules';
import { FOCUS_GROUPS, topFocus } from '../../utils/qof/focus';
import { Panel } from './parts';
import { count, money, percent, plural, points } from './format';

const ICONS = { quick: Zap, behind: TrendingDown, big: Mountain };
const SHOWN = 3;

/** Whole-number limits read better without ".0". */
const limit = (value) => percent(value, Number.isInteger(value) ? 0 : 1);

const togo = (row) => (row.improvement ? plural(row.toFull, 'more child', 'more children') : plural(row.toFull, 'more patient'));
const pointsText = (value) => `${points(value)} ${points(value) === '1' ? 'point' : 'points'}`;

function reason(row) {
  const now = percent(row.percentage, 0);
  if (row.focus === 'behind') return `${now} now. ${row.usualIsEngland ? 'England would be at' : 'You’d usually have'} ${percent(row.usual, 0)} by this stage.`;
  if (row.improvement) return `${now} now. Children past the age limit can’t be caught up.`;
  return `${now} now, full points at ${limit(row.fullAt)}.`;
}

export function FocusTag({ group, heading = false }) {
  const Icon = ICONS[group];
  const { name } = FOCUS_GROUPS[group];
  return <span className="qof-focus-tag" data-group={group}><Icon size={12} aria-hidden="true" /> {heading ? name : name.replace(/s$/, '')}</span>;
}

/** The clearest things to work on, built only from the practice's own report. */
export function FocusPanel({ focus, open }) {
  const { first, lists, done, onCourse, unreported } = focus;
  const rest = [
    done > 0 && `${count(done)} already at full points`,
    onCourse > 0 && `${count(onCourse)} on course if the year carries on like last year`,
    unreported > 0 && `${count(unreported)} not in your report`,
  ].filter(Boolean);
  if (!first) {
    return (
      <Panel title="Focus on these first" className="qof-focus" data-focus>
        <p className="qof-empty">Nothing in your report needs a push. {rest.join(', ')}.</p>
      </Panel>
    );
  }
  return (
    <Panel title="Focus on these first" note="Picked from your own report, not last year’s results." className="qof-focus" data-focus
      action={<button type="button" className="dc-link" onClick={() => open('achievement', { show: 'focus' })}>See the full list <ArrowRight size={14} aria-hidden="true" /></button>}>
      <button type="button" className="qof-focus-first" onClick={() => open('achievement', { code: first.code })}>
        <span aria-hidden="true"><Target size={22} /></span>
        <span><small>Start with</small><strong>{first.title}</strong><em>{AREAS[first.area].name}. {first.tip}</em></span>
        <span><strong>{plural(first.toFull, 'patient')}</strong><small>for {money(first.gapValue)} and {pointsText(first.gapPoints)}</small></span>
      </button>
      <div className="qof-focus-lists">
        {lists.map((list) => {
          const Icon = ICONS[list.key];
          return (
            <section key={list.key} data-group={list.key} aria-labelledby={`qof-focus-${list.key}`}>
              <header>
                <span aria-hidden="true"><Icon size={17} /></span>
                <div><h4 id={`qof-focus-${list.key}`}>{list.name}</h4><p>{list.note}</p></div>
              </header>
              {list.rows.length === 0 ? <p className="qof-focus-none">None in this report.</p> : (
                <ul>
                  {list.rows.slice(0, SHOWN).map((row) => (
                    <li key={row.code}>
                      <button type="button" onClick={() => open('achievement', { code: row.code })}>
                        <span><b>{row.title}</b><small>{AREAS[row.area].short} · {row.code}</small></span>
                        <span><b>{money(row.gapValue)}</b><small>{pointsText(row.gapPoints)}</small></span>
                        <em><strong>{togo(row)}.</strong> {reason(row)}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {list.rows.length > 0 && (
                <footer>
                  {list.rows.length > SHOWN && `${count(list.rows.length - SHOWN)} more. `}
                  Worth {money(list.total.value)} and {pointsText(list.total.points)} in all.
                </footer>
              )}
            </section>
          );
        })}
      </div>
      {rest.length > 0 && <p className="qof-focus-rest">The rest: {rest.join(', ')}.</p>}
    </Panel>
  );
}

/** Straight after an upload: the headline answer, without leaving the window. */
export function FocusPreview({ focus, onOpen }) {
  const rows = topFocus(focus, SHOWN);
  if (rows.length === 0) return null;
  return (
    <div className="qof-focus-preview">
      <h3>Focus on these first</h3>
      <ol>
        {rows.map((row) => (
          <li key={row.code}>
            <span><b>{row.title}</b><small><FocusTag group={row.focus} /> {AREAS[row.area].short} · {togo(row)}</small></span>
            <span><b>{money(row.gapValue)}</b><small>{pointsText(row.gapPoints)}</small></span>
          </li>
        ))}
      </ol>
      <button type="button" className="qof-button" onClick={onOpen}>Show me what to do <ArrowRight size={16} aria-hidden="true" /></button>
    </div>
  );
}
