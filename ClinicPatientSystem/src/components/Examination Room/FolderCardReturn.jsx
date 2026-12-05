import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  CheckCircle2,
  ClipboardCheck,
  FolderCheck,
  FolderOpen,
  History,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const readResponse = async (response, fallback) => {
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.message || fallback);
  }
  return result.data;
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const statusLabel = (visit) => {
  const examination = visit?.examination || {};
  if (examination.referral?.department) return 'Referred';
  if (examination.followUpDate) return 'Follow-Up Set';
  if (visit?.status === 'Completed' || visit?.status === 'In Service') return 'Completed';
  if (examination.prescriptions?.length) return 'Dispensary Routed';
  return 'Completed';
};

const statusStyle = (status) => {
  if (status === 'Referred') return 'bg-violet-100 text-violet-700';
  if (status === 'Follow-Up Set') return 'bg-sky-100 text-sky-700';
  if (status === 'Dispensary Routed') return 'bg-amber-100 text-amber-800';
  return 'bg-emerald-100 text-emerald-700';
};

export default function FolderCardReturn() {
  const { token } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [patients, setPatients] = useState([]);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [history, setHistory] = useState(null);
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);
  const [patientCardVerified, setPatientCardVerified] = useState(false);
  const [folderVerified, setFolderVerified] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadReadyQueue = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/examination/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await readResponse(response, 'Unable to load the ready-for-return queue.');
      const readyPatients = (Array.isArray(data?.queue) ? data.queue : [])
        .filter((entry) => entry.status === 'completed')
        .map((entry) => ({
          ...entry,
          _id: entry.patientRecordId || entry.patientId,
          fullName: entry.name,
          universityIdNumber: entry.studentId,
        }));
      setPatients(readyPatients);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the ready-for-return queue.');
    } finally {
      setLoading(false);
    }
  };

  const loadTransfers = async () => {
    try {
      const response = await fetch('/api/examination/card-room-transfers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await readResponse(response, 'Unable to load returned folders.');
      setTransfers(Array.isArray(data) ? data : []);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load returned folders.');
    }
  };

  useEffect(() => {
    if (!token) return undefined;
    const timer = window.setTimeout(() => void loadReadyQueue(), search.trim() ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [search, token]);

  useEffect(() => {
    void loadTransfers();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => {
      void loadReadyQueue();
      void loadTransfers();
    };
    socket.on('connect', () => setLiveConnected(true));
    socket.on('disconnect', () => setLiveConnected(false));
    socket.on('folder:returned-to-card-room', refresh);
    socket.on('incoming:updated', refresh);
    socket.on('consultation:completed', refresh);
    socket.on('clinic:queue-updated', refresh);
    return () => {
      socket.off('folder:returned-to-card-room', refresh);
      socket.off('incoming:updated', refresh);
      socket.off('consultation:completed', refresh);
      socket.off('clinic:queue-updated', refresh);
      socket.disconnect();
    };
  }, [token]);

  useEffect(() => {
    if (!selectedPatient?._id) {
      setHistory(null);
      setSelectedVisitId('');
      return undefined;
    }
    let active = true;
    const loadHistory = async () => {
      setHistoryLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/examination/patients/${selectedPatient._id}/history`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await readResponse(response, 'Unable to load patient folder history.');
        if (!active) return;
        setHistory(data);
        const completedVisit = (data.visits || []).find((visit) => visit.status === 'Completed')
          || data.visits?.[0]
          || null;
        setSelectedVisitId(completedVisit?._id || '');
      } catch (loadError) {
        if (active) setError(loadError.message || 'Unable to load patient folder history.');
      } finally {
        if (active) setHistoryLoading(false);
      }
    };
    setPatientCardVerified(false);
    setFolderVerified(false);
    setRemarks('');
    void loadHistory();
    return () => {
      active = false;
    };
  }, [selectedPatient?._id, token]);

  const selectedVisit = history?.visits?.find((visit) => visit._id === selectedVisitId)
    || history?.visits?.[0]
    || null;
  const cardComplete = Boolean(
    selectedVisit
    && selectedVisit.diagnosis
    && selectedVisit.examination?.hmisDiagnosis
    && selectedVisit.examination?.disposition
  );

  const filteredQueue = useMemo(() => {
    return patients.filter((patient) => {
      const needle = search.trim().toLowerCase();
      const matchesSearch = !needle || [patient.fullName, patient.cardNumber, patient.patientId, patient.universityIdNumber]
        .some((value) => String(value || '').toLowerCase().includes(needle));
      if (!matchesSearch) return false;
      if (statusFilter === 'All') return true;
      const visitStatus = statusLabel({
        status: 'Completed',
        examination: patient.examination,
      });
      return statusFilter === 'Dispensary/Procedure Routed'
        ? visitStatus === 'Dispensary Routed'
        : visitStatus === statusFilter;
    });
  }, [patients, search, statusFilter]);

  const returnedToday = useMemo(() => {
    const today = new Date();
    return transfers.filter((transfer) => {
      const sentAt = new Date(transfer.sentAt);
      return !Number.isNaN(sentAt.getTime())
        && sentAt.getFullYear() === today.getFullYear()
        && sentAt.getMonth() === today.getMonth()
        && sentAt.getDate() === today.getDate();
    });
  }, [transfers]);

  const returnFolderAndCard = async () => {
    if (!selectedPatient?._id || !selectedVisitId || !patientCardVerified || !folderVerified) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/examination/send-to-card-room', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          patientRecordId: selectedPatient._id,
          visitId: selectedVisitId,
          documents: {
            individualFolder: true,
            patientCard: true,
            labRequestResult: false,
          },
          remarks: remarks.trim(),
        }),
      });
      const transfer = await readResponse(response, 'Unable to return the folder and patient card.');
      await loadTransfers();
      setNotice(`Folder and Patient Card returned for ${selectedPatient.fullName}. Awaiting Card Room receipt.`);
      setConfirmOpen(false);
      setPatientCardVerified(false);
      setFolderVerified(false);
      setRemarks('');
      return transfer;
    } catch (returnError) {
      setError(returnError.message || 'Unable to return the folder and patient card.');
      setConfirmOpen(false);
      return null;
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-[#081b33] text-teal-300">
            <FolderCheck size={20} />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-700">Examination Room Handover</p>
            <h1 className="mt-0.5 text-xl font-black text-[#081b33]">Folder &amp; Patient Card Return</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold ${liveConnected ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>
            <span className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-teal-500' : 'bg-slate-400'}`} />
            {liveConnected ? 'Real-time' : 'Connecting'}
          </span>
          <button type="button" onClick={() => { void loadReadyQueue(); void loadTransfers(); }} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-800">{notice}</p>}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.65fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
            <label className="flex min-w-64 flex-1 items-center gap-2 rounded-lg border border-slate-200 px-3">
              <Search size={15} className="text-slate-400" />
              <span className="sr-only">Search ready-for-return queue</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search MRN, Student ID, or name"
                className="min-w-0 flex-1 py-2.5 text-sm outline-none"
              />
            </label>
          </div>

          <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3">
            {['All', 'Completed', 'Follow-Up Set', 'Dispensary/Procedure Routed', 'Referred'].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`whitespace-nowrap border-b-2 px-3 py-3 text-[11px] font-bold ${statusFilter === status ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                {status}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="bg-[#081b33] text-white">
                <tr>
                  {['MRN', 'Student ID', 'Full Name', 'Gender / Age', 'Department', 'Disposition Status', 'Patient Card', 'Action'].map((label) => (
                    <th key={label} className="whitespace-nowrap px-3 py-3 font-bold">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueue.map((patient) => {
                  const status = statusLabel({
                    status: 'Completed',
                    examination: patient.examination,
                  });
                  const isSelected = selectedPatient?._id === patient._id;
                  return (
                    <tr key={patient._id} className={`cursor-pointer ${isSelected ? 'bg-teal-50' : 'hover:bg-slate-50'}`} onClick={() => setSelectedPatient(patient)}>
                      <td className="px-3 py-3 font-bold text-slate-800">{patient.cardNumber || patient.patientId || '—'}</td>
                      <td className="px-3 py-3 text-slate-600">{patient.universityIdNumber || patient.studentId || '—'}</td>
                      <td className="px-3 py-3 font-bold text-slate-900">{patient.fullName}</td>
                      <td className="px-3 py-3 text-slate-600">{patient.sex || '—'} / {patient.age ?? '—'}</td>
                      <td className="px-3 py-3 text-slate-600">{patient.academicDepartment || '—'}</td>
                      <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[9px] font-black ${statusStyle(status)}`}>{status}</span></td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700"><CheckCircle2 size={13} /> Complete</span>
                      </td>
                      <td className="px-3 py-3">
                        <button type="button" onClick={(event) => { event.stopPropagation(); setSelectedPatient(patient); }} className="rounded-md border border-teal-200 px-2.5 py-1.5 text-[10px] font-bold text-teal-800 hover:bg-teal-50">Review</button>
                      </td>
                    </tr>
                  );
                })}
                {loading && <tr><td colSpan="8" className="px-4 py-10 text-center text-slate-500">Loading ready-for-return patients…</td></tr>}
                {!loading && !filteredQueue.length && <tr><td colSpan="8" className="px-4 py-10 text-center text-slate-500">No completed patients match this view.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="h-fit overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-[#081b33] px-4 py-3 text-white">
            <ShieldCheck size={17} />
            <h2 className="text-sm font-black">Completeness Verification</h2>
          </div>
          {!selectedPatient ? (
            <div className="p-8 text-center">
              <FolderOpen size={28} className="mx-auto text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-600">Select a completed patient</p>
              <p className="mt-1 text-xs text-slate-500">Review both FMOH documents before return.</p>
            </div>
          ) : historyLoading ? (
            <p className="p-6 text-center text-sm text-slate-500">Loading patient folder…</p>
          ) : (
            <div className="space-y-3 p-4">
              <div>
                <p className="text-xs font-black text-slate-900">{selectedPatient.fullName}</p>
                <p className="mt-1 text-[10px] text-slate-500">MRN {selectedPatient.cardNumber || selectedPatient.patientId || '—'} · {selectedPatient.universityIdNumber || '—'}</p>
              </div>

              {selectedVisit && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[10px]">
                  <p><strong>Encounter:</strong> {formatDate(selectedVisit.visitDate)}</p>
                  <p className="mt-1"><strong>Diagnosis:</strong> {selectedVisit.diagnosis || selectedVisit.examination?.hmisDiagnosis || 'Not recorded'}</p>
                  <p className="mt-1"><strong>Disposition:</strong> {selectedVisit.examination?.disposition || 'Not recorded'}</p>
                </div>
              )}

              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-xs font-bold text-slate-700">
                <input type="checkbox" checked={patientCardVerified} onChange={(event) => setPatientCardVerified(event.target.checked)} className="mt-0.5 accent-teal-700" />
                <span>
                  Patient Card FMOH Ver 02/02 is complete
                  {!cardComplete && <small className="mt-1 block font-normal text-rose-600">Assessment, diagnosis, or disposition is missing.</small>}
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-xs font-bold text-slate-700">
                <input type="checkbox" checked={folderVerified} onChange={(event) => setFolderVerified(event.target.checked)} className="mt-0.5 accent-teal-700" />
                <span>Individual Folder FMOH ver 02/02 is intact and accounted for</span>
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Discrepancy / Remarks
                <textarea
                  rows="3"
                  maxLength="1000"
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  placeholder="Missing items, handover notes, follow-up reminders..."
                  className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
              </label>

              <button
                type="button"
                disabled={!patientCardVerified || !folderVerified || !selectedVisitId || sending}
                onClick={() => setConfirmOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={14} /> Return Folder &amp; Card
              </button>
            </div>
          )}
        </aside>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <History size={16} className="text-teal-700" />
            <h2 className="text-sm font-black text-[#081b33]">Returned Today</h2>
          </div>
          <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-700">{returnedToday.length} records</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['Returned At', 'MRN', 'Patient', 'Clinician / Sender', 'Card Room Status', 'Remarks'].map((label) => (
                  <th key={label} className="px-3 py-2.5 font-bold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {returnedToday.map((transfer) => (
                <tr key={transfer._id}>
                  <td className="px-3 py-3 text-slate-600">{formatDateTime(transfer.sentAt)}</td>
                  <td className="px-3 py-3 font-bold text-slate-800">{transfer.mrn || transfer.patientId || '—'}</td>
                  <td className="px-3 py-3 text-slate-700">{transfer.patientName || '—'}</td>
                  <td className="px-3 py-3 text-slate-600">{transfer.sentByName || 'Examination clinician'}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-1 text-[9px] font-black ${transfer.status === 'RECEIVED_BY_CARD_ROOM' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                      {transfer.status === 'RECEIVED_BY_CARD_ROOM' ? 'Received & Archived' : 'Awaiting Card Room Receipt'}
                    </span>
                  </td>
                  <td className="max-w-xs px-3 py-3 text-slate-600">{transfer.remarks || '—'}</td>
                </tr>
              ))}
              {!returnedToday.length && <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-500">No folders or cards were returned today.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="return-confirm-title">
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-teal-700">Confirm handover</p>
                <h2 id="return-confirm-title" className="mt-1 text-lg font-black text-[#081b33]">Return Folder &amp; Card</h2>
              </div>
              <button type="button" onClick={() => setConfirmOpen(false)} aria-label="Close confirmation" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </header>
            <div className="p-5">
              <p className="text-sm text-slate-700">Send <strong>{selectedPatient.fullName}</strong>’s Individual Folder and Patient Card to the Card Room?</p>
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The Card Room must receive and archive the documents after handover.</p>
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button type="button" onClick={() => setConfirmOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">Cancel</button>
              <button type="button" disabled={sending} onClick={() => void returnFolderAndCard()} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-50">
                <ClipboardCheck size={14} /> {sending ? 'Returning…' : 'Confirm Return'}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
