import React, { useState, useEffect, useMemo } from 'react';
import { Bar } from 'react-chartjs-2';
import './adminCharts';
import {
  Clock, Coffee, DoorOpen, Flag, Flame, Gamepad2, HeartPulse, RefreshCw, Skull, Trophy, Zap,
} from 'lucide-react';
import { listRecentPlays as listClassicPlays, listTopScores } from '../../utils/gameLeaderboard';
import { summarisePlays } from '../../games/surgery-runner-3d/playStats';
import { listRecentPlays as list3dPlays } from '../../games/surgery-runner-3d/ui/plays';
import { topScores as listCareerScores } from '../../games/surgery-runner-3d/ui/leaderboard';

const CLASSIC_LIMIT = 1000;
const LIMIT_3D = 2000;
const GAMES = [
  { id: '3d', label: 'Surgery Runner 3D', color: '#0d9488' },
  { id: 'classic', label: 'Surgery Runner Classic', color: '#7c3aed' },
];

const num = (n) => Number(n || 0).toLocaleString();
const percent = (n) => (n === null ? '–' : `${n}%`);
const toDate = (v) => (v?.toDate?.() || (v ? new Date(v) : null));
const duration = (seconds) => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${num(Math.floor(minutes / 60))}h ${minutes % 60}m`;
};

const MiniStat = ({ icon: Icon, label, value, sub, tone = 'slate' }) => {
  const tones = {
    teal: 'from-teal-50 to-teal-100/40 border-teal-200 text-teal-700',
    amber: 'from-amber-50 to-amber-100/40 border-amber-200 text-amber-700',
    orange: 'from-orange-50 to-orange-100/40 border-orange-200 text-orange-700',
    rose: 'from-rose-50 to-rose-100/40 border-rose-200 text-rose-700',
    slate: 'from-slate-50 to-slate-100/40 border-slate-200 text-slate-700',
  };
  return (
    <div className={`bg-gradient-to-br ${tones[tone]} border rounded-xl p-3.5`}>
      <div className="flex items-center gap-1.5 mb-1">
        {Icon && <Icon size={13} className="opacity-70" />}
        <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
      </div>
      <p className="text-2xl font-bold text-slate-800 leading-tight">{value}</p>
      {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
};

const Card = ({ icon: Icon, iconClass, title, children }) => (
  <div className="bg-white border border-slate-200 rounded-xl p-4">
    <div className="flex items-center gap-2 mb-3">
      {Icon && <Icon size={15} className={iconClass} />}
      <h4 className="text-sm font-bold text-slate-700">{title}</h4>
    </div>
    {children}
  </div>
);

const Leaderboard = ({ title, rows, note }) => (
  <Card icon={Trophy} iconClass="text-amber-500" title={title}>
    {rows.length === 0 ? (
      <p className="text-sm text-slate-400 text-center py-4">No leaderboard entries yet.</p>
    ) : (
      <ol className="space-y-1">
        {rows.map((row, i) => (
          <li key={row.id || i} className="flex items-center justify-between text-sm px-2 py-1.5 rounded bg-slate-50">
            <span className="font-medium text-slate-700">
              <span className="inline-block w-5 text-slate-400">{i + 1}.</span>
              {row.name}
              {note(row) && <span className="ml-2 text-[11px] text-teal-600">{note(row)}</span>}
            </span>
            <span className="font-bold text-slate-800 tabular-nums">{num(row.score)}</span>
          </li>
        ))}
      </ol>
    )}
  </Card>
);

const Causes = ({ title, rows, empty }) => {
  const max = rows[0]?.count || 1;
  return (
    <Card icon={Skull} iconClass="text-rose-500" title={title}>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-4">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.slice(0, 8).map((b) => (
            <li key={b.name} className="text-xs">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-slate-600">{b.name}</span>
                <span className="font-semibold text-slate-700">{num(b.count)}</span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-rose-400 rounded-full" style={{ width: `${(b.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

/** Which levels get played, and where people get stuck. */
const LevelTable = ({ levels }) => {
  const most = Math.max(1, ...levels.map((l) => l.plays));
  return (
    <Card icon={Flag} iconClass="text-teal-600" title="Level by level">
      <div className="overflow-x-auto" role="region" aria-label="Level by level figures" tabIndex={0}>
        <table className="w-full min-w-[520px] text-xs">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th scope="col" className="py-1.5 pr-3 font-semibold">Level</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold w-2/5">Plays</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold text-right">Cleared</th>
              <th scope="col" className="py-1.5 font-semibold text-right">Lives lost per play</th>
            </tr>
          </thead>
          <tbody>
            {levels.map((l) => (
              <tr key={l.id} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="py-1.5 pr-3 font-medium text-left text-slate-700 whitespace-nowrap">
                  <span className="inline-block w-8 text-slate-400 tabular-nums">{l.id}</span>{l.name}
                  {l.hard > 0 && <span className="ml-2 font-normal text-slate-500">{num(l.hard)} hard</span>}
                </th>
                <td className="py-1.5 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${(l.plays / most) * 100}%`, backgroundColor: GAMES[0].color }} />
                    </div>
                    <span className="w-9 text-right font-semibold text-slate-700 tabular-nums">{num(l.plays)}</span>
                  </div>
                </td>
                <td className="py-1.5 pr-3 text-right text-slate-700 tabular-nums">{percent(l.clearRate)}</td>
                <td className="py-1.5 text-right text-slate-700 tabular-nums">
                  {l.deathsPerPlay === null ? '–' : l.deathsPerPlay.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};

const Panel3d = ({ plays, board }) => {
  const stats = useMemo(() => summarisePlays(plays), [plays]);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <MiniStat icon={Gamepad2} tone="teal" label="Levels played" value={num(stats.plays)} sub={stats.hard ? `${num(stats.hard)} in hard mode` : plays.length >= LIMIT_3D ? `recent ${num(LIMIT_3D)}` : 'all logged'} />
        <MiniStat icon={DoorOpen} tone="slate" label="Visits" value={num(stats.visits)} sub="opened and played" />
        <MiniStat icon={Flag} tone="orange" label="Levels cleared" value={percent(stats.clearRate)} sub={`${num(stats.cleared)} of ${num(stats.plays)}`} />
        <MiniStat icon={Clock} tone="slate" label="Time played" value={duration(stats.seconds)} sub="in levels" />
        <MiniStat icon={Trophy} tone="amber" label="Best level score" value={num(stats.bestScore)} sub="single level" />
        <MiniStat icon={HeartPulse} tone="rose" label="Final boss beaten" value={num(stats.finished)} sub="times" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Leaderboard title="3D leaderboard: Top 5 careers" rows={board} note={(row) => (row.levels > 0 ? `${row.levels} of 15 levels` : '')} />
        <Causes title="What costs a life" rows={stats.causes} empty="No lives lost yet." />
      </div>
      <LevelTable levels={stats.levels} />
    </>
  );
};

const PanelClassic = ({ plays, board }) => {
  const stats = useMemo(() => {
    if (plays.length === 0) {
      return { total: 0, avgScore: 0, bestScore: 0, avgPatients: 0, powerHours: 0, comboPlays: 0 };
    }
    let scoreSum = 0, patientSum = 0, best = 0, powerHours = 0, comboPlays = 0;
    plays.forEach((p) => {
      scoreSum += p.score || 0;
      patientSum += p.patients || p.score || 0;
      best = Math.max(best, p.score || 0);
      powerHours += p.powerHours || 0;
      if ((p.maxCombo || 0) > 0) comboPlays += 1;
    });
    return {
      total: plays.length,
      avgScore: Math.round(scoreSum / plays.length),
      bestScore: best,
      avgPatients: Math.round(patientSum / plays.length),
      powerHours,
      comboPlays,
    };
  }, [plays]);

  // Most common cause of burnout
  const burnouts = useMemo(() => {
    const map = new Map();
    plays.forEach((p) => {
      const k = (p.hitBy || 'UNKNOWN').toUpperCase();
      map.set(k, (map.get(k) || 0) + 1);
    });
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [plays]);

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <MiniStat icon={Gamepad2} tone="teal" label="Games played" value={num(stats.total)} sub={plays.length >= CLASSIC_LIMIT ? 'recent 1,000' : 'all logged'} />
        <MiniStat icon={Trophy} tone="amber" label="Best score" value={num(stats.bestScore)} sub="top run" />
        <MiniStat icon={Zap} tone="orange" label="Avg score" value={num(stats.avgScore)} sub="per game" />
        <MiniStat icon={Flame} tone="rose" label="Avg patients" value={num(stats.avgPatients)} sub="per game" />
        <MiniStat icon={Coffee} tone="slate" label="Power Hours" value={num(stats.powerHours)} sub="triggered total" />
        <MiniStat icon={Flame} tone="slate" label="Combo runs" value={num(stats.comboPlays)} sub="hit a combo" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Leaderboard title="Classic leaderboard: Top 5" rows={board} note={(row) => (row.days > 0 ? `${row.days}d worked` : '')} />
        <Causes title="What ends the shift (burnout cause)" rows={burnouts} empty="No plays recorded yet." />
      </div>
    </>
  );
};

/** Plays per day for both games: the last 14 days on which either was played. */
const DailyPlays = ({ plays }) => {
  const series = useMemo(() => {
    const days = new Map();
    GAMES.forEach(({ id }) => plays[id].forEach((p) => {
      const d = toDate(p.createdAt);
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!days.has(key)) days.set(key, { '3d': 0, classic: 0 });
      days.get(key)[id] += 1;
    }));
    const keys = [...days.keys()].sort().slice(-14);
    return { labels: keys.map((k) => k.slice(5)), datasets: GAMES.map((g) => ({ ...g, data: keys.map((k) => days.get(k)[g.id]) })) };
  }, [plays]);

  const data = {
    labels: series.labels,
    datasets: series.datasets.map((g) => ({
      label: g.label,
      data: g.data,
      backgroundColor: g.color,
      borderColor: '#ffffff',
      borderWidth: { top: 2 },
      borderRadius: 3,
      maxBarThickness: 24,
    })),
  };
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'top', align: 'end', labels: { color: '#475569', boxWidth: 10, boxHeight: 10, font: { size: 11 } } },
      tooltip: { backgroundColor: '#0f172a', padding: 10 },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } },
      y: { stacked: true, beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', precision: 0 } },
    },
  };

  return (
    <Card title="Plays per day">
      <p className="text-[11px] text-slate-500 -mt-2 mb-2">One play is one level in 3D, or one run in Classic.</p>
      <div className="h-52">
        {series.labels.length > 0
          ? <Bar data={data} options={options} role="img" aria-label="Plays per day for each game" />
          : <div className="h-full flex items-center justify-center text-sm text-slate-400">No plays recorded yet.</div>}
      </div>
      {series.labels.length > 0 && (
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer w-fit hover:text-slate-800">Show as a table</summary>
          <table className="mt-2 w-full max-w-md">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th scope="col" className="py-1 font-semibold">Day</th>
                {GAMES.map((g) => <th key={g.id} scope="col" className="py-1 font-semibold text-right">{g.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {series.labels.map((day, i) => (
                <tr key={day} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="py-1 font-medium text-left">{day}</th>
                  {series.datasets.map((g) => <td key={g.id} className="py-1 text-right tabular-nums">{num(g.data[i])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </Card>
  );
};

const ERRORS = {
  '3d': 'Failed to load Surgery Runner 3D analytics. If the latest Firestore rules have not been deployed yet, run: firebase deploy --only firestore:rules',
  classic: 'Failed to load classic game analytics. Check Firestore read permissions for surgeryRunnerPlays / surgeryRunnerScores.',
};

/** Each game stands alone, so trouble with one never hides the other. */
async function fetchGames() {
  const [new3d, classic] = await Promise.allSettled([
    Promise.all([list3dPlays(LIMIT_3D), listCareerScores(5)]),
    Promise.all([listClassicPlays(CLASSIC_LIMIT), listTopScores(5)]),
  ]);
  const results = { '3d': new3d, classic };
  const pick = (i) => Object.fromEntries(GAMES.map(({ id }) => [id, results[id].value?.[i] ?? []]));
  return {
    plays: pick(0),
    boards: pick(1),
    errors: GAMES.filter(({ id }) => results[id].status === 'rejected').map(({ id }) => id),
  };
}

/**
 * Analytics for both home-page mini-games, Surgery Runner 3D and the classic
 * runner. Reads their anonymous play logs and leaderboards from Firestore.
 */
const GameAnalytics = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [game, setGame] = useState('3d');

  const [request, setRequest] = useState(0);

  useEffect(() => {
    let current = true;
    fetchGames().then((next) => {
      if (!current) return;
      setData(next);
      setLoading(false);
    });
    return () => { current = false; };
  }, [request]);

  const refresh = () => {
    setLoading(true);
    setRequest((n) => n + 1);
  };

  const Panel = game === '3d' ? Panel3d : PanelClassic;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gamepad2 size={18} className="text-teal-600" />
          <h3 className="text-sm font-bold text-slate-800">Surgery Runner — mini-game engagement</h3>
        </div>
        <button type="button" onClick={refresh} className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {data === null ? (
        <p role="status" className="text-sm text-slate-500 text-center py-10">Loading game analytics…</p>
      ) : (
        <>
          {data.errors.map((id) => (
            <div key={id} role="alert" className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">{ERRORS[id]}</div>
          ))}

          <DailyPlays plays={data.plays} />

          <div role="group" aria-label="Choose a game" className="inline-flex p-1 bg-slate-100 rounded-lg">
            {GAMES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={game === id}
                onClick={() => setGame(id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  game === id ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {!data.errors.includes(game) && <Panel plays={data.plays[game]} board={data.boards[game]} />}
        </>
      )}

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Plays are logged anonymously, one record per classic run or 3D level (no personal data). A 3D level is logged when it
        is cleared, ends in burnout or is left; closing the browser tab part way through is not counted. Names appear only
        on the leaderboards, when a player chooses to post a score. Figures cover the most recent {num(CLASSIC_LIMIT)} classic
        runs and {num(LIMIT_3D)} 3D levels.
      </p>
    </div>
  );
};

export default GameAnalytics;
