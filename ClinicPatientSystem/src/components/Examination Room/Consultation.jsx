import { useEffect, useEffectEvent, useState } from 'react';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import { Activity, ClipboardCheck, FolderOpen, History, Stethoscope, X } from 'lucide-react';
import PatientExamination from './PatientExamination.jsx';
import StudentFolderCardModal from '../StudentFolderCardModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

export default function Consultation(props) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const onRefresh = props.onRefresh;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [folderCardOpen, setFolderCardOpen] = useState(false);
  const [liveStatus, setLiveStatus] = useState('Connecting');
  const [activeTab, setActiveTab] = useState('clinical');
  const patient = props.patient;
  const history = props.history;
  const patientRecord = history?.patient || patient?.patientRecordId || {};
  const patientAllergy = patient?.allergies
    || patient?.allergy
    || patientRecord.allergies
    || patientRecord.allergy;
  const patientAllergyText = Array.isArray(patientAllergy) ? patientAllergy.filter(Boolean).join(', ') : patientAllergy;
  const patientChronic = patient?.chronicConditions?.length
    ? patient.chronicConditions
    : patientRecord.chronicConditions || patientRecord.pastMedicalHistory || patientRecord.medicalHistory;
  const patientChronicText = Array.isArray(patientChronic) ? patientChronic.filter(Boolean).join(', ') : patientChronic;
  const pastVisits = (history?.visits || [])
    .filter((visit) => String(visit._id) !== String(patient?.visitId))
    .sort((first, second) => new Date(second.visitDate || 0) - new Date(first.visitDate || 0));

  const refreshDashboard = useEffectEvent(() => onRefresh?.());
  const handlePatientCardSaved = ({ visitId }) => {
    if (visitId) sessionStorage.setItem('folder-card-return-focus-visit', visitId);
    props.onNavigate?.('Folder & Card Return');
    navigate('/examination-room/folder-return');
  };

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => {
      setLiveStatus('Live');
      refreshDashboard();
    };
    socket.on('connect', () => setLiveStatus('Live'));
    socket.on('disconnect', () => setLiveStatus('Reconnecting'));
    socket.on('consultation:completed', refresh);
    socket.on('queue:updated', refresh);
    socket.on('folder:ready-for-return', refresh);
    return () => {
      socket.off('consultation:completed', refresh);
      socket.off('queue:updated', refresh);
      socket.off('folder:ready-for-return', refresh);
      socket.disconnect();
    };
  }, [token]);

  return (
    <div className="min-h-full space-y-2.5 bg-slate-50 p-2 text-slate-900 sm:p-3">
      {patient && (
        <header className="sticky top-0 z-20 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-3 xl:grid-cols-9">
            {[
              ['MRN', patient.cardNumber || patient.patientRecordId?.cardNumber || patient.patientId || '—'],
              ['Full Name', patient.name || patient.patientName || patient.patientRecordId?.fullName || '—'],
              ['Gender / Age', `${patient.sex || patient.patientRecordId?.sex || '—'} · ${patient.age ?? patient.patientRecordId?.age ?? '—'} years`],
              ['Department', patient.academicDepartment || patient.department || patient.patientRecordId?.academicDepartment || '—'],
              ['Visit Type', String(patient.visitType || '').toLowerCase().startsWith('new') ? 'New' : 'Repeat'],
              ['Student ID', patient.studentId || patient.patientRecordId?.universityIdNumber || patient.patientRecordId?.studentId || '—'],
              ['Visit Date', formatDate(patient.visitDate)],
              ['Clinic Visit', patient.visitId || '—'],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 bg-white px-3 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-0.5 truncate text-[11px] font-black text-slate-800" title={String(value)}>{value}</p>
              </div>
            ))}
            <button type="button" onClick={() => setHistoryOpen(true)} className="inline-flex min-h-[54px] items-center justify-center gap-1.5 bg-white px-3 text-[10px] font-bold text-blue-700 hover:bg-blue-50">
              <History size={14} /> View History
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2">
            {String(patient.status || '').toLowerCase() === 'completed' && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-black text-emerald-800">
                Completed
              </span>
            )}
            {patientAllergyText && (
              <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-black text-rose-700">
                <Activity size={11} className="mr-1 inline" /> Allergy: {patientAllergyText}
              </span>
            )}
            {patientChronicText && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black text-amber-800">Chronic: {patientChronicText}</span>}
            <span className="ml-auto text-[9px] font-bold text-slate-400">{liveStatus} · FMOH Individual Folder &amp; Patient Card · Ver 02/02</span>
          </div>
        </header>
      )}

      {patient && (
        <nav className="flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-sm" role="tablist" aria-label="Patient examination sections">
          {[
            ['Clinical Assessment', 'clinical', Stethoscope],
            ['Diagnosis & Treatment', 'diagnosis', ClipboardCheck],
            ['Follow-up & Medical Rest', 'followup', Activity],
          ].map(([label, value, Icon]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={activeTab === value}
              aria-controls={value === 'diagnosis' ? 'examination-panel-diagnosis-form' : `examination-panel-${value}`}
              onClick={() => setActiveTab(value)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-[11px] font-bold ${activeTab === value ? 'bg-teal-50 text-teal-800' : 'text-slate-700 hover:bg-blue-50 hover:text-blue-800'}`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </nav>
      )}

      <PatientExamination
        {...props}
        activeTab={activeTab}
        onOpenFolderCard={() => setFolderCardOpen(true)}
        onSelectTab={setActiveTab}
        showPatientSummary={false}
      />

      {folderCardOpen && patient && (
        <StudentFolderCardModal
          key={patient.patientRecordId?.id || patient.patientRecordId?._id || patient.visitId}
          patient={patient}
          history={history}
          historyLoading={!history && !props.historyError}
          historyError={props.historyError}
          currentVisitId={patient.visitId}
          apiBase="/api/examination"
          canAddNotes={Boolean(history?.canAddClinicalNotes)}
          onClose={() => setFolderCardOpen(false)}
          onNoteSaved={handlePatientCardSaved}
        />
      )}

      {historyOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50" role="dialog" aria-modal="true" aria-labelledby="past-history-title">
          <aside className="h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-teal-700">Clinical history</p>
                <h2 id="past-history-title" className="mt-1 text-lg font-black text-[#081b33]">Past Visit History</h2>
              </div>
              <button type="button" onClick={() => setHistoryOpen(false)} aria-label="Close past visit history" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            <div className="divide-y divide-slate-100 p-5">
              {pastVisits.map((visit) => (
                <article key={visit._id} className="py-4 first:pt-0">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-black text-slate-900">{visit.diagnosis || 'Diagnosis not recorded'}</p>
                      <p className="mt-1 text-xs text-slate-500">{formatDate(visit.visitDate)} · {visit.department || 'Examination Room'}</p>
                    </div>
                    <ClipboardCheck size={18} className="text-teal-600" />
                  </div>
                  {visit.examination?.chiefComplaint && <p className="mt-2 text-xs text-slate-600"><strong>Complaint:</strong> {visit.examination.chiefComplaint}</p>}
                  {visit.examination?.clinicalImpression && <p className="mt-2 text-xs text-slate-600"><strong>Clinical notes:</strong> {visit.examination.clinicalImpression}</p>}
                  {visit.examination?.doctorNotes && <p className="mt-2 text-xs text-slate-600"><strong>Visit notes:</strong> {visit.examination.doctorNotes}</p>}
                  {visit.examination?.treatmentPlan && (
                    <p className="mt-2 text-xs text-slate-600"><strong>Treatment:</strong> {visit.examination.treatmentPlan}</p>
                  )}
                </article>
              ))}
              {!pastVisits.length && (
                <div className="py-12 text-center">
                  <FolderOpen size={30} className="mx-auto text-slate-300" />
                  <p className="mt-3 text-sm font-bold text-slate-600">No previous visits recorded</p>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
