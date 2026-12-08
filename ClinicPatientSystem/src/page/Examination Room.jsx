import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import ExaminationRoomNavbar from '../components/Examination Room/ExaminationRoomNavbar.jsx';
import ExaminationRoomSidebar from '../components/Examination Room/ExaminationRoomSidbar.jsx';
import ExaminationDashboard from '../components/Examination Room/ExaminationDashboard.jsx';
import { useAuth } from '../components/context/AuthContext.jsx';

const ExaminationRoom = () => {
	const location = useLocation();
	const navigate = useNavigate();
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const [activeItem, setActiveItem] = useState(
		() => {
			const section = new URLSearchParams(location.search).get('section') || '';
			const pathSection = location.pathname.split('/').pop() || '';
			if (
				['folder-return', 'folders-return', 'Folder & Card Return', 'Folders & Room Returns'].includes(section)
				|| ['folder-return', 'folders-return'].includes(pathSection)
			) {
				return 'Folder & Card Return';
			}
			const savedItem = sessionStorage.getItem('examination-active-item');
			return savedItem === 'Patient Examination & Diagnosis' ? 'In Consultation' : savedItem || 'Dashboard';
		},
	);
	const [queueSummary, setQueueSummary] = useState({ queueCount: 0, labRequestsCount: 0 });
	const { user, token, loading } = useAuth();
	const userRoles = [user?.activeRole, user?.role, ...(user?.roles || []), user?.position, user?.department]
		.filter(Boolean)
		.map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' '));

	if (loading) {
		return (
			<div className="grid min-h-screen place-items-center bg-slate-50">
				<div className="text-center">
					<div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-teal-600" />
					<p className="mt-3 text-sm font-semibold text-slate-600">Loading Examination Room…</p>
				</div>
			</div>
		);
	}
	if (!user || !token) {
		return <Navigate to="/login" replace state={{ from: location, message: 'Your session has expired or you are not signed in. Please sign in again.' }} />;
	}
	if (user.mustChangePassword) {
		return <Navigate to="/change-password" replace />;
	}
	if (!userRoles.some((role) => role.includes('examination') || role.includes('exam room') || role.includes('doctor'))) {
		return <Navigate to="/" replace />;
	}

	const selectActiveItem = (item) => {
		setActiveItem(item);
		sessionStorage.setItem('examination-active-item', item);
		setSidebarOpen(false);
		if (item === 'Folder & Card Return') {
			navigate('/examination-room/folder-return');
		} else if (['/examination-room/folder-return', '/examination-room/folders-return'].includes(location.pathname)) {
			navigate('/examination-room');
		}
	};

	return (
		<div className="min-h-screen bg-slate-50">
			{sidebarOpen && (
				<button
					type="button"
					aria-label="Close navigation menu"
					className="fixed inset-0 z-20 bg-slate-950/40 lg:hidden"
					onClick={() => setSidebarOpen(false)}
				/>
			)}
			<ExaminationRoomSidebar
				activeItem={activeItem}
				queueCount={queueSummary.queueCount}
				labRequestsCount={queueSummary.labRequestsCount}
				setActiveItem={selectActiveItem}
				isOpen={sidebarOpen}
			/>
			<div className="min-h-screen lg:pl-64">
				<ExaminationRoomNavbar
					onToggleSidebar={() => setSidebarOpen((open) => !open)}
					onNavigate={selectActiveItem}
				/>
				<main className={['Patient Queue', 'Patient Examination', 'Patient Examination & Diagnosis', 'In Consultation', 'Current Consultation', 'Treatment & Procedures'].includes(activeItem)
					? 'p-2 sm:p-3 lg:p-4'
					: 'p-4 sm:p-6 lg:p-8'}>
					<ExaminationDashboard
						activeItem={activeItem}
						onNavigate={selectActiveItem}
						onQueueSummaryChange={setQueueSummary}
					/>
				</main>
			</div>
		</div>
	);
};

export default ExaminationRoom;