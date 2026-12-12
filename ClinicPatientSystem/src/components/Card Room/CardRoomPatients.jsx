import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Printer,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useAuth } from '../context/AuthContext.jsx';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';
import IndividualFolderPaper from '../IndividualFolderPaper.jsx';
import { getPatientCardNoteRows } from '../../utils/patientCardNotes.js';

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

const isValidPatientCardDate = (value) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = 2000 + Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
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

const hasActiveVisit = (patient) =>
  patient?.hasActiveVisit ?? Boolean(patient?.activeVisit || patient?.activeQueue);

const isFolderRoutable = (status) =>
  [
    'In Card Room',
    'Available',
    'Available in Card Room',
    'With Room',
    'With Examination Room',
    'With Emergency Room',
  ].includes(status);

function ReturningFolderCardModal({
  patient,
  history,
  token,
  clinicalRecordsRestricted,
  canAddClinicalNotes,
  onClose,
  onPrint,
  onRoute,
  routeDestination,
  onDestinationChange,
  routing,
  routeError,
}) {
  const [encounterHistory, setEncounterHistory] = useState(history);
  const [clinicalNote, setClinicalNote] = useState('');
  const [clinicalNoteDate, setClinicalNoteDate] = useState(() => dateLabel(new Date()));
  const [clinicalNoteSaving, setClinicalNoteSaving] = useState(false);
  const [clinicalNoteError, setClinicalNoteError] = useState('');
  const [clinicalNoteNotice, setClinicalNoteNotice] = useState('');
  const fullName = titleCase(patient.fullName || [
    patient.firstName,
    patient.fatherName,
    patient.grandfatherName,
  ].filter(Boolean).join(' '));
  const hasEthiopianDob = [patient.dobDay, patient.dobMonth, patient.dobYear]
    .every((part) => part !== null && part !== undefined && part !== '');
  const dateOfBirth = hasEthiopianDob
    ? `${patient.dobDay}/${patient.dobMonth}/${patient.dobYear} E.C.`
    : patient.dateOfBirth
      ? `${new Intl.DateTimeFormat('en-u-ca-ethiopic', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          timeZone: 'Africa/Addis_Ababa',
        }).format(new Date(patient.dateOfBirth))} E.C.`
      : '';
  const chronologicalHistory = [...encounterHistory].sort(
    (first, second) => new Date(first.visitDate || first.encounterDate || 0)
      - new Date(second.visitDate || second.encounterDate || 0)
  );
  const latestEncounter = [...chronologicalHistory].reverse().find((visit) =>
    visit.id && !String(visit.id).startsWith('legacy-')
  );
  const saveClinicalNote = async (event) => {
    event.preventDefault();
    const note = clinicalNote.trim();
    if (!note || !latestEncounter?.id || clinicalNoteSaving) return;
    if (!isValidPatientCardDate(clinicalNoteDate)) {
      setClinicalNoteError('Enter the date in DD/MM/YY format.');
      return;
    }

    setClinicalNoteSaving(true);
    setClinicalNoteError('');
    setClinicalNoteNotice('');
    try {
      const response = await fetch(`/api/card-room/patients/${encodeURIComponent(patient.id)}/clinical-notes`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ note, noteDate: clinicalNoteDate, visitId: latestEncounter.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result.data?.visitId || !result.data?.note) {
        throw new Error(result?.message || `Unable to save the clinical note (${response.status}).`);
      }

      setEncounterHistory((existingHistory) => existingHistory.map((visit) =>
        String(visit.id) === String(result.data.visitId)
          ? {
              ...visit,
              folderNotes: [...(Array.isArray(visit.folderNotes) ? visit.folderNotes : []), result.data.note],
            }
          : visit
      ));
      setClinicalNote('');
      setClinicalNoteNotice(result.message || 'Clinical note saved to the Patient Card.');
    } catch (saveError) {
      setClinicalNoteError(saveError.message || 'Unable to save the clinical note.');
    } finally {
      setClinicalNoteSaving(false);
    }
  };
  const folderRoutable = isFolderRoutable(patient.folderStatus);
  const activeVisit = patient.activeVisit || patient.activeQueue;

  return (
    <div
      className="returning-folder-modal fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5 lg:left-64 lg:z-50"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="returning-folder-title"
        className="returning-folder-dialog my-auto max-h-[calc(100dvh-6rem)] w-full max-w-5xl overflow-y-auto rounded-2xl bg-slate-50 p-3 shadow-2xl sm:max-h-[calc(100dvh-7rem)] sm:p-5"
      >
        <header className="returning-no-print mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Existing student record</p>
            <h2 id="returning-folder-title" className="mt-1 text-xl font-bold text-slate-900">{fullName}</h2>
            <p className="mt-1 text-sm text-slate-500">MRN {patient.patientId} · Student ID {patient.universityIdNumber || '—'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close folder and card" className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900">
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-4">
          <IndividualFolderPaper
            className="returning-modal-print-folder mx-auto w-full max-w-3xl"
            facilityName={patient.facilityName || 'MAU Campus Student Clinic'}
            registrationDate={patient.dateOfRegistration || patient.createdAt ? dateLabel(patient.dateOfRegistration || patient.createdAt) : ''}
            medicalRecordNumber={patient.patientId}
            firstName={titleCase(patient.firstName) || fullName}
            fatherName={titleCase(patient.fatherName)}
            grandfatherName={titleCase(patient.grandfatherName)}
            sex={titleCase(patient.sex)}
            dobDay={patient.dobDay}
            dobMonth={patient.dobMonth}
            dobYear={patient.dobYear}
            dateOfBirth={dateOfBirth}
            age={patient.age == null ? '' : `${patient.age} years`}
            address={patient.address}
            region={patient.region}
            woredaSubcity={patient.woredaSubcity || patient.woreda}
            department={departmentLabel(patient.academicDepartment)}
            kebele={patient.kebele}
            studentIdNumber={patient.universityIdNumber}
            phoneNumber={patient.phoneNumber}
          />

          <section className="returning-modal-print-card mx-auto w-full max-w-3xl border border-slate-700 bg-[#fffdf7] p-3 text-slate-950 shadow-sm sm:p-5">
            <header className="border-b border-slate-600 pb-2 text-center">
              <h3 className="text-sm font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h3>
              <p className="mt-1 text-xs font-bold tracking-widest">PATIENT CARD</p>
              <p className="mt-1 text-[9px] font-semibold text-slate-700">FMOH Ver 02/02 Federal · Inside Individual Folder</p>
            </header>
            <dl className="mt-2 grid grid-cols-2 border-b border-slate-700 sm:grid-cols-4">
              {[
                ['MEDICAL RECORD NUMBER', patient.patientId],
                ['NAME', fullName],
                ['AGE', patient.age == null ? '' : `${patient.age} years`],
                ['SEX', titleCase(patient.sex)],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 border-b border-r border-slate-400 px-2 py-1.5 last:border-r-0 sm:border-b-0">
                  <dt className="text-[9px] font-bold tracking-wide text-slate-600">{label}</dt>
                  <dd className="mt-0.5 min-h-4 break-words text-[11px] font-semibold text-slate-900">{value || ''}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr>
                    <th className="w-[20%] border border-slate-600 px-2 py-1.5 text-[9px] font-bold text-slate-800">Date<br />(DD/MM/YY)</th>
                    <th className="border border-slate-600 px-2 py-1.5 text-[9px] font-bold text-slate-800">Clinical / Encounter Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {chronologicalHistory.length ? chronologicalHistory.flatMap((visit) => {
                    const noteRows = getPatientCardNoteRows(visit)
                      .filter((row) => !clinicalRecordsRestricted || row.kind === 'folder');
                    const rows = noteRows.length
                      ? noteRows
                      : [{ id: `${visit.id}-empty-note`, date: visit.visitDate || visit.encounterDate, note: '' }];
                    return rows.map((row) => (
                      <tr key={row.id} className="break-inside-avoid align-top">
                        <td className="whitespace-nowrap border border-slate-500 px-2 py-2 text-[10px] font-semibold">
                          {dateLabel(row.date)}
                        </td>
                        <td className="border border-slate-500 px-2 py-2">
                          <p className="whitespace-pre-wrap break-words text-[10px] text-slate-900">{row.note}</p>
                        </td>
                      </tr>
                    ));
                  }) : (
                    <tr>
                      <td className="border border-slate-500 px-2 py-2 text-[10px] text-slate-600" />
                      <td className="border border-slate-500 px-2 py-2 text-[9px] text-slate-500">
                        {!clinicalRecordsRestricted && 'No Patient Card encounters have been recorded in this folder.'}
                      </td>
                    </tr>
                  )}
                  {canAddClinicalNotes && (
                    <tr className="align-top">
                      <td className="border border-slate-500 px-2 py-2">
                        <label htmlFor="returning-patient-card-note-date" className="sr-only">Date (DD/MM/YY)</label>
                        <input
                          id="returning-patient-card-note-date"
                          value={clinicalNoteDate}
                          onChange={(event) => {
                            setClinicalNoteDate(event.target.value);
                            setClinicalNoteError('');
                          }}
                          inputMode="numeric"
                          maxLength={8}
                          placeholder="DD/MM/YY"
                          aria-label="Date (DD/MM/YY)"
                          className="w-full min-w-0 border-0 bg-transparent px-0 py-1 text-[10px] font-semibold text-slate-900 outline-none focus:ring-0"
                        />
                      </td>
                      <td className="border border-slate-500 p-0">
                        <form onSubmit={saveClinicalNote} className="p-2">
                          <label htmlFor="returning-patient-card-note" className="sr-only">Clinical / Encounter Notes</label>
                          <textarea
                            id="returning-patient-card-note"
                            value={clinicalNote}
                            onChange={(event) => {
                              setClinicalNote(event.target.value);
                              setClinicalNoteError('');
                              setClinicalNoteNotice('');
                            }}
                            rows={7}
                            maxLength={5000}
                            placeholder="Type clinical / encounter notes here..."
                            style={{
                              lineHeight: '1.65rem',
                              backgroundImage: 'linear-gradient(to bottom, transparent calc(100% - 1px), #cbd5e1 1px)',
                              backgroundSize: '100% 1.65rem',
                            }}
                            className="w-full resize-y border-0 bg-transparent px-2 py-0 text-[10px] text-slate-900 outline-none focus:ring-0"
                          />
                          <div className="returning-no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-2 pt-2">
                            <div className="min-w-0">
                              {clinicalNoteError && <p role="alert" className="text-[10px] text-rose-700">{clinicalNoteError}</p>}
                              {clinicalNote.trim() && !isValidPatientCardDate(clinicalNoteDate) && !clinicalNoteError && (
                                <p role="alert" className="text-[10px] text-rose-700">Enter the date in DD/MM/YY format.</p>
                              )}
                              {clinicalNoteNotice && <p role="status" className="text-[10px] text-teal-800">{clinicalNoteNotice}</p>}
                              {!latestEncounter?.id && <p className="text-[10px] text-amber-800">Save this note with Check In &amp; Route.</p>}
                            </div>
                            <button
                              type="submit"
                              disabled={!clinicalNote.trim() || !latestEncounter?.id || clinicalNoteSaving}
                              className="rounded bg-teal-700 px-3 py-1.5 text-[10px] font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {clinicalNoteSaving ? 'Saving…' : 'Save note'}
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <footer className="mt-2 border-t border-slate-500 pt-2 text-[8px] leading-3.5 text-slate-800">
              <p className="font-bold">Notes: Encounter notes must include:</p>
              <ol className="list-decimal space-y-0.5 pl-4">
                <li>Main diagnosis, written as Main Dx, followed by diagnosis according to the provider&apos;s clinical judgment (free diagnosis).</li>
                <li>Other diagnosis, if any.</li>
                <li>HMIS disease classification, written as HMIS Dx, corresponding to the Main Dx. It must be assigned by the health professional and written clearly in capital letters.</li>
              </ol>
              <p className="mt-1">Time may be written with date when required.</p>
              <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Federal</p>
            </footer>
          </section>
        </div>

        <footer className="returning-no-print mt-4 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          {routeError && <p role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{routeError}</p>}
          {hasActiveVisit(patient) ? (
            <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              This student already has an active visit{activeVisit?.department ? ` in ${activeVisit.department}` : ''}. Manage the existing queue entry instead of creating another visit.
            </p>
          ) : !folderRoutable ? (
            <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              This folder is {patient.folderStatus || 'not currently available'} and cannot be routed from this status.
            </p>
          ) : null}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            {!hasActiveVisit(patient) && folderRoutable ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (clinicalNote.trim() && !isValidPatientCardDate(clinicalNoteDate)) {
                    setClinicalNoteError('Enter the date in DD/MM/YY format.');
                    return;
                  }
                  void onRoute({
                    patientCardNote: clinicalNote.trim(),
                    patientCardNoteDate: clinicalNoteDate,
                  });
                }}
                className="grid flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <label className="text-xs font-semibold text-slate-700">
                  Destination Room
                  <select value={routeDestination} onChange={onDestinationChange} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100">
                    <option>Examination Room</option>
                    <option>Emergency Room</option>
                  </select>
                </label>
                <button type="submit" disabled={routing || clinicalNoteSaving || Boolean(clinicalNote.trim() && !isValidPatientCardDate(clinicalNoteDate))} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
                  {routing ? <RefreshCw size={15} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                  {routing ? 'Routing…' : 'Check In & Route'}
                </button>
              </form>
            ) : <span />}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={onPrint} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <Printer size={15} aria-hidden="true" /> Print Folder &amp; Card
              </button>
              <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Close</button>
            </div>
          </div>
        </footer>
      </section>
    </div>
  );
}

export default function CardRoomPatients() {
  const { token } = useAuth();
  const location = useLocation();
  const initialStudentSearchRef = useRef(Boolean(new URLSearchParams(location.search).get('student')));
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('student') || '');
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState([]);
  const [searchRefresh, setSearchRefresh] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const historyRequestRef = useRef(null);
  const routingRef = useRef(false);
  const routeDestinationTouchedRef = useRef(false);
  const defaultRouteDestinationRef = useRef('Examination Room');
  const [routeDestination, setRouteDestination] = useState('Examination Room');
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [routeSuccess, setRouteSuccess] = useState(null);
  const [printTarget, setPrintTarget] = useState('');

  useEffect(() => {
    let active = true;
    fetchCardRoomSettings(token)
      .then((settings) => {
        const defaultRoom = ['Examination Room', 'Emergency Room'].includes(settings.defaultRoutingRoom)
          ? settings.defaultRoutingRoom
          : 'Examination Room';
        defaultRouteDestinationRef.current = defaultRoom;
        if (active && !routeDestinationTouchedRef.current) {
          setRouteDestination(defaultRoom);
        }
      })
      .catch((settingsError) => {
        if (active) setRouteError(settingsError.message || 'Unable to load the default routing room.');
      });
    return () => { active = false; };
  }, [token]);

  const loadHistory = useCallback(async (patientId, openModal = false) => {
    historyRequestRef.current?.abort();
    const requestController = new AbortController();
    historyRequestRef.current = requestController;
    setHistoryLoading(true);
    setHistoryError('');
    setSelectedPatient(null);
    setRouteSuccess(null);
    setRouteError('');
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
      if (openModal) setFolderModalOpen(true);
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
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleFolderUpdated = (payload) => {
      if (query.length >= 2) setSearchRefresh((current) => current + 1);
      if (payload?.patientRecordId === selectedPatient?.id && !routingRef.current) {
        void loadHistory(selectedPatient.id);
      }
    };
    const handleQueueUpdated = () => {
      if (query.length >= 2) setSearchRefresh((current) => current + 1);
    };
    socket.on('folder:updated', handleFolderUpdated);
    socket.on('clinic:queue-updated', handleQueueUpdated);
    return () => {
      socket.off('folder:updated', handleFolderUpdated);
      socket.off('clinic:queue-updated', handleQueueUpdated);
      socket.disconnect();
    };
  }, [loadHistory, query, selectedPatient?.id, token]);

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
          if (result.data.length === 1 && initialStudentSearchRef.current) {
            initialStudentSearchRef.current = false;
            void loadHistory(result.data[0].id, true);
          }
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
    setRouteError('');
  };

  const routePatient = async ({ patientCardNote = '', patientCardNoteDate = '' } = {}) => {
    if (!selectedPatient || routing) return;
    const patientId = selectedPatient.id;
    const studentName = titleCase(selectedPatient.fullName || [
      selectedPatient.firstName,
      selectedPatient.fatherName,
      selectedPatient.grandfatherName,
    ].filter(Boolean).join(' '));
    const destination = routeDestination;
    routingRef.current = true;
    setRouting(true);
    setRouteError('');
    try {
      const response = await fetch(`/api/card-room/patients/${encodeURIComponent(patientId)}/route`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          destinationRoom: destination,
          ...(patientCardNote ? { patientCardNote, patientCardNoteDate } : {}),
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
      setRouteSuccess({
        ...result,
        message: `${studentName} checked in and routed to ${destination}.`,
      });
      setFolderModalOpen(false);
      setSelectedPatient(null);
      setHistoryError('');
      routeDestinationTouchedRef.current = false;
      setRouteDestination(defaultRouteDestinationRef.current);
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
    initialStudentSearchRef.current = false;
    setFolderModalOpen(false);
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

  return (
    <div className="mx-auto max-w-7xl space-y-4" data-print-target={printTarget}>
      <style>{`
        .returning-modal-print-card,
        .returning-modal-print-card * {
          font-family: "Times New Roman", Times, serif !important;
          font-size: 12pt !important;
        }

        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden !important; }
          [data-print-target="folder-card"] .returning-folder-modal,
          [data-print-target="folder-card"] .returning-folder-modal * { visibility: visible !important; }
          [data-print-target="folder-card"] .returning-folder-modal { position: absolute; inset: 0 auto auto 0; display: block !important; width: 100%; overflow: visible; background: white !important; padding: 0 !important; }
          [data-print-target="folder-card"] .returning-folder-dialog { position: static !important; display: block !important; width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; background: white !important; box-shadow: none !important; }
          [data-print-target="folder-card"] .returning-modal-print-folder,
          [data-print-target="folder-card"] .returning-modal-print-card { width: 100% !important; max-width: none !important; margin: 0 0 8mm !important; break-inside: avoid; }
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
            <label htmlFor="returning-student-search" className="sr-only">Search by MRN, Student ID, Name, or Phone</label>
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
                  initialStudentSearchRef.current = false;
                  setSearch(value);
                  setFolderModalOpen(false);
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
                placeholder="Search by MRN, Student ID, Name, or Phone"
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
              <p className="text-[11px] text-slate-500">{patients.length} result{patients.length === 1 ? '' : 's'} · select an action</p>
            </div>
            <button type="button" onClick={() => setSearchRefresh((current) => current + 1)} aria-label="Refresh student search" className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={14} /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2.5">Full Name · MRN · Student ID</th>
                  <th className="px-3 py-2.5">Sex / Age</th>
                  <th className="px-3 py-2.5">Department</th>
                  <th className="px-3 py-2.5">Last Visit</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((patient) => {
                  const name = titleCase(patient.fullName || [
                    patient.firstName,
                    patient.fatherName,
                    patient.grandfatherName,
                  ].filter(Boolean).join(' '));
                  return (
                    <tr key={patient.id} className="align-middle hover:bg-teal-50/40">
                      <td className="min-w-56 px-3 py-3">
                        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
                        <p className="mt-1 text-[11px] text-slate-500">MRN {patient.patientId || '—'} · Student ID {patient.universityIdNumber || '—'}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm text-slate-700">
                        {titleCase(patient.sex) || '—'}{patient.age == null ? '' : ` / ${patient.age} yrs`}
                      </td>
                      <td className="px-3 py-3 text-sm text-slate-700">{departmentLabel(patient.academicDepartment) || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm text-slate-700">{dateLabel(patient.lastVisitDate)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => void loadHistory(patient.id, true)}
                            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            View Folder &amp; Card
                          </button>
                          <button
                            type="button"
                            onClick={() => void loadHistory(patient.id, true)}
                            className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-2.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            Check In / Route
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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

      {folderModalOpen && selectedPatient && (
        <ReturningFolderCardModal
          patient={selectedPatient}
          history={history}
          token={token}
          clinicalRecordsRestricted={Boolean(selectedPatient.clinicalRecordsRestricted)}
          canAddClinicalNotes={Boolean(selectedPatient.canAddClinicalNotes)}
          onClose={() => setFolderModalOpen(false)}
          onPrint={() => printSection('folder-card')}
          onRoute={routePatient}
          routeDestination={routeDestination}
          onDestinationChange={selectDestination}
          routing={routing}
          routeError={routeError}
        />
      )}
    </div>
  );
}
