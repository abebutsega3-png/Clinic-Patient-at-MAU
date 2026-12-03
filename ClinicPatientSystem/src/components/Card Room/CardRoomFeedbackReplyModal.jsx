import { useState } from 'react';
import { X } from 'lucide-react';

export default function CardRoomFeedbackReplyModal({ record, onClose, onSubmit, saving }) {
  const [status, setStatus] = useState(record.status === 'Resolved' ? 'Resolved' : 'In Review');
  const [responseNote, setResponseNote] = useState(record.response_note || '');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!responseNote.trim()) {
      setError('Enter a response note before updating this feedback.');
      return;
    }
    try {
      await onSubmit(record, { status, response_note: responseNote.trim() });
    } catch (submitError) {
      setError(submitError.message || 'Unable to update feedback.');
    }
  };

  const selectClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="feedback-reply-title" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{record.sender_unit} → {record.target_unit}</p>
            <h2 id="feedback-reply-title" className="mt-1 text-lg font-bold text-slate-900">Respond to Feedback</h2>
            <p className="mt-1 text-sm text-slate-500">{record.category} · {record.student_ref || 'No student / queue reference'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close response form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="space-y-4 p-5">
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Reported message</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{record.message}</p>
          </section>
          <label className="block text-sm font-semibold text-slate-800">
            Update status
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={selectClass}>
              <option>In Review</option>
              <option>Resolved</option>
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-800">
            Response note
            <textarea value={responseNote} onChange={(event) => { setResponseNote(event.target.value); setError(''); }} maxLength={5000} rows={4} required placeholder="Record the action taken or next follow-up." className={`${selectClass} resize-y font-normal`} />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">{saving ? 'Saving…' : status === 'Resolved' ? 'Save & Resolve' : 'Save Response'}</button>
        </footer>
      </form>
    </div>
  );
}
