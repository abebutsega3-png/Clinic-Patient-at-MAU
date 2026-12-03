import {
  Activity,
  ClipboardList,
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

const menuSections = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', path: '/card-room', icon: LayoutDashboard, end: true },
    ],
  },
  {
    title: 'Patient Intake & Routing',
    items: [
      { label: 'Register New Student', path: '/card-room/patients', icon: UserPlus, end: true },
      { label: 'Returning Student', path: '/card-room/returning-patients', icon: Search },
      { label: 'Queue & Room Routing', path: '/card-room/queue', icon: Activity },
    ],
  },
  {
    title: 'Folders & Room Returns',
    items: [
      {
        label: 'Incoming (Exam & Emergency)',
        path: '/card-room/incoming-documents',
        icon: Inbox,
        badgeKey: 'incomingCount',
      },
      { label: 'Individual Folders & Cards', path: '/card-room/folders', icon: FolderOpen },
    ],
  },
  {
    title: 'Reports & System',
    items: [
      {
        label: 'Card Room Feedback',
        path: '/card-room/feedback',
        icon: MessageSquare,
        badgeKey: 'feedbackCount',
      },
      { label: 'Card Room Report', path: '/card-room/report', icon: FileText },
      { label: 'Settings', path: '/card-room/settings', icon: Settings },
    ],
  },
];

const CardRoomSidebar = ({
  isOpen = true,
  onNavigate,
  onLogout,
  badges = { incomingCount: 0, feedbackCount: 0 },
}) => (
  <aside
    className={`fixed left-0 top-0 z-30 flex h-screen w-64 flex-col overflow-hidden bg-slate-950 text-slate-300 shadow-xl transition-transform duration-200 ${
      isOpen ? 'translate-x-0' : '-translate-x-full'
    } lg:translate-x-0`}
  >
    {/* Header */}
    <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5 text-white">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600">
        <ClipboardList size={21} aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-sm font-bold tracking-wide">CARD ROOM</h2>
        <span className="text-[11px] font-medium text-teal-300">MAU Clinic</span>
      </div>
    </div>

    {/* Navigation */}
    <nav aria-label="Card Room navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {menuSections.map((section) => (
        <div key={section.title} className="space-y-1">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {section.title}
          </p>

          {section.items.map(({ label, path, icon: Icon, end, badgeKey }) => {
            const count = badgeKey ? badges[badgeKey] : 0;

            return (
              <NavLink
                key={path}
                to={path}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] font-medium transition ${
                    isActive
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Icon size={18} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 leading-4">{label}</span>
                </span>

                {count > 0 && (
                  <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                    {count}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>

    {/* Logout */}
    <button
      type="button"
      onClick={onLogout}
      className="flex items-center gap-3 border-t border-slate-800 px-6 py-4 text-sm font-medium text-slate-300 transition hover:bg-slate-900 hover:text-white"
    >
      <LogOut size={18} aria-hidden="true" />
      Logout
    </button>
  </aside>
);

export default CardRoomSidebar;