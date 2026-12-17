import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const navLinkClass = ({ isActive }) =>
    `text-sm font-medium transition-colors ${
      isActive ? 'text-slate-900 underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
    }`;

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            to="/planner"
            className="text-lg font-bold tracking-tight text-slate-900"
          >
            BazaarBol
          </Link>

          <nav className="flex items-center gap-4" aria-label="Main navigation">
            <NavLink to="/planner" className={navLinkClass}>
              AI Planner
            </NavLink>
            <NavLink to="/households" className={navLinkClass}>
              Households
            </NavLink>
            <NavLink to="/recipes" className={navLinkClass}>
              Saved Recipes
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-4">
          {user && (
            <div className="hidden text-right text-sm sm:block">
              <p className="font-medium text-slate-800">{user.name}</p>
              <p className="text-xs text-slate-500">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
