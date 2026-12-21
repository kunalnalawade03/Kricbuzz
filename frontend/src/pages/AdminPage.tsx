import { useEffect, useState } from 'react';
import { verifyAdminAccess } from '../services/authApi';
import type { AdminVerifyResponse } from '../types/auth';

export function AdminPage() {
  const [status, setStatus] = useState<'loading' | 'verified' | 'error'>('loading');
  const [result, setResult] = useState<AdminVerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    verifyAdminAccess()
      .then((res) => {
        if (active) {
          setResult(res);
          setStatus('verified');
        }
      })
      .catch((err: Error) => {
        if (active) {
          setError(err.message);
          setStatus('error');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div className="rounded-2xl border border-emerald-900/60 bg-slate-900/70 p-8">
        <h1 className="text-2xl font-bold text-white">Admin Console</h1>
        <p className="mt-2 text-sm text-slate-400">
          Server-side authorization check against <code className="text-emerald-300">GET /api/auth/admin/verify</code>.
        </p>

        {status === 'loading' && (
          <p className="mt-6 text-sm text-slate-300">Verifying admin privileges...</p>
        )}
        {status === 'verified' && result && (
          <div className="mt-6 rounded-xl border border-emerald-800/70 bg-emerald-950/40 p-4 text-sm text-emerald-200">
            Authorized by server as <span className="font-semibold">{result.role}</span> (user ID:{' '}
            <code className="text-emerald-100">{result.userId}</code>). Match management tools will
            be added in upcoming days.
          </div>
        )}
        {status === 'error' && (
          <div className="mt-6 rounded-xl border border-rose-800/70 bg-rose-950/40 p-4 text-sm text-rose-200">
            Authorization failed: {error}
          </div>
        )}
      </div>
    </main>
  );
}
