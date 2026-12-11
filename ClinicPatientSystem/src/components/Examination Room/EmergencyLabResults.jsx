import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, Printer, X } from 'lucide-react';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

export default function EmergencyLabResults({
  records = [],
  loading = false,
  acknowledgingVisitId = '',
  onAcknowledge,
  onSendToPrescription,
  onSendToReferral,
  onSendToFolderCard,
}) {
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const selected = records.find((record) => record.visitId === selectedVisitId) || null;

  return (
    <section className="space-y-4">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .emergency-lab-result-print, .emergency-lab-result-print * { visibility: visible !important; }
          .emergency-lab-result-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; margin: 0 !important; border: 0 !important; box-shadow: none !important; }
          .emergency-lab-result-screen-only { display: none !important; }
          @page { margin: 12mm; }
        }
      `}</style>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#102f5e]">Completed Laboratory Results</h2>
          <p className="mt-1 text-sm text-slate-500">Read-only results sent to the Emergency Room.</p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedVisitId('')}
          className="emergency-lab-result-screen-only rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Close Preview
        </button>
      </header>

      {loading && <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">Loading laboratory results…</p>}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {records.length ? (
          <ul className="divide-y divide-slate-100">
            {records.map((record) => (
              <li key={record.visitId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{record.patientName || 'Patient'}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {record.requestNumber || record.visitNumber || 'Laboratory request'} · {record.patientId || 'No patient ID'} · {formatDate(record.dateOfReport || record.visitDate)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
                      Lab status: {record.status || 'Results Ready'}
                    </span>
                    {record.acknowledgedAt && (
                      <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        Clinician acknowledged
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedVisitId(record.visitId)}
                    className="rounded-lg border border-blue-700 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-50"
                  >
                    View Result
                  </button>
                  {!record.acknowledgedAt && (
                    <button
                      type="button"
                      disabled={acknowledgingVisitId === record.visitId}
                      onClick={() => onAcknowledge?.(record.visitId)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-50"
                    >
                      <ClipboardCheck size={14} aria-hidden="true" />
                      {acknowledgingVisitId === record.visitId ? 'Saving…' : 'Acknowledge'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : !loading ? (
          <p className="p-8 text-center text-sm text-slate-500">No completed laboratory results have been received by the Emergency Room.</p>
        ) : null}
      </div>

      {selected && (
        <article className="emergency-lab-result-print overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-teal-800">Mekdela Amba University · Emergency Room</p>
              <h3 className="mt-1 text-lg font-extrabold text-slate-900">Laboratory Result</h3>
              <p className="mt-1 text-sm text-slate-600">{selected.requestNumber || selected.visitNumber || 'Laboratory request'}</p>
            </div>
          </header>

          <div className="space-y-5 p-5">
            <dl className="grid gap-3 rounded-lg border border-slate-200 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-xs font-semibold text-slate-500">Patient</dt><dd className="mt-1 font-semibold text-slate-900">{selected.patientName || '—'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Patient ID / Card No.</dt><dd className="mt-1 text-slate-800">{selected.patientId || '—'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Age / Sex</dt><dd className="mt-1 text-slate-800">{selected.age ?? '—'} / {selected.sex || '—'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Date of report</dt><dd className="mt-1 text-slate-800">{formatDate(selected.dateOfReport || selected.visitDate)}</dd></div>
            </dl>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-[#081b33] text-xs font-bold uppercase text-white">
                  <tr>
                    <th className="px-4 py-3">Test</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3">Reference range</th>
                    <th className="px-4 py-3">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selected.tests.map((test, index) => (
                    <tr key={`${test.testCode || test.testName}-${index}`}>
                      <td className="px-4 py-3 font-medium text-slate-800">{test.testName || test.testCode || 'Laboratory test'}</td>
                      <td className="whitespace-pre-wrap px-4 py-3 text-slate-900">{test.result || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{test.unit || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{test.referenceRange || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{test.flag || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selected.technicianNotes && (
              <p className="whitespace-pre-wrap rounded-lg border border-slate-200 p-4 text-sm">
                <strong>Laboratory note:</strong> {selected.technicianNotes}
              </p>
            )}

            <dl className="grid gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs font-semibold text-slate-500">Tested by</dt><dd className="mt-1 text-slate-800">{selected.testedBy || '—'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Approved by</dt><dd className="mt-1 text-slate-800">{selected.approvedBy || '—'}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold text-slate-500">Laboratory technician signature</dt>
                <dd className="mt-1 text-slate-800">
                  {String(selected.technicianSignature || '').startsWith('data:image/')
                    ? <img src={selected.technicianSignature} alt="Laboratory technician signature" className="h-12 max-w-48 object-contain object-left" />
                    : selected.technicianSignature || '—'}
                </dd>
              </div>
            </dl>

            <footer className="emergency-lab-result-screen-only flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              {selected.acknowledgedAt ? (
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <CheckCircle2 size={17} aria-hidden="true" />
                  Acknowledged by {selected.acknowledgedBy || 'clinician'} on {formatDate(selected.acknowledgedAt)}
                </p>
              ) : (
                <button
                  type="button"
                  disabled={acknowledgingVisitId === selected.visitId}
                  onClick={() => onAcknowledge?.(selected.visitId)}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-50"
                >
                  <ClipboardCheck size={16} aria-hidden="true" />
                  {acknowledgingVisitId === selected.visitId ? 'Saving…' : 'Acknowledge / Mark Reviewed'}
                </button>
              )}
              <p className="text-xs text-slate-500">Submitted laboratory values are read-only; no edit or delete action is available.</p>
            </footer>
            <div className="emergency-lab-result-screen-only -mx-5 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-5 py-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50"
              >
                <Printer size={15} aria-hidden="true" /> Print
              </button>
              <button
                type="button"
                onClick={() => onSendToPrescription?.(selected)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 py-2 text-sm font-bold text-violet-800 hover:bg-violet-100"
              >
                Send to Prescription Order
              </button>
              <button
                type="button"
                onClick={() => onSendToReferral?.(selected)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-800 hover:bg-blue-100"
              >
                Send to Referral
              </button>
              <button
                type="button"
                onClick={() => onSendToFolderCard?.(selected)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                Send to Folder and Card
              </button>
              <button
                type="button"
                onClick={() => setSelectedVisitId('')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X size={15} aria-hidden="true" /> Close
              </button>
            </div>
          </div>
        </article>
      )}
    </section>
  );
}
