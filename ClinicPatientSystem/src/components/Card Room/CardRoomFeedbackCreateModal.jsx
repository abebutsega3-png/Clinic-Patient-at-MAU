import { useState } from 'react';
import { X } from 'lucide-react';

const units = [
  'Card Room',
  'Examination Room',
  'Emergency Room',
  'Clinic Head',
  'Laboratory',
  'Dispensary',
  'Other',
];

const categories = [
  'Missing / Delayed Folder',
  'Patient Card / Diagnosis',
  'Queue / Routing',
  'General / Operational',
];

const emptyForm = {
  sender_unit: 'Card Room',
  target_unit: 'Examination Room',
  category: 'General / Operational',
  priority: 'Normal',
  student_ref: '',
  message: '',
};

export default function CardRoomFeedbackCreateModal({ onClose, onSubmit, saving }) {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');

  const updateField = (field, value) => {
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === 'sender_unit' && current.target_unit === value
        ? { target_unit: units.find((unit) => unit !== value) || current.target_unit }
        : {}),
    }));
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!form.message.trim()) {
      setError('Describe the issue or feedback before submitting.');
      return;
    }
    if (form.sender_unit === form.target_unit) {
      setError('Choose a target unit different from the sender.');
      return;
    }
    try {
      await onSubmit({ ...form, message: form.message.trim(), student_ref: form.student_ref.trim() });
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit feedback.');
    }
  };

  const selectClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
  const labelClass = 'block text-sm font-semibold text-slate-800';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="feedback-create-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Clinic operations</p>
            <h2 id="feedback-create-title" className="mt-1 text-lg font-bold text-slate-900">New Feedback</h2>
            <p className="mt-1 text-sm text-slate-500">Share a folder, card, routing, or operational issue with another unit.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close feedback form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <label className={labelClass}>
            Sender unit
            <select value={form.sender_unit} onChange={(event) => updateField('sender_unit', event.target.value)} className={selectClass}>
              {units.map((unit) => <option key={unit}>{unit}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Target unit
            <select value={form.target_unit} onChange={(event) => updateField('target_unit', event.target.value)} className={selectClass}>
              {units.filter((unit) => unit !== form.sender_unit).map((unit) => <option key={unit}>{unit}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Category
            <select value={form.category} onChange={(event) => updateField('category', event.target.value)} className={selectClass}>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Priority
            <select value={form.priority} onChange={(event) => updateField('priority', event.target.value)} className={selectClass}>
              <option>Normal</option>
              <option>Urgent</option>
            </select>
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Student ID, MRN, or queue reference <span className="font-normal text-slate-500">(optional)</span>
            <input value={form.student_ref} onChange={(event) => updateField('student_ref', event.target.value)} maxLength={120} className={selectClass} />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Message
            <textarea value={form.message} onChange={(event) => updateField('message', event.target.value)} maxLength={5000} rows={5} required placeholder="Describe what happened and what follow-up is needed." className={`${selectClass} resize-y font-normal`} />
            <span className="mt-1 block text-right text-xs font-normal text-slate-500">{form.message.length}/5000</span>
          </label>
          {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">{saving ? 'Submitting…' : 'Submit Feedback'}</button>
        </footer>
      </form>
    </div>
  );
}
