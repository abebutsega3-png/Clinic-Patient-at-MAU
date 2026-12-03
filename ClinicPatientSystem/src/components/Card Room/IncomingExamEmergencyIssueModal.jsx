import { useState } from 'react';
import { X } from 'lucide-react';

const issueTypes = [
  'Folder missing',
  'Incomplete clinical notes',
  'Main Dx missing',
  'HMIS Dx missing',
];

export default function IncomingExamEmergencyIssueModal({ record, onClose, onSubmit, saving }) {
  const [selected, setSelected] = useState([]);
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');

  if (!record) return null;

  const toggleIssue = (issue) => {
    setSelected((current) =>
      current.includes(issue) ? current.filter((item) => item !== issue) : [...current, issue]
    );
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    const note = [
      ...selected,
      details.trim(),
    ].filter(Boolean).join(': ').slice(0, 1000);
    if (!selected.length && !details.trim()) {
      setError('Select an issue or add a short note.');
      return;
    }
    try {
      await onSubmit(record, note);
    } catch (submitError) {
      setError(submitError.message || 'Unable to save the issue.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="incoming-issue-title" className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Handover discrepancy</p>
            <h2 id="incoming-issue-title" className="mt-1 text-lg font-bold text-slate-900">Report an issue</h2>
            <p className="mt-1 text-sm text-slate-500">{record.studentName} · {record.mrn}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close issue form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="space-y-4 p-5">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-800">Choose the issue(s)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {issueTypes.map((issue) => (
                <label key={issue} className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                  <input type="checkbox" checked={selected.includes(issue)} onChange={() => toggleIssue(issue)} className="accent-teal-700" />
                  {issue}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-semibold text-slate-800">
            Details
            <textarea value={details} onChange={(event) => setDetails(event.target.value)} maxLength={900} rows={3} placeholder="Add missing details or describe what needs correction…" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 p-3 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50">{saving ? 'Saving…' : 'Flag Issue'}</button>
        </footer>
      </form>
    </div>
  );
}
