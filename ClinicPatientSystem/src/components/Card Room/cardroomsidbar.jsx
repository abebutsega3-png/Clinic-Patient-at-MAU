import {
  Activity,
  FileText,
  FolderOpen,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Search,
  Settings,
  UserPlus,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import MauClinicLogo from '../MauClinicLogo.jsx';

const menuItems = [
  { label: 'Dashboard', path: '/card-room', icon: LayoutDashboard, end: true },
  { label: 'Register New Student', path: '/card-room/patients', icon: UserPlus, end: true },
  { label: 'Returning Student', path: '/card-room/returning-patients', icon: Search },
  { label: 'Queue & Room Routing', path: '/card-room/queue', icon: Activity },
  {
    label: 'Incoming (Exam & Emergency)',
    path: '/card-room/incoming-documents',
    icon: Inbox,
    badgeKey: 'incomingCount',
  },
  { label: 'Individual Folders & Cards', path: '/card-room/folders', icon: FolderOpen },
  {
    label: 'Card Room Feedback',
    path: '/card-room/feedback',
    icon: MessageSquare,
    badgeKey: 'feedbackCount',
  },
  { label: 'Card Room Report', path: '/card-room/report', icon: FileText },
  { label: 'Settings', path: '/card-room/settings', icon: Settings },
];

const CardRoomSidebar = ({
  isOpen = true,
  onNavigate,
  onLogout,
  badges = { incomingCount: 0, feedbackCount: 0 },
}) => (
  <aside
    className={`fixed left-0 top-0 z-30 flex h-screen w-64 flex-col overflow-hidden bg-[#081b33] text-slate-200 shadow-xl transition-transform duration-200 ${
      isOpen ? 'translate-x-0' : '-translate-x-full'
    } lg:translate-x-0`}
  >
    {/* Header */}
    <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5 text-white">
      <MauClinicLogo className="h-12 w-12 rounded-lg bg-white p-1" />
      <div>
        <h2 className="text-sm font-bold tracking-wide">CARD ROOM</h2>
        <span className="text-[11px] font-medium text-teal-300">MAU Clinic</span>
      </div>
    </div>

    {/* Navigation */}
    <nav aria-label="Card Room navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2">
      {menuItems.map(({ label, path, icon: Icon, end, badgeKey }) => {
        const count = badgeKey ? badges[badgeKey] : 0;

        return (
          <NavLink
            key={path}
            to={path}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[#162A45] font-semibold text-white'
                  : 'text-slate-300 hover:bg-[#162A45] hover:text-white'
              }`
            }
          >
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <Icon size={22} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </span>

            {count > 0 && (
              <span className="ml-2 shrink-0 rounded-full bg-rose-500 px-2 py-0.5 text-xs font-bold text-white">
                {count}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>

    <div className="border-t border-slate-800">
      <button
        type="button"
        onClick={onLogout}
        className="flex w-full items-center gap-3 px-6 py-3 text-sm font-medium text-slate-300 transition hover:bg-slate-900 hover:text-white"
      >
        <LogOut size={18} aria-hidden="true" />
        Logout
      </button>
      <p className="px-6 pb-3 text-[10px] font-semibold text-slate-400">Mekdela Amba University</p>
    </div>
  </aside>
);

export default CardRoomSidebar;