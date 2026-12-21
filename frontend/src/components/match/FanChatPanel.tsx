import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api';
import { postChatMessageApi } from '../../services/matchApi';
import type { ChatMessageItem } from '../../types/match';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageItem[];
  loading: boolean;
  loadError: string | null;
  isOnline?: boolean;
  onMessageAccepted: (message: ChatMessageItem) => void;
  onRetry?: () => void;
}

export function FanChatPanel({
  matchId,
  messages,
  loading,
  loadError,
  isOnline = true,
  onMessageAccepted,
  onRetry,
}: FanChatPanelProps) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'rate' | 'moderation'; message: string } | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || !user || !isOnline) return;

    setSending(true);
    setFeedback(null);

    try {
      const { message } = await postChatMessageApi(matchId, trimmed);
      onMessageAccepted(message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setFeedback({
            kind: 'rate',
            message: err.message || 'Slow down! Maximum 5 messages per 10 seconds.',
          });
        } else if (err.status === 422) {
          setFeedback({
            kind: 'moderation',
            message: err.message || 'Message rejected by content moderation.',
          });
        } else {
          setFeedback({
            kind: 'error',
            message: err.message || 'Could not send message right now.',
          });
        }
      } else {
        setFeedback({
          kind: 'error',
          message: 'Network error while sending message.',
        });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex h-[420px] flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-white">Fan Chat</h2>
          <p className="text-[11px] text-slate-400">Moderated live • Max 5 msgs / 10s</p>
        </div>
        <span className="text-[11px] text-slate-500">{messages.length} messages</span>
      </div>

      <div className="mt-3 flex-1 overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 space-y-2.5">
        {loading ? (
          <p className="text-center text-xs text-slate-400 py-8">Loading chat history...</p>
        ) : loadError ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs text-rose-300">{loadError}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg border border-rose-700/60 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/50"
              >
                Retry
              </button>
            )}
          </div>
        ) : messages.length === 0 ? (
          <p className="text-center text-xs text-slate-500 py-8">
            No messages yet. Start the match conversation!
          </p>
        ) : (
          messages.map((msg) => {
            const isOwn = user?.id === msg.userId;
            return (
              <div
                key={msg.id}
                className={`rounded-lg px-3 py-2 text-xs ${
                  isOwn
                    ? 'border border-emerald-700/50 bg-emerald-950/40'
                    : 'border border-slate-800 bg-slate-900/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-semibold ${isOwn ? 'text-emerald-300' : 'text-sky-300'}`}>
                    {msg.user}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1 text-slate-200 break-words">{msg.text}</p>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {feedback && (
        <div
          className={`mt-2 rounded-lg border px-3 py-1.5 text-xs ${
            feedback.kind === 'rate'
              ? 'border-amber-700/60 bg-amber-500/15 text-amber-200'
              : feedback.kind === 'moderation'
                ? 'border-rose-700/60 bg-rose-500/15 text-rose-200'
                : 'border-rose-800/60 bg-rose-950/40 text-rose-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {user ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 flex gap-2">
          <input
            type="text"
            aria-label="Chat message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            placeholder={isOnline ? 'Say something about the match...' : 'Offline — chat disabled'}
            disabled={sending || !isOnline}
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={sending || !isOnline || !text.trim()}
            className="shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? '...' : 'Send'}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-center text-xs text-slate-400">
          <Link to="/login" className="font-semibold text-emerald-400 hover:underline">
            Log in
          </Link>{' '}
          to join the live fan chat.
        </p>
      )}
    </section>
  );
}
