import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { checkHealth } from '../services/authApi';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; status: string }
  | { kind: 'error'; message: string };

export function HomePage() {
  const { user, isLoading } = useAuth();
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    checkHealth()
      .then((res) => {
        if (active) setHealth({ kind: 'ok', status: res.status });
      })
      .catch((err: Error) => {
        if (active) setHealth({ kind: 'error', message: err.message });
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-12">
      <section className="rounded-3xl border border-emerald-900/60 bg-gradient-to-br from-pitch-900 via-slate-950 to-slate-950 p-8 sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-700/50 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          Day 1 Foundation
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Krikbuzz Live
        </h1>
        <p className="mt-3 max-w-2xl text-base text-slate-300">
          Core project foundation, PostgreSQL + Prisma data models, JWT authentication, and
          role-based authorization. Live cricket simulation, WebSocket broadcasting, and AI
          features are planned for upcoming days.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Backend Health (/api/health)
            </h2>
            {health.kind === 'loading' && (
              <p className="mt-2 text-sm text-slate-300">Checking API...</p>
            )}
            {health.kind === 'ok' && (
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-emerald-400">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                Connected — status: &quot;{health.status}&quot;
              </p>
            )}
            {health.kind === 'error' && (
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-rose-400">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                Unreachable: {health.message}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Authentication Status
            </h2>
            {isLoading ? (
              <p className="mt-2 text-sm text-slate-300">Verifying session...</p>
            ) : user ? (
              <div className="mt-2 space-y-1 text-sm">
                <p className="font-semibold text-white">{user.name}</p>
                <p className="text-slate-400">{user.email}</p>
                <p className="pt-1">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                    Role: {user.role}
                  </span>
                </p>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-sm text-slate-300">Not signed in.</span>
                <Link
                  to="/signup"
                  className="text-sm font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Create an account
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/40 p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          Reserved API Modules (501 Not Implemented)
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {['/api/matches', '/api/teams', '/api/commentary', '/api/predictions', '/api/users', '/api/ai'].map(
            (route) => (
              <div
                key={route}
                className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-4 py-3 font-mono text-xs text-slate-300"
              >
                {route}
              </div>
            ),
          )}
        </div>
      </section>
    </main>
  );
}
