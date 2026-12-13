import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Clock3,
  CalendarClock,
  FileText,
  BarChart3,
  Megaphone,
  ClipboardList,
  Settings,
} from 'lucide-react';

const ClinicHeadSidebar = ({ isOpen = true, onNavigate, showUniversity = false }) => {
  const menuItems = [
    { label: 'Dashboard', path: '/clinic-head', icon: LayoutDashboard, end: true },
    { label: 'Staff Management', path: '/clinic-head/staff', icon: Users },
    { label: 'Staff Attendance', path: '/clinic-head/attendance', icon: Clock3 },
    { label: 'Staff Shift Management', path: '/clinic-head/shift-management', icon: CalendarClock },
    { label: 'Department Report', path: '/clinic-head/department-reports', icon: FileText },
    { label: 'Clinic Head Reports', path: '/clinic-head/reports', icon: BarChart3 },
    { label: 'Feedback & Complaints', path: '/clinic-head/feedback-complaints', icon: Megaphone },
    { label: 'Audit Log', path: '/clinic-head/audit-log', icon: ClipboardList },
    { label: 'Settings', path: '/clinic-head/settings', icon: Settings },
  ];

  return (
    <aside className={`fixed left-0 top-16 z-30 flex h-[calc(100vh-4rem)] w-64 flex-col overflow-hidden bg-gradient-to-b from-blue-950 to-slate-950 text-slate-300 shadow-xl transition-transform duration-200 ${isOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
      {/* Navigation Menu Links */}
      <nav className="flex-1 space-y-1.5 overflow-y-auto px-4 py-5 scrollbar-thin scrollbar-thumb-slate-700">
        {menuItems.map(({ label, path, icon: Icon, end }) => (
          <NavLink
            key={path}
            to={path}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all duration-150 ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-900/30'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
              }`
            }
          >
            <Icon size={18} className="shrink-0" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      {showUniversity && (
        <div className="shrink-0 border-t border-slate-700/70 px-5 py-4 text-[11px] font-semibold text-slate-300">
          Mekdela Amba University
        </div>
      )}
    </aside>
  );
};

export default ClinicHeadSidebar;