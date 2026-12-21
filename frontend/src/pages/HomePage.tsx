import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { checkHealth } from '../services/authApi';
import { fetchMatches } from '../services/matchApi';
import type { MatchSummaryItem } from '../types/match';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; status: string }
  | { kind: 'error'; message: string };

export function HomePage() {
  const { user, isLoading } = useAuth();
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });
  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    checkHealth()
      .then((res) => {
        if (active) setHealth({ kind: 'ok', status: res.status });
      })
      .catch((err: Error) => {
        if (active) setHealth({ kind: 'error', message: err.message });
      });

    fetchMatches()
      .then((res) => {
        if (active) setMatches(res.matches);
      })
      .catch((err: Error) => {
        if (active) setMatchesError(err.message);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 space-y-8">
      <section className="rounded-3xl border border-emerald-900/60 bg-gradient-to-br from-pitch-900 via-slate-950 to-slate-950 p-8 sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-700/50 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          Live Cricket Engine
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Krikbuzz Live
        </h1>
        <p className="mt-3 max-w-2xl text-base text-slate-300">
          Real-time cricket scoreboard backed by PostgreSQL, Prisma, JWT auth, and a
          continuous ball-by-ball match simulator.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Backend Health (/api/health)
            </h2>
            {health.kind === 'loading' && (
              <p className="mt-2 text-sm text-slate-300">Checking API...</p>
            )}
            {health.kind === 'ok' && (
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-emerald-400">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                Connected — status: &quot;{health.status}&quot;
              </p>
            )}
            {health.kind === 'error' && (
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-rose-400">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                Unreachable: {health.message}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Authentication Status
            </h2>
            {isLoading ? (
              <p className="mt-2 text-sm text-slate-300">Verifying session...</p>
            ) : user ? (
              <div className="mt-2 space-y-1 text-sm">
                <p className="font-semibold text-white">{user.name}</p>
                <p className="text-slate-400">{user.email}</p>
                <p className="pt-1">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                    Role: {user.role}
                  </span>
                </p>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-sm text-slate-300">Not signed in.</span>
                <Link
                  to="/signup"
                  className="text-sm font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Create an account
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Matches
          </h2>
        </div>

        {matchesError && (
          <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            Could not load matches: {matchesError}
          </div>
        )}

        {!matchesError && matches.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 text-sm text-slate-400">
            No matches available yet.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {matches.map((m) => (
              <Link
                key={m.id}
                to={`/matches/${m.id}`}
                className="block rounded-2xl border border-slate-800 bg-slate-900/60 p-5 transition hover:border-emerald-700/70"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                    {m.status}
                  </span>
                  <span className="font-mono text-xs text-slate-500">id: {m.id}</span>
                </div>
                <h3 className="mt-3 text-lg font-bold text-white">
                  {m.teamA} vs {m.teamB}
                </h3>
                <p className="text-xs text-slate-400">{m.venue}</p>
                {m.scoreboard ? (
                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="text-2xl font-black text-white">
                      {m.scoreboard.runs}/{m.scoreboard.wickets}
                      <span className="ml-2 text-sm font-normal text-slate-400">
                        ({m.scoreboard.overs} ov)
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-emerald-400">
                      CRR {m.scoreboard.runRate.toFixed(2)}
                    </span>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-slate-400">Awaiting first delivery</p>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
