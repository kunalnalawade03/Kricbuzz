import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { ApiError } from '../services/api';
import { fetchMatchDetail } from '../services/matchApi';
import type { BallRecord, MatchDetailResponse, WsBallMessage } from '../types/match';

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
    return {
      label: '4',
      className: 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40',
    };
  }
  return { label: String(ball.runs), className: 'bg-slate-800 text-slate-200' };
}

function toBallRecord(msg: WsBallMessage): BallRecord {
  return {
    id: `${msg.matchId}-${msg.seq}`,
    matchId: msg.matchId,
    inningsId: msg.inningsId,
    seq: msg.seq,
    overNumber: msg.overNumber,
    ballNumber: msg.ballNumber,
    isLegal: msg.isLegal,
    runs: msg.runs,
    extras: msg.extras,
    extraType: msg.extraType,
    wicket: msg.wicket,
    dismissalType: msg.dismissalType,
    batsman: msg.batsman,
    bowler: msg.bowler,
    commentary: msg.commentary,
    createdAt: msg.createdAt,
  };
}

export function MatchPage() {
  const { id = 'demo' } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<MatchDetailResponse | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [initialSeq, setInitialSeq] = useState<number>(0);
  const [readyForSocket, setReadyForSocket] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inningsNumbers, setInningsNumbers] = useState<Record<string, number>>({});

  const loadInitialMatch = useCallback(async () => {
    setLoading(true);
    setReadyForSocket(false);
    setError(null);

    try {
      const data = await fetchMatchDetail(id);
      setDetail(data);
      const map: Record<string, number> = {};
      for (const inn of data.innings) {
        map[inn.id] = inn.inningsNumber;
      }
      setInningsNumbers(map);

      if (data.recentBalls.length > 0) {
        setBalls([...data.recentBalls].reverse());
      } else {
        setBalls([]);
      }
      setInitialSeq(data.match.lastSeq);
      setReadyForSocket(true);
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

  useEffect(() => {
    void loadInitialMatch();
  }, [loadInitialMatch]);

  const handleBall = useCallback((msg: WsBallMessage) => {
    const incoming = toBallRecord(msg);

    if (msg.inningsNumber !== undefined) {
      setInningsNumbers((prev) =>
        prev[msg.inningsId] === msg.inningsNumber
          ? prev
          : { ...prev, [msg.inningsId]: msg.inningsNumber as number },
      );
    }

    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) return prev;
      return [incoming, ...prev].sort((a, b) => b.seq - a.seq).slice(0, 60);
    });

    setDetail((prev) => {
      if (!prev) return prev;

      let nextScoreboard = msg.scoreboard ?? prev.scoreboard;
      // Fallback update for replayed historical balls that do not include a full scoreboard snapshot.
      if (!msg.scoreboard && prev.scoreboard && msg.inningsNumber === prev.scoreboard.inningsNumber) {
        const nextRuns = prev.scoreboard.runs + msg.runs + msg.extras;
        const nextWickets = msg.wicket ? Math.min(10, prev.scoreboard.wickets + 1) : prev.scoreboard.wickets;
        const nextLegalBalls = prev.scoreboard.legalBalls + (msg.isLegal ? 1 : 0);
        const overs = `${Math.floor(nextLegalBalls / 6)}.${nextLegalBalls % 6}`;
        const runRate = nextLegalBalls > 0 ? Math.round(((nextRuns * 6) / nextLegalBalls) * 100) / 100 : 0;
        nextScoreboard = {
          ...prev.scoreboard,
          runs: nextRuns,
          wickets: nextWickets,
          legalBalls: nextLegalBalls,
          overs,
          runRate,
        };
      }

      return {
        ...prev,
        match: {
          ...prev.match,
          lastSeq: Math.max(prev.match.lastSeq, msg.seq),
          currentInnings: msg.inningsNumber ?? prev.match.currentInnings,
        },
        scoreboard: nextScoreboard,
      };
    });
  }, []);

  const { status: wsStatus } = useMatchSocket({
    matchId: id,
    enabled: readyForSocket,
    initialSince: initialSeq,
    onBall: handleBall,
  });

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
              onClick={() => void loadInitialMatch()}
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

  const { match, scoreboard } = detail;
  const statusLabel =
    wsStatus === 'live'
      ? 'Live WS'
      : wsStatus === 'reconnecting'
        ? 'Reconnecting...'
        : wsStatus === 'connecting'
          ? 'Connecting...'
          : 'Disconnected';
  const statusClass =
    wsStatus === 'live'
      ? 'border-emerald-600/60 bg-emerald-500/15 text-emerald-300'
      : wsStatus === 'reconnecting'
        ? 'border-amber-600/60 bg-amber-500/15 text-amber-300'
        : 'border-slate-700 bg-slate-800/60 text-slate-300';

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
            <span className={`rounded-full border px-3 py-1 text-xs font-medium ${statusClass}`}>
              {statusLabel}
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
                <p className="mt-1 text-sm text-amber-300">Target: {scoreboard.target}</p>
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
              const inningsNum = inningsNumbers[ball.inningsId];
              return (
                <li key={`${ball.matchId}-${ball.seq}`} className="flex items-start gap-3 py-3">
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
                      {inningsNum !== undefined && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                          Inn {inningsNum}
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
