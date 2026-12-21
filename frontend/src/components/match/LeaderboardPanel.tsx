import type { LeaderboardEntry } from '../../types/match';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  loading: boolean;
}

export function LeaderboardPanel({ entries, loading }: LeaderboardPanelProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Prediction Leaderboard</h2>
        <span className="text-[11px] text-slate-400">Live rankings</span>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-400">Loading leaderboard...</p>
      ) : entries.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-5 text-center text-xs text-slate-400">
          No predictions settled yet. Make a prediction to appear on the leaderboard.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="pb-2 pr-2">#</th>
                <th className="pb-2 pr-2">Fan</th>
                <th className="pb-2 pr-2 text-right">Pts</th>
                <th className="pb-2 pr-2 text-right">Correct</th>
                <th className="pb-2 text-right">Acc</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {entries.map((entry) => (
                <tr key={entry.userId}>
                  <td className="py-2 pr-2 font-mono text-slate-400">
                    {entry.rank === 1 ? (
                      <span className="font-bold text-amber-300">1</span>
                    ) : (
                      entry.rank
                    )}
                  </td>
                  <td className="py-2 pr-2 font-medium text-white truncate max-w-[140px]">
                    {entry.name}
                  </td>
                  <td className="py-2 pr-2 text-right font-bold text-emerald-400">
                    {entry.totalPoints}
                  </td>
                  <td className="py-2 pr-2 text-right text-slate-300">
                    {entry.correctPredictions}/{entry.totalPredictions}
                  </td>
                  <td className="py-2 text-right text-slate-300">
                    {entry.accuracy.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
