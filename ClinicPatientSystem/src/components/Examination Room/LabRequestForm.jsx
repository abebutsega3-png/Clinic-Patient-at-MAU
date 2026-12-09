import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FlaskConical,
  Printer,
  Send,
} from 'lucide-react';
import { labTestCategories } from './LabTestCatalog.js';

const emptyTests = () => Object.fromEntries(
  labTestCategories.map((category) => [category.name, []]),
);
const toDateInputValue = (date = new Date()) => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
};
const normalizeTestIdentifier = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const officialResultOrder = ['xl:order-1', 'xl:order-4', 'xl:order-2', 'xl:order-5', 'xl:order-3', 'xl:order-6'];
const matchesCatalogTest = (request, code, name) => {
  const identifiers = [request?.testCode, request?.testName].map(normalizeTestIdentifier);
  return identifiers.includes(normalizeTestIdentifier(code))
    || identifiers.includes(normalizeTestIdentifier(name));
};

function LabRequestForm({
  patient,
  requestBy,
  technicianName = '',
  requests = [],
  onSubmit,
  onOpenQueue,
  onUpdateProcessing,
  onSaveResults,
  onApproveResults,
  canProcessResults = false,
  initialTab = 'form',
  hideResultsTabs = false,
  collectSampleLabel = 'Collect Sample',
  submitting = false,
  error = '',
  notice = '',
}) {
  const [selectedTests, setSelectedTests] = useState(emptyTests);
  const [clinicalNote, setClinicalNote] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [activeResultsTab, setActiveResultsTab] = useState('results');
  const [resultDraftsByVisit, setResultDraftsByVisit] = useState({});
  const [reportDatesByVisit, setReportDatesByVisit] = useState({});
  const [technicianNotesByVisit, setTechnicianNotesByVisit] = useState({});
  const [technicianSignaturesByVisit, setTechnicianSignaturesByVisit] = useState({});
  const [todayInput] = useState(toDateInputValue);

  const selectedCount = Object.values(selectedTests).reduce((count, items) => count + items.length, 0);

  const toggleTest = (categoryName, code) => {
    setSelectedTests((current) => {
      const currentItems = current[categoryName] || [];
      return {
        ...current,
        [categoryName]: currentItems.includes(code)
          ? currentItems.filter((item) => item !== code)
          : [...currentItems, code],
      };
    });
  };

  const toggleCategory = (categoryName, codes, checked) => {
    setSelectedTests((current) => ({
      ...current,
      [categoryName]: checked ? codes : [],
    }));
  };

  const toggleLftPanel = (checked) => {
    const category = labTestCategories.find((item) => item.name === 'V. Blood chemistry');
    const lftCodes = category?.items
      .filter(([code]) => ['SGOT', 'SGPT', 'BILIRUBIN_TOTAL', 'BILIRUBIN_DIRECT', 'TOTAL_PROTEIN', 'ALK_PHOS'].includes(code))
      .map(([code]) => code) || [];
    setSelectedTests((current) => {
      const currentItems = current['V. Blood chemistry'] || [];
      return {
        ...current,
        'V. Blood chemistry': checked
          ? [...new Set([...currentItems, ...lftCodes])]
          : currentItems.filter((code) => !lftCodes.includes(code)),
      };
    });
  };

  const clearForm = () => {
    setSelectedTests(emptyTests());
    setClinicalNote('');
    setUrgent(false);
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    if (!patient) return;
    const tests = labTestCategories.flatMap((category) => category.items
      .filter(([code]) => selectedTests[category.name]?.includes(code))
      .map(([testCode, testName]) => ({ testCode, testName, category: category.name })));
    if (!tests.length) return;
    const saved = await onSubmit?.({ tests, clinicalNote, priority: urgent ? 'urgent' : 'normal' });
    if (saved) clearForm();
  };

  const requestGroups = useMemo(() => Object.values(requests.reduce((groups, request) => {
    const key = request.visitId || request.patientId || request.patientName;
    if (!groups[key]) groups[key] = { ...request, tests: [] };
    groups[key].tests.push(request);
    return groups;
  }, {})).sort((left, right) => new Date(right.visitDate || 0) - new Date(left.visitDate || 0)), [requests]);
  const selectedRequest = requestGroups.find((group) => group.visitId === selectedVisitId) || requestGroups[0];
  const selectedVisitKey = selectedRequest?.visitId || '';
  const getRequestedTest = (code, name) => (
    selectedRequest?.tests.find((test) => matchesCatalogTest(test, code, name))
  );
  const unlistedRequestedTests = (selectedRequest?.tests || []).filter((test) => (
    !labTestCategories.some((category) => category.items.some(([code, name]) => (
      matchesCatalogTest(test, code, name)
    )))
  ));
  const savedResultDrafts = Object.fromEntries((selectedRequest?.tests || []).map((test) => [
    test.testCode || test.testName,
    {
      result: test.result || '',
      unit: test.unit || '',
      referenceRange: test.referenceRange || '',
      flag: test.flag || '',
    },
  ]));
  const resultDrafts = resultDraftsByVisit[selectedVisitKey] || savedResultDrafts;
  const dateOfReport = reportDatesByVisit[selectedVisitKey]
    || (selectedRequest?.labDateOfReport ? toDateInputValue(selectedRequest.labDateOfReport) : todayInput);
  const technicianNotes = technicianNotesByVisit[selectedVisitKey]
    ?? selectedRequest?.labTechnicianNotes
    ?? '';
  const technicianSignature = technicianSignaturesByVisit[selectedVisitKey]
    ?? selectedRequest?.labTechnicianSignature
    ?? '';

  const updateResultDraft = (testCode, field, value) => {
    setResultDraftsByVisit((current) => ({
      ...current,
      [selectedVisitKey]: {
        ...(current[selectedVisitKey] || savedResultDrafts),
        [testCode]: {
          ...(current[selectedVisitKey]?.[testCode] || savedResultDrafts[testCode]),
          [field]: value,
        },
      },
    }));
  };
  const calculateFlag = (draft) => {
    if (!String(draft.result ?? '').trim()) return draft.flag || '—';
    const value = Number(draft.result);
    const range = String(draft.referenceRange ?? '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!Number.isFinite(value) || !range) return draft.flag || '—';
    const low = Number(range[1]);
    const high = Number(range[2]);
    return value < low ? 'LOW' : value > high ? 'HIGH' : 'NORMAL';
  };

  const latestRequest = requestGroups[0];
  const patientName = patient?.name || patient?.patientName || '';
  const mrn = patient?.cardNumber || patient?.patientId || '—';
  const age = patient?.age ?? '—';
  const sex = patient?.sex || patient?.gender || '—';
  const displayDate = patient?.visitDate
    ? new Date(patient.visitDate).toLocaleDateString()
    : '—';
  const labStatus = selectedRequest?.labStatus || selectedRequest?.status || 'Pending';
  const workflowSteps = ['Pending', 'Sample Collected', 'In Progress', 'Results Ready', 'Reviewed'];
  const workflowStep = workflowSteps.indexOf(labStatus);
  const canEditResults = canProcessResults && ['In Progress', 'Results Ready'].includes(labStatus);
  const requestingClinician = selectedRequest?.labRequestedBy
    || selectedRequest?.requestingRoom
    || selectedRequest?.department
    || requestBy
    || '—';
  const clinicianVerified = Boolean(
    selectedRequest?.labRequestedBy
    || selectedRequest?.labRequestNumber
    || selectedRequest?.requestNumber,
  );
  const clinicianVerificationLabel = selectedRequest?.labRequestedBy
    ? 'Clinician on record'
    : clinicianVerified
      ? 'Order recorded'
      : 'Verification pending';
  const saveResults = () => {
    if (!selectedRequest || !onSaveResults) return;
    const results = selectedRequest.tests.map((test) => ({
      testCode: test.testCode || test.testName,
      ...resultDrafts[test.testCode || test.testName],
      flag: calculateFlag(resultDrafts[test.testCode || test.testName] || {}),
    }));
    void onSaveResults({
      visitId: selectedRequest.visitId,
      results,
      dateOfReport,
      technicianNotes,
      technicianSignature,
    });
  };
  const formatFormDate = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  };

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 text-slate-900">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .lab-request-print, .lab-request-print *, .lab-result-print, .lab-result-print * { visibility: visible !important; }
          .lab-request-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; padding: 8mm !important; box-shadow: none !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .lab-result-print { display: block !important; position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; padding: 8mm !important; box-shadow: none !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .lab-request-screen-only, .lab-result-screen-only { display: none !important; }
          @page { size: landscape; margin: 8mm; }
        }
      `}</style>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#102b56] md:text-2xl">
            {initialTab === 'results' ? 'Official MAU Laboratory Form' : 'Laboratory Request Form'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {initialTab === 'results' ? 'Enter laboratory findings and return verified results to the requesting room.' : 'MAU Clinic · Examination Room'}
          </p>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section className="flex w-full min-w-0 flex-col gap-5">
        {initialTab === 'results' ? (
          <div className={`flex border-b border-slate-200 ${hideResultsTabs ? 'hidden' : ''}`} role="tablist" aria-label="Laboratory results">
            <button
              type="button"
              role="tab"
              aria-selected={activeResultsTab === 'requests'}
              onClick={() => setActiveResultsTab('requests')}
              className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${activeResultsTab === 'requests' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              Current Requests <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{requestGroups.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeResultsTab === 'results'}
              onClick={() => setActiveResultsTab('results')}
              className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${activeResultsTab === 'results' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              Lab Result
            </button>
          </div>
        ) : (
          <div className="flex border-b border-slate-200">
            <span className="border-b-2 border-blue-700 px-4 py-3 text-sm font-semibold text-blue-800">
              Request Form
            </span>
          </div>
        )}
        <div className="min-w-0 space-y-3">
          {initialTab !== 'results' && <>
          <form onSubmit={submitRequest} className="space-y-3">
            {!patient && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                <span>Call a patient into Current Consultation before submitting a request.</span>
                <button type="button" onClick={onOpenQueue} className="rounded-md bg-blue-700 px-3 py-1.5 font-semibold text-white transition hover:bg-blue-800">
                  Open Patient Queue
                </button>
              </div>
            )}
            <article className="overflow-hidden rounded-xl border border-amber-800/50 bg-[#e8c94e] shadow-lg">
            <div className="lab-request-print min-w-0 bg-[#e8c94e] p-5 font-serif text-[#332b1b] sm:p-7 lg:p-8">
            <header className="mb-4 border-b border-amber-900/40 pb-4 text-center leading-tight">
              <p className="text-lg font-bold tracking-wide sm:text-xl">MEKDELA AMBA UNIVERSITY</p>
              <h2 className="mt-1 text-xl font-bold uppercase underline underline-offset-2 sm:text-2xl">Laboratory Request Form</h2>
            </header>

            <>
                <div className="grid grid-cols-1 gap-3 border-b border-amber-900/50 pb-4 text-sm leading-6 sm:grid-cols-[minmax(0,1fr)_160px]">
                  <div className="grid grid-cols-4 items-end gap-x-3 gap-y-2">
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Name</strong> <span className="ml-1">{patientName || '____________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Age</strong> <span className="ml-1">{age === '—' ? '____' : age}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Sex</strong> <span className="ml-1">{sex === '—' ? '____' : sex}</span></p>
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Request By</strong> <span className="ml-1">{requestBy || '____________'}</span></p>
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Record No.</strong> <span className="ml-1">{mrn === '—' ? '____________' : mrn}</span></p>
                    <p className="col-span-4 border-b border-amber-900/60"><strong>Sign</strong> <span className="ml-1">________________________</span></p>
                  </div>
                  <div className="grid grid-cols-1 gap-y-1 sm:content-start">
                    <p className="border-b border-amber-900/60"><strong>Tel.</strong> <span className="ml-1">{patient?.telephone || patient?.phoneNumber || '________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Po.Box</strong> <span className="ml-1">{patient?.poBox || patient?.pobox || '________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Date</strong> <span className="ml-1">{displayDate === '—' ? '________' : displayDate}</span></p>
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-5 pt-5 sm:grid-cols-3">
                  {[[labTestCategories[0], labTestCategories[1]], [labTestCategories[2], labTestCategories[3]], [labTestCategories[4], labTestCategories[5]]].map((column, columnIndex) => (
                    <div key={columnIndex} className="min-w-0 space-y-5">
                      {column.map((category) => {
                        const selected = selectedTests[category.name] || [];
                        const categoryCodes = category.items.map(([code]) => code);
                        const allSelected = categoryCodes.every((code) => selected.includes(code));
                        const lftCodes = ['SGOT', 'SGPT', 'BILIRUBIN_TOTAL', 'BILIRUBIN_DIRECT', 'TOTAL_PROTEIN', 'ALK_PHOS'];
                        const lftSelected = lftCodes.every((code) => selected.includes(code));
                        return (
                          <fieldset key={category.name} className="min-w-0 border-t border-amber-900/35 pt-2">
                            <legend className="mb-1 text-sm font-bold uppercase underline underline-offset-2">{category.name}</legend>
                            <label className="lab-request-screen-only mb-1 flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                              <input
                                type="checkbox"
                                checked={allSelected}
                                onChange={(event) => toggleCategory(category.name, categoryCodes, event.target.checked)}
                                className="h-4 w-4 accent-amber-800"
                              />
                              Select all
                            </label>
                            {category.name === 'V. Blood chemistry' && (
                              <label className="lab-request-screen-only mb-1 flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                                <input
                                  type="checkbox"
                                  checked={lftSelected}
                                  onChange={(event) => toggleLftPanel(event.target.checked)}
                                  className="h-4 w-4 accent-amber-800"
                                />
                                LFT panel
                              </label>
                            )}
                            <div className="space-y-0.5">
                              {category.items.map(([code, testName]) => {
                                if (code === 'RBS') return null;
                                if (code === 'FBS') {
                                  const rbs = category.items.find(([itemCode]) => itemCode === 'RBS');
                                  return (
                                    <div key="FBS-RBS" className="flex min-h-8 items-end gap-2 text-sm leading-6">
                                      {[['FBS', testName], rbs].filter(Boolean).map(([itemCode, itemName]) => (
                                        <label key={itemCode} className="flex min-w-0 flex-1 cursor-pointer items-end gap-1">
                                          <input
                                            type="checkbox"
                                            checked={selected.includes(itemCode)}
                                            onChange={() => toggleTest(category.name, itemCode)}
                                            className="mb-0.5 h-4 w-4 shrink-0 accent-amber-800"
                                          />
                                          <span>{itemName}</span>
                                          <span aria-hidden="true" className="mb-0.5 min-w-3 flex-1 border-b border-amber-900/60" />
                                        </label>
                                      ))}
                                    </div>
                                  );
                                }
                                return (
                                  <div key={code}>
                                    {code === 'SGOT' && <p className="py-1 text-center text-xs font-bold uppercase">LFT</p>}
                                    <label className="flex min-h-8 cursor-pointer items-end gap-2 text-sm leading-6">
                                      <input
                                        type="checkbox"
                                        checked={selected.includes(code)}
                                        onChange={() => toggleTest(category.name, code)}
                                        className="mb-0.5 h-4 w-4 shrink-0 accent-amber-800"
                                      />
                                      <span className="shrink-0">{testName}</span>
                                      <span aria-hidden="true" className="mb-0.5 min-w-3 flex-1 border-b border-amber-900/60" />
                                    </label>
                                  </div>
                                );
                              })}
                            </div>
                          </fieldset>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <footer className="mt-5 grid grid-cols-2 gap-4 border-t border-amber-900/35 pt-4 text-sm leading-6">
                  <p>Tested: ____________________<br />Signature of Lab Tech: ____________________</p>
                  <p>Date of Report: ____________________<br />Approved By: _____________</p>
                </footer>
            </>
            </div>
            </article>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm">
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-sm font-bold text-rose-800 transition hover:bg-rose-100">
                <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} className="h-4 w-4 accent-rose-700" />
                <AlertTriangle size={16} /> Urgent (STAT)
              </label>
              <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{selectedCount} test(s) selected</p>
            </div>

            <label className="block rounded-lg border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-700 shadow-sm">
              Clinical Note to Lab
              <textarea
                value={clinicalNote}
                onChange={(event) => setClinicalNote(event.target.value)}
                rows="2"
                maxLength={1000}
                placeholder="Clinical indication or note for the laboratory"
                className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-normal transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
              <button type="button" onClick={clearForm} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-50">Clear</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-white px-4 py-2 text-sm font-bold text-amber-900 transition hover:bg-amber-50">
                <Printer size={14} /> Print
              </button>
              <button type="submit" disabled={!patient || !selectedCount || submitting} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Send size={14} /> {submitting ? 'Sending…' : 'Send to Laboratory'}
              </button>
            </div>
          </form>
          </>}

          {initialTab === 'results' && activeResultsTab === 'requests' && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex min-h-12 items-center justify-between gap-2 bg-[#0b4e9a] px-4 text-white">
              <h2 className="flex items-center gap-2 text-base font-bold"><FlaskConical size={18} /> Current Requests</h2>
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">{requestGroups.length}</span>
            </div>
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
              {requestGroups.map((request) => {
                const status = request.labStatus || request.status || 'Pending';
                return (
                  <button
                    key={request.visitId || request.patientId}
                    type="button"
                    onClick={() => {
                      setSelectedVisitId(request.visitId);
                      setActiveResultsTab('results');
                    }}
                    aria-pressed={request.visitId === selectedRequest?.visitId}
                    className={`w-full px-3 py-2.5 text-left hover:bg-blue-50 ${request.visitId === selectedRequest?.visitId ? 'bg-blue-50' : ''}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <strong className="truncate text-xs text-[#102b56]">{request.patientName || patientName || 'Patient'}</strong>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${status === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : status === 'Results Ready' ? 'bg-teal-100 text-teal-800' : status === 'In Progress' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-900'}`}>{status}</span>
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-500">
                      {request.labRequestNumber || 'Request'} · MRN {request.mrn || request.patientId || '—'} · {request.tests.length} test(s)
                    </span>
                  </button>
                );
              })}
              {!requestGroups.length && <p className="p-5 text-center text-sm text-slate-500">No laboratory requests are recorded today.</p>}
            </div>
          </section>}
        </div>

        {initialTab === 'results' && activeResultsTab === 'results' && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex min-h-11 items-center justify-between gap-3 bg-[#0b4e9a] px-4 text-white">
            <h2 className="flex items-center gap-2 text-sm font-bold"><FlaskConical size={18} /> Lab Result</h2>
            {selectedRequest && <span className="rounded bg-white/15 px-2 py-1 text-xs font-semibold">{selectedRequest.labRequestNumber || 'Lab Request'}</span>}
          </div>
          {selectedRequest ? (
            <div className="space-y-4 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#102b56]">{selectedRequest.patientName || patientName || 'Patient'}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    MRN: {selectedRequest.mrn || selectedRequest.patientId || '—'} · {selectedRequest.visitDate ? new Date(selectedRequest.visitDate).toLocaleString() : displayDate}
                  </p>
                  {selectedRequest.clinicalNote && <p className="mt-1 text-xs text-slate-600">Clinical note: {selectedRequest.clinicalNote}</p>}
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${labStatus === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : labStatus === 'Results Ready' ? 'bg-teal-100 text-teal-800' : labStatus === 'In Progress' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-900'}`}>{labStatus}</span>
              </div>

              <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Laboratory request progress">
                {workflowSteps.map((step, index) => (
                  <li key={step} className={`flex items-center gap-1.5 rounded-md px-2 py-2 text-[10px] font-semibold ${workflowStep >= index ? 'bg-blue-50 text-blue-800' : 'bg-slate-50 text-slate-400'}`}>
                    {workflowStep > index ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                    <span>{step}</span>
                  </li>
                ))}
              </ol>

              {canProcessResults && labStatus === 'Sample Collected' && (
                <div className="lab-request-screen-only flex flex-wrap gap-2">
                  <button type="button" disabled={submitting} onClick={() => onUpdateProcessing?.({ visitId: selectedRequest.visitId, action: 'start-processing' })} className="rounded-md bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                    Start Processing
                  </button>
                </div>
              )}

              <article className="lab-result-print overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <header className="grid gap-3 border-b border-slate-200 bg-white px-4 py-4 sm:grid-cols-[minmax(0,1fr)_170px]">
                  <div className="flex flex-col items-center justify-center text-center">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-800">Mekdela Amba University</p>
                    <h3 className="mt-1 text-base font-extrabold uppercase text-slate-900 underline decoration-teal-700 underline-offset-4 sm:text-lg">Laboratory Request Form</h3>
                  </div>
                  <div className="space-y-1 self-center text-[10px] text-slate-600">
                    <p className="border-b border-slate-300 pb-1"><strong>Tel.</strong> {selectedRequest.telephone || selectedRequest.phoneNumber || patient?.telephone || patient?.phoneNumber || '—'}</p>
                    <p className="border-b border-slate-300 pb-1"><strong>Po. Box</strong> {selectedRequest.poBox || patient?.poBox || '—'}</p>
                    <p><strong>Date</strong> {formatFormDate(selectedRequest.labRequestedAt || selectedRequest.visitDate)}</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                    <span className="text-[10px] font-semibold text-slate-500">MAU Student Clinic · Laboratory Services</span>
                    <span className={`rounded-full px-3 py-1 text-[10px] font-bold ${labStatus === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-teal-100 text-teal-800'}`}>{labStatus}</span>
                  </div>
                </header>

                <div className="space-y-4 p-3 sm:p-5">
                  <div className="grid gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
                    <p className="xl:col-span-2"><strong>Name:</strong> {selectedRequest.patientName || patientName || '—'}</p>
                    <p><strong>Age:</strong> {selectedRequest.age ?? age}</p>
                    <p><strong>Sex:</strong> {selectedRequest.gender || sex}</p>
                    <p className="xl:col-span-2"><strong>Request By:</strong> {requestingClinician}</p>
                    <p className="xl:col-span-2"><strong>Record No. / MRN:</strong> {selectedRequest.mrn || selectedRequest.patientId || mrn}</p>
                    <div className="flex flex-wrap items-center gap-2 xl:col-span-2">
                      <strong>Sign:</strong>
                      <span className="font-semibold text-slate-700">{selectedRequest.labRequestedBy || '—'}</span>
                      <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${clinicianVerified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {clinicianVerificationLabel}
                      </span>
                    </div>
                    <p><strong>Request No.:</strong> {selectedRequest.labRequestNumber || selectedRequest.requestNumber || '—'}</p>
                  </div>

                  <p className="lab-result-screen-only flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] text-blue-900">
                    <FlaskConical size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Ordered tests are checked. Enter results only beside the checked items; submitting sends the lab result to {selectedRequest.requestingRoom || selectedRequest.department || 'the requesting room'}.
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {labTestCategories.map((category, index) => (
                      <fieldset key={category.name} className={`break-inside-avoid overflow-hidden rounded-lg border border-slate-200 ${officialResultOrder[index]}`}>
                        <legend className="sr-only">{category.name}</legend>
                        <h4 className="border-b border-teal-100 bg-teal-50 px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-teal-900">{category.name}</h4>
                        <div className="space-y-2 p-2">
                          {category.items.map(([code, testName]) => {
                            const requestedTest = getRequestedTest(code, testName);
                            const resultCode = requestedTest?.testCode || requestedTest?.testName || code;
                            const draft = requestedTest
                              ? resultDrafts[resultCode] || { result: '', unit: '', referenceRange: '', flag: '' }
                              : null;
                            return (
                              <div key={code}>
                                {code === 'SGOT' && <p className="px-1 pt-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-500">LFT</p>}
                                <div className={`rounded-md border p-2 ${requestedTest ? 'border-teal-200 bg-teal-50/60' : 'border-slate-100 bg-white'}`}>
                                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(84px,0.9fr)] items-center gap-2">
                                    <label className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-slate-800">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(requestedTest)}
                                        disabled
                                        readOnly
                                        aria-label={`${testName} ${requestedTest ? 'ordered' : 'not ordered'}`}
                                        className="h-3.5 w-3.5 accent-teal-700"
                                      />
                                      <span>{testName}</span>
                                    </label>
                                    {requestedTest ? (
                                      <input
                                        aria-label={`${testName} result`}
                                        value={draft.result || ''}
                                        disabled={!canEditResults}
                                        onChange={(event) => updateResultDraft(resultCode, 'result', event.target.value)}
                                        placeholder={code === 'DIFF' ? 'N / L / M / E' : 'Result'}
                                        className="w-full min-w-0 rounded border border-teal-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                      />
                                    ) : (
                                      <span aria-hidden="true" className="h-5 border-b border-slate-200" />
                                    )}
                                  </div>
                                  {requestedTest && (
                                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                                      <label className="text-[9px] font-semibold text-slate-500">
                                        Unit
                                        <input
                                          aria-label={`${testName} unit`}
                                          value={draft.unit || ''}
                                          disabled={!canEditResults}
                                          onChange={(event) => updateResultDraft(resultCode, 'unit', event.target.value)}
                                          placeholder="Unit"
                                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                        />
                                      </label>
                                      <label className="col-span-2 text-[9px] font-semibold text-slate-500">
                                        Reference range
                                        <input
                                          aria-label={`${testName} reference range`}
                                          value={draft.referenceRange || ''}
                                          disabled={!canEditResults}
                                          onChange={(event) => updateResultDraft(resultCode, 'referenceRange', event.target.value)}
                                          placeholder="Reference range"
                                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                        />
                                      </label>
                                      <span className={`col-span-2 justify-self-end rounded px-2 py-0.5 text-[9px] font-bold ${['HIGH', 'LOW', 'ABNORMAL'].includes(calculateFlag(draft)) ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>
                                        {calculateFlag(draft)}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </fieldset>
                    ))}
                    {unlistedRequestedTests.length > 0 && (
                      <fieldset className="break-inside-avoid overflow-hidden rounded-lg border border-slate-200">
                        <legend className="sr-only">Other ordered tests</legend>
                        <h4 className="border-b border-teal-100 bg-teal-50 px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-teal-900">Other Ordered Tests</h4>
                        <div className="space-y-2 p-2">
                          {unlistedRequestedTests.map((test) => {
                            const code = test.testCode || test.testName;
                            const draft = resultDrafts[code] || { result: '', unit: '', referenceRange: '', flag: '' };
                            return (
                              <div key={code} className="rounded-md border border-teal-200 bg-teal-50/60 p-2">
                                <p className="text-[11px] font-semibold text-slate-800">{test.testName || code} <span className="text-[9px] text-teal-800">· Ordered</span></p>
                                <div className="mt-2 grid grid-cols-2 gap-1.5">
                                  {['result', 'unit', 'referenceRange'].map((field) => (
                                    <label key={field} className={`text-[9px] font-semibold capitalize text-slate-500 ${field === 'referenceRange' ? 'col-span-2' : ''}`}>
                                      {field === 'referenceRange' ? 'Reference range' : field}
                                      <input
                                        aria-label={`${test.testName || code} ${field}`}
                                        value={draft[field] || ''}
                                        disabled={!canEditResults}
                                        onChange={(event) => updateResultDraft(code, field, event.target.value)}
                                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal disabled:bg-slate-100"
                                      />
                                    </label>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}
                  </div>

                  <label className="lab-result-screen-only block text-xs font-semibold text-slate-700">
                    Laboratory note
                    <textarea
                      value={technicianNotes}
                      onChange={(event) => setTechnicianNotesByVisit((current) => ({
                        ...current,
                        [selectedVisitKey]: event.target.value,
                      }))}
                      disabled={!canProcessResults}
                      maxLength={1000}
                      rows={2}
                      placeholder="Sample quality or other laboratory remarks"
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-50"
                    />
                  </label>

                  <footer className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-[11px] font-bold text-slate-700">
                      Tested
                      <input
                        value={selectedRequest.labTestedBy || technicianName || '—'}
                        readOnly
                        aria-label="Tested by laboratory technologist"
                        className="mt-1 block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal text-slate-700"
                      />
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Signature of Lab. Tech.
                      <input
                        value={technicianSignature}
                        onChange={(event) => setTechnicianSignaturesByVisit((current) => ({
                          ...current,
                          [selectedVisitKey]: event.target.value,
                        }))}
                        disabled={!canEditResults}
                        maxLength={120}
                        className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-normal disabled:bg-slate-50"
                        placeholder="Technologist signature"
                      />
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Date of Report
                      <input
                        type="date"
                        value={dateOfReport}
                        disabled={!canEditResults}
                        onChange={(event) => setReportDatesByVisit((current) => ({ ...current, [selectedVisitKey]: event.target.value }))}
                        className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-normal disabled:bg-slate-50"
                      />
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Approved By
                      <input
                        value={selectedRequest.labApprovedBy || (labStatus === 'Reviewed' ? 'Verified' : 'Pending approval')}
                        readOnly
                        className="mt-1 block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal text-slate-700"
                      />
                    </label>
                    <div className="lab-result-screen-only flex flex-wrap items-center justify-between gap-2 sm:col-span-2 xl:col-span-4">
                      <p className="text-[10px] text-slate-500">Results return to {selectedRequest.requestingRoom || selectedRequest.department || 'the requesting room'}; clinical folder and patient card notes are not changed.</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50">
                          <Printer size={14} aria-hidden="true" /> Print Form
                        </button>
                        {canProcessResults && labStatus === 'Pending' && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => onUpdateProcessing?.({ visitId: selectedRequest.visitId, action: 'collect-sample' })}
                            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            <FlaskConical size={14} aria-hidden="true" /> {collectSampleLabel}
                          </button>
                        )}
                        {canEditResults && (
                          <button
                            type="button"
                            disabled={submitting || selectedRequest.tests.some((test) => !(resultDrafts[test.testCode || test.testName]?.result || '').trim())}
                            onClick={saveResults}
                            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Send size={14} aria-hidden="true" /> {submitting ? 'Sending…' : 'Save & Send Result'}
                          </button>
                        )}
                        {canProcessResults && labStatus === 'Results Ready' && (
                          <button type="button" disabled={submitting} onClick={() => onApproveResults?.(selectedRequest.visitId)} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                            <ClipboardCheck size={14} aria-hidden="true" /> Approve Results
                          </button>
                        )}
                      </div>
                    </div>
                  </footer>
                  {labStatus === 'Reviewed' && <p className="lab-result-screen-only flex items-center gap-2 rounded-md bg-emerald-50 p-3 text-xs font-semibold text-emerald-800"><Check size={15} /> Results approved on {selectedRequest.labApprovedAt ? new Date(selectedRequest.labApprovedAt).toLocaleString() : '—'}.</p>}
                </div>
              </article>
            </div>
          ) : (
            <div className="p-10 text-center text-sm text-slate-500">
              <FlaskConical className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 font-semibold">No laboratory request selected</p>
              <p className="mt-1 text-xs">Submit a laboratory request or choose an existing request to view its status.</p>
            </div>
          )}
          {latestRequest && <p className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">Latest request: <strong>{latestRequest.patientName || patientName || 'patient'}</strong></p>}
        </section>}
      </section>
    </div>
  );
}

export default LabRequestForm;
