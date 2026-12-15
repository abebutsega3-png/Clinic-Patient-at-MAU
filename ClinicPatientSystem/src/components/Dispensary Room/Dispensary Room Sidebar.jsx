import React from 'react';
import {
  BarChart3,
  ClipboardList,
  History,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import MauClinicLogo from '../MauClinicLogo.jsx';

const navigationGroups = [
  {
    id: 'prescription-queue',
    label: 'Prescription Queue',
    icon: ClipboardList,
    path: '/dispensary/pending-orders',
  },
  {
    id: 'dispensing-history',
    label: 'Dispensing History',
    icon: History,
    path: '/dispensary/history',
  },
  {
    id: 'dispensary-stock',
    label: 'Dispensary Inventory',
    icon: Package,
    path: '/dispensary/stock',
  },
  {
    id: 'model20',
    label: 'Drug Requisition (Model 20)',
    icon: ReceiptText,
    path: '/dispensary/model20',
  },
  {
    id: 'model22',
    label: 'Stock Receiving (Model 22)',
    icon: Package,
    path: '/dispensary/model22',
  },
  {
    id: 'department-report',
    label: 'Department Report',
    icon: BarChart3,
    path: '/dispensary/department-report',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    path: '/dispensary/settings',
  },
];

const DispensaryRoomSidebar = ({ isOpen = true, onNavigate }) => {
  return (
    <aside
      className={`fixed left-0 top-0 z-30 flex h-screen w-64 flex-col overflow-hidden bg-[#081b33] text-slate-300 shadow-xl transition-transform duration-200 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      } lg:translate-x-0`}
    >
      {/* 1. Header & MAU Branding */}
      <div className="flex items-center gap-3 border-b border-slate-700/60 px-5 py-4 text-white">
        <MauClinicLogo className="h-10 w-10" />
        <div>
          <h2 className="text-xs font-bold tracking-wide leading-tight">PHARMACY / DISPENSARY</h2>
          <p className="text-[11px] text-amber-400 font-medium leading-tight">Mekdela Amba University</p>
        </div>
      </div>

      {/* 2. Navigation Menu */}
      <nav aria-label="Pharmacy and Dispensary navigation" className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {/* Main Dashboard Link */}
        <NavLink
          to="/dispensary"
          end
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
              isActive
                ? 'bg-sky-600 text-white shadow-md'
                : 'text-slate-300 hover:bg-[#162A45] hover:text-white'
            }`
          }
        >
          <div className="flex items-center gap-3">
            <LayoutDashboard size={16} className="shrink-0" aria-hidden="true" />
            <span>Dashboard</span>
          </div>
        </NavLink>

        {/* Categories Links (No sub-items array) */}
        {navigationGroups.map(({ id, label, icon: Icon, path }) => (
          <NavLink
            key={id}
            to={path}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                isActive
                  ? 'bg-sky-600 text-white shadow-md'
                  : 'text-slate-300 hover:bg-[#162A45] hover:text-white'
              }`
            }
          >
            <div className="flex items-center gap-3">
              <Icon size={16} className="shrink-0 text-sky-400" aria-hidden="true" />
              <span>{label}</span>
            </div>
          </NavLink>
        ))}
      </nav>

      {/* 3. Footer Branding */}
      <div className="border-t border-slate-800 bg-[#071324] p-3 text-center">
        <p className="text-[11px] font-semibold text-slate-200">Mekdela Amba University</p>
        <p className="text-[10px] font-bold text-amber-400 italic">( MAU Clinic )</p>
      </div>
    </aside>
  );
};

export default DispensaryRoomSidebar;