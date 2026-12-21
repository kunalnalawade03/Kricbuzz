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
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-slate-950"
      >
        Skip to main content
      </a>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3.5">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-base font-bold tracking-tight sm:text-lg"
          aria-label="Krikbuzz Live home"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-sm font-black text-slate-950">
            KL
          </span>
          <span className="whitespace-nowrap">
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-1.5 text-xs sm:gap-2.5 sm:text-sm">
          <Link
            to="/matches/demo"
            className="rounded-lg px-2.5 py-1.5 font-medium text-emerald-300 transition hover:bg-emerald-900/40"
          >
            Live Match
          </Link>
          {user ? (
            <>
              <Link
                to="/profile"
                className="rounded-lg px-2.5 py-1.5 font-medium text-slate-200 transition hover:bg-slate-800"
              >
                <span className="max-w-[110px] truncate inline-block align-bottom">{user.name}</span>
                <span className="ml-1.5 hidden rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 sm:inline">
                  {user.role}
                </span>
              </Link>
              {user.role === 'ADMIN' && (
                <Link
                  to="/admin"
                  className="rounded-lg border border-emerald-700/60 px-2.5 py-1.5 font-medium text-emerald-300 transition hover:bg-emerald-900/40"
                >
                  Admin
                </Link>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg bg-slate-800 px-2.5 py-1.5 font-medium text-slate-200 transition hover:bg-slate-700"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-2.5 py-1.5 font-medium text-slate-300 transition hover:text-white"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 transition hover:bg-emerald-400"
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
