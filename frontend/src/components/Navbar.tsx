import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <header className="border-b border-emerald-900/60 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <Link to="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-sm font-black text-slate-950">
            KL
          </span>
          <span>
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          <Link
            to="/matches/demo"
            className="rounded-lg px-3 py-1.5 font-medium text-emerald-300 transition hover:bg-emerald-900/40"
          >
            Live Match
          </Link>
          {user ? (
            <>
              <span className="hidden text-slate-300 sm:inline">
                {user.name}
                <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                  {user.role}
                </span>
              </span>
              {user.role === 'ADMIN' && (
                <Link
                  to="/admin"
                  className="rounded-lg border border-emerald-700/60 px-3 py-1.5 font-medium text-emerald-300 transition hover:bg-emerald-900/40"
                >
                  Admin
                </Link>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-200 transition hover:bg-slate-700"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3 py-1.5 font-medium text-slate-300 transition hover:text-white"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
