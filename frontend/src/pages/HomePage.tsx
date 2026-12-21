import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchMatches } from '../services/matchApi';
import type { MatchSummaryItem } from '../types/match';

export function HomePage() {
  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadMatches = () => {
      fetchMatches()
        .then((res) => {
          if (active) {
            setMatches(res.matches);
            setMatchesError(null);
          }
        })
        .catch((err: Error) => {
          if (active) setMatchesError(err.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    loadMatches();
    const interval = window.setInterval(loadMatches, 3000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Live Matches
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Real-time scores and ball-by-ball updates.
          </p>
        </div>
        <Link
          to="/matches/demo"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
        >
          <span className="h-2 w-2 rounded-full bg-slate-950" />
          Watch Live Demo
        </Link>
      </section>

      {loading && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          Loading matches...
        </div>
      )}

      {matchesError && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          Could not load matches: {matchesError}
        </div>
      )}

      {!loading && !matchesError && matches.length === 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          No matches available yet.
        </div>
      )}

      {!loading && matches.length > 0 && (
        <section className="grid gap-4 sm:grid-cols-2">
          {matches.map((m) => (
            <Link
              key={m.id}
              to={`/matches/${m.id}`}
              className="group block rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900/90 to-slate-950 p-6 transition hover:border-emerald-600/70"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  {m.status === 'LIVE' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  )}
                  {m.status}
                </span>
                <span className="text-xs text-slate-400">{m.venue}</span>
              </div>

              <h2 className="mt-4 text-xl font-bold text-white transition group-hover:text-emerald-300">
                {m.teamA} vs {m.teamB}
              </h2>

              {m.scoreboard ? (
                <div className="mt-5 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                      Inn {m.scoreboard.inningsNumber} • {m.scoreboard.battingTeam}
                    </p>
                    <p className="mt-0.5 text-3xl font-black tracking-tight text-white">
                      {m.scoreboard.runs}/{m.scoreboard.wickets}
                      <span className="ml-2 text-sm font-normal text-slate-400">
                        ({m.scoreboard.overs} ov)
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] uppercase tracking-wider text-slate-500">CRR</p>
                    <p className="text-sm font-bold text-emerald-400">
                      {m.scoreboard.runRate.toFixed(2)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-400">Awaiting first delivery</p>
              )}

              {m.scoreboard?.target !== null && m.scoreboard?.target !== undefined && (
                <p className="mt-3 text-xs font-medium text-amber-300">
                  Target: {m.scoreboard.target}
                </p>
              )}
            </Link>
          ))}
        </section>
      )}
    </main>
  );
}
