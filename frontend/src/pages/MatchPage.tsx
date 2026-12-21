import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../services/api';
import { fetchMatchBallsSince, fetchMatchDetail } from '../services/matchApi';
import type { BallRecord, MatchDetailResponse } from '../types/match';

const POLL_INTERVAL_MS = 3000;

function formatBallBadge(ball: BallRecord): { label: string; className: string } {
  if (ball.wicket) {
    return { label: 'W', className: 'bg-rose-600 text-white' };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: ball.extras === 1 ? 'Wd' : `${ball.extras}Wd`,
      className: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: ball.runs === 0 ? 'Nb' : `Nb+${ball.runs}`,
      className: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
    };
  }
  if (ball.extraType === 'BYE') {
    return {
      label: `${ball.extras}B`,
      className: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
    };
  }
  if (ball.extraType === 'LEG_BYE') {
    return {
      label: `${ball.extras}Lb`,
      className: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
    };
  }
  if (ball.runs === 6) {
    return { label: '6', className: 'bg-emerald-500 text-slate-950' };
  }
  if (ball.runs === 4) {
    return { label: '4', className: 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40' };
  }
  return { label: String(ball.runs), className: 'bg-slate-800 text-slate-200' };
}

export function MatchPage() {
  const { id = 'demo' } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<MatchDetailResponse | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastSeqRef = useRef(0);

  const loadFullMatch = useCallback(async () => {
    try {
      const data = await fetchMatchDetail(id);
      setDetail(data);
      setError(null);
      if (data.recentBalls.length > 0) {
        const newestSeq = data.recentBalls[data.recentBalls.length - 1].seq;
        lastSeqRef.current = Math.max(lastSeqRef.current, newestSeq);
        setBalls([...data.recentBalls].reverse());
      } else {
        setBalls([]);
        lastSeqRef.current = 0;
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to load match data.');
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  // Initial load + temporary polling (Day 3 replaces polling with WebSockets).
  useEffect(() => {
    lastSeqRef.current = 0;
    setLoading(true);
    setError(null);
    void loadFullMatch();

    const interval = window.setInterval(async () => {
      try {
        const [{ balls: newerBalls }, freshDetail] = await Promise.all([
          fetchMatchBallsSince(id, lastSeqRef.current),
          fetchMatchDetail(id),
        ]);

        setDetail(freshDetail);
        setError(null);

        if (newerBalls.length > 0) {
          lastSeqRef.current = newerBalls[newerBalls.length - 1].seq;
          setBalls((prev) => {
            const seen = new Set(prev.map((b) => b.seq));
            const merged = [...prev];
            for (const b of newerBalls) {
              if (!seen.has(b.seq)) merged.push(b);
            }
            return merged.sort((a, b) => b.seq - a.seq).slice(0, 60);
          });
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
        }
      }
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
    };
  }, [id, loadFullMatch]);

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-16 text-center text-sm text-slate-400">
        Loading live match scoreboard...
      </main>
    );
  }

  if (error && !detail) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-6 text-center">
          <h1 className="text-lg font-semibold text-rose-200">Failed to load match</h1>
          <p className="mt-2 text-sm text-rose-100/80">{error}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadFullMatch();
              }}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950"
            >
              Retry
            </button>
            <Link
              to="/"
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200"
            >
              Back home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!detail) return null;

  const inningsNumberById = new Map(detail.innings.map((i) => [i.id, i.inningsNumber]));
  const { match, scoreboard, simulator } = detail;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      {error && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200">
          Sync warning: {error}
        </div>
      )}

      {/* Scoreboard Header */}
      <section className="rounded-3xl border border-emerald-900/60 bg-gradient-to-br from-pitch-900 via-slate-950 to-slate-950 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {match.venue}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
              {match.teamA} vs {match.teamB}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {match.status}
            </span>
            <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">
              {simulator.running ? 'Polling 3s' : 'Paused'}
            </span>
          </div>
        </div>

        {scoreboard ? (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Innings {scoreboard.inningsNumber} • {scoreboard.battingTeam} Batting
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="text-4xl font-black tracking-tight text-white sm:text-5xl">
                  {scoreboard.runs}/{scoreboard.wickets}
                </span>
                <span className="text-lg font-medium text-slate-300">
                  ({scoreboard.overs} ov)
                </span>
              </div>
              {scoreboard.target !== null && (
                <p className="mt-1 text-sm text-amber-300">
                  Target: {scoreboard.target}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">CRR</p>
                <p className="mt-1 text-lg font-bold text-emerald-400">
                  {scoreboard.runRate.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Legal</p>
                <p className="mt-1 text-lg font-bold text-white">{scoreboard.legalBalls}</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Seq</p>
                <p className="mt-1 text-lg font-bold text-slate-200">{match.lastSeq}</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-6 text-sm text-slate-400">No innings data yet.</p>
        )}
      </section>

      {/* Batters & Bowler */}
      {scoreboard && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Current Batters ({scoreboard.battingTeam})
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-400">
                  <tr>
                    <th className="pb-2">Batter</th>
                    <th className="pb-2 text-right">R</th>
                    <th className="pb-2 text-right">B</th>
                    <th className="pb-2 text-right">4s</th>
                    <th className="pb-2 text-right">6s</th>
                    <th className="pb-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {[
                    { ...scoreboard.currentBatsmen.striker, onStrike: true },
                    { ...scoreboard.currentBatsmen.nonStriker, onStrike: false },
                  ].map((b) => (
                    <tr key={`${b.name}-${b.onStrike ? 's' : 'ns'}`}>
                      <td className="py-2 font-medium text-white">
                        {b.name}
                        {b.onStrike && <span className="ml-1 text-emerald-400">*</span>}
                      </td>
                      <td className="py-2 text-right font-semibold text-white">{b.runs}</td>
                      <td className="py-2 text-right text-slate-300">{b.balls}</td>
                      <td className="py-2 text-right text-slate-300">{b.fours}</td>
                      <td className="py-2 text-right text-slate-300">{b.sixes}</td>
                      <td className="py-2 text-right text-slate-300">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Current Bowler ({scoreboard.bowlingTeam})
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-400">
                  <tr>
                    <th className="pb-2">Bowler</th>
                    <th className="pb-2 text-right">O</th>
                    <th className="pb-2 text-right">R</th>
                    <th className="pb-2 text-right">W</th>
                    <th className="pb-2 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="py-2 font-medium text-white">
                      {scoreboard.currentBowler.name}
                    </td>
                    <td className="py-2 text-right text-slate-300">
                      {scoreboard.currentBowler.overs}
                    </td>
                    <td className="py-2 text-right text-slate-300">
                      {scoreboard.currentBowler.runsConceded}
                    </td>
                    <td className="py-2 text-right font-semibold text-white">
                      {scoreboard.currentBowler.wickets}
                    </td>
                    <td className="py-2 text-right text-slate-300">
                      {scoreboard.currentBowler.economy.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Over-by-over summary */}
      {scoreboard && scoreboard.overByOver.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Over-by-Over
          </h2>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
            {[...scoreboard.overByOver].reverse().slice(0, 8).map((ov) => (
              <div
                key={ov.overNumber}
                className="min-w-[160px] rounded-xl border border-slate-800 bg-slate-950/70 p-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Over {ov.overNumber}</span>
                  <span className="text-emerald-400">
                    {ov.runs}r / {ov.wickets}w
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {ov.deliveries.map((tok, i) => (
                    <span
                      key={`${ov.overNumber}-${i}`}
                      className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
                    >
                      {tok}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ball-by-ball history */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Ball-by-Ball Feed
          </h2>
          <span className="text-xs text-slate-500">Latest {balls.length} deliveries</span>
        </div>

        {balls.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            No deliveries recorded yet for this match.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-800/80">
            {balls.map((ball) => {
              const badge = formatBallBadge(ball);
              return (
                <li key={ball.id} className="flex items-start gap-3 py-3">
                  <span
                    className={`inline-flex h-8 min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg px-2 text-xs font-bold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono font-semibold text-slate-200">
                        {ball.overNumber - 1}.{ball.ballNumber}
                      </span>
                      {inningsNumberById.has(ball.inningsId) && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                          Inn {inningsNumberById.get(ball.inningsId)}
                        </span>
                      )}
                      <span>seq #{ball.seq}</span>
                      {!ball.isLegal && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          EXTRA
                        </span>
                      )}
                      {ball.dismissalType && (
                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                          {ball.dismissalType}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-slate-200">{ball.commentary}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
