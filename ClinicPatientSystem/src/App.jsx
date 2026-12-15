import { useState } from 'react';
import Navbar from './components/homedashboared/Navbar.jsx';
import AdminNavbar from './components/Admindashboared/Navbar.jsx';
import AdminSidebar from './components/Admindashboared/AdminSidebar.jsx';
import AppointmentSection from './components/homedashboared/AppointmentSection.jsx';
import Footer from './components/homedashboared/Footer.jsx';
import HomePage from './page/HomePage.jsx';
import AboutPage from './page/AboutPage.jsx';
import ServicesPage from './page/ServicesPage.jsx';
import WorkingHoursPage from './page/WorkingHoursPage.jsx';
import CardRoomPublicPage from './page/CardRoomPublicPage.jsx';
import ExaminationRoomPublicPage from './page/ExaminationRoomPublicPage.jsx';
import EmergencyRoomPublicPage from './page/EmergencyRoomPublicPage.jsx';
import EmergencyRoomDashboard from './page/EmergencyRoomDashboard.jsx';
import ContactUs from './components/homedashboared/Contact us.jsx';
import LoginPage from './page/LoginPage.jsx';
import AdminDashboard from './page/AdminDashboard.jsx';
import UserManagement from './components/Admindashboared/UserManagement.jsx';
import RolesPermissions from './components/Admindashboared/RolesPermissions.jsx';
import Departments from './components/Admindashboared/Departments.jsx';
import MasterData from './components/Admindashboared/MasterData.jsx';
import AdminReports from './components/Admindashboared/AdminReports.jsx';
import SystemAdminReportAnalyticsPage from './components/Admindashboared/SystemAdminReportAnalyticsPage.jsx';
import AdminAuditLogs from './components/Admindashboared/AdminAuditLogs.jsx';
import AdminSystemSettings from './components/Admindashboared/AdminSystemSettings.jsx';
import AdminNotifications from './components/Admindashboared/AdminNotifications.jsx';
import AdminContactMessages from './components/Admindashboared/AdminContactMessages.jsx';
import ForcePasswordChange from './page/ForcePasswordChange.jsx';
import { useAuth } from './components/context/AuthContext.jsx';
import ClinicHeadDashboard from './page/ClinicHeadDashboard.jsx';
import ClinicHeadSidebar from './components/ClinicStudentHead/ClinicHeadSidbar.jsx';
import ClinicHeadNavbar from './components/ClinicStudentHead/ClinicHeadNavbar.jsx';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import ApprovalsAndRequests from './components/ClinicStudentHead/clinicheadApprovalsAndRequests.jsx';
import DutyRoster from './components/ClinicStudentHead/staffmanagmentDutyRoster.jsx';
import PharmacyAndInventory from './components/ClinicStudentHead/PharmacyAndInventory.jsx';
import ReportsAndAnalytics from './components/ClinicStudentHead/ReportsAndAnalytics.jsx';
import ClinicHeadSettings from './components/ClinicStudentHead/ClinicHeadSettings.jsx';
import DepartmentPurchaseRequests from './components/ClinicStudentHead/DepartmentPurchaseRequests.jsx';
import { ClinicHeadChangePassword, ClinicHeadProfile } from './components/ClinicStudentHead/ClinicHeadAccount.jsx';
import StaffAnnouncements from './components/ClinicStudentHead/StaffAnnouncements.jsx';
import ClinicHeadAttendance from './components/ClinicStudentHead/ClinicHeadAttendance.jsx';
import ClinicHeadDepartmentReports from './components/ClinicStudentHead/ClinicHeadDepartmentReports.jsx';
import ClinicHeadFeatureUnavailable from './components/ClinicStudentHead/ClinicHeadFeatureUnavailable.jsx';
import {
  AssignStaff,
  ShiftDashboard,
  ShiftHistory,
  ShiftList,
  ShiftRequests,
} from './components/ClinicStudentHead/shiftManagement/ShiftManagementPages.jsx';
import { ShiftManagementProvider } from './components/ClinicStudentHead/shiftManagement/ShiftManagementContext.jsx';
import DepartmentReportSubmission from './components/DepartmentReports/DepartmentReportSubmission.jsx';
import { CardRoomDashboard, CardRoomLayout, CardRoomUnavailable } from './components/Card Room/CardRoomModule.jsx';
import RegisterNewPatient, { CardRoomVisitRegistration } from './components/Card Room/RegisterNewPatient.jsx';
import CardRoomPatients from './components/Card Room/CardRoomPatients.jsx';
import CardRoomQueue from './components/Card Room/CardRoomQueue.jsx';
import IncomingExamEmergencyPage from './components/Card Room/IncomingExamEmergencyPage.jsx';
import IndividualFolderAndCardPage from './components/Card Room/IndividualFolderAndCardPage.jsx';
import CardRoomFeedbackPage from './components/Card Room/CardRoomFeedbackPage.jsx';
import CardRoomReportPage from './components/Card Room/CardRoomReportPage.jsx';
import CardRoomSettingsPage from './components/Card Room/CardRoomSettingsPage.jsx';
import CardRoomProfilePage from './components/Card Room/CardRoomProfilePage.jsx';
import CardRoomAttendancePage from './components/Card Room/CardRoomAttendancePage.jsx';
import CardRoomRecords from './components/Card Room/CardRoomRecords.jsx';
import CardRoomVisits from './components/Card Room/CardRoomVisits.jsx';
import RequestsAndProcurement from './components/Card Room/RequestsAndProcurement.jsx';
import DispensaryRoomSidebar from './components/Dispensary Room/Dispensary Room Sidebar.jsx';
import DispensaryNavbar from './components/Dispensary Room/Dispensary Navbar.jsx';
import LaboratoryRoom from './components/Laboratory Room/LaboratoryRoom.jsx';
import LaboratoryInProgress from './components/Laboratory Room/LaboratoryInProgress.jsx';
import LaboratoryLogbook from './components/Laboratory Room/LaboratoryLogbook.jsx';
import LaboratorySettings from './components/Laboratory Room/LaboratorySettings.jsx';
import DispensaryDashboard from './components/Dispensary Room/Dispensary Dashboard.jsx';
import DispensaryInventory from './components/Dispensary Room/DispensaryInventory.jsx';
import PrescriptionsDispensing from './components/Dispensary Room/Prescriptions & Dispensing.jsx';
import StoreRequisition from './components/Dispensary Room/StoreRequisition.jsx';
import { DispensaryChangePassword, DispensaryProfile, DispensarySettings } from './components/Dispensary Room/DispensaryAccount.jsx';
import MyAttendance from './components/Dispensary Room/MyAttendance.jsx';
import MyShiftRequests from './components/ClinicStudentHead/shiftManagement/MyShiftRequests.jsx';
import ExaminationRoom from './page/Examination Room.jsx';
import InjectionDressingRoom from './page/InjectionDressingRoom.jsx';

function DispensaryLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, token } = useAuth();
  const location = useLocation();
  const activeRole = String(user?.activeRole || user?.role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  const allowedRoles = ['pharmacist', 'drug store manager', 'dispensary room'];

  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  if (!allowedRoles.includes(activeRole)) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {sidebarOpen && <button type="button" aria-label="Close navigation menu" className="fixed inset-0 z-20 bg-slate-950/40 lg:hidden" onClick={() => setSidebarOpen(false)} />}
      <DispensaryRoomSidebar isOpen={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
      <div className="min-h-screen lg:pl-64">
        <DispensaryNavbar onToggleSidebar={() => setSidebarOpen((open) => !open)} />
        <main className="p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function LaboratoryLayout() {
  const { user, token } = useAuth();
  const location = useLocation();
  const roles = [
    user?.activeRole,
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    user?.position,
    user?.department,
  ]
    .filter(Boolean)
    .map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' '));

  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  if (!roles.some((role) => role.includes('lab') || role.includes('laboratory'))) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}

function MyAttendancePage() {
  const { user, token } = useAuth();
  const location = useLocation();
  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <MyAttendance />
      </main>
      <Footer />
    </div>
  );
}

function MyShiftRequestsPage() {
  const { user, token } = useAuth();
  const location = useLocation();
  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <MyShiftRequests />
      </main>
      <Footer />
    </div>
  );
}

function DispensarySection() {
  const { pathname } = useLocation();
  const currentPath = pathname.replace(/\/+$/, '');
  if (currentPath === '/dispensary/model20') {
    return <StoreRequisition initialTab="new" />;
  }
  if (currentPath === '/dispensary/model22') {
    return <StoreRequisition initialTab="history" receivingOnly />;
  }
  if (currentPath === '/dispensary/requisitions') {
    return <StoreRequisition initialTab="new" />;
  }
  if (currentPath === '/dispensary/history') {
    return <PrescriptionsDispensing initialTab="history" />;
  }
  if (currentPath === '/dispensary/department-report') {
    return <DepartmentReportSubmission />;
  }
  if (currentPath === '/dispensary/stock') {
    return <DispensaryInventory />;
  }
  if (['/dispensary/pending-orders', '/dispensary/dispense'].includes(currentPath)) {
    return <PrescriptionsDispensing />;
  }
  if (currentPath === '/dispensary/requisitions') {
    return <StoreRequisition />;
  }
  return <DispensaryDashboard />;
}

function ClinicHeadLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen bg-slate-50">
      <ClinicHeadNavbar onToggleSidebar={() => setSidebarOpen((current) => !current)} />
      {sidebarOpen && <button type="button" aria-label="Close navigation menu" className="fixed inset-x-0 bottom-0 top-16 z-20 bg-slate-950/40 lg:hidden" onClick={() => setSidebarOpen(false)} />}
      <ClinicHeadSidebar isOpen={sidebarOpen} onNavigate={() => setSidebarOpen(false)} showUniversity={location.pathname === '/clinic-head/staff'} />
      <div className="min-h-screen pt-16 lg:pl-64">
        <main className="p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function ClinicHeadShiftManagementLayout() {
  const { user, token } = useAuth();
  const location = useLocation();
  const roles = [
    user?.activeRole,
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
  ].filter(Boolean).map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' '));

  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  if (!roles.some((role) => role.includes('clinic head'))) {
    return <Navigate to="/" replace />;
  }

  return (
    <ShiftManagementProvider>
      <Outlet />
    </ShiftManagementProvider>
  );
}

function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user } = useAuth();

  if (user?.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-100">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-20 bg-slate-950/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <AdminSidebar isOpen={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
      <div className="min-h-screen lg:pl-64">
        <AdminNavbar onToggleSidebar={() => setSidebarOpen((current) => !current)} />
        <main>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/working-hours" element={<WorkingHoursPage />} />
        <Route path="/departments/card-room" element={<CardRoomPublicPage />} />
        <Route path="/departments/examination-room" element={<ExaminationRoomPublicPage />} />
        <Route path="/departments/emergency-room" element={<EmergencyRoomPublicPage />} />
        <Route path="/emergency-room/staff" element={<EmergencyRoomDashboard />} />
        <Route path="/emergency-room/staff/folder-return" element={<EmergencyRoomDashboard />} />
        <Route path="/emergency-room/staff/folders-return" element={<EmergencyRoomDashboard />} />
        <Route path="/contact" element={<><Navbar /><ContactUs /><Footer /></>} />
        <Route path="/departments" element={<Navigate to="/services" replace />} />
        <Route path="/appointments" element={<><Navbar /><AppointmentSection /><Footer /></>} />
        <Route path="/login" element={<div className="flex min-h-screen flex-col"><Navbar /><LoginPage /><Footer /></div>} />
        <Route path="/my-attendance" element={<MyAttendancePage />} />
        <Route path="/my-shift-requests" element={<MyShiftRequestsPage />} />
        <Route path="/purchase-requests" element={<DepartmentPurchaseRequests />} />
        <Route path="/announcements" element={<StaffAnnouncements />} />
        <Route path="/department-reports" element={<DepartmentReportSubmission />} />
        <Route path="/change-password" element={<div className="flex min-h-screen flex-col"><Navbar /><ForcePasswordChange /><Footer /></div>} />
        <Route path="/examination-room" element={<ExaminationRoom />} />
        <Route path="/examination-room/folder-return" element={<ExaminationRoom />} />
        <Route path="/examination-room/folders-return" element={<ExaminationRoom />} />
        <Route path="/injection-dressing" element={<InjectionDressingRoom />} />
        <Route path="/laboratory-room" element={<LaboratoryLayout />}>
          <Route index element={<LaboratoryRoom key="laboratory-dashboard" initialPage="Dashboard" />} />
          <Route path="requests" element={<LaboratoryRoom key="laboratory-requests" initialPage="Lab Requests" />} />
          <Route path="in-progress" element={<LaboratoryInProgress />} />
          <Route path="results" element={<Navigate to="/laboratory-room/in-progress" replace />} />
          <Route path="logbook" element={<LaboratoryLogbook />} />
          <Route path="report" element={<LaboratoryRoom key="laboratory-report" initialPage="Lab Report" />} />
          <Route path="settings" element={<LaboratorySettings />} />
        </Route>
        <Route path="/laboratory" element={<Navigate to="/laboratory-room" replace />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />
          <Route path="users" element={<UserManagement />} />
          <Route path="departments" element={<Departments />} />
          <Route path="master-data" element={<MasterData />} />
          <Route path="reports" element={<SystemAdminReportAnalyticsPage />} />
          <Route path="reports/details" element={<AdminReports />} />
          <Route path="contact-messages" element={<AdminContactMessages />} />
          <Route path="audit-logs" element={<AdminAuditLogs />} />
          <Route path="settings" element={<AdminSystemSettings />} />
          <Route path="notifications" element={<AdminNotifications />} />
          <Route path="announcements" element={<Navigate to="/admin/notifications" replace />} />
          <Route path="roles" element={<RolesPermissions />} />
          <Route path="roles-permissions" element={<RolesPermissions />} />
          <Route path="roles-permissions/add" element={<RolesPermissions />} />
          <Route path="profile" element={<ClinicHeadProfile />} />
        </Route>
        <Route path="/clinic-head" element={<ClinicHeadLayout />}>
          <Route index element={<ClinicHeadDashboard />} />
          <Route path="approvals" element={<ApprovalsAndRequests />} />
          <Route path="staff" element={<DutyRoster key="staff" initialView="staff" />} />
          <Route path="shift-schedule" element={<DutyRoster key="shift-schedule" initialView="roster" />} />
          <Route path="shift-management" element={<ClinicHeadShiftManagementLayout />}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<ShiftDashboard />} />
            <Route path="list" element={<ShiftList />} />
            <Route path="assign" element={<AssignStaff />} />
            <Route path="schedule" element={<Navigate to="/clinic-head/shift-management/dashboard" replace />} />
            <Route path="requests" element={<ShiftRequests />} />
            <Route path="coverage" element={<Navigate to="/clinic-head/shift-management/dashboard" replace />} />
            <Route path="history" element={<ShiftHistory />} />
          </Route>
          <Route path="inventory" element={<PharmacyAndInventory />} />
          <Route path="attendance" element={<Navigate to="/clinic-head/attendance/dashboard" replace />} />
          <Route path="attendance/dashboard" element={<ClinicHeadAttendance />} />
          <Route path="attendance/daily" element={<ClinicHeadAttendance />} />
          <Route path="attendance/records" element={<ClinicHeadAttendance />} />
          <Route path="attendance/corrections" element={<ClinicHeadAttendance />} />
          <Route path="attendance/history" element={<ClinicHeadAttendance />} />
          <Route path="attendance/monthly-report" element={<ClinicHeadAttendance />} />
          <Route path="department-reports" element={<ClinicHeadDepartmentReports />} />
          <Route
            path="feedback-complaints"
            element={(
              <ClinicHeadFeatureUnavailable
                title="Feedback & Complaints"
                message="The Clinic Head feedback and complaints feature is not configured in this project yet."
              />
            )}
          />
          <Route
            path="audit-log"
            element={(
              <ClinicHeadFeatureUnavailable
                title="Audit Log"
                message="Audit logs are currently available through the System Admin route only."
              />
            )}
          />
          <Route path="store-requisitions" element={<StoreRequisition />} />
          <Route path="reports" element={<ReportsAndAnalytics />} />
          <Route path="card-room-report" element={<CardRoomReportPage />} />
          <Route path="announcements" element={<StaffAnnouncements />} />
          <Route path="settings" element={<ClinicHeadSettings />} />
          <Route path="profile" element={<ClinicHeadProfile />} />
          <Route path="change-password" element={<ClinicHeadChangePassword />} />
        </Route>
        <Route path="/card-room" element={<CardRoomLayout />}>
          <Route index element={<CardRoomDashboard />} />
          <Route path="attendance" element={<MyAttendance />} />
          <Route path="patients" element={<RegisterNewPatient />} />
          <Route path="returning-patients" element={<CardRoomPatients />} />
          <Route path="register" element={<Navigate to="/card-room/patients" replace />} />
          <Route path="queue" element={<CardRoomQueue />} />
          <Route path="incoming-documents" element={<IncomingExamEmergencyPage />} />
          <Route path="folders" element={<IndividualFolderAndCardPage />} />
          <Route path="feedback" element={<CardRoomFeedbackPage />} />
          <Route path="report" element={<CardRoomReportPage />} />
          <Route path="attendance" element={<CardRoomAttendancePage />} />
          <Route path="profile" element={<CardRoomProfilePage />} />
          <Route path="settings" element={<CardRoomSettingsPage />} />
          <Route path="records" element={<CardRoomRecords />} />
          <Route path="reports" element={<Navigate to="/card-room/report" replace />} />
          <Route path="visits" element={<CardRoomVisits />} />
          <Route path="visits/new" element={<CardRoomVisitRegistration />} />
          <Route path="requests-and-procurement" element={<RequestsAndProcurement />} />
          <Route path="*" element={<CardRoomUnavailable />} />
        </Route>
        <Route path="/dispensary" element={<DispensaryLayout />}>
          <Route index element={<DispensaryDashboard />} />
          <Route path="profile" element={<DispensaryProfile />} />
          <Route path="change-password" element={<DispensaryChangePassword />} />
          <Route path="settings" element={<DispensarySettings />} />
          <Route path="attendance" element={<MyAttendance />} />
          <Route path="*" element={<DispensarySection />} />
        </Route>
      </Routes>
    </>
  );
}

export default App;