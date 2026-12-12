import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  FileText,
  FolderOpen,
  Pencil,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../components/context/AuthContext.jsx';
import IndividualFolderAndCardDetailModal from '../../components/Card Room/IndividualFolderAndCardDetailModal.jsx';
import IndividualFolderAndCardEditModal from '../../components/Card Room/IndividualFolderAndCardEditModal.jsx';
import { fetchIndividualFolderAndCards, fetchIndividualFolderAndCardDetail } from '../../services/individualFolderAndCardApi.js';

const pageSize = 25;
const statusFilters = [
  { value: 'all', label: 'All' },
  { value: 'In Card Room', label: 'In Card Room' },
  { value: 'With Examination Room', label: 'With Examination Room' },
  { value: 'With Emergency Room', label: 'With Emergency Room' },
  { value: 'Pending Return', label: 'Pending Return' },
];

const getErrorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load the Individual Folders & Cards archive.';

const displayName = (value) => String(value || '')
  .trim()
  .toLocaleLowerCase()
  .replace(/(^|[\s'-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const displayStudentName = (folder) => {
  const firstName = displayName(folder.first_name);
  const fatherName = displayName(folder.father_name);
  if (firstName || fatherName) return [firstName, fatherName].filter(Boolean).join(' ');
  return displayName(folder.full_name).split(/\s+/).slice(0, 2).join(' ');
};

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const isFolderAvailable = (status) =>
  ['In Card Room', 'Available', 'Available in Card Room'].includes(status);

const statusTone = (status) => {
  if (isFolderAvailable(status)) return 'bg-emerald-50 text-emerald-800';
  if (status === 'With Emergency Room') return 'bg-rose-50 text-rose-800';
  if (status === 'With Examination Room') return 'bg-blue-50 text-blue-800';
  return 'bg-amber-50 text-amber-800';
};

function FilterPills({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Filter folders by status">
      {statusFilters.map((filter) => (
        <button
          type="button"
          key={filter.value}
          aria-pressed={value === filter.value}
          onClick={() => onChange(filter.value)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            value === filter.value
              ? 'bg-teal-700 text-white'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}

function FolderTableSkeleton() {
  return (
    <div role="status" aria-label="Loading Individual Folders" className="animate-pulse divide-y divide-slate-100">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="grid gap-3 px-4 py-4 sm:grid-cols-5 sm:items-center">
          {[0, 1, 2, 3, 4].map((cell) => <span key={cell} className="h-4 rounded bg-slate-100" />)}
        </div>
      ))}
    </div>
  );
}

export default function IndividualFolderAndCardPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [folderStatus, setFolderStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [folders, setFolders] = useState([]);
  const [summary, setSummary] = useState({ totalFolders: 0, inCardRoom: 0, withRooms: 0, pendingReturn: 0 });
  const [pendingFolderReturnAlert, setPendingFolderReturnAlert] = useState({
    enabled: true,
    thresholdHours: 4,
    overdueCount: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [toast, setToast] = useState('');
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [folderDetail, setFolderDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [editingFolder, setEditingFolder] = useState(null);

  const filters = useMemo(() => ({
    ...(search ? { search } : {}),
    folder_status: folderStatus,
    page,
    limit: pageSize,
  }), [folderStatus, page, search]);

  const refresh = useCallback(() => {
    setError('');
    setLoading(true);
    setRefreshKey((current) => current + 1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnected = () => setSocketConnected(true);
    const handleDisconnected = () => setSocketConnected(false);
    const handleFolderChanged = () => refresh();
    socket.on('connect', handleConnected);
    socket.on('disconnect', handleDisconnected);
    socket.on('folder:updated', handleFolderChanged);
    socket.on('incoming:updated', handleFolderChanged);
    socket.on('queue:updated', handleFolderChanged);
    return () => {
      socket.off('connect', handleConnected);
      socket.off('disconnect', handleDisconnected);
      socket.off('folder:updated', handleFolderChanged);
      socket.off('incoming:updated', handleFolderChanged);
      socket.off('queue:updated', handleFolderChanged);
      socket.disconnect();
    };
  }, [refresh, token]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchIndividualFolderAndCards(token, filters, controller.signal)
      .then((result) => {
        if (!active) return;
        setFolders(Array.isArray(result?.records) ? result.records : []);
        setSummary((current) => ({ ...current, ...(result?.summary || {}) }));
        setPendingFolderReturnAlert(result?.pendingFolderReturnAlert || {
          enabled: true,
          thresholdHours: 4,
          overdueCount: 0,
        });
        setPagination(result?.pagination || { page: 1, pages: 0, total: 0 });
        setError('');
      })
      .catch((loadError) => {
        if (active && !controller.signal.aborted) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, refreshKey, token]);

  useEffect(() => {
    if (!selectedFolder?.id) return undefined;
    const controller = new AbortController();
    fetchIndividualFolderAndCardDetail(token, selectedFolder.id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setFolderDetail(result);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setDetailError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selectedFolder, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const closeDetails = () => {
    setSelectedFolder(null);
    setFolderDetail(null);
    setDetailLoading(false);
    setDetailError('');
  };

  const openFolder = (folder) => {
    setDetailLoading(true);
    setDetailError('');
    setFolderDetail(null);
    setSelectedFolder(folder);
  };

  const openRouteWorkflow = (folder) => {
    closeDetails();
    navigate(`/card-room/returning-patients?student=${encodeURIComponent(folder.mrn)}`);
  };

  const handleSaved = (updatedFolder, message) => {
    setFolders((current) => current.map((folder) =>
      folder.id === updatedFolder.id ? { ...folder, ...updatedFolder } : folder
    ));
    setFolderDetail((current) => current
      ? { ...current, folder: { ...current.folder, ...updatedFolder } }
      : current);
    setEditingFolder(null);
    setToast(message);
    refresh();
  };

  const kpis = [
    { label: 'Total Folders', value: summary.totalFolders, icon: FolderOpen, tone: 'bg-teal-50 text-teal-700' },
    { label: 'In Card Room', value: summary.inCardRoom, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'With Rooms', value: summary.withRooms, icon: ClipboardList, tone: 'bg-blue-50 text-blue-700' },
    { label: 'Pending Return', value: summary.pendingReturn, icon: AlertCircle, tone: 'bg-amber-50 text-amber-700' },
  ];

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-teal-700">MAU Tulu Awuliya Campus · Card Room</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Individual Folders &amp; Cards</h1>
          <p className="mt-1 text-sm text-slate-500">Master archive of each student's FMOH Individual Folder and its contained Patient Card history.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
            {socketConnected ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
            {socketConnected ? 'Live updates' : 'Reconnecting'}
          </span>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      <section aria-label="Individual Folder summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <article key={label} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19} aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-0.5 text-2xl font-bold leading-none text-slate-900">{value}</p>
            </div>
          </article>
        ))}
      </section>

      {pendingFolderReturnAlert.enabled && pendingFolderReturnAlert.overdueCount > 0 && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertCircle size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            <strong>{pendingFolderReturnAlert.overdueCount} folder{pendingFolderReturnAlert.overdueCount === 1 ? '' : 's'}</strong>
            {' '}awaiting Card Room receipt for more than {pendingFolderReturnAlert.thresholdHours} hours. Follow up with Examination Room or Emergency Room.
          </p>
        </div>
      )}

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="relative block max-w-2xl">
          <span className="sr-only">Search by name, Student ID, MRN, or department</span>
          <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => {
              const nextValue = event.target.value;
              setSearchInput(nextValue);
              setPage(1);
              setLoading(nextValue.trim() !== search || page !== 1);
              setError('');
            }}
            placeholder="Search name, Student ID, MRN, or department..."
            className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </label>
        <FilterPills
          value={folderStatus}
          onChange={(status) => {
            setPage(1);
            setFolderStatus(status);
            setLoading(true);
            setError('');
          }}
        />
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={refresh} className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold hover:bg-rose-100">Try again</button>
        </div>
      )}
      {toast && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          <CheckCircle2 size={16} aria-hidden="true" /> {toast}
        </p>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Student Individual Folders</h2>
            <p className="text-xs text-slate-500">{pagination.total} matching folder{pagination.total === 1 ? '' : 's'}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><FileText size={14} aria-hidden="true" /> Patient Cards remain inside each folder</span>
        </div>

        {loading ? <FolderTableSkeleton /> : folders.length ? (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[980px] table-fixed border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-xs font-bold text-slate-700">
                  <th className="w-[170px] px-3 py-2.5 pr-5">MRN</th>
                  <th className="w-[145px] px-2 py-2.5 pl-4">Student Name</th>
                  <th className="w-[90px] px-2 py-2.5">Student ID</th>
                  <th className="w-[145px] px-2 py-2.5">Department / Sex / Age</th>
                  <th className="w-[135px] px-2 py-2.5">Folder status</th>
                  <th className="w-[105px] px-2 py-2.5">Last updated</th>
                  <th className="w-[190px] px-2 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {folders.map((folder) => (
                  <tr key={folder.id} className="h-[68px] border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                    <td className="px-3 py-2 pr-5">
                      <p className="whitespace-nowrap text-sm font-extrabold text-teal-800">{folder.mrn}</p>
                    </td>
                    <td className="px-2 py-2 pl-4">
                      <p className="break-words text-sm font-bold text-slate-900">{displayStudentName(folder)}</p>
                    </td>
                    <td className="px-2 py-2 text-xs font-medium text-slate-800">{folder.student_id_no || 'Not recorded'}</td>
                    <td className="px-2 py-2 text-xs leading-5 text-slate-700">
                      <p>{folder.department || 'Department not recorded'}</p>
                      <p>{displayName(folder.sex) || '—'}{folder.age == null ? '' : ` · ${folder.age} yrs`}</p>
                    </td>
                    <td className="px-2 py-2">
                      <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${statusTone(folder.folder_status)}`}>
                        {folder.folder_status || 'In Card Room'}
                      </span>
                      {folder.pending_return && (
                        <span className="mt-1 block text-[10px] font-semibold text-amber-800">Pending return</span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <p className="whitespace-nowrap text-xs font-semibold text-slate-700">{displayDate(folder.updated_at)}</p>
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <button type="button" onClick={() => openFolder(folder)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                          <FolderOpen size={13} aria-hidden="true" /> Open Folder &amp; Card
                        </button>
                        <button type="button" onClick={() => setEditingFolder(folder)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-100">
                          <Pencil size={13} aria-hidden="true" /> Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-14 text-center">
            <FolderOpen className="mx-auto text-slate-400" size={34} aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">No matching Individual Folders</h3>
            <p className="mt-1 text-sm text-slate-500">Try another name, Student ID, MRN, department, or status filter.</p>
          </div>
        )}

        {!loading && pagination.pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
            <p className="text-xs text-slate-500">Page {pagination.page} of {pagination.pages}</p>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => { setPage((current) => Math.max(1, current - 1)); setLoading(true); setError(''); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
              <button type="button" disabled={page >= pagination.pages} onClick={() => { setPage((current) => Math.min(pagination.pages, current + 1)); setLoading(true); setError(''); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </section>

      {detailLoading && (
        <div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-white px-5 py-4 text-sm font-medium text-slate-700 shadow-xl">
            <RefreshCw size={17} className="animate-spin text-teal-700" aria-hidden="true" /> Loading Individual Folder and Patient Card…
          </div>
        </div>
      )}
      {detailError && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-[55] mx-auto flex max-w-xl items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 shadow-lg">
          <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" /> {detailError}
          <button
            type="button"
            onClick={() => {
              setDetailLoading(true);
              setDetailError('');
              setFolderDetail(null);
              setSelectedFolder((current) => current ? { ...current } : current);
            }}
            className="ml-auto font-semibold text-rose-900"
          >
            Retry
          </button>
          <button type="button" onClick={closeDetails} className="font-bold text-rose-900">Close</button>
        </div>
      )}

      {folderDetail?.folder && (
        <IndividualFolderAndCardDetailModal
          folder={folderDetail.folder}
          encounters={folderDetail.encounters}
          clinicalRecordsRestricted={folderDetail.clinical_records_restricted}
          onClose={closeDetails}
          onEdit={() => setEditingFolder(folderDetail.folder)}
          onRoute={() => openRouteWorkflow(folderDetail.folder)}
        />
      )}

      {editingFolder && (
        <IndividualFolderAndCardEditModal
          token={token}
          folder={editingFolder}
          onClose={() => setEditingFolder(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
