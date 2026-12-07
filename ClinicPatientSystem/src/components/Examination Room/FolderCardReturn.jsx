import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  FolderCheck,
  FolderOpen,
  RefreshCw,
  Search,
  Send,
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
  const returnedAt = transfer?.returnedAt || transfer?.sentAt || transfer?.createdAt || '';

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
    returnStatus: transfer ? 'returned' : 'ready',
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

const mergeRows = (queue, transfers, eventRows, optimisticTransfers) => {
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
    .filter((entry) => String(entry.status || '').toLowerCase() === 'completed')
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
      ? {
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

function CardDetail({ label, value, className = '' }) {
  const displayValue = Array.isArray(value)
    ? value.filter(Boolean).join(', ')
    : value && typeof value === 'object'
      ? Object.values(value).filter(Boolean).join(', ')
      : value;

  return (
    <div className={`rounded-lg border border-slate-100 bg-slate-50 p-3 ${className}`}>
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">
        {displayValue === null || displayValue === undefined || displayValue === ''
          ? 'Not documented'
          : String(displayValue)}
      </dd>
    </div>
  );
}

function FolderCardModal({ row, onClose, onReturn, returning }) {
  const snapshot = row.transfer?.snapshot || {};
  const folder = snapshot.individualFolder || {};
  const card = snapshot.patientCard || {};
  const examination = { ...(card.examination || {}), ...(row.examination || {}) };
  const hpi = examination.historyOfPresentIllnessDetails || {};
  const physical = examination.physicalExaminationDetails || {};
  const vitals = examination.vitals || {};
  const bloodPressure = vitals.bloodPressure
    || (vitals.systolic || vitals.diastolic
      ? `${vitals.systolic || '—'}/${vitals.diastolic || '—'} mmHg`
      : '');
  const treatment = examination.treatmentPlan
    || card.treatmentPlan
    || card.encounterNotes
    || (Array.isArray(card.treatment)
      ? card.treatment.map((item) => [item.medicine, item.strength, item.dose, item.frequency].filter(Boolean).join(' · ')).filter(Boolean).join('\n')
      : '');
  const medicalRest = [
    (examination.sickLeaveDays || card.sickLeaveDays) ? `${examination.sickLeaveDays || card.sickLeaveDays} day(s)` : '',
    (examination.sickLeaveStartDate || card.sickLeaveStartDate) && `Start: ${examination.sickLeaveStartDate || card.sickLeaveStartDate}`,
    (examination.sickLeaveEndDate || card.sickLeaveEndDate) && `End: ${examination.sickLeaveEndDate || card.sickLeaveEndDate}`,
    (examination.sickLeaveReason || card.sickLeaveReason) && `Reason: ${examination.sickLeaveReason || card.sickLeaveReason}`,
  ].filter(Boolean).join('\n');

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-card-modal-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-[#081b33] px-4 py-4 text-white sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/10 text-teal-300">
              <FileText size={20} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-teal-300">Folder &amp; Card Verification</p>
              <h2 id="folder-card-modal-title" className="truncate text-base font-black sm:text-lg">Individual Folder · Patient Card Ver 02/02</h2>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close folder and card" className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
        </header>

        <div className="overflow-y-auto p-4 sm:p-6">
          <section className="mb-4 rounded-xl border border-teal-100 bg-teal-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-teal-800">Individual Folder (FMOH Ver 02/02)</p>
                <p className="mt-1 text-base font-black text-[#081b33]">{row.fullName}</p>
              </div>
              <PatientCardBadge />
            </div>
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <CardDetail label="MRN" value={row.mrn || folder.mrn} />
              <CardDetail label="Student ID" value={row.studentId || folder.universityIdNumber} />
              <CardDetail label="Full Name" value={row.fullName || folder.name} />
              <CardDetail label="Gender / Age" value={`${row.gender || folder.sex || '—'} / ${row.age ?? folder.age ?? '—'}`} />
            </dl>
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-black text-[#081b33]">Patient Card (FMOH Ver 02/02)</h3>
              <p className="mt-1 text-xs text-slate-500">Completed examination record stored in the Individual Folder.</p>
            </div>
            <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <CardDetail label="Chief Complaint & Duration" value={[
                examination.chiefComplaint || card.chiefComplaint,
                examination.duration || [examination.durationValue, examination.durationUnit].filter(Boolean).join(' '),
              ].filter(Boolean).join('\n')} className="sm:col-span-2 lg:col-span-3" />
              <CardDetail label="Vital Signs — BP" value={bloodPressure} />
              <CardDetail label="Vital Signs — PR" value={vitals.pulse && `${vitals.pulse} bpm`} />
              <CardDetail label="Vital Signs — Temperature" value={vitals.temperature && `${vitals.temperature} °C`} />
              <CardDetail label="Vital Signs — RR" value={vitals.respiratoryRate && `${vitals.respiratoryRate} breaths/min`} />
              <CardDetail label="Vital Signs — Weight" value={vitals.weight && `${vitals.weight} kg`} />
              <CardDetail label="Vital Signs — Height" value={vitals.height && `${vitals.height} cm`} />
              <CardDetail label="Vital Signs — SpO2" value={vitals.spo2 && `${vitals.spo2}%`} />
              <CardDetail label="Physical Exam — General Appearance" value={examination.generalAppearance || physical.generalAppearance} />
              <CardDetail label="Physical Exam — HEENT" value={physical.heent} />
              <CardDetail label="Physical Exam — Chest / Lungs" value={physical.chestLungs} />
              <CardDetail label="Physical Exam — CVS" value={physical.cvs} />
              <CardDetail label="Physical Exam — Abdomen" value={physical.abdomen} />
              <CardDetail label="Physical Exam — Skin / Extremities / CNS" value={physical.skinExtremitiesCns} />
              <CardDetail label="Other Physical Exam Findings" value={physical.additionalFindings || examination.physicalExamination || card.physicalExamination} className="sm:col-span-2" />
              <CardDetail label="Clinical Impression" value={examination.clinicalImpression || examination.workingDiagnosis || card.clinicalImpression} className="sm:col-span-2 lg:col-span-3" />
              <CardDetail label="Main Diagnosis" value={examination.diagnosis || examination.otherDiagnosis || card.diagnosis} />
              <CardDetail label="HMIS Morbidity Code / Category" value={[examination.hmisDiagnosis || card.hmisDiagnosis, examination.hmisCategory || card.hmisCategory].filter(Boolean).join(' · ')} />
              <CardDetail label="Treatment / Management Notes" value={treatment} className="sm:col-span-2 lg:col-span-3" />
              <CardDetail label="Disposition" value={examination.disposition || card.disposition || row.disposition} />
              <CardDetail label="Follow-Up Date & Instructions" value={[
                examination.followUpDate || card.followUpDate,
                examination.followUpInstructions || card.followUpInstructions,
              ].filter(Boolean).join('\n')} />
              <CardDetail label="Medical Rest" value={medicalRest} />
              <CardDetail label="HPI — Onset, Progression, Location & Severity" value={[
                hpi.onset && `Onset: ${hpi.onset}`,
                hpi.progression && `Progression: ${hpi.progression}`,
                hpi.location && `Location: ${hpi.location}`,
                hpi.severity && `Severity: ${hpi.severity}`,
                hpi.associatedSymptoms && `Associated symptoms: ${hpi.associatedSymptoms}`,
                hpi.priorActions && `Prior actions: ${hpi.priorActions}`,
              ].filter(Boolean).join('\n')} className="sm:col-span-2 lg:col-span-3" />
            </dl>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-white">Close</button>
          <button
            type="button"
            onClick={onReturn}
            disabled={row.returnStatus === 'returned' || returning}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-emerald-700"
          >
            {returning ? <RefreshCw size={14} className="animate-spin" /> : row.returnStatus === 'returned' ? <CheckCircle2 size={14} /> : <Send size={14} />}
            {returning ? 'Returning…' : row.returnStatus === 'returned' ? 'Returned to Card Room' : 'Return to Card Room'}
          </button>
        </footer>
      </section>
    </div>
  );
}

export default function FolderCardReturn() {
  const { token } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ready');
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
    () => mergeRows(queue, transfers, eventRows, optimisticTransfers),
    [queue, transfers, eventRows, optimisticTransfers],
  );
  const counts = useMemo(() => ({
    ready: rows.filter((row) => row.returnStatus === 'ready').length,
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
        || (statusFilter === 'returned' && row.returnStatus === 'returned');
      return matchesSearch && matchesStatus;
    });
  }, [rows, search, statusFilter]);
  const selectedRow = selectedFolder
    ? rows.find((row) => row.key === selectedFolder.key) || selectedFolder
    : null;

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
                        disabled={row.returnStatus === 'returned' || returningKeys.has(row.key)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-2.5 py-2 text-[10px] font-black leading-4 text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-emerald-700"
                      >
                        {returningKeys.has(row.key) ? <RefreshCw size={13} className="animate-spin" /> : row.returnStatus === 'returned' ? <CheckCircle2 size={13} /> : <Send size={13} />}
                        {returningKeys.has(row.key) ? 'Returning…' : row.returnStatus === 'returned' ? 'Returned to Card Room' : 'Return to Card Room'}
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
                  disabled={row.returnStatus === 'returned' || returningKeys.has(row.key)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-emerald-700"
                >
                  {returningKeys.has(row.key) ? <RefreshCw size={14} className="animate-spin" /> : row.returnStatus === 'returned' ? <CheckCircle2 size={14} /> : <Send size={14} />}
                  {returningKeys.has(row.key) ? 'Returning…' : row.returnStatus === 'returned' ? 'Returned to Card Room' : 'Return to Card Room'}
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
          row={selectedRow}
          onClose={() => setSelectedFolder(null)}
          onReturn={() => void returnToCardRoom(selectedRow)}
          returning={returningKeys.has(selectedRow.key)}
        />
      )}
    </section>
  );
}
