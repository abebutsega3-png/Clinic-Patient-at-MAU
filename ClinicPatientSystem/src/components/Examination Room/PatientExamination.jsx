import { useRef, useState } from 'react';
import {
  Activity,
  Ambulance,
  ArrowLeft,
  Check,
  ClipboardCheck,
  Save,
  Share2,
  Stethoscope,
} from 'lucide-react';

const hmisDiagnosisOptions = [
  'J06.9 - Acute upper respiratory infection',
  'J18.9 - Pneumatic infection, unspecified',
  'A09 - Acute gastroenteritis',
  'B54 - Unspecified malaria',
  'N39.0 - Urinary tract infection',
  'R50.9 - Fever, unspecified',
  'T14.1 - Open wound',
  'M54.5 - Low back pain',
  'B35.1 - Tinea unguium',
  'I10 - Essential hypertension',
];

function VitalBadge({ label, value, warning }) {
  return (
    <div className={`rounded-lg border p-2.5 ${warning ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
      <p className="text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-sm font-black ${warning ? 'text-rose-700' : 'text-slate-800'}`}>{value || '—'}</p>
    </div>
  );
}

export default function PatientExamination({
  patient,
  history,
  onSave,
  onDraft,
  onNavigate,
  waitingPatients = [],
  loading = false,
  saving = false,
  error = '',
  notice = '',
  activeTab = 'clinical',
  onSelectTab,
  showPatientSummary = true,
  labRequestsForVisit = [],
}) {
  const examination = patient?.examination || {};
  const vitals = examination.vitals || patient?.vitals || {};
  const referral = examination.referral || {};
  const active = Boolean(patient);
  const formRef = useRef(null);

  const [vitalsDraft, setVitalsDraft] = useState(null);
  const [selectedDisposition, setSelectedDisposition] = useState(
    examination.disposition === 'Refer'
      ? (examination.referral?.type === 'internal' ? 'Internal Referral' : 'External Hospital Referral')
      : ['Discharge', 'Complete'].includes(examination.disposition)
        ? 'Complete'
      : examination.disposition || 'Complete',
  );
  const [externalReferralOpen, setExternalReferralOpen] = useState(examination.disposition === 'Refer');
  const [referralDepartment, setReferralDepartment] = useState(referral.department || '');
  const [referralReason, setReferralReason] = useState(referral.reason || '');
  const [referralType, setReferralType] = useState(referral.type || 'external');
  const [referralEmergency, setReferralEmergency] = useState(Boolean(referral.emergency));
  const [sickLeaveEnabled, setSickLeaveEnabled] = useState(Number(examination.sickLeaveDays || 0) > 0);
  const [sickLeaveDays, setSickLeaveDays] = useState(examination.sickLeaveDays || 0);
  const [sickLeaveStartDate, setSickLeaveStartDate] = useState(examination.sickLeaveStartDate || '');
  const [sickLeaveEndDate, setSickLeaveEndDate] = useState(examination.sickLeaveEndDate || '');
  const [sickLeaveReason, setSickLeaveReason] = useState(examination.sickLeaveReason || '');

  const currentVitals = {
    bloodPressure: vitalsDraft?.bloodPressure ?? vitals.bloodPressure ?? vitals.bp,
    temperature: vitalsDraft?.temperature ?? vitals.temperature,
    pulse: vitalsDraft?.pulse ?? vitals.pulse ?? vitals.pr,
    respiratoryRate: vitalsDraft?.respiratoryRate ?? vitals.respiratoryRate ?? vitals.rr,
    weight: vitalsDraft?.weight ?? vitals.weight,
    height: vitalsDraft?.height ?? vitals.height,
    spo2: vitalsDraft?.spo2 ?? vitals.spo2,
  };

  const temperature = Number.parseFloat(currentVitals.temperature);
  const spo2 = Number.parseFloat(currentVitals.spo2);
  const pulse = Number.parseFloat(currentVitals.pulse);
  const respiratoryRate = Number.parseFloat(currentVitals.respiratoryRate);
  const bpMatch = String(currentVitals.bloodPressure || '').match(/(\d+)\s*\/\s*(\d+)/);
  const bpWarning = Boolean(
    bpMatch && (Number(bpMatch[1]) >= 140 || Number(bpMatch[2]) >= 90),
  );
  const temperatureWarning = Number.isFinite(temperature) && temperature >= 38;
  const spo2Warning = Number.isFinite(spo2) && spo2 < 94;
  const pulseWarning = Number.isFinite(pulse) && (pulse < 60 || pulse > 100);
  const respiratoryWarning = Number.isFinite(respiratoryRate) && (respiratoryRate < 12 || respiratoryRate > 20);
  const heightInMeters = Number.parseFloat(currentVitals.height) / 100;
  const weightInKg = Number.parseFloat(currentVitals.weight);
  const bmi = Number.isFinite(heightInMeters) && heightInMeters > 0 && Number.isFinite(weightInKg) && weightInKg > 0
    ? (weightInKg / (heightInMeters * heightInMeters)).toFixed(1)
    : '';

  const patientRecord = history?.patient || patient?.patientRecordId || {};
  const allergy = patient?.allergies || patient?.allergy || patientRecord.allergies || patientRecord.allergy;
  const allergyText = Array.isArray(allergy) ? allergy.join(', ') : allergy;
  const chronic = patient?.chronicConditions?.length
    ? patient.chronicConditions
    : patientRecord.chronicConditions || patientRecord.pastMedicalHistory || patientRecord.medicalHistory;
  const chronicText = Array.isArray(chronic) ? chronic.join(', ') : typeof chronic === 'string' ? chronic : '';
  const saveDraft = () => {
    if (formRef.current) void onDraft?.(formRef.current);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const requiredNames = ['chiefComplaint', 'duration', 'historyOfPresentIllness', 'physicalExamination', 'clinicalImpression', 'diagnosis', 'hmisDiagnosis', 'treatmentPlan'];
    if (['External Hospital Referral', 'Internal Referral'].includes(selectedDisposition)) {
      requiredNames.push('referralDepartment', 'referralReason', 'referredCode');
    }
    if (sickLeaveEnabled) {
      requiredNames.push('sickLeaveStartDate', 'sickLeaveEndDate', 'sickLeaveReason', 'sickLeaveDays');
    }
    const invalidField = requiredNames
      .map((name) => form.elements.namedItem(name))
      .find((field) => !String(field?.value || '').trim());
    if (invalidField) {
      const fieldName = invalidField.name;
      const fieldTab = ['diagnosis', 'hmisDiagnosis', 'workingDiagnosis', 'otherDiagnosis', 'treatmentPlan'].includes(fieldName)
        ? 'diagnosis'
        : ['referralDepartment', 'referralReason', 'referredCode', 'sickLeaveStartDate', 'sickLeaveEndDate', 'sickLeaveReason', 'sickLeaveDays'].includes(fieldName)
          ? 'followup'
          : 'clinical';
      onSelectTab?.(fieldTab);
      window.requestAnimationFrame(() => {
        invalidField.focus?.();
        invalidField.reportValidity?.();
      });
      return;
    }
    if (sickLeaveEnabled && (!Number.isInteger(Number(sickLeaveDays)) || Number(sickLeaveDays) < 1)) {
      window.requestAnimationFrame(() => form.elements.namedItem('sickLeaveDays')?.reportValidity());
      return;
    }
    const pendingLaboratoryTests = labRequestsForVisit.filter((request) =>
      !['Results Ready', 'Reviewed', 'Approved', 'Completed'].includes(String(request.status || '').trim())
    );
    if (
      selectedDisposition === 'Complete'
      && pendingLaboratoryTests.length
      && !window.confirm('There are pending laboratory requests for this visit. Complete the consultation anyway?')
    ) {
      return;
    }
    void onSave?.(event);
  };

  return (
    <div className="min-h-full space-y-3">
      {patient ? (showPatientSummary ? (
        <header className="sticky top-0 z-20 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="grid gap-px bg-slate-100 md:grid-cols-[1fr_1.25fr_1fr_1.25fr_1fr_1fr_auto]">
            {[
              ['MRN', patient.cardNumber || patient.patientId || '—'],
              ['Full Name', patient.name],
              ['Gender / Age', `${patient.sex || '—'} / ${patient.age ?? '—'} years`],
              ['Department', patient.academicDepartment || patient.department || '—'],
              ['Visit Type', patient.visitType || 'New'],
              ['Student ID', patient.studentId || '—'],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 bg-white px-3 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-1 truncate text-[11px] font-black text-slate-800" title={String(value)}>{value}</p>
              </div>
            ))}
            <button type="button" onClick={() => document.getElementById('past-visit-history-trigger')?.click()} className="hidden" aria-hidden="true">
              History
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2">
            {allergyText && <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-black text-rose-700">Allergy: {allergyText}</span>}
            {chronicText && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black text-amber-800">Chronic: {chronicText}</span>}
            <span className="ml-auto text-[9px] font-bold text-slate-400">FMOH Individual Folder ver 02/02 · Patient Card Ver 02/02</span>
          </div>
        </header>
      ) : null) : (
        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Stethoscope size={28} className="mx-auto text-slate-300" />
          <h2 className="mt-3 text-sm font-black text-slate-700">{loading ? 'Loading active consultation…' : 'No consultation is active'}</h2>
          <p className="mt-1 text-xs text-slate-500">{waitingPatients.length ? 'Select a patient from the queue and call them into consultation.' : 'No patient is waiting for examination.'}</p>
          <button type="button" onClick={() => onNavigate?.('Patient Queue')} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">
            Open Patient Queue
          </button>
        </section>
      )}

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">{notice}</p>}

      {patient && (
        <form ref={formRef} id="consultation-form" noValidate onSubmit={handleSubmit} className="space-y-3">
          <div id="examination-panel-clinical" role="tabpanel" aria-label="Clinical assessment" hidden={activeTab !== 'clinical'} className="space-y-3">
          <section id="clinical-assessment" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
              <Activity size={16} className="text-teal-700" />
              <h2 className="text-sm font-black text-[#081b33]">Clinical Assessment &amp; Vital Signs</h2>
              <span className="ml-auto text-[9px] font-bold text-slate-400">FMOH Patient Card</span>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-[1fr_1.45fr_0.7fr]">
              <label className="text-xs font-bold text-slate-700">
                Chief Complaint (CC) <span className="text-rose-600">*</span>
                <input name="chiefComplaint" required defaultValue={examination.chiefComplaint || ''} placeholder="Main complaint" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                History of Present Illness (HPI) <span className="text-rose-600">*</span>
                <textarea name="historyOfPresentIllness" required defaultValue={examination.historyOfPresentIllness || ''} rows="3" placeholder="Describe onset, course, associated symptoms..." className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Duration <span className="text-rose-600">*</span>
                <input name="duration" required defaultValue={examination.duration || ''} placeholder="e.g. 3 days" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['bloodPressure', 'BP', 'mmHg', 'e.g. 120/80'],
                ['temperature', 'Temperature', '°C', 'e.g. 37.0'],
                ['pulse', 'Pulse Rate', 'bpm', 'e.g. 78'],
                ['respiratoryRate', 'Respiratory Rate', '/min', 'e.g. 18'],
                ['weight', 'Weight', 'kg', 'e.g. 62'],
                ['height', 'Height', 'cm', 'e.g. 168'],
                ['spo2', 'SpO2', '%', 'e.g. 98'],
              ].map(([name, label, unit, placeholder]) => (
                <label key={name} className="text-[10px] font-bold text-slate-600">
                  {label} ({unit})
                  <input
                    name={name}
                    defaultValue={currentVitals[name] ?? ''}
                    placeholder={placeholder}
                    onChange={(event) => setVitalsDraft((current) => ({ ...(current || currentVitals), [name]: event.target.value }))}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
              <VitalBadge label="BP" value={currentVitals.bloodPressure} warning={bpWarning} />
              <VitalBadge label="Temperature" value={temperatureWarning ? `${currentVitals.temperature} °C — Fever` : currentVitals.temperature ? `${currentVitals.temperature} °C` : ''} warning={temperatureWarning} />
              <VitalBadge label="Pulse" value={currentVitals.pulse} warning={pulseWarning} />
              <VitalBadge label="Respiratory Rate" value={currentVitals.respiratoryRate} warning={respiratoryWarning} />
              <VitalBadge label="Weight" value={currentVitals.weight ? `${currentVitals.weight} kg` : ''} warning={false} />
              <VitalBadge label="Height" value={currentVitals.height ? `${currentVitals.height} cm` : ''} warning={false} />
              <VitalBadge label="SpO2" value={currentVitals.spo2 ? `${currentVitals.spo2}%` : ''} warning={spo2Warning} />
              <VitalBadge label="BMI" value={bmi ? `${bmi} kg/m²` : ''} warning={false} />
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-violet-50/60 px-4 py-3">
              <Stethoscope size={16} className="text-violet-700" />
              <h2 className="text-sm font-black text-[#081b33]">Physical Examination &amp; Clinical Impression</h2>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              {[
                ['generalAppearance', 'General Appearance', 'General appearance, consciousness, distress'],
                ['systemExamination', 'System Examination', 'Cardiovascular, respiratory, abdominal, neurologic...'],
                ['physicalExamination', 'Physical Examination Findings', 'Structured physical findings'],
                ['reviewOfSystem', 'Review of Systems', 'Relevant positive and negative findings'],
                ['clinicalImpression', 'Clinical Impression / Provisional Assessment', 'Clinician assessment based on history and findings'],
              ].map(([name, label, placeholder]) => (
                <label key={name} className="text-xs font-bold text-slate-700">
                  {label}
                  {(name === 'physicalExamination' || name === 'clinicalImpression') && <span className="text-rose-600"> *</span>}
                  <textarea
                    name={name}
                    required={name === 'physicalExamination' || name === 'clinicalImpression'}
                    defaultValue={name === 'physicalExamination'
                      ? examination.physicalExamination || ''
                      : name === 'clinicalImpression'
                        ? examination.clinicalImpression || examination.workingDiagnosis || ''
                        : name === 'doctorNotes'
                          ? examination.doctorNotes || ''
                          : examination[name] || ''}
                    rows="4"
                    placeholder={placeholder}
                    className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600"
                  />
                </label>
              ))}
            </div>
          </section>
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
              <h2 className="text-sm font-black text-[#081b33]">Relevant Medical History</h2>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2">
              {[
                ['pastMedicalHistory', 'Past Medical History', chronicText],
                ['medicationHistory', 'Medication History', 'Current or recent medicines'],
                ['allergyHistory', 'Allergy History', allergyText],
                ['familyHistory', 'Family History', 'Relevant family conditions'],
              ].map(([name, label, fallback]) => (
                <label key={name} className="text-xs font-bold text-slate-700">
                  {label}
                  <textarea name={name} defaultValue={examination[name] || fallback || ''} rows="2" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
                </label>
              ))}
            </div>
          </section>
          </div>

          <div id="examination-panel-diagnosis-form" role="tabpanel" aria-label="Diagnosis and treatment" hidden={activeTab !== 'diagnosis'} className="space-y-3">
          <section id="diagnosis-section" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-blue-50/70 px-4 py-3">
              <ClipboardCheck size={16} className="text-blue-700" />
              <h2 className="text-sm font-black text-[#081b33]">Diagnosis &amp; Patient Card Management</h2>
            </div>
            <div className="grid gap-3 p-4 md:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                Working / Provisional Diagnosis
                <input name="workingDiagnosis" defaultValue={examination.workingDiagnosis || ''} placeholder="Provisional assessment" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Final / Main Diagnosis <span className="text-rose-600">*</span>
                <input id="primary-diagnosis" name="diagnosis" required defaultValue={patient.diagnosis || examination.diagnosis || ''} placeholder="Enter final main diagnosis" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Secondary Diagnosis
                <input name="otherDiagnosis" defaultValue={examination.otherDiagnosis || ''} placeholder="Optional secondary diagnosis" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                HMIS Diagnosis / Morbidity Code <span className="text-rose-600">*</span>
                <input name="hmisDiagnosis" required list="fmoh-hmis-codes" defaultValue={examination.hmisDiagnosis || ''} placeholder="Search diagnosis or code" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600" />
                <datalist id="fmoh-hmis-codes">
                  {hmisDiagnosisOptions.map((option) => <option key={option} value={option} />)}
                </datalist>
              </label>
              <label className="text-xs font-bold text-slate-700 md:col-span-2">
                Treatment Plan &amp; Clinical Management Notes <span className="text-rose-600">*</span>
                <textarea name="treatmentPlan" required defaultValue={examination.treatmentPlan || ''} rows="4" placeholder="Document management, follow-up instructions, medical rest, or excuse note" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
              </label>
            </div>
          </section>
          </div>

          <div id="examination-panel-followup" role="tabpanel" aria-label="Follow-up and disposition" hidden={activeTab !== 'followup'} className="space-y-3">
          <section id="disposition-section" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-teal-50/60 px-4 py-3">
              <Share2 size={16} className="text-teal-700" />
              <h2 className="text-sm font-black text-[#081b33]">Disposition &amp; Folder Return</h2>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-[1fr_1.4fr]">
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['Complete', 'Complete & Mark Ready', Check],
                  ['Escalate to Emergency', 'Escalate to Emergency Room', Ambulance],
                  ['Internal Referral', 'Internal Referral', Share2],
                  ['External Hospital Referral', 'External Hospital Referral', Share2],
                ].map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setSelectedDisposition(value);
                      setExternalReferralOpen(['Internal Referral', 'External Hospital Referral'].includes(value));
                      if (value === 'Internal Referral') setReferralType('internal');
                      if (value === 'External Hospital Referral') setReferralType('external');
                    }}
                    className={`flex min-h-16 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-[10px] font-black ${selectedDisposition === value ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  <input type="checkbox" checked={sickLeaveEnabled} onChange={(event) => setSickLeaveEnabled(event.target.checked)} className="accent-amber-700" />
                  Issue medical rest / sick leave excuse
                </label>
                {sickLeaveEnabled && (
                  <div className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-2">
                    <label className="text-[10px] font-bold text-slate-700">Start date <input type="date" name="sickLeaveStartDate" required value={sickLeaveStartDate} onChange={(event) => setSickLeaveStartDate(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">Days <input type="number" name="sickLeaveDays" required min="1" max="365" value={sickLeaveDays} onChange={(event) => setSickLeaveDays(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">End date <input type="date" name="sickLeaveEndDate" required value={sickLeaveEndDate} onChange={(event) => setSickLeaveEndDate(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">Excuse reason <input type="text" name="sickLeaveReason" required maxLength="300" value={sickLeaveReason} onChange={(event) => setSickLeaveReason(event.target.value)} placeholder="Medical rest reason" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                  </div>
                )}

                {externalReferralOpen && (
                  <div className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                    <label className="text-[10px] font-bold text-slate-700">Referral destination type
                      <select value={referralType} onChange={(event) => setReferralType(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5">
                        <option value="internal">Internal department</option>
                        <option value="external">External facility</option>
                      </select>
                    </label>
                    <label className="text-[10px] font-bold text-slate-700">Referral facility / department
                      <input name="referralDepartment" required value={referralDepartment} onChange={(event) => setReferralDepartment(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" />
                    </label>
                    <label className="text-[10px] font-bold text-slate-700">Referral reason
                      <textarea name="referralReason" required rows="2" value={referralReason} onChange={(event) => setReferralReason(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" />
                    </label>
                    <label className="text-[10px] font-bold text-slate-700">OPD referral code
                      <select name="referredCode" required defaultValue={examination.opd?.referredCode || ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5">
                        <option value="">Select code</option>
                        {Array.from({ length: 9 }, (_, index) => String(index + 1)).map((code) => <option key={code} value={code}>{code}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-[10px] font-bold text-rose-700">
                      <input type="checkbox" checked={referralEmergency} onChange={(event) => setReferralEmergency(event.target.checked)} className="accent-rose-700" />
                      Emergency external referral
                    </label>
                  </div>
                )}
              </div>
            </div>
            <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">Follow-up date
                <input type="date" name="followUpDate" defaultValue={examination.followUpDate || ''} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-bold text-slate-700">Follow-up instructions
                <textarea name="followUpInstructions" defaultValue={examination.followUpInstructions || ''} rows="2" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Final clinical notes
                <textarea name="doctorNotes" defaultValue={examination.doctorNotes || ''} rows="3" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
              </label>
            </div>
          </section>
          </div>

          <input type="hidden" name="disposition" value={['External Hospital Referral', 'Internal Referral'].includes(selectedDisposition) ? 'Refer' : selectedDisposition === 'Complete' ? 'Discharge' : selectedDisposition} />
          <input type="hidden" name="patientCondition" value={sickLeaveEnabled ? 'Sick Leave' : 'Outpatient'} />
          <input type="hidden" name="isReferred" value={['External Hospital Referral', 'Internal Referral'].includes(selectedDisposition) ? 'on' : ''} />
          <input type="hidden" name="referralType" value={referralType} />
          <input type="hidden" name="emergencyReferral" value={referralEmergency ? 'on' : ''} />
          <input type="hidden" name="labRequests" value={JSON.stringify(labRequestsForVisit)} />
          <input type="hidden" name="prescriptions" value={JSON.stringify(examination.prescriptions || [])} />

          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <div className="flex items-center gap-2">
              <button type="button" onClick={saveDraft} disabled={saving} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <Save size={14} /> {saving ? 'Saving draft…' : 'Save Draft'}
              </button>
              <button type="button" onClick={() => formRef.current && void onDraft?.(formRef.current)} disabled={saving} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-4 py-2.5 text-xs font-black text-teal-800 hover:bg-teal-50 disabled:opacity-50">
                <Save size={14} /> {saving ? 'Updating…' : 'Update Examination'}
              </button>
              <button type="button" onClick={() => onNavigate?.('Patient Queue')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-black text-slate-700 hover:bg-slate-50">
                <ArrowLeft size={14} /> Back to Queue
              </button>
            </div>
            <button type="submit" disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
              <Check size={15} /> {saving ? 'Completing consultation…' : 'Complete Consultation'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
