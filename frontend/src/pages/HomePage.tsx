import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildWebSocketUrl } from '../hooks/useMatchSocket';
import { fetchMatches } from '../services/matchApi';
import type { MatchSummaryItem, WsBallMessage } from '../types/match';
import { getTeamAbbreviation } from '../utils/offlineCache';

export function HomePage() {
  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const lastSeqByMatchRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    let active = true;

    fetchMatches()
      .then((res) => {
        if (!active) return;
        setMatches(res.matches);
        for (const m of res.matches) {
          lastSeqByMatchRef.current.set(m.id, m.totalDeliveries);
        }
        setMatchesError(null);
      })
      .catch((err: Error) => {
        if (active) setMatchesError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Subscribe each LIVE match card to native WebSocket updates (no polling).
  const liveMatchIdsKey = matches
    .filter((m) => m.status === 'LIVE')
    .map((m) => m.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!liveMatchIdsKey) return;

    const liveIds = liveMatchIdsKey.split(',');
    let active = true;
    const sockets = new Map<string, WebSocket>();
    const retryTimers = new Map<string, number>();
    const attempts = new Map<string, number>();

    const connectMatch = (matchId: string) => {
      if (!active) return;
      const since = lastSeqByMatchRef.current.get(matchId) ?? 0;
      const ws = new WebSocket(buildWebSocketUrl(matchId, since));
      sockets.set(matchId, ws);

      ws.onopen = () => {
        attempts.set(matchId, 0);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(event.data)) as Partial<WsBallMessage>;
          if (msg.type !== 'ball' || msg.matchId !== matchId || typeof msg.seq !== 'number') {
            return;
          }
          const prevSeq = lastSeqByMatchRef.current.get(matchId) ?? 0;
          if (msg.seq <= prevSeq) return;
          lastSeqByMatchRef.current.set(matchId, msg.seq);

          if (!msg.scoreboard) return;
          setMatches((prev) =>
            prev.map((m) =>
              m.id === matchId
                ? {
                    ...m,
                    totalDeliveries: Math.max(m.totalDeliveries, msg.seq as number),
                    currentInnings: msg.inningsNumber ?? m.currentInnings,
                    scoreboard: msg.scoreboard ?? m.scoreboard,
                  }
                : m,
            ),
          );
        } catch {
          // Ignore malformed message safely.
        }
      };

      ws.onclose = () => {
        if (!active) return;
        const nextAttempt = (attempts.get(matchId) ?? 0) + 1;
        attempts.set(matchId, nextAttempt);
        const delay = Math.min(15_000, 500 * 2 ** (nextAttempt - 1));
        const timer = window.setTimeout(() => connectMatch(matchId), delay);
        retryTimers.set(matchId, timer);
      };
    };

    for (const id of liveIds) {
      connectMatch(id);
    }

    return () => {
      active = false;
      for (const timer of retryTimers.values()) {
        window.clearTimeout(timer);
      }
      for (const ws of sockets.values()) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.close();
      }
    };
  }, [liveMatchIdsKey]);

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 py-10 space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Live Matches
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Real-time scores and ball-by-ball updates over WebSockets.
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
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          <span>Could not load matches: {matchesError}</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-rose-600/60 bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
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

              <div className="mt-4 flex items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-xs font-black text-emerald-300 border border-emerald-500/30">
                  {getTeamAbbreviation(m.teamA)}
                </span>
                <h2 className="min-w-0 truncate text-lg font-bold text-white transition group-hover:text-emerald-300 sm:text-xl">
                  {m.teamA} vs {m.teamB}
                </h2>
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-xs font-black text-sky-300 border border-sky-500/30">
                  {getTeamAbbreviation(m.teamB)}
                </span>
              </div>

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
