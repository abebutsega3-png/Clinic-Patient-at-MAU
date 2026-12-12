import {
  LayoutDashboard,
  Users,
  UserCheck,
  FlaskConical,
  Pill,
  FileText,
  Share2,
  BarChart3,
  ClipboardList,
  History,
  Syringe,
  User,
  LogOut,
  Settings,
  Clock3,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import MauClinicLogo from '../MauClinicLogo.jsx';

export default function Sidebar({ activeItem, setActiveItem, isOpen = false, queueCount = 0, labRequestsCount = 0 }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const navMenuItems = [
    { name: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { name: 'Patient Queue', label: 'Patient Queue', icon: Users, badge: queueCount },
    { name: 'In Consultation', label: 'In Consultation', icon: UserCheck },
    { name: 'Laboratory Requests', label: 'Laboratory Requests', icon: FlaskConical, badge: labRequestsCount },
    { name: 'Laboratory Results', label: 'Laboratory Results', icon: FlaskConical },
    { name: 'Prescription & Orders', label: 'Prescription & Orders', icon: Pill },
    { name: 'Department Routing & Referrals', label: 'Department Routing & Referrals', icon: Share2 },
    { name: 'Referral Registration Log Book', label: 'Referral Registration Log Book', icon: Share2 },
    { name: 'OPD Register', label: 'OPD Register', icon: ClipboardList },
    { name: 'Folder & Card Return', label: 'Folder & Card Return', icon: ClipboardList },
    { name: 'Examination Reports', label: 'Examination Reports', icon: BarChart3 },
    { name: 'My Attendance', label: 'My Attendance', icon: Clock3 },
  ];

  return (
    <aside className={`fixed left-0 top-0 z-30 flex h-screen w-64 flex-shrink-0 flex-col justify-between bg-[#081b33] text-slate-200 shadow-xl transition-transform duration-200 ${isOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* 1. Logo & System Title */}
        <div className="flex items-center gap-3 border-b border-emerald-600 bg-emerald-700 p-4">
          <MauClinicLogo className="h-10 w-10" />
          <div>
            <h1 className="font-bold text-sm text-white tracking-wide leading-tight">
              MAU Clinic
            </h1>
            <p className="text-[11px] text-slate-300 font-medium leading-tight">
             Examination Room
            </p>
          </div>
        </div>

        {/* 2. Navigation Links */}
        <nav className="mt-1 space-y-1 px-2">
          {navMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeItem === item.name;
            return (
              <button
                key={item.name}
                onClick={() => setActiveItem && setActiveItem(item.name)}
                className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-sky-600 text-white shadow-md font-semibold'
                    : 'text-slate-300 hover:bg-[#162A45] hover:text-white'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.badge ? (
                  <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {/* 4. Footer Section */}
      <div className="shrink-0">
        <div className="px-2 py-2 border-t border-slate-700/60 space-y-1">
          <button
            type="button"
            onClick={() => setActiveItem?.('My Profile')}
            className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#162A45] hover:text-white rounded-lg transition-colors"
          >
            <User className="w-4 h-4 text-slate-400" />
            <span>My Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveItem && setActiveItem('Settings')}
            className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#162A45] hover:text-white rounded-lg transition-colors"
          >
            <Settings className="w-4 h-4 text-slate-400" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#162A45] hover:text-white rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4 text-slate-400" />
            <span>Logout</span>
          </button>
        </div>

        {/* Institution Footer */}
        <div className="relative border-t border-slate-800 bg-[#071324] p-3 text-center overflow-hidden">
          <div className="relative z-10">
            <p className="text-[11px] font-semibold text-slate-200 tracking-wider">
              Mekdela Amba University
            </p>
            <p className="text-[10px] font-bold text-amber-400 italic">
              ( MAU )
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}