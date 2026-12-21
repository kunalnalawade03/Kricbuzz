import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../services/api';
import { verifyAdminAccess } from '../services/authApi';
import { fetchMatches, simulateMatchAction } from '../services/matchApi';
import type { AdminVerifyResponse } from '../types/auth';
import type { MatchSummaryItem } from '../types/match';

export function AdminPage() {
  const [status, setStatus] = useState<'loading' | 'verified' | 'error'>('loading');
  const [result, setResult] = useState<AdminVerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyMatch, setBusyMatch] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [verifyRes, matchesRes] = await Promise.all([verifyAdminAccess(), fetchMatches()]);
      setResult(verifyRes);
      setMatches(matchesRes.matches);
      setStatus('verified');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSimulate(matchId: string, action: 'step' | 'start' | 'stop') {
    setBusyMatch(`${matchId}-${action}`);
    setActionMsg(null);
    try {
      const res = await simulateMatchAction(matchId, action);
      setActionMsg(
        `Action "${action}" completed for "${matchId}" (simulator running: ${res.simulator.running ? 'yes' : 'no'}).`,
      );
      const refreshed = await fetchMatches();
      setMatches(refreshed.matches);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? `Error: ${err.message}` : 'Simulator action failed.');
    } finally {
      setBusyMatch(null);
    }
  }

  return (
    <main id="main-content" className="mx-auto max-w-4xl px-4 py-10 space-y-6">
      <div className="rounded-2xl border border-emerald-900/60 bg-slate-900/70 p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-white">Admin Console</h1>
        <p className="mt-2 text-sm text-slate-400">
          Server-side authorization check against{' '}
          <code className="text-emerald-300">GET /api/auth/admin/verify</code> and simulator
          controls via <code className="text-emerald-300">POST /api/matches/:id/simulate</code>.
        </p>

        {status === 'loading' && (
          <p className="mt-6 text-sm text-slate-300">Verifying admin privileges...</p>
        )}
        {status === 'verified' && result && (
          <div className="mt-6 rounded-xl border border-emerald-800/70 bg-emerald-950/40 p-4 text-sm text-emerald-200">
            Authorized by server as <span className="font-semibold">{result.role}</span> (user ID:{' '}
            <code className="text-emerald-100">{result.userId}</code>).
          </div>
        )}
        {status === 'error' && (
          <div className="mt-6 rounded-xl border border-rose-800/70 bg-rose-950/40 p-4 text-sm text-rose-200">
            Authorization failed: {error}
          </div>
        )}
      </div>

      {status === 'verified' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Match Simulator Controls</h2>
            <span className="text-xs text-slate-400">{matches.length} matches</span>
          </div>

          {actionMsg && (
            <div
              role="status"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-emerald-300"
            >
              {actionMsg}
            </div>
          )}

          {matches.length === 0 ? (
            <p className="text-sm text-slate-400">No matches found in PostgreSQL.</p>
          ) : (
            <ul className="space-y-3">
              {matches.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/matches/${m.id}`}
                      className="font-semibold text-white hover:text-emerald-300"
                    >
                      {m.teamA} vs {m.teamB}
                    </Link>
                    <p className="text-xs text-slate-400">
                      ID: <code>{m.id}</code> • Status: {m.status} • Deliveries:{' '}
                      {m.totalDeliveries}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyMatch !== null}
                      onClick={() => void handleSimulate(m.id, 'step')}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      Step Ball
                    </button>
                    <button
                      type="button"
                      disabled={busyMatch !== null}
                      onClick={() => void handleSimulate(m.id, 'start')}
                      className="rounded-lg border border-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-950 disabled:opacity-50"
                    >
                      Start Loop
                    </button>
                    <button
                      type="button"
                      disabled={busyMatch !== null}
                      onClick={() => void handleSimulate(m.id, 'stop')}
                      className="rounded-lg border border-rose-700 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-950 disabled:opacity-50"
                    >
                      Stop Loop
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
