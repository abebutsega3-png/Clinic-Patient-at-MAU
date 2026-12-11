import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  FlaskConical,
  Printer,
  RefreshCw,
  Send,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import { labTestCategories } from '../Examination Room/LabTestCatalog.js';
import { useAuth } from '../context/AuthContext.jsx';
import LaboratoryNavbar from './laboratorynavbar.jsx';
import LaboratorySidebar from './laboratorysidbar.jsx';
import { loadLaboratorySettings } from './laboratorySettingsApi.js';
import { readLaboratorySettings } from './laboratorySettingsStorage.js';

const activeStatuses = ['Received', 'Sample Collected', 'In Progress', 'Results Ready'];
const editableStatuses = activeStatuses;
const statusSteps = ['Received', 'Sample Collected', 'In Progress', 'Results Ready', 'Reviewed'];
const labFormCategoryColumns = [[0, 1], [2, 3], [4, 5]];

function AutoGrowingTextarea({ value, onChange, ...props }) {
  const textareaRef = useRef(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      {...props}
      ref={textareaRef}
      rows={1}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function TechnicianSignaturePad({ value, onChange, disabled }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const [mode, setMode] = useState(() => (
    value?.startsWith('data:image/png;base64,') || !value ? 'draw' : 'type'
  ));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'draw') return undefined;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!value?.startsWith('data:image/png;base64,')) return undefined;

    let active = true;
    const image = new Image();
    image.onload = () => {
      if (active) context.drawImage(image, 0, 0, canvas.width, canvas.height);
    };
    image.src = value;
    return () => { active = false; };
  }, [mode, value]);

  const canvasPoint = (event) => {
    const canvas = canvasRef.current;
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
      y: (event.clientY - bounds.top) * (canvas.height / bounds.height),
    };
  };

  const startDrawing = (event) => {
    if (disabled) return;
    event.preventDefault();
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    const point = canvasPoint(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
    context.strokeStyle = '#332b1b';
    context.lineWidth = 2.5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    drawingRef.current = true;
    canvas.setPointerCapture(event.pointerId);
  };

  const continueDrawing = (event) => {
    if (!drawingRef.current) return;
    const context = canvasRef.current.getContext('2d');
    const point = canvasPoint(event);
    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const finishDrawing = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    onChange(canvasRef.current.toDataURL('image/png'));
  };

  const clearSignature = () => {
    if (mode === 'draw') {
      const canvas = canvasRef.current;
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  const changeMode = (nextMode) => {
    setMode(nextMode);
    onChange('');
  };

  return (
    <div className="mt-1 min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2 font-sans text-[10px] font-normal">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled || mode === 'draw'}
            onClick={() => changeMode('draw')}
            className="text-amber-900 underline underline-offset-2 disabled:cursor-default disabled:no-underline disabled:opacity-70"
          >
            Draw by hand
          </button>
          <button
            type="button"
            disabled={disabled || mode === 'type'}
            onClick={() => changeMode('type')}
            className="text-amber-900 underline underline-offset-2 disabled:cursor-default disabled:no-underline disabled:opacity-70"
          >
            Type instead
          </button>
        </div>
        <button
          type="button"
          disabled={disabled || !value}
          onClick={clearSignature}
          className="font-bold text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Clear
        </button>
      </div>
      {mode === 'draw' ? (
        <div className="relative border-b border-amber-900/70">
          <canvas
            ref={canvasRef}
            width={720}
            height={120}
            aria-label="Draw laboratory technician signature"
            onPointerDown={startDrawing}
            onPointerMove={continueDrawing}
            onPointerUp={finishDrawing}
            onPointerCancel={finishDrawing}
            className={`block h-16 w-full touch-none ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-crosshair'}`}
          />
          {!value && (
            <span className="pointer-events-none absolute bottom-1 left-1 font-sans text-[10px] font-normal text-amber-900/45">
              Sign here with mouse or touch
            </span>
          )}
        </div>
      ) : (
        <input
          value={value?.startsWith('data:image/png;base64,') ? '' : value}
          maxLength={120}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Type signature"
          className="block min-h-8 w-full border-0 border-b border-amber-900/70 bg-transparent px-1 py-1 font-serif text-sm font-normal outline-none placeholder:font-sans placeholder:text-[10px] placeholder:text-amber-900/60 focus:border-amber-950 disabled:opacity-70"
        />
      )}
    </div>
  );
}

const clinicDateInput = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const normalizeIdentifier = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const matchesTest = (request, code, name) => {
  const identifiers = [request?.testCode, request?.testName].map(normalizeIdentifier);
  return identifiers.includes(normalizeIdentifier(code))
    || identifiers.includes(normalizeIdentifier(name));
};

const getVisitId = (visit) => String(visit?._id || visit?.id || '');

const shapeRequests = (visits) => visits.flatMap((visit) => {
  const examination = visit?.examination || {};
  const patient = visit?.patientRecordId || visit?.patient || {};
  const visitId = getVisitId(visit);
  const requestingRoom = visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : visit?.department || 'Examination Room';
  const metadata = {
    visitId,
    patientName: patient.fullName || visit?.patientName || '',
    patientId: String(visit?.patientId || ''),
    mrn: patient.cardNumber || visit?.patientId || '—',
    age: patient.age ?? null,
    gender: patient.sex || '',
    telephone: patient.phoneNumber || '',
    poBox: patient.poBox || '',
    visitDate: visit?.visitDate || '',
    department: visit?.department || '',
    requestingRoom,
    labRequestNumber: examination.labRequestNumber || '',
    labStatus: examination.labStatus || 'Pending',
    labRequestedBy: examination.labRequestedBy || '',
    labRequestedAt: examination.labRequestedAt || null,
    labTestedBy: examination.labTestedBy || '',
    labTechnicianSignature: examination.labTechnicianSignature || '',
    labDateOfReport: examination.labDateOfReport || null,
    labResultReadyAt: examination.labResultReadyAt || null,
    labApprovedBy: examination.labApprovedBy || '',
    labApprovedByDraft: examination.labApprovedByDraft || '',
    priority: String(visit?.priority || '').toLowerCase() === 'urgent' || visit?.emergency
      ? 'urgent'
      : 'routine',
  };

  return (Array.isArray(examination.labRequests) ? examination.labRequests : []).map((request) => ({
    testCode: request.testCode || '',
    testName: request.testName || request.testCode || 'Unspecified test',
    category: request.category || '',
    orderedByClinician: request.orderedByClinician !== false,
    result: request.result || '',
    unit: request.unit || '',
    referenceRange: request.referenceRange || '',
    flag: request.flag || '',
    status: request.status || examination.labStatus || 'Pending',
    ...metadata,
  }));
});

const navigationPaths = {
  Dashboard: '/laboratory-room',
  'Lab Requests': '/laboratory-room/requests',
  'In Progress': '/laboratory-room/in-progress',
  'Completed Results': '/laboratory-room/logbook',
  'Lab Report': '/laboratory-room/report',
  Settings: '/laboratory-room/settings',
};

function LaboratoryInProgress() {
  const { token, user, expireSession } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [labSettings, setLabSettings] = useState(readLaboratorySettings);
  const [requests, setRequests] = useState([]);
  const [activeVisitId, setActiveVisitId] = useState('');
  const [resultDraftsByVisit, setResultDraftsByVisit] = useState({});
  const [footerDraftsByVisit, setFooterDraftsByVisit] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const apiRequest = useCallback(async (path, options = {}) => {
    const response = await fetch(`/api/examination${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const result = await response.json().catch(() => null);
    if (response.status === 401) expireSession();
    if (!response.ok || !result?.success) {
      throw new Error(result?.message || `Request failed (${response.status}).`);
    }
    return result.data;
  }, [expireSession, token]);

  useEffect(() => {
    let active = true;
    void loadLaboratorySettings(token).then((result) => {
      if (active) setLabSettings(result.settings);
    });
    return () => {
      active = false;
    };
  }, [token]);

  const loadRequests = useCallback(async (showLoading = false) => {
    if (!token) return;
    if (showLoading) setLoading(true);
    try {
      const visits = await apiRequest('/lab-requests');
      setRequests(shapeRequests(Array.isArray(visits) ? visits : []));
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load laboratory samples.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    void loadRequests();
    if (!token) return undefined;

    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => { void loadRequests(); };
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    const timer = window.setInterval(refresh, 30000);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('lab:request:updated', refresh);
    socket.on('lab:result:submitted', refresh);

    return () => {
      window.clearInterval(timer);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('lab:request:updated', refresh);
      socket.off('lab:result:submitted', refresh);
      socket.disconnect();
    };
  }, [loadRequests, token]);

  const sampleGroups = useMemo(() => {
    const groups = new Map();
    requests.forEach((request) => {
      if (!activeStatuses.includes(request.labStatus)) return;
      const group = groups.get(request.visitId) || { ...request, tests: [] };
      group.tests.push(request);
      groups.set(request.visitId, group);
    });
    return [...groups.values()].sort((left, right) => (
      new Date(right.labRequestedAt || right.visitDate || 0)
      - new Date(left.labRequestedAt || left.visitDate || 0)
    ));
  }, [requests]);

  const activeSample = sampleGroups.find((sample) => sample.visitId === activeVisitId)
    || sampleGroups[0]
    || null;
  const sampleKey = activeSample?.visitId || '';
  const savedResultDrafts = Object.fromEntries((activeSample?.tests || []).map((test) => [
    test.testCode || test.testName,
    {
      result: test.result || '',
      unit: test.unit || '',
      referenceRange: test.referenceRange || '',
      flag: test.flag || '',
    },
  ]));
  const resultDrafts = resultDraftsByVisit[sampleKey] || savedResultDrafts;
  const savedFooter = {
    testedBy: activeSample?.labTestedBy
      || (editableStatuses.includes(activeSample?.labStatus) ? labSettings.defaultTestedBy : '')
      || user?.name
      || user?.username
      || '',
    technicianSignature: activeSample?.labTechnicianSignature || '',
    dateOfReport: activeSample?.labDateOfReport
      ? clinicDateInput(activeSample.labDateOfReport)
      : clinicDateInput(),
    approvedBy: activeSample?.labApprovedByDraft || (
      activeSample?.labStatus === 'Reviewed' ? activeSample.labApprovedBy : ''
    ),
  };
  const footerDraft = footerDraftsByVisit[sampleKey] || savedFooter;
  const technicianName = user?.name || user?.username || 'Laboratory Technician';
  const canEditResults = Boolean(activeSample && editableStatuses.includes(activeSample.labStatus));
  const hasAtLeastOneResult = Object.values(resultDrafts).some((draft) => (
    String(draft?.result || '').trim()
  ));

  const updateResult = (testCode, field, value) => {
    setResultDraftsByVisit((current) => ({
      ...current,
      [sampleKey]: {
        ...(current[sampleKey] || savedResultDrafts),
        [testCode]: {
          ...(current[sampleKey]?.[testCode] || savedResultDrafts[testCode] || {}),
          [field]: value,
        },
      },
    }));
  };

  const updateFooter = (field, value) => {
    setFooterDraftsByVisit((current) => ({
      ...current,
      [sampleKey]: {
        ...(current[sampleKey] || savedFooter),
        [field]: value,
      },
    }));
  };

  const submitResults = async () => {
    if (!activeSample) return;
    if (!hasAtLeastOneResult) {
      setError('Enter at least one test result before submitting.');
      return;
    }
    if (!footerDraft.testedBy.trim() || !footerDraft.technicianSignature.trim()) {
      setError('Complete Tested and Signature of Lab. Tech. before submitting.');
      return;
    }
    if (
      labSettings.requireConfirmationBeforeSending
      && !window.confirm(`Submit these laboratory results to ${activeSample.requestingRoom || 'the requesting room'}? Submitted results will be read-only.`)
    ) return;

    const results = activeSample.tests.map((test) => {
      const testCode = test.testCode || test.testName;
      return { testCode, ...resultDrafts[testCode] };
    });
    const additionalResults = labTestCategories.flatMap((category) => category.items.flatMap(([testCode, testName]) => {
      const alreadyStored = activeSample.tests.some((test) => matchesTest(test, testCode, testName));
      const draft = resultDrafts[testCode];
      if (alreadyStored || !String(draft?.result || '').trim()) return [];
      return [{
        testCode,
        testName,
        category: category.name,
        ...draft,
        addedByLab: true,
      }];
    }));

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const statusActions = activeSample.labStatus === 'Received'
        ? ['collect-sample', 'start-processing']
        : activeSample.labStatus === 'Sample Collected'
          ? ['start-processing']
          : [];
      for (const action of statusActions) {
        await apiRequest(`/visits/${encodeURIComponent(activeSample.visitId)}/lab-status`, {
          method: 'PATCH',
          body: JSON.stringify({ action }),
        });
      }
      await apiRequest(`/visits/${encodeURIComponent(activeSample.visitId)}/lab-results`, {
        method: 'PUT',
        body: JSON.stringify({
          results: [...results, ...additionalResults],
          dateOfReport: footerDraft.dateOfReport,
          testedBy: footerDraft.testedBy,
          technicianSignature: footerDraft.technicianSignature,
          approvedBy: footerDraft.approvedBy,
        }),
      });
      navigate('/laboratory-room/logbook', {
        state: {
          submittedSuccess: true,
          submittedRequestNo: activeSample.labRequestNumber,
          requestingRoom: activeSample.requestingRoom,
        },
      });
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const approveResults = async () => {
    if (!activeSample) return;
    if (
      labSettings.requireConfirmationBeforeSending
      && !window.confirm('Approve and return these laboratory results to the requesting room?')
    ) return;

    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/visits/${encodeURIComponent(activeSample.visitId)}/lab-results/approve`, {
        method: 'POST',
      });
      setNotice('Results approved and returned to the requesting workflow.');
      await loadRequests();
    } catch (approveError) {
      setError(approveError.message || 'Unable to approve laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const navigateTo = (page) => {
    setSidebarOpen(false);
    navigate(navigationPaths[page] || navigationPaths.Dashboard);
  };

  const renderTest = (code, testName) => {
    const orderedTest = activeSample?.tests.find((test) => (
      test.orderedByClinician !== false && matchesTest(test, code, testName)
    ));
    const resultCode = orderedTest?.testCode || orderedTest?.testName || code;
    const draft = resultDrafts[resultCode] || { result: '', unit: '', referenceRange: '', flag: '' };

    return (
      <div key={code} className={`grid min-w-0 grid-cols-[minmax(100px,0.42fr)_minmax(0,1fr)] items-center gap-2 rounded px-1 py-1 ${orderedTest ? 'bg-amber-900/10' : ''}`}>
        <label className={`flex min-w-0 items-center gap-1.5 text-xs ${orderedTest ? 'font-bold text-[#332b1b]' : 'text-slate-500'}`}>
          <input
            type="checkbox"
            checked={Boolean(orderedTest)}
            disabled
            readOnly
            aria-label={`${testName} ${orderedTest ? 'ordered' : 'not ordered'}`}
            className="h-3 w-3 shrink-0 accent-amber-800 disabled:opacity-100"
          />
          <span>{testName}</span>
        </label>
        <div className="flex min-w-0 items-center gap-1">
          <AutoGrowingTextarea
            aria-label={`${testName} result`}
            value={draft.result || ''}
            maxLength={2000}
            disabled={!canEditResults}
            onChange={(value) => updateResult(resultCode, 'result', value)}
            placeholder="Result..."
            className={`min-h-8 min-w-0 flex-1 resize-none overflow-hidden whitespace-pre-wrap break-words border-0 border-b bg-transparent px-1.5 py-1 font-serif text-[12pt] leading-5 text-slate-900 outline-none placeholder:font-sans placeholder:text-xs placeholder:text-amber-900/55 hover:bg-white/30 focus:bg-white/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${orderedTest ? 'border-amber-900/70 font-medium focus:border-amber-950' : 'border-amber-900/45'}`}
          />
        </div>
      </div>
    );
  };

  const requestingRoomLabel = activeSample?.requestingRoom || 'requesting room';

  return (
    <div className="min-h-screen bg-slate-50">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close Laboratory Room navigation"
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <LaboratorySidebar
        activePage="In Progress"
        isOpen={sidebarOpen}
        onNavigate={navigateTo}
      />
      <div className="min-h-screen lg:pl-64">
        <LaboratoryNavbar
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onNavigate={navigateTo}
        />
        <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6 lg:p-8">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">In Progress / Sample Processing</h1>
              <p className="mt-1 text-sm text-slate-500">Enter results directly on the official MAU laboratory form.</p>
              <p className="mt-1 text-xs text-slate-500">{technicianName} · MAU Student Clinic</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${liveConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                <span className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {liveConnected ? 'Live updates connected' : 'Auto-refresh enabled'}
              </span>
              <button
                type="button"
                onClick={() => void loadRequests(true)}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </button>
            </div>
          </header>

          <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
            <strong>Protected records:</strong> student Individual Folder and Patient Card notes are not opened or changed here. Patient and clinician order details are read-only.
          </div>
          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

          {loading && !requests.length ? (
            <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading active samples…</p>
          ) : !sampleGroups.length ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              <FlaskConical className="mx-auto mb-3 text-slate-300" size={30} aria-hidden="true" />
              No received or processing samples are waiting for laboratory work.
            </div>
          ) : (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(240px,0.65fr)_minmax(0,1.35fr)]">
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                  <h2 className="text-sm font-bold text-slate-900">Active Samples</h2>
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800">{sampleGroups.length}</span>
                </header>
                <div className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                  {sampleGroups.map((sample) => (
                    <button
                      key={sample.visitId}
                      type="button"
                      onClick={() => setActiveVisitId(sample.visitId)}
                      aria-pressed={sample.visitId === sampleKey}
                      className={`w-full px-4 py-3 text-left transition hover:bg-blue-50 ${sample.visitId === sampleKey ? 'bg-blue-50' : ''}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <strong className="truncate text-sm text-slate-900">{sample.patientName || 'Student'}</strong>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${sample.labStatus === 'Results Ready' ? 'bg-violet-100 text-violet-800' : sample.labStatus === 'In Progress' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-900'}`}>
                          {sample.labStatus}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {sample.labRequestNumber || 'Lab Request'} · MRN {sample.mrn} · {sample.tests.length} test(s)
                      </span>
                      <span className="mt-1 block truncate text-[10px] text-slate-600">
                        {sample.tests.map((test) => test.testName).join(', ')}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {activeSample && (
                <section className="mx-auto w-full min-w-0 max-w-4xl space-y-3">
                  <ol className="grid grid-cols-3 gap-1 text-[10px] font-semibold sm:grid-cols-5" aria-label="Laboratory workflow status">
                    {statusSteps.map((step) => {
                      const completed = statusSteps.indexOf(activeSample.labStatus) >= statusSteps.indexOf(step);
                      return (
                        <li key={step} className={`flex items-center justify-center gap-1 rounded px-1 py-1.5 text-center ${completed ? 'bg-blue-100 text-blue-900' : 'bg-slate-100 text-slate-400'}`}>
                          {completed ? <CheckCircle2 size={12} aria-hidden="true" /> : <Clock3 size={12} aria-hidden="true" />}
                          {step}
                        </li>
                      );
                    })}
                  </ol>

                  <article className="overflow-hidden rounded-xl border border-amber-800/50 bg-[#e8c94e] shadow-lg">
                    <div className="lab-in-progress-print bg-[#e8c94e] p-4 font-serif text-[#332b1b] sm:p-5">
                      <header className="mb-2 grid grid-cols-1 items-end gap-1 border-b border-amber-900/40 pb-2 leading-tight sm:grid-cols-[minmax(0,1fr)_2fr_minmax(0,1fr)]">
                        <div className="text-[9px] leading-3">
                          <p><strong>Tel.</strong> {activeSample.telephone || '—'}</p>
                          <p><strong>P.O. Box</strong> {activeSample.poBox || '—'}</p>
                        </div>
                        <div className="text-center">
                          <p className="text-sm font-bold tracking-wide sm:text-base">MEKDELA AMBA UNIVERSITY</p>
                          <h2 className="mt-0.5 text-sm font-bold uppercase underline underline-offset-2 sm:text-base">Laboratory Request Form</h2>
                        </div>
                        <p className="text-right text-[10px]"><strong>Date:</strong> {formatDate(activeSample.labRequestedAt || activeSample.visitDate)}</p>
                      </header>

                      <div className="mb-2 grid gap-x-3 gap-y-0.5 border-b border-amber-900/50 pb-2 text-[10px] leading-4 sm:grid-cols-4">
                        <p><strong>Name:</strong> {activeSample.patientName || '—'}</p>
                        <p><strong>Age:</strong> {activeSample.age ?? '—'}</p>
                        <p><strong>Sex:</strong> {activeSample.gender || '—'}</p>
                        <p><strong>Record No.:</strong> {activeSample.mrn || '—'}</p>
                        <p><strong>Requesting Room:</strong> {activeSample.requestingRoom}</p>
                        <p><strong>Request By:</strong> {activeSample.labRequestedBy || '—'}</p>
                        <p><strong>Request No.:</strong> {activeSample.labRequestNumber || '—'}</p>
                      </div>

                      <div className="grid min-w-0 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
                        {labFormCategoryColumns.map((categoryIndexes, columnIndex) => (
                          <div key={columnIndex} className="min-w-0 space-y-2">
                            {categoryIndexes.map((categoryIndex) => {
                              const category = labTestCategories[categoryIndex];
                              return (
                                <fieldset key={category.name} className="min-w-0 border-t border-amber-900/35 pt-1">
                                  <legend className="mb-1 text-[10px] font-bold uppercase underline underline-offset-2">{category.name}</legend>
                                  <div className="space-y-0.5">
                                    {category.items.map(([code, testName]) => renderTest(code, testName))}
                                  </div>
                                </fieldset>
                              );
                            })}
                          </div>
                        ))}
                      </div>

                      {activeSample.tests.some((test) => !labTestCategories.some((category) => (
                        category.items.some(([code, name]) => matchesTest(test, code, name))
                      ))) && (
                        <fieldset className="mt-3 border-t border-amber-900/35 pt-2">
                          <legend className="mb-1 text-xs font-bold uppercase underline underline-offset-2">Other requested tests</legend>
                          <div className="space-y-0.5">
                            {activeSample.tests
                              .filter((test) => !labTestCategories.some((category) => (
                                category.items.some(([code, name]) => matchesTest(test, code, name))
                              )))
                              .map((test) => renderTest(test.testCode || test.testName, test.testName || test.testCode || 'Unspecified test'))}
                          </div>
                        </fieldset>
                      )}

                      <footer className="mt-4 grid gap-2 border-t border-amber-900/35 pt-3 text-xs leading-5 sm:grid-cols-2">
                        <label className="font-bold">
                          Tested
                          <input
                            value={footerDraft.testedBy}
                            maxLength={120}
                            disabled={!canEditResults}
                            onChange={(event) => updateFooter('testedBy', event.target.value)}
                            className="mt-1 block min-h-8 w-full border-0 border-b border-amber-900/70 bg-transparent px-1 py-1 font-serif text-sm font-normal outline-none focus:border-amber-950 disabled:opacity-70"
                          />
                        </label>
                        <label className="font-bold">
                          Signature of Lab. Tech.
                          <TechnicianSignaturePad
                            key={sampleKey}
                            value={footerDraft.technicianSignature}
                            disabled={!canEditResults}
                            onChange={(value) => updateFooter('technicianSignature', value)}
                          />
                        </label>
                        <label className="font-bold">
                          Date of Report
                          <input
                            type="date"
                            value={footerDraft.dateOfReport}
                            disabled={!canEditResults}
                            onChange={(event) => updateFooter('dateOfReport', event.target.value)}
                            className="mt-1 block min-h-8 w-full border-0 border-b border-amber-900/70 bg-transparent px-1 py-1 font-sans text-xs font-normal outline-none focus:border-amber-950 disabled:opacity-70"
                          />
                        </label>
                        <label className="font-bold">
                          {labSettings.approvedByLabel || 'Approved By'}
                          <input
                            value={footerDraft.approvedBy}
                            maxLength={120}
                            disabled={!canEditResults}
                            onChange={(event) => updateFooter('approvedBy', event.target.value)}
                            placeholder="Authorized approver"
                            className="mt-1 block min-h-8 w-full border-0 border-b border-amber-900/70 bg-transparent px-1 py-1 font-serif text-sm font-normal outline-none placeholder:font-sans placeholder:text-[10px] placeholder:text-amber-900/60 focus:border-amber-950 disabled:opacity-70"
                          />
                        </label>
                      </footer>
                    </div>
                  </article>

                  <div className="lab-in-progress-screen-only flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">
                      Ordered tests and patient details are locked. Results send to {requestingRoomLabel}.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-50"
                      >
                        <Printer size={14} aria-hidden="true" /> Print Form
                      </button>
                      {canEditResults && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void submitResults()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Send size={14} aria-hidden="true" />
                          {saving ? 'Submitting…' : 'Submit & Send Result'}
                        </button>
                      )}
                      {activeSample.labStatus === 'Results Ready' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void approveResults()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          <CheckCircle2 size={14} aria-hidden="true" /> Approve Results
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}
        </main>
      </div>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .lab-in-progress-print, .lab-in-progress-print * { visibility: visible !important; }
          .lab-in-progress-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; padding: 8mm !important; box-shadow: none !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .lab-in-progress-screen-only { display: none !important; }
          @page { size: landscape; margin: 8mm; }
        }
      `}</style>
    </div>
  );
}

export default LaboratoryInProgress;
