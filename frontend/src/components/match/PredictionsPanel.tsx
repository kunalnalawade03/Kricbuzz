import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api';
import { submitPredictionApi } from '../../services/matchApi';
import type {
  PredictionBucket,
  PredictionContextResponse,
  PredictionRecord,
} from '../../types/match';

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

interface PredictionsPanelProps {
  matchId: string;
  context: PredictionContextResponse | null;
  loading: boolean;
  isOnline?: boolean;
  onSubmitted: (prediction: PredictionRecord) => void;
  onRefresh: () => void;
}

export function PredictionsPanel({
  matchId,
  context,
  loading,
  isOnline = true,
  onSubmitted,
  onRefresh,
}: PredictionsPanelProps) {
  const { user } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const eligibleOver = context?.eligibleOver ?? null;
  const currentInnings = context?.currentInnings ?? 1;
  const existingForEligible =
    eligibleOver !== null
      ? context?.predictions.find(
          (p) => p.inningsNumber === currentInnings && p.overNumber === eligibleOver,
        ) ?? null
      : null;

  const isLocked = !isOnline || !context?.isOpen || eligibleOver === null;
  const canSubmit = Boolean(user) && isOnline && !isLocked && !existingForEligible && !submitting;

  async function handleSubmit() {
    if (!canSubmit || !selectedBucket || eligibleOver === null) return;
    setSubmitting(true);
    setError(null);
    setConfirmation(null);

    try {
      const { prediction } = await submitPredictionApi(matchId, {
        innings: currentInnings,
        over: eligibleOver,
        bucket: selectedBucket,
      });
      onSubmitted(prediction);
      setConfirmation(
        `Locked in "${prediction.bucket}" for Inn ${prediction.inningsNumber}, Over ${prediction.overNumber}!`,
      );
      setSelectedBucket(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.status === 409) {
          onRefresh();
        }
      } else {
        setError('Unable to submit prediction right now.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Over Predictions</h2>
          <p className="text-xs text-slate-400">
            Exact bucket: <span className="text-emerald-400 font-semibold">10 pts</span> • Adjacent:{' '}
            <span className="text-amber-300 font-semibold">3 pts</span>
          </p>
        </div>

        {loading ? (
          <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-[11px] text-slate-300">
            Loading...
          </span>
        ) : isLocked ? (
          <span className="rounded-full border border-rose-700/60 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
            Locked
          </span>
        ) : (
          <span className="rounded-full border border-emerald-600/60 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
            Open: Inn {currentInnings}, Over {eligibleOver}
          </span>
        )}
      </div>

      {/* Upcoming over selector */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            {eligibleOver !== null
              ? `Predict total runs in Over ${eligibleOver} (incl. extras)`
              : 'No upcoming over available for predictions right now.'}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {BUCKETS.map((bucket) => {
            const active =
              existingForEligible?.bucket === bucket ||
              (!existingForEligible && selectedBucket === bucket);
            return (
              <button
                key={bucket}
                type="button"
                disabled={!canSubmit}
                onClick={() => {
                  setError(null);
                  setConfirmation(null);
                  setSelectedBucket(bucket);
                }}
                className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-950/70 text-slate-200 hover:border-slate-500'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {bucket}
              </button>
            );
          })}
        </div>

        {!user && (
          <p className="mt-3 text-xs text-slate-400">
            <Link to="/login" className="font-semibold text-emerald-400 hover:underline">
              Log in
            </Link>{' '}
            to submit predictions and climb the match leaderboard.
          </p>
        )}

        {user && existingForEligible && (
          <div className="mt-3 rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
            Submitted <span className="font-bold">{existingForEligible.bucket}</span> for Inn{' '}
            {existingForEligible.inningsNumber}, Over {existingForEligible.overNumber} — Status:{' '}
            <span className="font-semibold">{existingForEligible.status}</span>
          </div>
        )}

        {user && !existingForEligible && !isLocked && (
          <button
            type="button"
            disabled={!selectedBucket || submitting}
            onClick={() => void handleSubmit()}
            className="mt-3 w-full rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? 'Submitting...'
              : selectedBucket
                ? `Submit "${selectedBucket}" for Over ${eligibleOver}`
                : 'Select a run bucket'}
          </button>
        )}

        {confirmation && (
          <p className="mt-2.5 rounded-lg border border-emerald-700/60 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
            {confirmation}
          </p>
        )}
        {error && (
          <p className="mt-2.5 rounded-lg border border-rose-700/60 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
            {error}
          </p>
        )}
      </div>

      {/* User's prediction history */}
      {user && context && context.predictions.length > 0 && (
        <div className="mt-5 border-t border-slate-800 pt-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Your Predictions
          </h3>
          <ul className="mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {context.predictions.map((p) => {
              const badgeClass =
                p.status === 'SETTLED'
                  ? (p.pointsAwarded ?? 0) === 10
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-600/50'
                    : (p.pointsAwarded ?? 0) === 3
                      ? 'bg-amber-500/20 text-amber-300 border-amber-600/50'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  : p.status === 'LOCKED'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-700/50'
                    : 'bg-sky-500/15 text-sky-300 border-sky-700/50';

              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-200">
                      Inn {p.inningsNumber} • Ov {p.overNumber}
                    </span>{' '}
                    <span className="text-slate-400">pick:</span>{' '}
                    <span className="font-mono font-bold text-white">{p.bucket}</span>
                    {p.status === 'SETTLED' && p.actualRuns !== null && (
                      <span className="ml-2 text-slate-400">
                        actual: <span className="text-slate-200">{p.actualRuns}r</span> ({p.actualBucket})
                      </span>
                    )}
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                    {p.status === 'SETTLED' ? `+${p.pointsAwarded ?? 0} pts` : p.status}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
