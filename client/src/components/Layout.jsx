import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import ChatPanel from './ChatPanel.jsx';

const ROLE_STYLE = {
  admin: 'bg-indigo-100 text-indigo-800',
  recruiter: 'bg-emerald-100 text-emerald-800',
  viewer: 'bg-slate-200 text-slate-700',
};

function NavItem({ to, children }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`
      }
    >
      {children}
    </NavLink>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [chatOpen, setChatOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={`transition-[padding] ${chatOpen ? 'xl:pr-[420px]' : ''}`}>
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
            <NavLink to="/" className="flex items-center gap-2 font-semibold text-slate-900">
              <img src="/favicon.svg" alt="" className="h-6 w-6" />
              HireTrack
            </NavLink>
            <nav className="flex flex-wrap gap-1">
              <NavItem to="/jobs">Jobs</NavItem>
              <NavItem to="/candidates">Candidates</NavItem>
              {user.role !== 'viewer' && <NavItem to="/import">Import CSV</NavItem>}
              <NavItem to="/documents">Policy docs</NavItem>
            </nav>
            <div className="ml-auto flex items-center gap-3 text-sm">
              <button
                type="button"
                onClick={() => setChatOpen((o) => !o)}
                className="rounded-md bg-indigo-50 px-3 py-1.5 font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
              >
                {chatOpen ? 'Hide assistant' : 'Ask the assistant'}
              </button>
              <span className="text-slate-700">{user.name}</span>
              <span className={`rounded px-1.5 py-0.5 text-xs font-medium capitalize ${ROLE_STYLE[user.role]}`}>{user.role}</span>
              <button type="button" onClick={logout} className="text-slate-500 hover:text-slate-900">
                Log out
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6">
          <Outlet />
        </main>
      </div>
      <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} />
    </div>
  );
}
