import { useState, type FormEvent } from 'react';
import { ApiError } from '../../services/api';
import { askMatchQuestionApi } from '../../services/matchApi';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many runs were scored in the last over?',
  'Who took the most wickets?',
  'What is the current team score?',
];

interface AskMatchPanelProps {
  matchId: string;
}

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    setLastQuestion(trimmed);
    setAnswer(null);

    try {
      const result = await askMatchQuestionApi(matchId, trimmed);
      setAnswer(result.answer);
      setQuestion('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the Ask the Match AI assistant right now.');
      }
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Ask the Match AI</h2>
          <p className="text-[11px] text-slate-400">
            Strictly grounded in verified PostgreSQL match statistics
          </p>
        </div>
        <span className="rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-300">
          AI Assistant
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(q)}
            className="rounded-full border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-indigo-400 hover:text-indigo-200 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleFormSubmit} className="mt-3 flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={400}
          placeholder="Ask about scores, batters, run rate, last over..."
          disabled={loading}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="shrink-0 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>

      {loading && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-3 text-xs text-slate-400">
          Querying verified match stats and preparing answer...
        </div>
      )}

      {!loading && answer && (
        <div className="mt-3 rounded-xl border border-indigo-700/50 bg-indigo-950/30 p-3.5">
          {lastQuestion && (
            <p className="text-[11px] font-medium text-indigo-300">Q: {lastQuestion}</p>
          )}
          <p className="mt-1 text-sm text-slate-100">{answer}</p>
        </div>
      )}

      {!loading && error && (
        <div className="mt-3 rounded-xl border border-rose-700/60 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
    </section>
  );
}
