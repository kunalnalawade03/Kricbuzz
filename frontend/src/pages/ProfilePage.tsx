import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchLeaderboard, fetchPredictionContext } from '../services/matchApi';
import type { LeaderboardEntry, PredictionRecord } from '../types/match';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [standing, setStanding] = useState<LeaderboardEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([fetchPredictionContext('demo'), fetchLeaderboard('demo')])
      .then(([predCtx, lb]) => {
        if (!active) return;
        setPredictions(predCtx.predictions);
        setStanding(lb.leaderboard.find((e) => e.userId === user?.id) ?? null);
      })
      .catch((err: Error) => {
        if (active) setError(err.message || 'Unable to load prediction stats.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  if (!user) return null;

  return (
    <main id="main-content" className="mx-auto max-w-4xl px-4 py-10 space-y-6">
      <section className="rounded-3xl border border-emerald-900/60 bg-slate-900/70 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-xl font-black text-slate-950">
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-white">{user.name}</h1>
              <p className="truncate text-sm text-slate-400">{user.email}</p>
              <span className="mt-1.5 inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                {user.role}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to="/matches/demo"
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Open Live Match
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Log out
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-xs uppercase tracking-wider text-slate-400">Demo Match Rank</p>
          <p className="mt-1 text-3xl font-black text-white">
            {standing ? `#${standing.rank}` : '—'}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-xs uppercase tracking-wider text-slate-400">Total Points</p>
          <p className="mt-1 text-3xl font-black text-emerald-400">
            {standing ? standing.totalPoints : 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-xs uppercase tracking-wider text-slate-400">Accuracy</p>
          <p className="mt-1 text-3xl font-black text-white">
            {standing ? `${standing.accuracy.toFixed(1)}%` : '0.0%'}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-base font-semibold text-white">Recent Predictions (Demo Match)</h2>
        {loading ? (
          <p className="mt-4 text-sm text-slate-400">Loading your predictions...</p>
        ) : error ? (
          <p className="mt-4 text-sm text-rose-300">{error}</p>
        ) : predictions.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            You haven&apos;t submitted any predictions yet.{' '}
            <Link to="/matches/demo" className="font-semibold text-emerald-400 hover:underline">
              Predict the next over →
            </Link>
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-800/80">
            {predictions.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <span className="font-semibold text-slate-200">
                    Innings {p.inningsNumber}, Over {p.overNumber}
                  </span>
                  <span className="ml-2 text-slate-400">
                    Pick: <span className="font-mono font-bold text-white">{p.bucket}</span>
                  </span>
                  {p.status === 'SETTLED' && p.actualRuns !== null && (
                    <span className="ml-2 text-slate-400">
                      Actual: {p.actualRuns}r ({p.actualBucket})
                    </span>
                  )}
                </div>
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                  {p.status === 'SETTLED' ? `+${p.pointsAwarded ?? 0} pts` : p.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
