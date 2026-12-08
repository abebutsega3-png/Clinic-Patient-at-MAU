import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  CheckCircle2,
  Clock3,
  Eye,
  FolderCheck,
  FolderOpen,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import StudentFolderCardModal from '../StudentFolderCardModal.jsx';

const readResponse = async (response, fallback) => {
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.message || fallback);
  }
  return result.data;
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

const hasFolderAndCard = (transfer) => {
  const documents = transfer?.documents;
  return !documents || (documents.individualFolder !== false && documents.patientCard !== false);
};

const getDisposition = (examination = {}) => {
  if (examination.referral?.department) return `Referred · ${examination.referral.department}`;
  return examination.disposition || 'Completed';
};

const getQueueRow = (entry, transfer = null) => {
  const visitId = String(entry.visitId || entry.visit?.id || '');
  const patientRecordId = String(
    entry.patientRecordId?.id
      || entry.patientRecordId
      || entry.visit?.patientRecordId?.id
      || '',
  );
  const examination = entry.examination || entry.visit?.examination || {};
  const isCompleted = String(entry.status || '').toLowerCase() === 'completed';
  const returnedAt = isCompleted && transfer
    ? transfer.returnedAt || transfer.sentAt || transfer.createdAt || ''
    : '';

  return {
    key: visitId ? `visit:${visitId}` : `queue:${entry.id || entry._id || patientRecordId}`,
    visitId,
    patientRecordId,
    patientId: String(entry.patientId || entry.visit?.patientId || ''),
    mrn: entry.cardNumber || entry.mrn || entry.patientId || '—',
    studentId: entry.studentId || entry.universityIdNumber || '—',
    fullName: entry.name || entry.fullName || entry.patientName || 'Student',
    gender: entry.sex || entry.gender || '—',
    age: entry.age ?? '—',
    department: entry.academicDepartment || entry.department || '—',
    visitDate: entry.visitDate || entry.completedAt || entry.clinicalCompletedAt || '',
    disposition: getDisposition(examination),
    examination,
    returnStatus: isCompleted ? (transfer ? 'returned' : 'ready') : 'saved',
    returnedAt,
    transfer,
  };
};

const getTransferRow = (transfer) => {
  const folder = transfer.snapshot?.individualFolder || {};
  const card = transfer.snapshot?.patientCard || {};
  const examination = card.examination || {};
  const visitId = String(transfer.visitId || '');
  const patientRecordId = String(transfer.patientRecordId || '');

  return {
    key: visitId ? `visit:${visitId}` : `transfer:${transfer.id || transfer._id}`,
    visitId,
    patientRecordId,
    patientId: String(transfer.patientId || ''),
    mrn: transfer.mrn || folder.mrn || transfer.patientId || '—',
    studentId: folder.universityIdNumber || '—',
    fullName: transfer.patientName || folder.name || 'Student',
    gender: folder.sex || '—',
    age: folder.age ?? '—',
    department: folder.department || '—',
    visitDate: card.date || transfer.clinicalCompletedAt || '',
    disposition: card.disposition || (card.examinationStatus === 'Completed' ? 'Completed' : card.examinationStatus) || 'Completed',
    examination,
    returnStatus: 'returned',
    returnedAt: transfer.returnedAt || transfer.sentAt || transfer.createdAt || '',
    transfer,
  };
};

const upsertTransfer = (transfers, incoming) => {
  const incomingId = String(incoming.id || incoming._id || '');
  const incomingVisitId = String(incoming.visitId || '');
  return [
    incoming,
    ...transfers.filter((transfer) => (
      String(transfer.id || transfer._id || '') !== incomingId
      && !(incomingVisitId && String(transfer.visitId || '') === incomingVisitId)
    )),
  ];
};

const mergeRows = (queue, transfers, eventRows, optimisticTransfers, focusVisitId) => {
  const validTransfers = [...optimisticTransfers, ...transfers].filter(hasFolderAndCard);
  const transferByVisit = new Map();
  const transferByPatient = new Map();

  validTransfers.forEach((transfer) => {
    const visitId = String(transfer.visitId || '');
    const patientRecordId = String(transfer.patientRecordId || '');
    if (visitId && !transferByVisit.has(visitId)) transferByVisit.set(visitId, transfer);
    if (patientRecordId && !transferByPatient.has(patientRecordId)) {
      transferByPatient.set(patientRecordId, transfer);
    }
  });

  const rowsByKey = new Map();
  eventRows.forEach((row) => rowsByKey.set(row.key, row));

  queue
    .filter((entry) => (
      String(entry.status || '').toLowerCase() === 'completed'
      || (
        focusVisitId
        && String(entry.visitId || entry.visit?.id || '') === focusVisitId
      )
    ))
    .forEach((entry) => {
      const visitId = String(entry.visitId || entry.visit?.id || '');
      const patientRecordId = String(
        entry.patientRecordId?.id
          || entry.patientRecordId
          || entry.visit?.patientRecordId?.id
          || '',
      );
      const transfer = (visitId && transferByVisit.get(visitId))
        || (!visitId && patientRecordId && transferByPatient.get(patientRecordId))
        || null;
      const row = getQueueRow(entry, transfer);
      rowsByKey.set(row.key, row);
    });

  validTransfers.forEach((transfer) => {
    const row = getTransferRow(transfer);
    const existing = rowsByKey.get(row.key);
    rowsByKey.set(row.key, existing
      ? existing.returnStatus === 'saved'
        ? { ...existing, transfer: existing.transfer || transfer }
        : {
          ...existing,
          returnStatus: 'returned',
          returnedAt: row.returnedAt,
          transfer,
        }
      : row);
  });

  return [...rowsByKey.values()].sort((first, second) => (
    new Date(second.returnedAt || second.visitDate || 0)
      - new Date(first.returnedAt || first.visitDate || 0)
  ));
};

function PatientIdentity({ row }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-bold text-slate-900" title={row.fullName}>{row.fullName}</p>
      <p className="mt-1 break-words text-[11px] text-slate-500">
        MRN: <span className="font-semibold text-slate-700">{row.mrn}</span>
        <span className="mx-1.5 text-slate-300">·</span>
        Student ID: <span className="font-semibold text-slate-700">{row.studentId}</span>
      </p>
    </div>
  );
}

function PatientCardBadge() {
  return (
    <span className="inline-flex items-start gap-1.5 rounded-lg bg-teal-50 px-2 py-1.5 text-[10px] font-bold leading-4 text-teal-800">
      <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
      <span>Patient Card FMOH Ver 02/02<br />inside Individual Folder FMOH Ver 02/02</span>
    </span>
  );
}

function ReturnState({ row }) {
  if (row.returnStatus === 'saved') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-800">
        <Clock3 size={12} /> Saved · consultation in progress
      </span>
    );
  }
  return row.returnStatus === 'returned' ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">
      <CheckCircle2 size={12} /> Returned
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">
      <Clock3 size={12} /> Ready to Return
    </span>
  );
}

function FolderCardModal({ row, onClose, onReturn, returning }) {
  const { token, expireSession } = useAuth();
  const fallbackPatient = {
    id: row.patientRecordId,
    patientId: row.mrn,
    medicalRecordNumber: row.mrn,
    cardNumber: row.mrn,
    fullName: row.fullName,
    age: row.age === '—' ? null : row.age,
    sex: row.gender === '—' ? '' : row.gender,
    universityIdNumber: row.studentId === '—' ? '' : row.studentId,
    academicDepartment: row.department === '—' ? '' : row.department,
  };
  const [historyState, setHistoryState] = useState({
    loading: true,
    data: null,
    error: '',
  });

  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      try {
        if (!row.patientRecordId) throw new Error('Student folder reference is unavailable.');
        const response = await fetch(
          `/api/examination/patients/${encodeURIComponent(row.patientRecordId)}/history`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (response.status === 401) expireSession();
        const data = await readResponse(response, 'Unable to load the saved Individual Folder and Patient Card.');
        if (active) setHistoryState({ loading: false, data, error: '' });
      } catch (loadError) {
        if (active) {
          setHistoryState({
            loading: false,
            data: null,
            error: loadError.message || 'Unable to load the saved Individual Folder and Patient Card.',
          });
        }
      }
    };
    void Promise.resolve().then(loadHistory);
    return () => {
      active = false;
    };
  }, [expireSession, row.patientRecordId, token]);

  return (
    <StudentFolderCardModal
      patient={historyState.data?.patient || fallbackPatient}
      history={historyState.data}
      historyLoading={historyState.loading}
      historyError={historyState.error}
      currentVisitId={row.visitId}
      apiBase="/api/examination"
      canAddNotes={false}
      onClose={onClose}
      onAction={onReturn}
      actionLabel={returning
        ? 'Returning…'
        : row.returnStatus === 'returned'
          ? 'Returned to Card Room'
          : row.returnStatus === 'saved'
            ? 'Consultation in Progress'
            : 'Return Folder & Card to Card Room'}
      actionDisabled={row.returnStatus !== 'ready' || returning}
    />
  );
}

export default function FolderCardReturn() {
  const { token } = useAuth();
  const [focusVisitId] = useState(() => {
    const visitId = sessionStorage.getItem('folder-card-return-focus-visit') || '';
    if (visitId) sessionStorage.removeItem('folder-card-return-focus-visit');
    return visitId;
  });
  const [focusFolderOpened, setFocusFolderOpened] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(() => (focusVisitId ? 'all' : 'ready'));
  const [queue, setQueue] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [eventRows, setEventRows] = useState([]);
  const [optimisticTransfers, setOptimisticTransfers] = useState([]);
  const [isLoading, setLoading] = useState(true);
  const loading = Boolean(token) && isLoading;
  const [returningKeys, setReturningKeys] = useState(() => new Set());
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const fetchFolderData = useCallback(async () => {
    if (!token) return null;
    const headers = { Authorization: `Bearer ${token}` };
    const [dashboardResponse, transferResponse] = await Promise.all([
      fetch('/api/examination/dashboard', { headers }),
      fetch('/api/examination/card-room-transfers', { headers }),
    ]);
    const [dashboard, transferRows] = await Promise.all([
      readResponse(dashboardResponse, 'Unable to load folders ready for return.'),
      readResponse(transferResponse, 'Unable to load Card Room return status.'),
    ]);
    return {
      queue: Array.isArray(dashboard?.queue) ? dashboard.queue : [],
      transfers: Array.isArray(transferRows) ? transferRows : [],
    };
  }, [token]);

  const loadFolderData = useCallback(async (showLoading = false) => {
    if (!token) return;
    if (showLoading) setLoading(true);
    try {
      const data = await fetchFolderData();
      if (!data) return;
      setQueue(data.queue);
      setTransfers(data.transfers);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load folders ready for return.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [fetchFolderData, token]);

  useEffect(() => {
    let active = true;
    fetchFolderData()
      .then((data) => {
        if (!active || !data) return;
        setQueue(data.queue);
        setTransfers(data.transfers);
        setError('');
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load folders ready for return.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchFolderData]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => void loadFolderData();
    const handleReady = (payload = {}) => {
      const visitId = String(payload.visitId || '');
      if (visitId) {
        setEventRows((current) => {
          const key = `visit:${visitId}`;
          if (current.some((row) => row.key === key)) return current;
          return [{
            key,
            visitId,
            patientRecordId: String(payload.patientRecordId || ''),
            patientId: String(payload.patientId || ''),
            mrn: payload.mrn || payload.patientId || '—',
            studentId: payload.studentId || '—',
            fullName: payload.fullName || payload.patientName || 'Student',
            gender: payload.sex || '—',
            age: payload.age ?? '—',
            department: payload.department || '—',
            visitDate: payload.completedAt || new Date().toISOString(),
            disposition: payload.disposition || 'Completed',
            examination: {},
            returnStatus: 'ready',
            returnedAt: '',
            transfer: null,
          }, ...current];
        });
      }
      refresh();
    };
    const handleReturned = (transfer) => {
      if (transfer && typeof transfer === 'object') {
        setTransfers((current) => upsertTransfer(current, transfer));
      }
      refresh();
    };

    socket.on('connect', refresh);
    socket.on('folder:ready-for-return', handleReady);
    socket.on('folder:returned-to-card-room', handleReturned);
    return () => {
      socket.off('connect', refresh);
      socket.off('folder:ready-for-return', handleReady);
      socket.off('folder:returned-to-card-room', handleReturned);
      socket.disconnect();
    };
  }, [loadFolderData, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const rows = useMemo(
    () => mergeRows(queue, transfers, eventRows, optimisticTransfers, focusVisitId),
    [queue, transfers, eventRows, optimisticTransfers, focusVisitId],
  );
  const counts = useMemo(() => ({
    ready: rows.filter((row) => row.returnStatus === 'ready').length,
    saved: rows.filter((row) => row.returnStatus === 'saved').length,
    returned: rows.filter((row) => row.returnStatus === 'returned').length,
    all: rows.length,
  }), [rows]);
  const filteredRows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return rows.filter((row) => {
      const matchesSearch = !needle || [row.mrn, row.studentId, row.fullName]
        .some((value) => String(value || '').toLocaleLowerCase().includes(needle));
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'ready' && row.returnStatus === 'ready')
        || (statusFilter === 'saved' && row.returnStatus === 'saved')
        || (statusFilter === 'returned' && row.returnStatus === 'returned');
      return matchesSearch && matchesStatus;
    });
  }, [rows, search, statusFilter]);
  const selectedRow = selectedFolder
    ? rows.find((row) => row.key === selectedFolder.key) || selectedFolder
    : null;

  useEffect(() => {
    if (!focusVisitId || focusFolderOpened) return;
    const focusedRow = rows.find((row) => row.visitId === focusVisitId);
    if (!focusedRow) return;
    void Promise.resolve().then(() => {
      setSelectedFolder(focusedRow);
      setFocusFolderOpened(true);
    });
  }, [focusFolderOpened, focusVisitId, rows]);

  const returnToCardRoom = async (row) => {
    if (row.returnStatus !== 'ready' || !row.visitId || !row.patientRecordId || !token) {
      setToast({
        type: 'error',
        message: 'This folder is missing a visit or patient reference. Refresh and try again.',
      });
      return;
    }

    const returnedAt = new Date().toISOString();
    const optimisticTransfer = {
      id: `returning-${row.visitId}`,
      visitId: row.visitId,
      patientRecordId: row.patientRecordId,
      patientId: row.patientId,
      mrn: row.mrn,
      patientName: row.fullName,
      documents: { individualFolder: true, patientCard: true },
      status: 'SENT_TO_CARD_ROOM',
      returnedAt,
      sentAt: returnedAt,
    };
    setReturningKeys((current) => new Set(current).add(row.key));
    setOptimisticTransfers((current) => upsertTransfer(current, optimisticTransfer));
    setError('');
    setToast(null);

    try {
      const response = await fetch('/api/examination/send-to-card-room', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          patientRecordId: row.patientRecordId,
          visitId: row.visitId,
          documents: {
            individualFolder: true,
            patientCard: true,
            labRequestResult: false,
          },
          remarks: '',
        }),
      });
      const transfer = await readResponse(response, 'Unable to return the folder to the Card Room.');
      setTransfers((current) => upsertTransfer(current, transfer));
      setOptimisticTransfers((current) => current.filter((item) => item.id !== optimisticTransfer.id));
      setToast({
        type: 'success',
        message: `${row.fullName}'s folder and Patient Card were returned to the Card Room.`,
      });
      void loadFolderData(true);
    } catch (returnError) {
      setOptimisticTransfers((current) => current.filter((item) => item.id !== optimisticTransfer.id));
      setToast({
        type: 'error',
        message: returnError.message || 'Unable to return the folder to the Card Room.',
      });
    } finally {
      setReturningKeys((current) => {
        const next = new Set(current);
        next.delete(row.key);
        return next;
      });
    }
  };

  const filterTabs = [
    ['ready', 'Ready to Return', counts.ready],
    ...(counts.saved ? [['saved', 'Saved / In Consultation', counts.saved]] : []),
    ['returned', 'Returned', counts.returned],
    ['all', 'All', counts.all],
  ];

  return (
    <section className="w-full space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-[#081b33] text-teal-300">
            <FolderCheck size={20} />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-700">Examination Room</p>
            <h1 className="text-lg font-black text-[#081b33] sm:text-xl">Folder &amp; Card Return</h1>
            <p className="mt-0.5 text-xs text-slate-500">Return completed Individual Folders and Patient Cards to the Card Room.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadFolderData();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <label className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 px-3 sm:w-[min(100%,420px)]">
            <Search size={15} className="shrink-0 text-slate-400" />
            <span className="sr-only">Search by MRN, Student ID, or full name</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search MRN, Student ID, or name"
              className="min-w-0 flex-1 py-2.5 text-sm outline-none"
            />
          </label>
          <div className="flex w-full rounded-lg bg-slate-100 p-1 sm:w-auto" role="tablist" aria-label="Folder return status">
            {filterTabs.map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                onClick={() => setStatusFilter(value)}
                className={`flex-1 whitespace-nowrap rounded-md px-3 py-2 text-[11px] font-bold transition-colors sm:flex-none ${statusFilter === value ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {label} <span className="ml-1 text-[10px] opacity-70">{count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="hidden lg:block">
          <table className="w-full table-fixed text-left text-xs">
            <colgroup>
              <col className="w-[22%]" />
              <col className="w-[10%]" />
              <col className="w-[12%]" />
              <col className="w-[15%]" />
              <col className="w-[17%]" />
              <col className="w-[24%]" />
            </colgroup>
            <thead className="bg-[#081b33] text-white">
              <tr>
                {['Full Name', 'Gender / Age', 'Department', 'Disposition Status', 'Patient Card', 'Action'].map((label) => (
                  <th key={label} className="px-3 py-3 font-bold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((row) => (
                <tr key={row.key} className="align-middle hover:bg-slate-50">
                  <td className="px-3 py-3"><PatientIdentity row={row} /></td>
                  <td className="break-words px-3 py-3 text-slate-600">{row.gender} / {row.age === '—' ? '—' : `${row.age} years`}</td>
                  <td className="break-words px-3 py-3 text-slate-600">{row.department}</td>
                  <td className="break-words px-3 py-3">
                    <p className="font-semibold text-slate-800">{row.disposition}</p>
                    <div className="mt-1"><ReturnState row={row} /></div>
                    {row.returnStatus === 'returned' && <p className="mt-1 text-[10px] text-slate-500">{formatDateTime(row.returnedAt)}</p>}
                  </td>
                  <td className="px-3 py-3"><PatientCardBadge /></td>
                  <td className="px-3 py-3">
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedFolder(row)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-2 text-[10px] font-bold leading-4 text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"
                      >
                        <Eye size={13} /> View Folder &amp; Card
                      </button>
                      <button
                        type="button"
                        onClick={() => void returnToCardRoom(row)}
                        disabled={row.returnStatus !== 'ready' || returningKeys.has(row.key)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-2.5 py-2 text-[10px] font-black leading-4 text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-emerald-700"
                      >
                        {returningKeys.has(row.key) ? <RefreshCw size={13} className="animate-spin" /> : row.returnStatus === 'returned' ? <CheckCircle2 size={13} /> : <Send size={13} />}
                        {returningKeys.has(row.key) ? 'Returning…' : row.returnStatus === 'returned' ? 'Returned to Card Room' : row.returnStatus === 'saved' ? 'Consultation in Progress' : 'Return Folder & Card to Card Room'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {loading && !filteredRows.length && <tr><td colSpan="6" className="px-4 py-12 text-center text-slate-500">Loading folders…</td></tr>}
              {!loading && !filteredRows.length && (
                <tr>
                  <td colSpan="6" className="px-4 py-12 text-center">
                    <FolderOpen size={28} className="mx-auto text-slate-300" />
                    <p className="mt-2 text-sm font-bold text-slate-700">
                      {statusFilter === 'ready' ? 'No folders ready to return' : statusFilter === 'returned' ? 'No returned folders match this view' : 'No folders match this view'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{search ? 'Try another MRN, Student ID, or name.' : 'Completed consultations will appear here.'}</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="space-y-3 p-3 lg:hidden">
          {filteredRows.map((row) => (
            <article key={row.key} className="space-y-3 rounded-lg border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <PatientIdentity row={row} />
                <ReturnState row={row} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div><dt className="text-[10px] font-bold uppercase text-slate-400">Gender / Age</dt><dd className="mt-0.5 text-slate-700">{row.gender} / {row.age === '—' ? '—' : `${row.age} years`}</dd></div>
                <div><dt className="text-[10px] font-bold uppercase text-slate-400">Department</dt><dd className="mt-0.5 break-words text-slate-700">{row.department}</dd></div>
                <div><dt className="text-[10px] font-bold uppercase text-slate-400">Disposition Status</dt><dd className="mt-0.5 break-words font-semibold text-slate-800">{row.disposition}</dd></div>
                {row.returnStatus === 'returned' && <div><dt className="text-[10px] font-bold uppercase text-slate-400">Returned At</dt><dd className="mt-0.5 text-slate-700">{formatDateTime(row.returnedAt)}</dd></div>}
              </dl>
              <PatientCardBadge />
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSelectedFolder(row)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-bold text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"
                >
                  <Eye size={14} /> View Folder &amp; Card
                </button>
                <button
                  type="button"
                  onClick={() => void returnToCardRoom(row)}
                  disabled={row.returnStatus !== 'ready' || returningKeys.has(row.key)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-emerald-700"
                >
                  {returningKeys.has(row.key) ? <RefreshCw size={14} className="animate-spin" /> : row.returnStatus === 'returned' ? <CheckCircle2 size={14} /> : <Send size={14} />}
                  {returningKeys.has(row.key) ? 'Returning…' : row.returnStatus === 'returned' ? 'Returned to Card Room' : row.returnStatus === 'saved' ? 'Consultation in Progress' : 'Return Folder & Card to Card Room'}
                </button>
              </div>
            </article>
          ))}
          {loading && !filteredRows.length && <p className="py-10 text-center text-sm text-slate-500">Loading folders…</p>}
          {!loading && !filteredRows.length && (
            <div className="py-10 text-center">
              <FolderOpen size={28} className="mx-auto text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">
                {statusFilter === 'ready' ? 'No folders ready to return' : statusFilter === 'returned' ? 'No returned folders match this view' : 'No folders match this view'}
              </p>
              <p className="mt-1 text-xs text-slate-500">{search ? 'Try another MRN, Student ID, or name.' : 'Completed consultations will appear here.'}</p>
            </div>
          )}
        </div>
      </section>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-4 right-4 z-50 max-w-sm rounded-lg px-4 py-3 text-sm font-bold shadow-xl ${toast.type === 'error' ? 'bg-rose-700 text-white' : 'bg-teal-700 text-white'}`}
        >
          {toast.message}
        </div>
      )}
      {selectedRow && (
        <FolderCardModal
          key={selectedRow.key}
          row={selectedRow}
          onClose={() => setSelectedFolder(null)}
          onReturn={() => void returnToCardRoom(selectedRow)}
          returning={returningKeys.has(selectedRow.key)}
        />
      )}
    </section>
  );
}
