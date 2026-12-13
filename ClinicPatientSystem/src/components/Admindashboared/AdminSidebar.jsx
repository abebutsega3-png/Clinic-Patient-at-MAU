import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  ClipboardList,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import MauClinicLogo from '../MauClinicLogo.jsx';

const navigationItems = [
  { label: 'Dashboard', path: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Users Management', path: '/admin/users', icon: UsersRound },
  { label: 'Roles & Permissions', path: '/admin/roles-permissions', icon: ShieldCheck },
  { label: 'Departments / Rooms', path: '/admin/departments', icon: Building2 },
  { label: 'Reports & Analytics', path: '/admin/reports', icon: BarChart3 },
  { label: 'System Settings', path: '/admin/settings', icon: Settings },
  { label: 'Audit Logs', path: '/admin/audit-logs', icon: ClipboardList },
];

const AdminSidebar = ({ isOpen = false, onNavigate }) => (
  <aside className={`fixed left-0 top-0 z-30 flex h-screen w-64 flex-col overflow-hidden bg-[#081b33] text-slate-300 shadow-lg shadow-slate-950/30 transition-transform duration-200 ${isOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
    <div className="flex items-center gap-3 border-b border-slate-800 px-3 pb-3 pt-4 text-sm font-bold tracking-wider text-white">
      <MauClinicLogo className="h-10 w-10 rounded-lg bg-white p-1" />
      <div>
        MAU Clinic
        <span className="mt-1 block text-[10px] font-normal text-slate-400">
          Management System
        </span>
      </div>
    </div>

    <nav className="flex-1 space-y-2 overflow-y-auto px-4 py-4 scrollbar-thin scrollbar-thumb-slate-700" aria-label="System Admin navigation">
      {navigationItems.map(({ label, path, icon: Icon, end }) => (
        <NavLink
          key={path}
          to={path}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `${isActive ? 'bg-teal-600 text-white shadow-sm' : 'hover:bg-slate-800 hover:text-white'} flex items-center gap-3 rounded-xl px-3 py-3 text-xs font-semibold transition duration-150`
          }
        >
          <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.8} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>

    <div className="border-t border-slate-800 px-6 py-4 text-center">
      <p className="text-[11px] font-semibold text-slate-300">Mekdela Amba University</p>
    </div>
  </aside>
);

export default AdminSidebar;
