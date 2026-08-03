import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Bar } from 'react-chartjs-2';
import { Gamepad2, RefreshCw, Trophy, Coffee, Flame, Zap, Skull } from 'lucide-react';
import { listRecentPlays, listTopScores } from '../../utils/gameLeaderboard';

const num = (n) => Number(n || 0).toLocaleString();
const toDate = (v) => (v?.toDate?.() || (v ? new Date(v) : null));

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

/**
 * Analytics panel for the "Surgery Runner" home-page mini-game.
 * Reads the anonymous play log + the global leaderboard from Firestore.
 */
const GameAnalytics = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [plays, setPlays] = useState([]);
  const [board, setBoard] = useState([]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, b] = await Promise.all([
        listRecentPlays(1000),
        listTopScores(5),
      ]);
      setPlays(p);
      setBoard(b);
    } catch {
      setError('Failed to load game analytics. Check Firestore read permissions for surgeryRunnerPlays / surgeryRunnerScores.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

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
    return [...map.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [plays]);

  // Plays per day (last 14 active buckets)
  const timeSeries = useMemo(() => {
    const map = new Map();
    plays.forEach((p) => {
      const d = toDate(p.createdAt);
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      map.set(key, (map.get(key) || 0) + 1);
    });
    const keys = [...map.keys()].sort().slice(-14);
    return {
      labels: keys.map((k) => k.slice(5)),
      data: keys.map((k) => map.get(k)),
    };
  }, [plays]);

  const chartData = {
    labels: timeSeries.labels,
    datasets: [{
      label: 'Games played',
      data: timeSeries.data,
      backgroundColor: '#14b8a6',
      borderRadius: 3,
      maxBarThickness: 26,
    }],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } },
      y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', precision: 0 } },
    },
  };

  const maxBurnout = burnouts[0]?.count || 1;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gamepad2 size={18} className="text-teal-600" />
          <h3 className="text-sm font-bold text-slate-800">Surgery Runner — mini-game engagement</h3>
        </div>
        <button onClick={fetchAll} className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">{error}</div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <MiniStat icon={Gamepad2} tone="teal" label="Games played" value={num(stats.total)} sub={plays.length >= 1000 ? 'recent 1,000' : 'all logged'} />
        <MiniStat icon={Trophy} tone="amber" label="Best score" value={num(stats.bestScore)} sub="top run" />
        <MiniStat icon={Zap} tone="orange" label="Avg score" value={num(stats.avgScore)} sub="per game" />
        <MiniStat icon={Flame} tone="rose" label="Avg patients" value={num(stats.avgPatients)} sub="per game" />
        <MiniStat icon={Coffee} tone="slate" label="Power Hours" value={num(stats.powerHours)} sub="triggered total" />
        <MiniStat icon={Flame} tone="slate" label="Combo runs" value={num(stats.comboPlays)} sub="hit a combo" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Leaderboard */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Trophy size={15} className="text-amber-500" />
            <h4 className="text-sm font-bold text-slate-700">Global leaderboard — Top 5</h4>
          </div>
          {board.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">No leaderboard entries yet.</p>
          ) : (
            <ol className="space-y-1">
              {board.map((row, i) => (
                <li key={row.id || i} className="flex items-center justify-between text-sm px-2 py-1.5 rounded bg-slate-50">
                  <span className="font-medium text-slate-700">
                    <span className="inline-block w-5 text-slate-400">{i + 1}.</span>
                    {row.name}
                    {row.days > 0 && <span className="ml-2 text-[11px] text-teal-600">{row.days}d worked</span>}
                  </span>
                  <span className="font-bold text-slate-800 tabular-nums">{num(row.score)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Burnout causes */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Skull size={15} className="text-rose-500" />
            <h4 className="text-sm font-bold text-slate-700">What ends the shift (burnout cause)</h4>
          </div>
          {burnouts.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">No plays recorded yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {burnouts.map((b) => (
                <li key={b.name} className="text-xs">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-slate-600">{b.name}</span>
                    <span className="font-semibold text-slate-700">{num(b.count)}</span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-rose-400 rounded-full" style={{ width: `${(b.count / maxBurnout) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Plays over time */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <h4 className="text-sm font-bold text-slate-700 mb-3">Games played per day</h4>
        <div className="h-52">
          {timeSeries.labels.length > 0
            ? <Bar data={chartData} options={chartOptions} />
            : <div className="h-full flex items-center justify-center text-sm text-slate-400">No plays recorded yet.</div>}
        </div>
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Engagement is logged anonymously, one record per completed game (no personal data). Names appear only on the
        global leaderboard when a player chooses to save a high score. "Games played" reflects the most recent 1,000 logged plays.
      </p>
    </div>
  );
};

export default GameAnalytics;
