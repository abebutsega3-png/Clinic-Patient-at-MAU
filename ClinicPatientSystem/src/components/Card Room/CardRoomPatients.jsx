import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useAuth } from '../context/AuthContext.jsx';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';

const dateLabel = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: 'Africa/Addis_Ababa',
  }).format(date);
};

const errorMessage = async (response) => {
  const result = await response.json().catch(() => ({}));
  return result.message || `Request failed (${response.status}).`;
};

const titleCase = (value) => String(value || '')
  .trim()
  .toLocaleLowerCase()
  .replace(/(^|[\s'-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const departmentLabel = (value) => String(value || '')
  .trim()
  .split(/\s+/)
  .map((word) => word.length <= 3 ? word.toLocaleUpperCase() : titleCase(word))
  .join(' ');

const queueStatusLabel = (value) => titleCase(String(value || 'Waiting').replace(/[_-]+/g, ' '));

const hasActiveVisit = (patient) =>
  patient?.hasActiveVisit ?? Boolean(patient?.activeVisit || patient?.activeQueue);

const isFolderAvailable = (status) =>
  ['In Card Room', 'Available', 'Available in Card Room'].includes(status);

const activeStatus = (patient) => {
  const activeVisit = patient?.activeVisit || patient?.activeQueue;
  if (activeVisit) {
    return `${departmentLabel(activeVisit.department)} · ${queueStatusLabel(activeVisit.status)}`;
  }
  return isFolderAvailable(patient?.folderStatus)
    ? 'Available in Card Room'
    : `Folder ${patient?.folderStatus || 'not currently in Card Room'}`;
};

function FolderDetails({ patient }) {
  const entries = [
    ['Medical Record Number', patient.patientId],
    ['Folder version', patient.formVersion || 'FMOH ver 02/02'],
    ['Folder status', patient.folderStatus || patient.patientStatus],
    ['Date of registration', dateLabel(patient.dateOfRegistration || patient.createdAt)],
    ['First name', titleCase(patient.firstName)],
    ["Father's name", titleCase(patient.fatherName)],
    ["Grandfather's name", titleCase(patient.grandfatherName)],
    ['Sex', titleCase(patient.sex)],
    ['Age', patient.age == null ? '' : `${patient.age} years`],
    ['Department', departmentLabel(patient.academicDepartment)],
    ['Student ID No.', patient.universityIdNumber],
    ['Phone number', patient.phoneNumber],
    ['Region', patient.region],
    ['Woreda / Subcity', patient.woreda],
    ['Kebele', patient.kebele],
  ];

  return (
    <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {entries.map(([label, value]) => (
        <div key={label} className="min-w-0 border-b border-slate-100 pb-1.5">
          <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold text-slate-800">{value || 'Not recorded'}</dd>
        </div>
      ))}
    </dl>
  );
}

function VisitRow({ visit, onOpen }) {
  const room = visit.queue?.department || visit.department;
  const queueNumber = visit.queue?.queueNumber;

  return (
    <tr className="border-b border-slate-100 last:border-0">
      <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-700">{dateLabel(visit.visitDate)}</td>
      <td className="min-w-36 px-3 py-2.5 text-sm font-medium text-slate-800">{departmentLabel(room) || 'Clinic visit'}</td>
      <td className="px-3 py-2.5 text-xs text-slate-600">
        <span className="block whitespace-nowrap">{queueNumber ? `Queue ${queueNumber}` : visit.visitId || visit.visitType || '—'}</span>
        {queueNumber && visit.visitId && <span className="mt-0.5 block whitespace-nowrap text-[10px] text-slate-400">Visit {visit.visitId}</span>}
      </td>
      <td className="px-3 py-2.5">
        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
          {queueStatusLabel(visit.queue?.status || visit.status || 'Recorded')}
        </span>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-right">
        <button type="button" onClick={onOpen} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          Open Patient Card
        </button>
      </td>
    </tr>
  );
}

function PatientCardDocument({ patient, visit }) {
  const encounterDate = dateLabel(visit.encounterDate || visit.visitDate);
  const visitName = titleCase(patient.fullName || [
    patient.firstName,
    patient.fatherName,
    patient.grandfatherName,
  ].filter(Boolean).join(' '));
  const room = departmentLabel(visit.roomName || visit.queue?.department || visit.department);
  const encounterRows = [
    ['Room / Department', room],
    ['Chief Complaint', visit.chiefComplaint],
    ['Encounter Notes', visit.encounterNotes],
    ['Main Dx', visit.mainDx || visit.diagnosis, true],
    ['Other diagnosis', visit.otherDiagnosis, true],
    ['HMIS Dx', visit.hmisDx || visit.hmisDiagnosis, true],
    ['Provider', visit.providerName || visit.provider],
    ['Status', queueStatusLabel(visit.queue?.status || visit.status)],
    ['Handover status', visit.queue?.handoverStatus],
  ];

  return (
    <article className="returning-print-card mx-auto w-full max-w-4xl border border-slate-700 bg-white p-3 text-slate-950 sm:p-5">
      <header className="relative border-b-2 border-slate-700 pb-2 text-center">
        <h3 className="text-sm font-extrabold tracking-wide sm:text-base">MEKDELA AMBA UNIVERSITY</h3>
        <p className="mt-0.5 text-xs font-bold tracking-widest sm:text-sm">PATIENT CARD</p>
        <span className="mt-1 inline-block text-[10px] font-semibold text-slate-600">FMOH Ver 02/02</span>
      </header>

      <dl className="grid grid-cols-2 border-b border-slate-700 sm:grid-cols-4">
        {[
          ['NAME', visitName],
          ['MEDICAL RECORD NUMBER', patient.patientId],
          ['AGE', patient.age == null ? '' : `${patient.age} years`],
          ['SEX', titleCase(patient.sex)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 border-b border-r border-slate-300 px-2 py-2 last:border-r-0 sm:border-b-0">
            <dt className="text-[9px] font-bold tracking-wide text-slate-600 sm:text-[10px]">{label}</dt>
            <dd className="mt-0.5 min-h-4 break-words text-xs font-semibold sm:text-sm">{value || ''}</dd>
          </div>
        ))}
      </dl>

      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="bg-slate-50 text-left">
            <th className="w-[22%] border border-slate-600 px-2 py-1.5 text-[10px] font-bold sm:text-xs">Date (DD/MM/YY)</th>
            <th className="border border-slate-600 px-2 py-1.5 text-[10px] font-bold sm:text-xs">Clinical Encounter Notes</th>
          </tr>
        </thead>
        <tbody>
          {encounterRows.map(([label, value, uppercase]) => (
            <tr key={label}>
              {label === encounterRows[0][0] && (
                <td rowSpan={encounterRows.length + 4} className="align-top border border-slate-600 px-2 py-2 text-xs font-semibold">
                  {encounterDate === 'Not recorded' ? '' : encounterDate}
                </td>
              )}
              <td className="h-8 border border-slate-600 px-2 py-1.5 text-[11px] leading-4 sm:text-xs">
                <span className="mr-1.5 text-[9px] font-bold text-slate-600 sm:text-[10px]">{label}:</span>
                <span className="whitespace-pre-wrap break-words font-medium">{uppercase ? String(value || '').toLocaleUpperCase() : value || ''}</span>
              </td>
            </tr>
          ))}
          {[0, 1, 2, 3].map((line) => (
            <tr key={`blank-${line}`}>
              <td className="h-8 border border-slate-600 px-2" aria-label="Blank encounter note line" />
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="mt-3 border-t border-slate-500 pt-2 text-[9px] leading-3.5 text-slate-800 sm:text-[10px] sm:leading-4">
        <p className="font-bold">Notes Encounter Notes Must Include :-</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          <li>Main diagnosis, written as main Dx: Followed by diagnosis, according to the judgment of the provider (free diagnosis)</li>
          <li>Other diagnosis, if any</li>
          <li>CHMIS disease classification, written as HMIS Dx: Followed by diagnosis corresponding to HMIS disease classification, on single line at end of notes. This classification may be the same as the Main Dx or based on the Main Dx. The HMIS DX must be assigned by the health professional who sees the patient. The HMIS DX must be written clearly in capital letters.</li>
        </ol>
        <p className="mt-1">Time may be written with date when required.</p>
        <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Folder</p>
      </footer>
    </article>
  );
}

export default function CardRoomPatients() {
  const { token } = useAuth();
  const location = useLocation();
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('student') || '');
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState([]);
  const [searchRefresh, setSearchRefresh] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const historyRequestRef = useRef(null);
  const routingRef = useRef(false);
  const routeDestinationTouchedRef = useRef(false);
  const [routeDestination, setRouteDestination] = useState('Examination Room');
  const [priority, setPriority] = useState('Normal');
  const [routingNote, setRoutingNote] = useState('');
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [routeSuccess, setRouteSuccess] = useState(null);
  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [editForm, setEditForm] = useState({
    firstName: '',
    fatherName: '',
    grandfatherName: '',
    universityIdNumber: '',
    sex: '',
    age: '',
    academicDepartment: '',
    phoneNumber: '',
    region: '',
    woreda: '',
    kebele: '',
  });
  const [expandedVisit, setExpandedVisit] = useState(null);
  const [printTarget, setPrintTarget] = useState('');

  useEffect(() => {
    let active = true;
    fetchCardRoomSettings(token)
      .then((settings) => {
        if (
          active
          && !routeDestinationTouchedRef.current
          && ['Examination Room', 'Emergency Room'].includes(settings.defaultRoutingRoom)
        ) {
          setRouteDestination(settings.defaultRoutingRoom);
          setPriority(settings.defaultRoutingRoom === 'Emergency Room' ? 'Emergency' : 'Normal');
        }
      })
      .catch((settingsError) => {
        if (active) setRouteError(settingsError.message || 'Unable to load the default routing room.');
      });
    return () => { active = false; };
  }, [token]);

  const loadHistory = useCallback(async (patientId) => {
    historyRequestRef.current?.abort();
    const requestController = new AbortController();
    historyRequestRef.current = requestController;
    setHistoryLoading(true);
    setHistoryError('');
    setSelectedPatient(null);
    setRouteSuccess(null);
    setRouteError('');
    setExpandedVisit(null);
    try {
      const response = await fetch(`/api/card-room/patients/${encodeURIComponent(patientId)}/history`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: requestController.signal,
      });
      if (requestController.signal.aborted) return;
      if (!response.ok) throw new Error(await errorMessage(response));
      const result = await response.json();
      if (requestController.signal.aborted) return;
      if (!result.success || !result.data) throw new Error(result.message || 'Unable to load the student folder.');
      setSelectedPatient(result.data);
      setEditForm({
        firstName: result.data.firstName || '',
        fatherName: result.data.fatherName || '',
        grandfatherName: result.data.grandfatherName || '',
        universityIdNumber: result.data.universityIdNumber || '',
        sex: result.data.sex || '',
        age: result.data.age == null ? '' : String(result.data.age),
        academicDepartment: result.data.academicDepartment || '',
        phoneNumber: result.data.phoneNumber || '',
        region: result.data.region || '',
        woreda: result.data.woreda || '',
        kebele: result.data.kebele || '',
      });
      setEditing(false);
    } catch (loadError) {
      if (!requestController.signal.aborted) {
        setHistoryError(loadError.message || 'Unable to load the student folder.');
      }
    } finally {
      if (historyRequestRef.current === requestController) {
        historyRequestRef.current = null;
        setHistoryLoading(false);
      }
    }
  }, [token]);

  useEffect(() => {
    if (!token || !selectedPatient?.id) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleFolderUpdated = (payload) => {
      if (payload?.patientRecordId !== selectedPatient.id || routingRef.current) return;
      void loadHistory(selectedPatient.id);
    };
    socket.on('folder:updated', handleFolderUpdated);
    return () => {
      socket.off('folder:updated', handleFolderUpdated);
      socket.disconnect();
    };
  }, [loadHistory, selectedPatient?.id, token]);

  useEffect(() => () => {
    historyRequestRef.current?.abort();
    historyRequestRef.current = null;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (query.length < 2) return undefined;
    let active = true;
    const controller = new AbortController();
    const searchPatients = async () => {
      setSearchLoading(true);
      setSearchError('');
      try {
        const response = await fetch(`/api/card-room/patients/search?q=${encodeURIComponent(query)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(await errorMessage(response));
        const result = await response.json();
        if (!result.success || !Array.isArray(result.data)) throw new Error(result.message || 'Unable to search student folders.');
        if (active) {
          setPatients(result.data);
          if (result.data.length === 1) void loadHistory(result.data[0].id);
        }
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setSearchError(loadError.message || 'Unable to search student folders.');
          setPatients([]);
        }
      } finally {
        if (active) setSearchLoading(false);
      }
    };
    void searchPatients();
    return () => {
      active = false;
      controller.abort();
    };
  }, [query, searchRefresh, token, loadHistory]);

  const submitSearch = (event) => {
    event.preventDefault();
    setQuery(search.trim());
  };

  const selectDestination = (event) => {
    const destination = event.target.value;
    routeDestinationTouchedRef.current = true;
    setRouteDestination(destination);
    setPriority(destination === 'Emergency Room' ? 'Emergency' : 'Normal');
    setRouteError('');
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!selectedPatient || savingEdit) return;
    setSavingEdit(true);
    setEditError('');
    try {
      const response = await fetch(`/api/card-room/patients/${encodeURIComponent(selectedPatient.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editForm),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const result = await response.json();
      if (!result.success || !result.data) throw new Error(result.message || 'Unable to update the student folder.');
      setSelectedPatient((current) => ({ ...current, ...result.data }));
      setEditing(false);
    } catch (saveError) {
      setEditError(saveError.message || 'Unable to update the student folder.');
    } finally {
      setSavingEdit(false);
    }
  };

  const routePatient = async () => {
    if (!selectedPatient || routing) return;
    routingRef.current = true;
    setRouting(true);
    setRouteError('');
    try {
      const response = await fetch(`/api/card-room/patients/${encodeURIComponent(selectedPatient.id)}/route`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          destinationRoom: routeDestination,
          priority,
          routingNote,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 409 && (result.hasActiveVisit || result.activeQueue || result.activeVisit || result.folderStatus)) {
        const activeVisit = result.activeVisit || result.activeQueue || null;
        setSelectedPatient((current) => current
          ? {
              ...current,
              activeVisit,
              activeQueue: activeVisit,
              hasActiveVisit: Boolean(activeVisit || result.hasActiveVisit),
              folderStatus: result.folderStatus || current.folderStatus,
            }
          : current);
        setRouteError(result.message || 'This student is not currently available for routing.');
        return;
      }
      if (!response.ok || !result.success) throw new Error(result.message || `Request failed (${response.status}).`);
      setRouteSuccess(result);
      await loadHistory(selectedPatient.id);
      setRouteSuccess(result);
    } catch (routeFailure) {
      setRouteError(routeFailure.message || 'Unable to route the student.');
    } finally {
      routingRef.current = false;
      setRouting(false);
    }
  };

  const clearSearch = () => {
    historyRequestRef.current?.abort();
    historyRequestRef.current = null;
    setSearch('');
    setQuery('');
    setPatients([]);
    setSearchError('');
    setSearchLoading(false);
    setSelectedPatient(null);
    setHistoryError('');
    setRouteSuccess(null);
  };

  const printSection = (target) => {
    setPrintTarget(target);
    window.requestAnimationFrame(() => window.print());
  };

  useEffect(() => {
    const resetPrintTarget = () => setPrintTarget('');
    window.addEventListener('afterprint', resetPrintTarget);
    return () => window.removeEventListener('afterprint', resetPrintTarget);
  }, []);

  const history = selectedPatient?.history || [];
  const selectedActiveVisit = selectedPatient?.activeVisit || selectedPatient?.activeQueue || null;
  const selectedHasActiveVisit = hasActiveVisit(selectedPatient);
  const selectedFolderAvailable = isFolderAvailable(selectedPatient?.folderStatus);

  return (
    <div className="mx-auto max-w-7xl space-y-4" data-print-target={printTarget}>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden !important; }
          [data-print-target="folder"] .returning-print-folder,
          [data-print-target="folder"] .returning-print-folder *,
          [data-print-target="card"] .returning-print-card,
          [data-print-target="card"] .returning-print-card * { visibility: visible !important; }
          [data-print-target="folder"] .returning-print-folder { position: absolute; inset: 0 auto auto 0; width: 100%; max-width: none; }
          [data-print-target="card"] .returning-card-modal,
          [data-print-target="card"] .returning-card-dialog { position: static !important; display: block !important; width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; background: white !important; box-shadow: none !important; }
          [data-print-target="card"] .returning-print-card { position: static !important; width: 100% !important; max-width: none !important; margin: 0 !important; }
          .returning-no-print { display: none !important; }
        }
      `}</style>

      <header className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="grid gap-3 lg:grid-cols-[minmax(190px,0.8fr)_minmax(0,2fr)_auto] lg:items-center">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">Card Room · Patient Intake</p>
            <h1 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900">Returning Student Patient</h1>
          </div>
          <form onSubmit={submitSearch} className="flex min-w-0 flex-wrap gap-2">
            <label htmlFor="returning-student-search" className="sr-only">Search by student ID, medical record number, or student name</label>
            <div className="relative min-w-[180px] flex-1">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                id="returning-student-search"
                type="search"
                autoComplete="off"
                value={search}
                onChange={(event) => {
                  const value = event.target.value;
                  historyRequestRef.current?.abort();
                  historyRequestRef.current = null;
                  setHistoryLoading(false);
                  setSearch(value);
                  setSelectedPatient(null);
                  setHistoryError('');
                  setRouteError('');
                  setRouteSuccess(null);
                  if (value.trim().length < 2) {
                    setPatients([]);
                    setSearchError('');
                    setSearchLoading(false);
                  }
                }}
                placeholder="Search by Student ID, MRN, or Name..."
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
              <Search size={15} aria-hidden="true" /> Search
            </button>
            {search && (
              <button type="button" onClick={clearSearch} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Clear
              </button>
            )}
          </form>
          <Link to="/card-room/patients" className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Register New Student <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </header>

      {routeSuccess && (
        <section role="status" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 shrink-0" size={20} aria-hidden="true" />
            <div>
              <p className="font-semibold">{routeSuccess.message}</p>
              <p className="mt-1 text-sm">Queue {routeSuccess.data?.queue?.queueNumber || 'created'} · {routeSuccess.data?.queue?.department || routeDestination}</p>
            </div>
          </div>
          <div className="returning-no-print flex flex-wrap gap-2">
            <Link to="/card-room/queue" className="rounded-lg bg-emerald-800 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-900">Queue & Room Routing</Link>
            <button type="button" onClick={clearSearch} className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-900">Search Another Student</button>
          </div>
        </section>
      )}

      {searchError && query.length >= 2 && query === search.trim() && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{searchError}</p>}

      {searchLoading && (
        <div role="status" aria-label="Searching student folders" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          <RefreshCw size={15} className="animate-spin text-teal-700" aria-hidden="true" /> Searching student folders…
        </div>
      )}

      {!searchLoading && query.length >= 2 && query === search.trim() && patients.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Matching Student Folders</h2>
              <p className="text-[11px] text-slate-500">{patients.length} result{patients.length === 1 ? '' : 's'}{patients.length === 1 ? ' · opening folder' : ' · select a student'}</p>
            </div>
            <button type="button" onClick={() => setSearchRefresh((current) => current + 1)} aria-label="Refresh student search" className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={14} /></button>
          </div>
          <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
            {patients.map((patient) => (
              <button
                type="button"
                key={patient.id}
                onClick={() => void loadHistory(patient.id)}
                className={`grid w-full gap-x-3 gap-y-1.5 px-3 py-2 text-left transition hover:bg-teal-50/50 sm:grid-cols-[minmax(150px,1.3fr)_minmax(90px,0.7fr)_minmax(145px,1fr)_minmax(100px,0.8fr)_auto] sm:items-center ${selectedPatient?.id === patient.id ? 'bg-teal-50' : ''}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900">{titleCase(patient.fullName || [patient.firstName, patient.fatherName, patient.grandfatherName].filter(Boolean).join(' '))}</span>
                  <span className="block truncate text-[11px] text-slate-500">{departmentLabel(patient.academicDepartment) || 'Department not recorded'}</span>
                </span>
                <span className="truncate text-xs text-slate-700"><span className="text-slate-500">ID · </span>{patient.universityIdNumber || '—'}</span>
                <span className="truncate text-xs font-semibold text-teal-800"><span className="font-normal text-slate-500">MRN · </span>{patient.patientId || '—'}</span>
                <span className="text-xs text-slate-700">{titleCase(patient.sex) || '—'}{patient.age == null ? '' : ` · ${patient.age} yrs`}</span>
                <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-semibold ${hasActiveVisit(patient) || !isFolderAvailable(patient.folderStatus) ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${hasActiveVisit(patient) || !isFolderAvailable(patient.folderStatus) ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  {hasActiveVisit(patient)
                    ? `In Queue: ${departmentLabel((patient.activeVisit || patient.activeQueue)?.department)}`
                    : activeStatus(patient)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!searchLoading && query.length >= 2 && query === search.trim() && !searchError && patients.length === 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <UserRound className="mx-auto text-slate-400" size={30} aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-slate-900">No matching student folder</h2>
          <p className="mt-1 text-sm text-slate-500">Check the Student ID or MRN, or search using any part of the student's name.</p>
          <Link to="/card-room/patients" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
            Register New Student Patient <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
      )}

      {(query.length < 2 || query !== search.trim()) && !selectedPatient && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">Search by Student ID No., MRN, or any of the student's names to retrieve the existing folder.</p>
      )}

      {historyLoading && (
        <div role="status" aria-label="Loading student history" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          <RefreshCw size={15} className="animate-spin text-teal-700" aria-hidden="true" /> Loading Individual Folder and patient cards…
        </div>
      )}
      {historyError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{historyError}</p>}

      {selectedPatient && !historyLoading && (
        <div className="grid gap-4 lg:grid-cols-12 lg:items-start">
          <div className="space-y-4 lg:col-span-8">
            <section className="returning-print-folder rounded-xl border-2 border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-slate-400 pb-3">
                <div>
                  <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-950">Mekdela Amba University — Individual Folder</h2>
                  <p className="mt-1 text-xs text-slate-600">
                    {titleCase(selectedPatient.fullName)} · MRN {selectedPatient.patientId} · Student ID {selectedPatient.universityIdNumber}
                  </p>
                </div>
                <div className="returning-no-print flex flex-wrap gap-2">
                  <span className="rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700">FMOH ver 02/02</span>
                  <button type="button" onClick={() => printSection('folder')} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Printer size={14} /> Print Folder</button>
                  <button type="button" onClick={() => setEditing((current) => !current)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Pencil size={14} /> {editing ? 'Cancel edit' : 'Edit Details'}</button>
                </div>
              </header>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-slate-200 py-2 text-xs">
                <span className={`inline-flex items-center gap-1.5 font-semibold ${selectedHasActiveVisit || !selectedFolderAvailable ? 'text-amber-800' : 'text-emerald-800'}`}>
                  <span className={`h-2 w-2 rounded-full ${selectedHasActiveVisit || !selectedFolderAvailable ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  {activeStatus(selectedPatient)}
                </span>
                <span className="text-slate-600">Previous visits: <b className="text-slate-900">{selectedPatient.totalVisits ?? history.length}</b></span>
                <span className="text-slate-600">Last visit: <b className="text-slate-900">{dateLabel(selectedPatient.lastVisitDate)}</b></span>
              </div>
              {selectedPatient.clinicalRecordsRestricted && (
                <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Visit dates, rooms, and queue status are shown. Clinical notes, diagnoses, and provider details require clinical-record access.
                </p>
              )}

              {editing ? (
                <form onSubmit={saveEdit} className="mt-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {[
                      ['firstName', 'First name'],
                      ['fatherName', "Father's name"],
                      ['grandfatherName', "Grandfather's name"],
                      ['universityIdNumber', 'Student ID No.'],
                      ['sex', 'Sex'],
                      ['age', 'Age'],
                      ['academicDepartment', 'Department / Faculty'],
                      ['phoneNumber', 'Phone number'],
                      ['region', 'Region'],
                      ['woreda', 'Woreda / Subcity'],
                      ['kebele', 'Kebele'],
                    ].map(([field, label]) => (
                      <label key={field} className="text-sm font-medium text-slate-700">
                        {label}
                        {field === 'sex' ? (
                          <select
                            value={editForm[field]}
                            onChange={(event) => setEditForm((current) => ({ ...current, [field]: event.target.value }))}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                          >
                            <option value="">Not recorded</option>
                            <option value="Female">Female</option>
                            <option value="Male">Male</option>
                            <option value="Other">Other</option>
                          </select>
                        ) : (
                          <input
                            type={field === 'age' ? 'number' : field === 'phoneNumber' ? 'tel' : 'text'}
                            min={field === 'age' ? 0 : undefined}
                            max={field === 'age' ? 125 : undefined}
                            maxLength={field === 'age' ? undefined : field === 'phoneNumber' ? 30 : field === 'universityIdNumber' ? 80 : 120}
                            value={editForm[field]}
                            onChange={(event) => setEditForm((current) => ({ ...current, [field]: event.target.value }))}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                  {editError && <p role="alert" className="mt-3 text-sm text-rose-700">{editError}</p>}
                  <div className="mt-4 flex justify-end">
                    <button type="submit" disabled={savingEdit} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{savingEdit ? 'Saving…' : 'Save updates'}</button>
                  </div>
                </form>
              ) : (
                <div className="pt-3">
                  <FolderDetails patient={selectedPatient} />
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Previous Patient Cards & Encounters</h2>
                  <p className="text-[11px] text-slate-500">Chronological history · dates shown DD/MM/YY</p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Clock3 size={13} /> {history.length} records</span>
              </div>
              {history.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-left">
                    <thead>
                      <tr className="border-y border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Room</th>
                        <th className="px-3 py-2">Queue / Visit ID</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Patient Card</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((visit) => (
                        <VisitRow key={visit.id} visit={visit} onOpen={() => setExpandedVisit(visit)} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">No previous patient cards or encounters are recorded for this folder.</p>
              )}
            </section>
          </div>

          <aside className="h-fit rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-4 lg:col-span-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Card Room</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">Route Returning Patient</h2>
            <p className="mt-1 text-xs text-slate-500">Create a visit linked to this student's existing folder.</p>

            {selectedHasActiveVisit && (
              <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 shrink-0 text-amber-700" size={17} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-bold">Active Visit</p>
                    <p className="mt-1 text-xs">
                      {selectedActiveVisit
                        ? `${departmentLabel(selectedActiveVisit.department)} · Queue ${selectedActiveVisit.queueNumber || 'number unavailable'} · ${queueStatusLabel(selectedActiveVisit.status)}`
                        : 'An active visit is already recorded for today.'}
                    </p>
                  </div>
                </div>
                <Link to="/card-room/queue" className="mt-3 inline-flex w-full items-center justify-center rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100">
                  Manage in Queue &amp; Room Routing <ArrowRight size={14} className="ml-1" aria-hidden="true" />
                </Link>
              </div>
            )}
            {routeError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{routeError}</p>}

            {!selectedHasActiveVisit && !selectedFolderAvailable && (
              <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 shrink-0 text-amber-700" size={17} aria-hidden="true" />
                  <p>The Individual Folder is {selectedPatient.folderStatus || 'not currently in Card Room'}. Receive it and archive the completed encounter before routing another visit.</p>
                </div>
                <Link to="/card-room/incoming-documents" className="mt-3 inline-flex w-full items-center justify-center rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100">
                  Open Incoming Documents <ArrowRight size={14} className="ml-1" aria-hidden="true" />
                </Link>
              </div>
            )}

            {!selectedHasActiveVisit && selectedFolderAvailable && <form onSubmit={(event) => { event.preventDefault(); void routePatient(); }} className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Destination room
                <select value={routeDestination} onChange={selectDestination} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100">
                  <option>Examination Room</option>
                  <option>Emergency Room</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Priority / triage level
                <select value={priority} onChange={(event) => setPriority(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100">
                  <option>Normal</option>
                  <option>Urgent</option>
                  {routeDestination === 'Emergency Room' && <option>Emergency</option>}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Routing / visit note <span className="font-normal text-slate-400">(optional)</span>
                <textarea value={routingNote} onChange={(event) => setRoutingNote(event.target.value)} maxLength={500} rows={2} placeholder="Returning symptoms or handoff note" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
              </label>
              <button type="submit" disabled={routing} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
                {routing ? <RefreshCw size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                {routing ? 'Routing student…' : 'Route Patient'}
              </button>
            </form>}
          </aside>
        </div>
      )}

      {expandedVisit && (
        <div className="returning-card-modal fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setExpandedVisit(null);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="patient-card-dialog-title" className="returning-card-dialog my-auto max-h-[calc(100vh-2rem)] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-3 shadow-2xl sm:p-5">
            <div className="returning-no-print mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">Previous Patient Card</p>
                <h2 id="patient-card-dialog-title" className="mt-0.5 text-lg font-bold text-slate-900">Patient Card</h2>
              </div>
              <button type="button" onClick={() => setExpandedVisit(null)} aria-label="Close patient card" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <PatientCardDocument patient={selectedPatient} visit={expandedVisit} />
            <div className="returning-no-print mt-3 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => printSection('card')} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"><Printer size={16} /> Print Card</button>
              <button type="button" onClick={() => setExpandedVisit(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
