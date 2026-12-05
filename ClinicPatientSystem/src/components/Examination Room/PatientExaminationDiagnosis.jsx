import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { Activity, ClipboardCheck, FolderOpen, History, Pill, Stethoscope, Syringe, X } from 'lucide-react';
import PatientExamination from './PatientExamination.jsx';
import LabRequestForm from './LabRequestForm.jsx';
import PrescriptionPaper from './PrescriptionPaper.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

export default function PatientExaminationDiagnosis(props) {
  const { token } = useAuth();
  const onRefresh = props.onRefresh;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [liveStatus, setLiveStatus] = useState('Connecting');
  const [activeTab, setActiveTab] = useState('clinical');
  const [specimenType, setSpecimenType] = useState('');
  const [labValidationError, setLabValidationError] = useState('');
  const patient = props.patient;
  const history = props.history;
  const pastVisits = (history?.visits || [])
    .filter((visit) => String(visit._id) !== String(patient?.visitId))
    .sort((first, second) => new Date(second.visitDate || 0) - new Date(first.visitDate || 0));

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => {
      setLiveStatus('Live');
      onRefresh?.();
    };
    socket.on('connect', () => setLiveStatus('Live'));
    socket.on('disconnect', () => setLiveStatus('Reconnecting'));
    socket.on('consultation:completed', refresh);
    socket.on('queue:updated', refresh);
    return () => {
      socket.off('consultation:completed', refresh);
      socket.off('queue:updated', refresh);
      socket.disconnect();
    };
  }, [token, onRefresh]);

  const onSave = async (event) => {
    const saved = await props.onSave?.(event);
    if (saved === true) {
      window.dispatchEvent(new CustomEvent('consultation:completed', {
        detail: { visitId: patient?.visitId, folderReady: true, patientCardReady: true },
      }));
    }
  };
  const submitLabRequest = (request) => {
    if (!specimenType.trim()) {
      setLabValidationError('Select a specimen type before requesting laboratory tests.');
      return false;
    }
    setLabValidationError('');
    return props.onLabSubmit?.({
      ...request,
      tests: request.tests.map((test) => ({ ...test, specimenType: specimenType.trim() })),
    });
  };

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
              ['Visit Type', patient.visitType || 'New'],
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
            {(props.patient?.allergies || props.patient?.allergy || props.patient?.patientRecordId?.allergies) && (
              <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-black text-rose-700">
                <Activity size={11} className="mr-1 inline" /> Allergy: {Array.isArray(props.patient.allergies || props.patient.patientRecordId?.allergies) ? (props.patient.allergies || props.patient.patientRecordId.allergies).join(', ') : props.patient.allergies || props.patient.allergy || props.patient.patientRecordId?.allergies}
              </span>
            )}
            {(() => {
              const record = history?.patient || patient?.patientRecordId || {};
              const chronic = record.chronicConditions || record.pastMedicalHistory || record.medicalHistory;
              return chronic ? <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black text-amber-800">Chronic: {Array.isArray(chronic) ? chronic.join(', ') : chronic}</span> : null;
            })()}
            <span className="ml-auto text-[9px] font-bold text-slate-400">{liveStatus} · FMOH Individual Folder · ver 02/02</span>
          </div>
        </header>
      )}

      {patient && (
        <nav className="flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-sm" role="tablist" aria-label="Patient examination sections">
          {[
            ['Clinical Assessment', 'clinical', Stethoscope],
            ['Diagnosis & Treatment', 'diagnosis', ClipboardCheck],
            ['Follow-up & Disposition', 'followup', Syringe],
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
        onSave={onSave}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        showPatientSummary={false}
      />

      {patient && activeTab === 'lab' && (
        <section id="examination-panel-lab" role="tabpanel" aria-label="Lab and investigation" className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="block max-w-sm text-xs font-bold text-slate-700">
              Specimen type
              <input required value={specimenType} onChange={(event) => setSpecimenType(event.target.value)} maxLength="100" placeholder="e.g. Blood, urine, stool" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
            </label>
          </div>
          {labValidationError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{labValidationError}</p>}
          <LabRequestForm
            patient={patient}
            requestBy={props.doctor?.name || ''}
            requests={props.labRequestsForVisit || []}
            submitting={props.saving}
            error={props.error}
            notice={props.notice}
            onSubmit={submitLabRequest}
          />
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
              <h2 className="text-sm font-black text-[#081b33]">Existing Laboratory Requests &amp; Results</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-2">Test</th><th className="px-4 py-2">Specimen</th><th className="px-4 py-2">Clinical reason</th><th className="px-4 py-2">Status</th><th className="px-4 py-2">Result</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(props.labRequestsForVisit || []).map((request, index) => (
                    <tr key={request.id || request.testCode || index}>
                      <td className="px-4 py-3 font-semibold text-slate-800">{request.testName || request.testCode || 'Laboratory test'}</td>
                      <td className="px-4 py-3 text-slate-600">{request.specimenType || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{request.clinicalNote || '—'}</td>
                      <td className="px-4 py-3"><span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-700">{request.labStatus || request.status || 'Pending'}</span></td>
                      <td className="px-4 py-3 text-slate-600">{request.result || request.results?.map?.((item) => item.result).filter(Boolean).join(', ') || '—'}</td>
                    </tr>
                  ))}
                  {!(props.labRequestsForVisit || []).length && <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-500">No laboratory requests are recorded for this visit.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </section>
      )}

      {patient && activeTab === 'diagnosis' && (
        <section id="examination-panel-diagnosis" role="tabpanel" aria-label="Diagnosis and treatment" className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <Pill size={16} className="text-teal-700" />
            <h2 className="text-sm font-black text-[#081b33]">Prescription</h2>
          </div>
          {props.prescriptionVisit && (
            <PrescriptionPaper
              key={`${patient.visitId}-${props.prescriptionVisit.examination?.prescriptions?.length || 0}`}
              visit={props.prescriptionVisit}
              doctor={props.doctor}
              onCheckMedicineStock={props.onCheckMedicineStock}
              onSubmit={props.onSubmitPrescription}
              saving={props.saving}
            />
          )}
        </section>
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
