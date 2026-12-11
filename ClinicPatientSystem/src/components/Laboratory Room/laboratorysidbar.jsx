import {
  BarChart3,
  ChevronRight,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  Microscope,
  Settings,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import MauClinicLogo from '../MauClinicLogo.jsx';

const navigationItems = [
  { name: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { name: 'Lab Requests', label: 'Lab Requests (Queue)', icon: ClipboardList },
  { name: 'In Progress', label: 'In Progress / Sample Processing', icon: Microscope },
  { name: 'Completed Results', label: 'Completed Results / Lab Logbook', icon: History },
  { name: 'Lab Report', label: 'Lab Report', icon: BarChart3 },
  { name: 'Settings', label: 'Settings', icon: Settings },
];

export default function LaboratorySidebar({
  activePage,
  isOpen = false,
  onNavigate,
  pendingCount = 0,
}) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#081b33] text-slate-200 shadow-xl transition-transform duration-200 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      } lg:translate-x-0`}
    >
      <div className="flex items-center gap-3 border-b border-white/10 bg-teal-700 px-4 py-4">
        <MauClinicLogo className="h-11 w-11 rounded-full bg-white p-1" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">MAU Clinic</p>
          <p className="truncate text-[11px] text-teal-100">Laboratory Room</p>
        </div>
      </div>

      <nav aria-label="Laboratory Room navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navigationItems.map(({ name, label, icon: Icon }) => {
          const isActive = activePage === name;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onNavigate?.(name)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-left text-xs font-semibold transition ${
                isActive
                  ? 'bg-teal-600 text-white shadow-md'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Icon size={17} className={isActive ? 'shrink-0 text-white' : 'shrink-0 text-slate-400'} aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              {name === 'Lab Requests' && pendingCount > 0 ? (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  {pendingCount}
                </span>
              ) : <ChevronRight size={14} className="shrink-0 text-slate-500" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 bg-[#061426] p-3">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-slate-300 transition hover:bg-rose-500/15 hover:text-rose-200"
        >
          <LogOut size={17} aria-hidden="true" />
          Logout
        </button>
        <div className="mt-3 border-t border-white/10 pt-3 text-center">
          <p className="text-[10px] font-semibold text-slate-300">Mekdela Amba University</p>
          <p className="mt-0.5 text-[10px] font-bold text-amber-400">( MAU Clinic )</p>
        </div>
      </div>
    </aside>
  );
}