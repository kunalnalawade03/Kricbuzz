import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AskMatchPanel } from '../components/match/AskMatchPanel';
import { FanChatPanel } from '../components/match/FanChatPanel';
import { LeaderboardPanel } from '../components/match/LeaderboardPanel';
import { PredictionsPanel } from '../components/match/PredictionsPanel';
import { useAuth } from '../context/AuthContext';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { ApiError } from '../services/api';
import {
  fetchChatMessages,
  fetchInningsSummaries,
  fetchLeaderboard,
  fetchMatchDetail,
  fetchPredictionContext,
} from '../services/matchApi';
import type {
  BallRecord,
  ChatMessageItem,
  InningsHighlightSummary,
  LeaderboardEntry,
  MatchDetailResponse,
  PredictionContextResponse,
  PredictionRecord,
  WsBallMessage,
  WsMatchEventMessage,
} from '../types/match';
import {
  getTeamAbbreviation,
  loadCachedScorecard,
  saveCachedScorecard,
} from '../utils/offlineCache';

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
    aiCommentary: msg.replayed ? null : { text: null, status: 'PENDING' },
    createdAt: msg.createdAt,
  };
}

export function MatchPage() {
  const { id = 'demo' } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isOnline = useOnlineStatus();
  const [detail, setDetail] = useState<MatchDetailResponse | null>(null);
  const [usingCachedScorecard, setUsingCachedScorecard] = useState<string | null>(null);
  const [inningsSummaries, setInningsSummaries] = useState<InningsHighlightSummary[]>([]);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [initialSeq, setInitialSeq] = useState<number>(0);
  const [readyForSocket, setReadyForSocket] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inningsNumbers, setInningsNumbers] = useState<Record<string, number>>({});

  // Day 4 states
  const [predictionContext, setPredictionContext] = useState<PredictionContextResponse | null>(null);
  const [predictionsLoading, setPredictionsLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  const loadPredictions = useCallback(async () => {
    try {
      const data = await fetchPredictionContext(id);
      setPredictionContext(data);
    } catch {
      // Keep prior state if transient refresh fails.
    } finally {
      setPredictionsLoading(false);
    }
  }, [id]);

  const loadLeaderboard = useCallback(async () => {
    try {
      const data = await fetchLeaderboard(id);
      setLeaderboard(data.leaderboard);
    } catch {
      // Keep prior state if transient refresh fails.
    } finally {
      setLeaderboardLoading(false);
    }
  }, [id]);

  const loadChat = useCallback(async () => {
    setChatError(null);
    try {
      const data = await fetchChatMessages(id, 50);
      setChatMessages(data.messages);
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : 'Unable to load fan chat.');
    } finally {
      setChatLoading(false);
    }
  }, [id]);

  const loadSummaries = useCallback(async () => {
    try {
      const data = await fetchInningsSummaries(id);
      setInningsSummaries(data.summaries);
    } catch {
      // Optional enhancement; ignore transient failures cleanly.
    }
  }, [id]);

  const loadInitialMatch = useCallback(async () => {
    setLoading(true);
    setReadyForSocket(false);
    setError(null);

    try {
      const data = await fetchMatchDetail(id);
      setDetail(data);
      setUsingCachedScorecard(null);
      saveCachedScorecard(id, data);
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
      const cached = loadCachedScorecard(id);
      if (cached) {
        setDetail(cached.detail);
        setUsingCachedScorecard(cached.savedAt);
        const map: Record<string, number> = {};
        for (const inn of cached.detail.innings) {
          map[inn.id] = inn.inningsNumber;
        }
        setInningsNumbers(map);
        setBalls([...cached.detail.recentBalls].reverse());
        setError('Showing cached scorecard — live connection unavailable.');
      } else if (err instanceof ApiError) {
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
    setPredictionsLoading(true);
    setLeaderboardLoading(true);
    setChatLoading(true);
    void loadPredictions();
    void loadLeaderboard();
    void loadChat();
    void loadSummaries();
  }, [loadInitialMatch, loadPredictions, loadLeaderboard, loadChat, loadSummaries]);

  // Automatically refresh fresh data once connectivity returns.
  useEffect(() => {
    if (isOnline && usingCachedScorecard) {
      void loadInitialMatch();
      void loadPredictions();
      void loadLeaderboard();
      void loadChat();
      void loadSummaries();
    }
  }, [isOnline, usingCachedScorecard, loadInitialMatch, loadPredictions, loadLeaderboard, loadChat, loadSummaries]);

  // Refresh user-specific predictions when logging in or out.
  useEffect(() => {
    void loadPredictions();
  }, [user?.id, loadPredictions]);

  const appendChatMessage = useCallback((incoming: ChatMessageItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === incoming.id)) {
        return prev;
      }
      return [...prev, incoming].slice(-100);
    });
  }, []);

  const handlePredictionSubmitted = useCallback(
    (prediction: PredictionRecord) => {
      setPredictionContext((prev) => {
        if (!prev) return prev;
        const filtered = prev.predictions.filter((p) => p.id !== prediction.id);
        return {
          ...prev,
          predictions: [prediction, ...filtered],
        };
      });
      void loadLeaderboard();
    },
    [loadLeaderboard],
  );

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

    // Update eligible prediction over immediately as soon as a new over starts.
    setPredictionContext((prev) => {
      if (!prev) return prev;
      const incomingInn = msg.inningsNumber ?? prev.currentInnings;
      if (incomingInn === prev.currentInnings) {
        const nextEligible = msg.overNumber + 1;
        if (prev.eligibleOver !== null && nextEligible > prev.eligibleOver) {
          const valid = nextEligible <= prev.oversLimit ? nextEligible : null;
          return {
            ...prev,
            eligibleOver: valid,
            isOpen: valid !== null,
          };
        }
      } else if (incomingInn > prev.currentInnings) {
        return {
          ...prev,
          currentInnings: incomingInn,
          eligibleOver: msg.overNumber + 1 <= prev.oversLimit ? msg.overNumber + 1 : null,
          isOpen: msg.overNumber + 1 <= prev.oversLimit,
        };
      }
      return prev;
    });

    setDetail((prev) => {
      if (!prev) return prev;

      let nextScoreboard = msg.scoreboard ?? prev.scoreboard;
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

  const handleMatchEvent = useCallback(
    (evt: WsMatchEventMessage) => {
      switch (evt.type) {
        case 'commentary': {
          setBalls((prev) =>
            prev.map((ball) =>
              ball.seq === evt.seq
                ? {
                    ...ball,
                    aiCommentary: {
                      text: evt.text,
                      status: evt.status,
                      errorMessage: evt.error ?? null,
                    },
                  }
                : ball,
            ),
          );
          break;
        }

        case 'chat_message': {
          appendChatMessage({
            id: evt.message.id,
            matchId: evt.matchId,
            userId: evt.message.userId,
            user: evt.message.user,
            text: evt.message.text,
            createdAt: evt.message.createdAt,
          });
          break;
        }

        case 'leaderboard_update': {
          setLeaderboard(evt.leaderboard);
          break;
        }

        case 'prediction_locked':
        case 'prediction_settled': {
          void loadPredictions();
          break;
        }

        case 'prediction_submitted': {
          // Keep leaderboard fresh when new participants join.
          void loadLeaderboard();
          break;
        }

        case 'innings_summary': {
          setInningsSummaries((prev) => {
            const nextItem: InningsHighlightSummary = {
              matchId: evt.matchId,
              inningsNumber: evt.inningsNumber,
              highlights: evt.highlights,
              status: evt.status,
              errorMessage: evt.error ?? null,
            };
            const filtered = prev.filter((s) => s.inningsNumber !== evt.inningsNumber);
            return [nextItem, ...filtered].sort((a, b) => b.inningsNumber - a.inningsNumber);
          });
          break;
        }
      }
    },
    [appendChatMessage, loadPredictions, loadLeaderboard],
  );

  const { status: wsStatus } = useMatchSocket({
    matchId: id,
    enabled: readyForSocket,
    initialSince: initialSeq,
    onBall: handleBall,
    onEvent: handleMatchEvent,
  });

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-slate-400">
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
    <main id="main-content" className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      {(!isOnline || usingCachedScorecard) && (
        <div
          role="alert"
          className="rounded-xl border border-amber-600/60 bg-amber-950/50 px-4 py-2.5 text-sm text-amber-200"
        >
          <strong>Offline mode:</strong> Showing last cached scorecard
          {usingCachedScorecard
            ? ` from ${new Date(usingCachedScorecard).toLocaleTimeString()}`
            : ''}
          . Data may be outdated. Predictions and chat are disabled until you reconnect.
        </div>
      )}

      {error && !usingCachedScorecard && (
        <div role="alert" className="rounded-xl border border-amber-800/70 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200">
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
            <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold text-white sm:text-3xl">
              <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-black text-emerald-300">
                {getTeamAbbreviation(match.teamA)}
              </span>
              <span>
                {match.teamA} vs {match.teamB}
              </span>
              <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-xs font-black text-sky-300">
                {getTeamAbbreviation(match.teamB)}
              </span>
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
              <div className="mt-1 flex items-baseline gap-3" aria-live="polite" aria-atomic="true">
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

      {/* Day 4 Interactive Grid: Predictions, Leaderboard, Chat, Ask the Match AI */}
      <section className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <PredictionsPanel
            matchId={id}
            context={predictionContext}
            loading={predictionsLoading}
            isOnline={isOnline && !usingCachedScorecard}
            onSubmitted={handlePredictionSubmitted}
            onRefresh={() => void loadPredictions()}
          />
          <LeaderboardPanel entries={leaderboard} loading={leaderboardLoading} />
        </div>
        <div className="space-y-5">
          <FanChatPanel
            matchId={id}
            messages={chatMessages}
            loading={chatLoading}
            loadError={chatError}
            isOnline={isOnline && !usingCachedScorecard}
            onMessageAccepted={appendChatMessage}
            onRetry={() => void loadChat()}
          />
          <AskMatchPanel matchId={id} />
        </div>
      </section>

      {/* Bonus B: AI Innings Summaries */}
      {inningsSummaries.some((s) => s.status === 'GENERATED' && s.highlights.length === 3) && (
        <section className="rounded-2xl border border-indigo-800/50 bg-indigo-950/20 p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
            AI Innings Highlights
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {inningsSummaries
              .filter((s) => s.status === 'GENERATED' && s.highlights.length === 3)
              .map((summary) => (
                <div
                  key={summary.inningsNumber}
                  className="rounded-xl border border-indigo-800/40 bg-slate-950/70 p-4"
                >
                  <p className="text-xs font-bold text-indigo-300">
                    Innings {summary.inningsNumber} Summary
                  </p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-slate-200">
                    {summary.highlights.map((line, i) => (
                      <li key={`${summary.inningsNumber}-${i}`}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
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

      {/* Ball-by-ball history with async AI Commentary */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Ball-by-Ball Feed & AI Commentary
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
              const ai = ball.aiCommentary;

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

                    {/* Asynchronous AI Commentary associated strictly by seq */}
                    {ai?.status === 'GENERATED' && ai.text && (
                      <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-indigo-800/50 bg-indigo-950/30 px-2.5 py-1.5 text-xs text-indigo-200">
                        <span className="shrink-0 rounded bg-indigo-500/25 px-1 py-0.5 text-[10px] font-bold text-indigo-300">
                          AI
                        </span>
                        <span>{ai.text}</span>
                      </div>
                    )}
                    {ai?.status === 'PENDING' && (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-400" />
                        Generating AI commentary...
                      </p>
                    )}
                    {ai?.status === 'FAILED' && (
                      <p className="mt-1 text-[11px] text-slate-500 italic">
                        AI commentary unavailable{ai.errorMessage ? ` (${ai.errorMessage})` : ''}.
                      </p>
                    )}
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
