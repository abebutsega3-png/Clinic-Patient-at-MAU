import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  FolderOpen,
  Printer,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';
import mauLogo from '../../assets/image8.png';

const FACILITY_NAME = 'MAU  Campus Student Clinic';
const emptyForm = {
  facilityName: FACILITY_NAME,
  medicalRecordNumber: '',
  dateOfRegistration: '',
  firstName: '',
  fatherName: '',
  grandfatherName: '',
  sex: '',
  dobDay: '',
  dobMonth: '',
  dobYear: '',
  age: '',
  phoneNumber: '',
  patientCategory: 'Student',
  region: '',
  woredaSubcity: '',
  kebele: '',
  universityIdNumber: '',
  departmentFaculty: '',
};

const calculateAge = (day, month, year) => {
  const birthDay = Number(day);
  const birthMonth = Number(month);
  const birthYear = Number(year);
  if (!birthDay || !birthMonth || !birthYear) return '';
  const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-ethiopic', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  let age = Number(todayParts.year) - birthYear;
  if (
    Number(todayParts.month) < birthMonth
    || (Number(todayParts.month) === birthMonth && Number(todayParts.day) < birthDay)
  ) age -= 1;
  return age >= 0 ? age : '';
};

const getToday = () => {
  const now = new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
};

const formatDate = (date) => {
  if (!date) return 'Not available';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Not available';
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeZone: 'Africa/Addis_Ababa',
  }).format(parsed);
};

const formatPatientCardDate = (date) => {
  if (!date) return '—';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: 'Africa/Addis_Ababa',
  }).format(parsed);
};

function SelectField({ label, name, value, onChange, required = false, disabled = false, children }) {
  return (
    <div>
      <label htmlFor={`patient-${name}`} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}{required && <span className="ml-1 text-rose-600" aria-hidden="true">*</span>}
      </label>
      <select
        id={`patient-${name}`}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        disabled={disabled}
        aria-required={required}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:cursor-not-allowed disabled:bg-slate-50"
      >
        {children}
      </select>
    </div>
  );
}

function FolderInput({ label, name, value, onChange, required = false, ...props }) {
  const id = `folder-${name}`;
  return (
    <label htmlFor={id} className="block min-w-0 text-[11px] font-semibold text-slate-700">
      <span>{label}{required && <span className="text-rose-700"> *</span>}</span>
      <input
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        aria-invalid={Boolean(props['aria-invalid'])}
        {...props}
        className="mt-1 w-full border-0 border-b border-slate-500 bg-transparent px-1 py-2 text-sm font-medium text-slate-900 outline-none focus:border-teal-700 focus:ring-0"
      />
    </label>
  );
}

function UniversityLogo() {
  const [logoError, setLogoError] = useState(false);

  if (logoError) {
    return (
      <div
        role="img"
        aria-label="Mekdela Amba University logo unavailable"
        className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-slate-700 font-serif text-xs font-black tracking-tight text-slate-800"
      >
        MAU
      </div>
    );
  }

  return (
    <img
      src={mauLogo}
      alt="Mekdela Amba University Logo"
      onError={() => setLogoError(true)}
      className="mx-auto h-16 w-16 object-contain"
    />
  );
}

function PatientCard({ patient, onPrint }) {
  const fullName = patient.fullName
    || [patient.firstName, patient.fatherName, patient.grandfatherName].filter(Boolean).join(' ');
  const address = [patient.region, patient.woredaSubcity || patient.woreda, patient.kebele]
    .filter(Boolean)
    .join(', ') || patient.address;
  const birthDate = [patient.dobDay, patient.dobMonth, patient.dobYear].every((part) => part != null)
    ? `${patient.dobDay}/${patient.dobMonth}/${patient.dobYear} E.C.`
    : formatDate(patient.dateOfBirth);
  const fields = [
    ['ስም / NAME', patient.firstName],
    ["የአባት ስም / FATHER'S NAME", patient.fatherName],
    ["የአያት ስም / GRAND FATHER'S NAME", patient.grandfatherName],
    ['ጾታ / SEX', patient.sex],
    ['ቀን / DATE · ወር / MONTH · ዓ.ም / YEAR', birthDate],
    ['ዕድሜ / AGE', patient.age == null ? '' : `${patient.age} years`],
    ['ክልል / REGION', patient.region],
    ['ወረዳ / WOREDA/SUBCITY', patient.woredaSubcity || patient.woreda],
    ['ቀበሌ / KEBELE', patient.kebele],
    ['አድራሻ / ADDRESS', address],
    ['ዲፓርትመንት / DEPARTMENT', patient.academicDepartment || patient.departmentFaculty],
    ['የመታወቂያ ቁጥር / ID.no.', patient.universityIdNumber],
    ['ስልክ ቁጥር / PHONE NUMBER', patient.phoneNumber],
    ['INITIAL ROUTING', patient.queue?.department || patient.destinationRoom],
    ['ROUTING NOTE', patient.queue?.routingNote],
  ];
  const encounters = [...(Array.isArray(patient.visits) ? patient.visits : [])].sort(
    (first, second) => new Date(first.visitDate || 0) - new Date(second.visitDate || 0)
  );

  return (
    <div className="patient-print-document space-y-4 text-slate-900">
      <section className="patient-print-page border-2 border-slate-800 bg-[#fffdf7] p-5 sm:p-8">
        <header className="border-b-2 border-slate-800 pb-4 text-center">
          <UniversityLogo />
          <p className="mt-2 text-sm font-bold uppercase tracking-wider">MEKDELA AMBA UNIVERSITY</p>
          <h2 className="mt-1 text-lg font-black uppercase tracking-wide">INDIVIDUAL FOLDER</h2>
          <p className="mt-1 text-xs font-semibold">{patient.facilityName || FACILITY_NAME}</p>
          <p className="mt-2 text-sm font-semibold">{fullName || 'Student name'}</p>
          <div className="mt-4 grid gap-3 text-left sm:grid-cols-2">
            <p className="border-b border-slate-500 pb-1 text-xs"><b>MEDICAL RECORD NUMBER</b> · {patient.patientId || '—'}</p>
            <p className="border-b border-slate-500 pb-1 text-xs"><b>DATE OF REGISTRATION</b> · {formatDate(patient.dateOfRegistration || patient.createdAt)}</p>
          </div>
        </header>
        <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className={label === 'Home address / Kebele' ? 'sm:col-span-2' : ''}>
              <dt className="text-[11px] font-semibold tracking-wide text-slate-600">{label}</dt>
              <dd className="mt-1 min-h-7 border-b border-slate-400 pb-1 text-sm font-semibold text-slate-900">{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-8 border-t border-slate-700 pt-2 text-right text-xs font-bold">FMOH ver 02/02</p>
        <button
          type="button"
          onClick={onPrint}
          className="no-print mt-5 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          <Printer size={16} aria-hidden="true" />
          Print Folder &amp; Card
        </button>
      </section>

      <section className="patient-print-page border-2 border-slate-800 bg-[#fffdf7] p-4 text-slate-950 sm:p-6">
        <header className="border-b-2 border-slate-800 pb-3 text-center">
          <UniversityLogo />
          <p className="mt-2 text-sm font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</p>
          <h2 className="mt-1 text-base font-bold tracking-widest">PATIENT CARD</h2>
          <p className="mt-1 text-[10px] font-semibold text-slate-700">FMOH Ver 02/02 Federal · Inside Individual Folder</p>
        </header>
        <dl className="mt-3 grid grid-cols-2 border border-slate-700 sm:grid-cols-4">
          {[
            ['MEDICAL RECORD NUMBER', patient.patientId],
            ['NAME', fullName],
            ['AGE', patient.age == null ? '' : `${patient.age} years`],
            ['SEX', patient.sex],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 border-b border-r border-slate-400 px-2 py-2 last:border-r-0 sm:border-b-0">
              <dt className="text-[9px] font-bold tracking-wide text-slate-600">{label}</dt>
              <dd className="mt-1 min-h-4 break-words text-xs font-semibold text-slate-900">{value || ''}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                <th className="w-[22%] border border-slate-700 px-2 py-2 text-[10px] font-bold text-slate-800">Date (DD/MM/YY)</th>
                <th className="border border-slate-700 px-2 py-2 text-[10px] font-bold text-slate-800">Clinical / Encounter Notes</th>
              </tr>
            </thead>
            <tbody>
              {encounters.length ? encounters.map((visit) => {
                const examination = visit.examination && typeof visit.examination === 'object'
                  ? visit.examination
                  : {};
                const notes = [
                  ['Main Dx', visit.diagnosis || examination.mainDx || examination.mainDiagnosis],
                  ['Other Dx', visit.otherDiagnosis || examination.otherDiagnosis],
                  ['Treatment', visit.treatment || examination.treatmentPlan || examination.treatmentNotes || examination.managementNotes],
                  ['HMIS Dx', visit.hmisDx || visit.hmisDiagnosis || examination.hmisDx || examination.hmisDiagnosis],
                  ['Clinical Notes', visit.encounterNotes || examination.encounterNotes || examination.chiefComplaint || visit.chiefComplaint],
                ].filter(([, value]) => value != null && String(value).trim());
                return (
                  <tr key={visit.id || visit._id || visit.visitId} className="break-inside-avoid align-top">
                    <td className="whitespace-nowrap border border-slate-600 px-2 py-2 text-[10px] font-semibold">
                      {formatPatientCardDate(visit.visitDate || visit.encounterDate)}
                    </td>
                    <td className="border border-slate-600 px-2 py-2">
                      {notes.length ? (
                        <dl className="space-y-1">
                          {notes.map(([label, value]) => (
                            <div key={label}>
                              <dt className="inline text-[9px] font-bold text-slate-700">{label}: </dt>
                              <dd className="inline whitespace-pre-wrap break-words text-[10px] font-medium uppercase text-slate-950">{String(value)}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <span className="text-[10px] text-slate-500">Clinical encounter notes have not been recorded yet.</span>
                      )}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td className="h-10 border border-slate-600 px-2" />
                  <td className="border border-slate-600 px-2 text-[10px] text-slate-500">No Patient Card encounters have been recorded in this folder.</td>
                </tr>
              )}
              {Array.from({ length: Math.max(0, 7 - encounters.length) }, (_, index) => (
                <tr key={`blank-card-line-${index}`}>
                  <td className="h-8 border border-slate-600 px-2" aria-label="Blank encounter date line" />
                  <td className="h-8 border border-slate-600 px-2" aria-label="Blank encounter note line" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="mt-4 border-t border-slate-500 pt-2 text-[9px] leading-4 text-slate-800">
          <p className="font-bold">Notes: Encounter notes must include:</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            <li>Main diagnosis, written as Main Dx, followed by diagnosis according to the provider&apos;s clinical judgment.</li>
            <li>Other diagnosis, if any.</li>
            <li>HMIS disease classification, written as HMIS Dx, corresponding to the Main Dx. It must be assigned by the health professional and written clearly in capital letters.</li>
          </ol>
          <p className="mt-1">Time may be written with date when required.</p>
          <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Federal</p>
        </footer>
      </section>
    </div>
  );
}

function PatientMatch({ patient, onOpen, onSelect }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div>
        <p className="font-semibold text-slate-900">{patient.fullName}</p>
        <p className="mt-1 text-xs text-slate-600">
          MRN: {patient.patientId} · {patient.sex || 'Sex unavailable'} · {patient.age ?? 'Age unavailable'}
        </p>
        {patient.phoneNumber && <p className="mt-1 text-xs text-slate-600">Phone: {patient.phoneNumber}</p>}
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onOpen} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-amber-100">
          Open record
        </button>
        <button type="button" onClick={onSelect} className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-800">
          Check in existing patient
        </button>
      </div>
    </div>
  );
}

export default function RegisterNewPatient() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(() => ({ ...emptyForm, dateOfRegistration: getToday() }));
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadingNextMrn, setLoadingNextMrn] = useState(false);
  const [registeredPatient, setRegisteredPatient] = useState(null);
  const [previewPatient, setPreviewPatient] = useState(null);
  const [savedPatientPrompt, setSavedPatientPrompt] = useState(null);
  const [matches, setMatches] = useState([]);
  const [matchOpen, setMatchOpen] = useState(null);
  const [ageManuallyEdited, setAgeManuallyEdited] = useState(false);
  const [destinationRoom, setDestinationRoom] = useState('Examination Room');
  const calculatedAge = useMemo(
    () => calculateAge(form.dobDay, form.dobMonth, form.dobYear),
    [form.dobDay, form.dobMonth, form.dobYear]
  );
  const age = calculatedAge !== '' && !ageManuallyEdited ? String(calculatedAge) : form.age;

  useEffect(() => {
    let active = true;
    fetchCardRoomSettings(token)
      .then((settings) => {
        if (active && ['Examination Room', 'Emergency Room'].includes(settings.defaultRoutingRoom)) {
          setDestinationRoom(settings.defaultRoutingRoom);
        }
      })
      .catch((loadError) => {
        if (active) setNotice({ type: 'error', text: loadError.message || 'Unable to load the default routing room.' });
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    let active = true;
    fetch('/api/card-room/patients/next-mrn', {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.data?.medicalRecordNumber) {
        throw new Error(result.message || 'Unable to generate a medical record number.');
      }
      if (active) {
        setForm((current) => current.medicalRecordNumber
          ? current
          : { ...current, medicalRecordNumber: result.data.medicalRecordNumber, dateOfRegistration: getToday() });
      }
    }).catch((loadError) => {
      if (active) setNotice({ type: 'error', text: loadError.message || 'Unable to generate a medical record number.' });
    });
    return () => { active = false; };
  }, [token]);

  const apiRequest = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      const error = new Error(result.message || `Request failed (${response.status}).`);
      error.details = result;
      throw error;
    }
    return result;
  };

  const setField = (event) => {
    const { name, value } = event.target;
    if (['dobDay', 'dobMonth', 'dobYear'].includes(name)) setAgeManuallyEdited(false);
    if (name === 'age') setAgeManuallyEdited(true);
    setForm((current) => {
      const next = { ...current, [name]: value };
      if (['dobDay', 'dobMonth', 'dobYear'].includes(name)) {
        const nextAge = calculateAge(next.dobDay, next.dobMonth, next.dobYear);
        next.age = nextAge === '' ? '' : String(nextAge);
      }
      return next;
    });
    setErrors((current) => ({ ...current, [name]: '' }));
    setNotice(null);
    setMatches([]);
  };

  const validate = () => {
    const next = {};
    const validName = /^\p{L}[\p{L}\p{M} .'-]*$/u;
    const mrn = form.medicalRecordNumber.trim();
    if (!mrn) next.medicalRecordNumber = 'Medical record number is required.';
    else if (!/^[\p{L}\p{N}./-]{3,80}$/u.test(mrn)) next.medicalRecordNumber = 'Use 3–80 letters, numbers, dots, slashes, or hyphens.';
    ['firstName', 'fatherName', 'grandfatherName'].forEach((field) => {
      const value = form[field].trim();
      if (!value) next[field] = 'This name is required.';
      else if (value.length < 2 || value.length > 60 || !validName.test(value)) {
        next[field] = 'Use 2–60 letters, spaces, apostrophes, or hyphens.';
      }
    });
    if (!form.sex) next.sex = 'Select sex.';
    const dobParts = [form.dobDay, form.dobMonth, form.dobYear].map((part) => part.trim());
    const hasDobPart = dobParts.some(Boolean);
    if (hasDobPart) {
      const [day, month, year] = dobParts.map(Number);
      const maxDay = month === 13 && Number.isInteger(year) ? ((year + 1) % 4 === 0 ? 6 : 5) : 30;
      if (
        dobParts.some((part) => !part)
        || !Number.isInteger(day) || day < 1 || day > maxDay
        || !Number.isInteger(month) || month < 1 || month > 13
        || !Number.isInteger(year) || year < 1
        || year > 9999
        || calculatedAge === '' || calculatedAge < 0 || calculatedAge > 125
      ) next.dateOfBirth = 'Enter a valid Ethiopian calendar date.';
    }
    if (!/^\d+$/.test(String(age)) || Number(age) < 0 || Number(age) > 125) {
      next.age = 'Enter an age from 0 to 125, or enter a date of birth.';
    }
    if (form.phoneNumber.trim() && !/^[+()\d\s-]{6,30}$/.test(form.phoneNumber.trim())) {
      next.phoneNumber = 'Enter a valid phone number.';
    }
    if (!form.universityIdNumber.trim()) {
      next.universityIdNumber = 'Student ID number is required.';
    } else if (!/^[\p{L}\p{N}./-]{3,80}$/u.test(form.universityIdNumber.trim())) {
      next.universityIdNumber = 'Use 3–80 letters, numbers, dots, slashes, or hyphens.';
    }
    if (!form.departmentFaculty.trim()) {
      next.departmentFaculty = 'Department is required.';
    }
    if (!form.dateOfRegistration) next.dateOfRegistration = 'Registration date is required.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const findPossibleMatches = async (query) => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    const result = await apiRequest(`/api/card-room/patients?search=${encodeURIComponent(trimmed)}&limit=20`);
    return Array.isArray(result.data)
      ? result.data.map((patient) => ({
        ...patient,
        id: String(patient.id || patient._id || ''),
      })).filter((patient) => patient.id)
      : [];
  };

  const matchesFormIdentity = (patient) => {
    const fullName = [form.firstName, form.fatherName, form.grandfatherName].map((item) => item.trim()).join(' ');
    const identityMatch = patient.universityIdNumber
      && patient.universityIdNumber.trim().toLowerCase() === form.universityIdNumber.trim().toLowerCase();
    const mrnMatch = patient.patientId
      && patient.patientId.trim().toLowerCase() === form.medicalRecordNumber.trim().toLowerCase();
    const nameMatch = String(patient.fullName || '').trim().toLowerCase() === fullName.trim().toLowerCase();
    const phoneMatch = form.phoneNumber
      && String(patient.phoneNumber || '').trim().toLowerCase() === form.phoneNumber.trim().toLowerCase();
    return Boolean(identityMatch || mrnMatch || (nameMatch && phoneMatch));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setNotice(null);
    if (saving || registeredPatient) return;
    if (!validate()) {
      setNotice({ type: 'error', text: 'Please correct the highlighted fields.' });
      return;
    }

    setSaving(true);
    try {
      const searchTerms = [
        form.medicalRecordNumber.trim(),
        form.universityIdNumber.trim(),
        [form.firstName, form.fatherName, form.grandfatherName].map((item) => item.trim()).join(' '),
      ].filter(Boolean);
      const fetchedMatches = [];
      for (const searchTerm of searchTerms) {
        const found = await findPossibleMatches(searchTerm);
        fetchedMatches.push(...found);
      }
      const seen = new Set();
      const possibleMatches = fetchedMatches.filter((patient) => {
        if (!patient.id || seen.has(patient.id)) return false;
        seen.add(patient.id);
        return matchesFormIdentity(patient);
      });
      if (possibleMatches.length) {
        setMatches(possibleMatches);
        setNotice({ type: 'error', text: 'A possible existing patient was found. Open or select the matching record before continuing.' });
        setSaving(false);
        return;
      }

      const payload = {
        ...form,
        age: Number(age),
        ageManualOverride: ageManuallyEdited,
        destinationRoom,
        priority: 'Normal',
        routingNote: '',
        medicalRecordNumber: form.medicalRecordNumber.trim(),
        dateOfRegistration: form.dateOfRegistration,
        dobDay: form.dobDay,
        dobMonth: form.dobMonth,
        dobYear: form.dobYear,
        woredaSubcity: form.woredaSubcity,
        patientType: 'New Patient',
        patientCategory: 'Student',
        fullName: [form.firstName, form.fatherName, form.grandfatherName].map((item) => item.trim()).join(' '),
      };
      const result = await apiRequest('/api/card-room/patients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setRegisteredPatient(result.data);
      setMatches([]);
      setSavedPatientPrompt({
        patient: result.data,
        message: result.message || 'Patient folder registered and added to the room queue.',
        destinationRoom: result.data.queue?.department || destinationRoom,
      });
    } catch (saveError) {
      const existing = saveError.details?.existingPatient;
      if (existing) setMatches([existing]);
      setNotice({
        type: 'error',
        text: saveError.message || 'Unable to save patient. Please retry.',
      });
    } finally {
      setSaving(false);
    }
  };

  const clearForm = () => {
    if (saving) return;
    if (Object.values(form).some(Boolean) && !window.confirm('Clear all entered patient details?')) return;
    setForm({ ...emptyForm, medicalRecordNumber: form.medicalRecordNumber, dateOfRegistration: getToday() });
    setErrors({});
    setNotice(null);
    setMatches([]);
    setRegisteredPatient(null);
    setSavedPatientPrompt(null);
    setAgeManuallyEdited(false);
  };

  const startAnotherStudent = async () => {
    if (loadingNextMrn) return;
    setLoadingNextMrn(true);
    setForm({ ...emptyForm, dateOfRegistration: getToday() });
    setErrors({});
    setNotice(null);
    setMatches([]);
    setRegisteredPatient(null);
    setSavedPatientPrompt(null);
    setAgeManuallyEdited(false);
    setPreviewPatient(null);
    try {
      const response = await fetch('/api/card-room/patients/next-mrn', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.data?.medicalRecordNumber) {
        throw new Error(result.message || 'Unable to generate a medical record number.');
      }
      setForm((current) => ({ ...current, medicalRecordNumber: result.data.medicalRecordNumber }));
    } catch (loadError) {
      setNotice({ type: 'error', text: loadError.message || 'Unable to generate a medical record number.' });
    } finally {
      setLoadingNextMrn(false);
    }
  };

  const previewFolder = () => {
    setPreviewPatient(registeredPatient || {
      ...form,
      fullName: [form.firstName, form.fatherName, form.grandfatherName].filter(Boolean).join(' '),
      patientId: form.medicalRecordNumber,
      academicDepartment: form.departmentFaculty,
      universityIdNumber: form.universityIdNumber,
      age: age === '' ? null : Number(age),
      dobDay: form.dobDay ? Number(form.dobDay) : null,
      dobMonth: form.dobMonth ? Number(form.dobMonth) : null,
      dobYear: form.dobYear ? Number(form.dobYear) : null,
      woredaSubcity: form.woredaSubcity,
      destinationRoom,
      queue: { department: destinationRoom, routingNote: '' },
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .patient-print-document, .patient-print-document * { visibility: visible !important; }
          .patient-print-document { position: absolute; inset: 0 auto auto 0; display: block !important; width: 100%; padding: 16px; }
          .patient-print-page { margin: 0 auto !important; max-width: 100% !important; border: 2px solid #0f766e !important; break-after: page; page-break-after: always; }
          .patient-print-page:last-child { break-after: auto; page-break-after: auto; }
          .patient-print-document img { visibility: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .no-print { display: none !important; }
        }
      `}</style>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Register New Student Patient</h1>
          <p className="mt-1 text-sm text-slate-500">Complete a new MAU Individual Folder. New registrations enter the {destinationRoom} queue.</p>
        </div>
      </div>

      {notice && (
        <div role={notice.type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${
          notice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : notice.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-sky-200 bg-sky-50 text-sky-800'
        }`}>
          {notice.type === 'success' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            : <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span>{notice.text}</span>
        </div>
      )}

      {registeredPatient && !previewPatient && (
        <PatientCard patient={registeredPatient} onPrint={() => window.print()} />
      )}

      <section className="folder-paper rounded-sm border-2 border-slate-700 bg-[#fffdf7] px-4 py-5 shadow-lg ring-4 ring-slate-200/60 sm:px-8">
        <header className="border-b-2 border-slate-800 pb-4 text-center">
          <UniversityLogo />
          <p className="mt-2 text-sm font-black uppercase tracking-[0.16em] text-slate-900">MEKDELA AMBA UNIVERSITY</p>
          <h2 className="mt-1 text-xl font-black uppercase tracking-wide text-slate-900">INDIVIDUAL FOLDER</h2>
          <p className="mt-1 text-xs font-medium text-slate-700">Student Health Service · Card Room</p>
          <div className="mx-auto mt-4 max-w-xl">
            <FolderInput
              label="የጤና ተቋም ስም / NAME OF FACILITY"
              name="facilityName"
              value={form.facilityName}
              onChange={setField}
              form="new-student-folder"
              required
              maxLength={200}
            />
          </div>
        </header>
        <div className="grid gap-x-8 gap-y-3 border-b border-slate-700 py-4 sm:grid-cols-2">
          <div>
            <FolderInput
              label="የህክምና ካርድ ቁጥር / MEDICAL RECORD NUMBER"
              name="medicalRecordNumber"
              value={form.medicalRecordNumber}
              onChange={setField}
              form="new-student-folder"
              required
              maxLength={80}
              aria-invalid={Boolean(errors.medicalRecordNumber)}
            />
            {errors.medicalRecordNumber && <p className="mt-1 text-xs text-rose-700">{errors.medicalRecordNumber}</p>}
          </div>
          <div>
            <FolderInput
              label="የተመዘገበበት ቀን / DATE OF REGISTRATION"
              name="dateOfRegistration"
              type="date"
              value={form.dateOfRegistration}
              onChange={setField}
              form="new-student-folder"
              required
            />
            {errors.dateOfRegistration && <p className="mt-1 text-xs text-rose-700">{errors.dateOfRegistration}</p>}
          </div>
        </div>

      <form id="new-student-folder" onSubmit={(event) => handleSubmit(event)} className="space-y-3 px-4 pb-5 sm:px-8">
            <section className="border-b border-slate-700 py-4">
              <h2 className="mb-4 text-xs font-black uppercase tracking-wide text-slate-800">Student identity · የተማሪ መረጃ</h2>
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['firstName', 'ስም / NAME'],
                  ['fatherName', "የአባት ስም / FATHER'S NAME"],
                  ['grandfatherName', "የአያት ስም / GRAND FATHER'S NAME"],
                ].map(([name, label]) => (
                  <div key={name}>
                    <FolderInput label={label} name={name} value={form[name]} onChange={setField} required autoComplete="off" maxLength={60} aria-invalid={Boolean(errors[name])} />
                    {errors[name] && <p className="mt-1 text-xs text-rose-700">{errors[name]}</p>}
                  </div>
                ))}
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      ጾታ / SEX <span className="text-rose-700">*</span>
                      <select name="sex" value={form.sex} onChange={setField} required className="mt-1 w-full border-0 border-b border-slate-500 bg-transparent px-1 py-2 text-sm outline-none focus:border-teal-700 focus:ring-0">
                        <option value="">Select</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </label>
                    {errors.sex && <p className="mt-1 text-xs text-rose-700">{errors.sex}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <span className="block text-[11px] font-semibold text-slate-700">የልደት ቀን / DATE OF BIRTH</span>
                    <div className="mt-1 grid grid-cols-3 gap-3">
                      <FolderInput label="ቀን / DATE" name="dobDay" type="number" min="1" max="30" value={form.dobDay} onChange={setField} placeholder="DD" />
                      <FolderInput label="ወር / MONTH" name="dobMonth" type="number" min="1" max="13" value={form.dobMonth} onChange={setField} placeholder="MM" />
                      <FolderInput label="ዓ.ም / YEAR" name="dobYear" type="number" min="1" max="9999" value={form.dobYear} onChange={setField} placeholder="YYYY" />
                    </div>
                    {errors.dateOfBirth && <p className="mt-1 text-xs text-rose-700">{errors.dateOfBirth}</p>}
                  </div>
                  <div>
                    <FolderInput label="ዕድሜ / AGE (years)" name="age" type="number" min="0" max="125" value={age} onChange={setField} required aria-invalid={Boolean(errors.age)} />
                    {errors.age && <p className="mt-1 text-xs text-rose-700">{errors.age}</p>}
                  </div>
                </div>
              </div>
            </section>

            <section className="border-b border-slate-700 py-4">
              <h2 className="mb-4 text-xs font-black uppercase tracking-wide text-slate-800">Address & university details · አድራሻ</h2>
              <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                <FolderInput label="ክልል / REGION" name="region" value={form.region} onChange={setField} maxLength={100} />
                <FolderInput label="ወረዳ / ክፍለ-ከተማ / WOREDA/SUBCITY" name="woredaSubcity" value={form.woredaSubcity} onChange={setField} maxLength={100} />
                <FolderInput label="ቀበሌ / KEBELE" name="kebele" value={form.kebele} onChange={setField} maxLength={100} />
                <FolderInput label="ዲፓርትመንት / DEPARTMENT" name="departmentFaculty" value={form.departmentFaculty} onChange={setField} required maxLength={120} aria-invalid={Boolean(errors.departmentFaculty)} />
                {errors.departmentFaculty && <p className="mt-1 text-xs text-rose-700">{errors.departmentFaculty}</p>}
                <div>
                  <FolderInput label="የመታወቂያ ቁጥር / ID.no." name="universityIdNumber" value={form.universityIdNumber} onChange={setField} required maxLength={80} aria-invalid={Boolean(errors.universityIdNumber)} placeholder="e.g. 1404253" />
                  {errors.universityIdNumber && <p className="mt-1 text-xs text-rose-700">{errors.universityIdNumber}</p>}
                </div>
                <div>
                  <FolderInput label="ስልክ ቁጥር / PHONE NUMBER" name="phoneNumber" type="tel" value={form.phoneNumber} onChange={setField} autoComplete="tel" maxLength={30} aria-invalid={Boolean(errors.phoneNumber)} placeholder="0900833622" />
                  {errors.phoneNumber && <p className="mt-1 text-xs text-rose-700">{errors.phoneNumber}</p>}
                </div>
              </div>
            </section>

            {matches.length > 0 && (
              <section className="space-y-3" aria-label="Possible duplicate patient matches">
                <h2 className="font-semibold text-slate-900">Possible existing patient</h2>
                {matches.map((patient) => (
                  <PatientMatch
                    key={patient.id}
                    patient={patient}
                    onOpen={() => setMatchOpen(patient)}
                    onSelect={() => navigate(`/card-room/visits/new?patientId=${encodeURIComponent(patient.id)}`, { state: { patient } })}
                  />
                ))}
              </section>
            )}

            <p className="border-t border-slate-700 pt-3 text-right text-xs font-bold tracking-wide">FMOH ver 02/02</p>
            <div className="flex flex-col-reverse gap-3 border-t border-slate-700 py-4 sm:flex-row sm:items-center sm:justify-end">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => navigate('/card-room/returning-patients')} className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="button" onClick={clearForm} disabled={saving} className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                  Clear Form
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={previewFolder} className="rounded border border-slate-400 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Print / Preview Folder
                </button>
                <button type="submit" disabled={saving || Boolean(registeredPatient)} className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60">
                  {saving ? 'Saving folder and routing…' : 'Save & Route Student'}
                </button>
              </div>
            </div>
        </form>
      </section>

        {previewPatient && (
          <div className="folder-preview-overlay fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviewPatient(null);
          }}>
            <section role="dialog" aria-modal="true" aria-label="Individual Folder and Patient Card preview" className="my-auto w-full max-w-4xl rounded-xl bg-white p-4 shadow-2xl sm:p-6">
              <div className="no-print mb-4 flex justify-end gap-2">
                <button type="button" onClick={() => setPreviewPatient(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Close preview</button>
                <button type="button" onClick={() => window.print()} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white">Print Folder</button>
              </div>
              <PatientCard patient={previewPatient} onPrint={() => window.print()} />
            </section>
          </div>
        )}

      {matchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setMatchOpen(null);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="patient-match-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-teal-700">Existing patient record</p>
                <h2 id="patient-match-title" className="mt-1 text-xl font-bold text-slate-900">{matchOpen.fullName}</h2>
              </div>
              <button type="button" aria-label="Close patient record" onClick={() => setMatchOpen(null)} className="rounded-lg px-3 py-1 text-slate-500 hover:bg-slate-100">Close</button>
            </div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              {[
                ['Medical Record Number', matchOpen.patientId],
                ['Card Number', matchOpen.cardNumber],
                ['Age', matchOpen.age == null ? '' : `${matchOpen.age} years`],
                ['Sex', matchOpen.sex],
                ['Date of Birth', formatDate(matchOpen.dateOfBirth)],
                ['Category', matchOpen.patientCategory],
                ['Phone', matchOpen.phoneNumber],
                ['University ID', matchOpen.universityIdNumber],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-800">{value || 'Not recorded'}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setMatchOpen(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Close
              </button>
              <button type="button" onClick={() => {
                setMatchOpen(null);
                navigate(`/card-room/visits/new?patientId=${encodeURIComponent(matchOpen.id)}`, { state: { patient: matchOpen } });
              }} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
                Register visit
              </button>
            </div>
          </section>
        </div>
      )}

      {savedPatientPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="registration-success-title" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><CheckCircle2 size={21} aria-hidden="true" /></span>
              <div>
                <h2 id="registration-success-title" className="text-lg font-bold text-slate-900">Patient registered successfully</h2>
                <p className="mt-1 text-sm text-slate-600">{savedPatientPrompt.message}</p>
              </div>
            </div>
            <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              The Individual Folder (FMHO ver 02/02) and Patient Card (FMOH Ver 02/02 Federal) were created, and the student was routed to the <strong>{savedPatientPrompt.destinationRoom}</strong> queue.
            </p>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-base font-bold text-slate-900">{savedPatientPrompt.patient.fullName}</p>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                {[
                  ['MRN', savedPatientPrompt.patient.patientId || savedPatientPrompt.patient.medicalRecordNumber],
                  ['Student ID', savedPatientPrompt.patient.universityIdNumber],
                  ['Department', savedPatientPrompt.patient.academicDepartment || savedPatientPrompt.patient.departmentFaculty],
                  ['Destination room', savedPatientPrompt.destinationRoom],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs font-medium text-slate-500">{label}</dt>
                    <dd className="mt-1 break-words font-semibold text-slate-800">{value || '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={startAnotherStudent}
                disabled={loadingNextMrn}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              >
                <ArrowRight size={16} aria-hidden="true" />
                {loadingNextMrn ? 'Preparing next folder…' : 'Route Another Student'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewPatient(savedPatientPrompt.patient)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                <FolderOpen size={16} aria-hidden="true" />
                View Folder
              </button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900">
                <Printer size={16} aria-hidden="true" />
                Print Folder
              </button>
              <button
                type="button"
                onClick={() => navigate('/card-room/queue', {
                  state: {
                    registeredQueueNumber: savedPatientPrompt.patient.queue?.queueNumber || '',
                    queueNotice: `${savedPatientPrompt.patient.fullName} routed to ${savedPatientPrompt.destinationRoom}.`,
                  },
                })}
                className="inline-flex items-center gap-2 rounded-lg bg-[#081b33] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Activity size={16} aria-hidden="true" />
                Go to Queue &amp; Room Routing
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function CardRoomVisitRegistration() {
  const { token } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryPatientId = new URLSearchParams(location.search).get('patientId') || '';
  const [patient, setPatient] = useState(location.state?.patient || null);
  const emergencyCheckIn = Boolean(location.state?.emergencyVisit);
  const [visitType, setVisitType] = useState(emergencyCheckIn ? 'Emergency Visit' : 'New Visit');
  const [priority, setPriority] = useState(emergencyCheckIn ? 'Emergency' : 'Normal');
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [loadingPatient, setLoadingPatient] = useState(Boolean(!location.state?.patient && queryPatientId));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [resultMessage, setResultMessage] = useState('');
  const [visitResult, setVisitResult] = useState(null);
  const [idempotencyKey] = useState(() => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const isEmergencyVisit = visitType === 'Emergency Visit' || priority === 'Emergency';
  const emergencyRoom = departments.find((department) => /emergency/i.test(department.name));
  const assignedDepartmentId = isEmergencyVisit ? (emergencyRoom ? String(emergencyRoom._id) : '') : departmentId;

  useEffect(() => {
    let active = true;
    fetch('/api/master-data/catalog/department', {
      headers: { Authorization: 'Bearer ' + token },
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success || !Array.isArray(data.data)) {
        throw new Error(data.message || `Unable to load clinic departments (${response.status}).`);
      }
      const queueDepartments = data.data.filter((department) => department.usesQueue && !/^CARD$/i.test(department.code));
      if (active) {
        setDepartments(queueDepartments);
        const examination = queueDepartments.find((department) => /examination/i.test(department.name));
        if (examination) setDepartmentId(String(examination._id));
      }
    }).catch((loadError) => {
      if (active) setError(loadError.message || 'Unable to load clinic departments.');
    }).finally(() => {
      if (active) setLoadingDepartments(false);
    });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (patient || !queryPatientId) return undefined;
    let active = true;
    fetch(`/api/card-room/patients/${encodeURIComponent(queryPatientId)}`, {
      headers: { Authorization: 'Bearer ' + token },
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || `Request failed (${response.status}).`);
      if (active) setPatient(data.data);
    }).catch((loadError) => {
      if (active) setError(loadError.message || 'Unable to load the patient record.');
    }).finally(() => {
      if (active) setLoadingPatient(false);
    });
    return () => {
      active = false;
    };
  }, [patient, queryPatientId, token]);

  const submitVisit = async (event) => {
    event.preventDefault();
    if (!patient || submitting || visitResult) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/card-room/visits', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          patientId: patient.patientId,
          visitType,
          priority,
          departmentId: assignedDepartmentId,
          idempotencyKey,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || `Request failed (${response.status}).`);
      setVisitResult(result.data);
      setResultMessage(result.message || 'Visit registered successfully.');
      navigate('/card-room/queue', {
        state: {
          registeredQueueNumber: result.data?.queue?.queueNumber || '',
          queueNotice: result.message || 'Visit registered and added to the queue.',
        },
      });
    } catch (visitError) {
      setError(visitError.message || 'Unable to register visit.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <button type="button" onClick={() => navigate('/card-room/register')} className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-900">
        <ArrowLeft size={16} aria-hidden="true" /> Back to patient registration
      </button>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2.5 text-teal-700"><FileText size={21} aria-hidden="true" /></span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Visit Registration</h1>
            <p className="text-sm text-slate-500">Register a visit for an existing patient record.</p>
          </div>
        </div>
        {loadingPatient ? <p className="mt-6 text-sm text-slate-500">Loading patient…</p> : null}
        {error && <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {!loadingPatient && !patient && !error && <p role="alert" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Choose a patient from registration or search before starting a visit.</p>}
        {patient && (
          <>
            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Selected patient</p>
              <p className="mt-1 font-semibold text-slate-900">{patient.fullName}</p>
              <p className="mt-1 text-sm text-slate-600">MRN {patient.patientId} · {patient.sex || 'Sex unavailable'} · {patient.age ?? 'Age unavailable'}</p>
            </div>
            {visitResult ? (
              <div role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                <p className="font-semibold">{resultMessage}</p>
                <p className="mt-1">Visit {visitResult.visit?.visitId || ''}{visitResult.queue?.queueNumber ? ` · Token ${visitResult.queue.queueNumber}` : ''}{visitResult.queue?.department ? ` · ${visitResult.queue.department}` : ''}</p>
                <button type="button" onClick={() => navigate('/card-room')} className="mt-4 font-semibold underline">Return to dashboard</button>
              </div>
            ) : (
              <form onSubmit={submitVisit} className="mt-6 space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField label="Visit Type" name="visitType" value={visitType} onChange={(event) => setVisitType(event.target.value)} required disabled={emergencyCheckIn}>
                    <option>New Visit</option>
                    <option>Follow-up Visit</option>
                    <option>Emergency Visit</option>
                  </SelectField>
                  <SelectField label="Priority" name="priority" value={priority} onChange={(event) => setPriority(event.target.value)} required disabled={emergencyCheckIn}>
                    <option>Normal</option>
                    <option>Urgent</option>
                    <option>Emergency</option>
                  </SelectField>
                  <SelectField label="Assign to Department" name="departmentId" value={assignedDepartmentId} onChange={(event) => setDepartmentId(event.target.value)} required disabled={isEmergencyVisit}>
                    <option value="">{loadingDepartments ? 'Loading departments…' : 'Select destination department'}</option>
                    {departments.map((department) => (
                      <option key={department._id} value={department._id}>{department.name}</option>
                    ))}
                  </SelectField>
                </div>
                {isEmergencyVisit && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                    {emergencyRoom
                      ? 'Emergency visits are routed directly to the Emergency Room queue for immediate assessment.'
                      : 'An active Emergency Room queue is not configured. This emergency visit cannot be registered until the destination is available.'}
                  </p>
                )}
                <div className="flex justify-end">
                  <button type="submit" disabled={submitting || loadingPatient || loadingDepartments || !assignedDepartmentId || (isEmergencyVisit && !emergencyRoom)} className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
                    {submitting ? 'Registering…' : 'Register Visit'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  );
}
