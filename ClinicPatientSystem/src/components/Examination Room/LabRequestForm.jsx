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
  onAcknowledgeResults,
  onSendToPrescription,
  onSendToReferral,
  onSendToFolderCard,
  canProcessResults = false,
  readOnlyResults = false,
  initialTab = 'form',
  officialResultForm = false,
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
  const [activeResultsTab, setActiveResultsTab] = useState(
    initialTab === 'request-preview'
      ? 'request'
      : initialTab === 'results'
        ? 'requests'
        : 'results',
  );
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
  const requestPreview = initialTab === 'request-preview';
  const resultEntryForm = officialResultForm
    && initialTab === 'results'
    && activeResultsTab === 'results';
  const officialPaper = requestPreview || resultEntryForm;
  const resultsMode = initialTab === 'results' || requestPreview;
  const showRequestForm = initialTab === 'form'
    || (requestPreview && activeResultsTab === 'request')
    || resultEntryForm;
  const showResultsTabs = requestPreview || !hideResultsTabs;
  const isTestSelected = (categoryName, code, name) => (
    officialPaper
      ? Boolean(getRequestedTest(code, name))
      : (selectedTests[categoryName] || []).includes(code)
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
  const resultDrafts = readOnlyResults
    ? savedResultDrafts
    : resultDraftsByVisit[selectedVisitKey] || savedResultDrafts;
  const dateOfReport = readOnlyResults
    ? selectedRequest?.labDateOfReport || ''
    : reportDatesByVisit[selectedVisitKey]
      || (selectedRequest?.labDateOfReport ? toDateInputValue(selectedRequest.labDateOfReport) : todayInput);
  const technicianNotes = readOnlyResults
    ? selectedRequest?.labTechnicianNotes || ''
    : technicianNotesByVisit[selectedVisitKey]
      ?? selectedRequest?.labTechnicianNotes
      ?? '';
  const technicianSignature = readOnlyResults
    ? selectedRequest?.labTechnicianSignature || ''
    : technicianSignaturesByVisit[selectedVisitKey]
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
    const chosenFlag = String(draft.flag || '').toUpperCase();
    if (['NORMAL', 'ABNORMAL', 'HIGH', 'LOW'].includes(chosenFlag)) return chosenFlag;
    if (!String(draft.result ?? '').trim()) return draft.flag || '—';
    const value = Number(draft.result);
    const range = String(draft.referenceRange ?? '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!Number.isFinite(value) || !range) return draft.flag || '—';
    const low = Number(range[1]);
    const high = Number(range[2]);
    return value < low ? 'LOW' : value > high ? 'HIGH' : 'NORMAL';
  };

  const latestRequest = requestGroups[0];
  const patientName = patient?.name || patient?.patientName || selectedRequest?.patientName || '';
  const mrn = patient?.cardNumber || patient?.patientId || selectedRequest?.mrn || selectedRequest?.patientId || '—';
  const age = patient?.age ?? selectedRequest?.age ?? '—';
  const sex = patient?.sex || patient?.gender || selectedRequest?.gender || '—';
  const formDate = patient?.visitDate || selectedRequest?.labRequestedAt || selectedRequest?.visitDate;
  const displayDate = formDate
    ? new Date(formDate).toLocaleDateString()
    : '—';
  const labStatus = selectedRequest?.labStatus || selectedRequest?.status || 'Pending';
  const workflowSteps = ['Pending', 'Received', 'Sample Collected', 'In Progress', 'Results Ready', 'Reviewed'];
  const workflowStep = workflowSteps.indexOf(labStatus);
  const canEditResults = !readOnlyResults
    && canProcessResults
    && ['In Progress', 'Results Ready'].includes(labStatus);
  const returnedResults = (selectedRequest?.tests || []).filter((test) => (
    String(test.result || '').trim()
  ));
  const hasReturnedReport = ['Results Ready', 'Reviewed'].includes(labStatus);
  const requestingClinician = selectedRequest?.labRequestedBy
    || selectedRequest?.requestedBy
    || selectedRequest?.requestBy
    || (!resultEntryForm ? requestBy : '')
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
  const renderOfficialTest = (code, testName) => {
    const requestedTest = getRequestedTest(code, testName);
    const clinicianOrdered = requestedTest
      && requestedTest.orderedByClinician !== false
      && requestedTest.addedByLab !== true;
    const resultCode = requestedTest?.testCode || requestedTest?.testName || code;
    const draft = requestedTest
      ? resultDrafts[resultCode] || { result: '', unit: '', referenceRange: '', flag: '' }
      : null;
    const calculatedFlag = draft
      ? readOnlyResults ? String(draft.flag || '').trim() : calculateFlag(draft)
      : '';

    return (
      <div key={code} className={`flex min-h-6 items-end gap-1 rounded px-0.5 text-xs leading-5 ${resultEntryForm ? 'min-w-0' : ''} ${requestedTest ? 'bg-amber-900/10 font-semibold' : ''}`}>
        <label className="flex min-w-0 shrink-0 items-center gap-1">
          <input
            type="checkbox"
            checked={Boolean(clinicianOrdered)}
            disabled
            readOnly
            aria-label={`${testName} ${clinicianOrdered ? 'ordered' : 'not ordered'}`}
            className="h-3 w-3 shrink-0 accent-amber-800 disabled:opacity-100"
          />
          <span className="whitespace-nowrap">{testName}</span>
        </label>
        {resultEntryForm && requestedTest ? (
          <div className="flex min-w-0 flex-1 items-end gap-1">
            {readOnlyResults ? (
              <>
                <span className="min-w-0 flex-1 break-words border-b border-amber-900/70 px-1 py-0.5 text-xs text-[#332b1b]">
                  {draft.result || ''}
                </span>
                <span className="shrink-0 text-[10px] text-[#332b1b]">{draft.flag || ''}</span>
              </>
            ) : (
              <>
                <input
                  aria-label={`${testName} result`}
                  value={draft.result || ''}
                  disabled={!canEditResults}
                  onChange={(event) => updateResultDraft(resultCode, 'result', event.target.value)}
                  className="min-w-0 flex-1 border-0 border-b border-amber-900/70 bg-transparent px-1 py-0.5 text-xs text-[#332b1b] outline-none focus:border-amber-950 disabled:opacity-70"
                />
                <select
                  aria-label={`${testName} flag`}
                  value={draft.flag || ''}
                  disabled={!canEditResults}
                  onChange={(event) => updateResultDraft(resultCode, 'flag', event.target.value)}
                  className="w-[76px] border-0 border-b border-amber-900/70 bg-transparent px-0.5 py-0.5 text-[10px] text-[#332b1b] outline-none disabled:opacity-70"
                >
                  <option value="">Flag</option>
                  <option value="NORMAL">Normal</option>
                  <option value="ABNORMAL">Abnormal</option>
                  <option value="HIGH">High</option>
                  <option value="LOW">Low</option>
                </select>
              </>
            )}
          </div>
        ) : (
          <span aria-hidden="true" className="mb-1 min-w-3 flex-1 border-b border-amber-900/60" />
        )}
        {resultEntryForm && requestedTest && calculatedFlag && (
          <span className={`mb-1 shrink-0 rounded px-1 text-[9px] font-bold ${['HIGH', 'LOW', 'ABNORMAL'].includes(calculatedFlag) ? 'bg-rose-100 text-rose-900' : 'bg-emerald-100 text-emerald-900'}`}>
            {calculatedFlag}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className={`mx-auto text-slate-900 ${officialPaper ? 'max-w-4xl space-y-3' : 'max-w-[1600px] space-y-5'}`}>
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
          <h1 className={`font-extrabold text-[#102b56] ${officialPaper ? 'text-lg md:text-xl' : 'text-xl md:text-2xl'}`}>
            {resultsMode ? 'Official MAU Laboratory Form' : 'Laboratory Request Form'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {requestPreview
              ? 'Official request received from the requesting room.'
              : resultEntryForm
                ? readOnlyResults
                  ? 'Read-only copy of the exact report submitted by the Laboratory Room.'
                  : 'Enter results only for the clinician-ordered tests. Patient and order details are read-only.'
              : initialTab === 'results'
                ? 'Enter laboratory findings and return verified results to the requesting room.'
                : 'MAU Clinic · Examination Room'}
          </p>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section className={`flex w-full min-w-0 flex-col ${officialPaper ? 'gap-3' : 'gap-5'}`}>
        {resultsMode ? (
          <div className={`flex border-b border-slate-200 ${showResultsTabs ? '' : 'hidden'}`} role="tablist" aria-label="Laboratory request and results">
            {requestPreview ? (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeResultsTab === 'request'}
                  onClick={() => setActiveResultsTab('request')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold transition sm:px-4 sm:py-3 sm:text-sm ${activeResultsTab === 'request' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                >
                  Official Request Form
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeResultsTab === 'results'}
                  onClick={() => setActiveResultsTab('results')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold transition sm:px-4 sm:py-3 sm:text-sm ${activeResultsTab === 'results' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                >
                  Lab Result
                </button>
              </>
            ) : (
              <>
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
              </>
            )}
          </div>
        ) : (
          <div className="flex border-b border-slate-200">
            <span className="border-b-2 border-blue-700 px-4 py-3 text-sm font-semibold text-blue-800">
              Request Form
            </span>
          </div>
        )}
        {resultEntryForm && selectedRequest && !readOnlyResults && (
          <ol className="grid grid-cols-3 gap-1 text-[9px] font-semibold sm:grid-cols-6" aria-label="Laboratory request progress">
            {workflowSteps.map((step, index) => (
              <li key={step} className={`rounded px-1 py-1 text-center ${workflowStep >= index ? 'bg-blue-100 text-blue-900' : 'bg-slate-100 text-slate-400'}`}>
                {step}
              </li>
            ))}
          </ol>
        )}
        <div className="min-w-0 space-y-3">
          {showRequestForm && <>
          <form
            onSubmit={(event) => {
              if (initialTab !== 'form') {
                event.preventDefault();
                return;
              }
              void submitRequest(event);
            }}
            className="space-y-3"
          >
            {initialTab === 'form' && !patient && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                <span>Call a patient into Current Consultation before submitting a request.</span>
                <button type="button" onClick={onOpenQueue} className="rounded-md bg-blue-700 px-3 py-1.5 font-semibold text-white transition hover:bg-blue-800">
                  Open Patient Queue
                </button>
              </div>
            )}
            <article className={`overflow-hidden rounded-xl border border-amber-800/50 bg-[#e8c94e] shadow-lg ${officialPaper ? 'text-xs' : ''}`}>
            <div className={`lab-request-print min-w-0 bg-[#e8c94e] font-serif text-[#332b1b] ${officialPaper ? 'p-4 sm:p-5' : 'p-5 sm:p-7 lg:p-8'}`}>
            <header className={`border-b border-amber-900/40 text-center leading-tight ${officialPaper ? 'mb-3 pb-3' : 'mb-4 pb-4'}`}>
              <p className={`font-bold tracking-wide ${officialPaper ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'}`}>MEKDELA AMBA UNIVERSITY</p>
              <h2 className={`mt-1 font-bold uppercase underline underline-offset-2 ${officialPaper ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'}`}>Laboratory Request Form</h2>
            </header>

            <>
                {officialPaper && selectedRequest && (
                  <div className="mb-3 flex flex-wrap justify-between gap-2 border-b border-amber-900/40 pb-2 text-[11px]">
                    <p><strong>Requesting room:</strong> {selectedRequest.requestingRoom || selectedRequest.department || '—'}</p>
                    <p><strong>Request No.:</strong> {selectedRequest.labRequestNumber || selectedRequest.requestNumber || '—'}</p>
                  </div>
                )}
                <div className={`grid grid-cols-1 border-b border-amber-900/50 ${officialPaper ? 'gap-2 pb-3 text-xs leading-5 sm:grid-cols-[minmax(0,1fr)_140px]' : 'gap-3 pb-4 text-sm leading-6 sm:grid-cols-[minmax(0,1fr)_160px]'}`}>
                  <div className={`grid grid-cols-4 items-end ${officialPaper ? 'gap-x-2 gap-y-1' : 'gap-x-3 gap-y-2'}`}>
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Name</strong> <span className="ml-1">{patientName || '____________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Age</strong> <span className="ml-1">{age === '—' ? '____' : age}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Sex</strong> <span className="ml-1">{sex === '—' ? '____' : sex}</span></p>
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Request By</strong> <span className="ml-1">{requestingClinician === '—' ? '____________' : requestingClinician}</span></p>
                    <p className="col-span-2 border-b border-amber-900/60"><strong>Record No.</strong> <span className="ml-1">{mrn === '—' ? '____________' : mrn}</span></p>
                    <p className="col-span-4 border-b border-amber-900/60"><strong>Sign</strong> <span className="ml-1">{resultEntryForm ? (selectedRequest?.labRequestedBy || '________________________') : '________________________'}</span></p>
                  </div>
                  <div className="grid grid-cols-1 gap-y-1 sm:content-start">
                    <p className="border-b border-amber-900/60"><strong>Tel.</strong> <span className="ml-1">{patient?.telephone || patient?.phoneNumber || selectedRequest?.telephone || selectedRequest?.phoneNumber || '________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Po.Box</strong> <span className="ml-1">{patient?.poBox || patient?.pobox || selectedRequest?.poBox || '________'}</span></p>
                    <p className="border-b border-amber-900/60"><strong>Date</strong> <span className="ml-1">{displayDate === '—' ? '________' : displayDate}</span></p>
                  </div>
                </div>

                <div className={`grid min-w-0 grid-cols-1 sm:grid-cols-3 ${officialPaper ? 'gap-x-4 gap-y-3 pt-3' : 'gap-x-6 gap-y-5 pt-5'}`}>
                  {[[labTestCategories[0], labTestCategories[1]], [labTestCategories[2], labTestCategories[3]], [labTestCategories[4], labTestCategories[5]]].map((column, columnIndex) => (
                    <div key={columnIndex} className={`min-w-0 ${officialPaper ? 'space-y-3' : 'space-y-5'}`}>
                      {column.map((category) => {
                        const selected = selectedTests[category.name] || [];
                        const categoryCodes = category.items.map(([code]) => code);
                        const allSelected = categoryCodes.every((code) => selected.includes(code));
                        const lftCodes = ['SGOT', 'SGPT', 'BILIRUBIN_TOTAL', 'BILIRUBIN_DIRECT', 'TOTAL_PROTEIN', 'ALK_PHOS'];
                        const lftSelected = lftCodes.every((code) => selected.includes(code));
                        return (
                          <fieldset key={category.name} className={`min-w-0 border-t border-amber-900/35 ${officialPaper ? 'pt-1' : 'pt-2'}`}>
                            <legend className={`mb-1 font-bold uppercase underline underline-offset-2 ${officialPaper ? 'text-xs' : 'text-sm'}`}>{category.name}</legend>
                            {!officialPaper && <label className="lab-request-screen-only mb-1 flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                              <input
                                type="checkbox"
                                checked={allSelected}
                                onChange={(event) => toggleCategory(category.name, categoryCodes, event.target.checked)}
                                className="h-4 w-4 accent-amber-800"
                              />
                              Select all
                            </label>}
                            {category.name === 'V. Blood chemistry' && !officialPaper && (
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
                            <div className={officialPaper ? 'space-y-0' : 'space-y-0.5'}>
                              {category.items.map(([code, testName]) => {
                                if (code === 'RBS') return null;
                                if (code === 'FBS') {
                                  const rbs = category.items.find(([itemCode]) => itemCode === 'RBS');
                                  if (officialPaper) {
                                    return (
                                      <div key="FBS-RBS" className="space-y-0">
                                        {renderOfficialTest(code, testName)}
                                        {rbs && renderOfficialTest(rbs[0], rbs[1])}
                                      </div>
                                    );
                                  }
                                  return (
                                    <div key="FBS-RBS" className={`flex items-end ${requestPreview ? 'min-h-6 gap-1 text-xs leading-5' : 'min-h-8 gap-2 text-sm leading-6'}`}>
                                      {[['FBS', testName], rbs].filter(Boolean).map(([itemCode, itemName]) => (
                                        <label key={itemCode} className="flex min-w-0 flex-1 cursor-pointer items-end gap-1">
                                          <input
                                            type="checkbox"
                                            checked={isTestSelected(category.name, itemCode, itemName)}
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
                                if (officialPaper) return renderOfficialTest(code, testName);
                                return (
                                  <div key={code}>
                                    {code === 'SGOT' && <p className="py-1 text-center text-xs font-bold uppercase">LFT</p>}
                                    <label className={`flex cursor-pointer items-end ${requestPreview ? 'min-h-6 gap-1 text-xs leading-5' : 'min-h-8 gap-2 text-sm leading-6'}`}>
                                      <input
                                        type="checkbox"
                                        checked={isTestSelected(category.name, code, testName)}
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

                {officialPaper && unlistedRequestedTests.length > 0 && (
                  <section className={`border-t border-amber-900/35 ${officialPaper ? 'mt-3 pt-2' : 'mt-5 pt-3'}`}>
                    <h3 className="font-bold uppercase underline underline-offset-2">Other requested tests</h3>
                    <ul className="mt-2 space-y-1">
                      {unlistedRequestedTests.map((test, index) => (
                        <li key={`${test.testCode || test.testName}-${index}`}>
                          {resultEntryForm
                            ? renderOfficialTest(test.testCode || test.testName, test.testName || test.testCode || 'Unspecified test')
                            : <div className="flex items-end gap-2">
                              <span aria-hidden="true" className="mb-1 inline-block h-3 w-3 shrink-0 border border-amber-900 bg-amber-900" />
                              <span>{test.testName || test.testCode || 'Unspecified test'}</span>
                              {test.category && <span className="text-xs">({test.category})</span>}
                              <span aria-hidden="true" className="mb-1 min-w-3 flex-1 border-b border-amber-900/60" />
                            </div>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <footer className={`grid grid-cols-2 border-t border-amber-900/35 ${officialPaper ? 'mt-3 gap-3 pt-2 text-xs leading-5' : 'mt-5 gap-4 pt-4 text-sm leading-6'}`}>
                  {resultEntryForm ? (
                    <>
                      <label className="min-w-0 font-bold">
                        Tested
                        {readOnlyResults ? (
                          <span className="mt-1 block min-h-6 w-full border-b border-amber-900/60 px-1 py-0.5 font-normal">
                            {selectedRequest?.labTestedBy || ''}
                          </span>
                        ) : (
                          <input
                            value={technicianName || selectedRequest?.labTestedBy || '—'}
                            readOnly
                            className="mt-1 block w-full min-w-0 border-0 border-b border-amber-900/60 bg-transparent px-1 py-0.5 font-normal outline-none"
                          />
                        )}
                      </label>
                      <label className="min-w-0 font-bold">
                        Signature of Lab. Tech.
                        {String(technicianSignature || '').startsWith('data:image/png;base64,') ? (
                          <img
                            src={technicianSignature}
                            alt="Laboratory technician signature"
                            className="mt-1 block h-8 max-w-full border-b border-amber-900/60 object-contain object-left"
                          />
                        ) : readOnlyResults ? (
                          <span className="mt-1 block min-h-8 w-full border-b border-amber-900/60 px-1 py-0.5 font-normal">
                            {technicianSignature}
                          </span>
                        ) : (
                          <input
                            value={technicianSignature}
                            onChange={(event) => setTechnicianSignaturesByVisit((current) => ({
                              ...current,
                              [selectedVisitKey]: event.target.value,
                            }))}
                            disabled={!canEditResults}
                            maxLength={120}
                            className="mt-1 block w-full min-w-0 border-0 border-b border-amber-900/60 bg-transparent px-1 py-0.5 font-normal outline-none disabled:opacity-70"
                          />
                        )}
                      </label>
                      <label className="min-w-0 font-bold">
                        Date of Report
                        {readOnlyResults ? (
                          <span className="mt-1 block min-h-6 w-full border-b border-amber-900/60 px-1 py-0.5 font-normal">
                            {dateOfReport}
                          </span>
                        ) : (
                          <input
                            type="date"
                            value={dateOfReport}
                            onChange={(event) => setReportDatesByVisit((current) => ({
                              ...current,
                              [selectedVisitKey]: event.target.value,
                            }))}
                            disabled={!canEditResults}
                            className="mt-1 block w-full min-w-0 border-0 border-b border-amber-900/60 bg-transparent px-1 py-0.5 font-normal outline-none disabled:opacity-70"
                          />
                        )}
                      </label>
                      <label className="min-w-0 font-bold">
                        Approved By
                        {readOnlyResults ? (
                          <span className="mt-1 block min-h-6 w-full border-b border-amber-900/60 px-1 py-0.5 font-normal">
                            {selectedRequest?.labApprovedBy || selectedRequest?.labApprovedByDraft || ''}
                          </span>
                        ) : (
                          <input
                            value={selectedRequest?.labApprovedBy || (labStatus === 'Reviewed' ? 'Verified' : 'Pending approval')}
                            readOnly
                            className="mt-1 block w-full min-w-0 border-0 border-b border-amber-900/60 bg-transparent px-1 py-0.5 font-normal outline-none"
                          />
                        )}
                      </label>
                    </>
                  ) : (
                    <>
                      <p>Tested: ____________________<br />Signature of Lab Tech: ____________________</p>
                      <p>Date of Report: ____________________<br />Approved By: _____________</p>
                    </>
                  )}
                </footer>
            </>
            </div>
            </article>

            {officialPaper && (
              <div className="lab-request-screen-only -mx-4 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3">
                {!readOnlyResults && canProcessResults && selectedRequest && labStatus === 'Pending' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onUpdateProcessing?.({ visitId: selectedRequest.visitId, action: 'receive-request' })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    {submitting ? 'Receiving…' : 'Receive Request'}
                  </button>
                )}
                {!readOnlyResults && resultEntryForm && canProcessResults && labStatus === 'Received' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onUpdateProcessing?.({ visitId: selectedRequest.visitId, action: 'collect-sample' })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    <FlaskConical size={14} aria-hidden="true" /> {collectSampleLabel}
                  </button>
                )}
                {!readOnlyResults && resultEntryForm && canProcessResults && labStatus === 'Sample Collected' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onUpdateProcessing?.({ visitId: selectedRequest.visitId, action: 'start-processing' })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    <FlaskConical size={14} aria-hidden="true" /> Start Processing
                  </button>
                )}
                {resultEntryForm && canEditResults && (
                  <button
                    type="button"
                    disabled={submitting || selectedRequest?.tests.some((test) => !(resultDrafts[test.testCode || test.testName]?.result || '').trim())}
                    onClick={saveResults}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send size={14} aria-hidden="true" /> {submitting ? 'Sending…' : 'Submit & Send Result'}
                  </button>
                )}
                {!readOnlyResults && resultEntryForm && canProcessResults && labStatus === 'Results Ready' && (
                  <button type="button" disabled={submitting} onClick={() => onApproveResults?.(selectedRequest.visitId)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    <ClipboardCheck size={14} aria-hidden="true" /> Approve Results
                  </button>
                )}
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-white px-4 py-2 text-sm font-bold text-amber-900 transition hover:bg-amber-50">
                  <Printer size={14} /> Print Official Form
                </button>
                {readOnlyResults && resultEntryForm && selectedRequest && (
                  <>
                    {hasReturnedReport && (
                      selectedRequest.labAcknowledgedAt ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                          <CheckCircle2 size={14} aria-hidden="true" />
                          Acknowledged
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={submitting || !onAcknowledgeResults}
                          onClick={() => onAcknowledgeResults?.(selectedRequest.visitId)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ClipboardCheck size={14} aria-hidden="true" />
                          {submitting ? 'Saving…' : 'Acknowledge'}
                        </button>
                      )
                    )}
                    {hasReturnedReport && (
                      <>
                        <button
                          type="button"
                          onClick={() => onSendToPrescription?.({
                            ...selectedRequest,
                            tests: (selectedRequest.tests || []).map((test) => ({ ...test })),
                          })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800 hover:bg-violet-100"
                        >
                          <Send size={14} aria-hidden="true" /> Send to Prescription Order
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendToReferral?.({
                            ...selectedRequest,
                            tests: (selectedRequest.tests || []).map((test) => ({ ...test })),
                          })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
                        >
                          <Send size={14} aria-hidden="true" /> Send to Referral
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendToFolderCard?.({
                            ...selectedRequest,
                            tests: (selectedRequest.tests || []).map((test) => ({ ...test })),
                          })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-400 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                        >
                          <Send size={14} aria-hidden="true" /> Send to Folder and Card
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveResultsTab('requests')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Close Preview
                    </button>
                  </>
                )}
              </div>
            )}

            {!officialPaper && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm">
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-sm font-bold text-rose-800 transition hover:bg-rose-100">
                <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} className="h-4 w-4 accent-rose-700" />
                <AlertTriangle size={16} /> Urgent (STAT)
              </label>
              <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{selectedCount} test(s) selected</p>
            </div>}

            {!officialPaper && <label className="block rounded-lg border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-700 shadow-sm">
              Clinical Note to Lab
              <textarea
                value={clinicalNote}
                onChange={(event) => setClinicalNote(event.target.value)}
                rows="2"
                maxLength={1000}
                placeholder="Clinical indication or note for the laboratory"
                className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-normal transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </label>}

            {!officialPaper && <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
              <button type="button" onClick={clearForm} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-50">Clear</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-white px-4 py-2 text-sm font-bold text-amber-900 transition hover:bg-amber-50">
                <Printer size={14} /> Print
              </button>
              <button type="submit" disabled={!patient || !selectedCount || submitting} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Send size={14} /> {submitting ? 'Sending…' : 'Send to Laboratory'}
              </button>
            </div>}
          </form>
          </>}

          {initialTab === 'results' && activeResultsTab === 'requests' && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex min-h-12 items-center justify-between gap-2 bg-[#0b4e9a] px-4 text-white">
              <h2 className="flex items-center gap-2 text-base font-bold"><FlaskConical size={18} /> Current Requests</h2>
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">{requestGroups.length}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="w-12 px-3 py-3 text-center">#</th>
                    <th className="px-3 py-3">MRN</th>
                    <th className="px-3 py-3">Patient Name</th>
                    <th className="px-3 py-3">Student ID</th>
                    <th className="px-3 py-3">Result Date</th>
                    <th className="px-3 py-3">Priority</th>
                    <th className="px-3 py-3">Review Status</th>
                    <th className="px-3 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requestGroups.map((request, index) => {
                    const status = request.labStatus || request.status || 'Pending';
                    const reviewStatus = status === 'Reviewed'
                      ? 'Reviewed'
                      : status === 'Results Ready'
                        ? 'Pending Review'
                        : 'Pending';
                    const priority = String(request.priority || 'normal').toLowerCase();
                    return (
                      <tr
                        key={request.visitId || request.patientId}
                        className={`hover:bg-blue-50/60 ${request.visitId === selectedRequest?.visitId ? 'bg-blue-50' : ''}`}
                      >
                        <td className="px-3 py-3 text-center font-semibold text-slate-500">{index + 1}</td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-slate-800">
                          {request.mrn || request.patientId || '—'}
                        </td>
                        <td className="px-3 py-3 font-semibold text-[#102b56]">
                          {request.patientName || 'Patient'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          {request.studentId || '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          {formatFormDate(request.labDateOfReport || request.labResultReadyAt || request.visitDate)}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${priority === 'urgent' || priority === 'stat' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                            {priority === 'stat' ? 'STAT' : priority === 'urgent' ? 'Urgent' : 'Normal'}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${reviewStatus === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                            {reviewStatus}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedVisitId(request.visitId);
                              setActiveResultsTab('results');
                            }}
                            className="inline-flex items-center justify-center rounded-md border border-blue-200 bg-white px-3 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                          >
                            View Result
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!requestGroups.length && (
                    <tr>
                      <td colSpan="8" className="p-5 text-center text-sm text-slate-500">
                        No laboratory requests are recorded today.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>}
        </div>

        {resultsMode && activeResultsTab === 'results' && !resultEntryForm && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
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

              {hasReturnedReport && !officialPaper && (
                <section
                  aria-label="Results received from Laboratory Room"
                  className="overflow-hidden rounded-lg border border-emerald-200 bg-white"
                >
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50 px-3 py-2">
                    <h3 className="text-xs font-bold text-emerald-900">Results Received from Laboratory Room</h3>
                    <span className="text-[10px] font-medium text-emerald-800">
                      Report date: {formatFormDate(selectedRequest.labDateOfReport)}
                    </span>
                  </header>
                  {returnedResults.length ? (
                    <div className="divide-y divide-slate-100">
                      {returnedResults.map((test, index) => {
                        const flag = String(test.flag || '').trim();
                        const abnormal = ['HIGH', 'LOW', 'ABNORMAL'].includes(String(flag).toUpperCase());
                        return (
                          <div
                            key={`${test.testCode || test.testName || 'result'}-${index}`}
                            className="grid gap-1 px-3 py-2 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:items-center"
                          >
                            <span className="font-semibold text-slate-800">{test.testName || test.testCode || 'Laboratory test'}</span>
                            <span className="break-words font-medium text-slate-900">
                              {test.result}{test.unit ? ` ${test.unit}` : ''}
                            </span>
                            <span className={`w-fit rounded px-2 py-0.5 text-[10px] font-bold ${abnormal ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                              {flag}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="px-3 py-3 text-xs text-amber-800">
                      The request is marked {labStatus}, but no test result values were returned. Refresh the page or contact the Laboratory Room.
                    </p>
                  )}
                  <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 bg-slate-50 px-3 py-2 text-[10px] text-slate-600">
                    <span><strong>Tested by:</strong> {selectedRequest.labTestedBy || '—'}</span>
                    <span><strong>Approved by:</strong> {selectedRequest.labApprovedBy || selectedRequest.labApprovedByDraft || ''}</span>
                    <span><strong>Signature:</strong> {String(selectedRequest.labTechnicianSignature || '').startsWith('data:image/png;base64,') ? 'Handwritten signature saved' : selectedRequest.labTechnicianSignature || '—'}</span>
                    {String(selectedRequest.labTechnicianSignature || '').startsWith('data:image/png;base64,') && (
                      <img
                        src={selectedRequest.labTechnicianSignature}
                        alt="Laboratory technician signature"
                        className="h-8 max-w-32 object-contain"
                      />
                    )}
                  </footer>
                </section>
              )}

              {!readOnlyResults && canProcessResults && labStatus === 'Sample Collected' && (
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
                    {readOnlyResults
                      ? 'Read-only copy of the exact results received from the Laboratory Room.'
                      : `Ordered tests are checked. Enter results only beside the checked items; submitting sends the lab result to ${selectedRequest.requestingRoom || selectedRequest.department || 'the requesting room'}.`}
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {labTestCategories.map((category, index) => (
                      <fieldset key={category.name} className={`break-inside-avoid overflow-hidden rounded-lg border border-slate-200 ${officialResultOrder[index]}`}>
                        <legend className="sr-only">{category.name}</legend>
                        <h4 className="border-b border-teal-100 bg-teal-50 px-3 py-2 text-xs font-extrabold uppercase tracking-wide text-teal-900">{category.name}</h4>
                        <div className="space-y-2 p-2">
                          {category.items.map(([code, testName]) => {
                            const requestedTest = getRequestedTest(code, testName);
                            const clinicianOrdered = requestedTest
                              && requestedTest.orderedByClinician !== false
                              && requestedTest.addedByLab !== true;
                            const resultCode = requestedTest?.testCode || requestedTest?.testName || code;
                            const draft = requestedTest
                              ? resultDrafts[resultCode] || { result: '', unit: '', referenceRange: '', flag: '' }
                              : null;
                            const displayedFlag = readOnlyResults
                              ? String(draft?.flag || '').trim()
                              : draft ? calculateFlag(draft) : '';
                            return (
                              <div key={code}>
                                {code === 'SGOT' && <p className="px-1 pt-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-500">LFT</p>}
                                <div className={`rounded-md border p-2 ${requestedTest ? 'border-teal-200 bg-teal-50/60' : 'border-slate-100 bg-white'}`}>
                                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(84px,0.9fr)] items-center gap-2">
                                    <label className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-slate-800">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(clinicianOrdered)}
                                        disabled
                                        readOnly
                                        aria-label={`${testName} ${clinicianOrdered ? 'ordered' : 'not ordered'}`}
                                        className="h-3.5 w-3.5 accent-teal-700"
                                      />
                                      <span>{testName}</span>
                                    </label>
                                    {requestedTest ? (
                                      readOnlyResults ? (
                                        <span className="min-h-6 min-w-0 break-words border-b border-slate-300 px-2 py-1.5 text-[10px] font-medium text-slate-900">
                                          {draft.result || ''}
                                        </span>
                                      ) : (
                                        <input
                                          aria-label={`${testName} result`}
                                          value={draft.result || ''}
                                          disabled={!canEditResults}
                                          onChange={(event) => updateResultDraft(resultCode, 'result', event.target.value)}
                                          placeholder={code === 'DIFF' ? 'N / L / M / E' : 'Result'}
                                          className="w-full min-w-0 rounded border border-teal-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                        />
                                      )
                                    ) : (
                                      <span aria-hidden="true" className="h-5 border-b border-slate-200" />
                                    )}
                                  </div>
                                  {requestedTest && (
                                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                                      <label className="text-[9px] font-semibold text-slate-500">
                                        Unit
                                        {readOnlyResults ? (
                                          <span className="mt-0.5 block min-h-6 border-b border-slate-200 px-2 py-1.5 font-normal text-slate-800">{draft.unit || ''}</span>
                                        ) : (
                                          <input
                                            aria-label={`${testName} unit`}
                                            value={draft.unit || ''}
                                            disabled={!canEditResults}
                                            onChange={(event) => updateResultDraft(resultCode, 'unit', event.target.value)}
                                            placeholder="Unit"
                                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                          />
                                        )}
                                      </label>
                                      <label className="col-span-2 text-[9px] font-semibold text-slate-500">
                                        Reference range
                                        {readOnlyResults ? (
                                          <span className="mt-0.5 block min-h-6 border-b border-slate-200 px-2 py-1.5 font-normal text-slate-800">{draft.referenceRange || ''}</span>
                                        ) : (
                                          <input
                                            aria-label={`${testName} reference range`}
                                            value={draft.referenceRange || ''}
                                            disabled={!canEditResults}
                                            onChange={(event) => updateResultDraft(resultCode, 'referenceRange', event.target.value)}
                                            placeholder="Reference range"
                                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100"
                                          />
                                        )}
                                      </label>
                                      <span className={`col-span-2 justify-self-end rounded px-2 py-0.5 text-[9px] font-bold ${['HIGH', 'LOW', 'ABNORMAL'].includes(String(displayedFlag).toUpperCase()) ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>
                                        {displayedFlag}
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
                                <p className="text-[11px] font-semibold text-slate-800">
                                  {test.testName || code}
                                  <span className="text-[9px] text-teal-800">
                                    {test.addedByLab || test.orderedByClinician === false ? ' · Added by Lab' : ' · Ordered'}
                                  </span>
                                </p>
                                <div className="mt-2 grid grid-cols-2 gap-1.5">
                                  {['result', 'unit', 'referenceRange'].map((field) => (
                                    <label key={field} className={`text-[9px] font-semibold capitalize text-slate-500 ${field === 'referenceRange' ? 'col-span-2' : ''}`}>
                                      {field === 'referenceRange' ? 'Reference range' : field}
                                      {readOnlyResults ? (
                                        <span className="mt-0.5 block min-h-6 border-b border-slate-200 px-2 py-1.5 font-normal text-slate-800">
                                          {draft[field] || ''}
                                        </span>
                                      ) : (
                                        <input
                                          aria-label={`${test.testName || code} ${field}`}
                                          value={draft[field] || ''}
                                          disabled={!canEditResults}
                                          onChange={(event) => updateResultDraft(code, field, event.target.value)}
                                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-normal disabled:bg-slate-100"
                                        />
                                      )}
                                    </label>
                                  ))}
                                  {readOnlyResults && (
                                    <p className="col-span-2 justify-self-end text-[9px] font-bold text-slate-700">
                                      Flag: {String(test.flag || '')}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}
                  </div>

                  {readOnlyResults ? (
                    <div className="block text-xs text-slate-700">
                      <strong>Laboratory note</strong>
                      <p className="mt-1 min-h-5 whitespace-pre-wrap break-words">{technicianNotes}</p>
                    </div>
                  ) : (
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
                  )}

                  <footer className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-[11px] font-bold text-slate-700">
                      Tested
                      {readOnlyResults ? (
                        <span className="mt-1 block min-h-8 border-b border-slate-200 px-3 py-2 text-xs font-normal text-slate-700">
                          {selectedRequest.labTestedBy || ''}
                        </span>
                      ) : (
                        <input
                          value={selectedRequest.labTestedBy || technicianName || '—'}
                          readOnly
                          aria-label="Tested by laboratory technologist"
                          className="mt-1 block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal text-slate-700"
                        />
                      )}
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Signature of Lab. Tech.
                      {String(technicianSignature || '').startsWith('data:image/png;base64,') ? (
                        <img
                          src={technicianSignature}
                          alt="Laboratory technician signature"
                          className="mt-1 block h-10 w-full rounded-md border border-slate-300 object-contain object-left px-3"
                        />
                      ) : readOnlyResults ? (
                        <span className="mt-1 block min-h-10 border-b border-slate-200 px-3 py-2 text-xs font-normal text-slate-700">
                          {technicianSignature}
                        </span>
                      ) : (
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
                      )}
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Date of Report
                      {readOnlyResults ? (
                        <span className="mt-1 block min-h-8 border-b border-slate-200 px-3 py-2 text-xs font-normal text-slate-700">
                          {dateOfReport}
                        </span>
                      ) : (
                        <input
                          type="date"
                          value={dateOfReport}
                          disabled={!canEditResults}
                          onChange={(event) => setReportDatesByVisit((current) => ({ ...current, [selectedVisitKey]: event.target.value }))}
                          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-normal disabled:bg-slate-50"
                        />
                      )}
                    </label>
                    <label className="text-[11px] font-bold text-slate-700">
                      Approved By
                      {readOnlyResults ? (
                        <span className="mt-1 block min-h-8 border-b border-slate-200 px-3 py-2 text-xs font-normal text-slate-700">
                          {selectedRequest.labApprovedBy || selectedRequest.labApprovedByDraft || ''}
                        </span>
                      ) : (
                        <input
                          value={selectedRequest.labApprovedBy || (labStatus === 'Reviewed' ? 'Verified' : 'Pending approval')}
                          readOnly
                          className="mt-1 block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal text-slate-700"
                        />
                      )}
                    </label>
                    <div className="lab-result-screen-only flex flex-wrap items-center justify-between gap-2 sm:col-span-2 xl:col-span-4">
                      <p className="text-[10px] text-slate-500">Results return to {selectedRequest.requestingRoom || selectedRequest.department || 'the requesting room'}; clinical folder and patient card notes are not changed.</p>
                      <div className="flex flex-wrap gap-2">
                        {!readOnlyResults && (
                          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50">
                            <Printer size={14} aria-hidden="true" /> Print Form
                          </button>
                        )}
                        {!readOnlyResults && canProcessResults && ['Pending', 'Received'].includes(labStatus) && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => onUpdateProcessing?.({
                              visitId: selectedRequest.visitId,
                              action: labStatus === 'Pending' ? 'receive-request' : 'collect-sample',
                            })}
                            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            <FlaskConical size={14} aria-hidden="true" />
                            {labStatus === 'Pending' ? 'Receive Request' : collectSampleLabel}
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
                        {!readOnlyResults && canProcessResults && labStatus === 'Results Ready' && (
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
