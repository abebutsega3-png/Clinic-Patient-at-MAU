import { useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  ClipboardCheck,
  FlaskConical,
  Pill,
  Save,
  Share2,
  Stethoscope,
  Syringe,
} from 'lucide-react';

const hmisDiagnosisOptions = [
  'J06.9 - Acute upper respiratory infection',
  'J18.9 - Pneumonia, unspecified',
  'A09 - Acute gastroenteritis',
  'B54 - Unspecified malaria',
  'N39.0 - Urinary tract infection',
  'R50.9 - Fever, unspecified',
  'T14.1 - Open wound',
  'M54.5 - Low back pain',
  'B35.1 - Tinea unguium',
  'I10 - Essential hypertension',
];
const hivTargetPopulationCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const createEmptyInjectionOrder = () => ({
  type: 'Injection',
  description: '',
  dose: '',
  site: '',
  instructions: '',
});

const parseDuration = (value) => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(hours?|days?|weeks?|months?)\s*$/i.exec(String(value || ''));
  if (!match) return { value: '', unit: 'Days' };
  const unit = `${match[2][0].toUpperCase()}${match[2].slice(1).toLowerCase()}`.replace(/s$/, 's');
  return { value: match[1], unit: unit.endsWith('s') ? unit : `${unit}s` };
};

function VitalBadge({ label, value, warning }) {
  return (
    <div className={`rounded-lg border p-2.5 ${warning ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
      <p className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wide text-slate-500">
        {label}
        {warning && <span className="rounded-full bg-rose-200 px-1.5 py-0.5 text-[8px] text-rose-800">Abnormal</span>}
      </p>
      <p className={`mt-1 text-sm font-black ${warning ? 'text-rose-700' : 'text-slate-800'}`}>{value || '—'}</p>
    </div>
  );
}

export default function PatientExamination({
  patient,
  history,
  onSave,
  onDraft,
  onRoute,
  onOpenFolderCard,
  onClearHivTargetError,
  onNavigate,
  onCloseConsultation,
  waitingPatients = [],
  loading = false,
  saving = false,
  error = '',
  notice = '',
  activeTab = 'clinical',
  onSelectTab,
  showPatientSummary = true,
}) {
  const examination = patient?.examination || {};
  const vitals = examination.vitals || patient?.vitals || {};
  const active = Boolean(patient);
  const completed = patient?.status === 'completed';
  const formRef = useRef(null);

  const [vitalsDraft, setVitalsDraft] = useState(null);
  const durationDefault = parseDuration(examination.duration);
  const [patientType, setPatientType] = useState(examination.prescriptionPatientType || 'outpatient');
  const [sickLeaveEnabled, setSickLeaveEnabled] = useState(Number(examination.sickLeaveDays || 0) > 0);
  const [sickLeaveDays, setSickLeaveDays] = useState(examination.sickLeaveDays || 0);
  const [sickLeaveStartDate, setSickLeaveStartDate] = useState(examination.sickLeaveStartDate || '');
  const [sickLeaveEndDate, setSickLeaveEndDate] = useState(examination.sickLeaveEndDate || '');
  const [sickLeaveReason, setSickLeaveReason] = useState(examination.sickLeaveReason || '');
  const [injectionOrders, setInjectionOrders] = useState(() => {
    const hasStructuredOrders = Array.isArray(examination.injectionDressingOrderEntries);
    const savedOrders = Array.isArray(examination.injectionDressingOrderEntries)
      ? examination.injectionDressingOrderEntries
        .filter((order) => !order?.queueId && order?.status !== 'Completed')
        .map((order) => ({
          type: order.type || 'Injection',
          description: order.description || '',
          dose: order.dose || '',
          site: order.site || '',
          instructions: order.instructions || '',
        }))
      : [];
    if (hasStructuredOrders) return savedOrders.length ? savedOrders : [createEmptyInjectionOrder()];
    const legacyOrders = Array.isArray(examination.injectionDressingOrders)
      ? examination.injectionDressingOrders.filter((order) => typeof order === 'string' && order.trim())
      : [];
    return legacyOrders.length
      ? legacyOrders.map((description) => ({ ...createEmptyInjectionOrder(), description }))
      : [createEmptyInjectionOrder()];
  });
  const [injectionOrderError, setInjectionOrderError] = useState('');

  const bloodPressureMatch = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(
    String(vitals.bloodPressure || vitals.bp || ''),
  );
  const currentVitals = {
    systolic: vitalsDraft?.systolic ?? bloodPressureMatch?.[1] ?? '',
    diastolic: vitalsDraft?.diastolic ?? bloodPressureMatch?.[2] ?? '',
    temperature: vitalsDraft?.temperature ?? vitals.temperature,
    pulse: vitalsDraft?.pulse ?? vitals.pulse ?? vitals.pr,
    respiratoryRate: vitalsDraft?.respiratoryRate ?? vitals.respiratoryRate ?? vitals.rr,
    weight: vitalsDraft?.weight ?? vitals.weight,
    height: vitalsDraft?.height ?? vitals.height,
    spo2: vitalsDraft?.spo2 ?? vitals.spo2,
  };
  currentVitals.bloodPressure = [currentVitals.systolic, currentVitals.diastolic]
    .filter(Boolean)
    .join('/') || vitals.bloodPressure || vitals.bp || '';

  const temperature = Number.parseFloat(currentVitals.temperature);
  const spo2 = Number.parseFloat(currentVitals.spo2);
  const pulse = Number.parseFloat(currentVitals.pulse);
  const respiratoryRate = Number.parseFloat(currentVitals.respiratoryRate);
  const systolic = Number(currentVitals.systolic);
  const diastolic = Number(currentVitals.diastolic);
  const bpWarning = Boolean(
    (Number.isFinite(systolic) && systolic > 0 && (systolic < 90 || systolic >= 140))
    || (Number.isFinite(diastolic) && diastolic > 0 && (diastolic < 60 || diastolic >= 90)),
  );
  const temperatureWarning = Number.isFinite(temperature) && (temperature < 36 || temperature >= 38);
  const spo2Warning = Number.isFinite(spo2) && (spo2 < 94 || spo2 > 100);
  const pulseWarning = Number.isFinite(pulse) && (pulse < 60 || pulse > 100);
  const respiratoryWarning = Number.isFinite(respiratoryRate) && (respiratoryRate < 12 || respiratoryRate > 20);
  const heightInMeters = Number.parseFloat(currentVitals.height) / 100;
  const weightInKg = Number.parseFloat(currentVitals.weight);
  const bmi = Number.isFinite(heightInMeters) && heightInMeters > 0 && Number.isFinite(weightInKg) && weightInKg > 0
    ? (weightInKg / (heightInMeters * heightInMeters)).toFixed(1)
    : '';
  const bmiValue = Number(bmi);
  const weightWarning = Number.isFinite(bmiValue)
    && Number(patient?.age) >= 18
    && (bmiValue < 18.5 || bmiValue >= 25);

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

  const validateRequiredFields = (form) => {
    form.elements.namedItem('hivTargetCode')?.setCustomValidity('');
    const requiredNames = [
      'chiefComplaint',
      'durationValue',
      'durationUnit',
      'hpiOnset',
      'hpiProgression',
      'hpiLocation',
      'hpiSeverity',
      'generalAppearance',
      'physicalExamination',
      'clinicalImpression',
      'diagnosis',
      'hmisDiagnosis',
      'hmisCategory',
      'hivTargetCode',
      'treatmentPlan',
    ];
    if (sickLeaveEnabled) {
      requiredNames.push('sickLeaveStartDate', 'sickLeaveEndDate', 'sickLeaveReason', 'sickLeaveDays');
    }
    const invalidField = requiredNames
      .map((name) => form.elements.namedItem(name))
      .find((field) => !String(field?.value || '').trim());
    if (invalidField) {
      const fieldName = invalidField.name;
      const fieldTab = ['diagnosis', 'hmisDiagnosis', 'hmisCategory', 'hivTargetCode', 'workingDiagnosis', 'otherDiagnosis', 'treatmentPlan'].includes(fieldName)
        ? 'diagnosis'
        : ['referralDepartment', 'referralReason', 'referredCode', 'sickLeaveStartDate', 'sickLeaveEndDate', 'sickLeaveReason', 'sickLeaveDays'].includes(fieldName)
          ? 'followup'
          : 'clinical';
      if (fieldName === 'hivTargetCode') {
        invalidField.setCustomValidity('Select a valid HIV target population category.');
      }
      onSelectTab?.(fieldTab);
      window.requestAnimationFrame(() => {
        invalidField.focus?.();
        invalidField.reportValidity?.();
      });
      return false;
    }
    if (sickLeaveEnabled && (!Number.isInteger(Number(sickLeaveDays)) || Number(sickLeaveDays) < 1)) {
      window.requestAnimationFrame(() => form.elements.namedItem('sickLeaveDays')?.reportValidity());
      return false;
    }
    return true;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!validateRequiredFields(event.currentTarget)) return;
    void onSave?.(event);
  };

  const handleRoute = (routeAction) => {
    const form = formRef.current;
    if (!form || (routeAction === 'prescription' && !validateRequiredFields(form))) return;
    if (
      routeAction === 'injection-dressing'
      && !new FormData(form).getAll('injectionDressingOrderDescription').some((value) => String(value).trim())
    ) {
      setInjectionOrderError('Add at least one injection or dressing order before sending.');
      onSelectTab?.('diagnosis');
      return;
    }
    void onRoute?.(routeAction, form);
  };

  const updateInjectionOrder = (index, field, value) => {
    setInjectionOrderError('');
    setInjectionOrders((current) => current.map((order, orderIndex) => (
      orderIndex === index ? { ...order, [field]: value } : order
    )));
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
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                Chief Complaint (CC) <span className="text-rose-600">*</span>
                <input name="chiefComplaint" required defaultValue={examination.chiefComplaint || ''} placeholder="Presenting symptom or complaint" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <div className="text-xs font-bold text-slate-700">
                Duration <span className="text-rose-600">*</span>
                <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(120px,0.7fr)] gap-2">
                  <input type="number" name="durationValue" required min="0.1" step="any" defaultValue={durationDefault.value} placeholder="Value" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
                  <select name="durationUnit" required defaultValue={durationDefault.unit} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600">
                    <option value="Hours">Hours</option>
                    <option value="Days">Days</option>
                    <option value="Weeks">Weeks</option>
                    <option value="Months">Months</option>
                  </select>
                </div>
              </div>
            </div>
            <section className="border-t border-slate-100 p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-wide text-[#081b33]">History of Present Illness (HPI)</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-[11px] font-bold text-slate-700">Onset <span className="text-rose-600">*</span>
                  <select name="hpiOnset" required defaultValue={examination.historyOfPresentIllnessDetails?.onset || ''} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal">
                    <option value="">Select onset</option>
                    <option value="Sudden">Sudden</option>
                    <option value="Gradual">Gradual</option>
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-700">Progression <span className="text-rose-600">*</span>
                  <select name="hpiProgression" required defaultValue={examination.historyOfPresentIllnessDetails?.progression || ''} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal">
                    <option value="">Select progression</option>
                    <option value="Worsening">Worsening</option>
                    <option value="Improving">Improving</option>
                    <option value="Unchanged">Unchanged</option>
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-700">Location <span className="text-rose-600">*</span>
                  <input name="hpiLocation" required defaultValue={examination.historyOfPresentIllnessDetails?.location || ''} placeholder="Body area or site" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-[11px] font-bold text-slate-700">Severity <span className="text-rose-600">*</span>
                  <select name="hpiSeverity" required defaultValue={examination.historyOfPresentIllnessDetails?.severity || ''} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal">
                    <option value="">Select severity</option>
                    <option value="Mild">Mild</option>
                    <option value="Moderate">Moderate</option>
                    <option value="Severe">Severe</option>
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-700 sm:col-span-2">Associated Symptoms
                  <textarea name="hpiAssociatedSymptoms" defaultValue={examination.historyOfPresentIllnessDetails?.associatedSymptoms || ''} rows="2" placeholder="Associated symptoms and relevant negatives" className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 sm:col-span-2">Prior Actions
                  <textarea name="hpiPriorActions" defaultValue={examination.historyOfPresentIllnessDetails?.priorActions || (examination.historyOfPresentIllnessDetails ? '' : examination.historyOfPresentIllness) || ''} rows="2" placeholder="Self-care, medicines, or prior treatment" className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
                </label>
              </div>
            </section>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-4">
              {[
                ['systolic', 'Systolic BP', 'mmHg', '120'],
                ['diastolic', 'Diastolic BP', 'mmHg', '80'],
                ['pulse', 'PR', 'bpm', '78'],
                ['temperature', 'Temp', '°C', '37.0'],
                ['respiratoryRate', 'RR', 'breaths/min', '18'],
                ['weight', 'Weight', 'kg', '62'],
                ['height', 'Height', 'cm', '168'],
                ['spo2', 'SpO2', '%', '98'],
              ].map(([name, label, unit, placeholder]) => (
                <label key={name} className="text-[10px] font-bold text-slate-600">
                  {label} ({unit})
                  <input
                    type="number"
                    name={name}
                    min="0"
                    step="any"
                    defaultValue={currentVitals[name] ?? ''}
                    placeholder={placeholder}
                    onChange={(event) => setVitalsDraft((current) => ({ ...(current || currentVitals), [name]: event.target.value }))}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-4">
              <VitalBadge label="BP" value={currentVitals.bloodPressure} warning={bpWarning} />
              <VitalBadge label="Temperature" value={currentVitals.temperature ? `${currentVitals.temperature} °C` : ''} warning={temperatureWarning} />
              <VitalBadge label="Pulse" value={currentVitals.pulse} warning={pulseWarning} />
              <VitalBadge label="Respiratory Rate" value={currentVitals.respiratoryRate} warning={respiratoryWarning} />
              <VitalBadge label="Weight" value={currentVitals.weight ? `${currentVitals.weight} kg` : ''} warning={weightWarning} />
              <VitalBadge label="Height" value={currentVitals.height ? `${currentVitals.height} cm` : ''} warning={false} />
              <VitalBadge label="SpO2" value={currentVitals.spo2 ? `${currentVitals.spo2}%` : ''} warning={spo2Warning} />
              <VitalBadge label="BMI" value={bmi ? `${bmi} kg/m²` : ''} warning={weightWarning} />
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-violet-50/60 px-4 py-3">
              <Stethoscope size={16} className="text-violet-700" />
              <h2 className="text-sm font-black text-[#081b33]">Physical Examination &amp; Clinical Impression</h2>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                General Appearance <span className="text-rose-600">*</span>
                <select name="generalAppearance" required defaultValue={examination.generalAppearance || examination.physicalExaminationDetails?.generalAppearance || ''} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600">
                  <option value="">Select appearance</option>
                  <option value="Alert">Alert</option>
                  <option value="Ill-looking">Ill-looking</option>
                  <option value="In distress">In distress</option>
                  <option value="Drowsy">Drowsy</option>
                  <option value="Unconscious">Unconscious</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              {[
                ['examHeent', 'HEENT', examination.physicalExaminationDetails?.heent],
                ['examChestLungs', 'Chest / Lungs', examination.physicalExaminationDetails?.chestLungs],
                ['examCvs', 'Cardiovascular (CVS)', examination.physicalExaminationDetails?.cvs],
                ['examAbdomen', 'Abdomen', examination.physicalExaminationDetails?.abdomen],
                ['examSkinExtremitiesCns', 'Skin / Extremities / CNS', examination.physicalExaminationDetails?.skinExtremitiesCns],
              ].map(([name, label, value]) => (
                <label key={name} className="text-xs font-bold text-slate-700">
                  {label}
                  <textarea name={name} defaultValue={value || ''} rows="3" placeholder={`Examination notes for ${label}`} className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
                </label>
              ))}
              <label className="text-xs font-bold text-slate-700">
                Other Physical Examination Findings <span className="text-rose-600">*</span>
                <textarea name="physicalExamination" required defaultValue={examination.physicalExaminationDetails?.additionalFindings || examination.physicalExamination || ''} rows="3" placeholder="Additional findings or relevant normal findings" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Review of Systems
                <textarea name="reviewOfSystem" defaultValue={examination.reviewOfSystem || ''} rows="3" placeholder="Relevant positive and negative findings" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700 lg:col-span-2">
                Clinical Impression / Provisional Assessment <span className="text-rose-600">*</span>
                <textarea name="clinicalImpression" required defaultValue={examination.clinicalImpression || examination.workingDiagnosis || ''} rows="3" placeholder="Clinical judgment based on the history and examination" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
              </label>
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
                Main Diagnosis (Main Dx) <span className="text-rose-600">*</span>
                <input id="primary-diagnosis" name="diagnosis" required defaultValue={patient.diagnosis || examination.diagnosis || ''} placeholder="Enter final main diagnosis" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Secondary Diagnosis
                <input name="otherDiagnosis" defaultValue={examination.otherDiagnosis || ''} placeholder="Optional secondary diagnosis" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                FMOH HMIS Morbidity Code <span className="text-rose-600">*</span>
                <input name="hmisDiagnosis" required list="fmoh-hmis-codes" defaultValue={examination.hmisDiagnosis || ''} placeholder="Search diagnosis or code" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600" />
                <datalist id="fmoh-hmis-codes">
                  {hmisDiagnosisOptions.map((option) => <option key={option} value={option} />)}
                </datalist>
              </label>
              <label className="text-xs font-bold text-slate-700">
                HMIS Category <span className="text-rose-600">*</span>
                <select name="hmisCategory" required defaultValue={examination.hmisCategory || ''} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600">
                  <option value="">Select category</option>
                  <option value="Communicable Disease">Communicable Disease</option>
                  <option value="Non-communicable Disease">Non-communicable Disease</option>
                  <option value="Injury / External Cause">Injury / External Cause</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700">
                HIV Target Population Category
                <span className="ml-1 text-[10px] font-semibold text-slate-500">Required for Prescription Order / Complete</span>
                <select
                  name="hivTargetCode"
                  required
                  defaultValue={examination.opd?.hivTargetCode || ''}
                  onChange={(event) => {
                    event.currentTarget.setCustomValidity('');
                    onClearHivTargetError?.();
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600"
                >
                  <option value="" disabled>Select HIV Target Population Category</option>
                  {hivTargetPopulationCodes.map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700 md:col-span-2">
                Treatment Plan &amp; Clinical Management Notes <span className="text-rose-600">*</span>
                <textarea name="treatmentPlan" required defaultValue={examination.treatmentPlan || ''} rows="4" placeholder="Document management, follow-up instructions, medical rest, or excuse note" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" />
              </label>
            </div>
          </section>
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-teal-50/70 px-4 py-3">
              <div className="flex items-center gap-2">
                <Syringe size={16} className="text-teal-700" />
                <div>
                  <h2 className="text-sm font-black text-[#081b33]">Injection &amp; Dressing Orders</h2>
                  <p className="mt-0.5 text-[10px] text-slate-600">Orders are sent to the Injection &amp; Dressing Room queue.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInjectionOrders((current) => [...current, createEmptyInjectionOrder()])}
                className="rounded-lg border border-teal-300 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100"
              >
                Add order
              </button>
            </div>
            <div className="space-y-3 p-4">
              {injectionOrders.map((order, index) => (
                <div key={index} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="text-xs font-bold text-slate-700">Service type
                    <select
                      name="injectionDressingOrderType"
                      value={order.type}
                      onChange={(event) => updateInjectionOrder(index, 'type', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    >
                      <option>Injection</option>
                      <option>Dressing</option>
                      <option>Other</option>
                    </select>
                  </label>
                  <label className="text-xs font-bold text-slate-700 sm:col-span-2">Ordered service / procedure
                    <input
                      name="injectionDressingOrderDescription"
                      value={order.description}
                      onChange={(event) => updateInjectionOrder(index, 'description', event.target.value)}
                      maxLength={300}
                      placeholder="Describe the clinician-ordered service"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700">Dose / amount
                    <input
                      name="injectionDressingOrderDose"
                      value={order.dose}
                      onChange={(event) => updateInjectionOrder(index, 'dose', event.target.value)}
                      maxLength={120}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700">Site
                    <input
                      name="injectionDressingOrderSite"
                      value={order.site}
                      onChange={(event) => updateInjectionOrder(index, 'site', event.target.value)}
                      maxLength={120}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700 sm:col-span-2 lg:col-span-3">Instructions
                    <textarea
                      name="injectionDressingOrderInstructions"
                      value={order.instructions}
                      onChange={(event) => updateInjectionOrder(index, 'instructions', event.target.value)}
                      maxLength={500}
                      rows="2"
                      className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  {injectionOrders.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setInjectionOrders((current) => current.filter((_, orderIndex) => orderIndex !== index))}
                      className="self-end rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      Remove order
                    </button>
                  )}
                </div>
              ))}
              {injectionOrderError && <p role="alert" className="text-sm font-semibold text-rose-700">{injectionOrderError}</p>}
            </div>
          </section>
          </div>

          <div id="examination-panel-followup" role="tabpanel" aria-label="Follow-up and medical rest" hidden={activeTab !== 'followup'} className="space-y-3">
          <section id="disposition-section" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-teal-50/60 px-4 py-3">
              <Activity size={16} className="text-teal-700" />
              <h2 className="text-sm font-black text-[#081b33]">Follow-up &amp; Medical Rest</h2>
            </div>
            <div className="p-4">
              <div className="space-y-3">
                <label className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  <input type="checkbox" checked={sickLeaveEnabled} onChange={(event) => setSickLeaveEnabled(event.target.checked)} className="accent-amber-700" />
                  Add optional medical rest note
                </label>
                {sickLeaveEnabled && (
                  <div className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-2">
                    <label className="text-[10px] font-bold text-slate-700">Start date <input type="date" name="sickLeaveStartDate" required value={sickLeaveStartDate} onChange={(event) => setSickLeaveStartDate(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">Days <input type="number" name="sickLeaveDays" required min="1" max="365" value={sickLeaveDays} onChange={(event) => setSickLeaveDays(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">End date <input type="date" name="sickLeaveEndDate" required value={sickLeaveEndDate} onChange={(event) => setSickLeaveEndDate(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
                    <label className="text-[10px] font-bold text-slate-700">Reason <input type="text" name="sickLeaveReason" required maxLength="300" value={sickLeaveReason} onChange={(event) => setSickLeaveReason(event.target.value)} placeholder="Medical rest reason" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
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

          <input type="hidden" name="disposition" value="Discharge" />
          <input type="hidden" name="patientCondition" value={sickLeaveEnabled ? 'Sick Leave' : patientType === 'inpatient' ? 'Inpatient' : 'Outpatient'} />
          <input type="hidden" name="prescriptionPatientType" value={patientType} />

          <div className="sticky bottom-0 z-10 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={saveDraft} disabled={saving} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <Save size={14} /> {saving ? 'Saving draft…' : 'Save Draft'}
              </button>
              <button type="button" onClick={() => formRef.current && void onDraft?.(formRef.current)} disabled={saving} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-4 py-2.5 text-xs font-black text-teal-800 hover:bg-teal-50 disabled:opacity-50">
                <Save size={14} /> {saving ? 'Updating…' : 'Update Examination'}
              </button>
              <button type="button" onClick={onOpenFolderCard} disabled={!active} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-4 py-2.5 text-xs font-black text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50">
                <Save size={14} /> Save Folder &amp; Patient Card
              </button>
              <button type="button" onClick={() => (onCloseConsultation ? onCloseConsultation() : onNavigate?.('Patient Queue'))} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-black text-slate-700 hover:bg-slate-50">
                <ArrowLeft size={14} /> Back to Queue
              </button>
              <button type="button" onClick={() => handleRoute('lab')} disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2.5 text-xs font-black text-teal-800 hover:bg-teal-50 disabled:opacity-50">
                <FlaskConical size={14} /> Send to Lab Request
              </button>
              <button type="button" onClick={() => handleRoute('prescription')} disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg border border-blue-300 px-3 py-2.5 text-xs font-black text-blue-800 hover:bg-blue-50 disabled:opacity-50">
                <Pill size={14} /> Send to Prescription Order
              </button>
              <button type="button" onClick={() => handleRoute('referral')} disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg border border-violet-300 px-3 py-2.5 text-xs font-black text-violet-800 hover:bg-violet-50 disabled:opacity-50">
                <Share2 size={14} /> Send to Referral
              </button>
              <button type="button" onClick={() => handleRoute('folder-card-return')} disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2.5 text-xs font-black text-teal-800 hover:bg-teal-50 disabled:opacity-50">
                <Share2 size={14} /> Send to Folder and Card
              </button>
              <button type="button" onClick={() => handleRoute('injection-dressing')} disabled={saving || !active} className="inline-flex items-center gap-2 rounded-lg border border-pink-300 px-3 py-2.5 text-xs font-black text-pink-800 hover:bg-pink-50 disabled:opacity-50">
                <Syringe size={14} /> Send to Injection &amp; Dressing
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                Complete as
                <select value={patientType} onChange={(event) => setPatientType(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                  <option value="outpatient">OPD (Outpatient)</option>
                  <option value="inpatient">IPD (Inpatient)</option>
                </select>
              </label>
              <button type="submit" disabled={saving || !active || completed} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-black text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Check size={15} /> {saving ? 'Completing…' : completed ? 'Completed' : 'Complete'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
